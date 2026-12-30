import { Fragment, memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import type { Token, Tokens } from 'marked';
import { Icon } from '../assets/icons';
import { mediaUrl, type Media } from '../lib/xiaolan';
import { canInspect } from '../lib/xiaolanFiles';
import { replyTokens } from '../lib/xiaolanMarkdown';
import { selectedMath } from '../lib/xiaolanQuote';
import { XiaolanTask } from './XiaolanChecklist';
import { XiaolanFormula } from './XiaolanFormula';

const marks = {
  panel: <><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/></>,
  panelRight: <><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/></>,
  foldRight: <path d="M20 4v16M3 12h12m-5-5 5 5-5 5"/>,
  widen: <path d="M3 12h18M7 8l-4 4 4 4m10-8 4 4-4 4"/>,
  files: <><path d="M7 5a2 2 0 0 1 2-2h5l5 5v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM14 3v5h5"/><path d="M3 7v11a4 4 0 0 0 4 4h8"/></>,
  plus: <path d="M5 12h14M12 5v14"/>,
  memory: <><path d="M6 3.5h12a1 1 0 0 1 1 1v16L12 16l-7 4.5v-16a1 1 0 0 1 1-1Z"/><path d="M12 7v5M9.5 9.5h5"/></>,
  search: <><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></>,
  archive: <><rect x="3" y="4" width="18" height="4.5" rx="1.5"/><path d="M4.5 9v9a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V9M10 13h4"/></>,
  restore: <><path d="M20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-5M12 15V3m-5 5 5-5 5 5"/></>,
  more: <path d="M5.25 12h.1M11.95 12h.1M18.65 12h.1" strokeWidth="2"/>,
  pin: <path d="M15 3l6 6-3.5.8-4.2 4.1-.3 4.4-7.4-7.4 4.4-.3L14.2 6zM9.3 14.7 3.5 20.5"/>,
  unpin: <path d="M3 3l18 18M11.8 8.3 14.2 6l.8-3 6 6-3.5.8-2.5 2.5m-2 2-.2 4-7.2-7.4 4.4-.3M9.3 14.7 3.5 20.5"/>,
  point: <path d="m4.5 4 6 15.5 2.4-6.6 6.6-2.4z"/>,
  edit: <path d="m15 5 4 4M4 20l4.6-1L20.2 7.5a2.6 2.6 0 0 0-3.7-3.7L5 15.4z"/>,
  plan: <><path d="M10 6h10M10 12h10M10 18h10M3 6l1.5 1.4L7 4.7M3 12l1.5 1.4L7 10.7"/><circle cx="5" cy="18" r="1.5"/></>,
  terminal: <><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3m5 0h4"/></>,
  globe: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5.2 5.5 5.2 12.5 0 18-5.2-5.5-5.2-12.5 0-18Z"/></>,
  arrowDown: <path d="M12 4v16m-7-7 7 7 7-7"/>,
  compact: <path d="M6 3h12M6 21h12M3 12h18M9 6l3 3 3-3M9 18l3-3 3 3"/>,
  fork: <><path d="M6 3v13.5M6 14c0-6 12-1.5 12-8M15 7l3-3 3 3"/><circle cx="6" cy="19" r="2.5"/></>,
  queue: <path d="M4 6h13M4 12h9M4 18h6M18 11v9m-4.5-4.5L18 20l4.5-4.5"/>,
  steer: <path d="M5 19v-3a7 7 0 0 1 7-7h7m-5-5 5 5-5 5"/>,
  code: <path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>,
  works: <><path d="M6.5 3.5h11M4.5 7h15"/><rect x="3" y="10.5" width="18" height="10.5" rx="2.5"/></>,
  blocks: <><rect x="3" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13" y="13.5" width="7.5" height="7.5" rx="2"/><path d="m16.75 2.4 4.35 4.35-4.35 4.35-4.35-4.35Z"/></>,
  settings: <path d="M3 7h4m5 0h9M3 17h9m5 0h4M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0m5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0"/>,
  warning: <><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.1"/></>,
  wrap: <path d="M4 6h16M4 11h12a3 3 0 0 1 0 6h-4m2-2-2 2 2 2M4 17h3"/>,
  slash: <><rect x="3" y="3" width="18" height="18" rx="5"/><path d="m14 7-4 10"/></>,
  shield: <><path d="M12 3 3.8 6v5c0 5.4 4.3 8.8 8.2 10.5 3.9-1.7 8.2-5.1 8.2-10.5V6Z"/><path d="m8.5 12 2.2 2.2 4.9-5"/></>,
  file: <><path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M13 3v6h6m-10 4h6m-6 4h4"/></>,
  attach: <path d="m21 11-9.6 9.5a6 6 0 0 1-8.5-8.4l9.8-9.6A4 4 0 1 1 18.4 8l-9.8 9.7A2 2 0 0 1 5.8 15l9.1-9"/>,
  history: <><path d="M3 11a9 9 0 1 1 2.6 7M3 5v6h6"/><path d="M12 7v5l3 2"/></>,
  new: <><path d="M11 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-5"/><path d="m16 5 3 3M9 15l.8-3.8L18 3a2.1 2.1 0 0 1 3 3l-8.3 8.3Z"/></>,
  trash: <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>,
  copy: <><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1"/></>,
  picture: <><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9" r="1.6"/><path d="m4 17 4-4 3 3 5-6 5 6"/></>,
  film: <><rect x="3" y="7" width="18" height="14" rx="2"/><path d="m3 7 17-4M3 11h18M7 7l3 4m3-4 3 4"/><path d="m11 14 4 2-4 2Z" fill="currentColor"/></>,
  story: <><path d="M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1zM12 6v14"/></>,
  download: <path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>,
  retry: <path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>,
  stop: <rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor" stroke="none"/>,
  quote: <path d="M4 5v14M9 7h11M9 12h11M9 17h7"/>,
  bell: <><path d="M4 17s2-1.8 2-7a6 6 0 0 1 12 0c0 5.2 2 7 2 7Z"/><path d="M10 20.5a2.3 2.3 0 0 0 4 0"/></>,
  halt: <><circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" stroke="none"/></>,
  agents: <><rect x="8.5" y="2.5" width="7" height="6" rx="2"/><path d="M12 8.5V12m-6.5 3v-1.5A1.5 1.5 0 0 1 7 12h10a1.5 1.5 0 0 1 1.5 1.5V15"/><rect x="2" y="15" width="7" height="6" rx="2"/><rect x="15" y="15" width="7" height="6" rx="2"/></>,
};

// Size and line weight come from xiaolan.css, so an icon looks the same wherever it is used.
export function ChatIcon({ name }: { name: keyof typeof marks }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">{marks[name]}</svg>;
}

export function CopyButton({ value, label = '复制回复' }: { value: string; label?: string }) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 1800);
    return () => window.clearTimeout(timer);
  }, [notice]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setNotice('已复制');
      toast.success('已复制到剪贴板', { id: 'xiaolan-copy' });
    } catch {
      setNotice('请选中文字复制');
      toast.error('复制失败，请选中文字复制', { id: 'xiaolan-copy' });
    }
  }
  return <button type="button" className="xl-action" onClick={copy} aria-label={label} data-xl-tip={label}>
    {notice === '已复制' ? <Icon name="tick"/> : <ChatIcon name="copy"/>}
    {notice && <span role="status">{notice}</span>}
  </button>;
}

