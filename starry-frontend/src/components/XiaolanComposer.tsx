import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Icon } from '../assets/icons';
import type { useXiaolan } from '../lib/useXiaolan';
import type { Media, Upload } from '../lib/xiaolan';
import { fileSize, groupFiles } from '../lib/xiaolanFiles';
import { blank, join, type Draft } from '../lib/xiaolanPending';
import { plainPoints } from '../lib/xiaolanPoint';
import { splitQuote } from '../lib/xiaolanQuote';
import { canCall, isCalling } from '../lib/xiaolanNotify';
import { ChatIcon } from './XiaolanReply';
import { ApprovalBar, PermissionMenu, ProfileMenu, type Selector } from './XiaolanControls';
import { PendingImages } from './XiaolanImagePreview';
import { XiaolanMenu } from './XiaolanMenu';
import { Quoting } from './XiaolanQuote';
import { switchCalls } from './XiaolanNotify';
import { XiaolanStar } from './XiaolanStar';
import { Morph } from './XiaolanTransitions';

const extensions = 'html htm svg css js ts jsx tsx mjs cjs py java c cpp h go rs json xml yaml yml md txt csv tsv sql log pdf docx xlsx pptx zip png webp jpg jpeg gif mp4 wav mp3'
  .split(' ').map(s => '.' + s);
export const uploadAccept = extensions.join(',');
export const uploadLimit = 8 * 1024 * 1024;

