import { useEffect, useRef, useState } from 'react';
import { mediaUrl, type Media } from '../lib/xiaolan';
import { useSwap } from './XiaolanTransitions';

/** A page that is still being made. Each new copy draws itself behind the one on show, then takes over its place and its scroll position. */
export function LivePage({ file }: { file: Media }) {
  const [page, setPage] = useState<{ src: string; text: string }>();
  const { layers, shown, loaded } = useSwap(page?.src, 900);
  const front = useRef<HTMLIFrameElement>(null);
  const place = useRef<unknown>(undefined);
  const url = mediaUrl(file);
  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    fetch(url + '?download', { credentials: 'include', signal: ctrl.signal }).then(async response => {
      if (!response.ok) return;
      const text = await response.text();
      // The finished file is mostly the last copy once more. Then the page runs on, and a game in it is not lost.
      setPage(now => now?.text === text ? now : { src: url + '?keep', text });
    }).catch(() => { /* What is on show stays. The next copy tries again. */ });
    return () => ctrl.abort();
  }, [url]);
  useEffect(() => {
    const listen = ({ source, data }: MessageEvent) => {
      if (data?.type === 'starry:place' && source === front.current?.contentWindow) place.current = data;
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  const putBack = (frame: HTMLIFrameElement | null) => { if (place.current) frame?.contentWindow?.postMessage(place.current, '*'); };
  // It may have been scrolled, or played with the keyboard, while the next one was drawing.
  useEffect(() => {
    putBack(front.current);
    if (document.activeElement?.parentElement === front.current?.parentElement) front.current?.focus({ preventScroll: true });
  }, [shown]);
  return <div className="xlf-live">
    {layers.map(src => <iframe key={src} ref={frame => { if (frame && src === shown) front.current = frame; }}
      title={file.title} sandbox="allow-scripts" referrerPolicy="no-referrer" src={src} inert={!!shown && src === page?.src && src !== shown}
      onLoad={event => { putBack(event.currentTarget); loaded(src); }}/>)}
  </div>;
}
