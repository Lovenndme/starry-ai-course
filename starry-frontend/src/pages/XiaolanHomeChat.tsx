import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { Toaster, toast } from 'sonner';
import { useDropzone } from 'react-dropzone';
import { foxFaceUrl, Icon } from '../assets/icons';
import { ChatIcon, CopyButton, XiaolanReply } from '../components/XiaolanReply';
import { ExecutionDetails, FileResult } from '../components/XiaolanControls';
import { CompactNotice } from '../components/XiaolanTimeline';
import { ExecutionButton, XiaolanExecution } from '../components/XiaolanExecution';
import { executionView, subagentView, type ExecutionChoice } from '../lib/xiaolanExecution';
import { AgentsButton, XiaolanSubagents } from '../components/XiaolanSubagents';
import { TopicActions, TopicDialog, XiaolanSidebar, type Page } from '../components/XiaolanSidebar';
import { XiaolanSharing } from '../components/XiaolanSharing';
import { XiaolanMemories } from '../components/XiaolanMemories';
import { XiaolanWorks } from '../components/XiaolanWorks';
import { readUpload, uploadAccept, uploadLimit, XiaolanComposer } from '../components/XiaolanComposer';
import { XiaolanInspector } from '../components/XiaolanInspector';
import { picking, Said, XiaolanQuote } from '../components/XiaolanQuote';
import { CallOffer } from '../components/XiaolanNotify';
import { XiaolanTooltip } from '../components/XiaolanTooltip';
import { XiaolanResize } from '../components/XiaolanResize';
import { Glide, Linger, Renamed, Waiting } from '../components/XiaolanTransitions';
import { mediaUrl, type HistoryItem, type Media, type Message, type Upload, type Work } from '../lib/xiaolan';
import { arrange, columnsIn } from '../lib/xiaolanColumns';
import { groupFiles, versionName, withLive } from '../lib/xiaolanFiles';
import { commandKey, shortcut } from '../lib/xiaolanKeys';
import { arrived, blank, composerDraft, join, saveDraft, type Draft } from '../lib/xiaolanPending';
import { plainPoints } from '../lib/xiaolanPoint';
import { splitQuote, withQuote } from '../lib/xiaolanQuote';
import { keepFull, marked } from '../lib/xiaolanStep';
import { drafts, useXiaolan } from '../lib/useXiaolan';
import { openState, type News } from '../lib/xiaolanTopics';
import '../styles/xiaolan.css';
import '../styles/xiaolan-files.css';
import '../styles/xiaolan-point.css';
import '../styles/xiaolan-quote.css';
import '../styles/xiaolan-versions.css';

function reuse(file: Media): Upload {
  return { name: file.title, dataUrl: mediaUrl(file), mediaName: file.name, size: file.size,
    document: file.kind === 'attachment' || file.kind === 'file' };
}

/** Why these cannot join what is in the composer already. */
function tooMuch(there: Upload[], incoming: (File | Media)[]) {
  if ([...there, ...incoming].reduce((sum, file) => sum + (file.size || 0), 0) > uploadLimit) return '附件总大小不能超过 8 MB。';
}

function Artwork({ file, version, preview, edit }: { file: Media; version?: string; preview: () => void; edit: () => void }) {
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const src = mediaUrl(file);
  const video = file.kind === 'video';
  const upload = file.kind === 'upload';
  if (file.kind === 'file' || file.kind === 'attachment') {
    const card = <FileResult file={file} version={version} preview={preview}/>;
    return file.at ? <div className="xl-restored"><div>{card}</div></div> : card;
  }
  return <figure className={'xl-art' + (upload ? ' is-upload' : '')}
    style={video ? { '--xl-ratio': file.width / file.height } as CSSProperties : undefined}>
    {failed
      ? <button className="xl-media-error" onClick={() => { setFailed(false); setRevision(v => v + 1); }}>作品加载失败，点击重试</button>
      : video
        ? <video key={revision} crossOrigin="use-credentials" src={src} controls playsInline preload="metadata" style={{ aspectRatio: file.width + ' / ' + file.height }} aria-label={file.title} onError={() => setFailed(true)}/>
        : <button className="xl-image" aria-label={'放大' + file.title} onClick={preview}>
            <img key={revision} crossOrigin="use-credentials" src={src} width={file.width} height={file.height} loading="lazy" alt={file.title} onError={() => setFailed(true)}/>
            <Icon name="expand"/>
          </button>}
    {!upload && <figcaption>
      <span>{video ? file.title === '小蓝循环动画' ? 'MP4 循环短片' : 'MP4 动画' : file.kind === 'vector' ? '矢量插画 · PNG' : file.kind === 'gif' ? 'GIF 动图' : 'GPT 图片'}</span>
      {!video && file.kind !== 'gif' && <button className="xl-action" onClick={edit}>用这张图</button>}
      <a className="xl-action" href={src + '?download'} download><ChatIcon name="download"/>下载</a>
    </figcaption>}
  </figure>;
}

export { FileCover } from '../components/XiaolanCover';
const saidIn = (question: Message) => [question.text, ...(question.additions || []).map(a => a.text)];

