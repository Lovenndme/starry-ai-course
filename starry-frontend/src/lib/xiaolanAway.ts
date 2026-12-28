import type { Draft, Drafts } from './xiaolanPending';

// A refresh must not lose anything. While the page is out of sight or gone, what the window held waits in the
// storage of this tab. It is taken out once the page is back, because classroom computers are shared.

const KEY = 'starry.home.chat.away.v1';
const parts = { drafts: KEY + '.drafts', files: KEY + '.files', copy: KEY + '.copy' };
// Where the browser forbids storage, even asking for it throws.
const storage = () => { try { return sessionStorage; } catch { return undefined; } };

const isFile = (key: string, value: unknown): value is string =>
  (key === 'dataUrl' || key === 'url') && typeof value === 'string' && value.startsWith('data:');

// Storage counts characters, about five million of them, and lets each hold two bytes. Base64 needs only one.
const pack = (text: string) => new TextDecoder('utf-16le').decode(new TextEncoder().encode(text.length % 2 ? text + '\n' : text));
function unpack(text: string) {
  const pairs = new Uint16Array(text.length);
  for (let i = 0; i < pairs.length; i++) pairs[i] = text.charCodeAt(i);
  return new TextDecoder().decode(pairs);
}

const forget = (store = storage()) => { for (const key of Object.values(parts)) store?.removeItem(key); };

/** `copy` is what to show until the gateway answers. */
export function putAway(drafts: Drafts, copy: unknown, store = storage()) {
  const files: string[] = [];
  const light = (key: string, value: unknown) => isFile(key, value)
    ? 'data:' + (files.includes(value) ? files.indexOf(value) : files.push(value) - 1) : value;
  forget(store);
  try {
    // What the student wrote goes first. Whatever no longer fits stays behind.
    store?.setItem(parts.drafts, JSON.stringify([...drafts], light));
    const last = JSON.stringify(copy, light);
    if (files.length) store?.setItem(parts.files, pack(files.join('\n')));
    store?.setItem(parts.copy, last);
  } catch { /* Full. */ }
}

/** `dropped` when there was no room for the attachments. */
export function takeBack(store = storage()) {
  const drafts: Drafts = new Map();
  let copy: unknown, dropped = false;
  try {
    const files = unpack(store?.getItem(parts.files) || '').split('\n');
    const whole = (key: string, value: unknown) => isFile(key, value) ? files[Number(value.slice(5))] || '' : value;
    const kept = (draft: Omit<Draft, 'sent'>) => {
      const uploads = draft.uploads.filter(file => file.dataUrl);
      dropped ||= uploads.length < draft.uploads.length;
      return { ...draft, uploads };
    };
    for (const [id, draft] of JSON.parse(store?.getItem(parts.drafts) || '[]', whole) as [string, Draft][])
      drafts.set(id, { ...kept(draft), sent: draft.sent && { ...kept(draft.sent), id: draft.sent.id } });
    copy = JSON.parse(store?.getItem(parts.copy) || 'null', whole);
  } catch { /* Not readable. The window then opens as it does the first time. */ }
  forget(store);
  return { drafts, copy, dropped };
}

/** A tablet may drop a page that is out of sight without a word, so hiding it counts as leaving. */
export function keepWhileAway(held: () => Parameters<typeof putAway>) {
  let away = false;
  const leave = () => {
    if (!away) putAway(...held());
    away = true;
  };
  window.addEventListener('pagehide', leave);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return leave();
    away = false;
    forget();
  });
}
