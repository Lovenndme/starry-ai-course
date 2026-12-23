import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { foxUrl, Sparkle } from '../assets/icons';
import { CourseSidebar } from '../components/CourseSidebar';
import { TopHeader } from '../components/TopHeader';
import { BADGES, FOOTPRINTS } from '../domain/achievements';
import { readProgress, readWorks } from '../store/freeCreateStore';
import { PROFILE_KEYS, parseLessonArchive } from '../store/profileStore';
import { BadgeMedal, FootprintIcon, MedalTitleIcon, StatIcon } from './achievements/AchievementArt';
import '../styles/achievements.css';

const HELP = ['这里能看到你点亮的星启徽章和每一步成长足迹。', '点任意徽章或足迹，可查看解锁详情与下一步建议。'];

const DEFAULT_LESSON1_TITLE = '喵喵的太空画廊';
const LESSON1_FOOTPRINT_TITLE = '完成第 1 课 · 灵感启航';

function readLatestLesson1Title(): string {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEYS.lessonArchive);
    const entries = parseLessonArchive(raw);
    const saved = entries
      .filter((entry) => entry.lesson === 1 && entry.status === 'saved' && entry.title.trim() !== '')
      .sort((a, b) => b.savedAt - a.savedAt);
    return saved[0]?.title.trim() || DEFAULT_LESSON1_TITLE;
  } catch {
    return DEFAULT_LESSON1_TITLE;
  }
}

const delay = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties;

/** 08 · 学习成就：统计胶囊 + 星启徽章墙 + 成长足迹（动态进度联动 + 全元素点击反馈）。 */
export function AchievementsPage({ onNotice }: { onNotice?: (msg: string) => void }) {
  const [progress, setProgress] = useState(readProgress);
  const [workCount, setWorkCount] = useState(() => readWorks().length);
  const [lesson1Title, setLesson1Title] = useState(readLatestLesson1Title);
  const [popped, setPopped] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => {
      setProgress(readProgress());
      setWorkCount(readWorks().length);
      setLesson1Title(readLatestLesson1Title());
    };
    window.addEventListener('storage', sync);
    window.addEventListener('starry:sync', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('starry:sync', sync);
    };
  }, []);

  const badges = useMemo(
    () =>
      BADGES.map((b, idx) => {
        if (idx === 0) return { ...b, earned: true };
        const lessonRequired = idx;
        return { ...b, earned: progress >= lessonRequired };
      }),
    [progress],
  );

  const footprints = useMemo(
    () =>
      FOOTPRINTS.map((f) =>
        f.title === LESSON1_FOOTPRINT_TITLE
          ? { ...f, detail: `获得 3 颗金星 · 保存《${lesson1Title}》` }
          : f,
      ),
    [lesson1Title],
  );

  const earnedCount = badges.filter((b) => b.earned).length;
  const remaining = badges.length - earnedCount;
  const stars = Math.min(15, progress * 3);

  const stats = [
    { icon: 'star' as const, prefix: '已获得', value: `${stars} / 15`, suffix: '颗星', tip: `每完成 1 门课获得 3 颗金星，当前已完成 ${progress} 课` },
    { icon: 'lesson' as const, prefix: '已完成', value: `${progress} / 5`, suffix: '课', tip: '点左侧「课程」可查看 AI 创想航线' },
    { icon: 'work' as const, prefix: '创作了', value: String(workCount), suffix: '件作品', tip: '点左侧「个人中心」可浏览或下载全部作品' },
  ];

  const encourageText =
    remaining > 0
      ? `还差 ${remaining} 枚徽章就集齐啦，去第 ${Math.min(5, progress + 1)} 课试试吧！`
      : '全部星启徽章都已点亮，快去自由创作做更多神奇作品吧！';

  const triggerBadge = (b: (typeof badges)[number]) => {
    setPopped(b.id);
    window.setTimeout(() => setPopped(null), 420);
    onNotice?.(b.earned ? `已点亮「${b.name}」：${b.desc}` : `「${b.name}」待解锁：${b.desc}`);
  };

  return (
    <div className="shell" data-page="achievements">
      <TopHeader crumbs={[{ label: '学生端', href: '#2' }, { label: '学习成就' }]} helpText={HELP} />
      <CourseSidebar active="achievement" />
      <main className="shell-main ach-main">
        <div className="ach-deco" aria-hidden="true">
          <span className="ach-dots" />
          <Sparkle className="ach-spark ach-spark-a" size={22} color="#FFD35A" />
          <Sparkle className="ach-spark ach-spark-b" size={26} color="#C9B8FA" />
          <Sparkle className="ach-spark ach-spark-c" size={18} color="#9BE6D3" />
        </div>

        <div className="ach-scroll">
          <header className="ach-head">
            <h1 className="ach-title">我的学习成就</h1>
            <ul className="ach-stats">
              {stats.map((s, i) => (
                <li key={s.icon} style={delay(120 + i * 80)}>
                  <button
                    type="button"
                    className={`ach-stat ach-stat-${s.icon}`}
                    onClick={() => onNotice?.(s.tip)}
                  >
                    <span className="ach-stat-icon">
                      <StatIcon name={s.icon} />
                    </span>
                    <span>
                      {s.prefix} <b>{s.value}</b> {s.suffix}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </header>

          <div className="ach-grid">
            <section className="ach-card ach-badges" aria-labelledby="ach-badges-title" style={delay(260)}>
              <h2 id="ach-badges-title" className="ach-card-title">
                <MedalTitleIcon />
                星启徽章墙
              </h2>
              <ul className="ach-badge-grid">
                {badges.map((b, i) => (
                  <li key={b.id} style={delay(380 + i * 90)}>
                    <button
                      type="button"
                      className={`ach-badge ${b.earned ? 'is-earned' : 'is-locked'}${popped === b.id ? ' is-pop' : ''}`}
                      aria-label={`${b.name}，${b.desc}，${b.earned ? '已获得' : '未解锁'}`}
                      onClick={() => triggerBadge(b)}
                    >
                      <span className="ach-medal">
                        <span className="ach-medal-glow" aria-hidden="true" />
                        <BadgeMedal id={b.id} earned={b.earned} />
                      </span>
                      <strong className="ach-badge-name">{b.name}</strong>
                      <span className="ach-badge-desc">{b.desc}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <section className="ach-card ach-trail" aria-labelledby="ach-trail-title" style={delay(340)}>
              <h2 id="ach-trail-title" className="ach-card-title">
                <FootprintIcon />
                成长足迹
              </h2>
              <ol className="ach-timeline">
                {footprints.map((f, i) => (
                  <li key={f.title} className="ach-step" style={delay(620 + i * 150)}>
                    <span className="ach-step-dot" aria-hidden="true" />
                    <button
                      type="button"
                      className="ach-step-card"
                      onClick={() => onNotice?.(`${f.title} · ${f.detail}`)}
                    >
                      <strong>{f.title}</strong>
                      <span>{f.detail}</span>
                    </button>
                  </li>
                ))}
              </ol>
              <button
                type="button"
                className="ach-cheer"
                style={delay(1150)}
                onClick={() => (window.location.hash = remaining > 0 ? '#2' : '#create')}
              >
                <img className="ach-cheer-fox" src={foxUrl} alt="" />
                <p>{encourageText}</p>
              </button>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
