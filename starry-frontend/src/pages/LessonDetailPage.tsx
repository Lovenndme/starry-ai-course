import { useEffect, useState, type CSSProperties } from 'react';
import { Icon } from '../assets/icons';
import { CourseSidebar } from '../components/CourseSidebar';
import { ThemeTrialOverlay } from '../components/ThemeTrialOverlay';
import { TopHeader } from '../components/TopHeader';
import {
  markThemeTried,
  readSelectedThemeId,
  readTriedThemeIds,
  saveSelectedThemeId,
  type CourseThemeId,
} from '../domain/courseThemes';
import { COURSES, type CourseItem } from '../domain/courses';
import {
  DEFAULT_INSPIRATION_ID,
  INSPIRATION_ARCHS,
  INSPIRATION_TEMPLATES,
  getArchIndex,
  getTemplateById,
  getTemplatesByArch,
  resolveInspirationId,
  type ArchId,
} from '../domain/inspirationCatalog';
import { resolveTemplateCoverSrc } from '../lib/inspiration/inlineAssets';
import { readProgress } from '../store/freeCreateStore';
import { CourseGlyph, StarRow } from './CourseRoutePage';
import '../styles/onboarding.css';

const HELP = [
  '先在上方四个分类里挑选喜欢的灵感，直接点卡片就能全屏试玩真实示例。',
  '点「这节课学什么」可展开本课目标，选好后点右下角「开始学习 →」，进入小蓝的互动课堂。',
];

const LESSON1_GOALS = [
  '认识个人空间的三要素：自我介绍、作品展示与有趣互动',
  '给 AI 伙伴小蓝定制名字、性格与说话方式，并试说对比',
  '通过对话改天空、加流星、调月亮，导出属于自己的独立网页',
];

function getValidTemplate(id: unknown) {
  const resolved = resolveInspirationId(id);
  return getTemplateById(resolved) ?? getTemplateById(DEFAULT_INSPIRATION_ID) ?? INSPIRATION_TEMPLATES[0];
}

