import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import NumberFlow from '@number-flow/react';
import { Icon } from '../assets/icons';
import { mediaUrl, type Approval, type Media, type Message, type PermissionMode, type Profile, type ModelChoice } from '../lib/xiaolan';
import { ChatIcon } from './XiaolanReply';
import { FileCover } from './XiaolanCover';
import { XiaolanMenu } from './XiaolanMenu';
import { TimeLeft } from './XiaolanNews';
import { autoCompactedLabel, compactionTool, XiaolanTimeline } from './XiaolanTimeline';
import { ExecutionButton } from './XiaolanExecution';
import { hasExecution } from '../lib/xiaolanExecution';
import { Morph } from './XiaolanTransitions';
import { canInspect, fileSize } from '../lib/xiaolanFiles';
import { shortcut } from '../lib/xiaolanKeys';

export type Selector = 'permission' | 'model' | 'effort' | 'context';
type SelectorProps = {
  disabled: boolean; active: Selector | 'add' | undefined; toggle: (menu?: Selector) => void;
};
const modes = [
  { id: 'ask', label: '请求批准', hint: '编辑工作区外的文件或联网时询问我' },
  { id: 'approve', label: '帮我批准', hint: '由 Codex 先审查，需要时再询问我' },
  { id: 'full', label: '完全访问', hint: '可访问互联网和运行小蓝的电脑上的文件' },
] as const;
const effortNames: Record<string, string> = { low: '低', medium: '中', high: '高', xhigh: '极高', max: 'Max', ultra: 'Ultra' };
const pretty = (model: string) => {
  if (/^gpt-/i.test(model)) return model.replace(/^gpt-/i, 'GPT-').replace(/-([a-z])([a-z]+)$/i, (_, head, tail) => ' ' + head.toUpperCase() + tail);
  if (/^deepseek-/i.test(model)) return 'DeepSeek ' + model.slice(9).split('-').map(part => /^[a-z]/i.test(part) ? part[0].toUpperCase() + part.slice(1) : part).join(' ');
  return model;
};
export function PermissionMenu({ value, plan, disabled, onSelect, active, toggle }: SelectorProps & {
  value: PermissionMode; plan: boolean; onSelect: (mode: PermissionMode) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const current = modes.find(m => m.id === value)!;
  // The sandbox is temporary. The saved choice is still the one for implementation.
  if (plan) return <button type="button" className="xl-permission" data-mode="read-only" disabled
    aria-label="权限模式，只读" data-xl-tip={`实施或退出计划后恢复「${current.label}」`}>
    <Icon name="lock"/><span>只读</span>
  </button>;
  const open = active === 'permission' && !disabled;
  return <>
    <button type="button" className="xl-permission" ref={trigger} data-mode={value}
      aria-label={'权限模式，' + current.label} data-xl-tip={current.hint} aria-haspopup="menu" aria-expanded={open}
      disabled={disabled} onClick={() => toggle(open ? undefined : 'permission')}
      onKeyDown={e => { if (e.key.startsWith('Arrow')) { e.preventDefault(); toggle('permission'); } }}>
      <span>{current.label}</span>
    </button>
    {open && <XiaolanMenu anchor={trigger} label="权限模式" close={() => toggle()} className="xl-mode-list">
      <div className="xl-menu-head">如何批准小蓝的操作？<a href="https://learn.chatgpt.com/docs/permission-modes" target="_blank" rel="noopener noreferrer">了解更多</a></div>
      {modes.map(m => <button key={m.id} type="button" data-mode={m.id} role="menuitemradio" aria-checked={m.id === value}
        onClick={() => { toggle(); if (m.id !== value) onSelect(m.id); else trigger.current?.focus(); }}>
        <span>{m.label}<small>{m.hint}</small></span>
        {m.id === value && <Icon name="tick"/>}
      </button>)}
    </XiaolanMenu>}
  </>;
}

export function ProfileMenu({ value, models, disabled, active, toggle, onSelect }: SelectorProps & {
  value: Profile; models: ModelChoice[]; onSelect: (profile: Profile) => void;
}) {
  const modelTrigger = useRef<HTMLButtonElement>(null);
  const effortTrigger = useRef<HTMLButtonElement>(null);
  const modelMenuId = useId();
  const effortMenuId = useId();
  const model = models.find(m => m.model === value.model && (m.provider || 'openai') === (value.provider || 'openai'));
  const available = model?.efforts || [];
  const label = pretty(value.model);
  const effortLabel = effortNames[value.effort] || value.effort;
  const modelOpen = !disabled && models.length > 0 && active === 'model';
  const effortOpen = !disabled && available.length > 0 && active === 'effort';
  const select = (profile: Profile, trigger: RefObject<HTMLButtonElement | null>) => {
    toggle();
    if (profile.model !== value.model || profile.effort !== value.effort ||
        (profile.provider || 'openai') !== (value.provider || 'openai')) onSelect(profile);
    else trigger.current?.focus();
  };
  const openWithArrow = (kind: 'model' | 'effort') => (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    toggle(kind);
  };
  return <div className="xl-profile-pair" role="group" aria-label="模型和思考强度">
    <button type="button" className="xl-model" ref={modelTrigger} disabled={disabled || !models.length}
      aria-label={'模型，' + label} aria-haspopup="menu" aria-expanded={modelOpen}
      aria-controls={modelOpen ? modelMenuId : undefined} aria-keyshortcuts="Control+Shift+M" data-xl-tip={label + ` (${shortcut('Ctrl+Shift+M', '⌃⇧M')})`}
      onKeyDown={openWithArrow('model')} onClick={() => toggle(modelOpen ? undefined : 'model')}>
      <span>{label}</span><Icon name="down"/>
    </button>
    {modelOpen && <XiaolanMenu id={modelMenuId} anchor={modelTrigger} label="模型" className="xl-model-list"
      close={() => toggle()}>
      <div className="xl-menu-head">模型</div>
      {models.map(m => {
        const current = m.model === value.model && (m.provider || 'openai') === (value.provider || 'openai');
        return <button key={(m.provider || 'openai') + ':' + m.model} className="xl-profile-option" role="menuitemradio"
          aria-checked={current} type="button" onClick={() => select({
            model: m.model, provider: m.provider,
            effort: m.efforts.includes(value.effort) ? value.effort : m.efforts.at(-1)!,
          }, modelTrigger)}>
          <span>{pretty(m.model)}</span>
          {current && <Icon name="tick"/>}
        </button>;
      })}
    </XiaolanMenu>}
    <button type="button" className="xl-effort" ref={effortTrigger} disabled={disabled || !available.length}
      aria-label={'思考强度，' + effortLabel} aria-haspopup="menu" aria-expanded={effortOpen}
      aria-controls={effortOpen ? effortMenuId : undefined} data-xl-tip="思考强度"
      onKeyDown={openWithArrow('effort')} onClick={() => toggle(effortOpen ? undefined : 'effort')}>
      <span>{effortLabel}</span><Icon name="down"/>
    </button>
    {effortOpen && <XiaolanMenu id={effortMenuId} anchor={effortTrigger} label="思考强度" className="xl-effort-list" align="end"
      close={() => toggle()}>
      <div className="xl-menu-head">思考强度</div>
      {available.map(effort => <button key={effort} type="button" role="menuitemradio" aria-checked={effort === value.effort}
        className={effort === value.effort ? 'is-current' : ''} onClick={() => select({ ...value, effort }, effortTrigger)}>
        <span>{effort === 'ultra' ? 'Ultra · 自动分工' : effortNames[effort] || effort}</span>{effort === value.effort && <Icon name="tick"/>}
      </button>)}
    </XiaolanMenu>}
  </div>;
}

// On a touch screen the focus would bring up the keyboard, and Enter starts a new line.
const typesHere = () => matchMedia('(pointer: fine)').matches;

/** Stands where the composer was while Xiaolan waits: its questions, one at a time, or an operation to allow. */
export function ApprovalBar({ item, decide, stop, stopping }: {
  item: Approval; decide: (value: 'accept' | 'decline', answers?: string[]) => Promise<void>; stop: () => void; stopping: boolean;
}) {
  const questions = item.questions || [];
  const [step, setStep] = useState(0);
  const [sending, setSending] = useState(false);
  const [until] = useState(() => item.left && Date.now() + item.left);
  // A choice is an index, even when its label matches something the user could type.
  const [responses, setResponses] = useState<(number | string)[]>(() => questions.map(() => ''));
  const answers = questions.map((q, i) => {
    const response = responses[i];
    return typeof response === 'number' ? String(q.options?.[response] ?? '') : response;
  });
  const q = questions[step], response = responses[step], count = q?.options?.length || 0;
  const last = step >= questions.length - 1;
  const incomplete = !!q?.required && !answers[step].trim();
  const form = useRef<HTMLFormElement>(null);
  const turning = useRef<number>(undefined);
  const titleId = useId();
  useLayoutEffect(() => {
    const el = form.current!, at = document.activeElement;
    // Someone searching the sidebar keeps the keyboard. The number keys work from the card itself.
    if (at !== document.body && !el.closest('.xl-footer')!.contains(at)) return;
    const text = !count && typesHere() && el.querySelector('textarea');
    (text || el).focus({ preventScroll: true });
  }, [step, count]);
  const set = (value: number | string) => setResponses(prev => prev.map((v, i) => step === i ? value : v));
  function go(to: number) { clearTimeout(turning.current); setStep(to); }
  // Leave the tick on screen for a moment before the next question.
  function pick(index: number) {
    set(index);
    clearTimeout(turning.current);
    if (!last) turning.current = window.setTimeout(go, 200, step + 1);
  }
  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (e.nativeEvent.isComposing || e.shiftKey || e.altKey) return;
    const text = e.target instanceof HTMLTextAreaElement ? e.target : undefined;
    // Enter on the card confirms an answer. It never allows an operation.
    if (e.key === 'Enter' && (text ? typesHere() || e.metaKey || e.ctrlKey : q && e.target === e.currentTarget)) {
      e.preventDefault();
      e.currentTarget.requestSubmit();
      return;
    }
    if (e.metaKey || e.ctrlKey) return;
    const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('.xl-question :is(input, textarea)'));
    const at = rows.indexOf(e.target as HTMLElement);
    let to = -1;
    if (e.key === 'ArrowDown') to = (at + 1) % rows.length;
    else if (e.key === 'ArrowUp') to = (at > 0 ? at : rows.length) - 1;
    else if (e.key === 'Enter') to = at === response ? -1 : at;
    else if (!text) to = Number(e.key) - 1;
    // In a text the arrow keys move the caret.
    if (!rows[to] || text?.value) return;
    e.preventDefault();
    rows[to].focus();
    if (to < count) { if (e.key.startsWith('Arrow')) set(to); else pick(to); }
  }
  async function finish(decision: 'accept' | 'decline') {
    setSending(true);
    try { await decide(decision, q && decision === 'accept' ? answers : undefined); }
    finally { setSending(false); }
  }
  return <Morph on={step}><form ref={form} className="xl-approval" tabIndex={-1} aria-busy={sending}
    aria-label={q ? '需要你的回答' : undefined} aria-labelledby={q ? undefined : titleId}
    onKeyDown={onKeyDown} onSubmit={e => {
      e.preventDefault();
      if (sending || incomplete) return;
      if (last) void finish('accept'); else go(step + 1);
    }}>
    <div key={step} className="xl-approval-main">
      {!q && <><strong id={titleId}>允许小蓝执行这项操作吗？</strong><pre>{item.detail}</pre></>}
      {q && item.kind !== 'item/tool/requestUserInput' && item.detail && <p>{item.detail}</p>}
      {q && <fieldset className="xl-question" disabled={sending}>
        <legend>{q.label}{questions.length > 1 && <small>{step + 1} / {questions.length}</small>}</legend>
        {q.options?.map((option, i) => <label key={i} className="xl-question-option">
          <input type="radio" name={titleId} value={option} checked={response === i} onChange={() => pick(i)}/>
          <i aria-hidden="true">{i + 1}</i>
          <span>{q.type === 'boolean' ? (option === 'true' ? '是' : '否') : option}{q.hints?.[i] && <small>{q.hints[i]}</small>}</span>
          <Icon name="tick"/>
        </label>)}
        {(q.free || !count) && <label className={count ? 'xl-question-option' : undefined}>
          {count > 0 && <i aria-hidden="true">{count + 1}</i>}
          <textarea rows={1} maxLength={4000} aria-label={count ? q.label + '，其他回答' : q.label}
            placeholder={count ? '写下别的回答…' : '写下你的回答…'}
            value={typeof response === 'string' ? response : ''} onChange={e => set(e.target.value)}/>
          {count > 0 && <Icon name="tick"/>}
        </label>}
      </fieldset>}
    </div>
    <div className="xl-decision">
      <button type="button" className="xl-tool" aria-label="停止生成" data-xl-tip="停止生成" disabled={stopping} onClick={stop}><ChatIcon name="halt"/></button>
      {step > 0 && <button type="button" disabled={sending} onClick={() => go(step - 1)}>上一题</button>}
      <div className="xl-fill"/>
      {!!until && <small><TimeLeft until={until}/>后自动</small>}
      <button type="button" disabled={sending} onClick={() => void finish('decline')}>{!q ? '拒绝' : questions.length > 1 ? '全部跳过' : '跳过'}</button>
      {!q ? <button type="submit" className="is-accept" disabled={sending}>批准</button> :
        <button type="submit" className="xl-send" disabled={sending || incomplete} aria-label={last ? '提交回答' : '下一题'}
          data-xl-tip={last ? '提交回答' : '下一题'}>{sending ? <i className="xl-spinner"/> : <Icon name={last ? 'up' : 'right'}/>}</button>}
    </div>
  </form></Morph>;
}

