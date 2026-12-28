import { createCanvas, Path2D } from '@napi-rs/canvas';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setImmediate as idle } from 'node:timers/promises';

const W = 960, H = 540, FPS = 24;
const TAU = 2 * Math.PI;
const effects = ['clear', 'stars', 'snow', 'rain', 'fireflies', 'bubbles', 'confetti'];
const motions = ['still', 'float', 'sway', 'wave', 'spin', 'bounce', 'pulse', 'twinkle', 'fly', 'drift'];
const MAX_LAYERS = 24;
const MAX_SHAPES_PER_LAYER = 100;
const MAX_TOTAL_SHAPES = 380;
const MAX_ART_CHARS = 12000;
const str = (description, values) => ({ type: 'string', description, ...(values && { enum: values }) });
const numbers = { type: 'array', items: { type: 'number' } };
export const sceneTool = {
  type: 'function', name: 'render_art',
  description: '直接设计并渲染原创分层动画 MP4 或矢量插画 PNG。用几何图形和贝塞尔曲线画出具体内容，按场景自创设计。不能直接对照片做视频变形。只交付成品，不能用来生成代码。',
  inputSchema: {
    type: 'object', additionalProperties: false,
    properties: {
      title: str('作品名，文件说明，不画进画面'),
      format: str('动画选 mp4，矢量绘图选 png', ['mp4', 'png']),
      seconds: { type: 'number', description: '动画秒数，2 至 12' },
      background: str('从上到下的渐变，两种十六进制颜色用空格分隔，例如 #0c2057 #6f9bea'),
      effect: str('远景粒子特效', effects),
      layers: { type: 'array', description: '画布固定 960×540。由远到近分层，不要边框。精细完整，角色需要细节和表情，身体、关节、运动部件可单独分层。最多 24 层，每层最多 100 个形状，整幅图最多 380 个形状。复杂主体请拆成连续图层，合法的超复杂图层也会由工具自动拆分。',
        items: { type: 'object', additionalProperties: false, required: ['art', 'motion'], properties: {
          art: str('仅写本层的 SVG 形状片段，用画布绝对坐标。仅支持 path (d)，rect (x y width height rx)，ellipse (cx cy rx ry)，circle (cx cy r)，line，polygon (points)，text (x y font-size，居中)。单个拆分后的图层不超过 12000 个字符。样式限 fill、stroke（#RRGGBB 或 none）、stroke-width、opacity 属性，不用 style、分组、变换、滤镜、外部引用或 emoji。'),
          motion: str('在关键帧上叠加的循环动作。still 为仅按关键帧运动。fly 从左飞到右，drift 缓慢水平浮动，wave 适合挥手。', motions),
          pivot: { ...numbers, description: '旋转/缩放锚点 [x,y]。摇摆、挥手须用关节坐标。' },
          cycles: { type: 'number', description: '全片循环次数，默认 2' },
          keys: { type: 'array', items: numbers, description: '可选自定义运动，每帧 [时间占比0到1,横向偏移px,纵向偏移px,缩放倍数,顺时针角度,不透明度]，如 [[0,-200,0,1,0,1],[1,200,-50,1,8,1]]。至少两帧。' },
        } },
      },
    },
    required: ['title', 'format', 'seconds', 'background', 'effect', 'layers'],
  },
};

function invalidArt(publicToolError, details = {}) {
  const error = Error('invalid_art');
  error.publicToolError = publicToolError;
  error.details = details;
  return error;
}
function check(ok, publicToolError = '绘图参数不符合工具要求。', details) {
  if (!ok) throw invalidArt(publicToolError, details);
}
function n(input, fallback = 0, min = -4000, max = 4000) {
  const value = parseFloat(input);
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}
const color = (s, fallback) => /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(s) ? s : fallback;
const shapePattern = () => /<(path|circle|rect|ellipse|polygon|line|text)\b([^<>]{1,6000})>(?:([^<>]{0,100})<\/text>)?/gi;
const layerName = index => `第 ${index + 1} 层`;

function shapeMatches(art, layerIndex) {
  const label = layerName(layerIndex);
  check(typeof art === 'string', `${label}缺少 art 字段。`, { layer: layerIndex + 1, code: 'missing_art' });
  const matches = [...art.matchAll(shapePattern())];
  let end = 0;
  for (const match of matches) {
    if (art.slice(end, match.index).trim()) {
      throw invalidArt(`${label}包含不支持的绘图标记或文本。只保留基础形状片段。`, {
        layer: layerIndex + 1, code: 'unsupported_markup',
      });
    }
    end = match.index + match[0].length;
  }
  if (art.slice(end).trim()) {
    throw invalidArt(`${label}末尾包含不支持的绘图标记或文本。只保留基础形状片段。`, {
      layer: layerIndex + 1, code: 'unsupported_markup',
    });
  }
  check(matches.length > 0, `${label}没有可绘制的基础形状。`, { layer: layerIndex + 1, code: 'empty_art' });
  return matches;
}