/** 03 · 灵感启航（第 1 课详情）：4 主题大类 × 16 真模板卡片 + 隔离全屏试玩。 */
export function LessonDetailPage({ onNotice }: { onNotice: (msg: string) => void }) {
  const [progress, setProgress] = useState(readProgress);
  const [expanded, setExpanded] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(readSelectedThemeId);
  const [triedTemplateIds, setTriedTemplateIds] = useState<string[]>(readTriedThemeIds);
  const [activeArchId, setActiveArchId] = useState<ArchId>(() => getValidTemplate(readSelectedThemeId()).arch);
  const [trialTemplateId, setTrialTemplateId] = useState<string | null>(null);
  const [shaking, setShaking] = useState<number | null>(null);

  useEffect(() => {
    const sync = () => {
      setProgress(readProgress());
      setSelectedTemplateId(readSelectedThemeId());
      setTriedTemplateIds(readTriedThemeIds());
    };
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
  const selectedTemplate = getValidTemplate(selectedTemplateId);
  const trialTemplate = trialTemplateId ? getValidTemplate(trialTemplateId) : null;

  const activeArchIndex = Math.max(0, getArchIndex(activeArchId));
  const activeArch = INSPIRATION_ARCHS[activeArchIndex] ?? INSPIRATION_ARCHS[0];
  const visibleTemplates = getTemplatesByArch(activeArch.id);

  const handleOpenTemplate = (id: string) => {
    const validId = resolveInspirationId(id) as CourseThemeId;
    const saved = saveSelectedThemeId(validId);
    setSelectedTemplateId(saved.id);
    setTrialTemplateId(getValidTemplate(saved.id).id);
  };

  const handleExitTrial = (id: string) => {
    setTriedTemplateIds(markThemeTried(resolveInspirationId(id) as CourseThemeId));
    setTrialTemplateId(null);
  };

  const handleSelectAndStartFromTrial = (id: string) => {
    const validId = resolveInspirationId(id) as CourseThemeId;
    setTriedTemplateIds(markThemeTried(validId));
    const saved = saveSelectedThemeId(validId);
    setSelectedTemplateId(saved.id);
    setTrialTemplateId(null);
    window.location.hash = '#5';
  };

  const handleStartLearning = () => {
    saveSelectedThemeId(resolveInspirationId(selectedTemplateId) as CourseThemeId);
    window.location.hash = '#5';
  };

  const handleMiniClick = (c: CourseItem, locked: boolean) => {
    if (c.lesson === 1) {
      onNotice('当前正在查看第 1 课《灵感启航》');
      return;
    }
    if (locked) {
      setShaking(c.lesson);
      window.setTimeout(() => setShaking(null), 460);
      const prev = COURSES[c.lesson - 2];
      onNotice(`完成第 ${prev.lesson} 课《${prev.name}》后即可解锁第 ${c.lesson} 课《${c.name}》`);
      return;
    }
    if (c.lesson === 2) {
      window.location.hash = '#lesson2';
      return;
    }
    if (c.lesson === 3) {
      window.location.hash = '#lesson3';
      return;
    }
    onNotice(`第 ${c.lesson} 课《${c.name}》即将上线，可先点右侧「开始学习 →」或前往自由创作体验`);
  };

  return (
    <div className="shell" data-page="lesson-detail">
      <TopHeader crumbs={[{ label: '学生端', href: '#2' }, { label: '课程', href: '#2' }]} helpText={HELP} />
      <CourseSidebar active="course" onReselect={() => (window.location.hash = '#2')} />

      <main className="shell-main ld-main">
        <div className="ld-layout">
          {/* 中栏：纵向五课航线 */}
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
                const locked = c.lesson > nextLesson;
                const selected = c.lesson === 1;
                const zig = idx % 2 === 1;
                return (
                  <li
                    key={c.lesson}
                    className={`ld-item${zig ? ' is-zig' : ''}${selected ? ' is-active' : ''}${locked ? ' is-locked' : ''}${shaking === c.lesson ? ' is-shake' : ''}`}
                    style={
                      {
                        '--c': c.color,
                        '--d': c.deep,
                        '--chip-bg': c.chipBg,
                        '--chip-ink': c.chipInk,
                        '--chip-bd': c.chipBorder,
                        '--delay': `${idx * 65}ms`,
                      } as CSSProperties
                    }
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

          {/* 右栏：白色详情板 */}
          <section className="ld-card" aria-labelledby="ld-title">
            <button
              type="button"
              className="ld-close"
              title="关闭课程详情，返回航线"
              aria-label="关闭课程详情"
              onClick={() => (window.location.hash = '#2')}
            >
              <Icon name="close" size={20} strokeWidth={2} />
            </button>

            <div className="ld-card-inner">
              <header className="ld-head">
                <div className="ld-head-row">
                  <span className="ld-eyebrow">第 1 课</span>
                  <h1 id="ld-title" className="ld-title">
                    做一个介绍自己的网页
                  </h1>
                </div>
                <p className="ld-desc">说说你的爱好，再看看 AI 写得像不像你。</p>
              </header>

              <section className="ld-gallery" aria-label="灵感主题选择">
                <div className="ld-arch-bar">
                  <div className="ld-arch-tabs" role="tablist" aria-label="灵感主题分类">
                    {INSPIRATION_ARCHS.map((arch) => {
                      const isActive = arch.id === activeArch.id;
                      return (
                        <button
                          key={arch.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          className={`ld-arch-tab${isActive ? ' is-active' : ''}`}
                          onClick={() => setActiveArchId(arch.id)}
                        >
                          {arch.title}
                        </button>
                      );
                    })}
                  </div>
                  <span className="ld-picked-inline" aria-live="polite">
                    已选：<strong>{selectedTemplate.name}</strong>
                  </span>
                </div>

                <div className="ld-theme-grid" role="list" aria-label={`${activeArch.title}模板列表`}>
                  {visibleTemplates.map((tpl) => {
                    const isSelected = selectedTemplate.id === tpl.id;
                    const isTried = triedTemplateIds.includes(tpl.id);
                    return (
                      <article
                        key={tpl.id}
                        role="listitem"
                        className={`ld-theme-card${isSelected ? ' is-selected' : ''}`}
                      >
                        <button
                          type="button"
                          className="ld-theme-hit"
                          aria-pressed={isSelected}
                          aria-label={`进入「${tpl.name}」交互试玩`}
                          onClick={() => handleOpenTemplate(tpl.id)}
                        >
                          <div className="ld-theme-thumb" style={{ backgroundColor: tpl.coverColor }}>
                            <img
                              className="ld-theme-cover"
                              src={resolveTemplateCoverSrc(tpl)}
                              alt={`${tpl.name} 封面`}
                              loading="lazy"
                            />
                            <span className="ld-theme-play-hint" aria-hidden="true">
                              <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor">
                                <path d="M6 4.2a.8.8 0 0 1 1.2-.7l9 5.8a.8.8 0 0 1 0 1.4l-9 5.8A.8.8 0 0 1 6 15.8V4.2Z" />
                              </svg>
                            </span>
                          </div>
                          <div className="ld-theme-bar">
                            <strong className="ld-theme-name">{tpl.name}</strong>
                            {(isTried || isSelected) && (
                              <span className="ld-theme-states">
                                {isTried && <span className="ld-theme-badge is-tried">已试玩</span>}
                                {isSelected && <span className="ld-theme-badge is-selected">已选</span>}
                              </span>
                            )}
                          </div>
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>

              <div className={`ld-learn-box${expanded ? ' is-open' : ''}`}>
                <div className="ld-learn-inner">
                  <ul>
                    {LESSON1_GOALS.map((g) => (
                      <li key={g}>{g}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <footer className="ld-footer">
                <button
                  type="button"
                  className={`ld-toggle${expanded ? ' is-open' : ''}`}
                  aria-expanded={expanded}
                  onClick={() => setExpanded((v) => !v)}
                >
                  <span>这节课学什么</span>
                  <Icon name="down" size={16} strokeWidth={2.2} />
                </button>

                <button
                  type="button"
                  className="v2-button v2-primary physical-control ld-start-btn"
                  onClick={handleStartLearning}
                >
                  <span className="physical-face">
                    <span>开始学习 →</span>
                  </span>
                </button>
              </footer>
            </div>
          </section>
        </div>
      </main>

      <ThemeTrialOverlay
        template={trialTemplate}
        onExit={handleExitTrial}
        onSelectAndStart={handleSelectAndStartFromTrial}
      />
    </div>
  );
}
