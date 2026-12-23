import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import http from 'node:http';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPicturebookDraft } from '../src/lib/picturebook/storage.ts';
import { PicturebookMcpClient } from '../scripts/mcp-picturebook-client.mjs';
import { createPicturebookImagePipeline } from '../scripts/picturebook-image-pipeline.mjs';
import { createDeepSeekTestServer } from '../scripts/deepseek-test-server.mjs';
import {
  normalizeFormInput, buildPicturebookDraft, buildPicturebookGenerateMessages,
} from '../scripts/deepseek-picturebook-utils.mjs';

const fake = fileURLToPath(new URL('./fixtures/fake-mcp-server.mjs', import.meta.url));
const local = path.join(homedir(), '.local/share/starry/gpt-image-2-mcp/mcporter.json');
const generate = 'image/generate-book';
const redraw = 'image/redraw-page';
const progress = id => `image/progress?bookId=${encodeURIComponent(id)}`;
const imageDirectories = async root => (await readdir(root, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const allImages = result => [result.coverImage, ...Object.values(result.pageImages), result.backCoverImage];
const withImages = (draft, { coverImage, backCoverImage, pageImages }) => ({ ...draft, coverImage, backCoverImage, pageImages });

function draft(id = 'winter', count = 10) {
  const input = { nickname: '学生昵称', storyIdea: 'STUDENT_PRIVATE', mode: 'custom', pageCount: count, style: 'layered-paper' };
  const fields = {
    title: id, synopsis: '小熊去找星星', backCoverNote: '星星晚安',
    characters: [{ name: '小熊', appearance: '圆耳朵', outfit: '蓝围巾' }],
    pages: Array.from({ length: count }, (_, index) => ({
      pageNumber: index + 1, text: `小熊走了${index + 1}步。`, visualDescription: `树林里亮起第${index + 1}颗星星`,
    })),
  };
  // Old drafts bypass *new creation* validation, just as IndexedDB loads do.
  const prompt = count >= 10 ? buildPicturebookGenerateMessages(input).basePrompt : '';
  return buildPicturebookDraft(fields, input, { draftId: id, sourceArtifactId: `art_${id}`, prompt });
}

function setEnv(t, name, value) {
  const previous = process.env[name];
  const set = v => { if (v === undefined) delete process.env[name]; else process.env[name] = v; };
  set(value);
  t.after(() => set(previous));
}
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}
const close = server => new Promise(resolve => server.close(resolve));
async function fixture(t, scenario = 'normal', enabled = true) {
  setEnv(t, 'PICTUREBOOK_IMAGE_MCP_ENABLED', enabled ? '1' : undefined);
  const dir = await mkdtemp(path.join(tmpdir(), 'starry-picturebook-test-'));
  const trace = path.join(dir, 'calls.jsonl');
  const outputRoot = path.join(dir, 'books');
  const logDir = path.join(dir, 'logs');
  const calls = () => existsSync(trace) ? readFileSync(trace, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
  const fakeClient = (mode = scenario) => new PicturebookMcpClient(() => ({ command: process.execPath, args: [fake, trace, mode] }));
  const client = fakeClient();
  const pipeline = (client = fakeClient()) => createPicturebookImagePipeline({ client, outputRoot });
  const active = pipeline(client);
  const server = createDeepSeekTestServer({ imagePipeline: active, logDir });
  const base = await listen(server);
  t.after(async () => {
    await close(server);
    await rm(dir, { force: true, recursive: true });
  });
  const request = async (route, body, status = 200, headers = {}) => {
    const response = await fetch(`${base}/api/picturebook/${route}`, body === undefined ? { headers } : {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
    const raw = await response.text();
    assert.doesNotMatch(raw, /TOKEN_SECRET|\/private\/fake|cookie=|chatgpt\.com|\/Users\/|stackTrace|sk-secret/i);
    assert.equal(response.status, status, raw.slice(0, 200));
    return JSON.parse(raw);
  };
  return { request, calls, outputRoot, logDir, pipeline, fakeClient, client, active, base };
}

test('本机 PR10 只读 initialize + backend_status，禁用时绝不调用生成工具', { skip: !existsSync(local) }, async t => {
  setEnv(t, 'PICTUREBOOK_IMAGE_MCP_ENABLED', undefined);
  const client = new PicturebookMcpClient();
  t.after(() => client.close());
  const status = await client.backendStatus();
  assert.deepEqual(Object.keys(status), ['configured', 'ready']);
  assert.equal(typeof status.configured, 'boolean');
  assert.equal(typeof status.ready, 'boolean');
});

test('默认关闭：不依赖文字服务、返回准确提示且两个 POST 都不调用工具', async t => {
  const { request, calls, logDir } = await fixture(t, 'normal', false);
  for (const route of [generate, redraw]) {
    assert.deepEqual(await request(route, {}, 503), {
      ok: false, code: 'IMAGE_MCP_DISABLED', error: '生图功能尚未启用，已为你保留当前故事和已生成的图片。',
    });
  }
  assert.deepEqual(calls(), []);
  assert.deepEqual(await request('image/status'), {
    ok: true, enabled: false, configured: true, ready: true, message: '生图服务尚未启用，当前仅可生成文字分镜',
  });
  assert.deepEqual(calls(), [{ name: 'backend_status' }]);
  assert.equal(existsSync(logDir), false);
});

test('10+2 离线完整接线：PNG、JPEG、WebP 字节、哈希、封面引用及独立槽位', async t => {
  const { request, calls, outputRoot, logDir } = await fixture(t, 'mixed');
  const book = draft();
  assert.deepEqual([book.coverImage, book.pageImages, book.backCoverImage], [null, {}, null]);
  const result = await request(generate, { draft: book });
  assert.equal(result.ok, true);
  assert.equal(result.status, 'complete');
  assert.deepEqual(result.missingTargets, []);
  const images = allImages(result);
  assert.equal(images.length, 12);
  assert.equal(new Set(images.map(image => image.hash)).size, 12);
  assert.deepEqual(new Set(images.map(image => image.mimeType)), new Set(['image/png', 'image/jpeg', 'image/webp']));
  for (const image of images) {
    assert.deepEqual(Object.keys(image).sort(), ['dataUri', 'hash', 'mimeType']);
    const [prefix, data] = image.dataUri.split(',');
    assert.equal(prefix, `data:${image.mimeType};base64`);
    assert.equal(image.hash, digest(Buffer.from(data, 'base64')));
  }
  const trace = calls();
  assert.deepEqual(trace.map(e => e.hash), images.map(image => image.hash));
  assert.equal(trace[0].mode, 'new');
  assert.deepEqual(trace[0].refs, []);
  assert.ok(trace.every(e => !e.privateData));
  assert.ok(trace.slice(1).every(e => e.mode === 'continue' && e.refs.length === 1 && e.refs[0].hash === result.coverImage.hash));
  const directories = await imageDirectories(outputRoot);
  assert.equal(directories.length, 1);
  assert.equal((await readdir(path.join(outputRoot, directories[0]))).length, 12);
  assert.equal(existsSync(logDir), false);
});

test('新建和生图拒绝短书，默认 10 页，合法自定模式可超过 10 页', async t => {
  const { request, calls } = await fixture(t);
  const input = { nickname: '星星', storyIdea: '云朵' };
  for (const pageCount of [0, 4, '8', 9, 9.5]) {
    assert.throws(() => normalizeFormInput({ ...input, pageCount }), /10.*正文/);
  }
  assert.equal(normalizeFormInput(input).pageCount, 10);
  assert.equal(normalizeFormInput({ ...input, mode: 'quick', pageCount: 10 }).pageCount, 10);
  assert.equal(normalizeFormInput({ ...input, mode: 'custom', pageCount: 20 }).pageCount, 20);
  assert.throws(() => normalizeFormInput({ ...input, mode: 'custom', pageCount: 21 }), /20/);
  const result = await request('generate', { input: { ...input, mode: 'custom', pageCount: 9 } }, 400);
  assert.match(result.error, /10.*正文/);
  for (const route of [generate, redraw]) {
    assert.match((await request(route, { draft: draft('old', 8) }, 400)).error, /10.*正文/);
  }
  assert.deepEqual(calls(), []);
});

test('旧版 4 页草稿可在不补图、不调用新建校验的情况下从存储载入', async t => {
  const old = draft('saved', 4);
  delete old.coverImage;
  delete old.pageImages;
  delete old.backCoverImage;
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const success = result => {
    const request = { result };
    queueMicrotask(() => request.onsuccess());
    return request;
  };
  const store = { get: id => success(id === old.id ? structuredClone(old) : null) };
  const db = { transaction: () => ({ objectStore: () => store }), close() {} };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open: () => success(db) } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
    else delete globalThis.indexedDB;
  });
  assert.deepEqual(await loadPicturebookDraft(old.id), old);
});

test('模拟文字新建 10 页，原样交给生图入口，保留草稿标识', async t => {
  const { request, calls } = await fixture(t);
  const expected = draft('created');
  const upstream = http.createServer((req, res) => {
    req.resume();
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(expected) } }] }));
  });
  setEnv(t, 'DEEPSEEK_BASE_URL', await listen(upstream));
  setEnv(t, 'DEEPSEEK_API_KEY', 'fake-local-only');
  t.after(() => close(upstream));
  const result = await request('generate', { input: expected.input, draftId: expected.id, sourceArtifactId: expected.sourceArtifactId });
  assert.equal(result.draft.id, expected.id);
  assert.equal(result.draft.sourceArtifactId, expected.sourceArtifactId);
  assert.equal(calls().length, 0);
  const images = await request(generate, { draft: result.draft });
  assert.equal(images.status, 'complete');
  assert.equal(calls().length, 12);
});

