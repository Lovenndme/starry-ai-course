// Isolated stdio peer for the Node tests. No SDK, browser, network or account.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { crc32, deflateSync } from 'node:zlib';

const [trace, scenario] = process.argv.slice(2);
const sessions = new Map();
const previous = new Map();
const hash = data => createHash('sha256').update(data).digest('hex');
const record = entry => appendFileSync(trace, `${JSON.stringify(entry)}\n`);
let initialized = false;
let sequence = 0;

function uint32(n) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(n);
  return bytes;
}
function chunk(type, bytes) {
  const body = Buffer.concat([Buffer.from(type), bytes]);
  return Buffer.concat([uint32(bytes.length), body, uint32(crc32(body))]);
}
function png(seed) {
  const pixel = Buffer.from(hash(seed).slice(0, 6), 'hex');
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([uint32(1), uint32(1), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(Buffer.concat([Buffer.from([0]), pixel]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
// Independently encoded solid 2x2 JPEG and WebP samples.
const jpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ4BkJv/2Q==';
const webp = 'UklGRjoAAABXRUJQVlA4IC4AAADQAQCdASoCAAIAAUAmJaACdLoB+AADsAD+54v/+oM+Js8TZ89v/5+Z3bi/nMAA';

function tool(name, args) {
  if (!initialized) throw Error();
  if (name === 'backend_status') {
    record({ name });
    return { structuredContent: { selected_backend: 'chatgpt-web', statuses: [
      { backend: 'chatgpt-web', configured: true, ready: true, message: '/private/fake TOKEN_SECRET' },
    ] }, content: [] };
  }
  if (!['generate_image', 'collect_images'].includes(name) || args.n !== 1 || args.return_images !== 'inline') throw Error();
  let url = args.conversation_url;
  if (name === 'generate_image') {
    if (args.backend !== 'chatgpt-web' || args.conversation_mode !== (url ? 'continue' : 'new')) throw Error();
    if (!url) {
      url = `https://chatgpt.com/c/fake-${sessions.size + 1}`;
      sessions.set(url, { title: args.prompt.match(/《(.*?)》/)[1] });
    }
  }
  const session = sessions.get(url);
  if (!session) throw Error();
  let entry;
  if (name === 'generate_image') {
    const target = args.prompt.includes('\n封面：') ? 'cover' : args.prompt.includes('\n封底：') ? 'backcover'
      : Number(args.prompt.match(/正文第(\d+)页/)[1]);
    const refs = args.reference_images.map(file => {
      if (!path.resolve(file).startsWith(`${path.dirname(trace)}${path.sep}`)) throw Error();
      return { directory: path.basename(path.dirname(file)), hash: hash(readFileSync(file)) };
    });
    entry = { name, target, refs, session: session.title, title: args.prompt.match(/《(.*?)》/)[1],
      privateData: /学生昵称|学生年龄|STUDENT_PRIVATE/.test(args.prompt), mode: args.conversation_mode };
    if (scenario === 'prompt') entry.prompt = args.prompt;
    session.last = entry;
  } else entry = { name, session: session.title, target: session.last.target };
  const key = `${name}-${session.title}-${entry.target}`;
  const first = !previous.has(key);
  previous.set(key, true);
  if (scenario === 'recover' && name === 'generate_image' && first && entry.target === 3) {
    record(entry);
    return { isError: true, content: [{ type: 'text', text: `Timed out. conversation_url: ${url} /private/fake TOKEN_SECRET` }] };
  }
  if ((scenario === 'recover' && first && entry.target === 7) || (scenario === 'disconnect' && entry.target === 7) || scenario === 'failed' ||
      (scenario === 'redraw-fail' && !first)) {
    record(entry);
    return { isError: true, content: [{ type: 'text', text: '/private/fake TOKEN_SECRET Error: Cookie=sk-secret' }] };
  }
  let data = png(`${session.title}/${entry.target}/${++sequence}`).toString('base64');
  let mimeType = 'image/png';
  if (scenario === 'mixed' && sequence === 1) { data = jpeg; mimeType = 'image/jpeg'; }
  if (scenario === 'mixed' && sequence === 2) { data = webp; mimeType = 'image/webp'; }
  if (scenario === 'invalid' && entry.target === 1) data = Buffer.from('<svg/>').toString('base64');
  if (scenario === 'invalid' && entry.target === 2) mimeType = 'image/webp';
  if (scenario === 'invalid' && entry.target === 3) data = Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64');
  if (scenario === 'invalid' && entry.target === 4) data = session.cover;
  if (entry.target === 'cover') session.cover = data;
  record({ ...entry, hash: hash(Buffer.from(data, 'base64')) });
  const summary = {
    status: 'saved', backend: 'chatgpt-web', conversation_url: url, warnings: [],
    metadata: { mode: 'direct-typescript-browser' }, output_dir: '/private/fake TOKEN_SECRET',
  };
  const preview = 'The ChatGPT turn had not finished at the deadline, so the saved image may be a preview.';
  if (scenario === 'preview') {
    delete summary.conversation_url;
    summary.warnings.push(preview);
  }
  if (scenario === 'history' && entry.target === 6 && (!first || name === 'collect_images')) {
    summary.warnings.push(name === 'generate_image'
      ? 'The ChatGPT conversation history did not finish loading before the prompt was sent.'
      : 'The latest ChatGPT reply has no image (empty reply); saved the most recent earlier image instead.');
  }
  if (scenario.startsWith('collect-') && entry.target === 3) {
    if (name === 'generate_image') summary.warnings.push(preview);
    else if (scenario === 'collect-dirty') summary.metadata.warnings = ['wrong turn: fallback to older image'];
    else summary.metadata.status = 'finished';
  }
  const image = { type: 'image', data, mimeType };
  if (scenario === 'markers') {
    delete summary.conversation_url;
    if (entry.target === 1) image.isPreview = true;
    if (entry.target === 2) summary.status = 'generating';
    if (entry.target === 3) summary.metadata.status = 'pending';
    if (entry.target === 4) summary.metadata.is_stale = true;
    if (entry.target === 5) summary.warnings.push('history not loaded');
    if (entry.target === 6) summary.metadata.images = [{ isFinal: false }];
    if (entry.target === 7) summary.warnings.push('previous turn');
    if (entry.target === 8) summary.warnings.push('unfinished');
    if (entry.target === 9) summary.status = 'complete';
    if (entry.target === 10) summary.warnings.push('The chatgpt-web backend ignored: size.');
  }
  return { structuredContent: summary, content: [image, { type: 'text', text: JSON.stringify(summary) }] };
}

for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  if (method === 'notifications/initialized') { initialized = true; continue; }
  try {
    const result = method === 'initialize'
      ? { protocolVersion: params.protocolVersion, serverInfo: { name: 'gpt-image-2-mcp', version: '0.3.0' }, capabilities: { tools: {} } }
      : tool(params.name, params.arguments);
    if (scenario === 'slow') await new Promise(resolve => setTimeout(resolve, 5));
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`);
  } catch {
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32602, message: 'TOKEN_SECRET' } })}\n`);
  }
}