export default function XiaolanHomeChat({ onClose, first, still, tell, change }: {
  onClose: () => void; /** The chat to open, otherwise the last one. */ first?: string;
  /** It was open before a refresh, so nothing in it enters again. */ still?: boolean;
  /** Hears how the chat on screen is doing. */ tell: (chat?: News) => void;
  /** Brings another chat on screen. */ change: Ref<(id: string) => void>;
}) {
  const api = useXiaolan(first);
  const { chat, visit, history, busy, connecting, lost, stopping, steering, approval, setError, select, send, steer, remove } = api;
  const pendingAction = stopping ? '正在停止' : approval && (approval.questions?.length ? '等待你回答' : '等待你确认');
  const [expanded, setExpanded] = useState(() => !!marked()?.full);
  const [columns, setColumns] = useState(() => columnsIn(window.innerWidth));
  const [planColumns, setPlanColumns] = useState(() => columnsIn(window.innerWidth, 'plan'));
  const narrow = columns === 1;
  // Whether the student keeps the sidebar open. It outlasts a window with no room for it.
  const [docked, setDocked] = useState(!narrow);
  const [drawer, setDrawer] = useState(false);
  const [searchTick, setSearchTick] = useState(0);
  const [edit, setEdit] = useState<{ item: HistoryItem; action: 'title' | 'delete' }>();
  // A page in the chat's place.
  const [page, setPage] = useState<Page>();
  // The work that is open there, in one of its versions.
  const [piece, setPiece] = useState<{ work: Work; file: Media }>();
  // It came along from there, and stays open while its chat arrives.
  const brought = useRef(false);
  const [inspector, setInspector] = useState<Media | 'list'>();
  const [executionChoice, setExecutionChoice] = useState<ExecutionChoice>();
  const agentDrafts = useRef(new Map<string, string>());
  const returnToPlan = useRef<HTMLElement | null>(null);
  const lastWork = useRef<Media | 'list'>('list');
  if (inspector) lastWork.current = inspector;
  const [reading, setReading] = useState(false);
  const [away, setAway] = useState(false);
  const [, redraw] = useReducer((v: number) => v + 1, 0);
  const field = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const bottom = useRef(true);
  const lastTop = useRef(0);
  const readingStep = useRef<Element | null>(null);
  const place = useRef<{ el: Element; top: number }>(undefined);
  const wasOutside = useRef(false);
  const { sessionId } = chat;
  const messages = useMemo(() => withLive(chat.messages, chat.live), [chat.messages, chat.live]);
  const welcome = !messages.length && chat.pending !== 'unknown';
  const tail = messages.at(-1);
  const state = openState(chat, tail?.status);
  useEffect(() => tell(state && { id: sessionId, title: chat.title, state, media: state === 'done' ? tail!.media : [] }), [tell, sessionId, chat.title, state]);
  // A work delivered once needs no number.
  const versions = useMemo(() => new Map(groupFiles(messages).filter(group => group.length > 1)
    .flatMap(group => group.map((file, i) => [file.name, versionName(group, i)] as const))), [messages]);
  const current = history.find(h => h.id === sessionId);
  const parent = chat.branch && history.find(h => h.id === chat.branch?.sessionId);
  const wanted = history.some(h => h.id !== sessionId && !h.archived && (h.waiting || h.unread));
  const draft = composerDraft(drafts, chat);
  // Let a sent message or a changed setting reach the gateway first.
  const switchingDisabled = reading || chat.pending === 'saving' || (busy && !chat?.requestId);
  const blocked = connecting || lost || !sessionId || !!chat?.archived;
  const disabled = blocked || busy || reading || !!chat?.queue?.length;
  // The work belongs to the chat. It steps aside with it.
  const work = page ? piece?.file : inspector;
  const execution = executionView(messages, narrow, executionChoice);
  const agentsPanel = !work && !page ? subagentView(messages, narrow, executionChoice) : undefined;
  const planPanel = !work && !page && !agentsPanel ? execution.panel : undefined;
  const progressPanel = agentsPanel || planPanel;
  const proposal = planPanel && messages[messages.indexOf(planPanel) - 2];
  const { overlay, sidebar, covered } = arrange({
    columns: progressPanel ? planColumns : columns, work: !!(work || progressPanel), docked, drawer,
  });
  const beside = sidebar && !overlay;
  const workButton = work ? '收起作品' : narrow ? '对话文件' : '显示作品';
  const canDrop = !reading && !blocked && !edit && !page && !covered && !inspector;
  const { rootRef: dialog, getRootProps, getInputProps, isDragActive, open } = useDropzone({
    noClick: true, noKeyboard: true, noDragEventsBubbling: true,
    // Keep drag and picker on one path. Only take individual files, never recurse into a dropped folder.
    getFilesFromEvent: async event => {
      if (Array.isArray(event)) return [];
      if ('dataTransfer' in event && event.dataTransfer) return Array.from(event.dataTransfer.files);
      if (!(event.target instanceof HTMLInputElement)) return [];
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      return files;
    },
    onDragOver: event => { if (!canDrop) event.dataTransfer.dropEffect = 'none'; },
    onDrop: (files, _, event) => {
      if (files.length && (canDrop || ('type' in event && event.type === 'change'))) void add(files);
    },
    onError: () => setError('文件读取失败，请重新选择。'),
  });

  useEffect(() => {
    // The reconnect banner and title/delete dialog own their persistent errors.
    if (lost) { toast.dismiss('xiaolan-error'); return; }
    if (!api.error || edit) return;
    toast.error(api.error, { id: 'xiaolan-error', duration: 5000 });
    setError('');
  }, [api.error, lost, edit, setError]);
  useEffect(() => () => { toast.dismiss('xiaolan-error'); }, [sessionId]);

  const focus = useCallback(() => requestAnimationFrame(() => {
    // While a question stands in for the composer, the keyboard belongs to it.
    const form = field.current?.form;
    (form?.hidden ? form.parentElement!.querySelector<HTMLElement>('.xl-approval') : field.current)?.focus({ preventScroll: true });
  }), []);
  // Ctrl+K is a one-time action. Don't replay it when the sidebar mounts again.
  useLayoutEffect(() => { if (!sidebar) setSearchTick(0); }, [sidebar]);
  // A drawer left open must not come back the next time room runs out.
  useLayoutEffect(() => { if (!overlay) setDrawer(false); }, [overlay]);
  /** What is being read: the thing just pressed, or else the first block that starts on screen. */
  function hold(node: Element, el?: Element) {
    const { top } = node.getBoundingClientRect(), y = (el: Element) => el.getBoundingClientRect().top - top;
    el ??= Array.from(node.querySelectorAll('.xl-content > *, .xl-markdown > *')).find(el => y(el) >= 0);
    place.current = el && { el, top: y(el) };
  }
  const jump = useCallback(() => {
    readingStep.current = null;
    bottom.current = true;
    setAway(false);
    const node = scroll.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
    lastTop.current = node.scrollTop;
  }, []);
  useLayoutEffect(() => {
    const el = dialog.current as HTMLDialogElement;
    const view = window.visualViewport;
    // The software keyboard may resize the visual viewport but not the page.
    const fit = () => {
      if (view && view.scale === 1 && view.height + 80 < window.innerHeight) {
        el.style.setProperty('--xl-keyboard-height', view.height + 'px');
        el.style.setProperty('--xl-keyboard-top', view.offsetTop + 'px');
        el.dataset.keyboard = 'open';
      } else delete el.dataset.keyboard;
    };
    el.showModal();
    if (still) for (const entrance of el.getAnimations({ subtree: true }))
      if (/^xl-(enter|up)$/.test((entrance as CSSAnimation).animationName)) entrance.finish();
    // Dragging the window should only rerender the transcript at a breakpoint.
    const observer = new ResizeObserver(() => {
      const width = el.clientWidth;
      setColumns(columnsIn(width));
      setPlanColumns(columnsIn(width, 'plan'));
    });
    observer.observe(el);
    fit();
    view?.addEventListener('resize', fit);
    view?.addEventListener('scroll', fit);
    return () => {
      observer.disconnect();
      view?.removeEventListener('resize', fit);
      view?.removeEventListener('scroll', fit);
      el.close();
    };
  }, [dialog]);
  useLayoutEffect(() => {
    if (!brought.current) { setInspector(undefined); lastWork.current = 'list'; }
    brought.current = false;
    jump();
    // Before the new composer is painted, so its focus ring never blinks.
    if (matchMedia('(pointer: fine)').matches) {
      field.current?.focus({ preventScroll: true });
      // Go on writing after the draft, not in front of it.
      field.current?.setSelectionRange(field.current.value.length, field.current.value.length);
    }
  }, [visit, jump]);
  useLayoutEffect(() => {
    const step = readingStep.current;
    if (step && (!step.isConnected || !step.matches('[aria-expanded=true]'))) {
      readingStep.current = null;
      const node = scroll.current;
      if (node && node.scrollHeight - node.scrollTop - node.clientHeight < 54) bottom.current = true;
    }
    if (bottom.current && !picking(scroll.current)) jump();
  }, [tail, jump, sessionId, expanded]);
  useEffect(() => {
    const node = scroll.current;
    if (!node?.firstElementChild) return;
    const observer = new ResizeObserver(() => {
      // From here on a new work slides in. What was there as the chat opened just stands there.
      node.dataset.open = '';
      // Words being picked must not slide away under the pointer.
      if (bottom.current && !picking(node)) jump();
      else {
        if (bottom.current) hold(node);
        // A column that changes its width wraps the text above anew. What is being read stays where it is.
        const { el, top } = place.current || {};
        if (el?.isConnected) node.scrollTop += el.getBoundingClientRect().top - node.getBoundingClientRect().top - top!;
        lastTop.current = node.scrollTop;
        const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 54;
        bottom.current = atEnd && !readingStep.current;
        setAway(!atEnd);
      }
    });
    observer.observe(node);
    observer.observe(node.firstElementChild);
    return () => { observer.disconnect(); delete node.dataset.open; };
  }, [sessionId, !!messages.length, jump]);

  // Drafts outlive closing the window, changing the chat or the page, and a refresh.
  function update(patch: Partial<Draft>) {
    if (patch.plan !== undefined && !patch.sent) {
      patch.exitedPlan = !patch.plan && tail?.runtime?.plan ? tail.id : undefined;
    }
    saveDraft(drafts, sessionId, patch);
    redraw();
  }
  const setSidebar = overlay ? setDrawer : setDocked;
  function openSidebar() { if (narrow) { setInspector(undefined); setPiece(undefined); } setSidebar(true); }
  function closeSidebar() { setSidebar(false); focus(); }
  function dismissPreview() {
    if (page) { setPiece(undefined); return; }
    setInspector(undefined);
    focus();
  }
  /** After that the student says what to change. Where the panel covers the chat, it makes room for that. */
  async function restore(file: Media, id = sessionId) {
    const item = await api.restore(file.name, id);
    if (!item) return;
    jump();
    if (narrow) { dismissPreview(); return; }
    focus();
    return item;
  }
  function openExecution(selected: string, team = false) {
    if (!tail) return;
    returnToPlan.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDrawer(false);
    setInspector(undefined);
    setExecutionChoice({ turn: tail.id, ...(team ? { agents: selected } : { selected }), narrow });
  }
  function hideExecution(focusTarget?: HTMLElement) {
    if (!tail) return;
    setExecutionChoice({ turn: tail.id, narrow });
    requestAnimationFrame(() => {
      const target = focusTarget ?? returnToPlan.current;
      (target?.isConnected ? target : dialog.current?.querySelector<HTMLElement>('.xl-top .xlp-show'))?.focus({ preventScroll: true });
      returnToPlan.current = null;
    });
  }
  function readProposal() {
    if (!proposal) return;
    const el = document.getElementById('xl-proposal-' + proposal.id);
    if (!el) return;
    // The chat is inert until the mobile drawer has been dismissed.
    if (narrow) hideExecution(el);
    else el.focus({ preventScroll: true });
    bottom.current = false;
    el.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  function search() { openSidebar(); setSearchTick(v => v + 1); }
  function openPage(next: Page) { setDrawer(false); setPiece(undefined); setPage(next); }
  function closePage() {
    setPage(undefined);
    if (matchMedia('(pointer: fine)').matches) focus();
  }
  function changeChat(id?: string, along?: Media) {
    if (switchingDisabled) return;
    setDrawer(false);
    if (along) setInspector(along);
    // The chat never left. It only comes back into view.
    if (page && id === sessionId) { closePage(); return; }
    setPage(undefined);
    if (!along) { setInspector(undefined); setPiece(undefined); }
    brought.current = !!along;
    // An empty chat already is a new one.
    const there = id || !welcome || lost ? select(id, !id, id ? undefined : chat?.permission, id ? undefined : chat?.profile) : undefined;
    // On a touch screen this would bring up the keyboard.
    if (matchMedia('(pointer: fine)').matches) focus();
    return there;
  }
  useImperativeHandle(change, () => id => { if (id !== sessionId || page) changeChat(id); });
  /** To the chat a work was made in. With `change` the work goes into the composer there, or an older version of it becomes the newest again.
   *  It stays open, unless it would cover the chat. */
  async function goHome({ work: { chat: id, versions }, file }: NonNullable<typeof piece>, change?: boolean) {
    const older = change && file.name !== versions.at(-1)!.name;
    const { uploads } = drafts.get(id) || blank;
    const added = change && !older && !uploads.some(item => item.mediaName === file.name);
    const problem = added && tooMuch(uploads, [file]);
    if (added && !problem) saveDraft(drafts, id, { uploads: [...uploads, reuse(file)] });
    const there = changeChat(id, narrow ? undefined : file);
    if (problem) setError(problem);
    if (change) focus();
    if (!older) return;
    await there;
    const item = await restore(file, id);
    if (item) setInspector(item);
  }
  async function submitEdit(item: HistoryItem, title?: string) {
    if (title !== undefined) {
      const ok = await api.organize(item.id, { title });
      if (ok) toast.success('对话标题已更新');
      return ok;
    }
    const deleted = await remove(item.id);
    if (deleted) {
      drafts.delete(item.id);
      toast.success('对话已删除');
    }
    return deleted;
  }
  async function add(files: FileList | File[] | Media) {
    if (!sessionId || reading || blocked) return;
    const incoming = files instanceof FileList ? Array.from(files) : Array.isArray(files) ? files : [files];
    const problem = tooMuch(draft.uploads, incoming);
    if (problem) { setError(problem); return; }
    if (incoming.some(file => !(file instanceof File) && draft.uploads.some(f => f.mediaName === file.name))) {
      setError('这份附件已在输入框里。'); return;
    }
    setReading(true);
    setError('');
    try {
      const all = await Promise.all(incoming.map(file => file instanceof File ? readUpload(file) : reuse(file)));
      update({ uploads: [...draft.uploads, ...all] });
      toast.dismiss('xiaolan-error');
      toast.success(incoming.length === 1 ? '附件已添加' : `已添加 ${incoming.length} 个附件`, { id: 'xiaolan-attachments' });
      focus();
      return true;
    } catch (e) { setError((e as Error).message); }
    finally { setReading(false); }
  }
  function compact(command = false) {
    if (disabled || !api.compact(draft.plan)) return;
    // A menu action can run while a user is drafting a message. Consume only
    // the slash command, leaving any files, quote and plan setting alone.
    if (command || draft.draft.trim().toLowerCase() === '/compact') update({ draft: '' });
    jump();
    focus();
  }
  async function fork(reply = tail, command = false) {
    if (!reply) { setError('先完成一轮对话，再从这里分叉。'); return; }
    if (blocked || switchingDisabled || reply.status === 'running' || reply.compaction?.status === 'running') return;
    const target = await api.fork(reply.id);
    if (!target) return;
    // Keep unsent text, files and quotes with the source chat.
    if ((command || draft.draft.trim().toLowerCase() === '/fork') && drafts.get(sessionId)?.draft === draft.draft) {
      update({ draft: '' });
    }
    setExecutionChoice(undefined);
    await changeChat(target);
  }
  function forkAction(reply: Message | undefined, question = false) {
    if (!reply || reply.pending || reply.status === 'running' || reply.compaction?.status === 'running' || chat.archived) return null;
    const copying = api.forking === reply.id;
    const label = copying ? '正在创建分支' : question ? '从这轮结束处分叉' : '从这里分叉到新对话';
    return <button type="button" className="xl-action xl-fork" disabled={blocked || switchingDisabled} aria-busy={copying}
      aria-label={label} data-xl-tip={label} onClick={() => void fork(reply)}>
      {copying ? <i className="xl-spinner"/> : <ChatIcon name="fork"/>}
    </button>;
  }
  function submit(enqueue = false) {
    if (blocked || reading || !sessionId || steering || stopping) return;
    const { draft: text, uploads, plan, quote } = draft;
    if (text.trim().toLowerCase() === '/compact') return compact(true);
    if (text.trim().toLowerCase() === '/fork') { void fork(tail, true); return; }
    if (!text.trim() && !uploads.length) return;
    const message = withQuote({ quote, draft: text.trim() });
    const accepted = () => {
      const latest = drafts.get(sessionId);
      if (latest) update({
        ...(latest.draft === text ? { draft: '' } : {}),
        ...(latest.quote === quote ? { quote: undefined } : {}),
        ...(latest.uploads === uploads ? { uploads: [] } : {}),
      });
      if (!enqueue) jump();
      focus();
    };
    if (busy) {
      if (!text.trim() || uploads.length || !chat?.requestId) return;
      if (enqueue) void api.queue(message, accepted);
      else if (chat.canSteer && !approval) void steer(message, accepted);
    } else if (!enqueue && !chat?.queue?.length) {
      const id = send(message, uploads, plan);
      if (!id) return;
      update({ draft: '', quote: undefined, uploads: [], sent: { id, draft: text, uploads, plan, quote } });
      jump();
      focus();
    }
  }
  function takeQuote(quote: string) {
    update({ quote });
    // At once, or a phone keeps its keyboard down.
    field.current?.focus({ preventScroll: true });
  }
  function reuseQuestion(question: Message, retry: boolean, plan: boolean) {
    // Sent once more as it was. In the composer only the words can be read.
    const { draft: text, quote } = join(...saidIn(question).map(said => ({ ...blank, ...splitQuote(retry ? said : plainPoints(said)) })));
    const uploads = question.media.map(reuse);
    if (retry) {
      if (disabled) return;
      jump();
      send(withQuote({ draft: text, quote }), uploads, draft.plan || plan);
    } else {
      if (draft.draft || draft.quote || draft.uploads.length) { setError('请先处理输入框里的草稿。'); return; }
      update({ draft: text, quote, uploads, plan: draft.plan || plan });
      focus();
    }
  }
  /** What was said at the work, until the gateway has it or turns it down. */
  const there = useRef<{ id: string; answer: (got: boolean) => void }>(undefined);
  useLayoutEffect(() => {
    const got = there.current && arrived(chat, there.current.id);
    if (got === undefined) return;
    there.current!.answer(got);
    there.current = undefined;
  }, [chat.messages]);
  /** Said right at the work. What is in the composer stays there. */
  async function sayThere(text: string) {
    if (busy) {
      let accepted = false;
      await api.queue(text, () => { accepted = true; });
      return accepted;
    }
    const id = send(text, [], draft.plan);
    if (!id) return false;
    jump();
    // Until the gateway has it, the words are kept there and not in the composer, where they would lose their place.
    return new Promise<boolean>(answer => { there.current = { id, answer }; });
  }
  function implement() {
    const id = !disabled && send('请按计划逐项实施，每完成一步就更新进度，最后交付结果。', [], false);
    if (!id) return;
    update({ plan: false, sent: { ...blank, id, plan: draft.plan } });
    jump();
    focus();
  }
  function dismiss() {
    if (edit) return;
    if (overlay && sidebar) closeSidebar();
    else if (work) dismissPreview();
    else if (page) closePage();
    else if (progressPanel) hideExecution();
    else onClose();
  }
  const tools = (face?: ReactNode) => <div className="xl-top-tools" inert={beside}><div>
    <button type="button" className="xl-tool" aria-label={wanted ? '历史对话，有新消息' : '历史对话'} data-wanted={wanted} data-xl-tip={`显示侧栏 (${shortcut('Ctrl+B', '⌘B')})`}
      onClick={openSidebar}><ChatIcon name="panel"/></button>
    <button type="button" className="xl-tool" aria-label="新对话" data-xl-tip={`新对话 (${shortcut('Ctrl+Shift+O', '⇧⌘O')})`}
      onClick={() => changeChat()} disabled={switchingDisabled}><ChatIcon name="new"/></button>
    {face}
  </div></div>;

  return <dialog {...getRootProps({ role: 'dialog' })} aria-label="小蓝自由对话" className={'xl-chat' + (expanded ? ' is-expanded' : '')}
    onCancel={e => {
      // File pickers also dispatch cancel when the user backs out.
      if (e.target !== e.currentTarget) return;
      e.preventDefault(); e.stopPropagation(); dismiss();
    }}
    onPointerDown={e => {
      const rect = e.currentTarget.getBoundingClientRect();
      wasOutside.current = e.target === e.currentTarget && (e.clientX < rect.left || e.clientX > rect.right ||
        e.clientY < rect.top || e.clientY > rect.bottom);
    }}
    // The window is up before the second click of a double-click, which must not close it again.
    onClick={e => { if (e.target === e.currentTarget && wasOutside.current && e.detail < 2) dismiss(); }}
    onKeyDown={e => {
      // Don't exit a lesson preview or control the game behind the modal.
      if (e.key === 'Escape' || e.code === 'Space' || e.code === 'ArrowUp') e.stopPropagation();
      if (edit || (progressPanel && narrow) || e.nativeEvent.isComposing || !commandKey(e) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        if (sidebar) closeSidebar(); else openSidebar();
      } else if (key === 'k') { e.preventDefault(); search(); }
      else if (key === 'o' && e.shiftKey) { e.preventDefault(); changeChat(); }
    }}>
    <input {...getInputProps({ 'aria-label': '选择附件', accept: uploadAccept })}/>
    <Linger>{sidebar && <>
      {overlay && <div className="xl-scrim" onClick={closeSidebar}/>}
      <XiaolanSidebar api={api} close={closeSidebar} edit={setEdit} page={page} openPage={openPage} searchTick={searchTick}
        overlay={overlay} disabled={switchingDisabled} changeChat={changeChat}/>
    </>}</Linger>
    <Glide welcome={welcome} covered={covered}>
      <header className="xl-top">
        {tools(welcome && <img src={foxFaceUrl} alt=""/>)}
        <h2 data-xl-tip={welcome ? undefined : chat?.title}>
          <Renamed key={chat.sessionId}>{!welcome ? chat.title : beside ? '新对话' : '小蓝'}</Renamed></h2>
        {current && <TopicActions key={current.id} item={current} api={api} edit={setEdit} header/>}
        {execution.current && planPanel !== execution.current && <ExecutionButton reply={execution.current}
          open={() => openExecution(execution.current!.id)}/>}
        {!!tail?.agents?.length && agentsPanel !== tail && <AgentsButton agents={tail.agents}
          open={() => openExecution(tail.id, true)}/>}
      </header>
      {!welcome && <div className="xl-body">
        {!messages.length ? !lost && <div className="xl-content"><Waiting label="正在打开对话" lines={6}/></div> : <div className="xl-scroll" ref={scroll} onClickCapture={event => {
          if (event.target instanceof Element) hold(event.currentTarget, event.target);
          // Expanding history must not jump past the command the user just opened.
          const trigger = event.target instanceof Element && event.target.closest('.xl-execution button[aria-expanded]');
          if (!trigger) return;
          const node = event.currentTarget;
          readingStep.current = trigger.matches('[aria-expanded=false]') ? trigger : null;
          bottom.current = false;
          requestAnimationFrame(() => {
            if (scroll.current !== node) return;
            const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < 54;
            bottom.current = atEnd && !readingStep.current;
            setAway(!atEnd);
          });
        }} onScroll={event => {
          const node = event.currentTarget;
          if (node.scrollTop !== lastTop.current) hold(node);
          // The box below can grow by more than this between two frames. Only going up leaves the end.
          const stays = bottom.current && node.scrollTop >= lastTop.current;
          lastTop.current = node.scrollTop;
          bottom.current = stays || node.scrollHeight - node.scrollTop - node.clientHeight < 54;
          if (bottom.current) readingStep.current = null;
          setAway(!bottom.current);
        }}>
          <div className="xl-content" key={sessionId}>
            {messages.map((m, i) => m.role === 'user'
              ? <article key={m.id} className="xl-user" aria-label="我" inert={m.pending}>
                  {m.media.length > 0 && <div className={'xl-user-files' + (m.media.length > 1 ? ' is-many' : '')}>
                    {m.media.map((file, k) => <Artwork file={file} key={k} preview={() => setInspector(file)} edit={() => void add(file)}/>)}
                  </div>}
                  {m.text && <Said text={m.text}/>}
                  {m.additions?.map(extra => <Said key={extra.id} text={extra.text} addition/>)}
                  <div className="xl-user-actions">
                    {m.text && <CopyButton value={saidIn(m).map(plainPoints).join('\n')} label="复制消息"/>}
                    <button type="button" className="xl-action" disabled={blocked || reading} data-xl-tip="放入输入框修改" aria-label="重用消息"
                      onClick={() => reuseQuestion(m, false, !!messages[i + 1]?.runtime?.plan)}><ChatIcon name="edit"/></button>
                    {forkAction(messages[i + 1], true)}
                  </div>
                </article>
              // The gateway names a reply only once it begins. Keyed by its question, it stays the same element.
              : <article key={'to ' + messages[i - 1]?.id} className="xl-reply" aria-label="小蓝的回复">
                  <ExecutionDetails message={m} onPreview={setInspector} liveTitle={m === tail && !pendingAction ? chat?.liveTitle : undefined}
                    onShowSteps={m !== tail && m.steps?.length ? () => openExecution(m.id) : undefined}
                    status={pendingAction || chat?.status ||
                    (m.text || m.proposal ? '正在回复' : undefined)}/>
                  {!!m.agents?.length && (m !== tail || narrow) && <AgentsButton agents={m.agents}
                    inline open={() => openExecution(m.id, true)}/>}
                  {m === tail && <CallOffer since={m.status === 'running' ? m.startedAt : undefined}/>}
                  {m.text && <XiaolanReply text={m.text} files={m.media} open={setInspector}/>}
                  {m.proposal && <section className="xl-proposal" id={'xl-proposal-' + m.id} tabIndex={-1} aria-label="计划">
                    <header><ChatIcon name="plan"/>计划<CopyButton value={m.proposal} label="复制计划"/></header>
                    <XiaolanReply text={m.proposal} files={m.media} open={setInspector}/>
                    {m === tail && m.status === 'completed' && <button className="xl-primary" type="button" disabled={disabled}
                      onClick={implement}>实施这个计划<Icon name="right"/></button>}
                  </section>}
                  {m.media.map(file => <Artwork file={file} version={versions.get(file.name)} key={file.name} preview={() => setInspector(file)} edit={() => void add(file)}/>)}
                  {m === tail && m.questions?.map((q, k) => <div key={k} className="xl-question">
                    <span>{q.title}</span>{q.options.map((option, j) => <button key={j} type="button" className="xl-question-option" disabled={blocked}
                      onClick={() => {
                        const text = [draft.draft, q.options.length && m.questions!.length > 1 ? q.title + ' ' + option : option].filter(Boolean).join('\n');
                        update({ draft: text });
                        focus();
                      }}><i aria-hidden="true">{j + 1}</i><span>{option}</span></button>)}
                  </div>)}
                  <div className="xl-after">
                    {m.note && <span role="status">{m.note}</span>}
                    {m.memorySaved && <button type="button" className="xl-action" onClick={() => openPage('memories')}>
                      <ChatIcon name="memory"/>已更新记忆</button>}
                    {m.text && m.status !== 'running' && <CopyButton value={m.text}/>}
                    {forkAction(m)}
                    {m === tail && (m.status === 'failed' || m.status === 'interrupted') && (m.draftFrom || m.media.some(f => f.draft)) &&
                      <button type="button" className="xl-action" disabled={disabled || draft.plan} onClick={() => {
                        jump();
                        send('请从中断处继续，先读取工作区已有草稿，按原要求完成。请用 Markdown 链接交付已完成的文件。', [], false, m.id);
                      }}><ChatIcon name="retry"/>继续完成</button>}
                    {(m.status === 'failed' || m.status === 'interrupted') && m.media.every(f => f.at) && !(m === tail && m.draftFrom) &&
                      <button type="button" className="xl-action" disabled={disabled}
                        onClick={() => reuseQuestion(messages[i - 1], true, !!m.runtime?.plan)}>
                        <ChatIcon name="retry"/>重新发送
                      </button>}
                  </div>
                  {m.compaction && <CompactNotice status={m.compaction.status} note={m.compaction.note}/>}
                  {chat.branch?.messageId === m.id && <div className="xl-fork-point">
                    <ChatIcon name="fork"/>从这里分叉
                    {chat.branch.limited && <span>仅恢复已留存的文件</span>}
                    {parent && <button type="button" className="xl-action" disabled={switchingDisabled}
                      data-xl-tip={parent.title} onClick={() => changeChat(parent.id)}>查看原对话<Icon name="right"/></button>}
                  </div>}
                </article>)}
          </div>
          <XiaolanQuote scroll={scroll} field={field} take={takeQuote}/>
        </div>}
        {away && <button className="xl-jump" type="button" aria-label="回到最新消息" onClick={jump}><ChatIcon name="arrowDown"/></button>}
      </div>}
      <XiaolanComposer key={visit} api={api} value={draft} update={update} add={add} reading={reading} open={open}
        submit={submit} compact={compact} fork={command => void fork(tail, command)}
        newChat={() => changeChat()} search={search} inspect={() => setInspector('list')} field={field} focus={focus}/>
      {page && <section className="xl-page" aria-label={{ works: '作品', extensions: '扩展', memories: '记忆' }[page]}>
        <header className="xl-top">
          {tools()}
          <button type="button" className="xl-action" data-wanted={!!approval} onClick={closePage}><Icon name="left"/>{approval ? '小蓝在等你' : '回到对话'}</button>
        </header>
        {page === 'works' ? <XiaolanWorks open={piece?.work} changes={history.map(row => row.id + row.running + row.title).join()} room={beside + '' + !!work}
          select={work => setPiece(work && { work, file: work.versions.find(file => file.name === piece?.file.name) || work.versions.at(-1)! })} start={() => changeChat()}/>
          : page === 'memories' ? <XiaolanMemories key={sessionId} sessionId={sessionId} changed={tail?.memorySaved ? tail.id : ''}/>
          : <XiaolanSharing sessionId={sessionId}/>}
      </section>}
    </Glide>
    <Linger>{agentsPanel && <XiaolanSubagents key={agentsPanel.id} agents={agentsPanel.agents!}
      sessionId={sessionId} narrow={narrow} history={agentsPanel !== tail} drafts={agentDrafts.current}
      request={agentsPanel === tail && agentsPanel.status === 'running' && !blocked ? chat.requestId : undefined}
      source={messages[messages.indexOf(agentsPanel) - 1]?.text} close={() => hideExecution()}
      retry={disabled || draft.plan || draft.draft || draft.quote || draft.uploads.length ? undefined : text => {
        setExecutionChoice({ turn: tail!.id, narrow });
        update({ draft: text });
        focus();
      }}/>}</Linger>
    <Linger>{planPanel && <XiaolanExecution reply={planPanel} narrow={narrow} history={planPanel !== tail}
      close={() => hideExecution()} showProposal={proposal?.proposal ? readProposal : undefined}/>}</Linger>
    <Linger>{work && <XiaolanInspector selection={work} select={page ? file => setPiece({ ...piece!, file: file as Media }) : setInspector}
      messages={piece && (page || chat.pending === 'unknown') ? [{ id: piece.work.chat, role: 'assistant', text: '', media: piece.work.versions }] : messages}
      home={page && piece && { disabled: switchingDisabled, visit: () => goHome(piece), goOn: () => goHome(piece, true) }}
      close={narrow ? dismissPreview : undefined} reuse={file => { if (narrow) dismissPreview(); void add(file); }}
      restore={blocked || busy ? undefined : restore}
      talk={page ? undefined : { ready: !blocked && !reading && !stopping && !steering, idle: !disabled, status: pendingAction || '小蓝正在改', say: sayThere,
        undo: to => { void api.restore(to.name).then(item => { if (item) setInspector(item); }); } }}/>}</Linger>
    {/* The window's own buttons. They stay in its corner, above whichever column reaches it. */}
    <div className="xl-corner" inert={covered}>
      {(!page || work) && <button type="button" className="xl-tool" aria-label={workButton} data-xl-tip={workButton}
        onClick={() => work ? dismissPreview() : setInspector(narrow ? 'list' : lastWork.current)}><ChatIcon name={narrow ? 'files' : 'panelRight'}/></button>}
      <button type="button" className="xl-tool xl-expand" aria-label={expanded ? '退出全屏' : '全屏'} data-xl-tip={expanded ? '退出全屏' : '全屏'}
        onClick={() => { setExpanded(!expanded); keepFull(!expanded); }}><Icon name={expanded ? 'collapse' : 'expand'}/></button>
      <button type="button" className="xl-tool" aria-label="关闭小蓝对话" data-xl-tip="关闭" onClick={onClose}><Icon name="close"/></button>
    </div>
    {edit && <TopicDialog target={edit} error={api.error} close={() => { if (!lost) setError(''); setEdit(undefined); }} submit={submitEdit}/>}
    {isDragActive && canDrop && <div className="xl-drop"><ChatIcon name="attach"/>松开添加附件</div>}
    <XiaolanResize/>
    <XiaolanTooltip dialog={dialog}/>
    <Toaster position="top-center" theme="system" closeButton visibleToasts={3} duration={3600}
      offset={58} mobileOffset={{ top: 54, left: 18, right: 18 }} style={{ position: 'absolute' }}
      containerAriaLabel="小蓝通知" toastOptions={{ className: 'xl-toast', closeButtonAriaLabel: '关闭通知', style: {
        background: 'var(--xl-popover)', color: 'var(--xl-ink)', border: '1px solid var(--xl-line)', borderRadius: 'var(--xl-r3)', boxShadow: 'var(--xl-shadow)',
      } }}/>
  </dialog>;
}
