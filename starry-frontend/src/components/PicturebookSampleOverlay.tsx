import { useEffect, useState } from 'react';
import { downloadHtmlFile, openHtmlInNewTab } from '../lib/inspiration/inlineAssets';
import type { PicturebookSample } from '../lib/picturebook/types';
import '../styles/onboarding.css';
import '../styles/picturebook.css';

export interface PicturebookSampleOverlayProps {
  sample: PicturebookSample | null;
  loadHtml: (id: string) => Promise<string>;
  isolateHtml: (html: string) => string;
  onExit: (sampleId: string) => void;
  onSelectAndStart: (sample: PicturebookSample) => void;
}

type OverlayStage =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'file-ready' }
  | { status: 'ready'; srcDoc: string; rawHtml: string };

function isFileProtocol(): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'file:';
}

/** 第 2 课原版绘本样书隔离翻阅浮层（复用 ThemeTrialOverlay 顶栏与状态面板）。 */
export function PicturebookSampleOverlay({
  sample,
  loadHtml,
  isolateHtml,
  onExit,
  onSelectAndStart,
}: PicturebookSampleOverlayProps) {
  const [retryNonce, setRetryNonce] = useState(0);
  const [stage, setStage] = useState<OverlayStage>({ status: 'idle' });

  const sampleId = sample?.id ?? null;
  const fileMode = isFileProtocol();

  useEffect(() => {
    setRetryNonce(0);
  }, [sampleId]);

  useEffect(() => {
    if (!sample) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit(sample.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sample, onExit]);

  useEffect(() => {
    if (!sample) {
      setStage({ status: 'idle' });
      return;
    }

    if (fileMode) {
      setStage({ status: 'file-ready' });
      return;
    }

    let cancelled = false;
    setStage({ status: 'loading' });

    loadHtml(sample.id)
      .then((rawHtml) => {
        if (cancelled) return;
        const isolated = isolateHtml(rawHtml);
        setStage({ status: 'ready', srcDoc: isolated, rawHtml });
      })
      .catch(() => {
        if (cancelled) return;
        setStage({ status: 'error' });
      });

    return () => {
      cancelled = true;
    };
  }, [sample, fileMode, loadHtml, isolateHtml, retryNonce]);

  if (!sample) return null;

  const downloadFilename = `${sample.title}.html`;

  const resolveRawHtml = (): Promise<string> => {
    if (stage.status === 'ready') return Promise.resolve(stage.rawHtml);
    return loadHtml(sample.id);
  };

  const handleOpenNewTab = () => {
    if (fileMode) {
      window.open(sample.htmlUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    resolveRawHtml()
      .then((rawHtml) => {
        openHtmlInNewTab(isolateHtml(rawHtml));
      })
      .catch(() => {
        window.open(sample.htmlUrl, '_blank', 'noopener,noreferrer');
      });
  };

  const handleDownloadOriginal = () => {
    if (fileMode) {
      const a = document.createElement('a');
      a.href = sample.htmlUrl;
      a.download = downloadFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    resolveRawHtml()
      .then((rawHtml) => {
        downloadHtmlFile(rawHtml, downloadFilename);
      })
      .catch(() => {
        const a = document.createElement('a');
        a.href = sample.htmlUrl;
        a.download = downloadFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
      });
  };

  return (
    <div
      className="tto-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`${sample.title} 原版样书翻阅`}
      data-picturebook-sample={sample.id}
    >
      <header className="tto-topbar">
        <button
          type="button"
          className="tto-exit-btn"
          onClick={() => onExit(sample.id)}
        >
          <span>← 返回选画风</span>
        </button>

        <div className="tto-title-wrap">
          <span className="tto-arch-badge">{sample.styleName}</span>
          <span className="tto-title">{sample.title}</span>
        </div>

        <div className="tto-actions">
          {fileMode ? (
            <a
              className="tto-tool-btn"
              href={sample.htmlUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              新页打开
            </a>
          ) : (
            <button
              type="button"
              className="tto-tool-btn"
              onClick={handleOpenNewTab}
            >
              新页打开
            </button>
          )}

          {fileMode ? (
            <a
              className="tto-tool-btn is-download"
              href={sample.htmlUrl}
              download={downloadFilename}
            >
              下载原版
            </a>
          ) : (
            <button
              type="button"
              className="tto-tool-btn is-download"
              onClick={handleDownloadOriginal}
            >
              下载原版
            </button>
          )}

          <button
            type="button"
            className="v2-button v2-primary physical-control tto-choose-btn"
            onClick={() => onSelectAndStart(sample)}
          >
            <span className="physical-face">
              <span>选这个开始创作 →</span>
            </span>
          </button>
        </div>
      </header>

      <div className="pb-sample-tip">如需全屏翻阅，可点顶部“新页打开”</div>

      <div className="tto-stage">
        {stage.status === 'loading' && (
          <div className="tto-state-wrap">
            <div className="tto-state-panel" role="status" aria-live="polite">
              <span className="tto-spinner" aria-hidden="true" />
              <h2 className="tto-state-title">正在打开《{sample.title}》…</h2>
              <p className="tto-state-desc">请等一下下，书页马上就准备好啦。</p>
            </div>
          </div>
        )}

        {stage.status === 'error' && (
          <div className="tto-state-wrap">
            <div className="tto-state-panel is-error" role="alert">
              <span className="tto-state-pill">翻开样书遇到小状况</span>
              <h2 className="tto-state-title">样书暂时没加载出来</h2>
              <p className="tto-state-desc">
                可以点「重试加载」再试一次，或者点顶部「新页打开」直接翻阅。
              </p>
              <div className="tto-state-actions">
                <button
                  type="button"
                  className="tto-state-btn is-primary"
                  onClick={() => setRetryNonce((n) => n + 1)}
                >
                  重试加载
                </button>
                <button
                  type="button"
                  className="tto-state-btn"
                  onClick={handleOpenNewTab}
                >
                  新页打开
                </button>
                <button
                  type="button"
                  className="tto-state-btn is-primary"
                  onClick={() => onSelectAndStart(sample)}
                >
                  选这个开始创作 →
                </button>
                <button
                  type="button"
                  className="tto-state-btn"
                  onClick={() => onExit(sample.id)}
                >
                  返回选画风
                </button>
              </div>
            </div>
          </div>
        )}

        {stage.status === 'file-ready' && (
          <iframe
            key={`${sample.id}-file-${retryNonce}`}
            className="tto-iframe"
            title={`${sample.title} 原版样书`}
            sandbox="allow-scripts allow-downloads"
            referrerPolicy="no-referrer"
            src={sample.htmlUrl}
          />
        )}

        {stage.status === 'ready' && (
          <iframe
            key={`${sample.id}-http-${retryNonce}`}
            className="tto-iframe"
            title={`${sample.title} 原版样书`}
            sandbox="allow-scripts allow-downloads"
            referrerPolicy="no-referrer"
            srcDoc={stage.srcDoc}
          />
        )}
      </div>
    </div>
  );
}
