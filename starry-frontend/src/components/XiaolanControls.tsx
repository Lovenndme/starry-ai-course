import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import NumberFlow from '@number-flow/react';
import { foxFaceUrl, Icon } from '../assets/icons';
import { mediaUrl, type Approval, type Media, type Message, type PermissionMode, type Profile, type ModelChoice } from '../lib/xiaolan';
import { ChatIcon } from './XiaolanReply';
import { FileCover } from './XiaolanCover';
import { XiaolanMenu } from './XiaolanMenu';
import { XiaolanTimeline } from './XiaolanTimeline';
import { canInspect, fileSize } from '../lib/xiaolanFiles';

export type Selector = 'permission' | 'model' | 'effort';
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
export function PermissionMenu({ value, disabled, onSelect, active, toggle }: SelectorProps & {
  value: PermissionMode; onSelect: (mode: PermissionMode) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const current = modes.find(m => m.id === value)!;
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
      aria-controls={modelOpen ? modelMenuId : undefined} aria-keyshortcuts="Control+Shift+M" data-xl-tip={label + ' (Ctrl+Shift+M)'}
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
        <span>{effortNames[effort] || effort}</span>{effort === value.effort && <Icon name="tick"/>}
      </button>)}
    </XiaolanMenu>}
  </div>;
}

