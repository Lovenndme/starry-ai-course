import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { PICTUREBOOK_FIELD_LIMITS } from './deepseek-picturebook-utils.mjs';
import { PicturebookMcpClient, imageMcpEnabled } from './mcp-picturebook-client.mjs';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_BASE64 = 4 * Math.ceil(MAX_BYTES / 3);
const sha = value => createHash('sha256').update(value).digest('hex');
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
export const disabledResult = Object.freeze({
  ok: false, code: 'IMAGE_MCP_DISABLED', error: '生图功能尚未启用，已为你保留当前故事和已生成的图片。',
});

export class PicturebookImageInputError extends Error {
  constructor(message = '请检查绘本内容和页码后再试。') { super(message); }
}

function requireInput(condition) {
  if (!condition) throw new PicturebookImageInputError();
}

function detectMime(bytes) {
  if (bytes.length >= 45 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      bytes.toString('latin1', 12, 16) === 'IHDR' && bytes.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex'))) return 'image/png';
  if (bytes.length > 12 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 &&
      bytes.at(-2) === 255 && bytes.at(-1) === 217) return 'image/jpeg';
  if (bytes.length >= 20 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.readUInt32LE(4) + 8 === bytes.length &&
      bytes.toString('latin1', 8, 12) === 'WEBP' && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('latin1', 12, 16))) return 'image/webp';
  throw new PicturebookImageInputError();
}

function decodeImage(data, mimeType) {
  requireInput(typeof data === 'string' && data.length <= MAX_BASE64);
  const bytes = Buffer.from(data, 'base64');
  requireInput(bytes.length <= MAX_BYTES && bytes.toString('base64') === data && detectMime(bytes) === mimeType);
  return { bytes, image: Object.freeze({ dataUri: `data:${mimeType};base64,${data}`, hash: sha(bytes), mimeType }) };
}

