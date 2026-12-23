/**
 * 第 2 课原创绘本静态样书目录与按需读取模块。
 *
 * - 静态资产位于 public/picturebook/<id>/{cover.webp,template.html}；
 * - 模块加载时不发起任何网络请求，仅在调用 loadPicturebookSample 时按需读取单本；
 * - isolatePicturebookHtml 只用于生成 sandbox srcdoc，不修改下载/新页打开用的原始 HTML。
 */

export interface PicturebookSample {
  readonly id: string;
  readonly title: string;
  readonly styleId: string;
  readonly styleName: string;
  readonly coverUrl: string;
  readonly htmlUrl: string;
}

interface PicturebookSampleSeed {
  readonly id: string;
  readonly title: string;
  readonly styleId: string;
  readonly styleName: string;
}

const SAMPLE_SEEDS: readonly PicturebookSampleSeed[] = Object.freeze([
  { id: 'dino', title: '恐龙的冰淇淋店', styleId: 'ST-P01', styleName: '温暖手绘童话风' },
  { id: 'color', title: '偷吃颜色的小怪兽', styleId: 'ST-P01', styleName: '温暖手绘童话风' },
  { id: 'race', title: '终点线逃跑啦！', styleId: 'ST-P06', styleName: '清新几何版画风' },
  { id: 'sun', title: '太阳今天不上班', styleId: 'ST-P06', styleName: '清新几何版画风' },
  { id: 'wind', title: '风从图书馆逃跑了', styleId: 'ST-P07', styleName: '精品立体剪纸风' },
  { id: 'alien', title: '全宇宙最失败的外星间谍', styleId: 'ST-P07', styleName: '精品立体剪纸风' },
  { id: 'court', title: '我被猫告上法庭了！', styleId: 'ST-P05', styleName: '精品风格化3D动画电影风' },
  { id: 'idiom', title: '成语成真啦！', styleId: 'ST-P05', styleName: '精品风格化3D动画电影风' },
]);

const FALLBACK_BASE_URL = './';
const PICTUREBOOK_PUBLIC_DIR = 'picturebook';

/** 读取部署基址（Vite BASE_URL）；在无 Vite 注入的环境回退为当前文档相对路径。 */
function resolvePublicBaseUrl(): string {
  let base = FALLBACK_BASE_URL;
  try {
    const envBase = import.meta.env.BASE_URL;
    if (typeof envBase === 'string' && envBase.trim() !== '') {
      base = envBase.trim();
    }
  } catch {
    base = FALLBACK_BASE_URL;
  }
  if (base.includes('\\') || base.includes('?') || base.includes('#')) {
    base = FALLBACK_BASE_URL;
  }
  if (base === '.' || base === './') return './';
  return base.endsWith('/') ? base : `${base}/`;
}

function buildSampleAssetUrl(baseUrl: string, id: string, filename: string): string {
  return `${baseUrl}${PICTUREBOOK_PUBLIC_DIR}/${id}/${filename}`;
}

/** 8 本原版样书（4 种画风 × 每种 2 本），保持目录顺序。 */
export const picturebookSamples: readonly PicturebookSample[] = Object.freeze(
  SAMPLE_SEEDS.map((seed) => {
    const baseUrl = resolvePublicBaseUrl();
    return Object.freeze({
      id: seed.id,
      title: seed.title,
      styleId: seed.styleId,
      styleName: seed.styleName,
      coverUrl: buildSampleAssetUrl(baseUrl, seed.id, 'cover.webp'),
      htmlUrl: buildSampleAssetUrl(baseUrl, seed.id, 'template.html'),
    });
  }),
);

const SAMPLE_BY_ID: ReadonlyMap<string, PicturebookSample> = new Map(
  picturebookSamples.map((sample) => [sample.id, sample]),
);

const loadedHtmlCache = new Map<string, string>();
const loadingHtmlCache = new Map<string, Promise<string>>();

const UNKNOWN_SAMPLE_ERROR = '未知的绘本样书';
const LOAD_SAMPLE_ERROR = '绘本样书加载失败，请稍后重试';

