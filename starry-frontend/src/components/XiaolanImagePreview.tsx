import { useLayoutEffect, useRef, useState } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import { Icon } from '../assets/icons';
import type { Upload } from '../lib/xiaolan';
import '../styles/xiaolan-image-preview.css';

function PreviewImage({ file }: { file: Upload }) {
  const [failed, setFailed] = useState(false);
  return failed ? <p role="status">图片无法预览</p> :
    <img src={file.dataUrl} alt={file.name} draggable={false} crossOrigin="use-credentials" onError={() => setFailed(true)}/>;
}

export function PendingImages({ files, first, close }: { files: Upload[]; first: Upload; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const multiple = files.length > 1;
  const startIndex = Math.max(0, files.indexOf(first));
  const [index, setIndex] = useState(startIndex);
  const [viewport, carousel] = useEmblaCarousel({
    startIndex, align: 'start', loop: true,
    breakpoints: { '(prefers-reduced-motion: reduce)': { duration: 0 } },
  });
  const file = files[index] || first;

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    if (!carousel) return;
    const sync = () => setIndex(carousel.selectedScrollSnap());
    sync();
    carousel.on('select', sync).on('reInit', sync);
    return () => { carousel.off('select', sync).off('reInit', sync); };
  }, [carousel]);

  return <dialog ref={dialog} className="xl-photo-dialog" aria-label="待发送图片"
    onCancel={e => { e.preventDefault(); e.stopPropagation(); close(); }}
    onClick={e => { if (e.target === e.currentTarget) close(); }}
    onKeyDown={e => {
      e.stopPropagation();
      if (!multiple || e.nativeEvent.isComposing || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'ArrowLeft') carousel?.scrollPrev();
      else carousel?.scrollNext();
    }}>
    <header aria-live="polite" aria-atomic="true">
      <span title={file.name}>{file.name}</span>
      {multiple && <>
        <button type="button" className="xl-tool" aria-label="上一张" onClick={() => carousel?.scrollPrev()}><Icon name="next" size={16}/></button>
        <small>{index + 1} / {files.length}</small>
        <button type="button" className="xl-tool" aria-label="下一张" onClick={() => carousel?.scrollNext()}><Icon name="next" size={16}/></button>
      </>}
      <button type="button" className="xl-tool" aria-label="关闭图片预览" onClick={close}><Icon name="close" size={17}/></button>
    </header>
    {multiple ? <div ref={viewport} className="xl-photo-viewport" role="group" aria-label="图片轮播">
      <div className="xl-photo-track" style={!carousel ? { visibility: 'hidden' } : undefined}>
        {files.map((image, i) => <div key={i} className="xl-photo-slide" role="group"
          aria-label={`第 ${i + 1} 张，共 ${files.length} 张`} aria-hidden={i !== index}>
          <PreviewImage file={image}/>
        </div>)}
      </div>
    </div> : <PreviewImage file={file}/>}
  </dialog>;
}
