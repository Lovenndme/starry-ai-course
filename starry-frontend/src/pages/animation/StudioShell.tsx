import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, NavIcon, studentUrl } from '../../assets/icons';
import { ModalDialog } from '../../components/ModalDialog';

export type StudioTab = 'explore' | 'build';

interface StudioShellProps {
  tab: StudioTab;
  pptSrc: string;
  onTab: (tab: StudioTab) => void;
  children: ReactNode;
}

const LOGO_URL = window.__STARRY_LOGO_DATA_URI__ || `${import.meta.env.BASE_URL}assets/starry-logo.png`;

const NAV_ITEMS = [
  { key: 'course', label: '课程', href: '#2' },
  { key: 'create', label: '自由创作', href: '#create' },
  { key: 'achievement', label: '学习成就', href: '#8' },
  { key: 'profile', label: '个人中心', href: '#9' },
] as const;

const HELP = [
  '先挑一本绘本，它会分成 5 段，小蓝先照准备好的演法彩排给你看。想换成你的，就用一句话告诉小蓝：谁先动、怎么动、镜头怎么走，画面马上跟着变。',
  '点「生成动画」就能看到整部片子，没说到的段用小蓝准备的演法。看完想改哪里，点「改一改」里的按钮，或者直接说「把第 4 段慢一点」；点「重新生成」会换一种拍法，原来的那一版还在。',
];

const go = (hash: string) => () => {
  window.location.hash = hash;
};

/** 第 3 课片场的外框：顶栏、抽屉导航、课件和片场两个页签，样子和第 2 课一致。 */
export function StudioShell({ tab, pptSrc, onTab, children }: StudioShellProps) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [learned, setLearned] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [dialog, setDialog] = useState<'about' | 'help' | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.data?.type !== 'starry-ppt-complete' || Number(event.data.lesson) !== 3) return;
      setLearned(true);
      if (event.data.action === 'enter-build') onTab('build');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onTab]);

  useEffect(() => {
    if (tab !== 'explore') frame.current?.contentWindow?.postMessage({ type: 'starry-ppt-pause' }, '*');
  }, [tab]);

  useEffect(() => {
    if (!navOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navOpen]);

  return (
    <div className="pb-studio-shell" data-page="animation-studio" data-stage={tab}>
      <header className="pb-studio-header">
        <div className="pb-header-course">
          <button type="button" className="pb-header-logo" title="返回首页" onClick={go('#1')}>
            <img src={LOGO_URL} alt="Starry 星启" />
          </button>
          <nav className="pb-header-crumb" aria-label="当前位置">
            <button type="button" onClick={go('#2')}>
              学生端
            </button>
            <i aria-hidden="true">/</i>
            <button type="button" onClick={go('#2')}>
              课程
            </button>
            <i aria-hidden="true">/</i>
            <button type="button" aria-current="page" onClick={go('#lesson3')}>
              第 3 课 · 造梦片场
            </button>
          </nav>
          <button type="button" className="pb-header-back-samples" title="回去再看看八部动画" onClick={go('#lesson3')}>
            <Icon name="left" size={14} />
            <span>看案例</span>
          </button>
        </div>

        <div className="pb-header-lesson">
          <nav aria-label="第 3 课阶段切换" className={`pb-step-segments is-${tab}`}>
            <span className="pb-step-thumb" aria-hidden="true" />
            <button type="button" aria-current={tab === 'explore' ? 'step' : undefined} onClick={() => onTab('explore')}>
              <b className="is-explore" aria-hidden="true">
                <span>1</span>
              </b>
              <span>知识探险</span>
            </button>
            <button type="button" className={learned && tab === 'explore' ? 'is-ppt-complete' : undefined} aria-current={tab === 'build' ? 'step' : undefined} onClick={() => onTab('build')}>
              <b className="is-build" aria-hidden="true">
                <span>2</span>
              </b>
              <span>动手创作</span>
            </button>
          </nav>
        </div>

        <div className="pb-header-help">
          <button type="button" onClick={() => setDialog('about')}>
            关于星启
          </button>
          <button type="button" onClick={() => setDialog('help')}>
            <Icon name="help" size={15} />
            <span>帮助中心</span>
          </button>
          <span className="pb-header-divider" aria-hidden="true" />
          <button type="button" className="pb-header-student" title="个人中心" onClick={go('#profile')}>
            <img src={studentUrl} alt="" />
            <span>喵喵</span>
          </button>
        </div>
      </header>

      <button
        type="button"
        className={`pb-nav-toggle${navOpen ? ' is-hidden' : ''}`}
        aria-label="展开左侧导航"
        aria-controls="film-studio-nav-drawer"
        aria-expanded={navOpen}
        title="展开导航栏"
        onClick={() => setNavOpen(true)}
      >
        <Icon name="next" size={15} />
      </button>
      <div className={`pb-nav-backdrop${navOpen ? ' is-open' : ''}`} aria-hidden="true" onClick={() => setNavOpen(false)} />
      <aside id="film-studio-nav-drawer" className={`pb-nav-drawer${navOpen ? ' is-open' : ''}`} aria-label="学生端快捷导航" aria-hidden={!navOpen}>
        <div className="pb-nav-drawer-head">
          <span>星启导航</span>
          <button type="button" className="pb-nav-close" aria-label="收起左侧导航" onClick={() => setNavOpen(false)}>
            <Icon name="left" size={16} />
          </button>
        </div>
        <ul>
          {NAV_ITEMS.map((item) => (
            <li key={item.key}>
              <button type="button" className="pb-nav-item" aria-current={item.key === 'course' ? 'page' : undefined} onClick={go(item.href)}>
                <span className="pb-nav-ic">
                  <NavIcon name={item.key} />
                </span>
                <span>{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <div className="pb-ppt-host" hidden={tab !== 'explore'}>
        <iframe ref={frame} src={pptSrc} title="第 3 课 · 知识探险交互式课件" />
      </div>
      <main className="pb-studio-main" hidden={tab !== 'build'}>
        <div className="pb-studio">{children}</div>
      </main>

      <ModalDialog open={dialog === 'about'} title="关于星启" onClose={() => setDialog(null)}>
        <p>在星启，你可以和 AI 伙伴小蓝一起做网页、画绘本、编小游戏。</p>
        <p>学完 4 门基础课，小蓝会变成全能小蓝，陪你把任何奇思妙想变成作品。</p>
      </ModalDialog>
      <ModalDialog open={dialog === 'help'} title="帮助中心" onClose={() => setDialog(null)}>
        {HELP.map((text, index) => (
          <p key={text} className={index === HELP.length - 1 ? 'fine' : undefined}>
            {text}
          </p>
        ))}
      </ModalDialog>
    </div>
  );
}
