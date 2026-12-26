import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { foxFaceUrl, foxUrl, Icon, Sparkle } from '../assets/icons';
import { ChatIcon, CopyButton, XiaolanReply } from '../components/XiaolanReply';
import { ApprovalBar, ExecutionDetails, FileResult, PermissionMenu, canPreview } from '../components/XiaolanControls';
import { mediaUrl, type Media, type Upload } from '../lib/xiaolan';
import { useXiaolan } from '../lib/useXiaolan';
import '../styles/xiaolan.css';

const ideas = [
  { icon: 'story', label: '一起编故事', text: '我们一起编一个故事吧！写一个意想不到的开头，让我来选接下来发生什么。' },
  { icon: 'picture', label: '画一张插画', text: '帮我画一张童话插画，一只蓝色小狐狸站在云朵上钓星星，夜空有流星划过。' },
  { icon: 'film', label: '做一段动画', text: '做一段 5 秒的动画短片，一架红色纸飞机飞过层层云朵，遇到了一道彩虹。' },
] as const;

function Dialog({ children, label, className, close, dropFiles }: {
  children: ReactNode; label: string; className: string; close: () => void; dropFiles?: (files: FileList) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const outside = useRef(false);
  const [dragging, setDragging] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    const view = window.visualViewport;
    // Mobile browsers can shrink the visual viewport instead of the CSS viewport
    // when the keyboard opens. Keep the composer above the keyboard in both cases.
    const fit = () => {
      if (view && view.scale === 1 && view.height + 80 < window.innerHeight) {
        el.style.setProperty('--xl-keyboard-height', view.height + 'px');
        el.style.setProperty('--xl-keyboard-top', view.offsetTop + 'px');
        el.dataset.keyboard = 'open';
      } else {
        delete el.dataset.keyboard;
      }
    };
    view?.addEventListener('resize', fit);
    view?.addEventListener('scroll', fit);
    el.showModal();
    fit();
    return () => {
      view?.removeEventListener('resize', fit);
      view?.removeEventListener('scroll', fit);
      el.close();
    };
  }, []);
  return <dialog ref={ref} aria-label={label} className={className}
    onDragOver={e => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = dropFiles ? 'copy' : 'none';
      setDragging(Boolean(dropFiles));
    }}
    onDragLeave={e => {
      if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false);
    }}
    onDrop={e => {
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      e.stopPropagation();
      setDragging(false);
      dropFiles?.(e.dataTransfer.files);
    }}
    onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
    onPointerDown={event => {
      const rect = event.currentTarget.getBoundingClientRect();
      outside.current = event.target === event.currentTarget && (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom);
    }}
    onClick={event => { if (event.target === event.currentTarget && outside.current) close(); }}>
    {children}
    {dragging && <div className="xl-drop"><ChatIcon name="attach" size={34}/>松开添加文件</div>}
  </dialog>;
}

const extensions = 'html htm svg css js ts jsx tsx mjs cjs py java c cpp h go rs json xml yaml yml md txt csv tsv sql log pdf docx xlsx pptx zip png webp jpg jpeg gif mp4 wav mp3'
  .split(' ').map(s => '.' + s);

