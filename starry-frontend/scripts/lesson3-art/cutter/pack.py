"""把两个小网络和算卷积的 WebAssembly 打成自动剪刀的素材包。
用法: pack.py magic_touch.tflite u2netp.onnx kernels.wasm 成品.js

包里的图表是一串步骤，一步一行：[做什么, 结果编号, 输入编号, …]。卷积（conv、depth）后面跟着
权重从第几个字节起、几个通道、核几格见方、步长、间隔、输出的上限（0 不限，1 只去掉负数，6 限在 0～6）。
每个卷积的权重放在一起，按 4 字节对齐：
  8 位：每个输出通道的缩放 f32、偏置 f32、权重 int8；
  16 位：每个输出通道的偏置 f32、权重 fp16。
权重的顺序：输出通道 → 核里的点（先行后列）→ 输入通道。"""
import base64, hashlib, json, sys
import numpy as np, onnx, tflite
from onnx import numpy_helper

HEAD = """/* 第 3 课自动剪刀的素材包，由 scripts/lesson3-art/cutter/pack.py 生成，不要手改。
   spot 来自 U²-Netp（Xuebin Qin 等），touch 来自 MediaPipe magic_touch（Google）；权重改成了更小的存法。
   出处和许可证见同目录的 cutter-pack.LICENSE.txt。 */
"""
SAME = {   # 两个模型的 SHA-256：来源、版本和许可证写在 README.md 里，换了文件要一起改
    'touch': 'e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25',
    'spot': '309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8',
}
weights = bytearray()


def check(name, path):
    """模型得是原来那份。"""
    got = hashlib.sha256(open(path, 'rb').read()).hexdigest()
    if got != SAME[name]: raise SystemExit(f'{path} 不是原来那份模型：SHA-256 是 {got}')
    return path


def store(w, bias, bits):
    """w 的形状是 [输出通道, 核里的点, 输入通道]。返回从第几个字节起。"""
    at = len(weights)
    if bits == 8:
        scale = np.abs(w).reshape(len(w), -1).max(1) / 127
        scale[scale == 0] = 1
        weights.extend(scale.astype('<f4').tobytes() + bias.astype('<f4').tobytes())
        weights.extend(np.clip(np.round(w / scale[:, None, None]), -127, 127).astype(np.int8).tobytes())
    else:
        assert np.abs(w).max() < 65504, '超出 16 位小数的范围'
        weights.extend(bias.astype('<f4').tobytes() + w.astype('<f2').tobytes())
    weights.extend(bytes(-len(weights) % 4))
    return at


