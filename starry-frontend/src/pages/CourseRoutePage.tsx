import { useEffect, useState, type CSSProperties } from 'react';
import type ChatWindow from './XiaolanHomeChat';
import type { XiaolanDraft } from './XiaolanHomeChat';
import { foxUrl, Icon, Sparkle } from '../assets/icons';
import { CourseSidebar } from '../components/CourseSidebar';
import { ModalDialog } from '../components/ModalDialog';
import { TopHeader } from '../components/TopHeader';
import { COURSES, type CourseGlyphKind, type CourseItem } from '../domain/courses';
import { readProgress } from '../store/freeCreateStore';
import '../styles/onboarding.css';
import '../styles/xiaolan-entry.css';

const HELP = [
  '点亮蓝色「灵感启航」进入第 1 课详情，随时重温和小蓝做太空画廊的课堂。',
  '左导航可直接切换自由创作、学习成就与个人中心。',
];

/** 课程微立体图标（用于 02 横向大圆台 与 03 纵向小圆台）。 */
export function CourseGlyph({ kind, locked }: { kind: CourseGlyphKind; locked: boolean }) {
  const stroke = locked ? '#9BA7B2' : '#FFFFFF';
  const accent = locked ? '#AEB8C2' : undefined;
  return (
    <svg className="cr-glyph" viewBox="0 0 64 64" aria-hidden="true">
      {kind === 'idcard' && (
        <g transform="rotate(-6 32 32)">
          <rect x="10" y="16" width="44" height="32" rx="7" fill={locked ? '#DCE3E9' : '#3C8FE3'} transform="translate(0 3)" opacity=".45" />
          <rect x="10" y="16" width="44" height="32" rx="7" fill={locked ? '#EFF3F6' : '#E5F4FF'} stroke={locked ? '#A8B3BE' : '#2672C7'} strokeWidth="2.5" />
          <circle cx="23" cy="29" r="4.5" fill={accent || '#3388DF'} />
          <path d="M16 41q7-6 14 0" fill="none" stroke={accent || '#3388DF'} strokeWidth="3" strokeLinecap="round" />
          <path d="M35 27h12M35 34h12M35 40h8" stroke={accent || '#4AA1EA'} strokeWidth="2.8" strokeLinecap="round" />
        </g>
      )}
      {kind === 'canvas' && (
        <g transform="rotate(-6 32 32)">
          <rect x="12" y="17" width="40" height="30" rx="5" fill={locked ? '#EFF3F6' : '#FFF8E3'} stroke={locked ? '#A8B3BE' : '#C98316'} strokeWidth="2.6" />
          <path d="M16 41l9-10 7 6 6-7 10 11Z" fill={accent || '#F4B63D'} />
          <circle cx="24" cy="25" r="3" fill={accent || '#FF8D6E'} />
          <path d="M40 35l11-12" stroke={accent || '#A75E17'} strokeWidth="3.6" strokeLinecap="round" />
          <circle cx="38" cy="37" r="3" fill={accent || '#5EB5F5'} />
        </g>
      )}
      {kind === 'clapper' && (
        <g transform="rotate(-6 32 32)">
          <rect x="12" y="26" width="40" height="24" rx="5" fill={locked ? '#EFF3F6' : '#F3ECFF'} stroke={locked ? '#A8B3BE' : '#6F4BD0'} strokeWidth="2.6" />
          <g transform="rotate(-12 12 24)">
            <rect x="12" y="16" width="40" height="9" rx="3" fill={locked ? '#B5BFC9' : '#6A47C8'} />
            <path d="M19 16l4 9M29 16l4 9M39 16l4 9" stroke={stroke} strokeWidth="2.6" />
          </g>
          <path d="M28 32v12l11-6Z" fill={accent || '#7E5BE0'} strokeLinejoin="round" />
        </g>
      )}
      {kind === 'gamepad' && (
        <g transform="rotate(-5 32 32)">
          <path
            d="M19 22h26q11 0 12 14 1 11-6 11-5 0-8-6H21q-3 6-8 6-7 0-6-11 1-14 12-14Z"
            fill={locked ? '#ECE4E2' : '#F5EEFF'}
            stroke={locked ? '#A6908B' : '#7452D6'}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path d="M21 29v9M16.5 33.5h9" stroke={locked ? '#9B8480' : '#7452D6'} strokeWidth="3" strokeLinecap="round" />
          <circle cx="43" cy="31" r="2.3" fill={locked ? '#B29B96' : '#FF7C74'} />
          <circle cx="47" cy="35" r="2.3" fill={locked ? '#B29B96' : '#5EB5F5'} />
          <circle cx="39" cy="35" r="2.3" fill={locked ? '#B29B96' : '#FFC23D'} />
        </g>
      )}
      {kind === 'rocket' && (
        <g transform="rotate(36 32 32)">
          <path d="M26 42q6 10 12 0Z" fill={locked ? '#B8C6BF' : '#FF9E44'} />
          <path d="M24 40Q22 20 32 10Q42 20 40 40Z" fill={locked ? '#EDF3F0' : '#FFFFFF'} stroke={locked ? '#8EA89C' : '#3C8C71'} strokeWidth="2.5" />
          <circle cx="32" cy="25" r="4.5" fill={locked ? '#B6C9C0' : '#7CC8F8'} stroke={locked ? '#8EA89C' : '#3C8C71'} strokeWidth="1.8" />
          <path d="M24 33l-7 8 7-1ZM40 33l7 8-7-1Z" fill={locked ? '#9EB6AA' : '#FF7F73'} />
        </g>
      )}
    </svg>
  );
}