function elapsed(ms: number) {
  const seconds = Math.max(1, Math.floor(ms / 1000));
  return (seconds >= 60 ? Math.floor(seconds / 60) + ' 分 ' : '') + seconds % 60 + ' 秒';
}

function Timer({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const seconds = Math.floor((now - startedAt) / 1000);
  return seconds >= 1 ? <time aria-label={elapsed(now - startedAt)} dateTime={'PT' + seconds + 'S'}>
    {seconds >= 60 && <><NumberFlow value={Math.floor(seconds / 60)} aria-hidden="true"/> 分 </>}
    <NumberFlow value={seconds % 60} digits={{ 1: { max: 5 } }} trend={1} aria-hidden="true"/> 秒
  </time> : null;
}

export function ExecutionDetails({ message, status, liveTitle, onPreview, onShowSteps }: {
  message: Message; status?: string; liveTitle?: string; onPreview?: (file: Media) => void; onShowSteps?: () => void;
}) {
  const { runtime, progress = [], durationMs } = message;
  const running = message.status === 'running';
  // The first final-answer token closes the live view, even if the timer was open.
  // Reopening it while the answer streams must survive subsequent tokens and completion.
  const live = running && !message.text;
  const panel = live ? 'timer' : 'history';
  const [expanded, setExpanded] = useState<typeof panel>();
  const [focused, setFocused] = useState(false);
  const detailsId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const reader = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (live) return;
    // A final answer removes the live rows. Keep keyboard users on the
    // disclosure, but never take focus from someone editing the next prompt.
    if (reader.current && !reader.current.isConnected && document.activeElement === document.body) {
      toggle.current?.focus({ preventScroll: true });
    }
    reader.current = null;
  }, [live]);
  const hasHistory = progress.length > 0 || !!(onShowSteps && hasExecution(message));
  if (!running && !hasHistory && !durationMs && !runtime?.rerouted) return null;
  const time = durationMs ? elapsed(durationMs) : '';
  const toolRunning = live && progress.some(t => typeof t !== 'string' && t.kind === 'tool' && t.running);
  // A stripped progress preview can arrive long before a tool's arguments.
  // Show the model caption under that preview for the whole interval.
  const speaking = !!(message.text || message.proposal || (message.preview && !liveTitle));
  const specificStatus = live && status && /审查操作|等待工具执行|等待你回答|等待你确认|额度不足|导出/.test(status);
  const waiting = live && !speaking && !toolRunning && (!status || /^(?:等待.*回复|正在处理|正在思考)$/.test(status));
  const activeAgents = message.agents?.filter(agent => !agent.endedAt).length;
  const heading = waiting && (liveTitle || (activeAgents ? activeAgents + ' 个子任务进行中' : status === '正在思考' ? status : ''));
  const since = waiting ? progress.reduce((time, row) =>
    Math.max(time, typeof row === 'string' ? 0 : row.updatedAt || 0), message.startedAt || 0) : message.startedAt;
  const details = waiting && !!message.startedAt && (heading || since !== message.startedAt)
    ? <div className="xl-log"><p>本轮用时 <Timer startedAt={message.startedAt}/></p></div> : null;
  const canExpand = live ? !!details : hasHistory;
  const open = canExpand && expanded === panel;
  const last = progress.at(-1);
  // When a batch is last, the same disclosure shows the changing heading.
  // Keep the timer separate while its toggle is focused or open.
  const inGroup = !!((waiting || (toolRunning && !speaking && !specificStatus)) && liveTitle &&
    !message.preview && !open && !focused &&
    last && typeof last !== 'string' && last.kind === 'tool' && last.label !== compactionTool);
  const autoCompacted = !live && !open && progress.some(t => typeof t !== 'string' && t.kind === 'tool' &&
    t.label === compactionTool && !t.running && !t.failed);
  const timeline = <>
    {(progress.length > 0 || (live && message.preview)) &&
      <XiaolanTimeline progress={progress} running={running} preview={live ? message.preview : undefined} onPreview={onPreview}
        liveTitle={inGroup ? liveTitle : undefined} details={inGroup ? details : undefined}/>}
    {!live && onShowSteps && hasExecution(message) &&
      <ExecutionButton history reply={message} open={onShowSteps}/>}
  </>;
  // A running tool already has a live label. Preserve status updates that
  // convey extra information, including an approval or export percentage.
  const caption = running
    ? <>{waiting ? <span role="status" className="xl-run-live-text">
        {heading || (status === '等待 DeepSeek 回复' || runtime?.model?.startsWith('deepseek') ? '等待 DeepSeek 回复' : '等待模型回复')}
      </span> : specificStatus ? <span role="status">{status}</span> : toolRunning || speaking ? <span>本轮用时</span>
        : <span role="status" className="xl-run-live-text">{status || '正在连接小蓝'}</span>}
      {!heading && !!since && <Timer startedAt={since}/>}</>
    : <span>{time ? '已用时 ' + time : '工作过程'}{runtime?.rerouted && ' · 已切换模型'}{autoCompacted && ' · ' + autoCompactedLabel}</span>;
  return <div className="xl-execution xl-run" onFocus={e => { if (live) reader.current = e.target; }}
    onBlur={e => { if (e.relatedTarget) reader.current = null; }} onKeyDown={e => {
    if (!open || e.key !== 'Escape' || e.nativeEvent.isComposing) return;
    e.preventDefault(); e.stopPropagation(); setExpanded(undefined); toggle.current?.focus();
  }}>
    {live && timeline}
    {!inGroup && (canExpand
      ? <button ref={toggle} type="button" className={heading ? 'xl-process xl-heading' : 'xl-process'}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        aria-expanded={open} aria-controls={open ? detailsId : undefined}
        data-xl-tip={heading || (live ? '查看本轮用时' : '查看工作过程')} onClick={() => setExpanded(open ? undefined : panel)}>
        {caption}<Icon name="next"/>
      </button>
      : <div className="xl-process">{caption}</div>)}
    {open && <div id={detailsId}>
      {!live && timeline}
      {details}
    </div>}
  </div>;
}