function splitLayer(layer, layerIndex) {
  const label = layerName(layerIndex);
  check(layer && typeof layer === 'object', `${label}不是有效的图层对象。`, {
    layer: layerIndex + 1, code: 'invalid_layer',
  });
  const matches = shapeMatches(layer.art, layerIndex);
  const chunks = [];
  let current = [];
  let length = 0;
  const push = () => {
    if (!current.length) return;
    chunks.push({ ...layer, art: current.join('') });
    current = [];
    length = 0;
  };
  for (const match of matches) {
    const fragment = match[0];
    if (current.length && (current.length >= MAX_SHAPES_PER_LAYER || length + fragment.length > MAX_ART_CHARS)) push();
    current.push(fragment);
    length += fragment.length;
  }
  push();
  return chunks;
}

export function normalizeArtSpec(spec) {
  check(spec && typeof spec === 'object', '绘图参数必须是对象。', { code: 'invalid_spec' });
  check(Array.isArray(spec.layers) && spec.layers.length > 0 && spec.layers.length <= MAX_LAYERS,
    `图层数量必须在 1 到 ${MAX_LAYERS} 层之间。`, { code: 'layer_limit', layers: spec.layers?.length });
  check(JSON.stringify(spec).length <= 48000, '绘图描述超过 48000 个字符，请减少细节。', { code: 'spec_size' });
  const layers = spec.layers.flatMap((layer, index) => splitLayer(layer, index));
  check(layers.length <= MAX_LAYERS,
    `复杂图层拆分后需要 ${layers.length} 层，最多只能有 ${MAX_LAYERS} 层。请减少细节。`, {
      code: 'split_layer_limit', layers: layers.length, maxLayers: MAX_LAYERS,
    });
  const normalized = { ...spec, layers };
  check(JSON.stringify(normalized).length <= 48000, '自动拆分后绘图描述超过 48000 个字符，请减少细节。', {
    code: 'normalized_spec_size',
  });
  return normalized;
}