export function ApprovalBar({ item, decide }: {
  item: Approval; decide: (value: 'accept' | 'decline', answers?: string[]) => Promise<void>;
}) {
  const [sending, setSending] = useState(false);
  const questions = item.questions || [];
  // A choice is an index, even when its label matches something the user could type.
  const [responses, setResponses] = useState<(number | string)[]>(() => questions.map(() => ''));
  const answers = questions.map((q, index) => {
    const response = responses[index];
    return typeof response === 'number' ? String(q.options?.[response] ?? '') : response ?? '';
  });
  const incomplete = questions.some((q, i) => q.required && !answers[i]?.trim());
  const firstInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const questionMode = questions.length > 0;
  const nativeQuestion = questionMode && item.kind === 'item/tool/requestUserInput';
  useEffect(() => {
    if (!questionMode) return;
    const previous = document.activeElement;
    const composer = firstInput.current?.closest('.xl-footer')?.querySelector('textarea');
    firstInput.current?.focus({ preventScroll: true });
    return () => {
      if (document.activeElement !== document.body) return;
      const target = previous instanceof HTMLElement && previous.isConnected && previous !== document.body ? previous : composer;
      target?.focus({ preventScroll: true });
    };
  }, [item.approvalId, questionMode]);
  async function choose(choice: 'accept' | 'decline') {
    if (sending || (choice === 'accept' && incomplete)) return;
    setSending(true);
    try { await decide(choice, questionMode && choice === 'accept' ? answers : undefined); }
    finally { setSending(false); }
  }
  return <form className="xl-approval" aria-label={questionMode ? '需要你的回答' : '待处理请求'}
    aria-labelledby={questionMode ? undefined : titleId} aria-busy={sending}
    data-request-kind={questionMode ? 'user-question' : 'approval'}
    onSubmit={e => { e.preventDefault(); void choose('accept'); }}>
    <div className="xl-approval-main">
      {!questionMode && <>
        <strong id={titleId}>允许小蓝执行这项操作吗？</strong>
        <pre>{item.detail}</pre>
      </>}
      {questionMode && !nativeQuestion && item.detail && <p className="xl-approval-detail">{item.detail}</p>}
      {questions.map((q, index) => {
        const response = responses[index];
        const set = (value: number | string) => setResponses(prev => prev.map((v, i) => index === i ? value : v));
        return <fieldset key={index} className="xl-question" disabled={sending}>
          <legend>
            {index === 0 && <img src={foxFaceUrl} alt=""/>}
            <span>{q.label}{q.required && <span className="xl-question-required">必填</span>}</span>
          </legend>
          {q.options?.map((option, i) => <label key={i} className="xl-question-option">
            <input type="radio" name={titleId + '-' + index} value={option} checked={response === i}
              ref={index === 0 && i === 0 ? firstInput : undefined} onChange={() => set(i)}/>
            <span>{option}</span>
          </label>)}
          {(q.free || !q.options?.length) && <input type="text" aria-label={q.options?.length ? q.label + '，其他回答' : q.label}
            maxLength={4000} value={typeof response === 'string' ? response : ''}
            ref={index === 0 && !q.options?.length ? firstInput : undefined}
            placeholder={q.options?.length ? '输入其他回答' : '输入你的回答'} onChange={e => set(e.target.value)}/>}
        </fieldset>;
      })}
    </div>
    <div className="xl-decision">
      {questions.length > 1 && <span className="xl-question-count" role="status">
        已答 {answers.filter(answer => answer.trim()).length} / {questions.length}
      </span>}
      <button type="button" disabled={sending} onClick={() => void choose('decline')}>{questionMode ? '跳过' : '拒绝'}</button>
      <button type="submit" className="is-accept" disabled={sending || incomplete}>
        {sending ? '提交中…' : questionMode ? '提交回答' : '批准'}
      </button>
    </div>
  </form>;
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

export function ExecutionDetails({ message, status, liveTitle, onPreview }: {
  message: Message; status?: string; liveTitle?: string; onPreview?: (file: Media) => void;
}) {
  const { runtime, progress = [], durationMs, steps, usage } = message;
  const running = message.status === 'running';
  // The first final-answer token closes the live view, even if the receipt was open.
  // Reopening it while the answer streams must survive subsequent tokens and completion.
  const live = running && !message.text;
  const panel = live ? 'receipt' : 'history';
  const [expanded, setExpanded] = useState<typeof panel>();
  const [focused, setFocused] = useState(false);
  const open = expanded === panel;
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
  if (!runtime && !progress.length && !running && !steps?.length && !usage) return null;
  const receipt = ['Codex', runtime?.model, runtime?.effort].filter(Boolean).join(' · ');
  const time = durationMs ? elapsed(durationMs) : '';
  const toolRunning = live && progress.some(t => typeof t !== 'string' && t.kind === 'tool' && t.running);
  // A stripped progress preview can arrive long before a tool's arguments.
  // Show the model caption under that preview for the whole interval.
  const speaking = !!(message.text || message.proposal || (message.preview && !liveTitle));
  const specificStatus = live && status && /停止重复重试|审查操作|等待工具执行|等待你回答|等待你确认|额度不足|导出/.test(status);
  const waiting = live && !speaking && !toolRunning && (!status || /^(?:等待.*回复|正在处理|正在思考)$/.test(status));
  const heading = waiting && (liveTitle || (status === '正在思考' ? status : ''));
  const last = progress.at(-1);
  // When a batch is last, the same disclosure shows the changing heading.
  // Never remove a keyboard user's focused toggle or an open receipt.
  const inGroup = !!((waiting || (toolRunning && !speaking && !specificStatus)) && liveTitle &&
    !message.preview && !open && !focused && !steps?.length &&
    last && typeof last !== 'string' && last.kind === 'tool');
  const since = waiting ? progress.reduce((time, row) =>
    Math.max(time, typeof row === 'string' ? 0 : row.updatedAt || 0), message.startedAt || 0) : message.startedAt;
  const details = (runtime || usage || heading) && <div className="xl-log">
    {waiting && !!message.startedAt && (heading || since !== message.startedAt) &&
      <p>本轮用时 <Timer startedAt={message.startedAt}/></p>}
    {runtime && <p>{receipt} · {runtime.sandbox === 'dangerFullAccess' ? '完全访问权限' :
      runtime.reviewer === 'auto_review' ? '帮我批准' : '请求批准'}{runtime.plan && ' · 计划模式'}{runtime.rerouted && '（已切换模型）'}</p>}
    {usage && <p>上下文 {usage.used.toLocaleString('zh-CN')}{usage.window > 0 ? ' / ' + usage.window.toLocaleString('zh-CN') : ''} tokens</p>}
  </div>;
  const timeline = <>
    {(progress.length > 0 || (live && message.preview)) &&
      <XiaolanTimeline progress={progress} running={running} preview={live ? message.preview : undefined} onPreview={onPreview}
        liveTitle={inGroup ? liveTitle : undefined} details={inGroup ? details : undefined}/>}
    {!!steps?.length && <ol className="xl-steps" aria-label="执行计划">
      {steps.map((step, i) => <li key={i} data-status={step.status}>
        {step.status === 'completed' ? <Icon name="tick"/> : <i className={step.status === 'inProgress' ? 'xl-spinner' : ''}/>}
        {step.step}
      </li>)}
    </ol>}
  </>;
  // A running tool already has a live label. Preserve status updates that
  // convey extra information, including an approval or export percentage.
  const caption = running
    ? <>{waiting ? <span role="status" className="xl-run-live-text">
        {heading || (status === '等待 DeepSeek 回复' || runtime?.model?.startsWith('deepseek') ? '等待 DeepSeek 回复' : '等待模型回复')}
      </span> : specificStatus ? <span role="status">{status}</span> : toolRunning || speaking ? <span>本轮用时</span>
        : <span role="status" className="xl-run-live-text">{status || '正在连接小蓝'}</span>}
      {!heading && !!since && <Timer startedAt={since}/>}</>
    : <span>{time ? '已用时 ' + time : '工作过程'}{runtime?.rerouted && ' · 已切换模型'}</span>;
  return <div className="xl-execution xl-run" onFocus={e => { if (live) reader.current = e.target; }}
    onBlur={e => { if (e.relatedTarget) reader.current = null; }} onKeyDown={e => {
    if (!open || e.key !== 'Escape' || e.nativeEvent.isComposing) return;
    e.preventDefault(); e.stopPropagation(); setExpanded(undefined); toggle.current?.focus();
  }}>
    {live && timeline}
    {!inGroup && (runtime || usage || heading || (!live && (progress.length > 0 || !!steps?.length))
      ? <button ref={toggle} type="button" className={heading ? 'xl-process xl-heading' : 'xl-process'}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        aria-expanded={open} aria-controls={open ? detailsId : undefined}
        data-xl-tip={heading || (live ? '查看运行信息' : '查看工作过程')} onClick={() => setExpanded(open ? undefined : panel)}>
        {caption}<Icon name="next"/>
      </button>
      : <div className="xl-process">{caption}</div>)}
    {open && <div id={detailsId}>
      {!live && timeline}
      {details}
    </div>}
  </div>;
}

export function FileResult({ file, version, preview }: { file: Media; version?: string; preview: () => void }) {
  const [over, setOver] = useState(false);
  const canOpen = canInspect(file);
  const action = file.draft ? '查看源码' : '预览';
  const about = [version || (file.draft && '未完成草稿'), fileSize(file.size)].filter(Boolean).join(' · ');
  const body = <>
    <FileCover file={file} playing={over}/>
    <span><b>{file.title}</b><small>{about}</small></span>
  </>;
  return <div className="xl-file">
    {canOpen ? <button type="button" className="xl-file-name" onClick={preview} aria-label={[action, file.title, version].filter(Boolean).join(' ')} data-xl-tip={file.title}
      onPointerEnter={e => setOver(e.pointerType === 'mouse' && !matchMedia('(prefers-reduced-motion: reduce)').matches)} onPointerLeave={() => setOver(false)}>
      {body}<span className="xl-file-open">{action}</span>
    </button> : <div className="xl-file-name" data-xl-tip={file.title}>{body}</div>}
    <a className="xl-action" href={mediaUrl(file) + '?download'} download={file.title} aria-label={'下载 ' + file.title} data-xl-tip="下载">
      <ChatIcon name="download"/>
    </a>
  </div>;
}
