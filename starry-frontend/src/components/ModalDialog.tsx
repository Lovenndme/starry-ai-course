import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from '../assets/icons';

interface ModalDialogProps {
  open: boolean;
  title: string;
  children: ReactNode;
  actionLabel?: string;
  cancelLabel?: string;
  onClose: () => void;
  onAction?: () => void;
}

/** 原稿 dialog 样式的说明弹窗：关闭键、点遮罩或底部按钮退出，Esc 由原生 dialog 处理。 */
export function ModalDialog({ open, title, children, actionLabel = '知道了', cancelLabel, onClose, onAction }: ModalDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="starry-dialog"
      onClose={onClose}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        if (e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) {
          onClose();
        }
      }}
    >
      <div className="dialogbar">
        <h2>{title}</h2>
        <button type="button" aria-label="关闭" onClick={onClose}>
          <Icon name="close" size={21} />
        </button>
      </div>
      <div className="modalBody">{children}</div>
      <div className="modalFoot">
        {cancelLabel && (
          <button type="button" className="modal-cancel" onClick={onClose}>
            {cancelLabel}
          </button>
        )}
        <button
          type="button"
          className="v2-button v2-primary physical-control"
          onClick={() => {
            onClose();
            onAction?.();
          }}
        >
          <span className="physical-face">{actionLabel}</span>
        </button>
      </div>
    </dialog>
  );
}