// Parse a small drawing vocabulary. No XML/HTML execution, file paths, URL fetches or scripts.
function paint(ctx, art, layerIndex) {
  const label = layerName(layerIndex);
  check(art.length <= MAX_ART_CHARS, `${label}超过 ${MAX_ART_CHARS} 个字符，请拆分图层。`, {
    layer: layerIndex + 1, code: 'layer_size', chars: art.length, maxChars: MAX_ART_CHARS,
  });
  const matches = shapeMatches(art, layerIndex);
  check(matches.length <= MAX_SHAPES_PER_LAYER,
    `${label}包含 ${matches.length} 个形状，单层最多 ${MAX_SHAPES_PER_LAYER} 个。请拆分复杂主体。`, {
      layer: layerIndex + 1, code: 'layer_shape_limit', shapes: matches.length, maxShapes: MAX_SHAPES_PER_LAYER,
    });
  for (const [shapeIndex, [, tag, attrs, content]] of matches.entries()) {
    const a = Object.fromEntries([...attrs.matchAll(/([\w-]+)\s*=\s*["']([^'"]{1,5400})["']/g)].map(([, k, v]) => [k, v]));
    const shape = new Path2D();
    const x = n(a.x), y = n(a.y);
    const fill = a.fill === 'none' || tag === 'line' ? null : color(a.fill, '#172848');
    const stroke = color(a.stroke, null);
    ctx.fillStyle = fill || '#ffffff';
    ctx.strokeStyle = stroke || '#172848';
    ctx.lineWidth = n(a['stroke-width'], 2, 0.1, 80);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.globalAlpha = n(a.opacity, 1, 0, 1);
    switch (tag) {
      case 'circle': shape.arc(n(a.cx), n(a.cy), n(a.r, 0, 0), 0, TAU); break;
      case 'ellipse': shape.ellipse(n(a.cx), n(a.cy), n(a.rx, 0, 0), n(a.ry, 0, 0), 0, 0, TAU); break;
      case 'rect': shape.roundRect(x, y, n(a.width, 0, 0), n(a.height, 0, 0), n(a.rx, 0, 0)); break;
      case 'line': shape.moveTo(n(a.x1), n(a.y1)); shape.lineTo(n(a.x2), n(a.y2)); break;
      case 'text': {
        ctx.textAlign = 'center';
        ctx.font = 'bold ' + n(a['font-size'], 34, 9, 140) + 'px "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
        if (content) ctx.fillText(content, x, y, W - 18);
        continue;
      }
      default: {
        const d = tag === 'polygon' ? 'M' + a.points + 'Z' : a.d;
        check(d && /^[MmLlHhVvCcSsQqTtAaZz\d\s,.-]+$/.test(d) && !/\d{6,}/.test(d),
          `${label}第 ${shapeIndex + 1} 个 ${tag} 的路径无效。只使用数字、空格、逗号和标准 SVG 路径命令。`, {
            layer: layerIndex + 1, shape: shapeIndex + 1, code: 'invalid_path', tag,
          });
        try { shape.addPath(new Path2D(d)); } catch {
          throw invalidArt(`${label}第 ${shapeIndex + 1} 个 ${tag} 的路径无法解析。`, {
            layer: layerIndex + 1, shape: shapeIndex + 1, code: 'invalid_path', tag,
          });
        }
      }
    }
    if (fill) ctx.fill(shape);
    if (stroke) ctx.stroke(shape);
  }
  return matches.length;
}

function makeLayer(spec, layerIndex) {
  check(spec && typeof spec === 'object', `${layerName(layerIndex)}不是有效的图层对象。`, {
    layer: layerIndex + 1, code: 'invalid_layer',
  });
  const canvas = createCanvas(W, H);
  const shapes = paint(canvas.getContext('2d'), spec.art, layerIndex);
  const keys = (Array.isArray(spec.keys) ? spec.keys : []).slice(0, 20).filter(Array.isArray).map(k =>
    [n(k[0], 0, 0, 1), n(k[1]), n(k[2]), n(k[3], 1, 0, 6), n(k[4]), n(k[5], 1, 0, 1)]
  ).sort((a,b) => a[0] - b[0]);
  if (!keys.length) keys.push([0, 0, 0, 1, 0, 1]);
  const cx = n(spec.pivot?.[0], W / 2), cy = n(spec.pivot?.[1], H / 2);
  const cycles = n(spec.cycles, 2, 0.25, 12);
  const motion = motions.includes(spec.motion) ? spec.motion : 'still';
  return {
    animated: motion !== 'still' || keys.some(key => key.slice(1).some((v,i) => v !== keys[0][i+1])),
    shapes,
    draw(ctx, t) {
      let i = 0;
      while (i < keys.length - 1 && keys[i + 1][0] <= t) i++;
      const a = keys[i], b = keys[i + 1] || a;
      const ratio = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0] || 1)));
      const k = keys.length > 2 ? ratio * ratio * (3 - 2 * ratio) : ratio;
      let [, x, y, scale, angle, alpha] = a.map((v,j) => v + k * (b[j] - v));
      const phase = TAU * t * cycles, wave = Math.sin(phase);
      switch (motion) {
        case 'float': y -= wave * 13; angle += wave * 2; break;
        case 'drift': x += wave * 42; y -= Math.sin(phase * 2) * 6; break;
        case 'wave': angle += wave * 23; break;
        case 'sway': angle += wave * 6; break;
        case 'spin': angle += 360 * t * cycles; break;
        case 'bounce': { const u = (cycles * t) % 1; y -= 4 * 86 * u * (1 - u); break; }
        case 'pulse': scale *= 1 + wave * .08; break;
        case 'twinkle': alpha *= .64 + .36 * wave; scale *= 1 + .16 * wave; break;
        case 'fly': x += (t - 0.5) * W; y -= wave * 44; angle -= Math.cos(phase) * 7; break;
      }
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx + x, cy + y);
      ctx.rotate(angle * TAU / 360);
      ctx.scale(scale, scale);
      ctx.drawImage(canvas, -cx, -cy);
      ctx.restore();
    },
  };
}

