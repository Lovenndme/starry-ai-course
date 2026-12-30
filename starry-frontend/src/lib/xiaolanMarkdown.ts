import { Marked, marked } from 'marked';

// The chat UI loads as one unit. Only fetch the typesetter and its font
// styles for a complete formula, sharing one promise across streamed updates.
const loadMath = () => Promise.all([import('katex'), import('katex/dist/katex.min.css')])
  .then(([katex]) => katex.renderToString).catch(() => null);
let math: ReturnType<typeof loadMath>;
export const mathRenderer = () => math ??= loadMath();

const opener = /\$|\\(?:\(|\[)/;
const maxFormulaLength = 8192;

// Read TeX before Markdown interprets its escapes, underscores or line breaks.
// A backslash escapes the next character, including a dollar or another slash.
function formula(src: string) {
  const left = src.startsWith('$$') ? '$$' : src[0] === '$' ? '$' : src.slice(0, 2);
  const right = left === '\\(' ? '\\)' : left === '\\[' ? '\\]' : left;
  const single = left === '$';
  if (single && /\s/.test(src[1])) return;
  for (let i = left.length; i < src.length && i <= maxFormulaLength; i++) {
    if (src.startsWith(right, i)) {
      const text = src.slice(left.length, i).trim();
      if (!text) return;
      // Don't join "$5 to $10" or the price and formula in "单价$5，数量$x$".
      if (single && (/\s/.test(src[i - 1]) || /\d/.test(src[i + 1]) ||
        /^\d[\d,.]*\s*(?:[，。！？、；：]|\p{Script=Han}{2})/u.test(text))) return;
      return { type: 'math', raw: src.slice(0, i + right.length), text, display: left === '$$' || left === '\\[' };
    }
    if (src[i] === '`' || (single && src[i] === '\n')) return;
    if (src[i] === '\\') i++;
  }
}

// Keep the extensions local to Xiaolan. In particular, do not transform the
// source before Marked has separated fenced code, code spans and link targets.
const mathMarkdown = new Marked({ gfm: true, breaks: true, extensions: [{
  name: 'mathBlock', level: 'block',
  start: src => src.search(/(?<=\n) {0,3}(?:\$\$|\\\[)/),
  tokenizer(src) {
    const indent = /^ {0,3}(?=\$\$|\\\[)/.exec(src)?.[0];
    if (indent === undefined) return;
    const token = formula(src.slice(indent.length));
    if (!token) return;
    const end = /^[ \t]*(?:\n|$)/.exec(src.slice(indent.length + token.raw.length));
    if (end) return { ...token, raw: indent + token.raw + end[0] };
  },
}, {
  name: 'math', level: 'inline',
  start: src => src.search(opener),
  tokenizer(src) {
    if (!src.startsWith('$') && !src.startsWith('\\(') && !src.startsWith('\\[')) return;
    const token = formula(src);
    if (token) return token;
    // In a stream, the second half of "$$" must not open a single-dollar span.
    if (src.startsWith('$$')) return { type: 'text', raw: '$$', text: '$$' };
  },
}] });

export function replyTokens(text: string) {
  return opener.test(text) ? mathMarkdown.lexer(text) : marked.lexer(text, { gfm: true, breaks: true });
}