export function readUpload(file: File): Promise<Upload> {
  return new Promise((resolve, reject) => {
    const image = ['image/png','image/jpeg','image/webp'].includes(file.type);
    if (!image && !extensions.some(ext => file.name.toLowerCase().endsWith(ext))) return reject(new Error('暂不支持此文件格式。'));
    if (!file.size || file.size > uploadLimit) return reject(new Error('请选择 8 MB 以内的非空文件。'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('文件读取失败，请重新选择。'));
    reader.onload = () => resolve({ dataUrl: String(reader.result), name: file.name, document: !image, size: file.size });
    reader.readAsDataURL(file);
  });
}

const commands = [
  { id: 'plan', label: '计划模式', icon: 'plan' },
  { id: 'compact', label: '压缩上下文', icon: 'compact' },
  { id: 'fork', label: '分叉到新对话', icon: 'fork' },
  { id: 'agents', label: '委派给子智能体', icon: 'agents' },
  { id: 'attach', label: '添加图片或文件', icon: 'attach' },
  { id: 'model', label: '模型', icon: 'settings' },
  { id: 'effort', label: '思考强度', icon: 'settings' },
  { id: 'permission', label: '权限模式', icon: 'shield' },
  { id: 'files', label: '对话文件', icon: 'files' },
  { id: 'search', label: '搜索对话', icon: 'search' },
  { id: 'new', label: '新对话', icon: 'new' },
  { id: 'notify', label: '做好了叫我', icon: 'bell' },
] as const;

const ideas = [[
  { icon: 'code', label: '做个网页', text: '帮我做一个可以交互的单文件网页，主题是' },
  { icon: 'picture', label: '画一张插画', text: '帮我画一张童话插画，一只蓝色小狐狸站在云朵上钓星星，夜空有流星划过。' },
  { icon: 'film', label: '做一段动画', text: '做一段 5 秒的动画短片，一架红色纸飞机飞过层层云朵，遇到了一道彩虹。' },
  { icon: 'story', label: '一起编故事', text: '我们一起编一个故事吧！写一个意想不到的开头，让我来选接下来发生什么。' },
], [
  { icon: 'code', label: '设计星图', text: '做一张能点击探索的夏夜星图，点亮星星能看到星座故事。请做成可以下载的单文件网页。' },
  { icon: 'picture', label: '画太空船', text: '画一艘小蓝的太空船，舷窗外是薄荷色的行星，驾驶舱里有一盆向日葵。用彩铅绘本的画风。' },
  { icon: 'film', label: '追一场流星雨', text: '做一段 6 秒的动画，夜空中几颗星星划过小山，山脚有蓝色的帐篷和一盏暖黄色的灯。' },
  { icon: 'story', label: '给未来写信', text: '陪我给十年后的自己写封信，先问我三个有趣的问题，一次问一个。' },
], [
  { icon: 'code', label: '做节奏游戏', text: '做一个能用键盘和触屏玩的原创节奏小游戏，用发光的彩色积木表现节拍，交付可离线打开的 HTML。' },
  { icon: 'picture', label: '设计新伙伴', text: '和我一起设计一位住在云朵上的小精灵。先给我三个性格不同的设定，等我选完再画。' },
  { icon: 'film', label: '让花朵绽放', text: '做一段 5 秒的春天动画，三朵花依次绽放，叶子轻轻摆动，一只蝴蝶从画面飞过。' },
  { icon: 'story', label: '共写侦探故事', text: '和我一起编侦探故事，学校图书馆里多出了一本会自己翻页的书。每一段都让我来决定下一步。' },
]] as const;

type Api = ReturnType<typeof useXiaolan>;
type ComposerProps = {
  api: Api; value: Draft; update: (value: Partial<Draft>) => void; field: RefObject<HTMLTextAreaElement | null>;
  add: (files: FileList | File[] | Media) => Promise<boolean | undefined>; reading: boolean; submit: (queue?: boolean) => void;
  newChat: () => void; search: () => void; inspect: () => void; focus: () => void; open: () => void;
  compact: (command?: boolean) => void;
  fork: (command?: boolean) => void;
};

const wordsOf = (text: string) => splitQuote(plainPoints(text)).draft;
function Queue({ api, pending, change }: { api: Api; pending: boolean; change: (id: string, text?: string) => void }) {
  const entries = api.chat?.queue;
  if (!entries?.length) return null;
  return <div className="xl-queue" aria-label="排队消息">
    <div><ChatIcon name="queue"/>{api.busy ? '排队中' : '队列已暂停'} · {entries.length}
      {!api.busy && <button type="button" className="xl-action" disabled={pending} onClick={api.resumeQueue}>继续队列</button>}
    </div>
    {entries.map((item, index) => <div key={item.id}>
      <span data-xl-tip={wordsOf(item.text)}>{wordsOf(item.text)}</span>
      <button type="button" className="xl-tool" disabled={pending} data-xl-tip="移回输入框" aria-label={'编辑第 ' + (index + 1) + ' 条排队消息'}
        onClick={() => change(item.id, item.text)}><ChatIcon name="edit"/></button>
      <button type="button" className="xl-tool" disabled={pending} data-xl-tip="移除" aria-label={'移除第 ' + (index + 1) + ' 条排队消息'}
        onClick={() => change(item.id)}><Icon name="close"/></button>
    </div>)}
  </div>;
}

export function XiaolanComposer({ api, value, update, field, add, reading, submit, newChat, search, inspect, focus, open, compact, fork }: ComposerProps) {
  const { chat, busy, connecting, lost, error, stopping, steering, approval, models, select } = api;
  const { draft, uploads, plan, quote } = value;
  const [menu, setMenu] = useState<Selector | 'add'>();
  const [dismissed, setDismissed] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [caret, setCaret] = useState(-1);
  const [composing, setComposing] = useState(false);
  const [typing, setTyping] = useState(false);
  const [editingQueue, setEditingQueue] = useState(false);
  const [preview, setPreview] = useState<Upload>();
  const [group, setGroup] = useState(0);
  const changeIdeas = useCallback(() => setGroup(i => (i + 1) % ideas.length), []);
  const plus = useRef<HTMLButtonElement>(null);
  const context = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const ideasId = useId();
  const sessionId = chat?.sessionId;
  const empty = !chat.messages.length && chat.pending !== 'unknown';
  const archived = Boolean(chat?.archived);
  const blocked = connecting || lost || !sessionId || archived || editingQueue;
  const paused = !busy && !!chat?.queue?.length;
  const lock = blocked || busy || reading || paused;
  const pendingText = !!draft.trim();
  const canSend = !lock && (pendingText || !!uploads.length);
  const reserved = ['/compact', '/fork'].includes(draft.trim().toLowerCase());
  const canQueue = !blocked && busy && chat?.requestId && !chat.compacting && !reserved && !stopping && !reading && !uploads.length && pendingText;
  const canSteer = !blocked && busy && chat?.canSteer && !reserved && !stopping && !approval && !reading && !uploads.length;
  // A question takes the place of the composer, but never in the middle of a sentence.
  const asked = typing ? undefined : approval;
  const suggest = !lock && !dismissed && !menu && !composing;
  const keyword = suggest && /^\/[\w-]*$/.test(draft) ? draft.slice(1).toLowerCase() : null;
  const matches = keyword !== null ? commands.filter(c => {
    if (c.id === 'permission' && plan && keyword !== c.id) return false;
    if (c.id === 'compact' && !chat.canCompact && keyword !== c.id) return false;
    if (c.id === 'fork' && empty) return false;
    if (c.id === 'agents' && (plan || busy)) return false;
    if ((c.id === 'model' || c.id === 'effort') && (!models.length || !chat?.profile)) return false;
    if (c.id === 'effort' && !models.some(m => m.model === chat?.profile?.model &&
      (m.provider || 'openai') === (chat?.profile?.provider || 'openai') && m.efforts.length)) return false;
    if (c.id === 'notify' && !canCall()) return false;
    // Keep the previous /profile command as an alias without adding a third selector.
    return c.id.startsWith(keyword) || (c.id === 'model' && keyword.startsWith('pr') && 'profile'.startsWith(keyword));
  }) : [];
  // Only offer media that this thread already owns. A partial newer output
  // should not hide its most recent completed version.
  const available = useMemo(() => {
    if (busy || !chat?.messages.length) return [];
    const remaining = uploadLimit - uploads.reduce((n, f) => n + (f.size || 0), 0);
    const titles = new Set<string>();
    const duplicates = new Set<string>();
    const files = groupFiles(chat.messages).flatMap(versions => {
      const file = versions.reverse().find(f => !f.draft);
      if (!file || file.kind === 'video' || file.kind === 'gif') return [];
      if (titles.has(file.title)) duplicates.add(file.title);
      titles.add(file.title);
      if ((file.size || 0) > remaining || uploads.some(f => f.mediaName === file.name)) return [];
      return [file];
    });
    // Keep the folder visible after a sibling is selected, both in search and
    // on the attachment chip. Reuse sends only the original media identifier.
    return files.map(file => file.kind === 'file' && file.relativePath && duplicates.has(file.title)
      ? { ...file, title: file.relativePath } : file);
  }, [chat?.messages, uploads, busy]);
  // Allow Chinese text directly before @, but leave e-mail addresses alone.
  const mention = suggest && available.length && caret > 0
    ? draft.slice(0, caret).match(/(?:^|[^\w.@＠%+-])[@＠]([^\s@＠]{0,160})$/u) : null;
  const references = mention ? available.filter(f => f.title.toLowerCase().includes(mention[1].toLowerCase())).slice(0, 40) : [];
  const count = matches.length || references.length;
  const chosen = Math.min(cursor, count - 1);
  const usage = chat.canCompact || busy ? chat.messages.at(-1)?.usage : undefined;
  const percent = usage && usage.window ? Math.min(100, Math.round(usage.used * 100 / usage.window)) : undefined;
  const contextLabel = percent === undefined ? '上下文' : '上下文已用 ' + percent + '%';
  const stopLabel = chat.compacting ? '停止压缩' : '停止生成';
  const measure = () => {
    const el = field.current;
    if (el) {
      const scrollTop = el.scrollTop;
      el.style.height = '0';
      el.style.height = Math.min(el.scrollHeight, 224) + 'px';
      if (scrollTop) el.scrollTop = scrollTop;
    }
  };
  useLayoutEffect(measure, [draft, field]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width !== el.clientWidth) { width = el.clientWidth; measure(); }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [field, archived]);
  useEffect(() => { if (lock) setMenu(undefined); }, [lock]);
  useEffect(() => {
    if (!typing || composing) return;
    const timer = setTimeout(() => setTyping(false), 1000);
    return () => clearTimeout(timer);
  }, [typing, composing, draft]);
  useLayoutEffect(() => {
    // The question took the focus along. Bring it back before the composer is painted.
    if (!asked && document.activeElement === document.body && matchMedia('(pointer: fine)').matches) field.current?.focus({ preventScroll: true });
  }, [asked, field]);
  useEffect(() => {
    if (lock || !chat?.profile || !models.length) return;
    const shortcut = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'm' || !e.ctrlKey || !e.shiftKey || e.altKey || e.isComposing) return;
      if (!field.current?.closest('dialog')?.contains(e.target as Node) || field.current?.closest('[inert]') ||
        (e.target as Element).closest('.xl-topic-dialog')) return;
      e.preventDefault();
      if (!e.repeat) setMenu(current => current === 'model' ? undefined : 'model');
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [lock, field, chat?.profile, models.length]);
  useEffect(() => {
    if (!count) return;
    const option = document.getElementById(listId + chosen);
    if (!option?.parentElement) return;
    const node = option.parentElement;
    if (option.offsetTop < node.scrollTop) node.scrollTop = option.offsetTop - 6;
    if (option.offsetTop + option.offsetHeight > node.clientHeight + node.scrollTop)
      node.scrollTop = option.offsetTop + option.offsetHeight - node.clientHeight + 6;
  }, [chosen, count, listId]);
  function insertMention() {
    setMenu(undefined);
    const pos = field.current?.selectionStart ?? draft.length;
    const trigger = pos && /[\w.@＠%+-]/.test(draft[pos - 1]) ? ' @' : '@';
    const next = pos + trigger.length;
    update({ draft: draft.slice(0, pos) + trigger + draft.slice(pos) });
    setDismissed(false);
    setCursor(0);
    setCaret(next);
    focus();
    requestAnimationFrame(() => field.current?.setSelectionRange(next, next));
  }
  async function choose(index: number) {
    if (matches[index]) { command(matches[index].id); return; }
    const file = references[index];
    if (!file || !mention) return;
    const start = caret - mention[1].length - 1;
    setDismissed(true);
    if (!await add(file) || field.current?.value !== draft) return;
    update({ draft: draft.slice(0, start) + draft.slice(caret) });
    requestAnimationFrame(() => field.current?.setSelectionRange(start, start));
  }
  const nameOf = (c: (typeof commands)[number]) =>
    c.id === 'permission' && plan ? '计划模式下只读' : c.id === 'plan' && plan ? '退出计划模式' : c.id === 'notify' && isCalling() ? '不用叫我了' : c.label;
  function command(id: (typeof commands)[number]['id']) {
    if (id === 'permission' && plan) return;
    setMenu(undefined);
    setDismissed(true);
    if (id === 'compact') return compact(true);
    if (id === 'fork') return fork(true);
    if (id === 'agents') {
      update({ draft: '请开两个子智能体并行处理以下任务，等它们完成后汇总结果。\n' });
      focus();
      return;
    }
    update({ draft: '', ...(id === 'plan' ? { plan: !plan } : {}) });
    if (id === 'new') newChat();
    else if (id === 'search') search();
    else if (id === 'files') inspect();
    else if (id === 'attach') open();
    else if (id === 'plan') focus();
    else if (id === 'notify') void switchCalls();
    else setMenu(id);
  }
  function combined(text: string) {
    const { draft: words, quote: about } = join(value, { ...blank, ...splitQuote(plainPoints(text)) });
    return { draft: words, quote: about };
  }
  function restore(text: string) {
    update(combined(text));
    focus();
  }
  async function changeQueue(id: string, text?: string) {
    if (blocked || steering || stopping) return;
    const result = text === undefined ? undefined : combined(text);
    const source = field.current;
    setEditingQueue(true);
    // The server may remove the item just before a thread switch detaches
    // its response. Save the text to this thread's draft before dispatch.
    if (result) update(result);
    try {
      const removed = await api.unqueue(id);
      if (source && field.current === source && result) {
        if (!removed && source.value === result.draft) update({ draft, quote });
        focus();
      }
    } finally { setEditingQueue(false); }
  }
  const menuProps = { active: menu, disabled: lock, toggle: setMenu };
  return <footer className="xl-footer">
    {empty && !archived && !lost && <XiaolanStar group={group} change={changeIdeas} ideasId={ideasId}/>}
    {empty && <h1 className="xl-greeting">今天想做点什么？</h1>}
    {error && lost && <div className="xl-alert" role="alert"><ChatIcon name="warning"/><span>{error}</span>
      <button type="button" onClick={() => { void select(sessionId, chat.pending === 'new'); focus(); }}>重新连接</button>
    </div>}
    {archived ? <div className="xl-archived">这段对话已归档
      <button type="button" className="xl-action" onClick={() => void api.organize(sessionId!, { archived: false })}>
        <ChatIcon name="restore"/>恢复对话</button></div> : <>
      <Queue api={api} pending={blocked || steering || stopping || !!asked} change={changeQueue}/>
      <Morph on={asked?.approvalId || quote}>
      {asked && <ApprovalBar key={asked.approvalId} item={asked} decide={api.decideApproval} stop={api.stop} stopping={stopping}/>}
      <form className="xl-form" hidden={!!asked} onSubmit={e => {
        e.preventDefault();
        if (blocked) return;
        if (count) void choose(chosen); else submit();
      }}>
        {uploads.length > 0 && <div className="xl-attachments" aria-label="待发送的附件">
          {uploads.map((file, index) => <div className={'xl-attachment' + (file.document ? '' : ' has-image')} key={index} data-xl-tip={file.name}>
            {file.document ? <><ChatIcon name="file"/><span>{file.name}</span></> :
              <button type="button" className="xl-thumbnail" aria-label={'查看待发送图片 ' + file.name} onClick={() => setPreview(file)}>
                <img crossOrigin="use-credentials" src={file.dataUrl} alt=""/>
              </button>}
            <button type="button" className="xl-tool" onClick={() => update({ uploads: uploads.filter((_, i) => i !== index) })}
              disabled={reading} aria-label={'移除附件 ' + file.name}><Icon name="close"/></button>
          </div>)}
        </div>}
        {plan && <button type="button" className="xl-plan-chip" disabled={lock} onClick={() => { update({ plan: false }); focus(); }} data-xl-tip="退出计划模式">
          <ChatIcon name="plan"/>计划模式<Icon name="close"/>
        </button>}
        {quote && <Quoting key={quote} quote={quote} drop={() => { update({ quote: undefined }); focus(); }}/>}
        <textarea ref={field} rows={1} value={draft} aria-label="输入消息"
          aria-controls={count ? listId : undefined} aria-activedescendant={count ? listId + chosen : undefined}
          aria-autocomplete="list"
          placeholder={uploads.length ? '想让小蓝怎样处理附件？' : canSteer ? '补充要求，或按 Tab 排到下一轮' : busy ? '可以先写下一条消息…' :
            quote ? '关于这一段，想说什么？' : plan ? '描述一下想要实现的目标…' : empty ? '给小蓝布置任务，或输入 / 查看命令' :
              available.length ? '补充要求，输入 @ 引用对话文件' : '补充要求或提出新问题'}
          readOnly={editingQueue}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onSelect={e => {
            const { selectionStart, selectionEnd } = e.currentTarget;
            setCaret(selectionStart === selectionEnd ? selectionStart : -1);
          }}
          onChange={e => {
            setTyping(true); setDismissed(false); setCursor(0); setCaret(e.currentTarget.selectionStart);
            update({ draft: e.target.value });
          }}
          onPaste={e => {
            if (e.clipboardData.files.length && !blocked && !reading) { e.preventDefault(); add(e.clipboardData.files); }
          }}
          onKeyDown={e => {
            if (composing || e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (count && ['ArrowDown','ArrowUp','Tab','Enter'].includes(e.key) && !e.shiftKey) {
              e.preventDefault();
              if (e.key === 'Enter' || e.key === 'Tab') void choose(chosen);
              else setCursor((chosen + (e.key === 'ArrowUp' ? -1 : 1) + count) % count);
              return;
            }
            if (e.key === 'Tab' && canQueue && !e.shiftKey) { e.preventDefault(); submit(true); return; }
            if (e.key === 'Enter' && !e.shiftKey && (matchMedia('(pointer: fine)').matches || e.metaKey || e.ctrlKey)) {
              e.preventDefault(); submit();
            }
          }}/>
        {count > 0 && <XiaolanMenu anchor={field} label={references.length ? '引用对话文件' : '快捷命令'}
          className={references.length ? 'xl-references' : 'xl-commands'} id={listId} passive close={() => setDismissed(true)}>
          {references.map((file, i) => {
            return <button type="button" id={listId + i} key={file.name} role="option" aria-selected={i === chosen}
              tabIndex={-1} data-xl-tip={file.title} onPointerDown={e => e.preventDefault()} onPointerMove={() => setCursor(i)}
              onClick={() => void choose(i)}>
              <ChatIcon name={file.kind === 'file' || file.kind === 'attachment' ? 'file' : 'picture'}/>
              <span>{file.title}</span><small>{fileSize(file.size)}</small>
            </button>;
          })}
          {matches.map((c, i) => <button type="button" id={listId + i} key={c.id} role="option" aria-label={nameOf(c) + ' /' + c.id} aria-selected={i === chosen} tabIndex={-1}
            disabled={c.id === 'permission' && plan}
            onPointerDown={e => e.preventDefault()} onPointerMove={() => setCursor(i)} onClick={() => command(c.id)}>
            <ChatIcon name={c.icon}/>{nameOf(c)}<code>/{c.id}</code>
          </button>)}
        </XiaolanMenu>}
        <div className="xl-controls">
          <button type="button" className="xl-tool xl-plus" ref={plus} disabled={blocked || reading}
            data-xl-tip="添加文件或切换模式" aria-label="添加" aria-haspopup="menu" aria-expanded={menu === 'add'}
            onClick={() => setMenu(menu === 'add' ? undefined : 'add')}>
            {reading ? <i className="xl-spinner"/> : <ChatIcon name="plus"/>}
          </button>
          {menu === 'add' && <XiaolanMenu anchor={plus} className="xl-add-menu" label="添加" close={() => setMenu(undefined)}>
            <button role="menuitem" type="button" onClick={() => { setMenu(undefined); open(); }}>
              <ChatIcon name="attach"/>添加图片或文件
            </button>
            {available.length > 0 && <button role="menuitem" type="button" onClick={insertMention}>
              <ChatIcon name="files"/>引用对话文件<kbd>@</kbd>
            </button>}
            <button role="menuitemcheckbox" type="button" aria-checked={plan} disabled={lock}
              onClick={() => { setMenu(undefined); update({ plan: !plan }); focus(); }}>
              <ChatIcon name="plan"/>计划模式{plan && <Icon name="tick"/>}
            </button>
            {!empty && <button role="menuitem" type="button" disabled={lock}
              onClick={() => { setMenu(undefined); fork(); }}>
              <ChatIcon name="fork"/>分叉到新对话<kbd>/fork</kbd>
            </button>}
            {chat.canCompact && <button role="menuitem" type="button" disabled={lock}
              onClick={() => { setMenu(undefined); compact(); }}>
              <ChatIcon name="compact"/>压缩上下文<kbd>/compact</kbd>
            </button>}
            <button role="menuitem" type="button" disabled={lock || !!draft}
              onClick={() => { setMenu(undefined); setDismissed(false); setCursor(0); update({ draft: '/' }); focus(); }}>
              <ChatIcon name="slash"/>快捷命令<kbd>/</kbd>
            </button>
          </XiaolanMenu>}
          <PermissionMenu {...menuProps} value={chat?.permission || 'full'} plan={plan}
            onSelect={permission => { void select(sessionId, false, permission); focus(); }}/>
          <div className="xl-fill"/>
          {(chat.canCompact || percent !== undefined) && <button type="button" ref={context} className="xl-tool xl-usage"
            data-xl-tip={contextLabel} aria-label={contextLabel} aria-haspopup="menu" aria-expanded={menu === 'context'}
            onClick={() => setMenu(menu === 'context' ? undefined : 'context')}>
            {percent === undefined ? <ChatIcon name="compact"/> : <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <circle cx="10" cy="10" r="7" fill="none" stroke="var(--xl-line)" strokeWidth="1.9"/>
              <circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" strokeWidth="1.9" pathLength="100"
                strokeDasharray={percent + ' 100'} transform="rotate(-90 10 10)"/>
            </svg>}
          </button>}
          {menu === 'context' && <XiaolanMenu anchor={context} label="上下文" align="end" className="xl-context-menu" close={() => setMenu(undefined)}>
            <div className="xl-menu-head"><span>{contextLabel}</span><span>接近上限时自动压缩</span></div>
            <button type="button" role="menuitem" disabled={lock || !chat.canCompact} onClick={() => { setMenu(undefined); compact(); }}>
              <ChatIcon name="compact"/>压缩上下文<kbd>/compact</kbd>
            </button>
          </XiaolanMenu>}
          {chat?.profile && <ProfileMenu {...menuProps} value={chat.profile} models={models}
            onSelect={profile => { void select(sessionId, false, undefined, profile); focus(); }}/>}
          {canQueue && <button type="button" className="xl-tool xl-queue-add" aria-label="加入队列" data-xl-tip="加入队列 (Tab)"
            disabled={steering} onClick={() => submit(true)}><ChatIcon name="queue"/></button>}
          {canSteer && pendingText && <button type="submit" className="xl-tool xl-steer" aria-label="补充要求" data-xl-tip="补充要求 (Enter)"
            disabled={steering}>{steering ? <i className="xl-spinner"/> : <ChatIcon name="steer"/>}</button>}
          {busy
            ? <button type="button" className="xl-send xl-stop" aria-label={stopLabel} data-xl-tip={stopLabel} disabled={stopping || !chat?.requestId}
                onClick={e => {
                  // The second click of a double-click on the button that was here before.
                  if (e.detail > 1) return;
                  // Disabling the focused stop button otherwise sends keyboard shortcuts to document.body.
                  if (matchMedia('(pointer: fine)').matches) field.current?.focus({ preventScroll: true });
                  void api.stop();
                }}>
                {stopping || !chat?.requestId ? <i className="xl-spinner" role="status" aria-label={stopping ? '正在停止' : '正在发送'}/> : <ChatIcon name="stop"/>}
              </button>
            : <button type="submit" className="xl-send" disabled={!canSend} aria-label={count ? '确认选择' : '发送'}
                data-xl-tip={count ? '确认选择' : '发送'}><Icon name={count ? 'tick' : 'up'}/></button>}
        </div>
      </form>
      </Morph>
      {preview && uploads.includes(preview) &&
        <PendingImages files={uploads.filter(f => !f.document)} first={preview} close={() => setPreview(undefined)}/>}
      {empty && !lost && <div className="xl-ideas" id={ideasId} aria-live="polite" aria-atomic="true">
        {ideas[group].filter(idea => api.video || idea.icon !== 'film').map(idea => <button type="button"
          key={idea.label} data-idea={idea.icon} data-xl-tip={idea.text}
          onClick={() => restore(idea.text)}><ChatIcon name={idea.icon}/>{idea.label}</button>)}
      </div>}
    </>}
  </footer>;
}