test('旧书与带图新书仅改字：本地模拟文字接口，图片不上传、不写日志、不触发生图', async t => {
  const { request, calls, logDir } = await fixture(t);
  const payloads = [];
  const upstream = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    payloads.push(body);
    const content = JSON.stringify({ pages: [{ pageNumber: 1, text: '小熊回家了。' }] });
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  setEnv(t, 'DEEPSEEK_BASE_URL', await listen(upstream));
  setEnv(t, 'DEEPSEEK_API_KEY', 'fake-local-only');
  t.after(() => close(upstream));
  for (const count of [4, 10]) {
    const book = draft('story', count);
    const marker = { dataUri: 'data:image/png;base64,STUDENT_PRIVATE_BYTES' };
    book.coverImage = marker;
    book.pages[0].image = marker;
    book.pageImages[1] = marker;
    const result = await request('revise', { draft: book, scope: { targets: ['text'], pageNumbers: [1], instruction: '回家' } });
    assert.deepEqual(result.changedParts, ['pages[1].text']);
    assert.equal(result.draft.pages[0].text, '小熊回家了。');
    assert.deepEqual(result.draft.pages[0].image, marker);
    assert.deepEqual(result.draft.pageImages[1], marker);
    assert.deepEqual(result.draft.coverImage, marker);
  }
  assert.equal(payloads.length, 2);
  assert.doesNotMatch(payloads.join(''), /STUDENT_PRIVATE_BYTES/);
  for (const file of await readdir(logDir)) assert.doesNotMatch(readFileSync(path.join(logDir, file), 'utf8'), /STUDENT_PRIVATE_BYTES/);
  assert.deepEqual(calls(), []);
});

