import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { Icon } from '../assets/icons';
import { mediaUrl, type Media, type Message } from '../lib/xiaolan';
import { canInspect, canRender, compareText, fileSize, firstOf, groupFiles, isHtml, isText, tablePreview } from '../lib/xiaolanFiles';
import { FileCover } from './XiaolanCover';
import { LivePage } from './XiaolanLivePage';
import { XiaolanMenu } from './XiaolanMenu';
import type { Pointing } from './XiaolanPoint';
import { ChatIcon, CopyButton, XiaolanReply } from './XiaolanReply';
import { OlderVersion, VersionMenu } from './XiaolanVersions';

interface InspectorProps {
  messages: Message[];
  selection: Media | 'list';
  select: (item: Media | 'list') => void;
  /** Only where the panel covers the whole window. Beside the chat, the window's own button puts it away. */
  close?: () => void;
  reuse: (file: Media) => void;
  /** Makes an older version the newest again. Answers with it if the panel is to go on showing it. */
  restore?: (file: Media) => Promise<Media | undefined>;
  /** Says something right at the work, and takes back what came of it. */
  talk?: Pick<Pointing, 'say' | 'idle'> & { ready: boolean; status: string; undo: (to: Media) => void };
  /** Opened outside its chat. Instead of what else is in there, the ways back to it. */
  home?: { disabled: boolean; visit: () => void; goOn: () => void };
}
type Tab = 'preview' | 'source' | 'diff';
const types: Record<string, string> = {
  png: 'image/png', gif: 'image/gif', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  svg: 'image/svg+xml', mp4: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav',
};
const maxText = 1024 * 1024;
const clamp = (n: number) => Math.min(62, Math.max(32, n));
const canReuse = (file: Media) => !file.draft && !file.live && file.kind !== 'gif' && file.kind !== 'video' && (file.size || 0) <= 8388608;

function Download({ file }: { file: Media }) {
  if (file.live) return null;
  return <a className="xl-tool" download={file.title} href={mediaUrl(file) + '?download'} data-xl-tip="下载" aria-label={'下载 ' + file.title}>
    <ChatIcon name="download"/>
  </a>;
}

type Action = undefined | false | { icon: 'plus' | 'retry' | 'widen'; label: string; run: () => void };

