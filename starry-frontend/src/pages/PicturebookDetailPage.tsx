import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Icon } from '../assets/icons';
import { CourseSidebar } from '../components/CourseSidebar';
import { PicturebookSampleOverlay } from '../components/PicturebookSampleOverlay';
import { TopHeader } from '../components/TopHeader';
import { COURSES, type CourseItem } from '../domain/courses';
import type { PicturebookSample, PicturebookStyleKey } from '../lib/picturebook/types';
import { readProgress } from '../store/freeCreateStore';
import { CourseGlyph, StarRow } from './CourseRoutePage';
import '../styles/onboarding.css';
import '../styles/picturebook.css';

export interface PicturebookDetailPageProps {
  samples: readonly PicturebookSample[];
  loadHtml: (id: string) => Promise<string>;
  isolateHtml: (html: string) => string;
  onNotice: (msg: string) => void;
  onStartStudio: (styleKey: string, referenceSample?: PicturebookSample) => void;
}

const HELP = [
  '先在上方四个画风标签里挑一种喜欢的画风，点样书卡片就能翻阅原版绘本。',
  '点「这节课学什么」可展开本课目标，选好画风后点右下角「开始创作 →」进入创想画室。',
];

const LESSON2_GOALS = [
  '欣赏不同画风的绘本构图，找到最适合自己故事的画面氛围',
  '和小蓝梳理角色设定、故事情节与逐页分镜画面',
  '通过对话自由修改书名、正文与封底，并保存可翻页的绘本网页',
];

const COVER_TITLE_LINES: Readonly<Record<string, readonly string[]>> = {
  dino: ['恐龙的', '冰淇淋店'],
  color: ['偷吃颜色的', '小怪兽'],
  race: ['终点线', '逃跑啦！'],
  sun: ['太阳今天', '不上班'],
  wind: ['风从图书馆', '逃跑了'],
  alien: ['全宇宙最失败的', '外星间谍'],
  court: ['我被猫', '告上法庭了！'],
  idiom: ['成语成真啦！'],
};

function getCoverTitleLines(sample: PicturebookSample): readonly string[] {
  return COVER_TITLE_LINES[sample.id] ?? [sample.title];
}

const STYLE_TABS: { key: Exclude<PicturebookStyleKey, 'custom'>; label: string; styleId: string }[] = [
  { key: 'warm-handpainted', label: '温暖手绘童话风', styleId: 'ST-P01' },
  { key: 'fresh-geometric', label: '清新几何版画风', styleId: 'ST-P06' },
  { key: 'layered-paper', label: '精品立体剪纸风', styleId: 'ST-P07' },
  { key: 'cinematic-3d', label: '精品3D动画电影风', styleId: 'ST-P05' },
];

function resolveSampleStyleKey(sample: PicturebookSample): Exclude<PicturebookStyleKey, 'custom'> {
  const byId = STYLE_TABS.find((t) => t.styleId === sample.styleId);
  if (byId) return byId.key;
  const byLabel = STYLE_TABS.find((t) => sample.styleName.includes(t.label) || t.label.includes(sample.styleName));
  if (byLabel) return byLabel.key;
  return 'warm-handpainted';
}

function persistLesson2SampleSession(
  styleKey: string,
  sample?: PicturebookSample | null,
): void {
  if (typeof window === 'undefined') return;
  try {
    const resolvedStyle =
      STYLE_TABS.find((t) => t.key === styleKey) ?? STYLE_TABS[0];
    const payload = sample
      ? {
          id: sample.id,
          title: sample.title,
          styleKey: resolvedStyle.key,
          styleName: sample.styleName || resolvedStyle.label,
          coverUrl: sample.coverUrl,
        }
      : {
          id: 'dino',
          title: '恐龙的冰淇淋店',
          styleKey: resolvedStyle.key,
          styleName: resolvedStyle.label,
          coverUrl: './picturebook/dino/cover.webp',
        };
    window.sessionStorage.setItem(
      'starry_lesson2_selected_sample',
      JSON.stringify(payload),
    );
  } catch {
    /* ignore storage errors */
  }
}

