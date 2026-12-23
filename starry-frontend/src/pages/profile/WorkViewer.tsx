import { useEffect, useRef } from 'react';
import { Icon } from '../../assets/icons';
import { WorkRenderer, type RenderableWork } from './WorkRenderer';

/** 打开浏览：大幅弹层展示作品，关闭键 / 点遮罩 / Esc 退出。 */
export function WorkViewer({ work, onClose }: { work: RenderableWork | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (work && !dialog.open) dialog.showModal();
    if (!work && dialog.open) dialog.close();
  }, [work]);

  return (
    <dialog
      ref={ref}
      className="pf-viewer"
      aria-label={work ? `浏览《${work.title}》` : '浏览作品'}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {work && (
        <div className="pf-viewer-box">
          <div className="pf-viewer-bar">
            <h2>《{work.title}》</h2>
            <button type="button" aria-label="关闭" onClick={onClose}>
              <Icon name="close" size={21} />
            </button>
          </div>
          <div className="pf-viewer-stage">
            <WorkRenderer work={work} />
          </div>
        </div>
      )}
    </dialog>
  );
}
