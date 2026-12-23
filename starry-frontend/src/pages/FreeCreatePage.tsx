import { useCallback, useEffect, useState } from 'react';
import { CourseSidebar } from '../components/CourseSidebar';
import { TopHeader, type Crumb } from '../components/TopHeader';
import {
  applyDemoQuery,
  initialView,
  installDemoHandle,
  readIntroPlayed,
  readProgress,
  readWorks,
  writeIntroPlayed,
  writeProgress,
  TOTAL_BASE_LESSONS,
  type FreeCreateView,
  type SavedWork,
} from '../store/freeCreateStore';
import { AgentHub } from './freeCreate/AgentHub';
import { AgentStudio, type StudioSeed } from './freeCreate/AgentStudio';
import { AwakenStage } from './freeCreate/AwakenStage';
import { LockedStage } from './freeCreate/LockedStage';
import '../styles/extended.css';
import '../styles/works.css';

applyDemoQuery();

const HELP: Record<FreeCreateView, string[]> = {
  locked: ['学完 4 门基础课，点亮全部水晶球，就能解锁全能小蓝的自由创作。', '点下方按钮，继续学习下一课。'],
  awaken: ['恭喜集齐四重能力！点「开启自由创作」，和全能小蓝一起创造吧。'],
  hub: [
    '在输入框里说一句你的奇思妙想，或点一个灵感气泡，再点「开始创造」。',
    '点「最近作品」里的名字，可以打开之前保存的作品继续修改。',
    '离线演示使用本地预设作品，不连接 AI 或老师端。',
  ],
  studio: [
    '在左下角继续告诉小蓝想改哪里，或点快捷建议。每次有效修改都会生成新版本。',
    '点版本号可找回旧版，「撤销」退回上一版，「保存作品」会存到本机的作品列表。',
    '离线演示仅响应预设指令，不连接 AI 或老师端。',
  ],
};

/** 07 · 自由创作：07A 未解锁 → 07B 首次觉醒 → 07C Agent 台 → 07D 对话执行。 */
export function FreeCreatePage() {
  const [progress, setProgress] = useState(readProgress);
  const [view, setView] = useState<FreeCreateView>(() => initialView(readProgress(), readIntroPlayed()));
  const [works, setWorks] = useState<SavedWork[]>(readWorks);
  const [seed, setSeed] = useState<StudioSeed | null>(null);
  const [studioKey, setStudioKey] = useState(0);
  const [workTitle, setWorkTitle] = useState('');
  const [hubEntering, setHubEntering] = useState(false);

  const resync = useCallback(() => {
    const p = readProgress();
    setProgress(p);
    setWorks(readWorks());
    setSeed(null);
    setView(initialView(p, readIntroPlayed()));
  }, []);

  useEffect(() => installDemoHandle(resync), [resync]);

  useEffect(() => {
    const onModeChange = () => {
      setJustLit(null);
      resync();
    };
    const onStorage = () => resync();
    window.addEventListener('starry:mode-change', onModeChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('starry:mode-change', onModeChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [resync]);

  const [justLit, setJustLit] = useState<number | null>(null);

  /** 第 3、4 课页面未接入前：点「去学第 N 课」或灰球视为学完该课，进度 +1；集齐 4/4 自动进入 07B。 */
  const completeNextLesson = () => {
    if (justLit !== null) return;
    const next = Math.min(TOTAL_BASE_LESSONS, progress + 1);
    writeProgress(next);
    window.dispatchEvent(new CustomEvent('starry:sync'));
    setProgress(next);
    setJustLit(next - 1);
    window.setTimeout(() => {
      setJustLit(null);
      if (next >= TOTAL_BASE_LESSONS) setView(readIntroPlayed() ? 'hub' : 'awaken');
    }, next >= TOTAL_BASE_LESSONS ? 1500 : 900);
  };

  const enterHub = () => {
    writeIntroPlayed();
    setHubEntering(true);
    setView('hub');
    window.setTimeout(() => setHubEntering(false), 1400);
  };

  const openStudio = (next: StudioSeed) => {
    setSeed(next);
    setStudioKey((k) => k + 1);
    setWorkTitle('');
    setView('studio');
  };

  const backToHub = () => {
    setSeed(null);
    setView('hub');
  };

  const crumbs: Crumb[] = [
    { label: '学生端', href: '#2' },
    { label: '自由创作', onClick: view === 'studio' ? backToHub : undefined },
  ];
  if (view === 'studio' && workTitle) crumbs.push({ label: workTitle });

  return (
    <div className="shell" data-page="create">
      <TopHeader crumbs={crumbs} helpText={HELP[view]} />
      <CourseSidebar active="create" onReselect={view === 'studio' ? backToHub : undefined} />
      <main className={`shell-main fc-main view-${view}`}>
        {view === 'locked' && <LockedStage progress={progress} justLit={justLit} onNextLesson={completeNextLesson} />}
        {view === 'awaken' && <AwakenStage onEnter={enterHub} />}
        {view === 'hub' && (
          <AgentHub
            works={works}
            entering={hubEntering}
            onStart={(prompt) => openStudio({ type: 'new', prompt })}
            onOpenWork={(work) => openStudio({ type: 'open', work })}
            onViewAll={() => (window.location.hash = '#9')}
          />
        )}
        {view === 'studio' && seed && (
          <AgentStudio key={studioKey} seed={seed} onBack={backToHub} onTitle={setWorkTitle} onSaved={setWorks} />
        )}
      </main>
    </div>
  );
}
