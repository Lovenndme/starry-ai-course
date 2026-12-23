import { useEffect, useRef, useState } from 'react';
import { fileNameOf, filmPage, recordFilm, shootingList } from '../../lib/animation/exportFilm';
import type { FilmProject } from '../../lib/animation/types';
import { openPicturebookHtmlInNewTab } from '../../lib/picturebook/openHtml';

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** 带走作品：网页是现场演，录像是录下来的，正好是课件第 2 页讲的两种。 */
export function TakeHome({ project, onNotice }: { project: FilmProject; onNotice: (message: string) => void }) {
  const menu = useRef<HTMLDetailsElement | null>(null);
  const [recording, setRecording] = useState<number | null>(null);
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);

  const run = (work: () => Promise<void>) => () => {
    if (menu.current) menu.current.open = false;
    work().catch((error: unknown) => onNotice(error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) ? error.message : '这次没有成功，再试一次吧。'));
  };

  const openPage = run(async () => {
    const opened = openPicturebookHtmlInNewTab(await filmPage(project));
    if (!opened.ok) onNotice('新页没有打开，用「带走网页」下载下来看吧。');
  });
  const savePage = run(async () => {
    download(new Blob([await filmPage(project)], { type: 'text/html;charset=utf-8' }), fileNameOf(project, 'html'));
    onNotice('网页下载好了，断网双击也能放');
  });
  const saveVideo = run(async () => {
    control.current = new AbortController();
    setRecording(0);
    try {
      const { blob, ext } = await recordFilm(project, { signal: control.current.signal, onProgress: setRecording });
      download(blob, fileNameOf(project, ext));
      onNotice('录像下载好了');
    } finally {
      setRecording(null);
    }
  });
  const saveList = run(async () => {
    download(new Blob([`\ufeff${shootingList(project)}`], { type: 'text/plain;charset=utf-8' }), fileNameOf(project, 'txt'));
    onNotice('拍摄单下载好了，可以交给老师');
  });

  return (
    <>
      <details
        className="film-take"
        ref={menu}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }}
      >
        <summary className="v2-button physical-control v2-secondary v2-button-small">
          <span className="physical-face">
            <span>带走作品</span>
          </span>
        </summary>
        <div>
          <button type="button" onClick={openPage}>
            <strong>在新页打开</strong>
            <span>单独一页，方便给大家放</span>
          </button>
          <button type="button" onClick={savePage}>
            <strong>带走网页（现场演）</strong>
            <span>每次打开，电脑都照剧本再演一遍</span>
          </button>
          <button type="button" onClick={saveVideo}>
            <strong>录成视频（放录像）</strong>
            <span>录下这一场，发给谁都能看，要录半分多钟</span>
          </button>
          <button type="button" onClick={saveList}>
            <strong>带走拍摄单</strong>
            <span>写着每一段怎么演，老师可以拿去做精修版</span>
          </button>
        </div>
      </details>
      {recording !== null && (
        <div className="film-recording" role="status">
          <i aria-hidden="true" />
          <div>
            <strong>正在录像 {Math.round(recording * 100)}%</strong>
            <p>电脑在后台从头演一遍，边演边录。先别关这一页。</p>
            <progress max={1} value={recording} />
          </div>
          <button type="button" className="pb-qa-btn-ghost" onClick={() => control.current?.abort()}>
            不录了
          </button>
        </div>
      )}
    </>
  );
}
