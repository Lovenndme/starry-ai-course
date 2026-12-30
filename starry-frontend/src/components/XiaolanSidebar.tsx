import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Command } from 'cmdk';
import { toast } from 'sonner';
import { foxFaceUrl, Icon } from '../assets/icons';
import type { Chat, HistoryItem } from '../lib/xiaolan';
import { shortcut } from '../lib/xiaolanKeys';
import { topicDays, topicState } from '../lib/xiaolanTopics';
import type { useXiaolan } from '../lib/useXiaolan';
import { ChatIcon } from './XiaolanReply';
import { XiaolanMenu } from './XiaolanMenu';
import { Renamed, Waiting } from './XiaolanTransitions';

type Api = ReturnType<typeof useXiaolan>;
type Edit = { action: 'title' | 'delete'; item: HistoryItem };

export function TopicActions({ item, api, edit, header = false }: {
  item: HistoryItem; api: Api; edit: (edit: Edit) => void; header?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const { pinned, archived, running } = item;
  const menu = [
    ...(!archived ? [{ icon: pinned ? 'unpin' : 'pin', label: pinned ? '取消置顶' : '置顶',
      run: () => api.organize(item.id, { pinned: !pinned }) } as const] : []),
    { icon: 'edit', label: '重命名', run: () => edit({ action: 'title', item }) },
    { icon: archived ? 'restore' : 'archive', label: archived ? '恢复对话' : '归档',
      run: () => api.organize(item.id, { archived: !archived }) },
    { icon: 'trash', label: '删除', run: () => edit({ action: 'delete', item }) },
  ] as const;
  return <>
    <button type="button" className="xl-tool xl-more" ref={ref} aria-haspopup="menu" aria-expanded={open}
      aria-label={header ? '当前对话操作' : '对话操作 ' + item.title} data-xl-tip="对话操作" disabled={api.connecting}
      onClick={() => setOpen(v => !v)}>
      <ChatIcon name="more"/>
    </button>
    {open && <XiaolanMenu anchor={ref} label="对话操作" align={header ? 'start' : 'end'} prefer="down"
      className="xl-topic-menu" close={() => setOpen(false)}>
      {menu.map(action => <button key={action.label} role="menuitem" type="button"
        className={action.icon === 'trash' ? 'xl-danger' : ''}
        disabled={Boolean(running) && ['archive','trash'].includes(action.icon)}
        onClick={() => { setOpen(false); ref.current?.focus({ preventScroll: true }); void action.run(); }}>
        <ChatIcon name={action.icon}/>{action.label}
      </button>)}
    </XiaolanMenu>}
  </>;
}

export function TopicDialog({ target, close, submit, error }: {
  target: Edit; close: () => void; submit: (item: HistoryItem, title?: string) => Promise<boolean>; error: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(target.item.title);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const rename = target.action === 'title';
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    input.current?.select();
    return () => el.close();
  }, []);
  return <dialog className="xl-topic-dialog" ref={dialog} aria-labelledby="xl-dialog-title"
    onCancel={e => { e.preventDefault(); e.stopPropagation(); if (!pending) close(); }}
    onKeyDown={e => e.stopPropagation()}>
    <form onSubmit={e => {
      e.preventDefault();
      if (pending || (rename && !title.trim())) return;
      setPending(true);
      setFailed(false);
      void submit(target.item, rename ? title.trim() : undefined).then(ok => {
        if (ok) close();
        else { setPending(false); setFailed(true); }
      });
    }}>
      <h3 id="xl-dialog-title">{rename ? '重命名对话' : '删除这段对话？'}</h3>
      {rename
        ? <input ref={input} value={title} readOnly={pending} aria-label="对话标题" maxLength={80} placeholder="输入对话标题" onChange={e => setTitle(e.target.value)}/>
        : <p>将一并删除「{target.item.title}」及其作品，无法撤销。</p>}
      {!rename && target.item.hasBranches && <p>已有分支仍可使用。删除最后一个相关分支后，系统才会清理它们引用的原生历史。</p>}
      {failed && <p role="alert" className="xl-danger">{error || '操作失败，请重试。'}</p>}
      <div><button type="button" disabled={pending} onClick={close}>取消</button>
        <button type="submit" className={rename ? 'xl-primary' : 'xl-delete'} disabled={pending || (rename && !title.trim())}>
          {rename ? '保存' : '删除'}
        </button>
      </div>
    </form>
  </dialog>;
}

