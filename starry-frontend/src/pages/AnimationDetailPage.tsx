import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Icon } from '../assets/icons';
import { CourseSidebar } from '../components/CourseSidebar';
import { beatPictureOf, DemoFilmVideo, posterOf, type DemoFilmHandle } from '../components/DemoFilmVideo';
import { FilmStrip } from '../components/FilmStrip';
import { SoundButton, useSound } from '../components/SoundButton';
import { TopHeader } from '../components/TopHeader';
import { COURSES, type CourseItem } from '../domain/courses';
import { DEMO_FILMS, readPickedFilm, savePickedFilm } from '../lib/animation/films';
import { readProgress } from '../store/freeCreateStore';
import { CourseGlyph, StarRow } from './CourseRoutePage';
import '../styles/onboarding.css';
import '../styles/animation.css';

const HELP = [
  '点右边胶片里的画，就能从头看那部动画。每部都有一招特别值得学，挑一招你最想用的。',
  '点「这节课学什么」可以展开本课目标，挑好以后点右下角「开始拍片 →」进片场。',
];

const LESSON3_GOALS = [
  '弄清楚画是怎么动起来的，录像和现场演有什么不一样',
  '学会把话说清楚：谁在动、先做什么、有多快、镜头怎么看',
  '把一本绘本拍成大约 30 秒的动画，改一处、比一比，再带回家',
];

