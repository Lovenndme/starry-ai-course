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

const sorry = (error: unknown) => (error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) ? error.message : '这次没有成功，再试一次吧。');

/** 录像在后台从头演一遍。录的时候去改整片、开剪纸台、重新生成都行，录完自己下载；离开片场才停 */
export function useTape(onNotice: (message: string) => void) {
  /** 录到哪里了，0～1；没在录是 null */
  const [progress, setProgress] = useState<number | null>(null);
  const control = useRef<AbortController | null>(null);
  useEffect(() => () => control.current?.abort(), []);

  const record = async (project: FilmProject) => {
    control.current = new AbortController();
    setProgress(0);
    try {
      const { blob, ext } = await recordFilm(project, { signal: control.current.signal, onProgress: setProgress });
      download(blob, fileNameOf(project, ext));
      onNotice('录像下载好了');
    } catch (error) {
      onNotice(sorry(error));
    } finally {
      setProgress(null);
    }
  };
  return { progress, record: (project: FilmProject) => void record(project), stop: () => control.current?.abort() };
}

type Tape = ReturnType<typeof useTape>;

/** 正在录像的小卡片，停在右下角 */
export function Recording({ tape: { progress, stop } }: { tape: Tape }) {
  if (progress === null) return null;
  return (
    <div className="film-recording" role="status">
      <i aria-hidden="true" />
      <div>
        <strong>正在录像 {Math.round(progress * 100)}%</strong>
        <p>电脑在后台从头演一遍，边演边录。先别关这一页。</p>
        <progress max={1} value={progress} />
      </div>
      <button type="button" className="pb-qa-btn-ghost" onClick={stop}>
        不录了
      </button>
    </div>
  );
}

/** 带走作品：网页是现场演，录像是录下来的，正好是课件第 2 页讲的两种。 */
export function TakeHome({ project, tape, onNotice }: { project: FilmProject; tape: Tape; onNotice: (message: string) => void }) {
  const menu = useRef<HTMLDetailsElement | null>(null);

  const run = (work: () => Promise<void>) => () => {
    if (menu.current) menu.current.open = false;
    work().catch((error: unknown) => onNotice(sorry(error)));
  };

  const openPage = run(async () => {
    const opened = openPicturebookHtmlInNewTab(await filmPage(project));
    if (!opened.ok) onNotice('新页没有打开，用「带走网页」下载下来看吧。');
  });
  const savePage = run(async () => {
    download(new Blob([await filmPage(project)], { type: 'text/html;charset=utf-8' }), fileNameOf(project, 'html'));
    onNotice('网页下载好了，断网双击也能放');
  });
  const saveVideo = run(async () => tape.record(project));
  const saveList = run(async () => {
    download(new Blob([`\ufeff${shootingList(project)}`], { type: 'text/plain;charset=utf-8' }), fileNameOf(project, 'txt'));
    onNotice('拍摄单下载好了，可以交给老师');
  });

  return (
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
        <button type="button" disabled={tape.progress !== null} onClick={saveVideo}>
          <strong>录成视频（放录像）</strong>
          <span>{tape.progress === null ? '录下这一场，发给谁都能看，要录半分多钟' : '正在录，录完再录下一场'}</span>
        </button>
        <button type="button" onClick={saveList}>
          <strong>带走拍摄单</strong>
          <span>写着每一段怎么演，老师可以拿去做精修版</span>
        </button>
      </div>
    </details>
  );
}