/** Under a day only what its heading leaves open. */
export function topicTime(timestamp: number, day?: string) {
  const at = new Date(timestamp), date = at.getMonth() + 1 + '/' + at.getDate();
  if (day === '昨天') return at.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  if (day === '更早') return date;
  const seconds = Math.max(0, (Date.now() - timestamp) / 1000);
  if (seconds < 60) return '刚刚';
  if (seconds < 3600) return Math.floor(seconds / 60) + ' 分钟';
  if (seconds < 86400) return Math.floor(seconds / 3600) + ' 小时';
  if (seconds < 604800) return Math.floor(seconds / 86400) + ' 天';
  return date;
}

const words = { answer: '等你回答', approval: '等你确认', unfinished: '没做完' };

/** The end of a row. A ring while it works, a dot for a result not seen yet, words when the student is needed. */
function TopicEnd({ item, chat, day }: { item: HistoryItem; chat: Chat; day?: string }) {
  const state = topicState(item, chat);
  // One element for both, so the ring closes into the dot.
  if (state === 'running' || state === 'done') return <i role="status" aria-label={state === 'done' ? '做完了，还没看' : '正在生成'}
    className={'xl-spinner' + (state === 'done' ? ' is-done' : '')}/>;
  if (state) return <small>{words[state]}</small>;
  return <time dateTime={new Date(item.updated).toISOString()} data-xl-tip={new Date(item.updated).toLocaleString('zh-CN')}>{topicTime(item.updated, day)}</time>;
}

/** What can stand in the chat's place. */
export type Page = 'works' | 'extensions' | 'memories';
type SidebarProps = {
  api: Api; close: () => void; searchTick: number; changeChat: (id?: string) => void;
  edit: (edit: Edit) => void; page?: Page; openPage: (page: Page) => void; disabled: boolean; overlay: boolean;
};

