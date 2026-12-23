import { useState } from 'react';

const KEY = 'starry_sound_off';

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** 声音开关：课件、片场、成片共用同一个设置。 */
export function useSound(): [boolean, (muted: boolean) => void] {
  const [muted, setMuted] = useState(readMuted);
  return [
    muted,
    (next) => {
      setMuted(next);
      if (window.StarrySound) {
        window.StarrySound.muted = next;
        return;
      }
      try {
        window.localStorage.setItem(KEY, next ? '1' : '0');
      } catch {
        /* 记不住也能用 */
      }
    },
  ];
}

export function SoundButton({ muted, onChange, className }: { muted: boolean; onChange: (muted: boolean) => void; className?: string }) {
  const label = muted ? '打开声音' : '关掉声音';
  return (
    <button type="button" className={`film-icon-button${className ? ` ${className}` : ''}`} aria-pressed={!muted} aria-label={label} title={label} onClick={() => onChange(!muted)}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 9.5v5h3.4L12 18.6V5.4L7.4 9.5Z" fill="currentColor" />
        {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : <path d="M15.6 9a4.4 4.4 0 0 1 0 6M18.4 6.4a8 8 0 0 1 0 11.2" />}
      </svg>
    </button>
  );
}
