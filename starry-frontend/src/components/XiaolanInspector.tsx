import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flexRender, getCoreRowModel, useReactTable } from '@tanstack/react-table';
import { Icon } from '../assets/icons';
import { mediaUrl, type Media, type Message } from '../lib/xiaolan';
import { canInspect, canRender, compareText, fileSize, groupFiles, isHtml, isText, tablePreview } from '../lib/xiaolanFiles';
import { ChatIcon, CopyButton, XiaolanReply } from './XiaolanReply';

interface InspectorProps {
  messages: Message[];
  selection: Media | 'list';
  select: (item: Media | 'list') => void;
  close: () => void;
  reuse: (file: Media) => void;
}
type Tab = 'preview' | 'source' | 'diff';
const types: Record<string, string> = {
  png: 'image/png', gif: 'image/gif', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  svg: 'image/svg+xml', mp4: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav',
};
const maxText = 1024 * 1024;
const clamp = (n: number) => Math.min(62, Math.max(32, n));
const canReuse = (file: Media) => !file.draft && file.kind !== 'gif' && file.kind !== 'video' && (file.size || 0) <= 8388608;

function Download({ file }: { file: Media }) {
  return <a className="xl-tool" download={file.title} href={mediaUrl(file) + '?download'} title="下载" aria-label={'下载 ' + file.title}>
    <ChatIcon name="download" size={17}/>
  </a>;
}