/** 第 2 课 · 创想画室详情页：复用 LessonDetailPage 航线与白板布局，展示 4 画风 × 2 原版样书。 */
export function PicturebookDetailPage({
  samples,
  loadHtml,
  isolateHtml,
  onNotice,
  onStartStudio,
}: PicturebookDetailPageProps) {
  const [progress, setProgress] = useState(readProgress);
  const [expanded, setExpanded] = useState(false);
  const [activeStyleKey, setActiveStyleKey] = useState<Exclude<PicturebookStyleKey, 'custom'>>('warm-handpainted');
  const [selectedSampleId, setSelectedSampleId] = useState<string | null>(null);
  const [viewedSampleId, setViewedSampleId] = useState<string | null>(null);
  const [shaking, setShaking] = useState<number | null>(null);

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

  const visibleSamples = useMemo(() => {
    return samples.filter((s) => resolveSampleStyleKey(s) === activeStyleKey).slice(0, 2);
  }, [samples, activeStyleKey]);

  const selectedSample = useMemo(
    () => samples.find((s) => s.id === selectedSampleId) ?? visibleSamples[0] ?? null,
    [samples, selectedSampleId, visibleSamples],
  );

  const viewedSample = useMemo(
    () => samples.find((s) => s.id === viewedSampleId) ?? null,
    [samples, viewedSampleId],
  );

  const activeStyleLabel =
    STYLE_TABS.find((t) => t.key === activeStyleKey)?.label ?? STYLE_TABS[0].label;

  const handleOpenSample = (sample: PicturebookSample) => {
    setSelectedSampleId(sample.id);
    setViewedSampleId(sample.id);
  };

  const handleSelectAndStartFromOverlay = (sample: PicturebookSample) => {
    const styleKey = resolveSampleStyleKey(sample);
    setActiveStyleKey(styleKey);
    setSelectedSampleId(sample.id);
    setViewedSampleId(null);
    persistLesson2SampleSession(styleKey, sample);
    onStartStudio(styleKey, sample);
  };

  const handleMiniClick = (c: CourseItem, locked: boolean) => {
    if (c.lesson === 1) {
      window.location.hash = '#3';
      return;
    }
    if (c.lesson === 2) {
      onNotice('当前正在查看第 2 课《创想画室》');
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
    onNotice(`第 ${c.lesson} 课《${c.name}》即将上线，可先点右下角「开始创作 →」体验创想画室`);
  };

  return (
    <div className="shell" data-page="picturebook-detail">
      <TopHeader
        crumbs={[
          { label: '学生端', href: '#2' },
          { label: '课程', href: '#2' },
          { label: '创想画室' },
        ]}
        helpText={HELP}
      />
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
                const locked = c.lesson > nextLesson && c.lesson > 2;
                const selected = c.lesson === 2;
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
                    <button
                      type="button"
                      className="ld-item-btn"
                      aria-current={selected ? 'true' : undefined}
                      onClick={() => handleMiniClick(c, locked)}
                    >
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

          <section className="ld-card" aria-labelledby="pb-ld-title">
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
                  <span className="ld-eyebrow">第 2 课</span>
                  <h1 id="pb-ld-title" className="ld-title">
                    做一本自己的原创绘本
                  </h1>
                </div>
                <p className="ld-desc">先翻阅喜欢的画风样书，再和小蓝一起构思角色与分镜。</p>
              </header>

              <section className="ld-gallery" aria-label="绘本画风与样书选择">
                <div className="ld-arch-bar">
                  <div className="ld-arch-tabs" role="tablist" aria-label="绘本画风分类">
                    {STYLE_TABS.map((tab) => {
                      const isActive = tab.key === activeStyleKey;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          className={`ld-arch-tab${isActive ? ' is-active' : ''}`}
                          onClick={() => {
                            setActiveStyleKey(tab.key);
                            const firstOfStyle = samples.find((s) => resolveSampleStyleKey(s) === tab.key);
                            if (firstOfStyle) setSelectedSampleId(firstOfStyle.id);
                          }}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                  <span className="ld-picked-inline" aria-live="polite">
                    已选画风：<strong>{activeStyleLabel}</strong>
                  </span>
                </div>

                <div className="ld-theme-grid pb-sample-grid" role="list" aria-label={`${activeStyleLabel}样书列表`}>
                  {visibleSamples.map((sample) => {
                    const isSelected = selectedSample?.id === sample.id;
                    return (
                      <article
                        key={sample.id}
                        role="listitem"
                        className={`ld-theme-card pb-sample-card${isSelected ? ' is-selected' : ''}`}
                      >
                        <button
                          type="button"
                          className="ld-theme-hit"
                          aria-pressed={isSelected}
                          aria-label={`翻阅样书《${sample.title}》`}
                          onClick={() => handleOpenSample(sample)}
                        >
                          <div className="ld-theme-thumb">
                            <img
                              className="ld-theme-cover"
                              src={sample.coverUrl}
                              alt={`${sample.title} 封面`}
                              loading="lazy"
                            />
                            <span
                              className={`pb-cover-title is-${sample.id}`}
                              aria-hidden="true"
                            >
                              {getCoverTitleLines(sample).map((line, lineIdx) => (
                                <span
                                  key={`${sample.id}-${lineIdx}`}
                                  className={lineIdx > 0 ? 'pb-cover-title-accent' : 'pb-cover-title-main'}
                                >
                                  {line}
                                </span>
                              ))}
                            </span>
                            <span className="ld-theme-play-hint" aria-hidden="true">
                              <svg width="18" height="18" viewBox="0 0 20 20" fill="currentColor">
                                <path d="M6 4.2a.8.8 0 0 1 1.2-.7l9 5.8a.8.8 0 0 1 0 1.4l-9 5.8A.8.8 0 0 1 6 15.8V4.2Z" />
                              </svg>
                            </span>
                          </div>
                          <div className="ld-theme-bar">
                            <strong className="ld-theme-name">{sample.title}</strong>
                            <span className="ld-theme-states">
                              <span className="pb-sample-action">翻阅样书</span>
                              {isSelected && <span className="ld-theme-badge is-selected">已选</span>}
                            </span>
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
                    {LESSON2_GOALS.map((g) => (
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
                  onClick={() => {
                    persistLesson2SampleSession(activeStyleKey, selectedSample ?? null);
                    onStartStudio(activeStyleKey, selectedSample ?? undefined);
                  }}
                >
                  <span className="physical-face">
                    <span>开始创作 →</span>
                  </span>
                </button>
              </footer>
            </div>
          </section>
        </div>
      </main>

      <PicturebookSampleOverlay
        sample={viewedSample}
        loadHtml={loadHtml}
        isolateHtml={isolateHtml}
        onExit={(id) => {
          setSelectedSampleId(id);
          setViewedSampleId(null);
        }}
        onSelectAndStart={handleSelectAndStartFromOverlay}
      />
    </div>
  );
}
