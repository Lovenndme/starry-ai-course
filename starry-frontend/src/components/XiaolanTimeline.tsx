import { memo, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../assets/icons';
import { mediaUrl, type Media, type Progress } from '../lib/xiaolan';
import { ChatIcon, CopyButton, XiaolanReply } from './XiaolanReply';
import '../styles/xiaolan-timeline.css';

type Tool = Extract<Progress, { kind: 'tool' }>;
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
    const category = ['查看图片', '协作处理'].includes(item.label) ? item.label : 'tools';
    const last = list.at(-1);
    if (last && 'tools' in last && last.category === category) last.tools.push(item);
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
  return [...counts].map(([label, group]) => {
    const active = running && group.some(t => t.running);
    const prefix = active ? '正在' : '已';
    if (label === '执行命令') return (active ? '正在执行 ' : '已运行 ') + group.length + ' 条命令';
    if (label === '查看图片') return prefix + '查看 ' + group.length + ' 张图像';
    if ((label === '读取文件' || label === '修改文件') && group.every(t => t.count)) {
      const files = group.reduce((sum, t) => sum + t.count!, 0);
      return prefix + (label === '读取文件' ? '读取 ' : '编辑 ') + files + ' 个文件';
    }
    return prefix + label + ' ' + group.length + ' 次';
  }).join('、');
}

// Keep the live chip short and human-readable. The full command remains behind
// the disclosure below, while this line mirrors Codex's visible action summary.
function actionSummary(tool: Tool) {
  if (tool.label === '执行命令') {
    const command = String(tool.command || '').replace(/\s+/g, ' ').trim();
    if (/\b(?:apply_patch|Set-Content|Out-File|Add-Content|New-Item)\b/i.test(command)) return '正在修改文件';
    if (/\b(?:Get-Content|Get-ChildItem|Get-Item|Select-Object|type|cat|head|tail|dir|ls)\b/i.test(command)) return '正在读取工作区';
    if (/\b(?:rg|grep|findstr|Where-Object)\b/i.test(command)) return '正在搜索文件';
    if (/\b(?:npm|pnpm|yarn|node|python|pytest|vitest|playwright)\b/i.test(command)) return '正在运行检查';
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
  children?: ReactNode;
};
function Disclosure({ group, icon, title, failure, children }: DisclosureProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const row = <>
    <ChatIcon name={icon} size={16}/>
    <span className="xl-run-label">{title}</span>
    {failure && <span className="xl-run-error">{failure}</span>}
  </>;
  if (!children) return <div className="xl-run-item">{row}</div>;
  return <div onKeyDown={e => {
    if (!open || e.key !== 'Escape' || e.nativeEvent.isComposing) return;
    e.preventDefault(); e.stopPropagation();
    setOpen(false);
    button.current?.focus();
  }}>
    <button className={group ? 'xl-run-group' : 'xl-run-item'} type="button" ref={button} title={title}
      aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      {row}<Icon name="next" size={13}/>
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
  const state = active ? '正在运行' : item.running ? '已中断' : failed ? '未成功' : '成功';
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
        {active ? <i className="xl-spinner"/> : !item.running && <Icon name={failed ? 'close' : 'tick'} size={14}/>}
        {state}{exitCode !== undefined && exitCode !== 0 && ' · 退出码 ' + exitCode}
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
  const action = command ? '运行' : label;
  const title = prefix + action + (command || detail ? ' ' + (command || detail) : '');
  const hasDetails = command || detail || item.output || item.image || item.exitCode !== undefined;
  return <Disclosure icon={symbol(label)} title={title} failure={item.failed ? '未成功' : undefined}>
    {hasDetails && <ToolResult item={item} running={running} onPreview={onPreview}/>}
  </Disclosure>;
});

function ToolGroup({ tools, running, onPreview }: { tools: Tool[]; running: boolean; onPreview?: Preview }) {
  const failures = tools.filter(t => t.failed).length;
  const active = running ? tools.find(t => t.running) : undefined;
  // Keep existing thumbnails mounted when another image in the group starts.
  const gallery = tools.every(t => t.image && !t.command && !t.output && !t.failed);
  return <div className={'xl-run-group-wrap' + (active ? ' is-running' : '')}>
    <Disclosure group icon={symbol(tools[0].label)} title={describe(tools, running)}
      failure={failures ? failures + ' 次未成功' : undefined}>
      {gallery
        ? <div className="xl-run-images">{tools.map((t, i) =>
          <ToolImage key={t.id || i} file={t.image!} onPreview={onPreview}/>)}</div>
        : tools.map((t, i) => <ToolRow key={t.id || i} item={t} running={running} onPreview={onPreview}/>)}
    </Disclosure>
    {active && <div className="xl-run-live" role="status" aria-live="polite">
      <span className="xl-run-wave" aria-hidden="true"><i/><i/><i/><i/><i/></span>
      <span className="xl-run-live-text">{actionSummary(active)}</span>
    </div>}
  </div>;
}

export const XiaolanTimeline = memo(function XiaolanTimeline({ progress, running, preview, onPreview }: {
  progress: Progress[]; running: boolean; preview?: string; onPreview?: Preview;
}) {
  return <div className="xl-timeline" role="group" aria-label="工作过程">
    {blocks(progress).map(block => 'tools' in block
      ? <ToolGroup key={block.key} tools={block.tools} running={running} onPreview={onPreview}/>
      : <div key={block.key} className="xl-update" aria-live={running ? 'polite' : undefined}>
        <XiaolanReply text={block.text} files={noFiles} open={noPreview}/>
      </div>)}
    {preview && <div className="xl-update" aria-live="polite">
      <XiaolanReply text={preview} files={noFiles} open={noPreview}/>
    </div>}
  </div>;
});
