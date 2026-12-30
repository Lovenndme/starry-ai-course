import { memo, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Icon } from '../assets/icons';
import { manageSubagent, requestId, type AgentAction, type AgentEvent, type Subagent } from '../lib/xiaolan';
import { completedSteps, stepState } from '../lib/xiaolanExecution';
import { XiaolanTask } from './XiaolanChecklist';
import { ChatIcon, CopyButton, XiaolanReply } from './XiaolanReply';
import '../styles/xiaolan-subagents.css';

const labels = {
  starting: '正在启动', running: '运行中', waiting: '等待确认', stopping: '正在停止',
  interrupted: '已停止', failed: '执行失败', completed: '已完成', unknown: '状态未确认',
};
const active = (a: Subagent) => !a.endedAt && ['starting', 'running', 'waiting', 'stopping'].includes(a.status);
const countDone = (agents: Subagent[]) => agents.filter(a => a.status === 'completed').length;
const itemTitle = (a: Subagent) => a.taskName && a.taskName !== a.name ? a.taskName : '';
const trouble = (a: Subagent) => a.status === 'failed' || a.status === 'unknown';
const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

export function AgentsButton({ agents, inline, open }: { agents: Subagent[]; inline?: boolean; open: () => void }) {
  const live = agents.filter(active).length;
  const summary = live ? live + ' 个进行中' : countDone(agents) + ' / ' + agents.length + ' 已完成';
  return <button type="button" className={'xl-action xlp-show xla-show' + (inline ? ' is-history' : '')}
    data-xl-tip="查看子智能体" aria-label={'查看子智能体，' + summary} onClick={open}>
    <ChatIcon name="agents"/><span>子智能体</span>{inline ? summary : agents.length}
    {inline && <Icon name="right"/>}
  </button>;
}

function State({ agent }: { agent: Subagent }) {
  return <span className="xla-state" data-status={agent.status} data-wanted={agent.status === 'waiting'}>
    {active(agent) && agent.status !== 'waiting' ? <i className="xl-spinner"/>
      : agent.status === 'completed' ? <Icon name="tick"/> : <i className="xla-dot"/>}
    {agent.retrying && agent.status === 'running' ? '正在重试' : labels[agent.status]}
  </span>;
}

