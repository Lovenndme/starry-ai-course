import { useEffect, useImperativeHandle, useRef, useState, type PointerEvent, type Ref } from 'react';

const SIDE = 900;
const COLORS: readonly (readonly [string, string])[] = [
  ['#2B2750', '墨色'], ['#8A5A3C', '棕色'], ['#F6CBA4', '肉色'], ['#E5484D', '红色'], ['#F08A3C', '橙色'], ['#FFC93C', '黄色'],
  ['#5CB270', '绿色'], ['#5BB8E8', '天蓝'], ['#4A6FD8', '蓝色'], ['#9A6BE0', '紫色'], ['#F58FB0', '粉色'], ['#FFFFFF', '白色'],
];
/** 笔的粗细、按钮上的圆点、名字 */
const SIZES: readonly (readonly [number, number, string])[] = [[9, 6, '细'], [22, 11, '中'], [48, 18, '粗']];
const KEEP = 14;

type Tool = 'pen' | 'fill' | 'rubber';

/** 画好的一张：只有笔画的透明画，和存起来以后还能接着画的那张纸 */
export interface Drawing {
  ink: ImageData;
  paper: string;
}
export interface DrawSheetHandle {
  /** 拿走这张画；没动过笔就是 null */
  take: () => Drawing | null;
}

interface DrawSheetProps {
  ref: Ref<DrawSheetHandle>;
  /** 外面那张纸，剪下来时从这里飞出去 */
  sheet: Ref<HTMLDivElement>;
  name: string;
  /** 纸偶的样子淡淡地垫在下面，可以照着描，也可以不管它 */
  guide?: string;
  /** 接着上次的画 */
  start?: string;
  onDone: () => void;
  onNote: (text: string) => void;
}

/** 从点到的地方往外涂，碰到不一样的颜色就停。漏到了纸边，说明没有围起来，返回 null。 */
function flood({ data }: ImageData, x: number, y: number): Uint8Array | null {
  const start = (y * SIDE + x) * 4;
  const like = (i: number) => Math.abs(data[i * 4 + 3] - data[start + 3]) < 70 && (data[start + 3] < 70 || Math.abs(data[i * 4] - data[start]) + Math.abs(data[i * 4 + 1] - data[start + 1]) + Math.abs(data[i * 4 + 2] - data[start + 2]) < 60);
  const seen = new Uint8Array(SIDE * SIDE);
  const stack = [y * SIDE + x];
  seen[stack[0]] = 1;
  while (stack.length > 0) {
    const i = stack.pop() as number;
    const u = i % SIDE;
    if (u === 0 || u === SIDE - 1 || i < SIDE || i >= SIDE * (SIDE - 1)) return null;
    for (const next of [i - 1, i + 1, i - SIDE, i + SIDE]) {
      if (seen[next] || !like(next)) continue;
      seen[next] = 1;
      stack.push(next);
    }
  }
  return seen;
}

