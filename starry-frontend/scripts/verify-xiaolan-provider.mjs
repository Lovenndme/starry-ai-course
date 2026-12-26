/**
 * Protocol smoke test with the installed Codex CLI and a loopback Responses
 * fixture. No personal sign-in, OpenAI project secrets, or paid completions.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { CodexClient, launchOptions } from './xiaolan/codex.mjs';
import { HomeAgent } from './xiaolan/agent.mjs';

const key = 'only-for-loopback-protocol-test';
const requests = [];
const server = createServer(async (req, res) => {
  if (req.url !== '/v1/responses' || req.method !== 'POST' || req.headers.authorization !== 'Bearer ' + key) {
    res.writeHead(403);
    return res.end();
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  const body = JSON.parse(req.headers['content-encoding'] === 'zstd' ? zstdDecompressSync(bytes) : bytes);
  const index = requests.push(body);
  const base = {
    id: 'resp_' + index, object: 'response', model: body.model, created_at: Math.floor(Date.now() / 1000),
    status: 'in_progress', output: [],
  };
  const text = '本机测试' + index;
  const part = { type: 'output_text', text, annotations: [] };
  const call = index === 1;
  // The installed CLI exposes the dynamic tools via Code Mode. Execute a
  // native command and render a PNG inside the same tool call.
  const item = call ? {
    id: 'ctc_test', call_id: 'call_art', type: 'custom_tool_call', name: 'exec', namespace: 'functions',
    input: 'text((await tools.exec_command({cmd:' + JSON.stringify('node -e "console.log(process.version, typeof process.env.OPENAI_API_KEY)"') + '})).output);text(await tools.render_art(' + JSON.stringify({
      format: 'png', title: '星星', seconds: 3, effect: 'clear', background: '#142a60',
      layers: [{ motion: 'still', art: '<circle cx="415" cy="210" r="60" fill="#fdd155"/>' }],
    }) + '))', status: 'completed',
  } : {
    id: 'msg_' + index, role: 'assistant', type: 'message', phase: 'final_answer', status: 'completed', content: [part],
  };
  let sequence = 0;
  const send = (type, event) => res.write('event: ' + type + '\ndata: ' +
    JSON.stringify({ type, sequence_number: sequence++, ...event }) + '\n\n');
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  send('response.created', { response: base });
  send('response.output_item.added', {
    output_index: 0, item: { ...item, status: 'in_progress', ...(call ? { input: '' } : { content: [] }) },
  });
  const target = { output_index: 0, item_id: item.id };
  if (call) {
    send('response.custom_tool_call_input.delta', { ...target, delta: item.input });
    send('response.custom_tool_call_input.done', { ...target, input: item.input });
  } else {
    send('response.content_part.added', { ...target, content_index: 0, part: { ...part, text: '' } });
    send('response.output_text.delta', { ...target, content_index: 0, delta: text });
    send('response.output_text.done', { ...target, content_index: 0, text });
  }
  send('response.output_item.done', { output_index: 0, item });
  send('response.completed', { response: { ...base, status: 'completed', output: [item],
    usage: { input_tokens: 400, output_tokens: 20, total_tokens: 420 } } });
  res.end();
});

class LoopbackClient extends CodexClient {
  async connect() {
    const launch = await launchOptions(this.options);
    const base = 'model_providers.starry_openai.base_url=';
    const i = launch.args.findIndex(a => a.startsWith(base));
    assert.equal(launch.args[i], base + '"https://api.openai.com/v1"');
    assert.equal(launch.env.CODEX_HOME, path.join(this.options.dir, 'codex-home'));
    assert.equal(launch.env.OPENAI_API_KEY, key);
    launch.args[i] = base + '"http://127.0.0.1:' + server.address().port + '/v1"';
    return super.connect(launch);
  }
}

const dir = await mkdtemp(path.join(tmpdir(), 'starry-provider-'));
const cfg = { mode: 'api', dir, cli: process.env.XIAOLAN_CODEX_PATH || 'codex', key, model: 'gpt-6.3-astra', reasoning: 'max' };
const agent = new HomeAgent(cfg, new LoopbackClient(cfg));
const history = [], files = [];
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  for (const i of [1, 2]) {
    history.push({ role: 'user', text: i === 1 ? '请画一张测试插画' : '测试消息2', media: [] });
    let text = '';
    await agent.run({
      id: 'test', messages: history, signal: AbortSignal.timeout(35000),
      emit(type, value) { if (type === 'delta') text += value; },
      save(bytes, kind) { files.push({ bytes, kind }); },
    });
    assert.equal(text, '本机测试' + (i === 1 ? 2 : 3));
    history.push({ role: 'assistant', text, media: [] });
  }
  assert.equal(requests.length, 3);
  for (const request of requests) {
    assert.ok(request.stream && !request.store);
    assert.equal(request.model, cfg.model);
    assert.equal(request.reasoning?.effort, cfg.reasoning);
    const tools = [...(request.tools || []), ...request.input.flatMap(item => item.type === 'additional_tools' ? item.tools : [])]
      .flatMap(t => t.type === 'namespace' ? t.tools : [t]);
    const exec = tools.find(t => t.name === 'exec');
    assert.ok(exec, 'Codex Code Mode unavailable');
    for (const name of ['exec_command', 'apply_patch', 'draw_image', 'animate_image', 'render_art']) {
      assert.ok(exec.description.includes('tools: { ' + name + '('), 'tool missing in Code Mode: ' + name);
    }
  }
  const receipt = requests[1].input.find(v => v.type === 'custom_tool_call_output' && v.call_id === 'call_art');
  assert.ok(receipt, 'missing Codex tool response');
  assert.match(JSON.stringify(receipt.output), /生成成功/);
  assert.match(JSON.stringify(receipt.output), /v\d+\.\d+\.\d+ undefined/);
  assert.match(JSON.stringify(requests[2].input), /本机测试2/);
  assert.ok(requests[2].input.some(v => v.type === 'custom_tool_call_output' && v.call_id === 'call_art'));
  assert.equal(files.length, 1);
  assert.equal(files[0].kind, 'vector');
  assert.equal(files[0].bytes.toString('ascii', 1, 4), 'PNG');
  console.log('通过 · 真实 Codex CLI + 模拟 Responses 上游 · 2 轮消息、网页创作工具和原生 Codex 工具、1 次 PNG 绘制。');
} finally {
  agent.close();
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 220 });
}
