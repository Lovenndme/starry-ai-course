import { useState } from 'react';

/** 试映时问自己的三件事：yes 是做到了；没做到就照 fix 改一处，where 问是哪一段 */
export const CHECKS = [
  { ask: '看得出是谁先动的吗？', yes: '看得出', fix: '先停一下，再动', where: '哪一段看不出谁先动？' },
  { ask: '看得出它为什么会变吗？', yes: '看得出', fix: '镜头推近，先停一下再变', where: '哪一段看不懂为什么会变？' },
  { ask: '结尾停够了吗？', yes: '停够了', fix: '最后多停一会儿', where: null },
] as const;

interface PreviewCheckProps {
  /** first 有字幕放完第一遍；quiet 关掉字幕放完了；done 问过了 */
  step: 'first' | 'quiet' | 'done';
  saved: boolean;
  onQuiet: () => void;
  onReplay: () => void;
  onDone: () => void;
  onFix: (index: number) => void;
  onSave: () => void;
  onMore: () => void;
}

/** 试映检查：关掉字幕再看一遍，还讲得清楚，才算拍好了。 */
export function PreviewCheck({ step, saved, onQuiet, onReplay, onDone, onFix, onSave, onMore }: PreviewCheckProps) {
  const [clear, setClear] = useState<boolean[]>([]);

  if (step === 'first') {
    return (
      <div className="film-check">
        <h3>试映完了！</h3>
        <p>好导演会关掉字幕再看一遍：没有字，别人还看得懂吗？</p>
        <div className="film-check-actions">
          <button type="button" className="pb-qa-btn-primary" onClick={onQuiet}>
            关掉字幕，再看一遍
          </button>
          <button type="button" className="pb-qa-btn-ghost" onClick={onDone}>
            先不用
          </button>
        </div>
      </div>
    );
  }

  if (step === 'quiet') {
    const all = CHECKS.every((_, index) => clear[index]);
    return (
      <div className="film-check">
        <h3>没有字幕，还看得懂吗？</h3>
        <ul>
          {CHECKS.map((check, index) => (
            <li key={check.ask} data-clear={clear[index] || undefined}>
              <span>{check.ask}</span>
              <button type="button" aria-pressed={Boolean(clear[index])} onClick={() => setClear((list) => CHECKS.map((_, i) => (i === index ? true : Boolean(list[i]))))}>
                {check.yes}
              </button>
              <button type="button" onClick={() => onFix(index)}>
                改一改
              </button>
            </li>
          ))}
        </ul>
        <div className="film-check-actions">
          <button type="button" className="pb-qa-btn-primary" disabled={!all} onClick={onDone}>
            {all ? '三件都做到了，拍好啦！' : '三件都做到，才算拍好'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="film-check is-small">
      <button type="button" className="pb-qa-btn-primary" onClick={onReplay}>
        再放一遍
      </button>
      <button type="button" className="pb-qa-btn-ghost" onClick={saved ? onMore : onSave}>
        {saved ? '再拍一部' : '保存作品'}
      </button>
    </div>
  );
}
