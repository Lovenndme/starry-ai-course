import { useEffect, useRef, useState } from 'react';
import { mediaUrl, type Media } from '../lib/xiaolan';
import { XiaolanPoint, type Pointing } from './XiaolanPoint';
import { useSwap } from './XiaolanTransitions';

/** The page of a work. The next one draws itself behind the one on show, then takes over its place. That is another version, or
 *  a newer copy while Xiaolan is still making it. It goes on where the last one was: as far scrolled, and as far in its movements. */
export function LivePage({ file, pointing }: { file: Media; pointing?: Pointing }) {
  // Opened while it was being made, it stays the same page when it is finished.
  const following = useRef('');
  if (file.live) following.current = file.name;
  else if (following.current !== file.name) following.current = '';
  const follow = !!following.current;
  const [copy, setCopy] = useState<{ of: string; src: string; text: string }>();
  const front = useRef<HTMLIFrameElement>(null);
  /** Loaded, and not on show yet. */
  const next = useRef<HTMLIFrameElement>(null);
  const place = useRef<{ at?: number[] }>(undefined);
  const url = mediaUrl(file);
  const src = !follow ? url && url + '?point' : copy?.of === file.name ? copy.src : undefined;
  // Whose page is on show. A newer copy of it begins all over again, and is given the time to get past that unseen.
  const on = useRef('');
  const newer = on.current === file.name;
  const { layers, shown, loaded } = useSwap(src, newer ? 900 : 120);
  useEffect(() => {
    if (!url || !follow) return;
    const ctrl = new AbortController();
    fetch(url + '?download', { credentials: 'include', signal: ctrl.signal }).then(async response => {
      if (!response.ok) return;
      const text = await response.text();
      // The finished file is mostly the last copy once more. Then the page runs on, and a game in it is not lost.
      setCopy(now => now?.of === file.name && now.text === text ? now : { of: file.name, src: url + '?keep', text });
    }).catch(() => { /* What is on show stays. The next copy tries again. */ });
    return () => ctrl.abort();
  }, [url, follow]);
  useEffect(() => {
    const listen = ({ source, data }: MessageEvent) => {
      if (data?.type !== 'starry:place' || source !== front.current?.contentWindow) return;
      const { at, ...there } = data;
      place.current = there;
      if (at) next.current?.contentWindow?.postMessage(data, '*');
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  // It may have been scrolled, or played with the keyboard, while the next one was drawing.
  useEffect(() => {
    on.current = file.name;
    next.current = null;
    if (place.current) front.current?.contentWindow?.postMessage(place.current, '*');
    if (document.activeElement?.parentElement === front.current?.parentElement) front.current?.focus({ preventScroll: true });
  }, [shown]);
  return <div className="xlf-live">
    {layers.map(layer => <iframe key={layer} ref={frame => { if (frame && layer === shown) front.current = frame; }}
      title={file.title} sandbox="allow-scripts" referrerPolicy="no-referrer" src={layer} inert={!!shown && layers.indexOf(layer) > layers.indexOf(shown)}
      onLoad={event => {
        // Without a place it is a question. The one on show answers with where it is.
        if (layer !== shown) { next.current = event.currentTarget; front.current?.contentWindow?.postMessage({ type: 'starry:place' }, '*'); }
        loaded(layer);
      }}/>)}
    {pointing && <XiaolanPoint {...pointing} page={front} shown={shown} ready={!!src && src === shown}/>}
  </div>;
}
