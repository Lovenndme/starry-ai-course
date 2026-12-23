import { useEffect, useState } from 'react';
import { resolveTemplateAssetUrl, type InspirationTemplate } from '../domain/inspirationCatalog';
import {
  downloadHtmlFile,
  getInlineTemplateHtml,
  openHtmlInNewTab,
} from '../lib/inspiration/inlineAssets';
import { checkWebGL2Support, isolateTemplateHtml } from '../lib/inspiration/isolation';

interface ThemeTrialOverlayProps {
  template: InspirationTemplate | null;
  onExit: (templateId: string) => void;
  onSelectAndStart: (templateId: string) => void;
}

type TrialStageState =
  | { status: 'idle' }
  | { status: 'webgl2-blocked' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; srcDoc: string; rawHtml: string };

/**
 * 03 模板全屏隔离试玩浮层：
 * - 100% 铺满视口、仅保留顶部极窄工具栏
 * - 拉取 public/templates/<id>/template.html，经 isolateTemplateHtml 处理后放入无 allow-same-origin 沙箱 iframe
 * - 对 runtime.webgl2Precheck 模板执行 WebGL2 预检并提供儿童可读中文降级提示
 */
export function ThemeTrialOverlay({ template, onExit, onSelectAndStart }: ThemeTrialOverlayProps) {
  const [forceTryWebgl2, setForceTryWebgl2] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [stage, setStage] = useState<TrialStageState>({ status: 'idle' });

  const templateId = template?.id ?? null;

  useEffect(() => {
    setForceTryWebgl2(false);
    setRetryNonce(0);
  }, [templateId]);

  useEffect(() => {
    if (!template) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onExit(template.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [template, onExit]);

  useEffect(() => {
    if (!template) {
      setStage({ status: 'idle' });
      return;
    }

    if (template.runtime.webgl2Precheck && !forceTryWebgl2 && !checkWebGL2Support()) {
      setStage({ status: 'webgl2-blocked' });
      return;
    }

    const inlineHtml = getInlineTemplateHtml(template.id);
    if (inlineHtml !== null) {
      const isolatedDoc = isolateTemplateHtml(inlineHtml);
      setStage({ status: 'ready', srcDoc: isolatedDoc, rawHtml: inlineHtml });
      return;
    }

    const controller = new AbortController();
    const url = resolveTemplateAssetUrl(template.template, import.meta.env.BASE_URL || '/');
    setStage({ status: 'loading' });

    fetch(url, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      })
      .then((rawHtml) => {
        if (controller.signal.aborted) return;
        const isolatedDoc = isolateTemplateHtml(rawHtml);
        setStage({ status: 'ready', srcDoc: isolatedDoc, rawHtml });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setStage({ status: 'error' });
      });

    return () => controller.abort();
  }, [template, forceTryWebgl2, retryNonce]);

  if (!template) return null;

  const templateUrl = resolveTemplateAssetUrl(template.template, import.meta.env.BASE_URL || '/');
  const downloadName = template.runtime.hasOriginalDownload ? template.runtime.originalDownloadName : null;

  const resolveRawHtml = (): Promise<string> => {
    if (stage.status === 'ready') return Promise.resolve(stage.rawHtml);
    const inline = getInlineTemplateHtml(template.id);
    if (inline !== null) return Promise.resolve(inline);
    return fetch(templateUrl).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    });
  };

  const handleOpenNewTab = () => {
    resolveRawHtml()
      .then((rawHtml) => {
        openHtmlInNewTab(isolateTemplateHtml(rawHtml));
      })
      .catch(() => {
        window.open(templateUrl, '_blank', 'noopener,noreferrer');
      });
  };

  const handleDownloadOriginal = () => {
    if (!downloadName) return;
    resolveRawHtml()
      .then((rawHtml) => {
        downloadHtmlFile(rawHtml, downloadName);
      })
      .catch(() => {
        const a = document.createElement('a');
        a.href = templateUrl;
        a.download = downloadName;
        a.click();
      });
  };

  return (
    <div
      className="tto-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`${template.name} 全屏交互试玩`}
      data-theme-trial={template.id}
    >
      <header className="tto-topbar">
        <button
          type="button"
          className="tto-exit-btn"
          onClick={() => onExit(template.id)}
        >
          <span>← 返回选主题</span>
        </button>

        <div className="tto-title-wrap">
          <span className="tto-arch-badge">{template.archTitle}</span>
          <span className="tto-title">{template.name}</span>
        </div>

        <div className="tto-actions">
          <button
            type="button"
            className="tto-tool-btn"
            onClick={handleOpenNewTab}
          >
            新页打开
          </button>

          {downloadName && (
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
            onClick={() => onSelectAndStart(template.id)}
          >
            <span className="physical-face">
              <span>就选这个，开始学习 →</span>
            </span>
          </button>
        </div>
      </header>

      <div className="tto-stage">
        {stage.status === 'webgl2-blocked' && (
          <div className="tto-state-wrap">
            <div className="tto-state-panel is-warning" role="alert">
              <span className="tto-state-pill">3D 画面预检提醒</span>
              <h2 className="tto-state-title">这台设备暂时打不开 3D 画面</h2>
              <p className="tto-state-desc">
                「{template.name}」需要浏览器开启 WebGL2 3D 加速才能顺利转视角和探索。你可以试着继续打开，也可以下载原版文件到电脑上直接打开，或返回挑一个轻巧的灵感主题。
              </p>
              <div className="tto-state-actions">
                <button
                  type="button"
                  className="tto-state-btn is-primary"
                  onClick={() => setForceTryWebgl2(true)}
                >
                  仍尝试打开
                </button>
                {downloadName && (
                  <button
                    type="button"
                    className="tto-state-btn"
                    onClick={handleDownloadOriginal}
                  >
                    下载原版
                  </button>
                )}
                <button
                  type="button"
                  className="tto-state-btn"
                  onClick={() => onExit(template.id)}
                >
                  返回选主题
                </button>
              </div>
            </div>
          </div>
        )}

        {stage.status === 'loading' && (
          <div className="tto-state-wrap">
            <div className="tto-state-panel" role="status" aria-live="polite">
              <span className="tto-spinner" aria-hidden="true" />
              <h2 className="tto-state-title">正在搭好「{template.name}」…</h2>
              <p className="tto-state-desc">请等一下下，马上就能点进去探索啦。</p>
            </div>
          </div>
        )}

        {stage.status === 'error' && (
          <div className="tto-state-wrap">
            <div className="tto-state-panel is-error" role="alert">
              <span className="tto-state-pill">加载遇到小状况</span>
              <h2 className="tto-state-title">互动舞台暂时没加载出来</h2>
              <p className="tto-state-desc">
                可以点「重试加载」再试一次，或者点「新页打开」在新标签页里直接玩。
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
                {downloadName && (
                  <button
                    type="button"
                    className="tto-state-btn"
                    onClick={handleDownloadOriginal}
                  >
                    下载原版
                  </button>
                )}
                <button
                  type="button"
                  className="tto-state-btn"
                  onClick={() => onExit(template.id)}
                >
                  返回选主题
                </button>
              </div>
            </div>
          </div>
        )}

        {stage.status === 'ready' && (
          <iframe
            key={`${template.id}-${retryNonce}`}
            className="tto-iframe"
            title={`${template.name} 交互试玩`}
            sandbox="allow-scripts allow-downloads"
            referrerPolicy="no-referrer"
            srcDoc={stage.srcDoc}
          />
        )}
      </div>
    </div>
  );
}
