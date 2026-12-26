import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../assets/icons';
import { mediaUrl, type Approval, type Media, type Message, type PermissionMode } from '../lib/xiaolan';
import { ChatIcon } from './XiaolanReply';

const modes = [
  { id: 'ask', label: '请求批准', hint: '编辑工作区外的文件或联网时询问我' },
  { id: 'approve', label: '帮我批准', hint: '由 Codex 先审查，需要时再询问我' },
  { id: 'full', label: '完全访问权限', hint: '可访问互联网和运行小蓝的电脑上的文件' },
] as const;

export function PermissionMenu({ value, disabled, onSelect }: {
  value: PermissionMode; disabled: boolean; onSelect: (mode: PermissionMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const current = modes.find(m => m.id === value)!;
  function close() { setOpen(false); trigger.current?.focus(); }
  useEffect(() => {
    if (!open) return;
    if (disabled) { setOpen(false); return; }
    const click = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', click);
    ref.current?.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus({ preventScroll: true });
    return () => document.removeEventListener('pointerdown', click);
  }, [open, disabled]);
  return <div ref={ref} className="xl-modes" onBlur={e => {
    if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  }} onKeyDown={e => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    if (!open) { setOpen(true); return; }
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'));
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    items[e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
      (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  }}>
    <button type="button" className="xl-permission" ref={trigger} data-mode={value}
      aria-label={'权限模式，' + current.label} aria-haspopup="menu" aria-expanded={open}
      aria-controls={open ? menuId : undefined} disabled={disabled} onClick={() => setOpen(v => !v)}>
      <ChatIcon name="shield" size={16}/>{current.label}<Icon name="down" size={14}/>
    </button>
    {open && <div className="xl-mode-list" id={menuId} role="menu" aria-label="权限模式">
      <div>如何批准小蓝的操作？<a href="https://learn.chatgpt.com/docs/permission-modes" target="_blank" rel="noopener noreferrer">了解更多</a></div>
      {modes.map(m => <button key={m.id} type="button" data-mode={m.id} role="menuitemradio" aria-checked={m.id === value}
        onClick={() => { close(); if (m.id !== value) onSelect(m.id); }}>
        <span>{m.label}<small>{m.hint}</small></span>
        {m.id === value && <Icon name="tick" size={18}/>}
      </button>)}
    </div>}
  </div>;
}

export function ApprovalBar({ item, decide }: {
  item: Approval; decide: (value: 'accept' | 'decline', answers?: string[]) => Promise<void>;
}) {
  const [sending, setSending] = useState(false);
  const questions = item.questions || [];
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ''));
  async function choose(choice: 'accept' | 'decline') {
    if (sending) return;
    setSending(true);
    try { await decide(choice, questions.length ? answers : undefined); }
    finally { setSending(false); }
  }
  return <form className="xl-approval" aria-label="待处理请求" onSubmit={e => { e.preventDefault(); void choose('accept'); }}>
    <div>
      <strong>{questions.length ? item.detail : '允许小蓝执行这项操作吗？'}</strong>
      {!questions.length && <pre>{item.detail}</pre>}
      {questions.map((q, index) => {
        const set = (text: string) => setAnswers(prev => prev.map((v, i) => index === i ? text : v));
        return <div key={index} className="xl-question">
          <span>{q.label}</span>
          {q.options?.map(option => <button key={option} type="button" aria-pressed={answers[index] === option}
            onClick={() => set(option)}>{option}</button>)}
          {(q.free || !q.options?.length) && <input aria-label={q.label} maxLength={4000} value={answers[index]}
            placeholder="输入回答" onChange={e => set(e.target.value)}/>}
        </div>;
      })}
    </div>
    <div className="xl-decision">
      <button type="button" disabled={sending} onClick={() => void choose('decline')}>{questions.length ? '跳过' : '拒绝'}</button>
      <button type="submit" className="is-accept" disabled={sending || questions.some((q,i) => q.required && !answers[i]?.trim())}>
        {questions.length ? '提交' : '批准'}
      </button>
    </div>
  </form>;
}

export function ExecutionDetails({ message }: { message: Message }) {
  const { runtime, progress = [], durationMs } = message;
  if (!runtime && !progress.length) return null;
  const running = message.status === 'running';
  const seconds = Math.max(1, Math.round((durationMs || 0) / 1000));
  const receipt = ['Codex', runtime?.model, runtime?.effort].filter(Boolean).join(' · ');
  const steps: { label: string; count: number }[] = [];
  for (const label of progress) {
    const last = steps.at(-1);
    if (last?.label === label) last.count++;
    else steps.push({ label, count: 1 });
  }
  return <details className="xl-execution">
    <summary>{running && progress.length ? progress.at(-1) : receipt + (durationMs ? ' · ' +
      (seconds < 60 ? seconds + ' 秒' : Math.floor(seconds / 60) + ' 分 ' + seconds % 60 + ' 秒') : '')}</summary>
    {runtime && <p>{running && progress.length > 0 && receipt + ' · '}{runtime.sandbox === 'dangerFullAccess'
      ? '完全访问权限' : runtime.reviewer === 'auto_review' ? '帮我批准' : '请求批准'}{runtime.rerouted ? '（已切换模型）' : ''}</p>}
    {steps.length > 0 && <ol>{steps.map(({ label, count }, i) => <li key={i}>{label}{count > 1 && ' × ' + count}</li>)}</ol>}
  </details>;
}

export const canPreview = (file: Media) => file.kind === 'file' && !file.draft && /\.html?$/i.test(file.title);

export function FileResult({ file, preview }: { file: Media; preview: () => void }) {
  const size = file.size || 0;
  return <div className="xl-file">
    <ChatIcon name="file" size={22}/>
    <div><b title={file.relativePath}>{file.title}</b>
      <small>{file.draft && '未完成草稿 · '}{size < 1024 ? size + ' B' : size < 1048576 ? (size / 1024).toFixed(1) + ' KB' : (size / 1048576).toFixed(1) + ' MB'}</small>
    </div>
    {canPreview(file) && <button type="button" className="xl-action" onClick={preview}>预览</button>}
    <a className="xl-action" href={mediaUrl(file) + '?download'} download={file.title} aria-label={'下载 ' + file.title}>
      <ChatIcon name="download" size={16}/>下载
    </a>
  </div>;
}
