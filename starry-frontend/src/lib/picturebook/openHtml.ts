/**
 * 第 2 课绘本专用新页打开工具。
 *
 * 保持严格的 `noopener noreferrer` 隔离（不泄露 `window.opener`）。
 * 使用临时 `<a target="_blank" rel="noopener noreferrer">` 点击打开 Blob URL，
 * 避免 `window.open(..., 'noopener,noreferrer')` 按规范恒返回 `null` 而误报「浏览器拦住了新标签页」。
 */
export interface OpenPicturebookTabResult {
  ok: boolean;
  error?: string;
}

export function openPicturebookHtmlInNewTab(html: string): OpenPicturebookTabResult {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ok: false, error: '当前环境暂时不支持打开新标签页，请点击「下载网页」。' };
  }
  if (!html || typeof html !== 'string') {
    return { ok: false, error: '绘本内容还没准备好，请先生成绘本后再打开。' };
  }
  let blobUrl = '';
  try {
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        /* ignore */
      }
    }, 60000);
    return { ok: true };
  } catch {
    if (blobUrl) {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {
        /* ignore */
      }
    }
    return { ok: false, error: '暂时无法在新标签页打开，请点击「下载网页」查看。' };
  }
}
