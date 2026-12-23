import { resolveTemplateAssetUrl, type InspirationTemplate } from '../../domain/inspirationCatalog';

export interface InlineTemplateEntry {
  coverDataUri?: string;
  htmlB64?: string;
}

declare global {
  interface Window {
    __STARRY_TEMPLATES_INLINE__?: Record<string, InlineTemplateEntry>;
  }
}

const decodedHtmlCache = new Map<string, string>();

function decodeBase64Utf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

function getInlineMap(): Record<string, InlineTemplateEntry> | null {
  if (typeof window === 'undefined') return null;
  const map = window.__STARRY_TEMPLATES_INLINE__;
  return map && typeof map === 'object' ? map : null;
}

/** 优先返回单文件内联封面 Data URI，否则回退到静态资源路径。 */
export function resolveTemplateCoverSrc(template: Pick<InspirationTemplate, 'id' | 'cover'>): string {
  const inline = getInlineMap()?.[template.id];
  if (inline && typeof inline.coverDataUri === 'string' && inline.coverDataUri.length > 0) {
    return inline.coverDataUri;
  }
  return resolveTemplateAssetUrl(template.cover, import.meta.env.BASE_URL || '/');
}

/** 优先返回单文件内联的原始模板 HTML；不存在时返回 null（由调用方回退 fetch）。 */
export function getInlineTemplateHtml(templateId: string): string | null {
  if (decodedHtmlCache.has(templateId)) {
    return decodedHtmlCache.get(templateId) ?? null;
  }
  const inline = getInlineMap()?.[templateId];
  if (!inline || typeof inline.htmlB64 !== 'string' || inline.htmlB64.length === 0) {
    return null;
  }
  try {
    const html = decodeBase64Utf8(inline.htmlB64);
    decodedHtmlCache.set(templateId, html);
    return html;
  } catch {
    return null;
  }
}

export function getInlineCoverDataUri(templateId: string): string | null {
  const inline = getInlineMap()?.[templateId];
  if (!inline || typeof inline.coverDataUri !== 'string' || inline.coverDataUri.length === 0) {
    return null;
  }
  return inline.coverDataUri;
}

/** 用 Blob URL 在新标签页打开 HTML（兼容 file:// 离线单文件与 http:// 开发态）。 */
export function openHtmlInNewTab(html: string): boolean {
  const blobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  return Boolean(win);
}

/** 用 Blob URL 触发原始 HTML 文件下载（兼容 file:// 离线单文件与 http:// 开发态）。 */
export function downloadHtmlFile(html: string, filename: string): void {
  const blobUrl = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
}
