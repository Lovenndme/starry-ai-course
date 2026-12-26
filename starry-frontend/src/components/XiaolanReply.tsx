import { Fragment, memo, useEffect, useState, type ReactNode } from 'react';
import { marked, type Token, type Tokens } from 'marked';
import { Icon } from '../assets/icons';
import { mediaUrl, type Media } from '../lib/xiaolan';

const marks = {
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
};

export function ChatIcon({ name, size = 19 }: { name: keyof typeof marks; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{marks[name]}</svg>;
}

export function CopyButton({ value, label = '复制回复' }: { value: string; label?: string }) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 1800);
    return () => window.clearTimeout(timer);
  }, [notice]);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setNotice('已复制'); }
    catch { setNotice('请选中文字复制'); }
  }
  return <button className="xl-action" onClick={copy} aria-label={label} title={label}>
    {notice === '已复制' ? <Icon name="tick" size={15}/> : <ChatIcon name="copy" size={15}/>}
    {notice && <span role="status">{notice}</span>}
  </button>;
}

// The model supplies text only. Never inject raw HTML or load arbitrary Markdown images.
function nodes(tokens: Token[], files: Media[], open: (file: Media) => void, depth = 0): ReactNode {
  if (depth > 20) return tokens.map(t => t.raw).join('');
  const parts = (t: Token[] | undefined) => t && nodes(t, files, open, depth + 1);
  return tokens.map((t, i) => {
    switch (t.type) {
      case 'space': case 'def': return null;
      case 'br': return <br key={i}/>;
      case 'hr': return <hr key={i}/>;
      case 'heading': return <h3 key={i}>{parts(t.tokens)}</h3>;
      case 'paragraph': return <p key={i}>{parts(t.tokens)}</p>;
      case 'blockquote': return <blockquote key={i}>{parts(t.tokens)}</blockquote>;
      case 'text': return <Fragment key={i}>{t.tokens ? parts(t.tokens) : t.text}</Fragment>;
      case 'strong': return <strong key={i}>{parts(t.tokens)}</strong>;
      case 'em': return <em key={i}>{parts(t.tokens)}</em>;
      case 'del': return <del key={i}>{parts(t.tokens)}</del>;
      case 'list': {
        const List = t.ordered ? 'ol' : 'ul';
        return <List key={i} start={t.ordered ? Number(t.start) : undefined}>{t.items.map((li: Tokens.ListItem, k: number) =>
          <li key={k}>{li.task ? li.checked ? '☑ ' : '☐ ' : ''}{parts(li.tokens)}</li>)}</List>;
      }
      case 'table': return <div key={i} className="xl-table"><table>
        <thead><tr>{t.header.map((c: Tokens.TableCell, k: number) => <th key={k}>{parts(c.tokens)}</th>)}</tr></thead>
        <tbody>{t.rows.map((r: Tokens.TableCell[], j: number) => <tr key={j}>{r.map((c, k) => <td key={k}>{parts(c.tokens)}</td>)}</tr>)}</tbody>
      </table></div>;
      case 'link': {
        if (/^https?:\/\//i.test(t.href)) return <a key={i} href={t.href} target="_blank" rel="noopener noreferrer nofollow">{parts(t.tokens)}</a>;
        // Resolve local links exclusively against this message's saved files.
        let target = t.href;
        try { target = decodeURIComponent(target); } catch { /* display malformed links as text */ }
        const file = files.find(f => f.kind === 'file' && f.title === target.replaceAll('\\','/').split('/').pop());
        if (!file) return <Fragment key={i}>{parts(t.tokens)}</Fragment>;
        if (!file.draft && /\.html?$/i.test(file.title)) return <button key={i} className="xl-file-link" onClick={() => open(file)}>{parts(t.tokens)}</button>;
        return <a key={i} href={mediaUrl(file) + '?download'} download={file.title}>{parts(t.tokens)}</a>;
      }
      case 'image': return t.text;
      case 'codespan': return <code key={i}>{t.text}</code>;
      case 'code': return <div key={i} className="xl-code">
        <div><span>{t.lang?.slice(0, 32) || '代码'}</span><CopyButton value={t.text} label="复制代码"/></div>
        <pre><code>{t.text}</code></pre>
      </div>;
      default: return t.raw;
    }
  });
}

export const XiaolanReply = memo(function XiaolanReply({ text, files, open }: { text: string; files: Media[]; open: (file: Media) => void }) {
  try {
    return <div className="xl-markdown">{nodes(marked.lexer(text, { gfm: true, breaks: true }), files, open)}</div>;
  } catch { return <p className="xl-plain">{text}</p>; }
});
