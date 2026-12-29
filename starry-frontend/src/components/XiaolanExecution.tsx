import { useLayoutEffect, useMemo, useRef } from 'react';
import { Icon } from '../assets/icons';
import { completedSteps, stepState, type Execution } from '../lib/xiaolanExecution';
import { XiaolanTask } from './XiaolanChecklist';
import { ChatIcon } from './XiaolanReply';
import '../styles/xiaolan-execution.css';

export function ExecutionButton({ reply, open, history = false }: {
  reply: Execution; open: () => void; history?: boolean;
}) {
  const done = completedSteps(reply.steps), total = reply.steps.length;
  const count = done + ' / ' + total;
  const label = history ? '查看历史执行计划' : '查看执行计划';
  return <button type="button" className={'xl-action xlp-show' + (history ? ' is-history' : '')}
    onClick={open} aria-label={label + '，已完成 ' + count} data-xl-tip={label}>
    <svg className="xlp-ring" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6.5"/><circle cx="8" cy="8" r="6.5" pathLength="1" strokeDashoffset={1 - done / total}/>
      {done === total && <path d="m5.3 8.2 1.9 1.9 3.5-3.7"/>}
    </svg>{history && '执行计划'}<span>{count}</span>
  </button>;
}

export function XiaolanExecution({ reply, narrow, history = false, close, showProposal }: {
  reply: Execution; narrow: boolean; history?: boolean; close: () => void; showProposal?: () => void;
}) {
  const { steps, status } = reply;
  const title = history ? '历史执行计划' : '执行计划';
  const count = completedSteps(steps);
  const total = steps.length;
  const list = useRef<HTMLOListElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const current = status === 'running' ? steps.findIndex(s => s.status === 'inProgress') : -1;
  const finished = count === total;
  // Streaming text changes the reply object far more often than its steps.
  const rows = useMemo(() => steps.map((row, i) =>
    <XiaolanTask key={i} status={stepState(row.status, status)}>{row.step}</XiaolanTask>), [steps, status]);
  const note = status === 'interrupted' ? '已停止' : status === 'failed' ? '执行失败'
    : status === 'completed' && !finished ? '未全部完成' : undefined;
  useLayoutEffect(() => {
    if (narrow) closeButton.current?.focus({ preventScroll: true });
  }, [narrow]);
  useLayoutEffect(() => {
    // Scroll only this list, never the transcript or a page behind the dialog.
    const el = list.current, row = el?.children[current];
    if (!el || !row) return;
    const bounds = el.getBoundingClientRect(), item = row.getBoundingClientRect();
    if (item.top < bounds.top || item.bottom > bounds.bottom) {
      el.scrollTo({ top: el.scrollTop + item.top - bounds.top - el.clientHeight / 3,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }
  }, [reply.id, current, narrow]);

  return <>
    {narrow && <div className="xl-scrim xlp-scrim" onClick={close}/>}
    <aside className="xlp-panel" aria-label="任务进度" data-finished={finished}>
      <header>
        <h3>{title}</h3>
        <span aria-live="polite" aria-atomic="true">{count} / {total}{note && ' · ' + note}</span>
        <button type="button" className="xl-tool" ref={closeButton} aria-label="收起执行计划"
          data-xl-tip="收起执行计划" onClick={close}>{narrow ? <Icon name="close"/> : <ChatIcon name="foldRight"/>}</button>
      </header>
      <div className="xlp-line" role="progressbar" aria-label="执行进度" aria-valuemin={0} aria-valuemax={total}
        aria-valuenow={count} aria-valuetext={'已完成 ' + count + ' 项，共 ' + total + ' 项'}>
        <i style={{ transform: 'scaleX(' + count / total + ')' }}/>
      </div>
      {/* Another chat or an earlier task: the card stays where it is, and nothing gets ticked off again. */}
      <ol className="xl-steps xl-checklist" aria-label={title} ref={list} key={reply.id}>{rows}</ol>
      {showProposal && <button className="xlp-proposal" type="button" onClick={showProposal}>查看原计划<Icon name="right"/></button>}
    </aside>
  </>;
}
