import { useEffect, useRef, useState } from 'react';
import { mediaUrl, type Media } from '../lib/xiaolan';
import { isHtml, isPicture } from '../lib/xiaolanFiles';
import { ChatIcon } from './XiaolanReply';
import { useSwap } from './XiaolanTransitions';

/** What a file looks like, small: the page itself held on one frame, the picture, or an icon. A page moves while `playing`.
 *  While the file is still being made, each new copy takes the place of the last without a blank in between. */
export function FileCover({ file, playing }: { file: Media; playing?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  const page = isHtml(file);
  // A file still on its way up has no address on the gateway yet.
  const src = mediaUrl(file) + (file.url.startsWith('/') ? '?cover' : '');
  const { layers, shown, loaded, clear } = useSwap(src, 1000);
  useEffect(() => {
    if (!page) return;
    // Every page costs memory, so only those in view or about to be exist.
    const watch = new IntersectionObserver(entries => {
      const { isIntersecting } = entries.at(-1)!;
      setNear(isIntersecting);
      if (!isIntersecting) clear();
    }, { root: box.current!.closest('.xl-scroll, .xlf-list'), rootMargin: '240px 0px' });
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, [page]);
  useEffect(() => {
    if (shown) for (const frame of box.current!.querySelectorAll('iframe'))
      frame.contentWindow?.postMessage(playing ? 'starry:cover-play' : 'starry:cover-hold', '*');
  }, [playing, shown]);
  const picture = !page && isPicture(file);
  return <span className={page || picture ? 'xl-cover' : 'xl-cover is-icon'} ref={box} data-ready={!!shown || undefined} aria-hidden="true" inert>
    <ChatIcon name={file.kind === 'video' ? 'film' : /\.(?:html?|svg|js|css|py|ts)$/i.test(file.title) ? 'code' : 'file'}/>
    {/* Not lazy, several arriving together start at a size of 0 and a canvas sized from the window stays empty. */}
    {page ? near && layers.map(layer => <iframe key={layer} tabIndex={-1} loading="lazy" sandbox="allow-scripts" referrerPolicy="no-referrer" src={layer}
        data-next={!!shown && layer === src && layer !== shown || undefined} onLoad={() => loaded(layer)}/>)
      // A picture needs no second one: the browser shows the old one until the new one is there.
      : picture && (src || shown) && <img alt="" src={src || shown} crossOrigin="use-credentials" loading="lazy" onLoad={() => loaded(src)} onError={clear}/>}
  </span>;
}
