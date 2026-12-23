import { useMemo, useState } from 'react';
import { foxUrl } from '../assets/icons';
import type { WorkOptions } from '../domain/freeCreateWorks';

/** 通用兜底作品：标题 + 创意描述 + 可点击收集的漂浮星星。 */
export function GenericWork({ options, title, prompt }: { options: WorkOptions; title: string; prompt: string }) {
  const stars = useMemo(
    () =>
      Array.from({ length: 9 }, (_, i) => ({
        id: i,
        left: 8 + ((i * 41) % 84),
        top: 16 + ((i * 29) % 58),
        size: 22 + (i % 3) * 10,
        delay: (i % 5) * 0.4,
        color: ['#FFD35A', '#FF9EC4', '#8FD3FF', '#B99CFF'][i % 4],
      })),
    [],
  );
  const [got, setGot] = useState<Set<number>>(new Set());

  const collect = (id: number) =>
    setGot((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });

  const all = got.size === stars.length;

  return (
    <div className={`gw gw-theme-${options.theme}`}>
      <div className="gw-bg" aria-hidden="true">
        <span className="gw-blob b1" />
        <span className="gw-blob b2" />
        <span className="gw-blob b3" />
        {options.stars && (
          <>
            <b className="gw-meteor m1" />
            <b className="gw-meteor m2" />
            <b className="gw-meteor m3" />
          </>
        )}
      </div>
      <div className="gw-copy">
        <h2>{title}</h2>
        <p>{prompt}</p>
        <span className="gw-count">
          {all ? '星星全部收集啦！' : `点点星星，已收集 ${got.size} / ${stars.length}`}
        </span>
      </div>
      {stars.map((s) => (
        <button
          key={s.id}
          type="button"
          className={`gw-star${got.has(s.id) ? ' got' : ''}`}
          style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size, animationDelay: `${s.delay}s`, color: s.color }}
          onClick={() => collect(s.id)}
          aria-label="收集星星"
          disabled={got.has(s.id)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 1.5l3 6.6 7.2.8-5.4 4.9 1.5 7.1L12 17.3l-6.3 3.6 1.5-7.1L1.8 8.9 9 8.1Z" fill="currentColor" />
          </svg>
        </button>
      ))}
      {options.extra && (
        <div className="gw-fox">
          <img src={foxUrl} alt="" />
          <span>一起来玩吧！</span>
        </div>
      )}
      {all && <div className="gw-fireworks" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ ['--a' as string]: `${i * 30}deg` }} />)}</div>}
    </div>
  );
}