function validateFields(value, depth = 0) {
  requireInput(depth <= 8);
  if (typeof value === 'string') {
    requireInput(value.length <= 50000 && !/(?:file:\/\/|(?:^|\s)(?:\/|~\/|[a-z]:[\\/]|\\\\|\.\.?[\\/])|\$\(|`[^`]+`|(?:^|[;&|])\s*(?:bash|sh|curl|cmd|powershell|rm|npx)\s)/i.test(value));
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      requireInput(!/(?:path|command|^cmd$|shell|reference_?images?|conversation_?url|backend|^args$|^__proto__$|^constructor$|^url$|^file$)/i.test(key));
      if (key === 'dataUri' || key === 'imageDataUri') requireInput(typeof child === 'string' && child.startsWith('data:image/'));
      else validateFields(child, depth + 1);
    }
  }
}

// Only story and art direction enter the prompt. The complete draft, student
// profile, sample IDs, image bytes and client-supplied commands never do.
function describe(draft) {
  const text = value => {
    requireInput(value == null || typeof value === 'string');
    return value?.trim().slice(0, 600) ?? '';
  };
  const characters = draft.characters ?? [];
  requireInput(Array.isArray(characters) && characters.length <= PICTUREBOOK_FIELD_LIMITS.maxCast && characters.every(record));
  const cast = characters.map(c => [c.name, c.role, c.appearance, c.outfit, c.traits].map(text).join(' '));
  const common = [
    `原创儿童绘本《${text(draft.title)}》，绘制一幅完整的单页插画。`,
    '正方形 1:1 构图，纯无字画面，不包含任何文字、标题或水印。顶部或底部留白作为文字安全区，供后期排版叠加文字。',
    `画风：${text(draft.customStyle || draft.styleLabel || draft.style)}。全书画风与参考图保持一致，固定角色造型与配色：${cast.join('；')}`,
    `故事：${text(draft.synopsis)}`,
  ].join('\n');
  const prompts = new Map([['cover', `${common}\n封面：突出主角与故事主题，为书名留白。`]]);
  for (const page of draft.pages) {
    const scene = [page.sceneTitle, page.text, page.visualDescription, page.mood, page.camera].map(text).filter(Boolean);
    requireInput(scene.length > 0);
    prompts.set(page.pageNumber, `${common}\n正文第${page.pageNumber}页：${scene.join('，')}`);
  }
  prompts.set('backcover', `${common}\n封底：呼应封面，描绘故事结束后的场景。${text(draft.backCoverNote)}`);
  return prompts;
}

function inputOf(body, redraw) {
  requireInput(record(body) && record(body.draft));
  const allowed = redraw ? ['draft', 'target', 'instruction'] : ['draft', 'retryMissingOnly'];
  requireInput(Object.keys(body).every(key => allowed.includes(key)));
  validateFields(body);
  const { draft, retryMissingOnly = false, instruction = '' } = body;
  const id = Object.hasOwn(draft, 'bookId') ? draft.bookId : draft.id;
  requireInput(validId(id) && (draft.id === undefined || draft.id === id));
  const artifact = draft.sourceArtifactId ?? '';
  requireInput(artifact === '' || validId(artifact));
  requireInput(Array.isArray(draft.pages));
  const count = draft.pages.length;
  if (count < 10) throw new PicturebookImageInputError('新绘本至少需要 10 页正文，封面和封底另算。');
  requireInput(count <= 20 && draft.pages.every((page, i) => record(page) && page.pageNumber === i + 1));
  requireInput(draft.input?.pageCount == null || Number(draft.input.pageCount) === count);
  requireInput(typeof retryMissingOnly === 'boolean' && typeof instruction === 'string' && instruction.length <= 1000);
  const prompts = describe(draft);
  let target = body.target;
  if (record(target)) {
    requireInput(Object.keys(target).length === 1 && Number.isInteger(target.pageNumber));
    target = target.pageNumber;
  }
  if (redraw) requireInput(prompts.has(target));
  const slots = draft.pageImages ?? {};
  requireInput(record(slots) && Object.keys(slots).every(k => /^[1-9]\d?$/.test(k) && +k <= count));
  const supplied = new Map();
  for (const key of prompts.keys()) {
    const rawPage = typeof key === 'number' ? draft.pages[key - 1] : null;
    let slot = key === 'cover' ? draft.coverImage : key === 'backcover' ? draft.backCoverImage : slots[key] ?? rawPage?.image;
    if (slot == null && rawPage && typeof rawPage.imageDataUri === 'string') {
      const m = rawPage.imageDataUri.match(/^data:(image\/(?:png|jpeg|webp));base64,/);
      requireInput(Boolean(m));
      slot = {
        dataUri: rawPage.imageDataUri,
        mimeType: m[1],
        hash: rawPage.imageHash,
      };
    }
    if (slot == null) continue;
    requireInput(record(slot) && typeof slot.dataUri === 'string' && typeof slot.mimeType === 'string');
    const prefix = `data:${slot.mimeType};base64,`;
    requireInput(slot.dataUri.startsWith(prefix));
    const { image } = decodeImage(slot.dataUri.slice(prefix.length), slot.mimeType);
    requireInput(slot.hash === image.hash);
    supplied.set(key, image);
  }
  const signature = sha(JSON.stringify([artifact, [...prompts], target, instruction, retryMissingOnly, [...supplied].map(([k, v]) => [k, v.hash])]));
  return { id, artifact, prompts, target, instruction, retryMissingOnly, supplied, signature };
}

function fileFor(book, target, image) {
  return path.join(book.directory, `${target}-${image.hash}.${image.mimeType.slice(6)}`);
}

// A saved draft can be reopened after a restart. Validate ownership against
// this book's server-written files before accepting any reference for upload.
async function restore(book, { supplied }) {
  const verified = new Map();
  // Idle books retain only small hash/MIME records. Recheck the files on
  // every operation, including before reusing a cover as a reference.
  for (const [target, image] of book.images) {
    const bytes = await readFile(fileFor(book, target, image)).catch(() => null);
    if (!bytes || sha(bytes) !== image.hash) continue;
    const dataUri = `data:${image.mimeType};base64,${bytes.toString('base64')}`;
    verified.set(target, Object.freeze({ ...image, dataUri }));
  }
  for (const [target, image] of supplied) {
    if (verified.get(target)?.hash === image.hash) continue;
    const bytes = await readFile(fileFor(book, target, image)).catch(() => null);
    requireInput(bytes && sha(bytes) === image.hash);
    if (!verified.has(target)) verified.set(target, image);
  }
  requireInput(new Set([...verified.values()].map(image => image.hash)).size === verified.size);
  book.images = verified;
}

function targetList(count) {
  return ['cover', ...Array.from({ length: count }, (_, i) => i + 1), 'backcover'];
}

function completedTargets(book) {
  return targetList(book.count).filter(key => book.images.has(key) && !book.failed.has(key));
}

function snapshot(book) {
  const missingTargets = [];
  const pageImages = {};
  for (const key of targetList(book.count)) {
    const image = book.images.get(key);
    if (!image || book.failed.has(key)) missingTargets.push(key);
    if (image && typeof key === 'number') pageImages[key] = image;
  }
  const ok = missingTargets.length === 0;
  return {
    ok, status: ok ? 'complete' : book.images.size ? 'partial' : 'error',
    coverImage: book.images.get('cover') ?? null, backCoverImage: book.images.get('backcover') ?? null,
    pageImages, missingTargets,
    ...(!ok && { error: '还有画面没画好，已为你保留完成的图片，请稍后补画。' }),
  };
}

// Inspect control fields, not the echoed prompt, filenames or inline image data.
const unsafeWarning = /\b(?:preview|unfinished|incomplete|stale|previous|older|earlier|fallback|fell back|wrong turn|not (?:yet |fully )?(?:finish|load|complete|ready)|still (?:generating|loading)|no image|no chatgpt conversation)|预览|未完成|未加载|回退|旧图|错轮/i;
const validConversation = url => typeof url === 'string' && /^https:\/\/chatgpt\.com\/c\/[\w-]{1,128}$/.test(url);
function conversationOf(result) {
  const urls = [result.conversationUrl, result.metadata?.conversation_url, result.metadata?.metadata?.conversation_url].filter(Boolean);
  requireInput(new Set(urls).size <= 1);
  return urls[0];
}

function nonFinal(value, inWarning = false) {
  if (typeof value === 'string') return inWarning && unsafeWarning.test(value.replace(/[_-]+/g, ' '));
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([name, field]) => {
    const key = name.replace(/[\s_-]/g, '').toLowerCase();
    if (/^(?:turn|image|generation)?status$/.test(key)) {
      // PR10's outer "saved" denotes a file write, not the turn status.
      if (field === 'saved' && value.backend === 'chatgpt-web' && value.metadata?.mode === 'direct-typescript-browser') return false;
      return !/^(complete|finished)$/i.test(field);
    }
    if (/^(?:is|has|used)?(?:preview|stale|previous|older|fallback|fallbackfrom|wrongturn|unfinished|incomplete|notfinished|notloaded|historynotloaded)(?:image|turn)?$/.test(key)) {
      return Boolean(field) && field !== 'false';
    }
    if (/^(?:is)?(?:final|finished|complete|historyloaded|turnfinished)$/.test(key)) return field !== true;
    return nonFinal(field, inWarning || /^(?:warnings?|message|code|reason)$/.test(key));
  });
}

export function createPicturebookImagePipeline({
  client = new PicturebookMcpClient(),
  outputRoot = path.join(homedir(), '.local/share/starry/picturebook-images'),
} = {}) {
  const books = new Map();
  const owners = new Map();

  // The manifest is indexed by bookId alone, but image files retain their
  // original [bookId, sourceArtifactId] namespace, including pre-upgrade drafts.
  const manifest = id => path.join(outputRoot, `${sha(id)}.json`);
  const directory = (id, artifact) => path.join(outputRoot, sha(JSON.stringify([id, artifact])));

  async function loadBook(id) {
    let saved;
    try { saved = JSON.parse(await readFile(manifest(id), 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    const { artifact, count, images, completedTargets, collect } = saved;
    requireInput((artifact === '' || validId(artifact)) && Number.isInteger(count) && count >= 10 && count <= 20);
    const targets = targetList(count);
    const book = { id, artifact, count, directory: directory(id, artifact), images: new Map(), failed: new Set(), collect };
    for (const [key, { hash, mimeType }] of images) {
      requireInput(targets.includes(key) && /^[a-f0-9]{64}$/.test(hash) && /^image\/(png|jpeg|webp)$/.test(mimeType));
      book.images.set(key, { hash, mimeType });
      if (!completedTargets.includes(key)) book.failed.add(key);
    }
    if (collect) {
      requireInput(targets.includes(collect.target) && validConversation(collect.url));
      book.failed.add(collect.target);
    }
    return book;
  }

  async function checkpoint(book) {
    const file = manifest(book.id);
    const data = {
      artifact: book.artifact, count: book.count, completedTargets: completedTargets(book),
      images: [...book.images].map(([key, { hash, mimeType }]) => [key, { hash, mimeType }]),
      collect: book.collect,
    };
    // Readers see either the last complete checkpoint or the new one, never
    // a partially written JSON file. Image bytes are immutable and written first.
    await writeFile(file + '.tmp', JSON.stringify(data), { mode: 0o600 });
    await rename(file + '.tmp', file);
  }

  async function getBookProgress(bookId) {
    requireInput(validId(bookId));
    const book = await loadBook(bookId);
    if (!book) return null;
    await restore(book, { supplied: new Map() });
    const { status, coverImage, backCoverImage, pageImages, missingTargets } = snapshot(book);
    return { ok: true, bookId, status, completedTargets: completedTargets(book), missingTargets, coverImage, backCoverImage, pageImages };
  }

  function rememberConversation(book, url) {
    if (!url) return;
    requireInput(validConversation(url));
    const session = books.get(book.id);
    requireInput(!owners.has(url) || owners.get(url) === session);
    requireInput(!session.url || session.url === url);
    owners.set(url, session);
    session.url = url;
  }

  async function draw(book, target, prompt) {
    const cover = book.images.get('cover');
    const referenceImages = cover ? [fileFor(book, 'cover', cover)] : [];
    let result;
    if (!book.collect) {
      result = await client.generateImage({ prompt, referenceImages, conversationUrl: books.get(book.id).url });
      const url = conversationOf(result);
      rememberConversation(book, url);
      if (result.timedOut || nonFinal(result)) {
        book.failed.add(target);
        requireInput(url);
        book.collect = { target, url };
        await checkpoint(book);
      }
    }
    if (book.collect) {
      // collect_images reads only the latest turn. Do not advance this chat
      // or submit a second paid generation while that turn is unresolved.
      requireInput(book.collect.target === target);
      rememberConversation(book, book.collect.url);
      result = await client.collectImages(book.collect.url);
      rememberConversation(book, conversationOf(result));
      requireInput(!result.timedOut && !nonFinal(result));
    }
    requireInput(result.image);
    const { image, bytes } = decodeImage(result.image.data, result.image.mimeType);
    // A stale collect or duplicate image is not another completed illustration.
    requireInput(![...book.images.values()].some(old => old.hash === image.hash));
    const file = fileFor(book, target, image);
    await writeFile(file, bytes, { flag: 'wx', mode: 0o600 }).catch(async error => {
      if (error.code !== 'EEXIST' || sha(await readFile(file)) !== image.hash) throw error;
    });
    book.images.set(target, image);
    book.failed.delete(target);
    book.collect = undefined;
    return image;
  }

  async function run(request) {
    const { id, artifact, prompts, target, instruction, retryMissingOnly } = request;
    const count = prompts.size - 2;
    const book = await loadBook(id) ?? {
      id, artifact, count, directory: directory(id, artifact), images: new Map(), failed: new Set(),
    };
    requireInput(book.artifact === artifact && book.count === count);
    await restore(book, request);
    await mkdir(book.directory, { recursive: true, mode: 0o700 });
    await checkpoint(book);
    if (target !== undefined) {
      const before = new Map(book.images);
      let image;
      try {
        const prompt = prompts.get(target) + (instruction ? `\n重画要求：${instruction}` : '\n重新构图绘制这一页。');
        image = await draw(book, target, prompt);
      } catch {
        await checkpoint(book);
        return { ...snapshot(book), ok: false, status: 'error', target, error: '这次重画没有成功，原来的图片已保留。' };
      }
      await checkpoint(book);
      const unchangedCheck = [...before].every(([k, old]) => k === target || book.images.get(k) === old);
      return { ok: true, target, image, unchangedCheck };
    }
    const pending = book.collect?.target;
    const keys = [...prompts.keys()].filter(key => key !== pending);
    if (pending !== undefined) keys.unshift(pending);
    for (const key of keys) {
      if ((retryMissingOnly || pending !== undefined) && book.images.has(key) && !book.failed.has(key)) continue;
      try { await draw(book, key, prompts.get(key)); }
      catch { book.failed.add(key); }
      await checkpoint(book);
      if (book.collect || (key === 'cover' && !book.images.has('cover'))) break;
    }
    return snapshot(book);
  }

  function enqueue(body, redraw) {
    if (!imageMcpEnabled()) return Promise.resolve(disabledResult);
    const request = inputOf(body, redraw);
    const { id, signature } = request;
    if (!books.has(id)) books.set(id, { pending: new Map(), tail: Promise.resolve() });
    const book = books.get(id);
    if (book.pending.has(signature)) return book.pending.get(signature);
    const job = book.tail.then(() => run(request)).finally(() => book.pending.delete(signature));
    book.pending.set(signature, job);
    book.tail = job.then(() => {}, () => {});
    return job;
  }

  return {
    async status() {
      const enabled = imageMcpEnabled();
      const { configured, ready } = await client.backendStatus().catch(() => ({ configured: false, ready: false }));
      const message = !enabled ? '生图服务尚未启用，当前仅可生成文字分镜'
        : ready ? '可以开始绘制插画了。' : '生图服务还没准备好，请稍后再试。';
      return { ok: true, enabled, configured, ready, message };
    },
    getBookProgress,
    generateBook: body => enqueue(body, false),
    redrawSinglePage: body => enqueue(body, true),
    close: () => client.close(),
  };
}
