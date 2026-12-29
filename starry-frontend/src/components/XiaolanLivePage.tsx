import { useEffect, useRef, useState } from 'react';
import { mediaUrl, type Media } from '../lib/xiaolan';
import { useSwap } from './XiaolanTransitions';

/** The page of a work. The next one draws itself behind the one on show, then takes over its place. That is another version, or
 *  a newer copy while Xiaolan is still making it. A copy takes over the scroll position, too. */
export function LivePage({ file }: { file: Media }) {
  // Opened while it was being made, it stays the same page when it is finished.
  const following = useRef('');
  if (file.live) following.current = file.name;
  else if (following.current !== file.name) following.current = '';
  const follow = !!following.current;
  const [copy, setCopy] = useState<{ of: string; src: string; text: string }>();
  const front = useRef<HTMLIFrameElement>(null);
  const place = useRef<unknown>(undefined);
  const url = mediaUrl(file);
  const src = !follow ? url : copy?.of === file.name ? copy.src : undefined;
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
      if (data?.type === 'starry:place' && source === front.current?.contentWindow) place.current = data;
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);
  const putBack = (frame: HTMLIFrameElement | null) => { if (newer && place.current) frame?.contentWindow?.postMessage(place.current, '*'); };
  // It may have been scrolled, or played with the keyboard, while the next one was drawing.
  useEffect(() => {
    if (!newer) place.current = undefined;
    on.current = file.name;
    putBack(front.current);
    if (document.activeElement?.parentElement === front.current?.parentElement) front.current?.focus({ preventScroll: true });
  }, [shown]);
  return <div className="xlf-live">
    {layers.map(layer => <iframe key={layer} ref={frame => { if (frame && layer === shown) front.current = frame; }}
      title={file.title} sandbox="allow-scripts" referrerPolicy="no-referrer" src={layer} inert={!!shown && layers.indexOf(layer) > layers.indexOf(shown)}
      onLoad={event => { putBack(event.currentTarget); loaded(layer); }}/>)}
  </div>;
}