function fileData(file: Blob, name: string): Promise<Upload> {
  return new Promise((resolve, reject) => {
    const image = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
    if (!image && !extensions.some(ext => name.toLowerCase().endsWith(ext))) return reject(new Error('暂不支持此文件格式。'));
    if (!file.size || file.size > 8388608) return reject(new Error('请选择 8 MB 以内的非空文件。'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('文件读取失败，请再选一次。'));
    reader.onload = () => resolve({ dataUrl: String(reader.result), name, document: !image });
    reader.readAsDataURL(file);
  });
}

function reuse(file: Media): Upload {
  return { name: file.title, dataUrl: mediaUrl(file), mediaName: file.name, document: file.kind === 'attachment' };
}

function Artwork({ file, preview, edit }: { file: Media; preview: () => void; edit: () => void }) {
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const src = mediaUrl(file);
  const video = file.kind === 'video';
  const upload = file.kind === 'upload';
  if (file.kind === 'file' || file.kind === 'attachment') return <FileResult file={file} preview={preview}/>;
  return <figure className={'xl-art' + (upload ? ' is-upload' : '')}
    style={video ? { '--xl-ratio': file.width / file.height } as CSSProperties : undefined}>
    {failed
      ? <button className="xl-media-error" onClick={() => { setFailed(false); setRevision(v => v + 1); }}>作品加载失败，点击重试</button>
      : video
        ? <video key={revision} crossOrigin="use-credentials" src={src} controls playsInline preload="metadata" style={{ aspectRatio: file.width + ' / ' + file.height }} aria-label={file.title} onError={() => setFailed(true)}/>
        : <button className="xl-image" aria-label={'放大' + file.title} onClick={preview}>
            <img key={revision} crossOrigin="use-credentials" src={src} width={file.width} height={file.height} loading="lazy" alt={file.title} onError={() => setFailed(true)}/>
            <Icon name="expand" size={17}/>
          </button>}
    {!upload && <figcaption>
      <span>{video ? file.title === '小蓝循环动画' ? 'MP4 循环短片' : 'MP4 动画' : file.kind === 'vector' ? '矢量插画 · PNG' : file.kind === 'gif' ? 'GIF 动图' : 'GPT 图片'}</span>
      {!video && file.kind !== 'gif' && <button className="xl-action" onClick={edit}>用这张图</button>}
      <a className="xl-action" href={src + '?download'} download><ChatIcon name="download" size={15}/>下载</a>
    </figcaption>}
  </figure>;
}

function Working({ status, startedAt }: { status: string; startedAt?: number }) {
  const [mounted] = useState(Date.now);
  const [now, setNow] = useState(Date.now);
  const seconds = Math.max(0, Math.floor((now - (startedAt || mounted)) / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <div className="xl-working" role="status">
    <i/><i/><i/>{status}{seconds >= 8 && <span aria-hidden="true">{seconds >= 60 && Math.floor(seconds / 60) + ' 分 '}{seconds % 60} 秒</span>}
  </div>;
}

export type XiaolanDraft = { draft: string; upload?: Upload };

export default function XiaolanHomeChat({ onClose, drafts }: {
  onClose: () => void; drafts: Map<string, XiaolanDraft>;
}) {
  const { chat, history, video, busy, connecting, error, lost, stopping, steering, approval, decideApproval, setError, select, send, stop, steer, remove } = useXiaolan();
  const [expanded, setExpanded] = useState(false);
  const [panel, setPanel] = useState(false);
  const [confirm, setConfirm] = useState<string>();
  const [preview, setPreview] = useState<Media>();
  const [draft, setDraft] = useState('');
  const [upload, setUpload] = useState<Upload>();
  const [reading, setReading] = useState(false);
  const [away, setAway] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const bottom = useRef(true);
  const historyClose = useRef<HTMLButtonElement>(null);
  const sessionId = chat?.sessionId;
  const messages = chat?.messages || [];
  const blocked = connecting || lost || !sessionId;
  const canSteer = busy && chat?.canSteer && !stopping && !upload && !reading && !approval;
  const tail = messages.at(-1);

  function focus() { requestAnimationFrame(() => field.current?.focus({ preventScroll: true })); }
  function jump() {
    bottom.current = true;
    setAway(false);
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }
  useLayoutEffect(() => {
    const saved = sessionId && drafts.get(sessionId);
    setDraft(saved ? saved.draft : '');
    setUpload(saved ? saved.upload : undefined);
    jump();
    if (sessionId && matchMedia('(pointer: fine)').matches) focus();
  }, [sessionId, drafts]);
  useLayoutEffect(() => {
    if (panel) historyClose.current?.focus();
  }, [panel]);
  useLayoutEffect(() => {
    if (field.current) {
      field.current.style.height = 'auto';
      field.current.style.height = Math.min(field.current.scrollHeight, 148) + 'px';
    }
  }, [draft, sessionId, expanded]);
  useLayoutEffect(() => {
    if (bottom.current) jump();
  }, [tail, chat?.status, error, sessionId, expanded, upload]);
  useEffect(() => {
    const node = scroll.current?.firstElementChild;
    if (!node) return;
    const observer = new ResizeObserver(() => { if (bottom.current) jump(); });
    observer.observe(node);
    return () => observer.disconnect();
  }, [sessionId]);

  function saveDraft() {
    if (sessionId) {
      if (draft || upload) drafts.set(sessionId, { draft, upload });
      else drafts.delete(sessionId);
    }
  }
  function close() { saveDraft(); onClose(); }
  function switchChat(id?: string) {
    saveDraft();
    setPanel(false);
    setConfirm(undefined);
    void select(id, !id, id ? undefined : chat?.permission);
    focus();
  }
  async function deleteChat(id: string) {
    setPanel(false);
    setConfirm(undefined);
    if (await remove(id)) drafts.delete(id);
    focus();
  }
  function submit(text = draft) {
    if (canSteer && text.trim()) {
      void steer(text, () => { setDraft(v => v === text ? '' : v); jump(); focus(); });
      return;
    }
    if (blocked || busy || reading || (!text.trim() && !upload)) return;
    jump();
    send(text, upload, () => {
      setDraft(value => value === text ? '' : value);
      setUpload(value => value === upload ? undefined : value);
      if (sessionId) drafts.delete(sessionId);
      focus();
    });
  }
  async function addFile(file: File | Media) {
    setReading(true);
    setError('');
    try {
      setUpload(await (file instanceof File ? fileData(file, file.name) : reuse(file)));
      focus();
    } catch (e) { setError((e as Error).message); }
    finally { setReading(false); }
  }
  function retry(index: number) {
    const question = messages[index - 1];
    if (!question || busy || blocked) return;
    const file = question.media[0] ? reuse(question.media[0]) : undefined;
    const text = [question.text, ...(question.additions || []).map(a => a.text)].join('\n');
    if (text.length > 8000) { setError('补充后的消息超过 8000 字，请精简后再发。'); return; }
    jump();
    send(text, file);
  }

  return <Dialog label="小蓝自由对话" className={'xl-chat' + (expanded ? ' is-expanded' : '')}
    dropFiles={reading || blocked || panel || preview ? undefined : files => {
      if (files.length !== 1) setError('每次可以添加一个附件。');
      else void addFile(files[0]);
    }}
    close={() => { if (panel) { setPanel(false); focus(); } else close(); }}>
    <header className="xl-top">
      <div className="xl-title"><img src={foxFaceUrl} alt=""/><h2>小蓝</h2></div>
      <button className="xl-new" onClick={() => switchChat()} disabled={connecting || reading || (busy && !chat?.requestId)} aria-label="新对话">
        <ChatIcon name="new" size={18}/><span>新对话</span>
      </button>
      <button className="xl-tool" aria-label="历史对话" title="历史对话" aria-expanded={panel} disabled={connecting || reading || (busy && !chat?.requestId)}
        onClick={() => { setPanel(!panel); setConfirm(undefined); }}><ChatIcon name="history"/></button>
      <button className="xl-tool xl-expand" aria-label={expanded ? '退出全屏' : '全屏'} title={expanded ? '退出全屏' : '全屏'}
        onClick={() => setExpanded(!expanded)}><Icon name={expanded ? 'collapse' : 'expand'}/></button>
      <button className="xl-tool" aria-label="关闭小蓝对话" title="关闭" onClick={close}><Icon name="close" size={21}/></button>
    </header>

    <div className="xl-body" inert={panel}>
      <div className="xl-scroll" ref={scroll} onScroll={event => {
        const node = event.currentTarget;
        bottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 64;
        setAway(!bottom.current);
      }}>
        <div className={'xl-content' + (!messages.length ? ' is-empty' : '')}>
          {!messages.length && <div className="xl-welcome">
            <div className="xl-sky" aria-hidden="true">
              <span/><span/><img src={foxUrl} alt=""/>
              <Sparkle className="xl-s1" color="#FFC342" size={23}/><Sparkle className="xl-s2" color="#53B1F9" size={15}/>
              <Sparkle className="xl-s3" color="#A297EF" size={20}/>
            </div>
            <h3>今天想聊点什么？</h3>
            {!error && <div className="xl-ideas">
              {ideas.filter(idea => video || idea.icon !== 'film').map(idea =>
                <button key={idea.icon} className={'is-' + idea.icon} disabled={blocked || busy || reading} onClick={() => {
                  if (draft || upload) {
                    if (draft.length + 1 + idea.text.length > 8000) { setError('消息请控制在 8000 字内。'); return; }
                    setDraft(v => v + (v ? '\n' : '') + idea.text); focus();
                  }
                  else submit(idea.text);
                }}><ChatIcon name={idea.icon}/>{idea.label}</button>)}
            </div>}
          </div>}

          {messages.map((m, i) => m.role === 'user'
            ? <article key={m.id} className="xl-user" aria-label="我">
                {m.media.map(file => <Artwork file={file} key={file.name} preview={() => setPreview(file)} edit={() => void addFile(file)}/>)}
                {m.text && <p className="xl-plain">{m.text}</p>}
                {m.additions?.map(extra => <p key={extra.id} className="xl-plain xl-addition">{extra.text}</p>)}
              </article>
            : <article key={m.id} className="xl-reply" aria-label="小蓝的回复">
                <img className="xl-face" src={foxFaceUrl} alt=""/>
                <div>
                  <ExecutionDetails message={m}/>
                  {m.media.map(file => <Artwork file={file} key={file.name} preview={() => setPreview(file)} edit={() => void addFile(file)}/>)}
                  {m.text && <XiaolanReply text={m.text} files={m.media} open={setPreview}/>}
                  {m.status === 'running' && busy && !approval && (stopping || chat?.status || !m.text)
                    ? <Working startedAt={m.startedAt} status={stopping ? '正在停止' : chat?.status || '正在思考'}/> : null}
                  <div className="xl-after">
                    {m.note && <span>{m.note}</span>}
                    {m.text && m.status !== 'running' && <CopyButton value={m.text}/>}
                    {m === tail && m.status === 'failed' && m.media.some(f => f.draft) &&
                      <button className="xl-action" onClick={() => {
                        jump();
                        send('请从上一轮中断处继续，先读取工作区已有草稿，再按原要求完成并交付文件。');
                      }} disabled={busy || reading || blocked}>
                        <ChatIcon name="retry" size={15}/>继续完成
                      </button>}
                    {(m.status === 'failed' || m.status === 'interrupted') && !m.media.length &&
                      <button className="xl-action" onClick={() => void retry(i)} disabled={busy || reading || blocked}>
                        <ChatIcon name="retry" size={15}/>重新发送
                      </button>}
                  </div>
                </div>
              </article>)}
          {busy && !chat?.requestId && <Working status="正在发送"/>}
        </div>
      </div>
      {away && <button className="xl-jump" aria-label="回到最新消息" onClick={jump}><Icon name="down"/></button>}
    </div>

    <footer className="xl-footer" inert={panel}>
      {error && <div className="xl-alert" role="alert"><span>{error}</span>
        {lost ? <button onClick={() => void select(sessionId)}>重新连接</button> :
          <button aria-label="关闭错误提示" onClick={() => setError('')}><Icon name="close" size={14}/></button>}
      </div>}
      {approval && <ApprovalBar key={approval.approvalId} item={approval} decide={decideApproval}/>}
      <form className="xl-form" onSubmit={e => { e.preventDefault(); submit(); }}>
        {upload && <div className="xl-attachment">{upload.document ? <ChatIcon name="file" size={22}/> : <img crossOrigin="use-credentials" src={upload.dataUrl} alt="待发送的图片"/>}<span>{upload.name}</span>
          <button type="button" className="xl-tool" onClick={() => setUpload(undefined)} aria-label={upload.document ? '移除文件' : '移除图片'}><Icon name="close" size={15}/></button>
        </div>}
        <textarea ref={field} rows={1} value={draft} maxLength={8000} placeholder={upload ? upload.document ? '想让小蓝怎样处理文件？' : '你想了解或修改这张图的哪里？' : canSteer ? '还可以补充要求…' : busy ? '可以先写下一条消息…' : '和小蓝说点什么…'} aria-label="输入消息"
          readOnly={connecting || !sessionId} onChange={e => setDraft(e.target.value)} onPaste={e => {
            const file = e.clipboardData.files[0];
            if (file && !blocked && !reading) { e.preventDefault(); void addFile(file); }
          }} onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229 &&
                (matchMedia('(pointer: fine)').matches || e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}/>
        <div className="xl-controls">
          <input type="file" ref={input} hidden accept={extensions.join(',')}
            onChange={e => { const f = e.target.files?.[0]; if (f) void addFile(f); e.target.value = ''; }}/>
          <button type="button" className="xl-attach" disabled={blocked || reading} onClick={() => input.current?.click()}
            title="添加图片或文件，也可以粘贴或拖入" aria-label="添加图片或文件"><ChatIcon name="attach"/>{reading ? '读取中' : upload ? '更换' : '附件'}</button>
          <PermissionMenu value={chat?.permission || 'full'} disabled={blocked || busy || reading}
            onSelect={permission => void select(chat?.sessionId, false, permission)}/>
          {draft.length >= 7500 && <span className="xl-limit">{draft.length} / 8000</span>}
          {canSteer && draft.trim() && <button type="submit" className="xl-steer" disabled={steering}>{steering ? '补充中' : '补充要求'}</button>}
          {busy
            ? <button type="button" className="xl-send xl-stop" aria-label="停止生成" title="停止生成" disabled={stopping || !chat?.requestId} onClick={() => void stop()}><ChatIcon name="stop" size={23}/></button>
            : <button type="submit" className="xl-send" disabled={blocked || reading || (!draft.trim() && !upload)} aria-label="发送" title="发送"><Icon name="up" size={20} strokeWidth={2.4}/></button>}
        </div>
      </form>
    </footer>

    {panel && <div className="xl-history-shade" onClick={e => { if (e.target === e.currentTarget) setPanel(false); }}>
      <aside className="xl-history" aria-label="历史对话">
        <div><h3>历史对话</h3><button ref={historyClose} className="xl-tool" onClick={() => { setPanel(false); focus(); }} aria-label="收起历史对话"><Icon name="close"/></button></div>
        {!history.length && <p>还没有聊过的话题</p>}
        {history.map(h => <div className={'xl-row' + (sessionId === h.id ? ' is-current' : '')} key={h.id}>
          {confirm === h.id
            ? <><span>删除这段对话和作品？</span>
                <button className="xl-danger" onClick={() => void deleteChat(h.id)}>删除</button>
                <button onClick={() => setConfirm(undefined)}>取消</button></>
            : <><button className="xl-topic" title={h.title} onClick={() => switchChat(h.id)}>{h.title}</button>
                <button className="xl-tool" title="删除对话" aria-label={'删除对话 ' + h.title}
                  disabled={busy && h.id === sessionId} onClick={() => setConfirm(h.id)}><ChatIcon name="trash" size={16}/></button></>}
        </div>)}
      </aside>
    </div>}

    {preview && canPreview(preview) ? <Dialog className="xl-preview xl-html-view" label="预览网页" close={() => setPreview(undefined)}>
      <div><b>{preview.title}</b>
        <a className="xl-action" href={mediaUrl(preview) + '?download'} download={preview.title}><ChatIcon name="download"/>下载</a>
        <button className="xl-tool" aria-label="关闭预览" onClick={() => setPreview(undefined)}><Icon name="close"/></button>
      </div>
      <iframe title={preview.title} sandbox="allow-scripts" referrerPolicy="no-referrer" src={mediaUrl(preview)}/>
    </Dialog> : preview && <Dialog className="xl-preview" label="查看图片" close={() => setPreview(undefined)}>
      <img crossOrigin="use-credentials" src={mediaUrl(preview)} alt={preview.title}/>
      <div><a className="xl-action" href={mediaUrl(preview) + '?download'} download><ChatIcon name="download"/>下载图片</a>
        <button className="xl-tool" aria-label="关闭图片" onClick={() => setPreview(undefined)}><Icon name="close"/></button></div>
    </Dialog>}
  </Dialog>;
}
