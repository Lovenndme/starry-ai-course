import { useEffect, useState } from 'react';
import type { WorkOptions } from '../domain/freeCreateWorks';

const SCENES = [
  '月球上开了一家太空甜品店，招牌是一颗会发光的甜甜圈星球。',
  '小猫宇航员点了一份彩虹冰淇淋，冰淇淋竟然像火箭一样飞了起来！',
  '流星送来了草莓果酱，整片星空都变得甜甜的。',
  '打烊啦！甜品店的灯一盏盏亮起，等你明天再来。',
];

/** 太空甜品店：4 幕会动的翻页故事。 */
export function DessertWork({ options, title }: { options: WorkOptions; title: string }) {
  const [scene, setScene] = useState(0);
  const [auto, setAuto] = useState(true);

  useEffect(() => {
    if (!auto) return;
    const id = window.setInterval(() => setScene((s) => (s + 1) % SCENES.length), 5200);
    return () => window.clearInterval(id);
  }, [auto]);

  const go = (n: number) => {
    setAuto(false);
    setScene((n + SCENES.length) % SCENES.length);
  };

  return (
    <div className={`ds ds-theme-${options.theme}`} data-scene={scene}>
      <div className="ds-sky" aria-hidden="true">
        {Array.from({ length: 26 }, (_, i) => (
          <i key={i} style={{ left: `${(i * 37) % 100}%`, top: `${(i * 23) % 70}%`, animationDelay: `${(i % 8) * 0.35}s` }} />
        ))}
        {options.stars && (
          <>
            <b className="ds-meteor m1" />
            <b className="ds-meteor m2" />
            <b className="ds-meteor m3" />
          </>
        )}
      </div>

      <h2 className="ds-title">{title}</h2>

      <div className="ds-stage" aria-hidden="true">
        <div className="ds-moon" />
        <div className="ds-shop">
          <div className="ds-donut">
            <span />
          </div>
          <div className="ds-roof" />
          <div className="ds-house">
            <span className="ds-window w1" />
            <span className="ds-window w2" />
            <span className="ds-door" />
          </div>
        </div>
        <div className="ds-cat">
          <span className="ds-cat-helmet" />
          <span className="ds-cat-face" />
        </div>
        <div className="ds-icecream">
          <span className="ds-scoop s1" />
          <span className="ds-scoop s2" />
          <span className="ds-scoop s3" />
          <span className="ds-cone" />
          <span className="ds-flame" />
        </div>
        <div className="ds-jam">
          <span />
          <span />
          <span />
        </div>
        <div className="ds-cupcake-planet" />
        {options.extra && (
          <div className="ds-robot">
            <span className="ds-robot-head" />
            <span className="ds-robot-body" />
            <span className="ds-robot-tray" />
          </div>
        )}
      </div>

      <div className="ds-caption">
        <p key={scene}>{SCENES[scene]}</p>
        <div className="ds-nav">
          <button type="button" onClick={() => go(scene - 1)} aria-label="上一幕">
            ‹
          </button>
          <div className="ds-dots">
            {SCENES.map((_, i) => (
              <button key={i} type="button" aria-label={`第 ${i + 1} 幕`} aria-current={i === scene ? 'step' : undefined} onClick={() => go(i)} />
            ))}
          </div>
          <button type="button" className="ds-next" onClick={() => go(scene + 1)}>
            下一幕 ›
          </button>
        </div>
      </div>
    </div>
  );
}
