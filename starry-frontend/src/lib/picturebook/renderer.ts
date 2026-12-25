/**
 * 第二课原创绘本：自包含离线单文件 HTML 渲染器（零外部依赖）。
 *
 * - 输出完整 HTML 文档，内联全部 CSS / JavaScript / SVG 占位插画，可离线双击打开。
 * - 所有来自模型的文字（书名、正文、场景描述、封底寄语、署名等）必须经过 escapeHtml 转义，
 *   渲染器不把任何模型文本拼进 <script> 或 style 属性，防止 XSS 注入。
 * - 包含：封面、正文每页 SVG 占位插画 + 场景描述 + 文字、封底寄语、小作者署名、
 *   上一页 / 下一页按钮、键盘左右键翻页、单双页切换、目录抽屉。
 */
import type {
  PicturebookCharacter,
  PicturebookDraft,
  PicturebookPage,
  PicturebookStyleKey,
} from './types.ts';

export function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface ScenePalette {
  sky: string;
  hillA: string;
  hillB: string;
  accent: string;
  sun: string;
  ink: string;
  cloud: string;
  placeholderList: string[];
}

const STYLE_SCENES: Record<PicturebookStyleKey, ScenePalette> = {
  'warm-handpainted': {
    sky: '#FDF4E6',
    hillA: '#A4B875',
    hillB: '#83BDD4',
    accent: '#F2A16F',
    sun: '#F6D27A',
    ink: '#5A4632',
    cloud: '#FFFDF8',
    placeholderList: ['#FBEEDB', '#F6E3C8', '#FCE9D6', '#F1E7D0', '#FAF0E0', '#F7E6D8'],
  },
  'fresh-geometric': {
    sky: '#EAF7FC',
    hillA: '#238A8E',
    hillB: '#78AE3C',
    accent: '#EC8734',
    sun: '#F8C62B',
    ink: '#23466B',
    cloud: '#FFFFFF',
    placeholderList: ['#DFF3FB', '#E7F7EF', '#FDEFC8', '#FCE4D2', '#E4F2F6', '#F6F1DC'],
  },
  'layered-paper': {
    sky: '#F6EBD3',
    hillA: '#194E47',
    hillB: '#58BED3',
    accent: '#E99654',
    sun: '#EACF83',
    ink: '#163755',
    cloud: '#FBF4E4',
    placeholderList: ['#E6F2EE', '#F3E9D4', '#DDEEF3', '#F7E6D8', '#EFE9DD', '#F4E4E7'],
  },
  'cinematic-3d': {
    sky: '#F7ECD9',
    hillA: '#274E41',
    hillB: '#287D79',
    accent: '#E7A044',
    sun: '#E9C781',
    ink: '#253B56',
    cloud: '#FFF8EE',
    placeholderList: ['#F7EAD4', '#E3EFEA', '#F1E2CE', '#E6ECF2', '#F5E6D8', '#EAE3D5'],
  },
  custom: {
    sky: '#FDF4E6',
    hillA: '#A4B875',
    hillB: '#83BDD4',
    accent: '#F2A16F',
    sun: '#F6D27A',
    ink: '#5A4632',
    cloud: '#FFFDF8',
    placeholderList: ['#FBEEDB', '#F6E3C8', '#FCE9D6', '#F1E7D0', '#FAF0E0', '#F7E6D8'],
  },
};

function resolveStyleKey(style: string): PicturebookStyleKey {
  return Object.prototype.hasOwnProperty.call(STYLE_SCENES, style)
    ? (style as PicturebookStyleKey)
    : 'warm-handpainted';
}

function sanitizeHexColor(value: string | undefined, fallback: string): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    const [r, g, b] = raw.slice(1).split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

function stars(count: number, startX: number, stepX: number, yOffset: number, color: string): string {
  let out = '';
  for (let i = 0; i < count; i += 1) {
    const x = startX + ((i * stepX) % 540);
    const y = 34 + ((i * 53 + yOffset) % 130);
    const r = i % 3 === 0 ? 5 : 3;
    out += `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="0.85"/>`;
  }
  return out;
}

function character(x: number, y: number, scale: number, palette: ScenePalette, flip: boolean): string {
  const dir = flip ? -1 : 1;
  const armX = x + dir * Math.round(62 * scale);
  return [
    `<g transform="translate(${x} ${y}) scale(${scale})">`,
    `<ellipse cx="0" cy="74" rx="46" ry="12" fill="${palette.ink}" opacity="0.14"/>`,
    `<rect x="-34" y="14" width="68" height="58" rx="28" fill="${palette.accent}"/>`,
    `<circle cx="0" cy="-16" r="34" fill="#FFF3DC" stroke="${palette.ink}" stroke-width="3"/>`,
    `<circle cx="-11" cy="-18" r="4.5" fill="${palette.ink}"/>`,
    `<circle cx="11" cy="-18" r="4.5" fill="${palette.ink}"/>`,
    `<path d="M -10 -4 Q 0 6 10 -4" fill="none" stroke="${palette.ink}" stroke-width="3" stroke-linecap="round"/>`,
    `<circle cx="-21" cy="-8" r="5" fill="${palette.accent}" opacity="0.55"/>`,
    `<circle cx="21" cy="-8" r="5" fill="${palette.accent}" opacity="0.55"/>`,
    `<line x1="${armX - x}" y1="30" x2="${armX - x + dir * 16}" y2="6" stroke="${palette.accent}" stroke-width="9" stroke-linecap="round"/>`,
    `</g>`,
  ].join('');
}

function hills(palette: ScenePalette, offset: number): string {
  const a = 40 + (offset % 3) * 16;
  return [
    `<path d="M0 420 L0 322 Q 150 ${262 + a} 320 330 T 640 308 L640 420 Z" fill="${palette.hillB}" opacity="0.78"/>`,
    `<path d="M0 420 L0 352 Q 190 ${306 + a} 380 360 T 640 344 L640 420 Z" fill="${palette.hillA}" opacity="0.92"/>`,
  ].join('');
}

