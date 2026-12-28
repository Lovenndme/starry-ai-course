import { useEffect, useRef, useState } from 'react';
import { mediaUrl, type Media } from '../lib/xiaolan';
import { isHtml, isPicture } from '../lib/xiaolanFiles';
import { ChatIcon } from './XiaolanReply';

/** What a file looks like, small: the page itself held on one frame, the picture, or an icon. A page moves while `playing`. */
export function FileCover({ file, playing }: { file: Media; playing?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [near, setNear] = useState(false);
  const [ready, setReady] = useState(false);
  const page = isHtml(file);
  useEffect(() => {
    if (!page) return;
    // Every page costs memory, so only those in view or about to be exist.
    const watch = new IntersectionObserver(entries => {
      const { isIntersecting } = entries.at(-1)!;
      setNear(isIntersecting);
      if (!isIntersecting) setReady(false);
    }, { root: box.current!.closest('.xl-scroll, .xlf-list'), rootMargin: '240px 0px' });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [page]);
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage(playing ? 'starry:cover-play' : 'starry:cover-hold', '*');
  }, [playing, ready]);
  // A file still on its way up has no address on the gateway yet.
  const src = mediaUrl(file) + (file.url.startsWith('/') ? '?cover' : '');
  const picture = !page && isPicture(file);
  return <span className={page || picture ? 'xl-cover' : 'xl-cover is-icon'} ref={box} data-ready={ready || undefined} aria-hidden="true" inert>
    <ChatIcon name={file.kind === 'video' ? 'film' : /\.(?:html?|svg|js|css|py|ts)$/i.test(file.title) ? 'code' : 'file'}/>
    {/* Not lazy, several arriving together start at a size of 0 and a canvas sized from the window stays empty. */}
    {page ? near && <iframe ref={frame} tabIndex={-1} loading="lazy" sandbox="allow-scripts" referrerPolicy="no-referrer" src={src} onLoad={() => setReady(true)}/>
      : picture && <img alt="" src={src} crossOrigin="use-credentials" loading="lazy" onLoad={() => setReady(true)}/>}
  </span>;
}