function MoreActions({ actions }: { actions: Action[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return <>
    <button type="button" className="xl-tool" ref={ref} aria-haspopup="menu" aria-expanded={open} aria-label="作品操作" data-xl-tip="作品操作"
      onClick={() => setOpen(!open)}><ChatIcon name="more"/></button>
    {open && <XiaolanMenu anchor={ref} label="作品操作" align="end" prefer="down" className="xl-topic-menu" close={() => setOpen(false)}>
      {actions.map(action => action && <button key={action.label} role="menuitem" type="button"
        onClick={() => { setOpen(false); ref.current?.focus({ preventScroll: true }); action.run(); }}><ChatIcon name={action.icon}/>{action.label}</button>)}
    </XiaolanMenu>}
  </>;
}

function FileList({ groups, select, reuse }: Pick<InspectorProps, 'select' | 'reuse'> & { groups: Media[][] }) {
  const counts = new Map<string, number>();
  for (const group of groups) counts.set(group[0].title, (counts.get(group[0].title) || 0) + 1);
  if (!groups.length) return <div className="xlf-notice"><ChatIcon name="files"/>这段对话还没有文件</div>;
  return <div className="xlf-list">
    {['小蓝生成', '我的附件'].map((label, i) => {
      const rows = groups.filter(g => ['attachment','upload'].includes(g[0].kind) === Boolean(i));
      return rows.length ? <section key={label}>
        <h3>{label}</h3>
        {rows.map(versions => {
          const last = versions.at(-1)!;
          const done = versions.filter(v => !v.live).length;
          const label = (counts.get(last.title) || 0) > 1 && last.relativePath ? last.relativePath : last.title;
          return <div className="xlf-row" key={last.name}>
            <button type="button" disabled={!canInspect(last)} className="xlf-open"
              aria-label={'查看 ' + label} onClick={() => select(last)}>
              <FileCover file={last}/>
              <span><strong data-xl-tip={label}>{label}</strong>
                <small>{[last.live ? '正在做' : last.draft && '未完成草稿', done > 1 && done + ' 个版本',
                  fileSize(last.size) || (last.width && last.height && last.width + ' × ' + last.height)].filter(Boolean).join(' · ')}</small></span>
            </button>
            {canReuse(last) && <button type="button" className="xl-tool" data-xl-tip="添加到输入框" aria-label={'引用 ' + last.title}
              onClick={() => reuse(last)}><ChatIcon name="plus"/></button>}
            <Download file={last}/>
          </div>;
        })}
      </section> : null;
    })}
  </div>;
}

function TextView({ text, before }: { text: string; before?: string }) {
  const [wrap, setWrap] = useState(false);
  const diff = useMemo(() => before === undefined ? undefined : compareText(before, text), [before, text]);
  const lines = useMemo(() => text.split(/\r?\n/), [text]);
  const first = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!first.current) return;
    const pre = first.current.parentElement!;
    pre.scrollTop = Math.max(0, first.current.offsetTop - 70);
    // Only as it opens. A file still being made changes while it is read.
  }, []);
  if (diff === null) return <div className="xlf-notice">改动较多，请切换版本查看源文件。</div>;
  if (diff && !diff.added && !diff.removed) return <div className="xlf-notice">与上个版本的文字内容相同</div>;
  const firstChange = diff?.lines.findIndex(l => l.type !== 'same');
  return <div className="xlf-text">
    <div className="xlf-text-actions">
      {diff ? <span className="xlf-counts"><b>+{diff.added}</b> <b>−{diff.removed}</b></span> : <span>{lines.length} 行</span>}
      <button type="button" className="xl-tool" data-xl-tip="自动换行" aria-label="自动换行" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
        <ChatIcon name="wrap"/>
      </button>
      <CopyButton value={text} label="复制文件内容"/>
    </div>
    <pre tabIndex={0} className={wrap ? 'is-wrap' : ''} aria-label={diff ? '版本差异' : '源文件'}>
      {diff ? diff.lines.map((l, i) =>
        <span className={'xlf-line is-' + l.type} key={i} ref={i === firstChange ? first : undefined}>
          <i aria-hidden="true">{l.left}</i><i aria-hidden="true">{l.right}</i>
          <b aria-hidden="true">{l.type === 'add' ? '+' : l.type === 'remove' ? '−' : ' '}</b><code>{l.text || ' '}</code>
        </span>) : lines.length > 4000 ? text : lines.map((line, i) =>
          <span className="xlf-line" key={i}><i aria-hidden="true">{i+1}</i><code>{line || ' '}</code></span>)}
    </pre>
  </div>;
}