export function XiaolanSidebar({ api, changeChat, close, edit, page, openPage, disabled, searchTick, overlay }: SidebarProps) {
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<{ query: string; items: HistoryItem[]; failed?: boolean }>();
  const [retry, setRetry] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const { history, chat, search } = api;
  const [, tick] = useState(0);
  const normalized = query.trim();
  // While another page is open, no chat is the one on screen.
  const here = page ? undefined : chat?.sessionId;
  function beginSearch() {
    setSearching(true);
    requestAnimationFrame(() => { field.current?.focus(); field.current?.select(); });
  }
  function stopSearch() { setQuery(''); setSearching(false); setResult(undefined); }
  function exitSearch() { stopSearch(); requestAnimationFrame(() => searchButton.current?.focus()); }
  useLayoutEffect(() => {
    if (searchTick) beginSearch();
  }, [searchTick]);
  useLayoutEffect(() => {
    if (overlay && !searching) first.current?.focus({ preventScroll: true });
  }, [overlay, searching]);
  useEffect(() => {
    const timer = window.setInterval(() => tick(t => t + 1), 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    setResult(undefined);
    if (!normalized) return;
    const controller = new AbortController();
    const delay = setTimeout(() => {
      search(normalized, controller.signal).then(rows => {
        if (controller.signal.aborted) return;
        setResult({ query: normalized, items: rows });
      }).catch(() => {
        if (controller.signal.aborted) return;
        setResult({ query: normalized, items: [], failed: true });
        toast.error('搜索失败，请稍后重试', { id: 'xiaolan-search' });
      });
    }, 220);
    return () => { clearTimeout(delay); controller.abort(); toast.dismiss('xiaolan-search'); };
  }, [normalized, search, history, retry]);

  const loading = Boolean(normalized && result?.query !== normalized);
  const rows = normalized ? (result?.query === normalized ? result.items : []) : history;
  const groups: [string, HistoryItem[]][] = normalized
    ? [['搜索结果', rows.filter(h => !h.archived)], ['已归档', rows.filter(h => h.archived)]]
    : archived ? [['已归档', rows.filter(h => h.archived)]]
    : topicDays(rows);
  const empty = groups.every(([, items]) => !items.length);
  const unknown = chat.pending === 'unknown' && !history.length;
  const nothing = normalized ? '没有匹配的对话' : unknown ? api.lost ? '暂时读不到历史对话' : '正在读取历史对话…' :
    archived ? '还没有归档' : '还没有历史对话';
  return <aside className="xl-sidebar" aria-label="历史对话" onKeyDown={e => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing || !searching) return;
    e.preventDefault(); e.stopPropagation(); exitSearch();
  }}>
    <div className="xl-side-head">
      <img src={foxFaceUrl} alt=""/><strong>小蓝</strong>
      <button ref={first} type="button" className="xl-tool" data-xl-tip={`收起侧栏 (${shortcut('Ctrl+B', '⌘B')})`} aria-label="收起历史对话" onClick={close}>
        <ChatIcon name="panel"/>
      </button>
    </div>
    <div className="xl-side-nav">
      <button type="button" disabled={disabled} onClick={() => { stopSearch(); setArchived(false); changeChat(); }}>
        <ChatIcon name="new"/>新对话<kbd>{shortcut('Ctrl ⇧ O', '⇧⌘O')}</kbd>
      </button>
      {!searching && <button ref={searchButton} type="button" onClick={beginSearch}><ChatIcon name="search"/>搜索对话<kbd>{shortcut('Ctrl K', '⌘K')}</kbd></button>}
      {!searching && <button type="button" disabled={!chat.sessionId} aria-current={page === 'works' ? 'page' : undefined} onClick={() => openPage('works')}>
        <ChatIcon name="works"/>作品</button>}
    </div>
    {searching ? <Command className="xl-search-command" label="搜索历史对话" shouldFilter={false} loop vimBindings={false}>
      <div className="xl-search">
        <ChatIcon name="search"/>
        <Command.Input ref={field} placeholder="搜索标题和内容" aria-label="搜索对话" autoComplete="off" maxLength={100}
          value={query} onValueChange={setQuery}/>
        <button type="button" className="xl-tool" aria-label="退出搜索" onKeyDown={e => {
          if (e.key === 'Enter') e.stopPropagation();
        }} onClick={exitSearch}><Icon name="close"/></button>
      </div>
      <Command.List className="xl-search-command-list" label="对话搜索结果" aria-busy={loading}>
        {loading && <Command.Loading>正在搜索…</Command.Loading>}
        {!loading && empty && (normalized && result?.failed
          ? <Command.Item className="xl-command-topic" value="retry" onSelect={() => { setRetry(n => n + 1); field.current?.focus(); }}>
              <ChatIcon name="retry"/>重新搜索
            </Command.Item>
          : <Command.Empty>{nothing}</Command.Empty>)}
        {!loading && !empty && groups.map(([title, list]) => list.length > 0 && <Command.Group key={title} heading={title}>
          {list.map(item => <Command.Item key={item.id} value={item.id} keywords={[item.title]} disabled={disabled}
            className={'xl-command-topic' + (here === item.id ? ' is-current' : '')}
            data-xl-tip={item.title} aria-current={here === item.id} onSelect={() => {
              stopSearch(); setArchived(Boolean(item.archived)); changeChat(item.id);
            }}>
            <ChatIcon name={item.running ? 'terminal' : 'history'}/>
            <span>{item.title}</span>
            <TopicEnd item={item} chat={chat}/>
          </Command.Item>)}
        </Command.Group>)}
      </Command.List>
    </Command> : <div className="xl-history">
      {unknown && !api.lost
        ? <section><Waiting label={nothing} lines={8}/></section>
        : empty
        ? <div className="xl-empty-history" role="status">{nothing}</div>
        : groups.map(([title, list]) => list.length > 0 && <section key={title}>
            <h3>{title}</h3>
            {list.map(item => <div className={'xl-row' + (here === item.id ? ' is-current' : '')} key={item.id} data-xl-tip={item.title}>
              <button type="button" className="xl-topic" disabled={disabled} aria-current={here === item.id}
                onClick={() => changeChat(item.id)}><Renamed>{item.title}</Renamed></button>
              <TopicEnd item={item} chat={chat} day={title}/>
              <TopicActions item={item} api={api} edit={edit}/>
            </div>)}
          </section>)}
    </div>}
    <div className="xl-side-nav xl-side-foot">
      <button type="button" disabled={!chat.sessionId} aria-current={page === 'memories' ? 'page' : undefined} onClick={() => openPage('memories')}>
        <ChatIcon name="memory"/>记忆</button>
      {api.sharing && <button type="button" disabled={!chat.sessionId} aria-current={page === 'extensions' ? 'page' : undefined} onClick={() => openPage('extensions')}>
        <ChatIcon name="blocks"/>扩展</button>}
      <button type="button" aria-pressed={archived && !normalized} onClick={() => { stopSearch(); setArchived(!archived); }}>
        <ChatIcon name={archived ? 'history' : 'archive'}/>{archived ? '返回最近对话' : '已归档'}
      </button>
    </div>
  </aside>;
}