/** 剪纸台上的画纸：画笔、涂色桶、橡皮和撤销。 */
export function DrawSheet({ ref, sheet, name, guide, start, onDone, onNote }: DrawSheetProps) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(COLORS[0][0]);
  const [size, setSize] = useState(SIZES[1][0]);
  const [steps, setSteps] = useState<ImageData[]>([]);
  const [inked, setInked] = useState(Boolean(start));
  const stroke = useRef<[number, number][] | null>(null);
  const changed = useRef(false);

  const pen = () => canvas.current?.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;

  useEffect(() => {
    let gone = false;
    if (!start) return undefined;
    const image = new Image();
    image.onload = () => !gone && pen().drawImage(image, 0, 0, SIDE, SIDE);
    image.src = start;
    return () => {
      gone = true;
    };
  }, [start]);

  useImperativeHandle(ref, () => ({
    take: () => {
      if (!changed.current || !canvas.current) return null;
      changed.current = false;
      return { ink: pen().getImageData(0, 0, SIDE, SIDE), paper: canvas.current.toDataURL('image/webp', 0.92) };
    },
  }));

  const remember = () => {
    const now = pen().getImageData(0, 0, SIDE, SIDE);
    setSteps((list) => [...list, now].slice(-KEEP));
    setInked(true);
    changed.current = true;
    onNote('');
  };
  const undo = () => {
    const back = steps[steps.length - 1];
    if (!back) return;
    pen().putImageData(back, 0, 0);
    setSteps(steps.slice(0, -1));
    changed.current = true;
    setInked(back.data.some((v, i) => i % 4 === 3 && v > 0));
  };

  const spot = (event: { clientX: number; clientY: number }, box: DOMRect): [number, number] => [((event.clientX - box.left) * SIDE) / box.width, ((event.clientY - box.top) * SIDE) / box.height];

  const down = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    const at = spot(event, event.currentTarget.getBoundingClientRect());
    if (tool === 'fill') {
      const [x, y] = at.map((v) => Math.min(SIDE - 1, Math.max(0, Math.floor(v))));
      const area = flood(pen().getImageData(0, 0, SIDE, SIDE), x, y);
      if (!area) {
        onNote('这里没有围起来，颜色会流出去。先用画笔圈好，再来涂。');
        return;
      }
      remember();
      const paint = document.createElement('canvas');
      paint.width = paint.height = SIDE;
      const brush = paint.getContext('2d') as CanvasRenderingContext2D;
      const layer = brush.createImageData(SIDE, SIDE);
      const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
      for (let i = 0; i < area.length; i++) if (area[i]) layer.data.set([...rgb, 255], i * 4);
      brush.putImageData(layer, 0, 0);
      const page = pen();
      page.drawImage(paint, 0, 0); // 先盖住圈里原来的颜色
      page.globalCompositeOperation = 'destination-over'; // 再往笔画底下多垫两格，线和颜色之间不留白缝
      for (const [u, v] of [[2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, 1], [1, -1], [-1, -1]]) page.drawImage(paint, u, v);
      page.globalCompositeOperation = 'source-over';
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    remember();
    stroke.current = [at];
    const page = pen();
    page.lineCap = page.lineJoin = 'round';
    page.lineWidth = tool === 'rubber' ? size * 1.6 : size;
    page.strokeStyle = color;
    page.globalCompositeOperation = tool === 'rubber' ? 'destination-out' : 'source-over';
    page.beginPath();
    page.moveTo(...at);
    page.lineTo(at[0] + 0.01, at[1]);
    page.stroke();
  };
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const points = stroke.current;
    if (!points) return;
    const box = event.currentTarget.getBoundingClientRect();
    const page = pen();
    const parts = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const part of parts.length > 0 ? parts : [event]) {
      const to = spot(part, box);
      const mid = points[points.length - 1];
      if (Math.hypot(to[0] - mid[0], to[1] - mid[1]) < 2) continue;
      const from = points[points.length - 2] ?? mid;
      page.beginPath(); // 从中点画到中点，拐弯是圆的
      page.moveTo((from[0] + mid[0]) / 2, (from[1] + mid[1]) / 2);
      page.quadraticCurveTo(mid[0], mid[1], (mid[0] + to[0]) / 2, (mid[1] + to[1]) / 2);
      page.stroke();
      points.push(to);
    }
  };
  const up = () => {
    if (!stroke.current) return;
    stroke.current = null;
    pen().globalCompositeOperation = 'source-over';
  };

  return (
    <div className="cut-easel">
      <div className="cut-tools" role="toolbar" aria-label="画画的工具">
        <div className="cut-colors" role="group" aria-label="颜色">
          {COLORS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-label={label}
              aria-pressed={color === value && tool !== 'rubber'}
              style={{ '--c': value } as React.CSSProperties}
              onClick={() => {
                setColor(value);
                if (tool === 'rubber') setTool('pen');
              }}
            />
          ))}
        </div>
        <div className="cut-sizes" role="group" aria-label="粗细">
          {SIZES.map(([value, dot, label]) => (
            <button key={value} type="button" aria-label={`${label}笔`} aria-pressed={size === value} onClick={() => setSize(value)}>
              <i style={{ width: dot, height: dot }} />
            </button>
          ))}
        </div>
        <div className="cut-kinds" role="group" aria-label="用什么画">
          {(
            [
              ['pen', '画笔'],
              ['fill', '涂满'],
              ['rubber', '橡皮'],
            ] as const
          ).map(([value, label]) => (
            <button key={value} type="button" aria-pressed={tool === value} onClick={() => setTool(value)}>
              {label}
            </button>
          ))}
          <button type="button" disabled={steps.length === 0} onClick={undo}>
            退一步
          </button>
        </div>
        <button type="button" className="pb-qa-btn-primary cut-done" disabled={!inked} onClick={onDone}>
          剪下来
        </button>
      </div>
      <div className="cut-paper is-blank" ref={sheet} style={{ '--r': 1 } as React.CSSProperties} data-tool={tool}>
        {guide && <img src={guide} alt="" />}
        <canvas ref={canvas} width={SIDE} height={SIDE} role="img" aria-label={`画${name}的纸`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      </div>
    </div>
  );
}