test('精确重画单页，其他 11 张 dataUri 和哈希不变；支持两端封面与对象页码', async t => {
  const { request, calls } = await fixture(t);
  const book = draft();
  const original = await request(generate, { draft: book });
  const result = await request(redraw, { draft: withImages(book, original), target: 6, instruction: '天空多一颗星' });
  assert.equal(result.unchangedCheck, true);
  assert.equal(result.target, 6);
  assert.notEqual(result.image.hash, original.pageImages[6].hash);
  const after = await request(generate, { draft: book, retryMissingOnly: true });
  const expected = structuredClone(original);
  expected.pageImages[6] = result.image;
  assert.deepEqual(after, expected);
  assert.equal(calls().length, 13);
  for (const target of ['cover', 'backcover', { pageNumber: 1 }]) {
    assert.equal((await request(redraw, { draft: book, target })).unchangedCheck, true);
  }
  assert.equal(calls().length, 16);
});

test('两书并发：独立队列、不同会话和输出目录，不串图或交叉上传封面', async t => {
  const { request, calls, outputRoot } = await fixture(t);
  const books = [draft('Alpha'), draft('alpha', 11)];
  const results = await Promise.all(books.map(draft => request(generate, { draft })));
  const dirs = await imageDirectories(outputRoot);
  assert.equal(dirs.length, 2);
  const all = calls();
  assert.ok(all.every(e => e.session === e.title));
  for (const [i, book] of books.entries()) {
    const own = all.filter(e => e.session === book.title);
    assert.equal(own.length, book.pages.length + 2);
    assert.equal(own.filter(e => e.mode === 'new').length, 1);
    assert.deepEqual(own.map(e => e.hash), allImages(results[i]).map(image => image.hash));
    assert.ok(own.slice(1).every(e => e.refs[0].hash === results[i].coverImage.hash));
    assert.ok(dirs.includes(own[1].refs[0].directory));
  }
  assert.equal(new Set(results.flatMap(allImages).map(image => image.hash)).size, 25);
});