function particles(ctx, effect, t) {
  if (!effects.includes(effect) || effect === 'clear') return;
  ctx.save();
  for (let i = 1; i < 106; i++) {
    const q = i * 2.39996, phase = q + t * TAU;
    const x = ((i * 193.2) % W) + Math.cos(phase) * 14;
    const y = (i * 71.43 + H * t * (1 + (i % 2))) % H;
    const r = 1.4 + (i % 5) * .8;
    ctx.globalAlpha = .52 + .35 * Math.sin(phase * 2);
    ctx.strokeStyle = ctx.fillStyle = '#fff';
    ctx.beginPath();
    switch (effect) {
      case 'stars': case 'fireflies': {
        const px = (i * 137.543) % W, py = (i * 47.3) % H;
        if (effect === 'stars') {
          ctx.arc(px, py, r * .46, 0, TAU);
          if (i % 11 === 0) { ctx.fillRect(px - .8, py - 6, 1.6, 12); ctx.fillRect(px - 5, py - .8, 10, 1.6); }
        } else {
          ctx.fillStyle = '#ffed86';
          ctx.arc(px + 35 * Math.sin(phase), py + 29 * Math.cos(phase * 2), r * .8, 0, TAU);
        }
        break;
      }
      case 'rain': ctx.moveTo(x, y); ctx.lineTo(x - 3, y + r * 4); ctx.stroke(); continue;
      case 'bubbles': ctx.arc(x, H - y, r * 2, 0, TAU); ctx.stroke(); continue;
      case 'confetti': ctx.fillStyle = ['#ffcf2e','#00eac8','#fd6f6c','#bb96ff'][i%4]; ctx.ellipse(x, y, r, 2, phase, 0, TAU); break;
      default: ctx.arc(x, y, r * .72, 0, TAU);
    }
    ctx.fill();
  }
  ctx.restore();
}

export function hasEncoder(ffmpeg) {
  const result = spawnSync(ffmpeg, ['-hide_banner', '-encoders'], { windowsHide: true, encoding: 'utf8', timeout: 3500 });
  return result.status === 0 && /\blibx264\b/.test(result.stdout);
}

export async function renderArt(spec, { ffmpeg, signal, progress, onNormalize }) {
  const normalized = normalizeArtSpec(spec);
  if (normalized.layers.length !== spec.layers.length) {
    onNormalize?.({ originalLayers: spec.layers.length, layers: normalized.layers.length });
  }
  check(['mp4','png'].includes(normalized.format), 'format 只能是 mp4 或 png。', { code: 'format' });
  const video = normalized.format === 'mp4';
  const layers = normalized.layers.map(makeLayer);
  const shapeCount = layers.reduce((sum, layer) => sum + layer.shapes, 0);
  check(shapeCount <= MAX_TOTAL_SHAPES,
    `整幅图包含 ${shapeCount} 个形状，最多 ${MAX_TOTAL_SHAPES} 个。请减少细节。`, {
      code: 'total_shape_limit', shapes: shapeCount, maxShapes: MAX_TOTAL_SHAPES,
    });
  if (video) check(layers.some(l => l.animated), 'MP4 至少需要一层可运动图层。', { code: 'missing_motion' });
  const [sky, ground] = String(normalized.background).trim().split(/\s+/);
  const canvas = createCanvas(W, H), ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, H);
  gradient.addColorStop(0, color(sky, '#0c2057'));
  gradient.addColorStop(1, color(ground, '#6f9bea'));
  function frame(t) {
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);
    particles(ctx, normalized.effect, t);
    for (const layer of layers) layer.draw(ctx, t);
  }
  signal.throwIfAborted();
  if (!video) {
    frame(0);
    return canvas.encode('png');
  }
  if (!ffmpeg) throw Error('no_encoder');
  const frames = Math.round(n(normalized.seconds, 6, 2, 12) * FPS);
  const child = spawn(ffmpeg, ['-hide_banner','-loglevel','error','-f','rawvideo','-pixel_format','rgba',
    '-video_size', W + 'x' + H, '-framerate', String(FPS), '-i','pipe:0','-an','-c:v','libx264',
    '-threads','2','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-movflags','+frag_keyframe+empty_moov+default_base_moof',
    '-g', String(FPS), '-f','mp4','pipe:1'], { windowsHide: true, stdio: ['pipe','pipe','ignore'] });
  const chunks = [];
  let bytes = 0;
  child.stdout.on('data', data => {
    bytes += data.length;
    if (bytes > 24 * 1024 * 1024) child.kill();
    else chunks.push(data);
  });
  const kill = () => child.kill();
  signal.addEventListener('abort', kill, { once: true });
  const closed = once(child, 'close').then(([code]) => code, () => -1);
  child.stdin.on('error', () => {});
  try {
    for (let i = 0; i < frames; i++) {
      signal.throwIfAborted();
      frame(i / (frames - 1));
      const pixels = ctx.getImageData(0, 0, W, H).data;
      await new Promise((resolve, reject) => child.stdin.write(pixels, err => err ? reject(err) : resolve()));
      if (i % 12 === 0) {
        progress(Math.floor(100 * i / frames));
        await idle();
      }
    }
    child.stdin.end();
    if (await closed !== 0 || bytes < 600) throw Error('encoding');
    signal.throwIfAborted();
    return Buffer.concat(chunks);
  } finally {
    signal.removeEventListener('abort', kill);
    if (child.exitCode === null) kill();
  }
}