/** 第 3 课 · 造梦片场详情页：看八部会动的绘本，挑一招去开拍。 */
export function AnimationDetailPage({ onNotice }: { onNotice: (msg: string) => void }) {
  const [progress, setProgress] = useState(readProgress);
  const [expanded, setExpanded] = useState(false);
  const [film, setFilm] = useState(readPickedFilm);
  /** 没人点之前，八部片最值得学的那几秒轮着放；点了哪部就从头放哪部 */
  const [touring, setTouring] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useSound();
  const [shaking, setShaking] = useState<number | null>(null);
  const player = useRef<DemoFilmHandle | null>(null);
  const screen = useRef<HTMLDivElement | null>(null);
  const bar = useRef<HTMLInputElement | null>(null);
  const beats = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    const sync = () => setProgress(readProgress());
    window.addEventListener('storage', sync);
    window.addEventListener('starry:sync', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('starry:sync', sync);
    };
  }, []);

  const pick = (id: string) => {
    if (!touring && id === film.id) player.current?.seek(0);
    setTouring(false);
    setFilm(DEMO_FILMS.find((item) => item.id === id) ?? film);
    savePickedFilm(id);
    player.current?.play();
  };

  const jump = (time: number) => {
    setTouring(false);
    savePickedFilm(film.id);
    player.current?.seek(time);
    player.current?.play();
  };

  const showTime = (time: number) => {
    screen.current?.style.setProperty('--at', String(time / film.seconds));
    if (bar.current) bar.current.value = String(time);
    film.say.forEach((part, index) => beats.current?.children[index]?.classList.toggle('is-on', time >= part.at && time < film.to + 1));
  };

  const completed = Math.min(5, Math.max(0, progress));
  const nextLesson = Math.min(5, completed + 1);
  const pct = Math.round((completed / 5) * 100);

  const handleMiniClick = (c: CourseItem, locked: boolean) => {
    if (c.lesson === 1) {
      window.location.hash = '#3';
      return;
    }
    if (c.lesson === 2) {
      window.location.hash = '#lesson2';
      return;
    }
    if (c.lesson === 3) {
      onNotice('当前正在查看第 3 课《造梦片场》');
      return;
    }
    if (locked) {
      setShaking(c.lesson);
      window.setTimeout(() => setShaking(null), 460);
      const prev = COURSES[c.lesson - 2];
      onNotice(`完成第 ${prev.lesson} 课《${prev.name}》后即可解锁第 ${c.lesson} 课《${c.name}》`);
      return;
    }
    onNotice(`第 ${c.lesson} 课《${c.name}》即将上线，可先点右下角「开始拍片 →」体验造梦片场`);
  };

  return (
    <div className="shell" data-page="animation-detail">
      <TopHeader crumbs={[{ label: '学生端', href: '#2' }, { label: '课程', href: '#2' }, { label: '造梦片场' }]} helpText={HELP} />
      <CourseSidebar active="course" onReselect={() => (window.location.hash = '#2')} />

      <main className="shell-main ld-main">
        <div className="ld-layout">
          <aside className="ld-rail" aria-label="课程列表">
            <header className="ld-rail-head">
              <h2>AI 创想航线</h2>
              <div className="cr-progress-row">
                <div className="cr-bar" role="progressbar" aria-valuenow={completed} aria-valuemin={0} aria-valuemax={5}>
                  <span className="cr-bar-fill" style={{ width: `${pct}%` }} />
                </div>
                <span className="cr-bar-text">已完成 {completed} / 5</span>
              </div>
            </header>

            <ol className="ld-list">
              {COURSES.map((c, idx) => {
                const earned = c.lesson <= completed;
                const locked = c.lesson > nextLesson && c.lesson > 3;
                const selected = c.lesson === 3;
                return (
                  <li
                    key={c.lesson}
                    className={`ld-item${idx % 2 === 1 ? ' is-zig' : ''}${selected ? ' is-active' : ''}${locked ? ' is-locked' : ''}${shaking === c.lesson ? ' is-shake' : ''}`}
                    style={{ '--c': c.color, '--d': c.deep, '--chip-bg': c.chipBg, '--chip-ink': c.chipInk, '--chip-bd': c.chipBorder, '--delay': `${idx * 65}ms` } as CSSProperties}
                  >
                    <button type="button" className="ld-item-btn" aria-current={selected ? 'true' : undefined} onClick={() => handleMiniClick(c, locked)}>
                      <span className="ld-disc">
                        <span className="ld-disc-top">
                          <CourseGlyph kind={c.glyph} locked={locked} />
                        </span>
                      </span>
                      <span className="ld-meta">
                        <StarRow earned={earned} locked={locked} />
                        <span className="cr-chip ld-chip">第 {c.lesson} 课</span>
                        <strong className="ld-name">
                          {c.name}
                          {selected && <Icon name="next" size={16} strokeWidth={2.6} />}
                        </strong>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </aside>

          <section className="ld-card" aria-labelledby="film-ld-title">
            <button type="button" className="ld-close" title="关闭课程详情，返回航线" aria-label="关闭课程详情" onClick={() => (window.location.hash = '#2')}>
              <Icon name="close" size={20} strokeWidth={2} />
            </button>

            <div className="ld-card-inner">
              <header className="ld-head">
                <div className="ld-head-row">
                  <span className="ld-eyebrow">第 3 课</span>
                  <h1 id="film-ld-title" className="ld-title">
                    用 AI 导演你的小动画与视频故事
                  </h1>
                </div>
                <p className="ld-desc">八本绘本都变成了动画。看一看，挑一招你最想学的，带去片场当导演。</p>
              </header>

              <section className="motion-gallery" aria-label="八部会动的绘本">
                <div className="motion-show">
                  <div className="motion-screen" ref={screen} style={{ '--from': film.from / film.seconds, '--to': film.to / film.seconds } as CSSProperties}>
                    <DemoFilmVideo
                      key={film.id}
                      ref={player}
                      film={film}
                      clip={touring}
                      muted={touring || muted}
                      autoPlay
                      onTime={showTime}
                      onPlaying={setPlaying}
                      onEnd={() => touring && setFilm(DEMO_FILMS[(DEMO_FILMS.indexOf(film) + 1) % DEMO_FILMS.length])}
                    />
                    <button type="button" className="motion-screen-hit" aria-label={touring ? `从头看《${film.title}》` : playing ? '停一下' : '接着放'} onClick={() => (touring ? pick(film.id) : player.current?.toggle())}>
                      {!playing && !touring && (
                        <span className="film-play" aria-hidden="true">
                          <PlayMark />
                        </span>
                      )}
                    </button>
                    <span className="motion-screen-book">
                      《{film.title}》<small>{film.author}</small>
                    </span>
                    {touring ? (
                      <span className="motion-screen-hint" aria-hidden="true">
                        点一下，从头看整部
                      </span>
                    ) : (
                      <SoundButton className="motion-screen-sound" muted={muted} onChange={setMuted} />
                    )}
                    {!touring && (
                      <input
                        ref={bar}
                        type="range"
                        className="motion-screen-bar"
                        aria-label="放到哪里了"
                        min={0}
                        max={film.seconds}
                        step={0.1}
                        defaultValue={0}
                        onChange={(event) => player.current?.seek(Number(event.target.value))}
                      />
                    )}
                  </div>
                  <div className="motion-say">
                    <div className="motion-say-head">
                      <strong>学一招：{film.move}</strong>
                      <button type="button" onClick={() => jump(film.from)}>
                        再看这一招
                      </button>
                    </div>
                    <ol className="motion-beats" ref={beats}>
                      {film.say.map((part, index) => (
                        <li key={part.text}>
                          <button type="button" onClick={() => jump(part.at)}>
                            <img src={beatPictureOf(film, index)} alt="" />
                            <span>{part.text}</span>
                          </button>
                        </li>
                      ))}
                    </ol>
                    <p className="motion-say-tip">
                      <b>小窍门</b>
                      {film.tip}
                    </p>
                  </div>
                  <FilmStrip
                    label="挑一部动画"
                    current={film.id}
                    onPick={pick}
                    frames={DEMO_FILMS.map((item) => ({ id: item.id, title: item.move, picture: <img src={posterOf(item)} alt={`《${item.title}》`} /> }))}
                  />
                </div>
              </section>

              <div className={`ld-learn-box${expanded ? ' is-open' : ''}`}>
                <div className="ld-learn-inner">
                  <ul>
                    {LESSON3_GOALS.map((goal) => (
                      <li key={goal}>{goal}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <footer className="ld-footer">
                <button type="button" className={`ld-toggle${expanded ? ' is-open' : ''}`} aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
                  <span>这节课学什么</span>
                  <Icon name="down" size={16} strokeWidth={2.2} />
                </button>
                <span className="ld-picked-inline" aria-live="polite">
                  带去片场的一招：<strong>{film.move}</strong>
                </span>
                <button
                  type="button"
                  className="v2-button v2-primary physical-control ld-start-btn"
                  onClick={() => {
                    savePickedFilm(film.id);
                    window.location.hash = '#lesson3-studio';
                  }}
                >
                  <span className="physical-face">
                    <span>开始拍片 →</span>
                  </span>
                </button>
              </footer>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

function PlayMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 20 20" fill="currentColor">
      <path d="M6 4.2a.8.8 0 0 1 1.2-.7l9 5.8a.8.8 0 0 1 0 1.4l-9 5.8A.8.8 0 0 1 6 15.8V4.2Z" />
    </svg>
  );
}
