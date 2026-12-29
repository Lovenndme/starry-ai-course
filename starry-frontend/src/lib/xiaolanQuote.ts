import type { Draft } from './xiaolanPending';

// What a message is about travels in front of it, written as a Markdown quote. The models read it as it is,
// and the gateway need not know.

/** As many characters as the gateway takes in one message, and as many of them as may be quoted. */
export const longest = 8000;
const most = 2000;

type Words = Pick<Draft, 'draft' | 'quote'>;

/** The message as it is sent. */
export const withQuote = ({ quote, draft }: Words) => quote
  ? quote.split('\n').map(line => line ? '> ' + line : '>').join('\n') + (draft && '\n\n' + draft) : draft;

/** Takes a message apart again. Only `>` and a space make a quote, so `>_<` stays a face. */
export function splitQuote(message: string): Words {
  const [lead] = /^(?:>(?: [^\n]*)?(?:\n|$))*/.exec(message)!;
  const quote = lead.replace(/\n$/, '').split('\n').map(line => line.slice(2)).join('\n');
  return quote.trim() ? { quote, draft: message.slice(lead.length).replace(/^\n/, '') } : { draft: message };
}

/** How long the words may be that go with this quote. */
export const roomFor = (quote?: string) => longest + 1 - withQuote({ quote, draft: ' ' }).length;

/** What was picked out, without the empty lines around it. Dots stand for what no longer fits. */
export function clipQuote(text: string) {
  const whole = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/^\s*\n|\s+$/g, '');
  return whole.length > most ? whole.slice(0, most).replace(/[\uD800-\uDBFF]$/, '') + '…' : whole;
}
export const wasClipped = (quote: string) => quote.length >= most && quote.endsWith('…');

export type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;
export const overlap = (a: Box, b: Box): Box => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });

/** Where the button goes: next to the end where the hand is, never on the picked words, and inside `view`.
    `lines` are the picked lines that can be seen. */
export function besideQuote(lines: Box[], view: Box, { width, height }: { width: number; height: number },
  { back, touch, x }: { back: boolean; touch: boolean; /** Where the mouse let go. */ x?: number }) {
  const top = Math.min(...lines.map(l => l.top)), bottom = Math.max(...lines.map(l => l.bottom));
  const single = lines.every(l => l.top < lines[0].bottom && l.bottom > lines[0].top);
  // Fingers get handles below the words, and the system's own menu above them.
  const over = top - 6 - height, under = bottom + (touch ? 28 : 6);
  const up = !touch && (single || back);
  const y = (up ? [over, under] : touch ? [under] : [under, over]).find(y => y >= view.top && y + height <= view.bottom)
    ?? Math.min(Math.max(up ? over : under, view.top), view.bottom - height);
  const row = lines.filter(l => back ? l.top < top + 4 : l.bottom > bottom - 4);
  const left = Math.min(...row.map(l => l.left)), right = Math.max(...row.map(l => l.right));
  const at = Math.min(Math.max(x ?? (touch ? (left + right) / 2 : back ? left : right), left), right);
  return { x: Math.round(Math.min(Math.max(at - width / 2, view.left), view.right - width)), y: Math.round(y) };
}