function TableView({ text, delimiter }: { text: string; delimiter: string }) {
  const { header, columns, data, limited } = useMemo(() => {
    const { rows, limited } = tablePreview(text, delimiter);
    const [header = [], ...data] = rows;
    // A header can be empty, repeated, or narrower than the data below it.
    const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
    const columns = Array.from({ length: width }, (_, i) => ({
      id: String(i), header: header[i] ?? '', accessorFn: (row: string[]) => row[i],
    }));
    return { header, columns, data, limited };
  }, [text, delimiter]);
  const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel() });
  return <div className="xlf-table" tabIndex={0}>
    {limited && <p>仅显示前 201 行、25 列，完整内容见源文件。</p>}
    <table aria-label="表格预览">
      <thead>{table.getHeaderGroups().map(group => <tr key={group.id}>
        {group.headers.slice(0, header.length).map(col =>
          <th key={col.id} scope="col">{flexRender(col.column.columnDef.header, col.getContext())}</th>)}
      </tr>)}</thead>
      <tbody>{table.getRowModel().rows.map(row => <tr key={row.id}>
        {row.getVisibleCells().slice(0, row.original.length).map(cell =>
          <td key={cell.id}>{cell.getValue<string>()}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

function Viewer({ file, previous, tab, files, select, pointing }: {
  file: Media; previous?: Media; tab: Tab; files: Media[]; select: InspectorProps['select']; pointing?: Pointing;
}) {
  const [error, setError] = useState('');
  const [source, setSource] = useState<{ text: string; before?: string }>();
  const [blob, setBlob] = useState('');
  const [retry, setRetry] = useState(0);
  const preview = tab === 'preview' && canRender(file);
  const html = preview && isHtml(file);
  const original = !['file', 'attachment'].includes(file.kind);
  const ext = file.title.split('.').at(-1)?.toLowerCase() || '';
  const asBlob = preview && !original && !!types[ext];
  const tooLarge = !asBlob && !html && !original &&
    ((file.size || 0) > maxText || (tab === 'diff' && (previous?.size || 0) > maxText));
  /** One viewer shows all versions. Nothing of one that failed may stand in the way of the next. */
  const fail = (text: string) => { setError(text); setBlob(''); setSource(undefined); };
  useEffect(() => {
    setError('');
    if (tooLarge || html || original || !canInspect(file)) return;
    const ctrl = new AbortController();
    async function load(item: Media) {
      const response = await fetch(mediaUrl(item) + '?download', {
        credentials: 'include', signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(20000)]),
      });
      if (!response.ok) throw Error('file_unavailable');
      return response;
    }
    async function read() {
      if (asBlob) {
        const bytes = await (await load(file)).arrayBuffer();
        if (!ctrl.signal.aborted) setBlob(URL.createObjectURL(new Blob([bytes], { type: types[ext] })));
      } else {
        const [text, before] = await Promise.all([load(file).then(r => r.text()),
          tab === 'diff' && previous ? load(previous).then(r => r.text()) : undefined]);
        if (!ctrl.signal.aborted) setSource({ text, before });
      }
    }
    read().catch(() => { if (!ctrl.signal.aborted && !file.live) fail('未能读取这个文件'); });
    return () => ctrl.abort();
  }, [asBlob, ext, file.url, html, original, previous, retry, tab, tooLarge]);
  // Not before the next one is there: until then this one is on show.
  useEffect(() => () => URL.revokeObjectURL(blob), [blob]);
  if (file.url && !canInspect(file)) return <div className="xlf-notice">这个文件要下载以后才能打开。<Download file={file}/></div>;
  if (tooLarge) return <div className="xlf-notice">{file.live ? '源文件超过 1 MB，做好以后可以下载查看。' : '源文件超过 1 MB，请下载查看。'}<Download file={file}/></div>;
  if (error) return <div role="alert" className="xlf-notice">{error}
    <button className="xl-action" type="button" onClick={() => { setError(''); setRetry(n => n + 1); }}>重试</button>
  </div>;
  // Only gateway-produced HTML is executable. Never place arbitrary file
  // contents in srcDoc or use a same-origin frame, including for uploaded HTML.
  if (html) return <LivePage file={file} pointing={pointing}/>;
  if (original || blob) {
    const src = blob || mediaUrl(file);
    const mime = original ? file.mime : types[ext];
    const common = { src, crossOrigin: blob ? undefined : 'use-credentials' as const, onError: () => fail('此文件无法预览') };
    return <div className="xlf-visual">
      {mime.startsWith('video/') ? <video {...common} controls playsInline aria-label={file.title}/> :
        mime.startsWith('audio/') ? <audio {...common} controls aria-label={file.title}/> :
        <img {...common} alt={file.title}/>}
    </div>;
  }
  if (!source) return <span className="xlf-notice" role="status">正在读取文件…</span>;
  if (preview && ext === 'md' && source.text.length <= 100000) return <div className="xlf-markdown">
    <XiaolanReply text={source.text} files={files} open={select}/>
  </div>;
  if (preview && (ext === 'csv' || ext === 'tsv')) return <TableView text={source.text} delimiter={ext === 'csv' ? ',' : '\t'}/>;
  return <TextView {...source}/>;
}

export function XiaolanInspector({ messages, selection, select, close, reuse, restore, talk, home }: InspectorProps) {
  const [expanded, setExpanded] = useState(false);
  // In percent of the window. Until the student drags the edge, the style sheet decides.
  const [width, setWidth] = useState<number>();
  const [view, setView] = useState<{ name: string; tab: Tab }>();
  const [refresh, setRefresh] = useState(0);
  const [pointing, setPointing] = useState(false);
  const pane = useRef<HTMLElement>(null);
  const groups = useMemo(() => groupFiles(messages), [messages]);
  const picked = selection === 'list' ? undefined : selection;
  // A work still being made changes while it is open, and can be gone.
  const file = picked?.live ? groups.flat().find(f => f.name === picked.name) : picked;
  const allVersions = file ? groups.find(g => g.some(f => f.name === file.name)) || [file] : [];
  const versions = allVersions.filter(canInspect);
  const version = versions.findIndex(f => f.name === file?.name);
  const previous = versions[version - 1];
  const latest = versions.at(-1);
  const work = allVersions[0]?.name;
  const attach = (item: Media) => { setExpanded(false); reuse(item); };
  const add: Action = !home && file && canReuse(file) && { icon: 'plus', label: '添加到输入框', run: () => attach(file) };
  const tab = file && view?.name === file.name ? view.tab : file && canRender(file) ? 'preview' : 'source';
  const tabs: [Tab,string][] = [];
  if (file && canRender(file)) tabs.push(['preview','预览']);
  if (file && isText(file)) tabs.push(['source','源文件']);
  if (file && isText(file) && versions.length > 1) tabs.push(['diff','改动']);
  const reload: Action = file && isHtml(file) && tab === 'preview' && { icon: 'retry', label: '重新加载网页', run: () => setRefresh(n => n + 1) };
  /** Another version of the same work. Its source stays its source. */
  const show = (item: Media) => {
    setView(!file!.draft && tab === 'source' ? { name: item.name, tab } : undefined);
    select(item);
  };
  /** What a panel from here to the window's right edge takes, in percent. */
  const share = (left: number) => {
    const { right, width } = pane.current!.closest('dialog')!.getBoundingClientRect();
    return 100 * (right - left) / width;
  };
  /** Makes room for the chat, where this covers it. */
  const uncover = close || (expanded ? () => setExpanded(false) : undefined);
  const isLatest = !!file && file.name === latest?.name, pointed = pointing && isLatest && tab === 'preview';
  /** The reply that brought this version. What was said before it led to it. */
  const reply = messages.findIndex(m => m.role === 'assistant' && m.media.some(f => f.name === file?.name));
  useLayoutEffect(() => { setPointing(false); pane.current!.focus({ preventScroll: true }); }, [work]);
  return <aside className={'xlf-pane' + (expanded && file ? ' is-wide' : '')} aria-label={home ? '作品' : '对话文件'} tabIndex={-1}
    style={width ? { '--xlf-width': width + 'cqw' } as CSSProperties : undefined} ref={pane}>
    <div className="xlf-handle" role="separator" tabIndex={0} aria-label="拖动调整预览宽度" aria-orientation="vertical"
      aria-valuemin={32} aria-valuemax={62} aria-valuenow={Math.round(width || 50)}
      onDoubleClick={() => setWidth(undefined)}
      onKeyDown={e => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
        e.preventDefault();
        setWidth(e.key === 'Home' ? 32 : e.key === 'End' ? 62 : clamp(share(pane.current!.getBoundingClientRect().left) + (e.key === 'ArrowLeft' ? 3 : -3)));
      }}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); }}
      onPointerMove={e => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) setWidth(clamp(share(e.clientX)));
      }}/>
    <div className="xlf-bar">
      <div className="xlf-head">
        {file && !home && <button className="xl-tool" type="button" onClick={() => select('list')} aria-label="返回文件列表" data-xl-tip="返回文件列表">
          <ChatIcon name="files"/>
        </button>}
        <h3 data-xl-tip={file?.relativePath || file?.title}>{file?.live ? '正在做 · ' : file?.draft && '草稿 · '}{file?.title || '对话文件'}</h3>
      </div>
      {file && (home || tabs.length > 1 || versions.length > 1) && <>
        <div className="xlf-versions">
          {close && reload && <button type="button" className="xl-tool" aria-label={reload.label} data-xl-tip={reload.label} onClick={reload.run}><ChatIcon name="retry"/></button>}
          {versions.length > 1 && <VersionMenu versions={allVersions} file={file} messages={messages} show={show}/>}
        </div>
        <div className="xlf-tabs">
          {home ? <>
            <button type="button" disabled={home.disabled} onClick={home.visit}>去这段对话</button>
            {canReuse(file) && <button type="button" className="xl-primary" disabled={home.disabled} onClick={home.goOn}>接着改</button>}
          </> : /* The first version keeps the last button, too. Without it the others would shift with every version picked. */
          tabs.map(([key,label]) => <button type="button" key={key} disabled={key === 'diff' && !previous} aria-pressed={tab === key} onClick={() => setView({ name: file.name, tab: key })}>
            {label}
          </button>)}
        </div>
      </>}
      <div className="xlf-tools">
        {talk && file && isHtml(file) && <button type="button" className="xl-point-toggle" aria-pressed={pointed} disabled={!isLatest || !talk.ready}
          data-xl-tip={pointed ? undefined : '点画面上的东西，告诉小蓝怎么改'} onClick={() => { if (!pointed) setView({ name: file.name, tab: 'preview' }); setPointing(!pointed); }}>
          <ChatIcon name="point"/>指着改</button>}
        {close && add && <button className="xl-tool" type="button" aria-label={add.label} data-xl-tip={add.label} onClick={add.run}><ChatIcon name="plus"/></button>}
        {file && <Download file={file}/>}
        {close ? <button type="button" className="xl-tool" onClick={close} aria-label="关闭文件面板" data-xl-tip="关闭文件面板"><Icon name="close"/></button>
          : file && <MoreActions actions={[add, reload, { icon: 'widen', label: expanded ? '恢复并排' : '展开预览', run: () => setExpanded(!expanded) }]}/>}
      </div>
    </div>
    {file ? <div className="xlf-body">
      {/* One for all versions, so the next takes the place of the last without a blank in between. */}
      <Viewer key={work + tab + refresh} file={firstOf(allVersions, file)} previous={tab === 'diff' ? previous : undefined}
        files={groups.flat().reverse()} tab={tab} select={select}
        pointing={talk && latest && { file, on: pointing && tab === 'preview', leave: () => setPointing(false), say: talk.say, idle: talk.idle, latest, follow: () => show(latest), asked: messages[reply - 1]?.text,
          undo: talk.idle && isLatest && !file.live && previous && !previous.draft ? () => talk.undo(previous) : undefined, chat: uncover && { status: talk.status, show: uncover } }}/>
      {latest && <OlderVersion versions={allVersions} file={file} latest={latest} show={item => { show(item); pane.current!.focus({ preventScroll: true }); }}
        restore={home ? null : restore && (async () => { const item = await restore(file); if (item) show(item); })}/>}
    </div> : <FileList groups={groups} select={select} reuse={attach}/>}
  </aside>;
}
