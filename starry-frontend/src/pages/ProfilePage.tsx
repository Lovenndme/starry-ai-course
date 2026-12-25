import { useCallback, useEffect, useState } from 'react';
import { foxUrl, studentUrl } from '../assets/icons';
import { CourseSidebar } from '../components/CourseSidebar';
import { ModalDialog } from '../components/ModalDialog';
import { TopHeader, type Crumb } from '../components/TopHeader';
import { fileNameOf, filmPage } from '../lib/animation/exportFilm';
import { loadFilm } from '../lib/animation/storage';
import { downloadHtmlFile } from '../lib/inspiration/inlineAssets';
import { openPicturebookHtmlInNewTab } from '../lib/picturebook/openHtml';
import { renderPicturebookHtml } from '../lib/picturebook/renderer';
import { loadPicturebookDraft } from '../lib/picturebook/storage';
import { continueRoute, readProfileSnapshot, resetAllExperience, type ArchiveCard } from '../store/profileStore';
import { downloadWorkHtml } from '../utils/exportWorkHtml';
import { ArchiveCover } from './profile/ArchiveCover';
import { WorkViewer } from './profile/WorkViewer';
import type { RenderableWork } from './profile/WorkRenderer';
import '../styles/works.css';
import '../styles/profile.css';

const INTERESTS = ['爱画画', '捡贝壳', '太空迷'];

const HELP = [
  '这里是你的个人档案：小蓝的性格、每门课保存的草稿和作品都在这里。',
  '左上角支持「切换身份」与「重置体验」；点「打开浏览」可看作品，点「下载网页」可保存独立网页文件。',
];

const CRUMBS: Crumb[] = [{ label: '学生端', href: '#2' }, { label: '个人中心' }];

function toRenderable(card: ArchiveCard): RenderableWork {
  return { kind: card.kind, options: card.options, title: card.title, prompt: card.prompt };
}