test('超时原会话 collect 优先，部分成功可重启恢复，只补缺页', async t => {
  const { request, calls, pipeline } = await fixture(t, 'recover');
  const book = draft();
  const partial = await request(generate, { draft: book });
  assert.equal(partial.ok, false);
  assert.equal(partial.status, 'partial');
  assert.deepEqual(partial.missingTargets, [7]);
  assert.equal(allImages(partial).length, 11);
  assert.deepEqual(calls().filter(e => e.target === 3).map(e => e.name), ['generate_image', 'collect_images']);
  const retry = await request(generate, { draft: withImages(book, partial), retryMissingOnly: true });
  assert.equal(retry.status, 'complete');
  assert.deepEqual(calls().slice(13).map(e => e.target), [7]);
  assert.equal(calls().length, 14);
  for (const [key, image] of Object.entries(partial.pageImages)) assert.deepEqual(retry.pageImages[key], image);
  assert.deepEqual(partial.coverImage, retry.coverImage);
  assert.deepEqual(partial.backCoverImage, retry.backCoverImage);
  const restarted = pipeline();
  try {
    assert.deepEqual(await restarted.generateBook({ draft: withImages(book, retry), retryMissingOnly: true }), retry);
    assert.equal(calls().length, 14);
  } finally { restarted.close(); }
});

test('合法 PNG 带 PR10 未完成预览警告：不写入封面或完成记录', async t => {
  const { request, calls, outputRoot } = await fixture(t, 'preview');
  const book = draft();
  const result = await request(generate, { draft: book }, 502);
  assert.equal(result.status, 'error');
  assert.equal(result.coverImage, null);
  assert.equal(result.missingTargets.length, 12);
  assert.deepEqual(calls().map(e => e.name), ['generate_image']);
  const [dir] = await imageDirectories(outputRoot);
  assert.deepEqual(await readdir(path.join(outputRoot, dir)), []);
  const saved = await request(progress(book.id));
  assert.deepEqual(saved.completedTargets, []);
  assert.equal(saved.coverImage, null);
  assert.deepEqual(saved.missingTargets, result.missingTargets);
});

test('未加载历史、回退旧图：重画和原会话取回均拒收，保留已通过的原图', async t => {
  const { request, calls, outputRoot } = await fixture(t, 'history');
  const book = draft();
  const original = await request(generate, { draft: book });
  const result = await request(redraw, { draft: book, target: 6 }, 502);
  assert.equal(result.status, 'error');
  assert.deepEqual(allImages(result), allImages(original));
  const saved = await request(progress(book.id));
  assert.equal(saved.status, 'partial');
  assert.deepEqual(saved.missingTargets, [6]);
  assert.deepEqual(saved.pageImages[6], original.pageImages[6]);
  assert.deepEqual(calls().slice(12).map(e => e.name), ['generate_image', 'collect_images']);
  const [dir] = await imageDirectories(outputRoot);
  assert.equal((await readdir(path.join(outputRoot, dir))).length, 12);
});

test('预览带会话标识：仅采纳 collect_images 返回的干净终图', async t => {
  const { request, calls } = await fixture(t, 'collect-clean');
  const result = await request(generate, { draft: draft() });
  assert.equal(result.status, 'complete');
  const turn = calls().filter(e => e.target === 3);
  assert.deepEqual(turn.map(e => e.name), ['generate_image', 'collect_images']);
  assert.notEqual(result.pageImages[3].hash, turn[0].hash);
  assert.equal(result.pageImages[3].hash, turn[1].hash);
  assert.equal(calls().length, 13);
});

test('取回仍为错轮：停在原回合，补缺只再取回，绝不重发生成或推进会话', async t => {
  const { request, calls, pipeline, client } = await fixture(t, 'collect-dirty');
  const book = draft();
  const first = await request(generate, { draft: book });
  assert.equal(first.status, 'partial');
  assert.equal(first.pageImages[3], undefined);
  assert.deepEqual(first.missingTargets, [3, 4, 5, 6, 7, 8, 9, 10, 'backcover']);
  const saved = await request(progress(book.id));
  assert.deepEqual(saved.completedTargets, ['cover', 1, 2]);
  // Fresh pipeline, same simulated remote conversation: only the on-disk
  // checkpoint can tell it which turn to collect instead of generating again.
  const restarted = pipeline(client);
  assert.deepEqual(await restarted.generateBook({ draft: book, retryMissingOnly: true }), first);
  assert.deepEqual(calls().map(e => [e.name, e.target]), [
    ['generate_image', 'cover'], ['generate_image', 1], ['generate_image', 2], ['generate_image', 3],
    ['collect_images', 3], ['collect_images', 3],
  ]);
});

