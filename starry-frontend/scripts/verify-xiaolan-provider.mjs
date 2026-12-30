/**
 * Protocol smoke test with the installed Codex CLI and a loopback Responses
 * fixture. No personal sign-in, OpenAI project secrets, or paid completions.
 */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zstdDecompressSync } from 'node:zlib';
import { CodexClient, launchOptions } from './xiaolan/codex.mjs';
import { HomeAgent } from './xiaolan/agent.mjs';
import { createXiaolanServer, localWindowsCli } from './xiaolan-codex-server.mjs';
import { id } from './xiaolan/storage.mjs';
import { DatabaseSync } from 'node:sqlite';

const key = 'only-for-loopback-protocol-test';
const stamp = 'starry-' + randomBytes(12).toString('hex');
const skillMarker = 'SKILL-' + randomBytes(12).toString('hex');
const firstPrompt = '$starry-card 请画一张测试插画';
const requests = [];
// Use the same two tasks through both model protocols. A real App Server
// must publish the native snapshots and normalize in_progress to inProgress.
const plans = [0, 1, 2].map(done => ['读取输入', '核对结果'].map((step, i) =>
  ({ step, status: i < done ? 'completed' : i === done ? 'in_progress' : 'pending' })));
const expectedSteps = plans.map(plan => plan.map(({ step, status }) =>
  ({ step, status: status === 'in_progress' ? 'inProgress' : status })));