export function FileResult({ file, version = file.live ? '正在做' : undefined, preview }: { file: Media; version?: string; preview: () => void }) {
  const [over, setOver] = useState(false);
  const canOpen = canInspect(file);
  const action = file.draft ? '查看源码' : '预览';
  const about = [version || (file.draft && '未完成草稿'), fileSize(file.size)].filter(Boolean).join(' · ');
  const body = <>
    <FileCover file={file} playing={over}/>
    <span><b>{file.title}</b><small>{about}</small></span>
  </>;
  return <div className={file.live ? 'xl-file is-live' : 'xl-file'}>
    {canOpen ? <button type="button" className="xl-file-name" onClick={preview} aria-label={[action, file.title, version].filter(Boolean).join(' ')} data-xl-tip={file.title}
      onPointerEnter={e => setOver(e.pointerType === 'mouse' && !matchMedia('(prefers-reduced-motion: reduce)').matches)} onPointerLeave={() => setOver(false)}>
      {body}<span className="xl-file-open">{action}</span>
    </button> : <div className="xl-file-name" data-xl-tip={file.title}>{body}</div>}
    {file.live ? <i className="xl-spinner" aria-hidden="true"/> : <a className="xl-action" href={mediaUrl(file) + '?download'} download={file.title} aria-label={'下载 ' + file.title} data-xl-tip="下载">
      <ChatIcon name="download"/>
    </a>}
  </div>;
}
