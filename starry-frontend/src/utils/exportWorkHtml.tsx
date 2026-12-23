import { createRoot } from 'react-dom/client';
import { WorkRenderer, type RenderableWork } from '../pages/profile/WorkRenderer';
import worksCss from '../styles/works.css?raw';

/**
 * 单文件 HTML 下载：在屏幕外挂载同一作品组件，等首帧绘制完成后克隆 DOM，
 * 把画布转为图片，连同作品样式内联成一个可双击打开的离线网页。只含作品本身。
 */
const SETTLE_MS = 700;

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

function safeFileName(title: string): string {
  const name = title.replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 30);
  return `${name || '我的作品'}.html`;
}

async function snapshotWork(work: RenderableWork): Promise<string> {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:1200px;height:720px;overflow:hidden;pointer-events:none';
  const stage = document.createElement('div');
  stage.style.cssText = 'position:relative;width:100%;height:100%';
  host.appendChild(stage);
  document.body.appendChild(host);
  const root = createRoot(stage);
  try {
    root.render(<WorkRenderer work={work} />);
    await new Promise((r) => window.setTimeout(r, SETTLE_MS));
    const clone = stage.cloneNode(true) as HTMLElement;
    const liveCanvases = stage.querySelectorAll('canvas');
    clone.querySelectorAll('canvas').forEach((c, i) => {
      const live = liveCanvases[i];
      const img = document.createElement('img');
      try {
        img.src = live.toDataURL('image/png');
      } catch {
        /* 画布不可读时保留空白占位 */
      }
      img.className = c.className;
      img.style.cssText = `${c.style.cssText};width:100%;height:100%;display:block`;
      c.replaceWith(img);
    });
    clone.querySelectorAll('button').forEach((b) => b.setAttribute('tabindex', '-1'));
    return clone.innerHTML;
  } finally {
    root.unmount();
    host.remove();
  }
}

export function buildStandaloneHtml(title: string, body: string): string {
  const t = escapeHtml(title);
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t}</title>
<style>
*{margin:0;box-sizing:border-box}
:root{--font-system:"MiSans","PingFang SC","Microsoft YaHei",sans-serif}
html,body{height:100%}
body{font:500 16px/1.5 var(--font-system);color:#253c54;background:#141E4E;overflow:hidden}
button{font:inherit;color:inherit;border:0;background:none;cursor:pointer;padding:0}
img{display:block}
.work-root{position:relative;width:100vw;height:100vh}
${worksCss}
</style>
</head>
<body>
<div class="work-root">${body}</div>
</body>
</html>
`;
}

export async function downloadWorkHtml(work: RenderableWork): Promise<void> {
  const body = await snapshotWork(work);
  const html = buildStandaloneHtml(work.title, body);
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFileName(work.title);
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