function cloudShape(x: number, y: number, scale: number, color: string): string {
  return [
    `<g transform="translate(${x} ${y}) scale(${scale})" fill="${color}" opacity="0.9">`,
    `<ellipse cx="0" cy="0" rx="38" ry="20"/>`,
    `<ellipse cx="30" cy="4" rx="30" ry="16"/>`,
    `<ellipse cx="-28" cy="6" rx="26" ry="14"/>`,
    `</g>`,
  ].join('');
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function sanitizeImageDataUri(value: string | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return SAFE_DATA_IMAGE_RE.test(trimmed) ? trimmed : null;
}

function renderRealImage(dataUri: string, alt: string, className: string): string {
  return `<img class="${className}" src="${dataUri}" alt="${escapeHtml(alt)}" loading="eager" decoding="async">`;
}

function renderPageSvg(
  page: PicturebookPage,
  index: number,
  styleKey: PicturebookStyleKey,
): string {
  const realUri = sanitizeImageDataUri(page.imageDataUri);
  const pageNumber = Number.isInteger(page.pageNumber) ? page.pageNumber : index + 1;
  const sceneTitle = page.sceneTitle || `第${pageNumber}页`;
  if (realUri) {
    return renderRealImage(realUri, `第${pageNumber}页 ${sceneTitle} 插画`, 'pb-art-svg pb-art-img');
  }
  const palette = STYLE_SCENES[styleKey];
  const fallbackColor = palette.placeholderList[index % palette.placeholderList.length];
  const bg = sanitizeHexColor(page.placeholderColor, fallbackColor);
  const variant = index % 4;
  const parts: string[] = [];
  parts.push('<rect width="640" height="420" fill="' + palette.sky + '"/>');
  parts.push('<rect width="640" height="420" fill="' + bg + '" opacity="0.55"/>');
  if (variant === 1) {
    parts.push(`<circle cx="512" cy="86" r="42" fill="${palette.sun}"/>`);
    parts.push(`<circle cx="498" cy="78" r="40" fill="${palette.sky}" opacity="0.82"/>`);
    parts.push(stars(6, 46, 79, 18, palette.sun));
  } else if (variant === 3) {
    parts.push(`<circle cx="116" cy="88" r="36" fill="${palette.sun}" opacity="0.92"/>`);
    parts.push(cloudShape(450, 92, 1.05, palette.cloud));
    parts.push(stars(4, 260, 61, 42, palette.sun));
  } else {
    parts.push(`<circle cx="510" cy="92" r="46" fill="${palette.sun}"/>`);
    parts.push(cloudShape(160, 96, 1, palette.cloud));
    if (variant === 2) parts.push(cloudShape(398, 148, 0.8, palette.cloud));
  }
  if (variant === 2) {
    parts.push(`<circle cx="86" cy="70" r="28" fill="${palette.accent}" opacity="0.35"/>`);
    parts.push(`<circle cx="560" cy="172" r="20" fill="${palette.accent}" opacity="0.3"/>`);
  }
  parts.push(hills(palette, index));
  if (variant === 0) {
    parts.push(character(210, 250, 1.1, palette, false));
    parts.push(character(452, 268, 0.75, palette, true));
  } else if (variant === 1) {
    parts.push(character(330, 236, 1.25, palette, false));
  } else if (variant === 2) {
    parts.push(character(180, 278, 0.85, palette, false));
    parts.push(character(330, 246, 1.18, palette, true));
    parts.push(character(486, 288, 0.7, palette, false));
  } else {
    parts.push(character(260, 262, 1, palette, true));
    parts.push(character(440, 284, 0.68, palette, false));
  }
  parts.push(
    `<rect x="0" y="382" width="640" height="38" fill="${palette.ink}" opacity="0.06"/>`,
  );
  const label = `第 ${page.pageNumber} 页占位插画：${page.sceneTitle || '原创场景'}`;
  return [
    `<svg class="pb-art-svg" viewBox="0 0 640 420" role="img" aria-label="${escapeHtml(label)}" preserveAspectRatio="xMidYMid slice">`,
    `<title>${escapeHtml(label)}</title>`,
    ...parts,
    '</svg>',
  ].join('');
}

function renderCoverSvg(draft: PicturebookDraft, styleKey: PicturebookStyleKey): string {
  const realUri = sanitizeImageDataUri(draft.coverImage?.dataUri);
  if (realUri) {
    return renderRealImage(
      realUri,
      `《${draft.title || '我的原创绘本'}》封面插画`,
      'pb-art-svg pb-cover-art pb-art-img',
    );
  }
  const palette = STYLE_SCENES[styleKey];
  const parts: string[] = [];
  parts.push(`<rect width="640" height="440" fill="${palette.sky}"/>`);
  parts.push(`<circle cx="516" cy="102" r="58" fill="${palette.sun}"/>`);
  parts.push(stars(9, 42, 67, 26, palette.sun));
  parts.push(cloudShape(158, 112, 1.15, palette.cloud));
  parts.push(cloudShape(400, 164, 0.78, palette.cloud));
  parts.push(`<path d="M0 440 L0 330 Q 160 268 330 338 T 640 312 L640 440 Z" fill="${palette.hillB}" opacity="0.8"/>`);
  parts.push(`<path d="M0 440 L0 366 Q 200 320 390 372 T 640 352 L640 440 Z" fill="${palette.hillA}" opacity="0.94"/>`);
  parts.push(character(204, 286, 1.02, palette, false));
  parts.push(character(444, 302, 0.76, palette, true));
  parts.push(
    `<g transform="translate(320 196) rotate(-6)">`,
    `<rect x="-78" y="-54" width="156" height="108" rx="14" fill="#FFFDF7" stroke="${palette.ink}" stroke-width="4"/>`,
    `<line x1="0" y1="-54" x2="0" y2="54" stroke="${palette.ink}" stroke-width="3" opacity="0.65"/>`,
    `<rect x="-62" y="-32" width="46" height="10" rx="5" fill="${palette.accent}" opacity="0.8"/>`,
    `<rect x="-62" y="-8" width="38" height="8" rx="4" fill="${palette.hillA}" opacity="0.8"/>`,
    `<rect x="18" y="-32" width="44" height="10" rx="5" fill="${palette.hillB}" opacity="0.8"/>`,
    `<rect x="18" y="-8" width="32" height="8" rx="4" fill="${palette.accent}" opacity="0.7"/>`,
    `<circle cx="0" cy="54" r="11" fill="${palette.sun}"/>`,
    '</g>',
  );
  const label = `《${draft.title || '我的原创绘本'}》封面占位插画`;
  return [
    `<svg class="pb-art-svg pb-cover-art" viewBox="0 0 640 440" role="img" aria-label="${escapeHtml(label)}" preserveAspectRatio="xMidYMid slice">`,
    `<title>${escapeHtml(label)}</title>`,
    ...parts,
    '</svg>',
  ].join('');
}

function renderBackSvg(draft: PicturebookDraft, styleKey: PicturebookStyleKey): string {
  const realUri = sanitizeImageDataUri(draft.backCoverImage?.dataUri);
  if (realUri) {
    return renderRealImage(
      realUri,
      `《${draft.title || '我的原创绘本'}》封底插画`,
      'pb-art-svg pb-back-art pb-art-img',
    );
  }
  const palette = STYLE_SCENES[styleKey];
  const parts: string[] = [];
  parts.push(`<rect width="640" height="420" fill="${palette.sky}"/>`);
  parts.push(`<rect width="640" height="420" fill="${palette.hillB}" opacity="0.16"/>`);
  parts.push(`<circle cx="484" cy="104" r="48" fill="${palette.sun}"/>`);
  parts.push(`<circle cx="466" cy="94" r="44" fill="${palette.sky}" opacity="0.78"/>`);
  parts.push(stars(10, 48, 58, 40, palette.sun));
  parts.push(cloudShape(180, 132, 0.95, palette.cloud));
  parts.push(`<path d="M0 420 L0 330 Q 170 282 340 342 T 640 322 L640 420 Z" fill="${palette.hillB}" opacity="0.82"/>`);
  parts.push(`<path d="M0 420 L0 364 Q 210 326 400 372 T 640 356 L640 420 Z" fill="${palette.hillA}" opacity="0.94"/>`);
  parts.push(character(322, 266, 0.95, palette, false));
  const label = `《${draft.title || '我的原创绘本'}》封底占位插画`;
  return [
    `<svg class="pb-art-svg pb-back-art" viewBox="0 0 640 420" role="img" aria-label="${escapeHtml(label)}" preserveAspectRatio="xMidYMid slice">`,
    `<title>${escapeHtml(label)}</title>`,
    ...parts,
    '</svg>',
  ].join('');
}

function renderCharactersLine(characters: PicturebookCharacter[]): string {
  if (!Array.isArray(characters) || characters.length === 0) return '';
  const items = characters
    .map((c) => {
      const name = escapeHtml(c.name || '');
      const role = c.role ? `（${escapeHtml(c.role)}）` : '';
      const look = [c.appearance, c.outfit]
        .filter((v) => typeof v === 'string' && v.trim() !== '')
        .map((v) => escapeHtml(v))
        .join('；');
      const traits = c.traits ? `；${escapeHtml(c.traits)}` : '';
      return `<li><strong>${name}</strong>${role}${look ? `<span>${look}${traits}</span>` : traits ? `<span>${traits.replace(/^；/, '')}</span>` : ''}</li>`;
    })
    .join('');
  return `<section class="pb-characters" aria-label="登场角色"><h2>登场角色</h2><ul>${items}</ul></section>`;
}

function renderPageEntry(
  page: PicturebookPage,
  index: number,
  entryIndex: number,
  styleKey: PicturebookStyleKey,
): string {
  const pageNumber = Number.isInteger(page.pageNumber) ? page.pageNumber : index + 1;
  const sceneTitle = escapeHtml(page.sceneTitle || `第${pageNumber}页`);
  const text = escapeHtml(page.text || '');
  const visual = escapeHtml(page.visualDescription || '');
  const mood = typeof page.mood === 'string' && page.mood.trim() ? escapeHtml(page.mood.trim()) : '';
  const camera = typeof page.camera === 'string' && page.camera.trim() ? escapeHtml(page.camera.trim()) : '';
  const chips = [
    mood ? `<span class="pb-chip">氛围：${mood}</span>` : '',
    camera ? `<span class="pb-chip">镜头：${camera}</span>` : '',
  ].join('');
  return [
    `<article class="pb-entry pb-page" data-index="${entryIndex}" data-kind="page" data-page-number="${pageNumber}"${entryIndex === 0 ? '' : ' hidden'}>`,
    `<div class="pb-card pb-page-card">`,
    `<figure class="pb-illustration">`,
    renderPageSvg(page, index, styleKey),
    `<figcaption class="pb-page-badge">第 ${pageNumber} 页 · ${sceneTitle}</figcaption>`,
    `</figure>`,
    `<div class="pb-page-body">`,
    `<h2 class="pb-scene-title">${sceneTitle}</h2>`,
    `<p class="pb-page-text">${text}</p>`,
    `<div class="pb-scene-block">`,
    `<h3>场景描述</h3>`,
    `<p class="pb-scene-desc">${visual}</p>`,
    chips ? `<div class="pb-chips">${chips}</div>` : '',
    `</div>`,
    `</div>`,
    `</div>`,
    `</article>`,
  ].join('');
}

function renderToc(
  draft: PicturebookDraft,
  pages: PicturebookPage[],
): string {
  const items: string[] = [];
  items.push(
    `<li><button type="button" class="pb-toc-item" data-goto="0"><span class="pb-toc-num">封面</span><span class="pb-toc-title">${escapeHtml(draft.title || '我的原创绘本')}</span></button></li>`,
  );
  pages.forEach((page, i) => {
    const pageNumber = Number.isInteger(page.pageNumber) ? page.pageNumber : i + 1;
    items.push(
      `<li><button type="button" class="pb-toc-item" data-goto="${i + 1}"><span class="pb-toc-num">第 ${pageNumber} 页</span><span class="pb-toc-title">${escapeHtml(page.sceneTitle || `第${pageNumber}页`)}</span></button></li>`,
    );
  });
  items.push(
    `<li><button type="button" class="pb-toc-item" data-goto="${pages.length + 1}"><span class="pb-toc-num">封底</span><span class="pb-toc-title">封底寄语</span></button></li>`,
  );
  return [
    `<aside class="pb-toc" id="pb-toc" aria-label="目录" hidden>`,
    `<div class="pb-toc-head"><h2>目录</h2><button type="button" class="pb-icon-btn" id="pb-toc-close" aria-label="关闭目录">×</button></div>`,
    `<ol class="pb-toc-list">${items.join('')}</ol>`,
    `</aside>`,
    `<div class="pb-backdrop" id="pb-backdrop" hidden></div>`,
  ].join('');
}

const READER_CSS = `
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  min-height: 100vh;
  background: linear-gradient(160deg, #FBF4E8 0%, #F3EADB 45%, #EAF1EE 100%);
  color: #2F3A34;
  font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif;
  line-height: 1.7;
}
button { font: inherit; color: inherit; }
.pb-app { max-width: 1180px; margin: 0 auto; padding: 18px 18px 36px; }
.pb-toolbar {
  display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
  padding: 10px 14px; margin-bottom: 18px;
  background: rgba(255, 253, 248, 0.9); border: 1px solid #E7DCC8; border-radius: 18px;
  box-shadow: 0 6px 18px rgba(72, 58, 36, 0.06);
}
.pb-toolbar-right { display: flex; align-items: center; gap: 10px; margin-left: auto; flex-wrap: wrap; }
.pb-brand { font-weight: 700; letter-spacing: 0.04em; color: #6A563E; }
.pb-author { font-size: 14px; color: #7A6B58; }
.pb-progress { font-size: 14px; color: #6A563E; min-width: 96px; text-align: center; }
.pb-btn, .pb-icon-btn {
  cursor: pointer; border: 1px solid #DCCCB3; background: #FFFDF7; border-radius: 999px;
  padding: 8px 18px; font-size: 15px; transition: background 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}
.pb-btn:hover:not(:disabled), .pb-icon-btn:hover { background: #FBEFD9; box-shadow: 0 3px 10px rgba(90, 70, 40, 0.12); }
.pb-btn:active:not(:disabled) { transform: translateY(1px); }
.pb-btn:disabled { opacity: 0.42; cursor: not-allowed; }
.pb-btn:focus-visible, .pb-icon-btn:focus-visible, .pb-toc-item:focus-visible { outline: 3px solid #E7A044; outline-offset: 2px; }
.pb-icon-btn { padding: 4px 12px; font-size: 20px; line-height: 1.2; }
.pb-stage { display: grid; grid-template-columns: minmax(0, 1fr); gap: 22px; align-items: start; }
.pb-stage.is-double { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.pb-entry[hidden] { display: none !important; }
.pb-card, .pb-cover, .pb-backcard {
  background: #FFFDF8; border: 1px solid #E8DCC8; border-radius: 22px; overflow: hidden;
  box-shadow: 0 12px 30px rgba(72, 58, 36, 0.10);
}
.pb-cover { position: relative; display: flex; flex-direction: column; }
.pb-illustration { margin: 0; position: relative; background: #F4E9D8; }
.pb-art-svg { display: block; width: 100%; height: auto; max-height: 460px; }
.pb-art-img { object-fit: cover; object-position: center; aspect-ratio: 3 / 2; }
.pb-cover-art { max-height: 520px; }
.pb-page-badge {
  position: absolute; left: 14px; top: 14px; background: rgba(255, 253, 248, 0.92);
  border: 1px solid #E8DCC8; color: #6A563E; font-size: 13px; padding: 4px 12px; border-radius: 999px;
}
.pb-cover-body { padding: 26px 26px 30px; text-align: center; }
.pb-cover-kicker { font-size: 13px; letter-spacing: 0.18em; color: #9A8669; margin: 0 0 8px; }
.pb-title { font-size: clamp(26px, 4vw, 40px); line-height: 1.25; margin: 0 0 8px; color: #3C3226; letter-spacing: 0.02em; word-break: break-word; }
.pb-subtitle { font-size: 17px; color: #7A6B58; margin: 0 0 14px; word-break: break-word; }
.pb-cover-sign { font-size: 15px; color: #6A563E; margin: 0; }
.pb-cover-tags { display: flex; justify-content: center; gap: 8px; flex-wrap: wrap; margin-top: 14px; }
.pb-tag { font-size: 13px; padding: 4px 12px; border-radius: 999px; background: #F4EAD8; color: #6A563E; border: 1px solid #E8DCC8; }
.pb-page-body { padding: 22px 24px 26px; }
.pb-scene-title { margin: 0 0 10px; font-size: 21px; color: #3C3226; word-break: break-word; }
.pb-page-text { margin: 0 0 18px; font-size: 18px; line-height: 1.9; color: #3A463F; white-space: pre-wrap; word-break: break-word; }
.pb-scene-block { background: #F9F3E8; border: 1px dashed #E3D4BC; border-radius: 14px; padding: 12px 14px; }
.pb-scene-block h3 { margin: 0 0 6px; font-size: 13px; color: #9A8669; letter-spacing: 0.06em; font-weight: 600; }
.pb-scene-desc { margin: 0; font-size: 15px; color: #5C5244; line-height: 1.8; white-space: pre-wrap; word-break: break-word; }
.pb-chips { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
.pb-chip { font-size: 13px; background: #FFFDF8; border: 1px solid #E3D4BC; border-radius: 999px; padding: 3px 10px; color: #6A563E; }
.pb-backcard { padding: 0; }
.pb-back-body { padding: 24px 26px 28px; }
.pb-back-quote { margin: 0 0 16px; padding: 16px 18px; background: #F9F3E8; border-left: 5px solid #E7A044; border-radius: 12px; font-size: 17px; color: #4A3F30; white-space: pre-wrap; word-break: break-word; }
.pb-back-section { margin-top: 16px; }
.pb-back-section h2 { font-size: 15px; margin: 0 0 6px; color: #9A8669; letter-spacing: 0.06em; }
.pb-back-section p { margin: 0; font-size: 15px; color: #5C5244; white-space: pre-wrap; word-break: break-word; }
.pb-characters { margin-top: 16px; }
.pb-characters h2 { font-size: 15px; margin: 0 0 8px; color: #9A8669; letter-spacing: 0.06em; }
.pb-characters ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.pb-characters li { background: #F9F3E8; border-radius: 12px; padding: 9px 12px; font-size: 14px; color: #5C5244; }
.pb-characters strong { color: #3C3226; margin-right: 4px; }
.pb-characters span { display: block; margin-top: 2px; }
.pb-signature { margin-top: 20px; padding-top: 14px; border-top: 1px dashed #E3D4BC; font-size: 14px; color: #7A6B58; text-align: right; }
.pb-controls { display: flex; justify-content: center; align-items: center; gap: 14px; margin-top: 26px; }
.pb-controls .pb-btn { min-width: 116px; padding: 10px 22px; font-weight: 600; }
.pb-toc {
  position: fixed; top: 0; right: 0; bottom: 0; width: min(340px, 88vw); z-index: 40;
  background: #FFFDF8; border-left: 1px solid #E8DCC8; box-shadow: -12px 0 32px rgba(60, 46, 26, 0.16);
  padding: 18px 16px; overflow-y: auto;
}
.pb-toc[hidden] { display: none !important; }
.pb-toc-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.pb-toc-head h2 { margin: 0; font-size: 18px; color: #3C3226; }
.pb-toc-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.pb-toc-item {
  width: 100%; text-align: left; cursor: pointer; border: 1px solid #E8DCC8; background: #FFFDF7;
  border-radius: 12px; padding: 10px 12px; display: flex; gap: 10px; align-items: baseline;
}
.pb-toc-item:hover { background: #FBEFD9; }
.pb-toc-num { font-size: 13px; color: #9A8669; flex: none; min-width: 58px; }
.pb-toc-title { font-size: 15px; color: #3C3226; word-break: break-word; }
.pb-backdrop { position: fixed; inset: 0; background: rgba(43, 34, 22, 0.34); z-index: 30; }
.pb-backdrop[hidden] { display: none !important; }
@media (max-width: 760px) {
  .pb-app { padding: 12px 12px 28px; }
  .pb-stage.is-double { grid-template-columns: minmax(0, 1fr); }
  .pb-author { display: none; }
  .pb-page-text { font-size: 17px; }
}
@media print {
  .pb-toolbar, .pb-controls, .pb-toc, .pb-backdrop { display: none !important; }
  .pb-entry[hidden] { display: block !important; }
  .pb-stage.is-double { grid-template-columns: 1fr 1fr; }
  body { background: #FFFFFF; }
}
`;

const READER_JS = `
(function () {
  'use strict';
  var stage = document.getElementById('pb-stage');
  if (!stage) return;
  var entries = Array.prototype.slice.call(stage.querySelectorAll('.pb-entry'));
  var total = entries.length;
  if (total === 0) return;
  var progress = document.getElementById('pb-progress');
  var prevBtn = document.getElementById('pb-prev');
  var nextBtn = document.getElementById('pb-next');
  var tocToggle = document.getElementById('pb-toc-toggle');
  var toc = document.getElementById('pb-toc');
  var backdrop = document.getElementById('pb-backdrop');
  var tocClose = document.getElementById('pb-toc-close');
  var modeToggle = document.getElementById('pb-mode-toggle');
  var current = 0;
  var doubleMode = false;

  function pageCount() { return Math.max(0, total - 2); }

  function visibleIndexes(idx) {
    if (!doubleMode) return [idx];
    if (idx <= 0) return [0];
    if (idx >= total - 1) return [total - 1];
    var start = idx % 2 === 1 ? idx : idx - 1;
    if (start < 1) start = 1;
    if (start + 1 <= total - 2) return [start, start + 1];
    return [start];
  }

  function render() {
    var visible = visibleIndexes(current);
    if (visible.indexOf(current) === -1) current = visible[0];
    for (var i = 0; i < entries.length; i += 1) {
      entries[i].hidden = visible.indexOf(i) === -1;
    }
    stage.classList.toggle('is-double', doubleMode);
    if (progress) {
      if (current === 0) progress.textContent = '封面';
      else if (current === total - 1) progress.textContent = '封底';
      else progress.textContent = '第 ' + current + ' / ' + pageCount() + ' 页';
    }
    if (prevBtn) prevBtn.disabled = current <= 0;
    if (nextBtn) nextBtn.disabled = current >= total - 1;
    if (modeToggle) {
      modeToggle.setAttribute('aria-pressed', doubleMode ? 'true' : 'false');
      modeToggle.textContent = doubleMode ? '单页阅读' : '双页阅读';
    }
  }

  function go(target) {
    var next = target;
    if (next < 0) next = 0;
    if (next > total - 1) next = total - 1;
    current = next;
    render();
  }

  function step(direction) {
    var visible = visibleIndexes(current);
    var target;
    if (doubleMode && visible.length === 2) {
      target = direction > 0 ? visible[visible.length - 1] + 1 : visible[0] - 1;
    } else {
      target = current + direction;
    }
    go(target);
  }

  function setToc(open) {
    if (toc) toc.hidden = !open;
    if (backdrop) backdrop.hidden = !open;
    if (tocToggle) tocToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (tocClose && open) tocClose.focus();
  }

  if (prevBtn) prevBtn.addEventListener('click', function () { step(-1); });
  if (nextBtn) nextBtn.addEventListener('click', function () { step(1); });
  if (modeToggle) modeToggle.addEventListener('click', function () { doubleMode = !doubleMode; render(); });
  if (tocToggle) tocToggle.addEventListener('click', function () { setToc(toc ? toc.hidden : false); });
  if (tocClose) tocClose.addEventListener('click', function () { setToc(false); if (tocToggle) tocToggle.focus(); });
  if (backdrop) backdrop.addEventListener('click', function () { setToc(false); });
  if (toc) {
    toc.addEventListener('click', function (event) {
      var node = event.target;
      while (node && node !== toc && !(node.getAttribute && node.getAttribute('data-goto'))) {
        node = node.parentNode;
      }
      if (!node || node === toc) return;
      var raw = node.getAttribute('data-goto');
      var target = parseInt(raw, 10);
      if (!isNaN(target)) { go(target); setToc(false); }
    });
  }
  document.addEventListener('keydown', function (event) {
    if (event.key === 'ArrowRight') { event.preventDefault(); step(1); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); step(-1); }
    else if (event.key === 'Escape' && toc && !toc.hidden) { setToc(false); }
  });
  render();
})();
`;

/**
 * 渲染完整、自包含、可离线打开的单文件 HTML 绘本。
 * 所有来自模型 / 用户的文本均经过 HTML 转义；页面中不包含任何外部链接依赖。
 */

/* --------------------------------------------------------------------------
 * Skill V2.4 完整真图成书阅读器（仅在 isPlaceholderArt === false 且全书真图合法时启用）
 * 内联原版 brand.css + stage.css + base64 starry-logo.png，零外部链接、离线双击可开。
 * ------------------------------------------------------------------------ */

const STARRY_LOGO_DATA_URI = 'data:image/png;base64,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M/0eX7sgdAgAQMfU149LSTp36MSG/7jpil093l03Nk6uXpSDaEDOmTsX1JeLL974371TXbo+IVPfHfdRnr93fImW5zKzr99c0+faLFOAXXbOn1/aLdHS/W6TD992ex7L8zc9ij5/9af2WpU9LYCOGDRx0f+rUGq8m0ZLqpLUNXSmApCStEzut3tFdMeK5Oj/hg4EFKJhExccHCs+3iw6weUDQud5xybJF7tFc7tH3X+fz7siAABozcDa+ftVpOxZFfH7z811wfLJ1T8KnQOlaejEhlvddFLoHEAOfbqxrvovoUPsaGhy/lfcbYbafmPuy0pEhzYmR63JZS4gVyjQy8yxc148W9J1226jPH/v+FItz2V6tHl95ad49zly5dsrnu+xKdptlkknSHktz58115irDu/12C7EBdAJRtQu7bm5ZcNwi2yku0ZKOjh0pvzxJyS7V67F3So2L12S/MKboRMBxWToxfPfH5vVRNJQNw2T9P48jXa5/q7I/ihp8foN0aJHfjJyfZ5mAwDQJkMmNfzQpEtD5+iAzZZIHLg8OZInxCEnqpILjjLXB0PnAHJlc6LlD6uSY18LnSOdocn5x7nbLZJ6ZFtr5icur635fR5iATlBgV5mxs9VYlPziw9LOkyiPN/2RCVcnstMo26uruRRKcipWilavfL1Cy2yS9TqlYidV56b7J6WuPmMa4/o83J78gLoXIMvurOvRV0HReaDXBos6QhJe4TO1Qk2yexhc61000qlWhp5NDvQuaountfPE4lhko4w10ckfUjSB9SB96eb9Jqb/qvYHpf0qMkfaUl1/fMDlx31eifFBgCg05nJhkxseFJb/ltYrGY21lV/OXQIAEBuDJu08MhY8Z2S9m5tjUu3rqirPiWPsYBOR4Feho675cXPu2sR5fl7x5d0eS4tuLmmsjrLJKDTfH3l64M80jSTfWr7PZ1Wnr9pskn7DNj72qQUdzAugByx2tpokAZ+NIrtULl/zFyHuHSwTB+V1D10vla8IOnvkv4m6VFPRI81v9j70VXTBzQHzgWUHautjYZpQP+4OTootmjvyLSbpD3lvoe2uVDP5etktlGuNea+xqLE610S3Z7hcewAgGI0dGLDSDctDJ2jI1w+eEVdzQOhcwAAcmdw7YLDopTfK6nPznv9iWhzy8D7f3Ts23kPBnQiCvQyddycF+ZLtqVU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';

const V24_BRAND_CSS = '/* 真实 Starry Logo 与作者署名；只影响左上角。 */\n.brand{min-width:0;letter-spacing:.035em}\n.brand .vis-logo{display:block;width:174px;max-width:100%;height:auto;object-fit:contain}\n.brand small{display:block;margin-top:5px;color:#82796b;font-size:11px;font-weight:400;letter-spacing:.055em;white-space:nowrap}\n@media(max-width:760px){.brand .vis-logo{width:122px}.brand small{font-size:10px;margin-top:3px}}\n@media(max-width:360px){.brand .vis-logo{width:108px}.brand small{font-size:9px}}\n@media(max-height:490px) and (orientation:landscape){.brand small{display:none}}';

const V24_STAGE_CSS = '/* Starry 统一阅读舞台：暖白艺廊极简背景；仅外部阅读器。 */\nbody{background:#f8f7f4;isolation:isolate}\n.ambient{position:fixed;inset:0;z-index:-2;overflow:hidden;pointer-events:none;background:radial-gradient(ellipse at 50% 40%,#fdfcf9 0%,#faf9f6 48%,#f2f0eb 100%)}\n.ambient-image,.ambient:after{display:none!important}\n.viewport{filter:drop-shadow(0 3px 5px rgba(52,44,34,.08)) drop-shadow(0 16px 25px rgba(52,44,34,.14))}\n@media print{.ambient{display:none}body{background:white}}';

const V24_READER_CSS = `
*{box-sizing:border-box}
:root{color-scheme:light;--ink:#514236;--paper:#fcf5e8;--border:#cbbda7;--accent:#b15b5a}
html,body{margin:0;min-height:100%;color:var(--ink);font-family:"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif}
body{min-height:100dvh;display:flex;flex-direction:column;overflow-x:hidden}
header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:13px clamp(12px,3vw,42px) 6px}
.tools{display:flex;gap:7px;align-items:center;justify-content:flex-end;flex-wrap:wrap}
button{border:1px solid #c9c2b6;border-radius:24px;background:#fffdf9e6;color:#554d44;font:inherit;font-size:13px;font-weight:500;padding:9px 15px;cursor:pointer;min-height:38px;transition:background .16s ease,border-color .16s ease}
button:hover:not(:disabled){background:#f3eee6;border-color:#b7ad9d}
button:focus-visible{outline:3px solid #87a4be;outline-offset:2px}
button:disabled{opacity:.38;cursor:default}
main{flex:1;display:grid;place-items:center;min-height:0;padding:15px 9px}
/* 插画是方的，顶着书页的上、左、右三边铺满，不留白边；字印在插画下面那一条里。--tall 是书页的高 ÷ 宽，宽度从能用的高度倒推。 */
.shelf{--page-size:min(46vw,650px,calc((100dvh - 157px) / var(--tall)));width:calc(var(--page-size) * 2);max-width:96vw;display:flex;justify-content:center;perspective:1800px}
.viewport{width:100%;aspect-ratio:var(--spread);position:relative;transition:width .24s ease;touch-action:pan-y}
.viewport.closed{width:50%;aspect-ratio:var(--page)}
.book{width:100%;height:100%;position:relative;isolation:isolate}
.spread{position:absolute;inset:0;overflow:hidden;border-radius:5px 8px 8px 5px;border:1px solid #c4b7a2;background:#f8eedf;box-shadow:0 3px 0 #d1c0a6,0 6px 0 #ad9d85}
.leaf{position:absolute;top:0;height:100%;width:50%;overflow:hidden;background:#faefdb}
.leaf.left{left:0}.leaf.right{right:0}
.closed .leaf,.single .leaf{width:100%;left:0}
.page{position:relative;width:100%;height:100%;overflow:hidden;container-type:inline-size;background:#f8eedf;isolation:isolate;display:flex;flex-direction:column}
.art{display:block;width:100%;height:100%;object-fit:cover;user-select:none;-webkit-user-drag:none}
.page.is-cover{background:linear-gradient(180deg,#fcf5e8 0%,#f7ecda 100%)}
.cover-title{flex:0 0 auto;min-height:calc((var(--tall) - 1) * 100cqw);display:flex;flex-direction:column;justify-content:center;padding:2.4% 6% 2%;color:#533f6b;text-align:center;text-shadow:0 1px #fff6e6;z-index:3}
.cover-title .tag{display:block;font-size:2.6cqw;letter-spacing:.14em;color:#526b54;font-weight:600}
.cover-title h1{font-family:"Kaiti SC","STKaiti","KaiTi","Noto Serif CJK SC",serif;font-size:clamp(16px,7.2cqw,48px);line-height:1.18;letter-spacing:.03em;margin:1.2% 0 0;font-weight:900;color:#4a375c;word-break:break-word}
.cover-title .by{font-size:2.8cqw;letter-spacing:.1em;margin:1.4% 0 0;color:#655141;font-weight:600}
.cover-art-frame{flex:1 1 0;min-height:0}
.page.story{background:#f8eedf}
.story-art-frame{flex:0 1 100cqw;min-height:0}
.copy{flex:1 0 auto;max-height:60cqw;overflow-y:auto;display:flex;flex-direction:column;padding:2% 6.5% .4%;background:#f8eedf;font-family:"Songti SC","Noto Serif CJK SC","STSong","SimSun",serif;font-size:clamp(11px,3.15cqw,20px);line-height:1.48;letter-spacing:.015em;font-weight:500;color:#48392f;line-break:strict;overflow-wrap:anywhere}
.copy p{margin:0 0 .3em;text-wrap:pretty}
.copy p:first-child{margin-top:auto}.copy p:last-child{margin-bottom:auto}
.folio{flex:none;align-self:flex-end;margin:0 3.4% 1.4%;font-size:max(8px,2.2cqw);line-height:1.25;font-weight:600;letter-spacing:.07em;color:#695b49;background:#fff8e5e6;border:1px solid #e2d4bc;padding:.24em .6em;border-radius:1em;pointer-events:none}
.left .folio{align-self:flex-start}
.page.is-back{background:linear-gradient(180deg,#faf1e2 0%,#f4e8d3 100%)}
.back-art-frame{flex:1 1 0;min-height:0}
.back-title{flex:0 0 auto;min-height:calc((var(--tall) - 1) * 100cqw);display:flex;flex-wrap:wrap;align-items:center;align-content:center;justify-content:center;gap:1.4cqw 3.4cqw;padding:2.4% 7%;text-align:center;font-family:"Kaiti SC","STKaiti","KaiTi","Songti SC","Noto Serif CJK SC",serif;color:#5a4668}
.back-title p{flex:0 0 100%;font-size:clamp(13px,4.2cqw,26px);line-height:1.4;font-weight:700;margin:0;text-shadow:0 1px #fff7e8;word-break:break-word;white-space:pre-wrap}
.back-title small{display:block;font-family:"PingFang SC","Noto Sans CJK SC",sans-serif;color:#685c4d;font-size:2.6cqw;line-height:1.6;letter-spacing:.07em}
.back-title .back-logo{display:block;width:22cqw;max-width:128px;height:auto;object-fit:contain;opacity:.92}
.crease{position:absolute;z-index:5;top:0;bottom:0;left:50%;width:4%;transform:translateX(-50%);background:linear-gradient(90deg,transparent,#4d382513 24%,#36271d43 48%,#fff6df62 51%,#543e2512 74%,transparent);pointer-events:none}
.crease:after{content:"";position:absolute;left:50%;height:100%;width:1px;background:#72604840}
.static-half,.turn-sheet,.face{position:absolute;top:0;bottom:0;width:50%;overflow:hidden}
.static-half{z-index:6}.static-half.left{left:0}.static-half.right{right:0}
.turn-sheet{width:50%;z-index:8;transform-style:preserve-3d;overflow:visible;pointer-events:none}
.turn-sheet.forward{left:50%;transform-origin:left center;animation:forward .55s cubic-bezier(.35,.64,.2,1) forwards}
.turn-sheet.backward{left:0;transform-origin:right center;animation:backward .55s cubic-bezier(.35,.64,.2,1) forwards}
.face{width:100%;inset:0;backface-visibility:hidden;box-shadow:0 0 20px #46352355}
.face.reverse{transform:rotateY(180deg)}
@keyframes forward{to{transform:rotateY(-180deg)}}@keyframes backward{to{transform:rotateY(180deg)}}
.fade{animation:fade .24s ease-out}@keyframes fade{from{opacity:.55;transform:translateY(2px)}to{opacity:1;transform:translateY(0)}}
footer{display:flex;justify-content:center;align-items:center;gap:9px;padding:9px 12px 14px;flex-wrap:wrap}
.status{font-size:13px;color:#776754;min-width:96px;text-align:center;font-variant-numeric:tabular-nums;white-space:nowrap}
.single .shelf{--page-size:min(94vw,650px,calc((100dvh - 157px) / var(--tall)));width:var(--page-size)}
.single .viewport,.single .viewport.closed{width:100%;aspect-ratio:var(--page)}
.reading header{display:none}
.reading .shelf{--page-size:min(47vw,770px,calc((100dvh - 78px) / var(--tall)))}
.reading.single .shelf{--page-size:min(95vw,770px,calc((100dvh - 78px) / var(--tall)))}
.toc-drawer{position:fixed;top:0;right:0;bottom:0;width:min(320px,88vw);z-index:40;background:#fffdf9;border-left:1px solid #d5cab8;box-shadow:-12px 0 32px rgba(52,44,34,.14);padding:18px 16px;overflow-y:auto;display:flex;flex-direction:column;gap:12px}
.toc-drawer[hidden]{display:none!important}
.toc-head{display:flex;align-items:center;justify-content:space-between}
.toc-head h2{margin:0;font-size:16px;font-weight:700;color:#514236;letter-spacing:.04em}
.toc-close{min-height:34px;padding:4px 12px;font-size:18px;line-height:1}
.toc-list{list-style:none;margin:0;padding:0;display:grid;gap:7px}
.toc-item{width:100%;text-align:left;border-radius:14px;padding:10px 12px;display:flex;gap:10px;align-items:baseline;border:1px solid #dfd6c7;background:#fffdf9}
.toc-item[aria-current="true"]{background:#f4ece0;border-color:#b7ad9d;font-weight:600}
.toc-num{font-size:12px;color:#82796b;flex:none;min-width:42px;font-variant-numeric:tabular-nums}
.toc-label{font-size:13px;color:#514236;word-break:break-word}
.toc-backdrop{position:fixed;inset:0;background:rgba(43,34,22,.28);z-index:30}
.toc-backdrop[hidden]{display:none!important}
.notice{position:fixed;z-index:20;bottom:74px;left:50%;transform:translateX(-50%);padding:10px 16px;border-radius:18px;background:#5e5143;color:white;box-shadow:0 5px 20px #0002;font-size:13px;max-width:90vw;display:none}.notice.show{display:block}
@media(max-width:760px){header{padding:10px 12px}.tools{gap:4px}button{min-height:40px;padding:8px 12px;font-size:12px}main{padding:8px 6px}.shelf{--page-size:min(47vw,calc((100dvh - 145px) / var(--tall)))}.single .shelf{--page-size:min(96vw,calc((100dvh - 145px) / var(--tall)))}.status{min-width:76px;font-size:12px}footer{padding:7px 8px 14px;gap:6px}.reading .shelf{--page-size:min(47vw,calc((100dvh - 80px) / var(--tall)))}.reading.single .shelf{--page-size:min(97vw,calc((100dvh - 80px) / var(--tall)))}}
@media(max-width:480px){.tools button{padding:7px 9px;font-size:11px}.copy{font-weight:550}}
@media(max-height:490px) and (orientation:landscape){header{padding:5px 8px}footer{padding:3px 7px}button{min-height:29px;padding:4px 9px}main{padding:5px}.shelf{--page-size:min(46vw,calc((100dvh - 90px) / var(--tall)))}.single .shelf{--page-size:min(94vw,calc((100dvh - 90px) / var(--tall)))}}
@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation-duration:.01s!important;transition-duration:.01s!important}}
@media print{header,footer,.toc-drawer,.toc-backdrop{display:none!important}body{background:white}main{display:block}.shelf{width:100%}.viewport{filter:none}.crease{display:none}}
`.trim();

const V24_READER_JS = `
(function(){
  'use strict';
  var source = document.getElementById('book-source');
  var viewport = document.querySelector('.viewport');
  var book = document.querySelector('.book');
  var prev = document.getElementById('prev');
  var next = document.getElementById('next');
  var status = document.getElementById('status');
  var mode = document.getElementById('mode');
  var clean = document.getElementById('clean');
  var exitBtn = document.getElementById('exit');
  var fullBtn = document.getElementById('full');
  var tocToggle = document.getElementById('toc-open');
  var toc = document.getElementById('toc-drawer');
  var tocClose = document.getElementById('toc-close');
  var tocBackdrop = document.getElementById('toc-backdrop');
  if (!source || !viewport || !book) return;
  var pages = Array.prototype.slice.call(source.children);
  if (pages.length < 2) return;
  var last = pages.length - 1;
  var storyCount = Math.max(0, last - 1);
  var mq = window.matchMedia('(max-width: 760px) and (orientation: portrait)');
  var single = mq.matches;
  var current = 0;
  var busy = false;
  var down = null;
  var manualMode = false;
  var toastTimer = null;

  function isClosed(i) { return i === 0 || i === last; }
  function spreadStart(i) { return isClosed(i) ? i : (i % 2 === 0 ? i - 1 : i); }
  function visibleIds(i) {
    if (single || isClosed(i)) return [i];
    var s = spreadStart(i);
    var out = [s];
    if (s + 1 < last) out.push(s + 1);
    return out;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + String(n); }
  function clearNode(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }
  function clonePage(i) {
    return pages[i].cloneNode(true);
  }
  function buildSpread(i, fade) {
    var ids = visibleIds(i);
    var spread = document.createElement('div');
    spread.className = fade ? 'spread fade' : 'spread';
    for (var k = 0; k < ids.length; k += 1) {
      var leaf = document.createElement('section');
      leaf.className = 'leaf ' + (k === 0 ? 'left' : 'right');
      leaf.appendChild(clonePage(ids[k]));
      spread.appendChild(leaf);
    }
    if (ids.length === 2) {
      var crease = document.createElement('div');
      crease.className = 'crease';
      spread.appendChild(crease);
    }
    return spread;
  }
  function setToc(open) {
    if (!toc || !tocBackdrop) return;
    toc.hidden = !open;
    tocBackdrop.hidden = !open;
    if (tocToggle) tocToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && tocClose) tocClose.focus();
  }
  function sync() {
    var ids = visibleIds(current);
    document.body.classList.toggle('single', single);
    viewport.classList.toggle('closed', ids.length === 1);
    if (mode) {
      mode.textContent = single ? '双页' : '单页';
      mode.setAttribute('aria-label', single ? '切换双页阅读' : '切换单页阅读');
    }
    if (prev) prev.disabled = busy || current === 0;
    if (next) next.disabled = busy || current === last;
    if (status) {
      if (current === 0) status.textContent = '封面';
      else if (current === last) status.textContent = '封底';
      else status.textContent = ids.map(pad2).join('–') + ' / ' + String(storyCount) + ' 页';
    }
    if (toc) {
      var items = toc.querySelectorAll('[data-goto]');
      for (var i = 0; i < items.length; i += 1) {
        var idx = Number(items[i].getAttribute('data-goto'));
        items[i].setAttribute('aria-current', ids.indexOf(idx) !== -1 ? 'true' : 'false');
      }
    }
    var labels = [];
    for (var j = 0; j < ids.length; j += 1) {
      var lb = pages[ids[j]].getAttribute('aria-label');
      if (lb) labels.push(lb);
    }
    book.setAttribute('aria-label', labels.join('、'));
  }
  function render(fade) {
    clearNode(book);
    book.appendChild(buildSpread(current, Boolean(fade)));
    sync();
  }
  function go(i) {
    var target = Math.max(0, Math.min(last, i));
    if (busy || target === current) return;
    var old = current;
    var oldStart = spreadStart(old);
    var newStart = spreadStart(target);
    var forward = target > old;
    var animate = !single && visibleIds(old).length === 2 && visibleIds(target).length === 2 && Math.abs(oldStart - newStart) === 2;
    current = target;
    if (animate) {
      busy = true;
      var oldStatic = forward ? oldStart : oldStart + 1;
      var frontIdx = forward ? oldStart + 1 : oldStart;
      var backIdx = forward ? newStart : newStart + 1;
      clearNode(book);
      book.appendChild(buildSpread(current, false));
      var staticHalf = document.createElement('div');
      staticHalf.className = 'static-half ' + (forward ? 'left' : 'right');
      staticHalf.setAttribute('aria-hidden', 'true');
      staticHalf.appendChild(clonePage(oldStatic));
      book.appendChild(staticHalf);
      var turnSheet = document.createElement('div');
      turnSheet.className = 'turn-sheet ' + (forward ? 'forward' : 'backward');
      turnSheet.setAttribute('aria-hidden', 'true');
      var faceFront = document.createElement('div');
      faceFront.className = 'face ' + (forward ? 'right' : 'left');
      faceFront.appendChild(clonePage(frontIdx));
      var faceBack = document.createElement('div');
      faceBack.className = 'face reverse ' + (forward ? 'left' : 'right');
      faceBack.appendChild(clonePage(backIdx));
      turnSheet.appendChild(faceFront);
      turnSheet.appendChild(faceBack);
      book.appendChild(turnSheet);
      sync();
      var done = false;
      var complete = function() {
        if (done) return;
        done = true;
        busy = false;
        render(false);
      };
      turnSheet.addEventListener('animationend', complete, { once: true });
      setTimeout(complete, 750);
    } else {
      render(true);
    }
  }
  function step(d) {
    if (busy) return;
    if (single || isClosed(current)) { go(current + d); return; }
    var a = spreadStart(current);
    go(d > 0 ? Math.min(last, a + 2) : (a === 1 ? 0 : a - 2));
  }
  function toast(text) {
    var n = document.querySelector('.notice');
    if (!n) return;
    n.textContent = text;
    n.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function() { n.classList.remove('show'); }, 3000);
  }
  if (prev) prev.addEventListener('click', function() { step(-1); });
  if (next) next.addEventListener('click', function() { step(1); });
  if (mode) mode.addEventListener('click', function() {
    if (busy) return;
    manualMode = true;
    single = !single;
    render(true);
  });
  if (mq.addEventListener) {
    mq.addEventListener('change', function(e) {
      if (manualMode || busy) return;
      single = e.matches;
      render(false);
    });
  }
  if (tocToggle) tocToggle.addEventListener('click', function() { setToc(toc ? toc.hidden : false); });
  if (tocClose) tocClose.addEventListener('click', function() { setToc(false); if (tocToggle) tocToggle.focus(); });
  if (tocBackdrop) tocBackdrop.addEventListener('click', function() { setToc(false); });
  if (toc) {
    toc.addEventListener('click', function(e) {
      var node = e.target;
      while (node && node !== toc && !(node.getAttribute && node.getAttribute('data-goto'))) {
        node = node.parentNode;
      }
      if (!node || node === toc) return;
      var raw = node.getAttribute('data-goto');
      var target = parseInt(raw, 10);
      if (!isNaN(target)) { go(target); setToc(false); }
    });
  }
  document.addEventListener('keydown', function(e) {
    if (e.target && e.target.matches && e.target.matches('select,input,textarea')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      step(e.key === 'ArrowRight' ? 1 : -1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      go(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      go(last);
    } else if (e.key === 'Escape') {
      if (toc && !toc.hidden) {
        setToc(false);
        if (tocToggle) tocToggle.focus();
      } else {
        document.body.classList.remove('reading');
        if (exitBtn) exitBtn.hidden = true;
      }
    }
  });
  viewport.addEventListener('pointerdown', function(e) {
    if (!e.isPrimary || e.button !== 0) return;
    down = { x: e.clientX, y: e.clientY };
    try { viewport.setPointerCapture(e.pointerId); } catch (_) {}
  });
  viewport.addEventListener('pointercancel', function() { down = null; });
  viewport.addEventListener('pointerup', function(e) {
    if (!down) return;
    var dx = e.clientX - down.x;
    var dy = e.clientY - down.y;
    down = null;
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
    else if (Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      var r = viewport.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width;
      if (x > 0.82) step(1);
      else if (x < 0.18) step(-1);
    }
  });
  if (clean) clean.addEventListener('click', function() {
    document.body.classList.add('reading');
    if (exitBtn) exitBtn.hidden = false;
  });
  if (exitBtn) exitBtn.addEventListener('click', function() {
    document.body.classList.remove('reading');
    exitBtn.hidden = true;
  });
  if (fullBtn) fullBtn.addEventListener('click', function() {
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(function() { toast('当前浏览器不支持全屏，可使用纯阅读模式。'); });
      } else if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(function() { toast('当前浏览器不支持全屏，可使用纯阅读模式。'); });
      } else {
        toast('当前浏览器不支持全屏，可使用纯阅读模式。');
      }
    } catch (_) {
      toast('当前浏览器不支持全屏，可使用纯阅读模式。');
    }
  });
  document.addEventListener('fullscreenchange', function() {
    if (fullBtn) fullBtn.textContent = document.fullscreenElement ? '退出全屏' : '全屏';
  });
  render(false);
})();
`.trim();

function isCompleteRealImageBook(draft: PicturebookDraft): boolean {
  if (!draft || draft.isPlaceholderArt !== false) return false;
  if (!sanitizeImageDataUri(draft.coverImage?.dataUri)) return false;
  if (!sanitizeImageDataUri(draft.backCoverImage?.dataUri)) return false;
  if (!Array.isArray(draft.pages) || draft.pages.length === 0) return false;
  return draft.pages.every((page) => Boolean(page && sanitizeImageDataUri(page.imageDataUri)));
}

function storyParagraphs(text: string): string[] {
  return String(text ?? '')
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function formatStoryParagraphs(text: string): string {
  return storyParagraphs(text)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('');
}

/**
 * 插画下面印字的那一条要多高，单位是书页宽的百分之一。
 * 按字最多的那一页来定，整本书一样高：字放得下，插画也不用裁。一行按 24 个字算。
 */
function copyStrip(pages: readonly PicturebookPage[]): number {
  const need = pages.map((page) => {
    const lines = storyParagraphs(page.text ?? '');
    const rows = lines.reduce((sum, line) => sum + Math.ceil(line.length / 24), 0);
    return 8.5 + rows * 5 + Math.max(0, lines.length - 1);
  });
  return Math.round(Math.min(46, Math.max(25, ...need)));
}

function formatAuthorByline(nickname: string, age: string): string {
  const author = escapeHtml(nickname);
  if (!age) return `${author} 著`;
  const ageText = age.endsWith('岁') ? age : `${age}岁`;
  return `${author} 著 · ${escapeHtml(ageText)}`;
}

function renderV24PicturebookHtml(draft: PicturebookDraft): string {
  const title = typeof draft.title === 'string' && draft.title.trim() ? draft.title.trim() : '我的原创绘本';
  const nickname =
    typeof draft.authorNickname === 'string' && draft.authorNickname.trim()
      ? draft.authorNickname.trim()
      : '小作者';
  const age = typeof draft.authorAge === 'string' ? draft.authorAge.trim() : '';
  const backCoverNote =
    typeof draft.backCoverNote === 'string' && draft.backCoverNote.trim()
      ? draft.backCoverNote.trim()
      : '谢谢你把这本绘本读完！';
  const coverUri = sanitizeImageDataUri(draft.coverImage?.dataUri) as string;
  const backUri = sanitizeImageDataUri(draft.backCoverImage?.dataUri) as string;
  const pages = Array.isArray(draft.pages) ? draft.pages : [];
  const lastIndex = pages.length + 1;
  const tall = 100 + copyStrip(pages);

  const coverArticle = [
    `<article class="page is-cover" data-kind="cover" aria-label="封面">`,
    `<div class="cover-title">`,
    `<span class="tag">星启 Starry · 原创绘本</span>`,
    `<h1>${escapeHtml(title)}</h1>`,
    `<p class="by">${formatAuthorByline(nickname, age)}</p>`,
    `</div>`,
    `<div class="cover-art-frame">`,
    `<img class="art" draggable="false" src="${coverUri}" alt="《${escapeHtml(title)}》封面插画">`,
    `</div>`,
    `</article>`,
  ].join('');

  const pageArticles = pages
    .map((page, index) => {
      const num = index + 1;
      const numLabel = String(num).padStart(2, '0');
      const uri = sanitizeImageDataUri(page.imageDataUri) as string;
      const sceneTitle = typeof page.sceneTitle === 'string' && page.sceneTitle.trim() ? page.sceneTitle.trim() : `第${num}页`;
      const copyHtml = formatStoryParagraphs(page.text || '');
      return [
        `<article class="page story panel" data-kind="page" data-page-number="${num}" aria-label="${escapeHtml(sceneTitle)}">`,
        `<div class="story-art-frame">`,
        `<img class="art" draggable="false" src="${uri}" alt="第${num}页 ${escapeHtml(sceneTitle)} 插画">`,
        `</div>`,
        `<div class="copy">${copyHtml}</div>`,
        `<span class="folio">${numLabel}</span>`,
        `</article>`,
      ].join('');
    })
    .join('');

  const backArticle = [
    `<article class="page is-back" data-kind="back" aria-label="封底">`,
    `<div class="back-art-frame">`,
    `<img class="art" draggable="false" src="${backUri}" alt="《${escapeHtml(title)}》封底插画">`,
    `</div>`,
    `<div class="back-title">`,
    `<p>${escapeHtml(backCoverNote)}</p>`,
    `<small>${escapeHtml(nickname)} · 星启 Starry</small>`,
    `<img class="back-logo" src="${STARRY_LOGO_DATA_URI}" alt="Starry 星启">`,
    `</div>`,
    `</article>`,
  ].join('');

  const tocItems: string[] = [
    `<li><button type="button" class="toc-item" data-goto="0"><span class="toc-num">封面</span><span class="toc-label">${escapeHtml(title)}</span></button></li>`,
  ];
  pages.forEach((page, index) => {
    const num = index + 1;
    const numLabel = String(num).padStart(2, '0');
    const sceneTitle = typeof page.sceneTitle === 'string' && page.sceneTitle.trim() ? page.sceneTitle.trim() : `第${num}页`;
    tocItems.push(
      `<li><button type="button" class="toc-item" data-goto="${num}"><span class="toc-num">${numLabel}</span><span class="toc-label">${escapeHtml(sceneTitle)}</span></button></li>`,
    );
  });
  tocItems.push(
    `<li><button type="button" class="toc-item" data-goto="${lastIndex}"><span class="toc-num">封底</span><span class="toc-label">封底寄语</span></button></li>`,
  );

  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
    '<meta name="theme-color" content="#f8f7f4">',
    `<title>${escapeHtml(title)} · 星启 Starry</title>`,
    `<style>:root{--tall:${tall / 100};--page:100 / ${tall};--spread:200 / ${tall}}
${V24_READER_CSS}
${V24_BRAND_CSS}
${V24_STAGE_CSS}</style>`,
    '</head>',
    '<body>',
    '<div class="ambient" aria-hidden="true"></div>',
    `<header><div class="brand"><img class="vis-logo" src="${STARRY_LOGO_DATA_URI}" alt="Starry 星启"><small>原创绘本 · ${escapeHtml(nickname)}</small></div><div class="tools"><button type="button" id="mode">单页</button><button type="button" id="clean">纯阅读</button><button type="button" id="full">全屏</button></div></header>`,
    '<main><div class="shelf"><div class="viewport"><div class="book"></div></div></div></main>',
    '<footer><button type="button" id="exit" hidden>退出纯阅读</button><button type="button" id="prev" aria-label="上一页">‹ 上一页</button><span class="status" id="status" aria-live="polite">封面</span><button type="button" id="next" aria-label="下一页">下一页 ›</button><button type="button" id="toc-open" aria-expanded="false" aria-controls="toc-drawer">目录</button></footer>',
    `<aside class="toc-drawer" id="toc-drawer" aria-label="目录" hidden><div class="toc-head"><h2>目录</h2><button type="button" class="toc-close" id="toc-close" aria-label="关闭目录">×</button></div><ol class="toc-list">${tocItems.join('')}</ol></aside>`,
    '<div class="toc-backdrop" id="toc-backdrop" hidden></div>',
    '<div class="notice" role="status"></div>',
    `<div id="book-source" hidden>${coverArticle}${pageArticles}${backArticle}</div>`,
    `<script>${V24_READER_JS}</script>`,
    '</body>',
    '</html>',
  ].join('\n');
}

export function renderPicturebookHtml(draft: PicturebookDraft): string {
  const safeDraft: PicturebookDraft =
    draft && typeof draft === 'object'
      ? draft
      : ({ title: '我的原创绘本', pages: [], characters: [] } as unknown as PicturebookDraft);
  if (isCompleteRealImageBook(safeDraft)) {
    return renderV24PicturebookHtml(safeDraft);
  }
  const title = typeof safeDraft.title === 'string' ? safeDraft.title : '我的原创绘本';
  const subtitle = typeof safeDraft.subtitle === 'string' ? safeDraft.subtitle.trim() : '';
  const nickname =
    typeof safeDraft.authorNickname === 'string' && safeDraft.authorNickname.trim()
      ? safeDraft.authorNickname.trim()
      : '小作者';
  const age = typeof safeDraft.authorAge === 'string' ? safeDraft.authorAge.trim() : '';
  const styleKey = resolveStyleKey(safeDraft.style);
  const styleLabel =
    typeof safeDraft.styleLabel === 'string' && safeDraft.styleLabel.trim()
      ? safeDraft.styleLabel.trim()
      : '原创画风';
  const synopsis = typeof safeDraft.synopsis === 'string' ? safeDraft.synopsis.trim() : '';
  const backCoverNote =
    typeof safeDraft.backCoverNote === 'string' ? safeDraft.backCoverNote.trim() : '';
  const pages = Array.isArray(safeDraft.pages) ? safeDraft.pages : [];
  const characters = Array.isArray(safeDraft.characters) ? safeDraft.characters : [];
  const backIndex = pages.length + 1;

  const coverEntry = [
    `<section class="pb-entry pb-cover" data-index="0" data-kind="cover">`,
    `<div class="pb-card pb-cover">`,
    renderCoverSvg(safeDraft, styleKey),
    `<div class="pb-cover-body">`,
    `<p class="pb-cover-kicker">我的原创绘本</p>`,
    `<h1 class="pb-title">${escapeHtml(title)}</h1>`,
    subtitle ? `<p class="pb-subtitle">${escapeHtml(subtitle)}</p>` : '',
    `<p class="pb-cover-sign">小作者：${escapeHtml(nickname)}${age ? ` · ${escapeHtml(age)}` : ''}</p>`,
    `<div class="pb-cover-tags"><span class="pb-tag">${escapeHtml(styleLabel)}</span><span class="pb-tag">共 ${pages.length} 页</span></div>`,
    `</div>`,
    `</div>`,
    `</section>`,
  ].join('');

  const pageEntries = pages
    .map((page, index) => renderPageEntry(page, index, index + 1, styleKey))
    .join('');

  const backEntry = [
    `<section class="pb-entry pb-back" data-index="${backIndex}" data-kind="back" hidden>`,
    `<div class="pb-card pb-backcard">`,
    renderBackSvg(safeDraft, styleKey),
    `<div class="pb-back-body">`,
    `<div class="pb-back-quote pb-back-section"><h2>封底寄语</h2><p>${escapeHtml(backCoverNote || '谢谢你把这本绘本读完！')}</p></div>`,
    synopsis
      ? `<div class="pb-back-section"><h2>故事简介</h2><p>${escapeHtml(synopsis)}</p></div>`
      : '',
    renderCharactersLine(characters),
    `<p class="pb-signature">小作者：${escapeHtml(nickname)}${age ? `（${escapeHtml(age)}）` : ''} · ${escapeHtml(styleLabel)}</p>`,
    `</div>`,
    `</div>`,
    `</section>`,
  ].join('');

  const toc = renderToc(
    {
      ...safeDraft,
      title,
      pages,
      characters,
    },
    pages,
  );

  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>《${escapeHtml(title)}》· 我的原创绘本</title>`,
    `<style>${READER_CSS}</style>`,
    '</head>',
    '<body>',
    '<div class="pb-app">',
    '<header class="pb-toolbar">',
    '<button type="button" class="pb-btn" id="pb-toc-toggle" aria-expanded="false" aria-controls="pb-toc">目录</button>',
    '<span class="pb-brand">我的原创绘本</span>',
    '<div class="pb-progress" id="pb-progress" aria-live="polite">封面</div>',
    '<div class="pb-toolbar-right">',
    `<span class="pb-author">小作者：${escapeHtml(nickname)}</span>`,
    '<button type="button" class="pb-btn" id="pb-mode-toggle" aria-pressed="false">双页阅读</button>',
    '</div>',
    '</header>',
    '<main class="pb-stage" id="pb-stage">',
    coverEntry,
    pageEntries,
    backEntry,
    '</main>',
    '<nav class="pb-controls" aria-label="翻页控制">',
    '<button type="button" class="pb-btn" id="pb-prev">上一页</button>',
    '<button type="button" class="pb-btn" id="pb-next">下一页</button>',
    '</nav>',
    toc,
    '</div>',
    `<script>${READER_JS}</script>`,
    '</body>',
    '</html>',
  ].join('\n');
}
