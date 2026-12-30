import { memo, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../assets/icons';
import { mediaUrl, type Media, type Message, type Progress } from '../lib/xiaolan';
import { ChatIcon, CopyButton, XiaolanReply } from './XiaolanReply';
import '../styles/xiaolan-timeline.css';

type Tool = Extract<Progress, { kind: 'tool' }>;
export const compactionTool = '压缩上下文';
export const autoCompactedLabel = '上下文已自动压缩';
type Preview = (file: Media) => void;
type Block = { key: string; text: string } | { key: string; category: string; tools: Tool[] };
const noFiles: Media[] = [];
const noPreview = () => {};

// Public notes delimit batches. Use the first call's identity, not its status,
// so arriving output or another call cannot close a disclosure mid-read.
function blocks(progress: Progress[]) {
  const list: Block[] = [];
  progress.forEach((item, index) => {
    const key = typeof item !== 'string' && item.id || 'legacy-' + index;
    if (typeof item === 'string' || item.kind === 'update') {
      list.push({ key, text: typeof item === 'string' ? item : item.text });
      return;
    }
    const category = ['查看图片', '协作处理', compactionTool].includes(item.label) ? item.label : 'tools';
    const last = list.at(-1);
    if (last && 'tools' in last && last.category === category && category !== compactionTool) last.tools.push(item);
    else list.push({ key, category, tools: [item] });
  });
  return list;
}

function symbol(label: string) {
  if (label === '修改文件') return 'edit';
  if (label === '读取文件') return 'file';
  if (label === '查看目录') return 'files';
  if (label === '搜索文件') return 'search';
  if (label === '搜索网页') return 'globe';
  if (label.includes('图片') || label === '绘制作品') return 'picture';
  if (label === '生成动画') return 'film';
  if (label === '协作处理') return 'settings';
  return 'terminal';
}

function describe(tools: Tool[], running: boolean) {
  const counts = new Map<string, Tool[]>();
  for (const tool of tools) {
    const group = counts.get(tool.label);
    if (group) group.push(tool);
    else counts.set(tool.label, [tool]);
  }
  const active = running ? tools.filter(t => t.running) : [];
  if (active.length) return active.length === 1 ? actionSummary(active[0]) : '正在并行执行 ' + active.length + ' 项操作';
  return [...counts].map(([label, group]) => {
    if (label === '执行命令') return '已运行 ' + group.length + ' 条命令';
    if (label === '搜索文件' && group.every(t => t.empty)) return '最后一项搜索无匹配';
    const done = group.filter(t => !t.failed && !t.running);
    if (!done.length) return group.length === 1 && group[0].detail ? label + ' ' + group[0].detail : label;
    if (label === '查看图片') return '已查看 ' + done.length + ' 张图像';
    if ((label === '读取文件' || label === '修改文件') && done.every(t => t.count)) {
      const name = done[0].detail;
      const verb = label === '读取文件' ? '已读取 ' : '已编辑 ';
      if (name && done.every(t => t.count === 1 && t.detail === name)) {
        const size = done.at(-1)?.bytes;
        if (size) return '已写入 ' + name + ' · ' + size.toLocaleString('zh-CN') + ' 字节';
        return verb + name + (done.length > 1 ? ' ' + done.length + ' 次' : '');
      }
      if (done.every(t => t.count === 1 && t.detail)) return verb + new Set(done.map(t => t.detail)).size + ' 个文件';
    }
    return '已' + label + ' ' + done.length + ' 次';
  }).join('、');
}

// Keep the live chip short and human-readable. The full command remains behind
// the disclosure below, while this line mirrors Codex's visible action summary.
function actionSummary(tool: Tool) {
  if (tool.detail && (tool.label === '修改文件' || tool.label === '读取文件')) {
    return (tool.label === '修改文件' ? '正在编辑 ' : '正在读取 ') + tool.detail;
  }
  if (tool.label === '执行命令') {
    const command = String(tool.command || '').replace(/\s+/g, ' ').trim();
    const sleep = /^Start-Sleep\s+(?:-Seconds\s+)?(\d+)$/i.exec(command);
    if (sleep) return '正在等待 ' + sleep[1] + ' 秒';
    if (/\b(?:apply_patch|Set-Content|Out-File|Add-Content|New-Item)\b/i.test(command)) return '正在修改文件';
    if (/\b(?:Get-Content|Get-ChildItem|Get-Item|Select-Object|type|cat|head|tail|dir|ls)\b/i.test(command)) return '正在读取工作区';
    if (/\b(?:rg|grep|findstr|Where-Object)\b/i.test(command)) return '正在搜索文件';
    if (/\b(?:pytest|vitest|tsc|playwright test|npm (?:run )?test)\b/i.test(command)) return '正在运行检查';
    return '正在执行命令';
  }
  const labels: Record<string, string> = {
    修改文件: '正在修改文件', 读取文件: '正在读取文件', 查看目录: '正在查看目录',
    搜索文件: '正在搜索文件', 搜索网页: '正在搜索网页', 查看图片: '正在查看图片',
    生成图片: '正在生成图片', 生成动画: '正在生成动画', 协作处理: '正在协作处理',
  };
  return labels[tool.label] || '正在' + tool.label;
}

type DisclosureProps = {
  group?: boolean; icon: ReturnType<typeof symbol>; title: string; failure?: string;
  liveTitle?: string; children?: ReactNode;
};
function Disclosure({ group, icon, title, failure, liveTitle, children }: DisclosureProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const row = <>
    <ChatIcon name={icon}/>
    {liveTitle ? <span role="status" className="xl-run-label xl-run-live-text">{liveTitle}</span>
      : <span className="xl-run-label">{title}</span>}
    {failure && <span className="xl-run-error">{failure}</span>}
  </>;
  if (!children) return <div className="xl-run-item">{row}</div>;
  return <div onKeyDown={e => {
    if (!open || e.key !== 'Escape' || e.nativeEvent.isComposing) return;
    e.preventDefault(); e.stopPropagation();
    setOpen(false);
    button.current?.focus();
  }}>
    <button className={group ? 'xl-run-group' : 'xl-run-item'} type="button" ref={button}
      data-xl-tip={liveTitle ? liveTitle + ' · ' + title : title}
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      {row}<Icon name="next"/>
    </button>
    {open && <div id={id} className={group ? 'xl-run-list' : undefined}>{children}</div>}
  </div>;
}

function ToolImage({ file, onPreview }: { file: Media; onPreview?: Preview }) {
  const [failed, setFailed] = useState(false);
  const image = failed ? <span>{file.title}</span> :
    <img src={mediaUrl(file)} alt={file.title} loading="lazy" crossOrigin="use-credentials" onError={() => setFailed(true)}/>;
  return onPreview
    ? <button type="button" className="xl-run-image" aria-label={'查看 ' + file.title} onClick={() => onPreview(file)}>{image}</button>
    : <div className="xl-run-image">{image}</div>;
}

function ToolResult({ item, running, onPreview }: { item: Tool; running: boolean; onPreview?: Preview }) {
  const output = useRef<HTMLPreElement>(null);
  const follow = useRef(true);
  useLayoutEffect(() => {
    const node = output.current;
    if (node && follow.current) node.scrollTop = node.scrollHeight;
  }, [item.output]);
  const { command, detail, label, failed, exitCode, truncated, image } = item;
  const active = running && item.running;
  const state = active ? '正在运行' : item.running ? '已中断' : failed ? '未成功' : item.empty ? '最后一项搜索无匹配' : '成功';
  // Only render the gateway's public text as text. Shell output is never Markdown.
  return <div className="xl-tool-result">
    <header>
      <span>{command ? 'Shell' : label}</span>
      {command && <CopyButton value={command} label="复制命令"/>}
    </header>
    {(command || detail) && <pre className="xl-run-command" tabIndex={0} aria-label={command ? '命令' : '工具详情'}>
      {command && <span aria-hidden="true">$ </span>}{command || detail}
    </pre>}
    {image && <ToolImage file={image} onPreview={onPreview}/>}
    {item.output && <pre ref={output} className="xl-run-output" tabIndex={0} aria-label="工具输出" onScroll={e => {
      const node = e.currentTarget;
      follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 12;
    }}>{item.output}</pre>}
    <footer>
      {item.output && <CopyButton value={item.output} label="复制输出"/>}
      {truncated && <span>内容已截断</span>}
      <span className={failed ? 'xl-run-error' : undefined}>
        {active ? <i className="xl-spinner"/> : !item.running && <Icon name={failed ? 'close' : 'tick'}/>}
        {state}{exitCode !== undefined && (exitCode !== 0 || failed) && ' · 退出码 ' + exitCode}
      </span>
    </footer>
  </div>;
}

const ToolRow = memo(function ToolRow({ item, running, onPreview }: {
  item: Tool; running: boolean; onPreview?: Preview;
}) {
  const { command, detail, duration, label } = item;
  const time = duration < 1000 ? duration + 'ms' : Math.round(duration / 1000) + 's';
  const prefix = item.running ? (running ? '正在' : '已中断 · ') : duration ? '已在 ' + time + ' 内' : '已';
  const action = command && !detail ? '运行' : label;
  const title = prefix + action + (detail || command ? ' ' + (detail || command) : '') +
    (item.part ? ' · 第 ' + item.part + ' 段' : '');
  const hasDetails = command || detail || item.output || item.image || item.exitCode !== undefined;
  return <Disclosure icon={symbol(label)} title={title} failure={item.failed ? item.reason || '未成功' : undefined}>
    {hasDetails && <ToolResult item={item} running={running} onPreview={onPreview}/>}
  </Disclosure>;
});

type LiveHeading = { liveTitle?: string; details?: ReactNode };
function ToolGroup({ tools, running, onPreview, liveTitle, details }: LiveHeading & {
  tools: Tool[]; running: boolean; onPreview?: Preview;
}) {
  const failures = tools.filter(t => t.failed);
  const active = running ? tools.find(t => t.running) : undefined;
  const icon = liveTitle && tools.every(t => t.command) ? 'terminal' : symbol((active || tools[0]).label);
  // Keep existing thumbnails mounted when another image in the group starts.
  const gallery = tools.every(t => t.image && !t.command && !t.output && !t.failed);
  return <div className={'xl-run-group-wrap' + (active ? ' is-running' : '')}>
    <Disclosure group icon={icon} title={describe(tools, running)} liveTitle={liveTitle}
      failure={failures.length === 1 && failures[0].reason
        ? failures[0].reason : failures.length ? failures.length + ' 次未成功' : undefined}>
      {gallery
        ? <div className="xl-run-images">{tools.map((t, i) =>
          <ToolImage key={t.id || i} file={t.image!} onPreview={onPreview}/>)}</div>
        : tools.map((t, i) => <ToolRow key={t.id || i} item={t} running={running} onPreview={onPreview}/>)}
      {details}
    </Disclosure>
  </div>;
}

export function CompactNotice({ status, note, automatic }: Pick<NonNullable<Message['compaction']>, 'status' | 'note'> & { automatic?: boolean }) {
  const label = status === 'running' ? '正在压缩上下文' : status === 'interrupted' ? '上下文压缩已停止'
    : status === 'failed' ? '上下文压缩未完成' : automatic ? autoCompactedLabel : '上下文已压缩';
  return <div role="status" className="xl-compaction">
    <ChatIcon name="compact"/><span className={status === 'running' ? 'xl-run-live-text' : undefined}>{label}</span>
    {note && <span>{note}</span>}
  </div>;
}

export const XiaolanTimeline = memo(function XiaolanTimeline({ progress, running, preview, onPreview, liveTitle, details }: LiveHeading & {
  progress: Progress[]; running: boolean; preview?: string; onPreview?: Preview;
}) {
  const groups = blocks(progress);
  return <div className="xl-timeline" role="group" aria-label="工作过程">
    {groups.map((block, index) => 'tools' in block
      ? block.category === compactionTool
        ? <CompactNotice key={block.key} automatic status={block.tools[0].failed ? 'failed' :
          block.tools[0].running ? (running ? 'running' : 'interrupted') : 'completed'}/>
        : <ToolGroup key={block.key} tools={block.tools} running={running} onPreview={onPreview}
          liveTitle={index === groups.length - 1 ? liveTitle : undefined}
          details={index === groups.length - 1 ? details : undefined}/>
      : <div key={block.key} className="xl-update" aria-live={running ? 'polite' : undefined}>
        <XiaolanReply text={block.text} files={noFiles} open={noPreview}/>
      </div>)}
    {preview && <div className="xl-update" aria-live="polite">
      <XiaolanReply text={preview} files={noFiles} open={noPreview}/>
    </div>}
  </div>;
});