def read_touch(path, bits):
    """magic_touch：TFLite 格式，数据本来就按「行、列、通道」排。"""
    model = tflite.Model.GetRootAsModel(open(path, 'rb').read(), 0)
    g = model.Subgraphs(0)
    names = {v: k for k, v in vars(tflite.BuiltinOperator).items() if isinstance(v, int)}
    top = {tflite.ActivationFunctionType.NONE: 0, tflite.ActivationFunctionType.RELU: 1, tflite.ActivationFunctionType.RELU6: 6}
    kinds = {tflite.TensorType.FLOAT16: np.float16, tflite.TensorType.FLOAT32: np.float32, tflite.TensorType.INT32: np.int32}
    widened, steps = {}, []   # 权重存成 16 位，用之前先展开成 32 位

    def value(i):
        t = g.Tensors(widened.get(i, i))
        return np.frombuffer(model.Buffers(t.Buffer()).DataAsNumpy().tobytes(), kinds[t.Type()]).reshape(t.ShapeAsNumpy()).astype(np.float32)

    for k in range(g.OperatorsLength()):
        op = g.Operators(k)
        code = model.OperatorCodes(op.OpcodeIndex())
        kind = names[max(code.BuiltinCode(), code.DeprecatedBuiltinCode())]
        src, out = [int(i) for i in op.InputsAsNumpy()], int(op.OutputsAsNumpy()[0])

        def options(cls):
            box, o = op.BuiltinOptions(), cls()
            o.Init(box.Bytes, box.Pos)
            return o

        if kind == 'DEQUANTIZE': widened[out] = src[0]
        elif kind in ('CONV_2D', 'DEPTHWISE_CONV_2D'):
            deep = kind == 'DEPTHWISE_CONV_2D'
            o, w = options(tflite.DepthwiseConv2DOptions if deep else tflite.Conv2DOptions), value(src[1])
            n, side = (w.shape[3], w.shape[1]) if deep else (w.shape[0], w.shape[1])
            assert w.shape[1] == w.shape[2] and o.StrideW() == o.StrideH() and o.DilationWFactor() == 1
            assert o.Padding() == tflite.Padding.SAME or side == 1   # 1×1 的核，补不补边都一样
            assert not deep or (n % 8 == 0 and o.DepthMultiplier() == 1)   # kernels.ts 里的 depth 一次算 8 个通道
            w = w.reshape(side * side, n).T[:, :, None] if deep else w.reshape(n, side * side, -1)
            steps.append(['depth' if deep else 'conv', out, src[0], store(w, value(src[2]), bits), n, side, o.StrideW(), 1, top[o.FusedActivationFunction()]])
        elif kind == 'RESIZE_BILINEAR':
            o = options(tflite.ResizeBilinearOptions)
            assert o.HalfPixelCenters() and not o.AlignCorners()
            steps.append(['up', out, src[0], int(value(src[1])[0]) // int(g.Tensors(src[0]).ShapeAsNumpy()[1])])
        elif kind in ('ADD', 'MUL', 'CONCATENATION'): steps.append([{'ADD': 'add', 'MUL': 'mul', 'CONCATENATION': 'cat'}[kind], out, *src])
        elif kind in ('MEAN', 'LOGISTIC'): steps.append([{'MEAN': 'mean', 'LOGISTIC': 'sig'}[kind], out, src[0]])
        else: raise SystemExit(f'magic_touch 里有没见过的一步：{kind}')
    start = int(g.InputsAsNumpy()[0])
    _, side, _, channels = g.Tensors(start).ShapeAsNumpy()
    return {'side': int(side), 'channels': int(channels), 'bits': bits, 'in': start, 'out': int(g.OutputsAsNumpy()[0]), 'steps': steps}


def read_spot(path, bits):
    """U²-Netp：ONNX 格式，数据按「通道、行、列」排，权重转个方向。"""
    g = onnx.load(path).graph
    data = {t.name: numpy_helper.to_array(t) for t in g.initializer}
    maker = {out: node for node in g.node for out in node.output}
    ids, convs, steps = {}, {}, []
    done = g.output[0].name   # 第一个输出是最后合成的那张，其余六张是训练时用的
    number = lambda name: ids.setdefault(name, len(ids))
    attr = lambda node: {a.name: a for a in node.attribute}

    def model_of(size, src):
        """放大到多大，是从另一张图的尺寸算出来的：顺着往回找到那张图。"""
        todo, found = [size], []
        while todo:
            node = maker.get(todo.pop())
            if node is None: continue
            if node.op_type == 'Shape': found.append(node.input[0])
            else: todo += node.input
        return next(name for name in found if name != src)

    start = number(g.input[0].name)
    for node in g.node:
        kind, out, a = node.op_type, node.output[0], attr(node)
        if kind in ('Constant', 'Shape', 'Gather', 'Unsqueeze', 'Slice', 'Cast') or (kind == 'Concat' and a['axis'].i == 0): continue   # 只是在算尺寸
        if kind == 'Conv':
            w, gap = data[node.input[1]], a['dilations'].ints[0]
            n, c, side, _ = w.shape
            assert list(a['strides'].ints) == [1, 1] and list(a['pads'].ints) == [gap * (side - 1) // 2] * 4 and a['group'].i == 1
            step = ['conv', number(out), number(node.input[0]), store(w.transpose(0, 2, 3, 1).reshape(n, side * side, c), data[node.input[2]], bits), n, side, 1, gap, 0]
            convs[out] = step
            steps.append(step)
        elif kind == 'Relu':   # 并进前面那一步卷积
            convs[node.input[0]][8] = 1
            ids[out] = ids[node.input[0]]
        elif kind == 'MaxPool':
            assert list(a['kernel_shape'].ints) == [2, 2] and list(a['strides'].ints) == [2, 2] and a['ceil_mode'].i == 1
            steps.append(['pool', number(out), number(node.input[0])])
        elif kind == 'Resize':
            assert a['mode'].s == b'linear' and a['coordinate_transformation_mode'].s in (b'half_pixel', b'pytorch_half_pixel')
            steps.append(['like', number(out), number(node.input[0]), number(model_of(node.input[3], node.input[0]))])
        elif kind in ('Concat', 'Add'): steps.append([{'Concat': 'cat', 'Add': 'add'}[kind], number(out), *map(number, node.input)])
        elif kind == 'Sigmoid':
            if out == done: steps.append(['sig', number(out), number(node.input[0])])
        else: raise SystemExit(f'U²-Netp 里有没见过的一步：{kind}')
    shape = g.input[0].type.tensor_type.shape.dim
    return {'side': shape[2].dim_value, 'channels': shape[1].dim_value, 'bits': bits, 'in': start, 'out': ids[done], 'steps': steps}


if __name__ == '__main__':
    touch_file, spot_file, kernels, out = sys.argv[1:]
    # spot 存成 8 位会圈错地方，只能用 16 位；touch 用 8 位几乎不变样，能小一半
    graph = {'spot': read_spot(check('spot', spot_file), 16), 'touch': read_touch(check('touch', touch_file), 8)}
    text = lambda data: json.dumps(base64.b64encode(data).decode())
    pack = f'{HEAD}window.StarryCutter = {{"graph":{json.dumps(graph, separators=(",", ":"))},"kernels":{text(open(kernels, "rb").read())},"weights":{text(bytes(weights))}}};\n'
    open(out, 'w', encoding='utf-8', newline='\n').write(pack)
    print({name: len(net['steps']) for name, net in graph.items()}, f'权重 {len(weights) / 1e6:.2f} MB，素材包 {len(pack.encode()) / 1e6:.2f} MB')