test('图块与嵌套元数据非终图标记逐个拦截，正常 PR10 saved 封装与无关警告可通过', async t => {
  const { request, calls } = await fixture(t, 'markers');
  const result = await request(generate, { draft: draft() });
  assert.deepEqual(result.missingTargets, [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(Object.keys(result.pageImages), ['9', '10']);
  assert.equal(calls().length, 12);
});

test('Skill V2.4：封面、正文、封底与重画均使用正方形无字画面、排版留白和全书造型画风约束', async t => {
  const { request, calls } = await fixture(t, 'prompt');
  const book = draft();
  await request(generate, { draft: book });
  await request(redraw, { draft: book, target: 1 });
  assert.equal(calls().length, 13);
  for (const { prompt } of calls()) {
    assert.match(prompt, /正方形 1:1/);
    assert.match(prompt, /纯无字画面.*文字、标题或水印/);
    assert.match(prompt, /顶部或底部留白.*文字安全区.*排版叠加文字/);
    assert.match(prompt, /全书画风与参考图保持一致.*固定角色造型.*圆耳朵.*蓝围巾/);
    assert.doesNotMatch(prompt, /学生昵称|学生年龄|STUDENT_PRIVATE/);
  }
});

test('客户端超时断线：逐图检查点实时可读，冷启动无草稿图片也只补缺页', { timeout: 10000 }, async t => {
  const { base, client, active, pipeline, fakeClient, request, calls } = await fixture(t, 'disconnect');
  const book = draft();
  const body = { draft: book };
  const arrived = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const draw = client.generateImage.bind(client);
  t.mock.method(client, 'generateImage', async args => {
    if (args.prompt.includes('正文第3页')) {
      arrived.resolve();
      await resume.promise;
    }
    return draw(args);
  });
  const controller = new AbortController();
  const post = fetch(`${base}/api/picturebook/${generate}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal,
  });
  await arrived.promise;
  const inFlight = active.generateBook(body); // join the original job, not another generation
  const restarted = pipeline(fakeClient('normal'));
  t.after(() => restarted.close());
  try {
    controller.abort(new DOMException('client timeout', 'TimeoutError'));
    await assert.rejects(post, { name: 'TimeoutError' });
    const partial = await request(progress(book.id));
    assert.deepEqual(Object.keys(partial).sort(), [
      'backCoverImage', 'bookId', 'completedTargets', 'coverImage', 'missingTargets', 'ok', 'pageImages', 'status',
    ]);
    assert.equal(partial.bookId, book.id);
    assert.equal(partial.status, 'partial');
    assert.deepEqual(partial.completedTargets, ['cover', 1, 2]);
    assert.deepEqual(partial.missingTargets, [3, 4, 5, 6, 7, 8, 9, 10, 'backcover']);
    assert.deepEqual([partial.coverImage.hash, partial.pageImages[1].hash, partial.pageImages[2].hash], calls().map(e => e.hash));
    assert.deepEqual(await restarted.getBookProgress(book.id), partial);
    assert.equal(calls().length, 3);
  } finally {
    resume.resolve();
  }
  const finished = await inFlight;
  assert.deepEqual(finished.missingTargets, [7]);
  const restored = await restarted.getBookProgress(book.id);
  assert.equal(restored.completedTargets.length, 11);
  assert.deepEqual(allImages(restored), allImages(finished));
  assert.equal(calls().length, 12);
  await assert.rejects(restarted.generateBook({ draft: { ...book, sourceArtifactId: 'other' }, retryMissingOnly: true }));
  const retry = await restarted.generateBook({ draft: book, retryMissingOnly: true });
  assert.equal(retry.status, 'complete');
  assert.deepEqual(calls().slice(12).map(e => e.target), [7]);
  const complete = await request(progress(book.id));
  assert.equal(complete.completedTargets.length, 12);
  assert.deepEqual(complete.missingTargets, []);
  assert.deepEqual(allImages(complete), allImages(retry));
  for (const [key, image] of Object.entries(restored.pageImages)) assert.deepEqual(complete.pageImages[key], image);
  assert.deepEqual(complete.coverImage, restored.coverImage);
  assert.deepEqual(complete.backCoverImage, restored.backCoverImage);
  assert.deepEqual(await request(generate, { draft: book, retryMissingOnly: true }), retry);
  assert.equal(calls().length, 13);
});

test('只读进度校验 bookId、本机来源和方法，未启用生成时也不调用 MCP、不创建文件', async t => {
  const { request, outputRoot, calls } = await fixture(t, 'normal', false);
  for (const route of ['image/progress', progress(''), progress('../x'), progress('x'.repeat(65)), 'image/progress?bookId=x&bookId=y']) {
    await request(route, undefined, 400);
  }
  await request(progress('missing'), undefined, 404);
  await request(progress('missing'), undefined, 403, { origin: 'https://outside.invalid' });
  await request(progress('missing'), {}, 405);
  assert.equal(existsSync(outputRoot), false);
  assert.deepEqual(calls(), []);
});

test('同书在途相同签名合并，不同指令和目标按队列执行', async t => {
  const { request, calls } = await fixture(t, 'slow');
  const body = { draft: draft() };
  const [a, b] = await Promise.all([request(generate, body), request(generate, body)]);
  assert.deepEqual(a, b);
  assert.equal(calls().length, 12);
  const jobs = [1, 1, 2].map(target => request(redraw, { ...body, target }));
  const [first, second] = await Promise.all(jobs);
  assert.deepEqual(first, second);
  assert.deepEqual(calls().slice(12).map(e => e.target), [1, 2]);
});

test('拒绝路径、命令、非法 ID、跨书引用、跨源调用、越界页码，不产生额外工具请求', async t => {
  const { request, calls } = await fixture(t);
  const book = draft();
  const original = await request(generate, { draft: book });
  for (const id of ['../abc', '太长', 'a'.repeat(65), '', 777, 'x/y', 'x\n']) {
    await request(generate, { draft: { ...book, id } }, 400);
  }
  for (const body of [
    { draft: { ...book, bookId: '../escape' } }, { draft: book, reference_images: ['other'] },
    { draft: { ...book, referenceImages: [original.coverImage] } }, { draft: { ...book, command: 'echo' } },
    { draft: { ...book, title: '/tmp/input.png' } }, { draft: { ...book, sourceArtifactId: 'other' } },
    { draft: { ...book, pages: book.pages.map(p => ({ ...p, imagePath: 'abc' })) } },
    { draft: { ...book, coverImage: { ...original.coverImage, dataUri: 'file:///private/fake' } } },
    { draft: { ...book, coverImage: { ...original.coverImage, hash: '0'.repeat(64) } } },
    { draft: withImages(draft('other'), original), retryMissingOnly: true },
    { draft: { ...book, pages: [...book.pages.slice(0, 9), book.pages[0]] } },
  ]) await request(generate, body, 400);
  for (const target of [0, 11, '1', 'front', { pageNumber: 1, path: '/tmp' }]) await request(redraw, { draft: book, target }, 400);
  await request(redraw, { draft: book, target: 1, instruction: '$(echo hi)' }, 400);
  await request(generate, { draft: book }, 403, { origin: 'https://outside.invalid' });
  assert.equal(calls().length, 12);
});

test('上游非法格式、声明类型不符、超 10MB、重复图都不算完成，正确页仍保留', async t => {
  const { request, outputRoot } = await fixture(t, 'invalid');
  const result = await request(generate, { draft: draft() });
  assert.equal(result.status, 'partial');
  assert.deepEqual(result.missingTargets, [1, 2, 3, 4]);
  assert.equal(Object.keys(result.pageImages).length, 6);
  const [dir] = await imageDirectories(outputRoot);
  assert.equal((await readdir(path.join(outputRoot, dir))).length, 8);
});

test('封面失败返回所有缺页且不伪造成功，重画失败须完整保留原图', async t => {
  const failed = await fixture(t, 'failed');
  const book = draft();
  const empty = await failed.request(generate, { draft: book }, 502);
  assert.equal(empty.status, 'error');
  assert.equal(empty.missingTargets.length, 12);
  assert.equal(empty.coverImage, null);
  assert.deepEqual(empty.pageImages, {});
  const { request } = await fixture(t, 'redraw-fail');
  const before = await request(generate, { draft: book });
  const failure = await request(redraw, { draft: book, target: 6 }, 502);
  assert.equal(failure.ok, false);
  assert.deepEqual(allImages(failure), allImages(before));
  assert.deepEqual(await request(generate, { draft: book, retryMissingOnly: true }), before);
});