/** 09 · 个人中心：喵喵档案卡（含切换身份/重置体验）+ 小蓝性格名片卡 + 我的创作档案。 */
export function ProfilePage({ onNotice, onReset }: { onNotice?: (msg: string) => void; onReset?: () => void }) {
  const [snap, setSnap] = useState(readProfileSnapshot);
  const [viewing, setViewing] = useState<RenderableWork | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const refresh = useCallback(() => setSnap(readProfileSnapshot()), []);

  useEffect(() => {
    const onStorage = () => refresh();
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('hashchange', onStorage);
    window.addEventListener('starry:sync', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('hashchange', onStorage);
      window.removeEventListener('starry:sync', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const openCard = async (card: ArchiveCard) => {
    if (card.filmId) {
      window.location.hash = `#lesson3-studio?film=${encodeURIComponent(card.filmId)}`;
      return;
    }
    if (card.picturebookId) {
      try {
        const draft = await loadPicturebookDraft(card.picturebookId);
        if (!draft) {
          onNotice?.('没有找到这本绘本的本地正文，请重新进入创作保存');
          return;
        }
        const html = renderPicturebookHtml(draft);
        const opened = openPicturebookHtmlInNewTab(html);
        if (!opened.ok) {
          onNotice?.(opened.error || '暂时无法在新标签页打开，请点击「下载网页」查看');
        }
      } catch {
        onNotice?.('打开绘本时遇到一点小状况，请再试一次');
      }
      return;
    }
    setViewing(toRenderable(card));
  };

  const download = async (card: ArchiveCard) => {
    if (downloading) return;
    setDownloading(card.id);
    try {
      if (card.filmId) {
        const film = await loadFilm(card.filmId);
        if (!film) {
          onNotice?.('没有找到这部动画，请回造梦片场重新保存');
          return;
        }
        downloadHtmlFile(await filmPage(film), fileNameOf(film, 'html'));
        onNotice?.(`《${card.title}》的网页下载好了，断网双击也能放`);
        return;
      }
      if (card.picturebookId) {
        const draft = await loadPicturebookDraft(card.picturebookId);
        if (!draft) {
          onNotice?.('没有找到这本绘本的本地正文，请重新保存后再下载');
          return;
        }
        const safeName = card.title.replace(/[\\/:*?"<>|]/g, '').trim() || '原创绘本';
        downloadHtmlFile(renderPicturebookHtml(draft), `${safeName}.html`);
        onNotice?.(`已导出《${card.title}》离线绘本网页`);
        return;
      }
      await downloadWorkHtml(toRenderable(card));
      onNotice?.(`已导出《${card.title}》独立网页文件`);
    } catch {
      onNotice?.(`导出${card.filmId ? '动画' : '绘本'}时遇到一点小状况，请再试一次`);
    } finally {
      setDownloading(null);
    }
  };

  const handleResetConfirm = () => {
    resetAllExperience();
    onReset?.();
    refresh();
    onNotice?.('已重置本次演示状态，进度与伙伴已恢复默认');
  };

  const { progress, partner, cards } = snap;

  return (
    <div className="shell" data-page="profile">
      <TopHeader crumbs={CRUMBS} helpText={HELP} />
      <CourseSidebar active="profile" />
      <main className="shell-main pf-main">
        <div className="pf-page">
          <section className="pf-top">
            <article className="pf-card pf-me" aria-label="我的档案">
              <div className="pf-avatar">
                <img src={studentUrl} alt="喵喵的头像" />
              </div>
              <div className="pf-me-info">
                <div className="pf-me-head">
                  <h1>喵喵</h1>
                  <div className="pf-me-actions">
                    <button
                      type="button"
                      className="pf-mini-btn"
                      onClick={() => (window.location.hash = '#1')}
                    >
                      切换身份
                    </button>
                    <button
                      type="button"
                      className="pf-mini-btn pf-mini-reset"
                      onClick={() => setConfirmReset(true)}
                    >
                      重置体验
                    </button>
                  </div>
                </div>
                <ul className="pf-tags" aria-label="兴趣">
                  {INTERESTS.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
                <p className="pf-journey">已开启星启旅程 · 完成 {progress} 课</p>
              </div>
            </article>

            <article className="pf-card pf-partner" aria-label="伙伴名片">
              <div className="pf-fox">
                <img src={foxUrl} alt="" />
              </div>
              <div className="pf-partner-info">
                <h2>{partner.name}</h2>
                <ul className="pf-traits" aria-label="伙伴性格">
                  <li>{partner.personality}</li>
                  <li>{partner.speakingStyle}</li>
                </ul>
                <button
                  type="button"
                  className="v2-button physical-control pf-adjust"
                  onClick={() => (window.location.hash = '#6')}
                >
                  <span className="physical-face">去调整伙伴性格</span>
                </button>
              </div>
            </article>
          </section>

          <section className="pf-card pf-archive" aria-labelledby="pf-archive-title">
            <header className="pf-archive-head">
              <div>
                <h2 id="pf-archive-title">我的创作档案</h2>
                <p>每门课保存的草稿和作品都在这里</p>
              </div>
              <button
                type="button"
                className="v2-button v2-outline physical-control pf-go-create"
                onClick={() => (window.location.hash = '#create')}
              >
                <span className="physical-face">
                  <span className="pf-plus" aria-hidden="true">+</span>
                  去自由创作
                </span>
              </button>
            </header>

            <ul className="pf-works">
              {cards.map((card, i) => (
                <li key={card.id} className="pf-work" style={{ animationDelay: `${120 + i * 70}ms` }}>
                  <div className="pf-work-tags">
                    <span className={`pf-lesson tone-${card.chipTone}`}>{card.chip}</span>
                    <span className={`pf-status ${card.status}`}>{card.status === 'draft' ? '创作中' : '已保存'}</span>
                  </div>
                  <div className="pf-cover-box">
                    {card.picture ? <img className="pf-cover" src={card.picture} alt="" /> : <ArchiveCover name={card.cover} />}
                  </div>
                  <h3>《{card.title}》</h3>
                  <p className="pf-work-meta">{card.meta}</p>
                  <div className={`pf-work-actions${card.picturebookId ? ' has-film' : ''}`}>
                    {card.status === 'draft' ? (
                      <button
                        type="button"
                        className="v2-button v2-primary physical-control pf-act pf-act-wide"
                        onClick={() => (window.location.hash = continueRoute(card.lesson, card.picturebookId))}
                      >
                        <span className="physical-face">继续创作 →</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="v2-button v2-primary physical-control pf-act"
                          onClick={() => void openCard(card)}
                        >
                          <span className="physical-face">打开浏览</span>
                        </button>
                        <button
                          type="button"
                          className="v2-button v2-outline physical-control pf-act pf-act-outline"
                          aria-busy={downloading === card.id || undefined}
                          onClick={() => void download(card)}
                        >
                          <span className="physical-face">下载网页</span>
                        </button>
                      </>
                    )}
                    {card.picturebookId && (
                      <button
                        type="button"
                        className="v2-button v2-outline physical-control pf-act pf-act-film"
                        aria-label={`把《${card.title}》拍成动画`}
                        onClick={() => (window.location.hash = `#lesson3-studio?draft=${encodeURIComponent(card.picturebookId ?? '')}`)}
                      >
                        <span className="physical-face">拍成动画</span>
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
      <WorkViewer work={viewing} onClose={() => setViewing(null)} />
      <ModalDialog
        open={confirmReset}
        title="重置本次演示体验"
        onClose={() => setConfirmReset(false)}
        actionLabel="确认重置"
        cancelLabel="再想想"
        onAction={handleResetConfirm}
      >
        <p>重置后，课程完成进度、自由创作觉醒状态、小蓝性格设定和本次新建作品都会恢复为初始演示状态。</p>
        <p className="fine">本地演示数据仅保存在当前浏览器，随时可以重新体验。</p>
      </ModalDialog>
    </div>
  );
}