const Duration = memo(function Duration({ start, end }: { start: number; end?: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (end) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [end]);
  const sec = Math.max(0, Math.trunc(((end || now) - start) / 1000));
  return <time dateTime={'PT' + sec + 'S'}>{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</time>;
});

function brief(text: string) {
  // Use the agent's own first sentence. The full assignment remains available.
  const line = text.match(/^[^。！？\n]+[。！？]?/u)?.[0] || text;
  return line.length > 100 ? line.slice(0, 99) + '…' : line;
}

function preview(agent: Subagent) {
  const step = agent.steps?.find(s => s.status === 'inProgress')?.step;
  const last = agent.activity.at(-1);
  const task = brief(agent.task) || itemTitle(agent);
  if (active(agent)) return agent.caption || step || (last?.kind === 'tool' && last.running && (last.detail || last.label)) ||
    (last?.kind === 'update' && last.text) || task;
  return agent.reason || agent.result || task;
}

function LogEntry({ entry }: { entry: AgentEvent }) {
  const time = <time dateTime={new Date(entry.at).toISOString()}>{clock.format(entry.at)}</time>;
  if (entry.kind !== 'tool') return <li data-kind={entry.kind}>
    {time}{entry.kind !== 'update' && <b>{entry.kind === 'direct' ? '已直接发送' : '已请小蓝转达'}</b>}
    <p>{entry.text}</p>
  </li>;
  const state = entry.running ? '执行中' : entry.failed ? '未成功' : entry.stopped ? '未完成' : '完成';
  const label = <>{entry.label}{entry.detail && ' · ' + entry.detail}<span>{state}</span></>;
  return <li data-kind="tool" data-failed={entry.failed}>
    {time}
    {entry.command || entry.reason || entry.exitCode != null ? <details>
      <summary>{label}</summary>
      {entry.command && <pre>{entry.command}</pre>}
      {entry.exitCode != null && <small>退出码 {entry.exitCode}</small>}
      {entry.reason && <p>{entry.reason}</p>}
    </details> : <div>{label}</div>}
  </li>;
}

function AgentDetails({ agent, parent, source }: { agent: Subagent; parent?: Subagent; source?: string }) {
  const { steps, activity, result, reason, task } = agent;
  const status = active(agent) ? 'running' : agent.status === 'failed' ? 'failed' : 'completed';
  const first = activity[0]?.kind === 'update' && activity[0].text.length < 320 ? activity[0] : undefined;
  const intro = first?.text || brief(task);
  const events = activity.filter(event => event !== first);
  return <>
    <div className="xla-meta">
      <State agent={agent}/><Duration start={agent.startedAt} end={agent.endedAt}/>
      <span>{agent.model}</span>
    </div>
    <section>
      <h4>任务{itemTitle(agent) && <span>{itemTitle(agent)}</span>}</h4>
      {parent && <small>由 {parent.name} 委派</small>}
      {intro ? <p>{intro}</p> : !itemTitle(agent) && <p>{agent.name}</p>}
      {task && intro !== task && <details className="xla-source"><summary>查看委派原文</summary><p>{task}</p></details>}
      {!task && source && <details className="xla-source"><summary>查看原始请求</summary><p>{source}</p></details>}
    </section>
    {!!steps?.length && <section>
      <h4>执行计划<span>{completedSteps(steps)} / {steps.length}</span></h4>
      <ol className="xl-steps xl-checklist">{steps.map((s, i) =>
        <XiaolanTask key={i} status={stepState(s.status, status)}>{s.step}</XiaolanTask>)}</ol>
    </section>}
    {agent.caption && <p className="xla-caption">{agent.caption}</p>}
    {!!events.length && <section>
      <h4>工作记录</h4>
      {agent.truncated && <small>仅保留最近的记录</small>}
      <ol className="xla-log">{events.map((event, i) =>
        <LogEntry key={event.kind === 'tool' ? event.id : event.at + '-' + i} entry={event}/>)}</ol>
    </section>}
    {(reason || result || agent.status === 'unknown') && <section className="xla-result">
      <h4>{reason ? '失败原因' : agent.status === 'completed' ? '结果' : '最后反馈'}
        {result && <CopyButton label="复制子任务结果" value={result}/>}</h4>
      {reason && <p className="xla-danger">{reason}</p>}
      {result && <XiaolanReply text={result} files={[]} open={() => {}}/>}
      {agent.status === 'unknown' && <p>未收到子任务的最终状态。</p>}
    </section>}
  </>;
}

export function XiaolanSubagents({ agents, sessionId, request, source, history, narrow, close, retry, drafts }: {
  agents: Subagent[]; sessionId: string; request?: string; source?: string; history: boolean; narrow: boolean;
  close: () => void; retry?: (text: string) => void; drafts: Map<string, string>;
}) {
  const [selected, select] = useState('');
  // Closing the rail to check a file or a plan should not lose unsent input.
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [stopping, setStopping] = useState('');
  const [pending, setPending] = useState('');
  const body = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLButtonElement>(null);
  const previous = useRef('');
  const agent = agents.find(a => a.id === selected);
  const available = !!request && !history;
  const canMessage = available && agent?.channel;
  const key = sessionId + ':' + selected;
  const value = drafts.get(key) || '';
  function edit(text: string) {
    if (text) drafts.set(key, text); else drafts.delete(key);
    redraw();
  }
  const stoppable = agents.filter(a => a.canStop);
  const stop = available && (agent ? agent.canStop && agent.id : stoppable.length > 0 && 'all');
  const confirm = !!stop && stopping === stop;
  const title = agent?.name || (history ? '历史子智能体' : '子智能体');

  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    if (agent) top.current?.focus({ preventScroll: true });
    else if (previous.current) body.current?.querySelector<HTMLElement>('[data-agent="' + previous.current + '"]')?.focus();
    else if (narrow) top.current?.focus({ preventScroll: true });
    previous.current = selected;
  }, [selected, narrow]);
  useEffect(() => { setStopping(''); }, [selected, stop]);

  async function perform(action: AgentAction) {
    if (!request || pending) return;
    setPending(action.action);
    try {
      const result = await manageSubagent(sessionId, request, action);
      if (action.action === 'message') {
        if (drafts.get(key) === action.text) edit('');
        toast.success(result.channel === 'direct' ? '已发送给 ' + title : '已请小蓝转达给 ' + title);
      }
      if (action.action === 'stopAll' && result.stopped !== result.requested) toast.error('部分停止请求未确认，请检查子任务状态。');
    } catch (error) { toast.error(error instanceof Error ? error.message : '操作未确认'); }
    finally { setPending(''); setStopping(''); }
  }
  function send() {
    if (canMessage && value.trim()) void perform({ action: 'message', id: requestId(), agentId: selected, text: value });
  }
  const again = agent && !active(agent) && retry && (agent.task || (source && agent.taskName));
  return <>
    {narrow && <div className="xl-scrim xlp-scrim" onClick={close}/>}
    <aside className="xlp-panel xla-panel" aria-label="子智能体" onKeyDown={event => {
      if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (confirm) setStopping(''); else if (selected) select(''); else close();
    }}>
      <header>
        {agent && <button ref={top} type="button" className="xl-tool" aria-label="返回子智能体列表"
          data-xl-tip="返回列表" onClick={() => select('')}><Icon name="left"/></button>}
        <h3>{title}</h3>
        <span aria-live="polite">{!agent && (countDone(agents) + ' / ' + agents.length + ' 已完成')}</span>
        <button type="button" ref={agent ? undefined : top} className="xl-tool" aria-label="收起子智能体"
          data-xl-tip="收起子智能体" onClick={close}>{narrow ? <Icon name="close"/> : <ChatIcon name="foldRight"/>}</button>
      </header>
      <div className="xla-body" ref={body}>
        {agent ? <AgentDetails key={agent.id} agent={agent} parent={agents.find(a => a.id === agent.parentId)} source={source}/>
        : <ul className="xla-list">{agents.map(a => {
          const parent = agents.find(p => p.id === a.parentId);
          const line = preview(a)?.replace(/\*\*([^*]+)\*\*|\x60([^\x60]+)\x60/g, '$1$2');
          return <li key={a.id}>
            <button type="button" data-agent={a.id} onClick={() => select(a.id)}>
              <span className="xla-head"><b>{a.name}</b><State agent={a}/><Icon name="right"/></span>
              {line && <span className="xla-preview" data-error={trouble(a)}>{line}</span>}
              <span className="xla-info">
                <Duration start={a.startedAt} end={a.endedAt}/>
                {parent && <span>{parent.name} 委派</span>}
                {itemTitle(a) && itemTitle(a) !== line && <span>{itemTitle(a)}</span>}
                {!!a.steps?.length && <span>步骤 {completedSteps(a.steps)} / {a.steps.length}</span>}
              </span>
            </button>
          </li>;
        })}</ul>}
      </div>
      {(stop || canMessage || again || !!value) && <footer>
        {confirm ? <div className="xla-confirm">
          <span>{agent ? '停止这个子任务？' : '停止全部子任务？小蓝会继续。'}</span>
          <button type="button" className="xl-action" disabled={!!pending} onClick={() => setStopping('')}>取消</button>
          <button type="button" className="xl-action xla-danger" disabled={!!pending}
            onClick={() => void perform(agent ? { action: 'stop', agentId: agent.id } : { action: 'stopAll' })}>确认停止</button>
        </div> : <>
          {(canMessage || !!value) && <textarea key={key} rows={2} maxLength={4000} value={value} disabled={!!pending} aria-label="补充子任务要求"
            placeholder={canMessage === 'direct' ? '补充要求…' : '让小蓝转达补充要求…'}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
            }} onChange={e => edit(e.target.value)}/>}
          {!canMessage && value && <span className="xla-unsent">未发送<CopyButton value={value} label="复制补充要求"/></span>}
          {stop && <button type="button" className="xl-action xla-stop" disabled={!!pending}
            onClick={() => setStopping(stop)}><ChatIcon name="halt"/>{agent ? '停止子任务' : '全部停止'}</button>}
          {canMessage && <button type="button" className="xl-action xla-send" disabled={!value.trim() || !!pending}
            onClick={send}>{pending === 'message' && <i className="xl-spinner"/>}{canMessage === 'direct' ? '直接发送' : '请小蓝转达'}</button>}
          {again && !value && agent && <button type="button" className="xl-action" data-xl-tip="填入输入框，确认后发送"
            onClick={() => retry?.(agent.task ? '请开一个新的子智能体，重新完成这项任务。\n' + agent.task :
              '请只重新委派子任务「' + agent.taskName + '」，其余任务无需重做。\n原始请求\n' + source)}>
            <ChatIcon name="retry"/>重新委派</button>}
        </>}
      </footer>}
    </aside>
  </>;
}