function FileList({ groups, select, reuse }: Pick<InspectorProps, 'select' | 'reuse'> & { groups: Media[][] }) {
  const counts = new Map<string, number>();
  for (const group of groups) counts.set(group[0].title, (counts.get(group[0].title) || 0) + 1);
  if (!groups.length) return <div className="xlf-notice"><ChatIcon name="files" size={26}/>这段对话还没有文件</div>;
  return <div className="xlf-list">
    {['小蓝生成', '我的附件'].map((label, i) => {
      const rows = groups.filter(g => ['attachment','upload'].includes(g[0].kind) === Boolean(i));
      return rows.length ? <section key={label}>
        <h3>{label}</h3>
        {rows.map(versions => {
          const last = versions.at(-1)!;
          const label = (counts.get(last.title) || 0) > 1 && last.relativePath ? last.relativePath : last.title;
          const icon = isHtml(last) ? 'code' : last.kind === 'video' ? 'film' : 'file';
          return <div className="xlf-row" key={last.name}>
            <button type="button" disabled={!canInspect(last)} className="xlf-open"
              aria-label={'查看 ' + label} onClick={() => select(last)}>
              {!last.draft && last.mime.startsWith('image/') ? <img alt="" src={mediaUrl(last)} crossOrigin="use-credentials" loading="lazy"/> :
                <span className="xlf-badge"><ChatIcon name={icon} size={20}/></span>}
              <span><strong title={last.relativePath || last.title}>{label}</strong>
                <small>{[last.draft && '未完成草稿', fileSize(last.size) || (last.width && last.height && last.width + ' × ' + last.height),
                  versions.length > 1 && versions.length + ' 个版本'].filter(Boolean).join(' · ')}</small></span>
            </button>
            {canReuse(last) && <button type="button" className="xl-tool" title="添加到输入框" aria-label={'引用 ' + last.title}
              onClick={() => reuse(last)}><ChatIcon name="plus" size={17}/></button>}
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
  }, [diff]);
  if (diff === null) return <div className="xlf-notice">改动较多，请切换版本查看源文件。</div>;
  if (diff && !diff.added && !diff.removed) return <div className="xlf-notice">与上个版本的文字内容相同</div>;
  const firstChange = diff?.lines.findIndex(l => l.type !== 'same');
  return <div className="xlf-text">
    <div className="xlf-text-actions">
      {diff ? <span className="xlf-counts"><b>+{diff.added}</b> <b>−{diff.removed}</b></span> : <span>{lines.length} 行</span>}
      <button type="button" className="xl-tool" title="自动换行" aria-label="自动换行" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
        <ChatIcon name="wrap" size={16}/>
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

function Viewer({ file, previous, tab, files, select }: {
  file: Media; previous?: Media; tab: Tab; files: Media[]; select: InspectorProps['select'];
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
  useEffect(() => {
    if (tooLarge || html || original) return;
    const ctrl = new AbortController();
    let objectUrl: string | undefined;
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
        if (!ctrl.signal.aborted) {
          objectUrl = URL.createObjectURL(new Blob([bytes], { type: types[ext] }));
          setBlob(objectUrl);
        }
      } else {
        const [text, before] = await Promise.all([load(file).then(r => r.text()),
          tab === 'diff' && previous ? load(previous).then(r => r.text()) : undefined]);
        if (!ctrl.signal.aborted) setSource({ text, before });
      }
    }
    read().catch(() => { if (!ctrl.signal.aborted) setError('未能读取这个文件'); });
    return () => {
      ctrl.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [asBlob, ext, file, html, original, previous, retry, tab, tooLarge]);
  if (tooLarge) return <div className="xlf-notice">源文件超过 1 MB，请下载查看。<Download file={file}/></div>;
  if (error) return <div role="alert" className="xlf-notice">{error}
    <button className="xl-action" type="button" onClick={() => { setError(''); setBlob(''); setRetry(n => n + 1); }}>重试</button>
  </div>;
  // Only gateway-produced HTML is executable. Never place arbitrary file
  // contents in srcDoc or use a same-origin frame, including for uploaded HTML.
  if (html) return <iframe title={file.title} sandbox="allow-scripts" referrerPolicy="no-referrer" src={mediaUrl(file)}/>;
  if (original || blob) {
    const src = blob || mediaUrl(file);
    const mime = original ? file.mime : types[ext];
    const common = { src, crossOrigin: blob ? undefined : 'use-credentials' as const, onError: () => setError('此文件无法预览') };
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

export function XiaolanInspector({ messages, selection, select, close, reuse }: InspectorProps) {
  const [expanded, setExpanded] = useState(false);
  const [width, setWidth] = useState(46);
  const [view, setView] = useState<{ name: string; tab: Tab }>();
  const [refresh, setRefresh] = useState(0);
  const pane = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const groups = useMemo(() => groupFiles(messages), [messages]);
  const file = selection === 'list' ? undefined : selection;
  const allVersions = file ? groups.find(g => g.some(f => f.name === file.name)) || [file] : [];
  const versions = allVersions.filter(canInspect);
  const version = versions.findIndex(f => f.name === file?.name);
  const previous = versions[version - 1];
  const latest = versions.at(-1);
  const attach = (item: Media) => { setExpanded(false); reuse(item); };
  const tab = file && view?.name === file.name ? view.tab : file && canRender(file) ? 'preview' : 'source';
  const tabs: [Tab,string][] = [];
  if (file && canRender(file)) tabs.push(['preview','预览']);
  if (file && isText(file)) tabs.push(['source','源文件']);
  if (previous && isText(previous)) tabs.push(['diff','改动']);
  useLayoutEffect(() => { closeButton.current?.focus({ preventScroll: true }); }, [file?.name]);
  return <aside className={'xlf-pane' + (expanded ? ' is-wide' : '')} aria-label="对话文件"
    style={{ '--xlf-width': width + '%' } as CSSProperties} ref={pane}>
    <div className="xlf-handle" role="separator" tabIndex={0} aria-label="拖动调整预览宽度" aria-orientation="vertical"
      aria-valuemin={32} aria-valuemax={62} aria-valuenow={Math.round(width)}
      onDoubleClick={() => setWidth(46)}
      onKeyDown={e => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
        e.preventDefault();
        setWidth(e.key === 'Home' ? 32 : e.key === 'End' ? 62 : clamp(width + (e.key === 'ArrowLeft' ? 3 : -3)));
      }}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); e.preventDefault(); }}
      onPointerMove={e => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const rect = pane.current?.parentElement?.getBoundingClientRect();
        if (rect) setWidth(clamp(100 * (rect.right - e.clientX) / rect.width));
      }}/>
    <div className="xlf-head">
      {file && <button className="xl-tool" type="button" onClick={() => select('list')} aria-label="返回文件列表" title="返回文件列表">
        <ChatIcon name="files" size={18}/>
      </button>}
      <h3 title={file?.relativePath}>{file?.draft && '草稿 · '}{file?.title || '对话文件'}</h3>
      {file && canReuse(file) && <button className="xl-tool" type="button" aria-label="添加到输入框" title="添加到输入框" onClick={() => attach(file)}>
        <ChatIcon name="plus" size={17}/>
      </button>}
      {file && <Download file={file}/>}
      <button type="button" className="xl-tool xlf-expand" aria-label={expanded ? '恢复并排' : '展开预览'}
        title={expanded ? '恢复并排' : '展开预览'} onClick={() => setExpanded(!expanded)}><Icon name={expanded ? 'collapse' : 'expand'} size={16}/></button>
      <button type="button" className="xl-tool" ref={closeButton} onClick={close} aria-label="关闭文件面板" title="关闭文件面板">
        <Icon name="close" size={18}/>
      </button>
    </div>
    {file ? <>
      {(tabs.length > 1 || versions.length > 1) && <div className="xlf-tabs">
        {tabs.map(([key,label]) => <button type="button" key={key} aria-pressed={tab === key} onClick={() => setView({ name: file.name, tab: key })}>
          {label}
        </button>)}
        <span/>
        {isHtml(file) && tab === 'preview' && <button type="button" className="xl-tool" aria-label="重新加载网页" title="重新加载网页"
          onClick={() => setRefresh(n => n + 1)}><ChatIcon name="retry" size={15}/></button>}
        {latest && latest.name !== file.name && <button type="button" className="xlf-latest" onClick={() => select(latest)}>{latest.draft ? '查看草稿' : '查看新版'}</button>}
        {versions.length > 1 && <select aria-label="文件版本" value={file.name} onChange={e => {
          const item = versions.find(f => f.name === e.target.value);
          if (item) {
            setView(!file.draft && tab === 'source' ? { name: item.name, tab } : undefined);
            select(item);
          }
        }}>{versions.map((v, i) => <option key={v.name} value={v.name}>{'版本 ' + (i+1) + (v.draft ? ' · 草稿' : i === versions.length - 1 ? ' · 最新' : '')}</option>).reverse()}</select>}
      </div>}
      <div className="xlf-body">
        <Viewer key={file.name + tab + refresh} file={file} previous={previous} files={groups.flat().reverse()} tab={tab} select={select}/>
      </div>
    </> : <FileList groups={groups} select={select} reuse={attach}/>}
  </aside>;
}
