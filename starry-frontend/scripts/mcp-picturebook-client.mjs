import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

const INSTALL = path.join(homedir(), '.local/share/starry/gpt-image-2-mcp');
const BACKEND = 'chatgpt-web';
const PROTOCOL = '2025-06-18';
const unavailable = () => new Error('暂时连不上生图服务，请稍后再试。');
export const imageMcpEnabled = () => process.env.PICTUREBOOK_IMAGE_MCP_ENABLED === '1';

// Only the installed PR10 adapter. Never resolve an npm package or start a shell.
async function localCommand() {
  const config = JSON.parse(await readFile(path.join(INSTALL, 'mcporter.json'), 'utf8'));
  const { command, args } = config.mcpServers['starry-gpt-image'];
  if (command !== '/usr/bin/env' || args[0] !== '-i' || args.at(-2) !== '/opt/homebrew/bin/node' ||
      args.at(-1) !== path.join(INSTALL, '1a6d03cbf62b/dist/index.js') ||
      !args.slice(1, -2).every(arg => /^(PATH|LANG|HOME|TMPDIR|GPT_IMAGE_BACKEND|CHATGPT_WEB_EAGER_START|CHATGPT_WEB_PROFILE_DIR|GPT_IMAGE_OUTPUT_DIR|CHROME_PATH)=/.test(arg)) ||
      args.filter(arg => arg.startsWith('CHATGPT_WEB_EAGER_START=')).join() !== 'CHATGPT_WEB_EAGER_START=0' ||
      args.filter(arg => arg.startsWith('GPT_IMAGE_BACKEND=')).join() !== `GPT_IMAGE_BACKEND=${BACKEND}`) {
    throw unavailable();
  }
  return { command, args };
}

// MCP stdio uses one JSON-RPC message per line. Discard stderr and upstream
// exception text: both may contain local filenames or account information.
function transport({ command, args }) {
  const child = spawn(command, args, { env: {}, stdio: ['pipe', 'pipe', 'ignore'] });
  const pending = new Map();
  let sequence = 0;
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    for (const { reject } of pending.values()) reject(unavailable());
    pending.clear();
    child.stdin.end();
    child.kill();
  }
  const lines = createInterface({ input: child.stdout });
  for (const stream of [child, child.stdin, child.stdout, lines]) stream.on('error', close);
  child.once('exit', close);
  lines.once('close', close);
  lines.on('line', line => {
    try {
      const message = JSON.parse(line);
      const task = pending.get(message.id);
      if (!task || message.jsonrpc !== '2.0') return;
      pending.delete(message.id);
      if (message.error && task.method === 'tools/call') {
        // A transport-level tool error can still identify the timed-out chat.
        task.resolve({ isError: true, structuredContent: message.error.data,
          content: [{ type: 'text', text: message.error.message }] });
      } else if (message.error || !message.result) task.reject(unavailable());
      else task.resolve(message.result);
    } catch { close(); }
  });
  function send(method, params, id) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  }
  function request(method, params, timeout = 15000) {
    if (closed) return Promise.reject(unavailable());
    const id = ++sequence;
    const timer = setTimeout(close, timeout);
    return new Promise((resolve, reject) => {
      pending.set(id, { method, resolve, reject });
      send(method, params, id);
    }).finally(() => clearTimeout(timer));
  }
  return { request, send, close, get closed() { return closed; } };
}

function unpack(result) {
  const blocks = result.content ?? [];
  const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('\n');
  let metadata = result.structuredContent;
  if (!metadata) {
    try { metadata = JSON.parse(text); } catch { metadata = {}; }
  }
  const description = [text, metadata?.error?.message, metadata?.error?.code, metadata?.error, metadata?.message].join('\n');
  const url = metadata?.conversation_url ?? metadata?.error?.conversation_url ??
    description.match(/https:\/\/chatgpt\.com\/c\/[\w-]+/)?.[0];
  const conversationUrl = typeof url === 'string' && /^https:\/\/chatgpt\.com\/c\/[\w-]{1,128}$/.test(url)
    ? url : undefined;
  const images = blocks.filter(b => b.type === 'image');
  return {
    metadata,
    conversationUrl,
    timedOut: /timed?[_ -]?out|超时/i.test(`${description} ${metadata?.code ?? ''} ${metadata?.status ?? ''}`),
    image: !result.isError && images.length === 1 ? images[0] : undefined,
  };
}

export class PicturebookMcpClient {
  #launch;
  #connection;
  #tail = Promise.resolve();

  // Tests inject an isolated stdio peer here, never via an HTTP field.
  constructor(launch = localCommand) { this.#launch = launch; }

  async #connect() {
    if (this.#connection && !this.#connection.closed) return this.#connection;
    const rpc = transport(await this.#launch());
    this.#connection = rpc;
    const hello = await rpc.request('initialize', {
      protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'starry-picturebook', version: '1.0' },
    });
    if (hello.protocolVersion !== PROTOCOL || hello.serverInfo?.name !== 'gpt-image-2-mcp' ||
        hello.serverInfo.version !== '0.3.0') throw unavailable();
    rpc.send('notifications/initialized', {});
    return rpc;
  }

  // The installed web adapter has one browser profile. Serialize individual
  // RPCs, not books; always resume using a specific, server-owned URL.
  #call(name, args) {
    const call = this.#tail.then(async () => {
      if (name !== 'backend_status' && !imageMcpEnabled()) throw unavailable();
      try {
        const rpc = await this.#connect();
        const timeout = (args.timeout_seconds ?? 0) * 1000 + 15000;
        const result = await rpc.request('tools/call', { name, arguments: args }, timeout);
        return unpack(result);
      } catch {
        this.close();
        throw unavailable();
      }
    });
    this.#tail = call.catch(() => {});
    return call;
  }

  async backendStatus() {
    const { metadata } = await this.#call('backend_status', { backend: BACKEND });
    if (metadata.selected_backend && metadata.selected_backend !== BACKEND) throw unavailable();
    const status = metadata.statuses?.find?.(s => s.backend === BACKEND) ?? metadata;
    return { configured: status.configured === true, ready: status.ready === true };
  }

  generateImage({ prompt, referenceImages, conversationUrl }) {
    return this.#call('generate_image', {
      prompt, backend: BACKEND, n: 1, reference_images: referenceImages,
      conversation_mode: conversationUrl ? 'continue' : 'new', conversation_url: conversationUrl,
      return_images: 'inline', timeout_seconds: 420,
    });
  }

  collectImages(conversationUrl) {
    return this.#call('collect_images', {
      conversation_url: conversationUrl, n: 1, return_images: 'inline', timeout_seconds: 180,
    });
  }

  close() { this.#connection?.close(); }
}
