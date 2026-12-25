# 自动剪刀的素材包

第 3 课把学生第 2 课的绘本拍成动画，要先把角色从插画里剪下来。这里做的就是剪刀的「眼睛」：两个很小的网络，全在学生自己的电脑上算，不联网。

| 名字 | 用的模型 | 管什么 | 输入 |
|---|---|---|---|
| `spot` | U²-Netp | 看一眼整张画，哪里是显眼的角色 | 320×320 |
| `touch` | MediaPipe MagicTouch（`magic_touch.tflite`） | 点一下或几下，圈出一整个东西 | 512×512 和点的位置 |

## 重做

```bash
bash scripts/lesson3-art/cutter/make.sh <空文件夹>
```

要能上网，要有 Python 3.10 以上和 Node。它会下载两个模型、核对 SHA-256、编译 `kernels.ts`，写出 `public/courseware/lesson3/cutter-pack.js`。不到一分钟，每次做出来逐字节相同。

改了 `kernels.ts` 或 `pack.py` 要重做一遍，再跑 `node --test tests/film-nets.test.mjs`。

## 文件

- `kernels.ts`：卷积等最费时间的几步，用 AssemblyScript 写，编译出来 3 KB。
- `pack.py`：把两个模型转成同一种步骤图，和权重一起打包。
- `src/lib/animation/nets.ts`：照着步骤图往下算，浏览器、后台线程和 Node 都能用。

没用现成的推理库，是因为它们的运行文件要多带 10～15 MB，双击打开网页时也不好加载。

## 模型从哪来，能不能用

| | U²-Netp | MagicTouch |
|---|---|---|
| 下载 | [u2netp.onnx](https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx)，rembg 项目从作者的权重转成 ONNX | [magic_touch.tflite](https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite) |
| 大小 | 4,574,861 字节 | 6,227,884 字节 |
| SHA-256 | `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8` | `e24338a717c1b7ad8d159666677ef400babb7f33b8ad60c4d96db4ecf694cd25` |
| 许可证 | Apache-2.0 | Apache-2.0 |
| 依据 | [仓库的 LICENSE](https://github.com/xuebinqin/U-2-Net/blob/master/LICENSE)；作者在 [issue 208](https://github.com/xuebinqin/U-2-Net/issues/208) 里说放出来的代码和模型都用这份许可证 | [Google 的模型说明](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MagicTouch.pdf)（2023-03-13）写明 Apache License 2.0 |

2026-12-24 核实。许可证全文、作者和我们的改动写在 `public/courseware/lesson3/cutter-pack.LICENSE.txt`，要跟着素材包一起分发。

**正式商用前要再确认一件事。** U²-Netp 的作者在同一个 issue 里提醒：训练用的图片集不归他们管，要用的人自己去看它的条款。那是 [DUTS](http://saliencydetection.net/duts/)，网页上只写着标注「保留所有权利」，没说用它训练出来的模型能不能商用。

## 权重存多细

| | 存法 | 和官方程序比 |
|---|---|---|
| `touch` | 8 位整数，每个输出通道一个缩放 | 6 张插画、12 个点：和没压缩的权重平均重合 0.990，最低 0.956。和 MediaPipe 比，11 个点在 0.955 以上；还有 1 个点，它只圈了一小块，我们圈出一整个 |
| `spot` | 16 位小数 | 12 张插画：和 onnxruntime 平均重合 0.981，最低 0.866（那张画没有特别显眼的东西） |

`spot` 不能也存成 8 位：试过 3 张插画，重合度只剩 0.36～0.53，圈的地方全乱了。存成 16 位要多 1.1 MB。

## 快慢和内存

开发机上的 Chrome，单线程：

- 打开素材包 0.1 秒，`touch` 0.22～0.27 秒，`spot` 1.5～1.7 秒。
- 一次运算分成很多小步：`touch` 约 200 步，`spot` 约 1500 步，最长的一步 20 毫秒左右，随时能停。
- 每个后台线程打开后占 17 MB，用过 `touch` 占 42 MB，用过 `spot` 占 156 MB。片场开 2～3 个一起看整本书，剪完就收走，另留一个给剪纸台；浏览器报告的内存不到 8 GB，就少开一个（`src/lib/animation/cutter.ts`）。

素材包本身 7.3 MB，用到时再加载。