async function fetchSampleHtml(sample: PicturebookSample): Promise<string> {
  if (typeof globalThis.fetch !== 'function') {
    throw new Error(LOAD_SAMPLE_ERROR);
  }

  let response: Response;
  try {
    response = await globalThis.fetch(sample.htmlUrl);
  } catch (cause) {
    throw new Error(LOAD_SAMPLE_ERROR, { cause });
  }

  if (!response || !response.ok) {
    throw new Error(LOAD_SAMPLE_ERROR);
  }

  try {
    const html = await response.text();
    if (typeof html !== 'string') {
      throw new Error('invalid response text');
    }
    return html;
  } catch (cause) {
    throw new Error(LOAD_SAMPLE_ERROR, { cause });
  }
}

/**
 * 按需读取单本样书的原始 HTML 文本。
 * 合法 id 且已在内存成功读取后直接复用；失败或进行中的请求不会缓存失败结果，可再次重试。
 */
export function loadPicturebookSample(id: string): Promise<string> {
  const sample = typeof id === 'string' ? SAMPLE_BY_ID.get(id) : undefined;
  if (!sample) {
    return Promise.reject(new Error(UNKNOWN_SAMPLE_ERROR));
  }

  const cached = loadedHtmlCache.get(sample.id);
  if (cached !== undefined) {
    return Promise.resolve(cached);
  }

  const pending = loadingHtmlCache.get(sample.id);
  if (pending) {
    return pending;
  }

  const request = fetchSampleHtml(sample)
    .then((html) => {
      loadedHtmlCache.set(sample.id, html);
      return html;
    })
    .finally(() => {
      loadingHtmlCache.delete(sample.id);
    });
  loadingHtmlCache.set(sample.id, request);
  return request;
}

const STORAGE_SHIM_SOURCE = `<script>(function(){function mem(){let s=Object.create(null);return {getItem:k=>Object.prototype.hasOwnProperty.call(s,k)?s[k]:null,setItem:(k,v)=>{s[k]=String(v)},removeItem:k=>{delete s[k]},clear:()=>{s=Object.create(null)},key:i=>Object.keys(s)[i]??null,get length(){return Object.keys(s).length}}}for(const k of ['localStorage','sessionStorage']){try{Object.defineProperty(window,k,{value:mem(),configurable:true})}catch(e){}}})();<\/script>`;

const CSP_META = `<meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline' 'unsafe-eval' blob:;style-src 'unsafe-inline';img-src data: blob:;font-src data:;media-src data: blob:;connect-src 'none';worker-src blob:;base-uri 'none';form-action 'none'">`;

/**
 * 为 sandbox iframe 的 srcdoc 注入 CSP 与内存存储 shim，并剥离外链 http(s) 样式标签。
 * 与拆解包 isolation/isolation.mjs 行为一致，兼容原 HTML 缺少 <head> 的样书（如 dino）。
 * 纯函数：不修改原始 HTML，下载/新页打开仍应使用原始文本。
 */
export function isolatePicturebookHtml(html: string): string {
  if (typeof html !== 'string' || html === '') return '';

  const cleaned = html.replace(/<link\b[^>]*(?:href\s*=\s*["']https?:\/\/)[^>]*>/gi, '');
  const tag = CSP_META + STORAGE_SHIM_SOURCE;

  if (/<head\b[^>]*>/i.test(cleaned)) {
    return cleaned.replace(/<head\b[^>]*>/i, (match) => match + tag);
  }

  if (/<html\b[^>]*>/i.test(cleaned)) {
    if (/<body\b[^>]*>/i.test(cleaned)) {
      return cleaned
        .replace(/<html\b[^>]*>/i, (match) => `${match}<head>${tag}`)
        .replace(/<body\b[^>]*>/i, (match) => `</head>${match}`);
    }
    return cleaned.replace(/<html\b[^>]*>/i, (match) => `${match}<head>${tag}</head>`);
  }

  return cleaned.replace(/<!doctype[^>]*>/i, (match) => `${match}<head>${tag}</head>`);
}
