import { useEffect, useState, type CSSProperties } from 'react';
import { readProgress, STORAGE_KEYS, TOTAL_BASE_LESSONS, writeProgress } from '../store/freeCreateStore';

export type DemoMode = 'locked' | 'unlocked';

function currentMode(): DemoMode {
  return readProgress() >= TOTAL_BASE_LESSONS ? 'unlocked' : 'locked';
}

function switchDemoMode(target: DemoMode): void {
  if (target === 'locked') {
    writeProgress(2);
    try {
      window.localStorage.removeItem(STORAGE_KEYS.introPlayed);
    } catch {
      /* ignore */
    }
  } else {
    writeProgress(TOTAL_BASE_LESSONS);
    try {
      window.localStorage.removeItem(STORAGE_KEYS.introPlayed);
    } catch {
      /* ignore */
    }
  }
  window.dispatchEvent(new CustomEvent('starry:mode-change', { detail: { mode: target } }));
  window.dispatchEvent(new CustomEvent('starry:sync'));
}

/** 全站顶栏「未解锁版 / 已解锁版」双版本一键切换滑块（沿用原稿 .segments 视觉规范）。 */
export function DemoModeSwitch() {
  const [mode, setMode] = useState<DemoMode>(currentMode);

  useEffect(() => {
    const sync = () => setMode(currentMode());
    window.addEventListener('storage', sync);
    window.addEventListener('starry:sync', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('starry:sync', sync);
    };
  }, []);

  const pos = mode === 'unlocked' ? 1 : 0;

  return (
    <div
      className="mode-switch"
      role="group"
      aria-label="演示版本切换"
      style={{ '--pos': pos } as CSSProperties}
    >
      <span className="mode-switch-thumb" aria-hidden="true" />
      <button
        type="button"
        aria-pressed={mode === 'locked'}
        onClick={() => switchDemoMode('locked')}
      >
        未解锁版
      </button>
      <button
        type="button"
        aria-pressed={mode === 'unlocked'}
        onClick={() => switchDemoMode('unlocked')}
      >
        已解锁版
      </button>
    </div>
  );
}