export function StarRow({ earned, locked }: { earned: boolean; locked: boolean }) {
  return (
    <span className="cr-stars" aria-label={earned ? '已获得 3 颗星' : locked ? '未解锁' : '待获得 3 颗星'}>
      {[0, 1, 2].map((i) => (
        <svg key={i} width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M12 2.4l2.9 5.9 6.5.9-4.7 4.6 1.1 6.4L12 17.2l-5.8 3 1.1-6.4-4.7-4.6 6.5-.9Z"
            fill={earned ? '#FFBA2C' : '#CDD6DF'}
            stroke={earned ? '#E79616' : 'none'}
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </svg>
      ))}
      {locked && (
        <span className="cr-lock-ic" aria-hidden="true">
          <Icon name="lock" size={14} strokeWidth={2.2} />
        </span>
      )}
    </span>
  );
}

/** 02 · AI 创想航线：纯代码 1:1 还原 + 4 项左栏 + 第 3 课造梦片场 / 第 4 课逻辑工坊对调 + 全动效与反馈。 */
export function CourseRoutePage({ onNotice }: { onNotice: (msg: string) => void }) {
  const [progress, setProgress] = useState(readProgress);
  const [shaking, setShaking] = useState<number | null>(null);
  const [modalCourse, setModalCourse] = useState<CourseItem | null>(null);
  const [XiaolanHomeChat, setChatWindow] = useState<typeof ChatWindow | null>(null);
  const [openingChat, setOpeningChat] = useState(false);
  const [drafts] = useState(() => new Map<string, XiaolanDraft>());

  async function openChat() {
    if (openingChat) return;
    setOpeningChat(true);
    try {
      const chat = await import('./XiaolanHomeChat');
      setChatWindow(() => chat.default);
    } catch {
      onNotice('小蓝没有加载成功，请检查网络后刷新页面。');
    } finally { setOpeningChat(false); }
  }

  useEffect(() => {
    const sync = () => setProgress(readProgress());
    window.addEventListener('storage', sync);
    window.addEventListener('starry:sync', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('starry:sync', sync);
    };
  }, []);

  const completed = Math.min(5, Math.max(0, progress));
  const nextLesson = Math.min(5, completed + 1);
  const pct = Math.round((completed / 5) * 100);

  const handleNodeClick = (c: CourseItem, locked: boolean) => {
    if (c.lesson === 1) {
      window.location.hash = '#3';
      return;
    }
    if (c.lesson === 2) {
      window.location.hash = '#lesson2';
      return;
    }
    if (locked) {
      setShaking(c.lesson);
      window.setTimeout(() => setShaking(null), 460);
      const prev = COURSES[c.lesson - 2];
      onNotice(`完成第 ${prev.lesson} 课《${prev.name}》后即可解锁第 ${c.lesson} 课《${c.name}》`);
      return;
    }
    if (c.lesson === 3) {
      window.location.hash = '#lesson3';
      return;
    }
    setModalCourse(c);
  };

  return (
    <div className="shell" data-page="route">
      <TopHeader crumbs={[{ label: '学生端', href: '#2' }, { label: '课程' }]} helpText={HELP} />
      <CourseSidebar active="course" />

      <main className="shell-main cr-main">
        {/* 星空背景装饰 */}
        <div className="cr-bg" aria-hidden="true">
          <span className="cr-dots" />
          <svg className="cr-constellation c-top" viewBox="0 0 180 90">
            <path d="M16 74 L66 44 L96 62 L148 16" fill="none" stroke="#BDD6EF" strokeWidth="1.8" />
            {[
              [16, 74],
              [66, 44],
              [96, 62],
              [148, 16],
            ].map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="3.4" fill="#A6C8EB" />
            ))}
          </svg>
          <svg className="cr-constellation c-bot" viewBox="0 0 180 90">
            <path d="M18 68 L62 32 L106 58 L158 24" fill="none" stroke="#CFC4F2" strokeWidth="1.8" />
            {[
              [18, 68],
              [62, 32],
              [106, 58],
              [158, 24],
            ].map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="3.4" fill="#BCAEEA" />
            ))}
          </svg>
          {/* 右上金星环 */}
          <svg className="cr-planet cr-planet-gold" viewBox="0 0 130 96">
            <circle cx="65" cy="48" r="28" fill="#FAD398" />
            <path d="M40 38Q65 48 90 38" stroke="#F4BD6C" strokeWidth="4" fill="none" />
            <path d="M38 56Q65 66 92 56" stroke="#F4BD6C" strokeWidth="3.5" fill="none" />
            <ellipse cx="65" cy="48" rx="54" ry="13" fill="none" stroke="#F6C987" strokeWidth="6" transform="rotate(-14 65 48)" opacity=".85" />
          </svg>
          {/* 左下蓝星环 */}
          <svg className="cr-planet cr-planet-blue" viewBox="0 0 136 96">
            <ellipse cx="68" cy="48" rx="56" ry="18" fill="none" stroke="#BFD6EC" strokeWidth="2" strokeDasharray="5 6" transform="rotate(14 68 48)" />
            <circle cx="68" cy="48" r="22" fill="#A9D5F5" />
            <path d="M48 44Q68 51 88 44" stroke="#85BFEA" strokeWidth="3.5" fill="none" />
            <circle cx="116" cy="56" r="4.5" fill="#B5A4EA" />
            <circle cx="24" cy="30" r="3.5" fill="#FFD35A" />
          </svg>
          <Sparkle className="cr-sp s1" size={14} color="#9ACDF6" />
          <Sparkle className="cr-sp s2" size={18} color="#FFD25A" />
          <Sparkle className="cr-sp s3" size={20} color="#98CDF8" />
          <Sparkle className="cr-sp s4" size={16} color="#C0AEF5" />
          <Sparkle className="cr-sp s5" size={14} color="#FFD25A" />
          <Sparkle className="cr-sp s6" size={18} color="#9ACDF6" />
        </div>

        <div className="cr-inner xl-home">
          <header className="cr-head xl-head">
            <h1>AI 创想航线</h1>
            <div className="cr-progress-row">
              <div className="cr-bar" role="progressbar" aria-valuenow={completed} aria-valuemin={0} aria-valuemax={5} aria-label="课程完成进度">
                <span className="cr-bar-fill" style={{ width: `${pct}%` }} />
              </div>
              <span className="cr-bar-text">已完成 {completed} / 5</span>
            </div>
            <button type="button" className="xl-launch" aria-haspopup="dialog" aria-busy={openingChat} onClick={openChat}>
              <img src={foxUrl} alt=""/>
              {openingChat ? '正在打开…' : '和小蓝聊聊'}
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" fill="currentColor" />
                <path d="M7 11h.1m4.9 0h.1m4.9 0h.1" stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
              </svg>
            </button>
          </header>

          <section className="cr-track-wrap" aria-label="五门课程航线">
            {/* 交错波浪虚线航线 */}
            <svg className="cr-wave" viewBox="0 0 1120 260" preserveAspectRatio="none" aria-hidden="true">
              <path
                className="cr-wave-lit"
                d="M112 104 C202 104, 242 163, 336 163 C430 163, 468 104, 560 104"
                fill="none"
                stroke="#7EC0EC"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray="10 14"
              />
              <path
                className="cr-wave-dim"
                d="M560 104 C652 104, 692 163, 784 163 C876 163, 916 104, 1008 104"
                fill="none"
                stroke="#CAD5E0"
                strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray="10 14"
              />
            </svg>

            <ol className="cr-nodes">
              {COURSES.map((c, idx) => {
                const earned = c.lesson <= completed;
                const isNext = c.lesson === nextLesson;
                const locked = c.lesson > nextLesson;
                const offset = idx % 2 === 1;
                return (
                  <li
                    key={c.lesson}
                    className={`cr-node${offset ? ' is-low' : ''}${earned ? ' is-earned' : ''}${isNext ? ' is-next' : ''}${locked ? ' is-locked' : ''}${shaking === c.lesson ? ' is-shake' : ''}`}
                    style={
                      {
                        '--c': locked ? c.color : c.color,
                        '--d': c.deep,
                        '--chip-bg': c.chipBg,
                        '--chip-ink': c.chipInk,
                        '--chip-bd': c.chipBorder,
                        '--delay': `${idx * 75}ms`,
                      } as CSSProperties
                    }
                  >
                    {isNext && (
                      <div className="cr-next-tip" aria-hidden="true">
                        <span className="cr-tip-mark" />
                        <span>下一课</span>
                      </div>
                    )}
                    <button
                      type="button"
                      className="cr-node-btn"
                      aria-label={`第 ${c.lesson} 课 · ${c.name}${earned ? '，已完成' : isNext ? '，下一课' : '，未解锁'}`}
                      onClick={() => handleNodeClick(c, locked)}
                    >
                      <span className="cr-disc">
                        <span className="cr-disc-top">
                          <CourseGlyph kind={c.glyph} locked={locked} />
                        </span>
                      </span>
                      <StarRow earned={earned} locked={locked} />
                      <span className="cr-chip">第 {c.lesson} 课</span>
                      <strong className="cr-name">{c.name}</strong>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      </main>

      {XiaolanHomeChat && <XiaolanHomeChat drafts={drafts} onClose={() => setChatWindow(null)} />}

      <ModalDialog
        open={modalCourse !== null}
        title={modalCourse ? `第 ${modalCourse.lesson} 课 · ${modalCourse.name}` : ''}
        onClose={() => setModalCourse(null)}
        actionLabel={modalCourse?.lesson === 2 ? '去个人中心看作品' : completed >= 4 ? '进入全能自由创作' : '去自由创作解锁'}
        cancelLabel="知道了"
        onAction={() => {
          window.location.hash = modalCourse?.lesson === 2 ? '#profile' : '#create';
        }}
      >
        {modalCourse?.lesson === 2 ? (
          <>
            <p>你已经完成了第 2 课《创想画室》，获得了 3 颗金星，并保存了作品《月球甜品屋》！</p>
            <p className="fine">当前完整交互课堂优先开放第 1 课《灵感启航》，你也可以去个人中心重温《月球甜品屋》。</p>
          </>
        ) : modalCourse && modalCourse.lesson <= completed ? (
          <>
            <p>
              你已完成 <strong>第 {modalCourse.lesson} 课《{modalCourse.name}》</strong>，点亮了「{modalCourse.ability}」并获得 3 颗金星！
            </p>
            <p className="fine">基础能力已集齐，快去「自由创作」唤醒全能小蓝，把你的奇思妙想变成作品吧。</p>
          </>
        ) : (
          <>
            <p>
              <strong>第 {modalCourse?.lesson} 课《{modalCourse?.name}》</strong>将带你解锁「{modalCourse?.ability}」：{modalCourse?.subtitle}。
            </p>
            <p className="fine">本课交互课堂正在搭建中；你可直接点顶栏「已解锁版」或点下方按钮前往「自由创作」一键体验解锁全流程。</p>
          </>
        )}
      </ModalDialog>
    </div>
  );
}