// Token colouring is decorative only. Emit plain React text between spans,
// keep the exact source for copy, and bound the cost during streaming.
const keywords = new Set(('as async await break case catch class const continue def default delete do elif else export extends finally ' +
  'for from function if import in instanceof interface is lambda let new of pass raise return static struct switch throw try type var while with yield').split(' '));
const literals = new Set(['true','false','null','undefined','True','False','None']);
function codeText(value: string, language: string) {
  if (value.length > 24000 || !/^(?:[mc]?js|jsx?|tsx?|javascript|typescript|json|py(?:thon)?|html?|xml|svg|css|c|cpp|java|go|rs|rust)$/.test(language)) return value;
  const html = /^(?:html?|xml|svg)$/.test(language);
  const python = /^py/.test(language);
  // Avoid a literal HTML comment opener in the course's inline script bundle.
  const pattern = html
    ? /<!-{2}[\s\S]*?-->|<\/?[\w:-]+|"[^"]*"|'[^']*'|\b[\w:-]{1,80}(?==)/g
    : python
      ? /#[^\n]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\b(?:\d+(?:\.\d+)?|[a-z_]\w*)\b/gi
      : /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|\x60(?:[^\x60\\]|\\.)*\x60|\b(?:\d+(?:\.\d+)?|[a-z_]\w*)\b/gi;
  const parts: ReactNode[] = [];
  let start = 0;
  for (const match of value.matchAll(pattern)) {
    const token = match[0];
    const kind = /^(?:<!-{2}|\/\/|\/\*|#)/.test(token) ? 'comment'
      : /^["'\x60]/.test(token) ? 'string'
      : html ? token.startsWith('<') ? 'keyword' : 'name'
      : keywords.has(token) ? 'keyword'
      : literals.has(token) || /^\d/.test(token) ? 'literal'
      : value[match.index + token.length] === '(' ? 'name' : '';
    if (!kind) continue;
    if (parts.length > 1400) return value;
    if (start < match.index) parts.push(value.slice(start, match.index));
    parts.push(<span key={match.index} className={'xl-token-' + kind}>{token}</span>);
    start = match.index + token.length;
  }
  parts.push(value.slice(start));
  return parts;
}

const Code = memo(function Code({ value, language }: { value: string; language?: string }) {
  const [wrap, setWrap] = useState(false);
  const name = language?.trim().split(/\s+/)[0]?.slice(0, 32) || '代码';
  const colored = useMemo(() => codeText(value, name.toLowerCase()), [value, name]);
  return <div className={'xl-code' + (wrap ? ' is-wrapped' : '')}>
    <div><span>{name}</span>
      <button type="button" className="xl-action" data-xl-tip="自动换行" aria-label="自动换行" aria-pressed={wrap}
        onClick={() => setWrap(!wrap)}><ChatIcon name="wrap"/></button>
      <CopyButton value={value} label="复制代码"/></div>
    <pre tabIndex={0} aria-label={name + ' 代码'}><code>{colored}</code></pre>
  </div>;
});

// The model supplies text only. Never inject raw HTML or load arbitrary Markdown images.
function nodes(tokens: Token[], files: Media[], open: (file: Media) => void, depth = 0): ReactNode {
  if (depth > 20) return tokens.map(t => t.raw).join('');
  const parts = (t: Token[] | undefined) => t && nodes(t, files, open, depth + 1);
  return tokens.map((t, i) => {
    switch (t.type) {
      // Marked also inserts a checkbox inside the first paragraph of a loose
      // list. The list item owns the only visible marker in both layouts.
      case 'space': case 'def': case 'checkbox': return null;
      case 'html': {
        // Keep literal tags as text. Standalone style/script blocks and comments
        // are document metadata, including incomplete blocks during streaming.
        if (/^\s*<!-{2}/.test(t.raw)) return t.raw.replace(/^\s*<!-{2}[\s\S]*?(?:-->|$)/, '') || null;
        if (t.block && /^\s*<(?:style|script)(?=[\s>])/i.test(t.raw))
          return t.raw.replace(/^\s*<(style|script)\b[\s\S]*?(?:<\/\1\s*>|$)/i, '') || null;
        return t.raw;
      }
      case 'br': return <br key={i}/>;
      case 'escape': return t.text === '$' ? '$' : t.raw;
      case 'math': return <XiaolanFormula key={i} text={t.text} raw={t.raw} display={t.display}/>;
      case 'hr': return <hr key={i}/>;
      case 'heading': return <h3 key={i} data-level={t.depth}>{parts(t.tokens)}</h3>;
      case 'paragraph': return <p key={i}>{parts(t.tokens)}</p>;
      case 'blockquote': return <blockquote key={i}>{parts(t.tokens)}</blockquote>;
      case 'text': return <Fragment key={i}>{t.tokens ? parts(t.tokens) : t.text}</Fragment>;
      case 'strong': return <strong key={i}>{parts(t.tokens)}</strong>;
      case 'em': return <em key={i}>{parts(t.tokens)}</em>;
      case 'del': return <del key={i}>{parts(t.tokens)}</del>;
      case 'list': {
        const List = t.ordered ? 'ol' : 'ul';
        const items: Tokens.ListItem[] = t.items;
        const checklist = !t.ordered && items.some(li => li.task);
        return <List key={i} start={t.ordered ? Number(t.start) : undefined} className={checklist ? 'xl-checklist' : undefined}>
          {items.map((li, k) => {
            if (!li.task) return <li key={k}>{parts(li.tokens)}</li>;
            const first = li.tokens[0]?.type === 'checkbox' ? 1 : 0;
            return <XiaolanTask key={k} status={li.checked ? 'completed' : 'pending'}
              details={parts(li.tokens.slice(first + 1))}>{parts(li.tokens.slice(first, first + 1))}</XiaolanTask>;
          })}
        </List>;
      }
      case 'table': return <div key={i} className="xl-table"><table>
        <thead><tr>{t.header.map((c: Tokens.TableCell, k: number) => <th key={k} scope="col" style={{ textAlign: c.align || undefined }}>{parts(c.tokens)}</th>)}</tr></thead>
        <tbody>{t.rows.map((r: Tokens.TableCell[], j: number) => <tr key={j}>{r.map((c, k) =>
          <td key={k} style={{ textAlign: c.align || undefined }}>{parts(c.tokens)}</td>)}</tr>)}</tbody>
      </table></div>;
      case 'link': {
        if (/^https?:\/\//i.test(t.href)) return <a key={i} href={t.href} target="_blank" rel="noopener noreferrer nofollow">{parts(t.tokens)}</a>;
        // Resolve local links exclusively against this message's saved files.
        let target = t.href;
        try { target = decodeURIComponent(target); } catch { /* display malformed links as text */ }
        target = target.replaceAll('\\','/').replace(/#L\d+.*$|:\d+(?::\d+)?$/i, '');
        const file = files.find(f => f.kind === 'file' && f.relativePath && (target === f.relativePath || target.endsWith('/' + f.relativePath))) ||
          files.find(f => f.kind === 'file' && f.title === target.split('/').pop());
        if (!file || file.live) return <Fragment key={i}>{parts(t.tokens)}</Fragment>;
        const download = /^[\s*_~\x60]*(?:下载|download\b)/i.test(t.text);
        if (canInspect(file) && !download) return <button type="button" key={i} className="xl-file-link" onClick={() => open(file)}>{parts(t.tokens)}</button>;
        return <a key={i} href={mediaUrl(file) + '?download'} download={file.title}>{parts(t.tokens)}</a>;
      }
      case 'image': return t.text;
      case 'codespan': return <code key={i}>{t.text}</code>;
      case 'code': return <Code key={i} value={t.text} language={t.lang}/>;
      default: return t.raw;
    }
  });
}

export const XiaolanReply = memo(function XiaolanReply({ text, files, open }: { text: string; files: Media[]; open: (file: Media) => void }) {
  try {
    return <div className="xl-markdown" onCopy={event => {
      const selected = selectedMath(getSelection());
      if (!selected) return;
      event.clipboardData.setData('text/plain', selected);
      event.preventDefault();
    }}>{nodes(replyTokens(text), files, open)}</div>;
  } catch { return <p className="xl-plain">{text}</p>; }
});