const update = index => 'await tools.update_plan(' + JSON.stringify({ plan: plans[index] }) + ');';
const deepseekModel = 'deepseek-v4.1-flash-1214';
function visibleTools(request) {
  return [...(request.tools || []), ...request.input.flatMap(item => item.type === 'additional_tools' ? item.tools : [])]
    .flatMap(t => t.type === 'namespace' ? t.tools : [t]);
}
// The same native command must be able to read in both modes, but create a
// file only on the second turn. Both paths belong to this disposable workspace.
const probeCommand = `node -e "const fs=require('fs'); console.log(fs.readFileSync('probe.txt','utf8')); try { fs.writeFileSync('probe-result.txt','OK',{flag:'wx'}); console.log('WRITE_OK') } catch(e) { console.log('WRITE_'+e.code) }"`;
// One probe per model response. Each new request must include the previous
// tool result even when both the command and the failure are identical.
const probes = [];
let delegationProbe;
const guide = (await readFile(new URL('./xiaolan/AGENTS.md', import.meta.url), 'utf8')).trim();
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
  const probe = delegationProbe
    ? await delegationProbe(body, Boolean(req.headers['x-openai-subagent']))
    : probes.shift();
  const text = probe?.message ?? '本机测试' + index;
  const part = { type: 'output_text', text, annotations: [] };
  const direct = !!probe?.args;
  const call = index === 1 || !!probe?.input || direct;
  // The installed CLI exposes the dynamic tools via Code Mode. Execute a
  // native command and render a PNG inside the same tool call.
  const item = direct ? {
    id: 'fc_' + index, call_id: 'fn_' + index, type: 'function_call', name: probe.name,
    ...(probe.namespace && { namespace: probe.namespace }),
    arguments: JSON.stringify(probe.args), status: 'completed',
  } : probe?.input ? {
    id: 'ctc_' + probe.name, call_id: 'call_' + probe.name, type: 'custom_tool_call', name: 'exec', namespace: 'functions',
    input: probe.input, status: 'completed',
  } : call ? {
    id: 'ctc_test', call_id: 'call_art', type: 'custom_tool_call', name: 'exec', namespace: 'functions',
    input: '// @exec: {"yield_time_ms": 25000}\n' +
      'const probe=ALL_TOOLS.find(t=>t.name.includes("starry_probe")&&t.name.endsWith("stamp"));' +
      'if(probe)text(await tools[probe.name]({}));' +
      'text((await tools.exec_command({cmd:' + JSON.stringify('node -e "console.log(process.version, typeof process.env.OPENAI_API_KEY)"') + ',login:false})).output);text(await tools.render_art(' + JSON.stringify({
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
  // Exercise the CLI's actual Responses -> App Server conversion, including
  // a split heading and a second section in the same reasoning item.
  const output = [];
  if (!call) {
    const summary = { id: 'rs_' + index, type: 'reasoning', summary: [] };
    send('response.output_item.added', { output_index: 0, item: summary });
    for (const title of ['Preparing layout', '核对星图']) {
      const ref = { output_index: 0, item_id: summary.id, summary_index: summary.summary.length };
      const part = { type: 'summary_text', text: '' };
      send('response.reasoning_summary_part.added', { ...ref, part });
      for (const delta of ['*', '*' + title + '**', '\n\nfixture-body-only']) {
        part.text += delta;
        send('response.reasoning_summary_text.delta', { ...ref, delta });
      }
      send('response.reasoning_summary_text.done', { ...ref, text: part.text });
      send('response.reasoning_summary_part.done', { ...ref, part });
      summary.summary.push(part);
    }
    send('response.output_item.done', { output_index: 0, item: summary });
    output.push(summary);
  }
  send('response.output_item.added', {
    output_index: output.length, item: { ...item, status: 'in_progress',
      ...(direct ? { arguments: '' } : call ? { input: '' } : { content: [] }) },
  });
  const target = { output_index: output.length, item_id: item.id };
  if (direct) {
    send('response.function_call_arguments.delta', { ...target, delta: item.arguments });
    send('response.function_call_arguments.done', { ...target, arguments: item.arguments });
  } else if (call) {
    send('response.custom_tool_call_input.delta', { ...target, delta: item.input });
    send('response.custom_tool_call_input.done', { ...target, input: item.input });
  } else {
    send('response.content_part.added', { ...target, content_index: 0, part: { ...part, text: '' } });
    send('response.output_text.delta', { ...target, content_index: 0, delta: text });
    send('response.output_text.done', { ...target, content_index: 0, text });
  }
  send('response.output_item.done', { output_index: output.length, item });
  const inputTokens = probe?.inputTokens ?? 400;
  send('response.completed', { response: { ...base, status: 'completed', output: [...output, item],
    usage: { input_tokens: inputTokens, output_tokens: 20, total_tokens: inputTokens + 20 } } });
  res.end();
});

class LoopbackClient extends CodexClient {
  async connect() {
    // One process serves every permission here, so it needs the PATH of a sandboxed one.
    const launch = await launchOptions({ ...this.options, permission: 'ask' });
    const deepseek = this.options.mode === 'deepseek';
    const base = 'model_providers.' + (deepseek ? 'starry_deepseek' : 'starry_openai') + '.base_url=';
    const i = launch.args.findIndex(a => a.startsWith(base));
    assert.equal(launch.args[i], base + '"https://api.openai.com/v1"');
    assert.equal(launch.env.CODEX_HOME, path.join(this.options.dir, 'codex-home'));
    assert.equal(deepseek ? launch.env.STARRY_API_KEY : launch.env.OPENAI_API_KEY, key);
    launch.args[i] = base + '"http://127.0.0.1:' + server.address().port + '/v1"';
    launch.env.HOME = launch.env.USERPROFILE = path.join(this.options.dir, 'profile');
    for (const name of Object.keys(launch.env)) if (/proxy$/i.test(name)) delete launch.env[name];
    // The CLI may still discover a system proxy on Windows.
    launch.env.NO_PROXY = '127.0.0.1,localhost,::1';
    return super.connect(launch);
  }
}

const dir = await mkdtemp(path.join(tmpdir(), 'starry-provider-'));
const workspace = path.join(dir, '星启 创作区');
const cli = process.platform === 'win32' ? localWindowsCli(process.env) : process.env.XIAOLAN_CODEX_PATH || 'codex';
const cfg = { mode: 'api', dir, workspace, cli, key, model: 'gpt-6.3-astra', reasoning: 'max' };
let agent = new HomeAgent(cfg, new LoopbackClient(cfg));
const history = [], files = [], native = {};
try {
  const skill = path.join(workspace, '.agents', 'skills', 'starry-card');
  const home = path.join(dir, 'codex-home');
  const fixture = fileURLToPath(new URL('../tests/fixtures/xiaolan-mcp.mjs', import.meta.url));
  for (const folder of [skill, path.join(workspace, '.git'), home, path.join(dir, 'profile')]) {
    await mkdir(folder, { recursive: true });
  }
  await writeFile(path.join(skill, 'SKILL.md'),
    '---\nname: starry-card\ndescription: Local star card for the protocol test.\n---\nTest marker ' + skillMarker + '\n');
  await writeFile(path.join(home, 'config.toml'), [
    // An empty Windows profile downgrades workspace-write to readOnly.
    // Enable the non-admin sandbox in this disposable test home only.
    ...(process.platform === 'win32' ? ['[windows]', 'sandbox="unelevated"'] : []),
    '[projects.' + JSON.stringify(workspace) + ']', 'trust_level="trusted"',
    '[mcp_servers.starry_probe]', 'command=' + JSON.stringify(process.execPath),
    'args=' + JSON.stringify([fixture, stamp]), 'cwd=' + JSON.stringify(dir), '',
  ].join('\n'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  for (const i of [1, 2, 3]) {
    if (i === 3) {
      const child = agent.client.child;
      const stopped = once(child, 'exit');
      agent.close();
      await stopped;
      agent = new HomeAgent(cfg, new LoopbackClient(cfg));
    }
    history.push({ id: id(), role: 'user', text: i === 1 ? firstPrompt : '测试消息' + i, media: [] });
    let text = '';
    await agent.run({
      id: 'test', native, cwd: workspace, messages: history, signal: AbortSignal.timeout(35000), plan: i === 3,
      emit(type, value) { if (type === 'delta') text += value; },
      save(bytes, kind) { files.push({ bytes, kind }); },
    });
    assert.equal(text, '本机测试' + (i + 1));
    assert.equal(agent.live.get('test').threadId, native.openai.id);
    history.push({ role: 'assistant', text, media: [] });
  }
  assert.equal(requests.length, 4);
  assert.ok(JSON.stringify(requests[0].input).includes(skillMarker), 'Named project Skill was not loaded');
  for (const request of requests) {
    assert.ok(request.stream && !request.store);
    assert.equal(request.model, cfg.model);
    assert.equal(request.reasoning?.effort, cfg.reasoning);
    assert.equal(request.reasoning?.summary, 'auto');
    const developerText = request.input.filter(v => v.role === 'developer')
      .flatMap(m => m.content || []).map(v => v.text || '').join('\n');
    assert.ok(developerText.includes(guide), 'Homepage guide missing from Codex developer instructions');
    const tools = visibleTools(request);
    const exec = tools.find(t => t.name === 'exec');
    assert.ok(exec, 'Codex Code Mode unavailable');
    if (request === requests[0]) assert.ok(exec.description.includes('tools: { update_plan('));
    for (const name of ['exec_command', 'apply_patch', 'draw_image', 'animate_image', 'render_art']) {
      assert.ok(exec.description.includes('tools: { ' + name + '('), 'tool missing in Code Mode: ' + name);
    }
  }
  const receipt = requests[1].input.find(v => v.type === 'custom_tool_call_output' && v.call_id === 'call_art');
  assert.ok(receipt, 'missing Codex tool response');
  assert.ok(JSON.stringify(receipt.output).includes(stamp), 'MCP tool receipt missing or key leaked into the fixture');
  assert.match(JSON.stringify(receipt.output), /生成成功/);
  assert.match(JSON.stringify(receipt.output), /v\d+\.\d+\.\d+ undefined/);
  assert.match(JSON.stringify(requests[2].input), /本机测试2/);
  assert.ok(requests[2].input.some(v => v.type === 'custom_tool_call_output' && v.call_id === 'call_art'));
  const resumed = requests[3].input;
  assert.ok(resumed.some(v => v.role === 'user' && v.content?.some(c => c.text === firstPrompt)));
  assert.equal(resumed.filter(v => v.role === 'assistant' && v.content?.some(c => c.text === '本机测试2')).length, 1);
  assert.ok(resumed.some(v => v.role === 'assistant' && v.content?.some(c => c.text === '本机测试3')));
  assert.equal(resumed.filter(v => v.type === 'custom_tool_call_output' && v.call_id === 'call_art').length, 1);
  assert.equal(files.length, 1);
  assert.equal(files[0].kind, 'vector');
  assert.equal(files[0].bytes.toString('ascii', 1, 4), 'PNG');
  await verifyGateway();
  await verifyDeepseek();
  for (const provider of ['openai', 'deepseek']) await verifyDelegation(provider);
  console.log('通过 · 真实 Codex CLI + 模拟 Responses 上游 · DeepSeek 1M 窗口与原生自动压缩、GPT 与 DeepSeek 原生 update_plan、执行步骤保存失败仍能完成、计划可读、写入被拒、实施后写入成功、同一命令连续五次同错后仍能修复并交付、DeepSeek 报错后明确进度的接续、流式短标题、进程重启、原生历史、按轮分叉与独立工作区、工具上下文、网页隔离和归档删除。');
} finally {
  agent.close();
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 220 });
}

// Deliberately overbook a real CLI, holding both children open until all
// four calls have returned. This checks enforcement, not model initiative.
async function verifyDelegation(provider) {
  const deepseek = provider === 'deepseek';
  const config = deepseek ? { ...cfg, mode: 'deepseek', model: deepseekModel } : cfg;
  const agent = new HomeAgent(config, new LoopbackClient(config));
  const gate = Promise.withResolvers(), rows = new Map(), replies = [];
  const signal = AbortSignal.timeout(35000);
  signal.addEventListener('abort', gate.resolve, { once: true });
  let sent = 0, children = 0, first;
  delegationProbe = async (req, child) => {
    if (child) {
      children++;
      await gate.promise;
      return { message: 'child done' };
    }
    first ??= req;
    const reply = req.input.findLast(i => i.type === 'function_call_output');
    if (reply) replies.push(JSON.stringify(reply.output));
    if (sent < 4) {
      return { namespace: 'collaboration', name: 'spawn_agent',
        args: { task_name: 'work_' + ++sent, message: 'Reply with a number.' } };
    }
    gate.resolve();
    return { message: 'finished' };
  };
  try {
    await agent.run({
      id: id(), cwd: workspace, signal, profile: { provider, model: config.model, effort: 'ultra' },
      messages: [{ id: id(), role: 'user', text: '原生并发上限验证', media: [] }],
      emit(type, row) { if (type === 'subagent') rows.set(row.id, row.status); },
    });
    assert.ok(visibleTools(first).some(t => t.name === 'spawn_agent'));
    if (deepseek) assert.equal(first.reasoning.effort, 'max');
    assert.equal(replies.filter(s => /agent thread limit reached/i.test(s)).length, 2);
    assert.equal(children, 2);
    assert.deepEqual([...rows.values()], ['completed', 'completed']);
    console.log(provider, 'Ultra · 4 次调度请求，2 个子任务完成，原生限制拦下 2 次。');
  } finally {
    gate.resolve();
    signal.removeEventListener('abort', gate.resolve);
    delegationProbe = undefined;
    agent.close();
  }
}

async function verifyDeepseek() {
  const config = { ...cfg, mode: 'deepseek', model: deepseekModel };
  const agent = new HomeAgent(config, new LoopbackClient(config));
  const start = requests.length;
  const seen = [];
  try {
    probes.push(...plans.map(plan => ({ name: 'update_plan', args: { plan } })));
    await agent.run({
      id: id(), cwd: workspace, signal: AbortSignal.timeout(35000),
      profile: { provider: 'deepseek', model: deepseekModel, effort: 'max' },
      messages: [{ id: id(), role: 'user', text: '验证执行进度', media: [] }],
      emit(type, value) { if (type === 'steps') seen.push(value); },
    });
    assert.equal(requests.length - start, plans.length + 1);
    assert.ok(visibleTools(requests[start]).some(t => t.type === 'function' && t.name === 'update_plan'),
      'DeepSeek did not receive the native function');
    assert.deepEqual(seen, expectedSteps);

    // A compatible upstream can end a native turn on an explicit progress
    // message after a nonzero exit. Continue the thread, never replay the tool.
    const before = requests.length;
    const question = '检查失败后汇报进度再给结论';
    const turns = [], commands = [], answer = [];
    probes.push({ name: 'exec_command', args: { cmd: 'node -e "console.log(12345);process.exitCode=1"', login: false } },
      { message: '【进度：检查未通过】\n接下来核对具体原因。' }, { message: '退出码为 1，检查未通过。' });
    await agent.run({
      id: id(), cwd: workspace, signal: AbortSignal.timeout(35000),
      profile: { provider: 'deepseek', model: deepseekModel, effort: 'max' },
      messages: [{ id: id(), role: 'user', text: question, media: [] }],
      onNativeTurn(provider, turn, parent) { turns.push({ turn, parent }); },
      emit(type, value) {
        if (type === 'progress' && value.command && !value.running) commands.push(value.exitCode);
        if (type === 'delta') answer.push(value);
      },
    });
    assert.equal(requests.length - before, 3);
    assert.equal(turns.length, 2);
    assert.equal(turns[1].parent, turns[0].turn);
    assert.deepEqual(commands, [1]);
    assert.equal(answer.join(''), '退出码为 1，检查未通过。');
    const continued = requests.at(-1).input;
    assert.equal(continued.filter(row => row.role === 'user' && row.content?.some(c => c.text === question)).length, 1);
    assert.equal(continued.filter(row => row.type === 'function_call_output' && JSON.stringify(row.output).includes('12345')).length, 1);

    // Let the actual CLI count the tool result and decide when to compact.
    // Keep a small margin on either side of 943,718 for that result.
    for (const [inputTokens, compact] of [[943_000, false], [944_000, true]]) {
      const windows = new Set(), events = [], reply = [];
      probes.push({ name: 'update_plan', args: { plan: plans[0] }, inputTokens });
      if (compact) probes.push({ message: '保留当前计划，回复校验结果。' });
      probes.push({ message: '校验通过。' });
      await agent.run({
        id: id(), cwd: workspace, signal: AbortSignal.timeout(35000),
        profile: { provider: 'deepseek', model: deepseekModel, effort: 'max' },
        messages: [{ id: id(), role: 'user', text: '更新计划并回复校验结果', media: [] }],
        emit(type, value) {
          if (type === 'usage') windows.add(value.window);
          if (type === 'progress' && value.label === '压缩上下文') events.push([value.running, !!value.failed]);
          if (type === 'delta') reply.push(value);
        },
      });
      assert.deepEqual([...windows], [996_147]);
      assert.deepEqual(events, compact ? [[true, false], [false, false]] : []);
      assert.equal(reply.join(''), '校验通过。');
      assert.equal(probes.length, 0);
    }
  } finally { agent.close(); }
}

// Use a second, owner-bound thread. The first thread in the same native home
// must never appear in this browser's history, even when its contents match.
async function verifyGateway() {
  // Use the disposable gateway database. The first update_plan write used
  // to turn into a real turn/interrupt before the command could even run.
  async function rejectStepWrites(run) {
    const db = new DatabaseSync(path.join(dir, 'chats.db'));
    try {
      db.exec(`CREATE TRIGGER reject_steps BEFORE UPDATE ON chats
        WHEN NEW.running=1 AND json_extract(NEW.messages, '$[#-1].steps') IS NOT NULL
        BEGIN SELECT RAISE(ABORT, 'simulate snapshot failure'); END`);
      return await run();
    } finally {
      db.exec('DROP TRIGGER IF EXISTS reject_steps');
      db.close();
    }
  }
  const origin = 'http://127.0.0.1:5173';
  const options = { ...cfg, origins: [origin], sharedWorkspace: true };
  let gateway, cookie = '', backend;
  async function listen() {
    backend = new HomeAgent(cfg, new LoopbackClient(cfg));
    gateway = createXiaolanServer(options, backend);
    gateway.listen(0, '127.0.0.1');
    await once(gateway, 'listening');
  }
  async function stop() {
    const child = backend.client.child;
    const stopped = child && once(child, 'exit');
    const closed = once(gateway, 'close');
    gateway.shutdown();
    await Promise.all([closed, stopped]);
  }
  async function post(route, body = {}, own = true) {
    const res = await fetch('http://127.0.0.1:' + gateway.address().port + '/api/xiaolan/' + route, {
      method: 'POST', headers: { origin, 'Content-Type': 'application/json', cookie: own ? cookie : '' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(35000),
    });
    if (own) cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie;
    const value = await res.text();
    assert.equal(res.status, 200, value.slice(0, 100));
    if (route !== 'turns') return JSON.parse(value);
    const headings = [...value.matchAll(/^event: liveTitle\ndata: (.+)$/gm)].map(match => JSON.parse(match[1]));
    assert.deepEqual(headings, ['Preparing layout', '核对星图', '']);
    const steps = [...value.matchAll(/^event: steps\ndata: (.+)$/gm)].map(match => JSON.parse(match[1]));
    assert.deepEqual(steps, body.text === 'implementing' ? expectedSteps : []);
    assert.ok(!value.includes('fixture-body-only'));
    const snapshot = JSON.parse(value.split('event: done\ndata: ').at(-1));
    assert.ok(!JSON.stringify(snapshot).includes('核对星图'));
    assert.equal(snapshot.messages.at(-1).status, 'completed', snapshot.messages.at(-1).note);
    return snapshot;
  }
  await listen();
  try {
    const { sessionId } = await post('sessions');
    const userText = 'native message ' + id();
    const first = await post('turns', { sessionId, requestId: id(), text: userText,
      threadId: native.openai.id, native, path: 'never-use-this' });
    const response = first.messages.at(-1).text;
    const db = new DatabaseSync(path.join(dir, 'chats.db'), { readOnly: true });
    const row = db.prepare('SELECT native,messages FROM chats WHERE id=?').get(sessionId);
    db.close();
    assert.ok(!row.messages.includes(response) && !row.messages.includes(userText), 'duplicate body in web index');
    const { id: threadId } = JSON.parse(row.native).openai;
    assert.notEqual(threadId, native.openai.id);
    assert.ok(!JSON.stringify(first).includes(threadId));
    const read = await backend.client.rpc('thread/read', { threadId, includeTurns: false });
    assert.equal(read.thread.ephemeral, false);
    assert.equal(read.thread.historyMode, 'paginated');
    assert.equal(read.thread.originator, 'starry_xiaolan');
    assert.ok(path.resolve(read.thread.path).startsWith(path.join(dir, 'codex-home', 'sessions') + path.sep));
    await stop();
    await listen();
    const opened = await post('sessions', { sessionId });
    assert.equal(opened.history.length, 1);
    assert.deepEqual(opened.messages, first.messages);
    assert.deepEqual(await post('history', { query: response }, false), []);
    assert.deepEqual((await post('history', { query: response })).map(row => row.id), [sessionId]);
    assert.deepEqual(await post('history', { query: firstPrompt }), []);
    const after = await post('turns', { sessionId, requestId: id(), text: 'continue after restart' });
    assert.equal(backend.live.get(sessionId).threadId, threadId);
    assert.equal(after.messages.length, 4);
    assert.equal(JSON.stringify(requests.at(-1).input).split(userText).length, 2);
    // Even an explicitly shared project forks into an independent directory.
    // Use an earlier turn, with forged protocol fields that must be ignored.
    const count = requests.length;
    const futureName = 'Rename after the cutoff';
    await post('organize', { sessionId, change: { title: futureName } });
    const branch = await post('fork', { sessionId, messageId: first.messages[1].id,
      threadId: native.openai.id, lastTurnId: 'never-use-this', cwd: workspace });
    assert.notEqual(branch.sessionId, sessionId);
    assert.equal(requests.length, count);
    const forked = await post('sessions', branch);
    assert.equal(forked.title, branch.title);
    assert.ok(forked.title.startsWith('分支 · '));
    assert.equal(forked.history.find(row => row.id === sessionId).title, futureName);
    assert.deepEqual(forked.messages, first.messages);
    assert.equal(forked.branch.sessionId, sessionId);
    assert.equal(forked.canCompact, true);
    const child = await post('turns', { sessionId: branch.sessionId, requestId: id(), text: 'branch-only' });
    const forkId = backend.live.get(branch.sessionId).threadId;
    assert.notEqual(forkId, threadId);
    const fork = await backend.client.rpc('thread/read', { threadId: forkId, includeTurns: false });
    assert.equal(fork.thread.forkedFromId, threadId);
    assert.equal(fork.thread.name, branch.title);
    assert.equal(path.relative(path.join(dir, 'work', branch.sessionId), fork.thread.cwd), '');
    const sent = JSON.stringify(requests.at(-1).input);
    assert.equal(sent.split(userText).length, 2);
    assert.ok(!sent.includes('continue after restart') && sent.includes('branch-only'));
    await stop();
    await listen();
    assert.deepEqual((await post('sessions', branch)).messages, child.messages);
    assert.deepEqual((await post('sessions', { sessionId })).messages, after.messages);
    await post('remove', branch);
    assert.equal((await backend.client.savedThreads([threadId], false)).length, 1);
    const change = change => post('organize', { sessionId, change });
    await change({ title: 'Native smoke' });
    await change({ archived: true });
    const archived = await backend.client.savedThreads([threadId], true);
    assert.equal(archived[0]?.name, 'Native smoke');
    assert.equal((await post('sessions', { sessionId })).messages.length, 4);
    await change({ archived: false });
    await post('sessions', { sessionId, permission: 'ask' });
    const next = await post('turns', { sessionId, requestId: id(), text: 'after changing permission' });
    assert.equal(next.messages.at(-1).runtime.sandbox, 'workspaceWrite');
    assert.equal(backend.live.get(sessionId).threadId, threadId);
    assert.equal((await post('sessions', { sessionId })).messages.length, 6);
    const source = 'READ_' + id();
    await writeFile(path.join(workspace, 'probe.txt'), source, { flag: 'wx' });
    const target = path.join(workspace, 'probe-result.txt');
    for (const plan of [true, false]) {
      const probe = plan ? 'planning' : 'implementing';
      probes.push({ name: probe, input:
        'text("PLAN_TOOL_"+typeof tools.update_plan);' + (plan ? '' : update(0)) +
        'const out=(await tools.exec_command({cmd:' + JSON.stringify(probeCommand) + ',login:false})).output;text(out);' +
        (plan ? '' : update(1) + 'if(out.includes("WRITE_OK"))' + update(2)),
      });
      const run = () => post('turns', { sessionId, requestId: id(), permission: 'ask', plan, text: probe });
      const result = plan ? await run() : await rejectStepWrites(run);
      assert.equal(result.permission, 'ask');
      assert.equal(result.messages.at(-1).runtime.sandbox, plan ? 'readOnly' : 'workspaceWrite');
      assert.equal(backend.live.get(sessionId).threadId, threadId);
      const receipt = requests.at(-1).input.find(v => v.type === 'custom_tool_call_output' && v.call_id === 'call_' + probe);
      const output = JSON.stringify(receipt?.output || '');
      // A resumed thread can retain old declarations in additional_tools.
      // Check the exposed tools in the *current* Code Mode execution.
      assert.ok(output.includes(plan ? 'PLAN_TOOL_undefined' : 'PLAN_TOOL_function'));
      assert.ok(output.includes(source), 'Native sandbox could not read the input in ' + probe + ': ' + output.slice(0, 450));
      if (plan) {
        assert.match(output, /WRITE_(?:EACCES|EPERM|EROFS)/);
        await assert.rejects(readFile(target), { code: 'ENOENT' });
        const planned = await post('fork', { sessionId, messageId: result.messages.at(-1).id });
        const preview = await post('sessions', planned);
        assert.equal(preview.permission, 'ask');
        assert.equal(preview.messages.at(-1).runtime.sandbox, 'readOnly');
        await assert.rejects(readFile(path.join(dir, 'work', planned.sessionId, 'probe.txt')), { code: 'ENOENT' });
        const applied = await post('turns', { sessionId: planned.sessionId, requestId: id(), text: 'apply in branch' });
        assert.equal(applied.messages.at(-1).runtime.sandbox, 'workspaceWrite');
        assert.equal(backend.live.get(sessionId).threadId, threadId);
        await post('remove', planned);
      } else {
        assert.match(output, /WRITE_OK/);
        assert.equal(await readFile(target, 'utf8'), 'OK');
        assert.deepEqual(result.messages.at(-1).steps, expectedSteps.at(-1));
        assert.deepEqual((await post('sessions', { sessionId })).messages.at(-1).steps, expectedSteps.at(-1));
      }
    }
    await writeFile(path.join(workspace, 'retry-check.cjs'), "console.error('CHECK_FAILED');process.exitCode=1;\n", { flag: 'wx' });
    const retry = 'text((await tools.exec_command({cmd:"node retry-check.cjs",login:false})).output);';
    const patch = ['*** Begin Patch', '*** Update File: retry-check.cjs', '@@',
      "-console.error('CHECK_FAILED');process.exitCode=1;", "+console.log('RETEST_OK');", '*** End Patch'].join('\n');
    for (let i = 1; i <= 5; i++) probes.push({ name: 'retry_' + i, input: retry });
    probes.push({ name: 'repair', input: 'text(await tools.apply_patch(' + JSON.stringify(patch) + '));' + retry });
    const begin = requests.length;
    const retried = await post('turns', { sessionId, requestId: id(), permission: 'ask', text: 'retesting' });
    const reply = retried.messages.at(-1);
    const checks = reply.progress.filter(row => row.command?.includes('node retry-check.cjs'));
    assert.deepEqual(checks.map(row => row.exitCode), [1, 1, 1, 1, 1, 0]);
    assert.equal(new Set(checks.map(row => row.command)).size, 1);
    assert.equal(requests.length - begin, 7);
    for (let i = 1; i <= 6; i++) {
      const callId = i === 6 ? 'call_repair' : 'call_retry_' + i;
      const receipt = requests[begin + i].input.find(v => v.type === 'custom_tool_call_output' && v.call_id === callId);
      assert.ok(JSON.stringify(receipt?.output || '').includes(i === 6 ? 'RETEST_OK' : 'CHECK_FAILED'), callId);
    }
    assert.equal(reply.progress.filter(row => row.detail === 'retry-check.cjs' && !row.failed).length, 1);
    assert.equal(backend.live.get(sessionId).threadId, threadId);
    assert.equal((await post('sessions', { sessionId })).messages.at(-1).status, 'completed');
    await post('remove', { sessionId });
    assert.deepEqual(await backend.client.savedThreads([threadId], false), []);
    assert.equal((await backend.client.savedThreads([native.openai.id], false)).length, 1);

    // Simulate a pre-upgrade chat without touching the user's profile. Read it
    // first, then confirm that only the first explicit continuation imports it.
    const legacy = (await post('sessions', { new: true })).sessionId;
    await stop();
    const old = new DatabaseSync(path.join(dir, 'chats.db'));
    const marker = 'legacy-' + id();
    const oldMessages = [
      { role: 'user', text: marker, id: id(), media: [] },
      { role: 'assistant', text: 'old reply', id: id(), media: [], status: 'completed' },
    ];
    old.prepare("UPDATE chats SET messages=?, title='Legacy' WHERE id=?").run(JSON.stringify(oldMessages), legacy);
    old.close();
    const countMarker = () => JSON.stringify(requests.at(-1).input).split(marker).length - 1;
    const before = requests.length;
    await listen();
    assert.deepEqual((await post('sessions', { sessionId: legacy })).messages, oldMessages);
    assert.equal(requests.length, before);
    await post('turns', { sessionId: legacy, requestId: id(), text: 'continue legacy' });
    const bound = backend.live.get(legacy).threadId;
    assert.equal(countMarker(), 1, 'legacy handover missing or duplicated');
    await stop();
    await listen();
    const legacyRead = await post('sessions', { sessionId: legacy });
    assert.deepEqual(legacyRead.messages.slice(0, 2), oldMessages);
    await post('turns', { sessionId: legacy, requestId: id(), text: 'continue again' });
    assert.equal(bound, backend.live.get(legacy).threadId);
    assert.equal(countMarker(), 1, 'native resume lost or duplicated the imported context');
    await post('remove', { sessionId: legacy });
  } finally { await stop(); }
}
