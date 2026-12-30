// Opt in explicitly. Uses the gateway, real local providers and a disposable database.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { configuration, createXiaolanServer, localWindowsCli } from './xiaolan-codex-server.mjs';
import { HomeAgent } from './xiaolan/agent.mjs';
import { id } from './xiaolan/storage.mjs';

if (!process.argv.includes('--live')) throw Error('使用 --live 才会发起真实请求。');
const cfg = configuration(process.env, true);
if (!cfg.deepseek) throw Error('请先配置 DeepSeek。');
if (process.platform === 'win32') cfg.cli = localWindowsCli(process.env);
const dir = await mkdtemp(path.join(tmpdir(), 'xiaolan-subagents-'));
Object.assign(cfg, { dir, workspace: path.join(dir, 'work'), sharedWorkspace: false, sharingFlags: undefined });
let gateway, agent;
async function start() {
  agent = new HomeAgent(cfg);
  gateway = createXiaolanServer(cfg, agent);
  gateway.listen(0, '127.0.0.1');
  await once(gateway, 'listening');
}
async function stop() {
  if (!gateway?.listening) return;
  const exits = [...agent.clients.values()].map(c => c.child).filter(c => c && c.exitCode === null).map(c => once(c, 'exit'));
  exits.push(once(gateway, 'close'));
  gateway.shutdown();
  gateway.closeIdleConnections();
  await Promise.allSettled(exits);
}
function api() {
  const cookie = 'starry_home_v1=' + id();
  return async (route, body, event) => {
    const response = await fetch('http://127.0.0.1:' + gateway.address().port + '/api/xiaolan/' + route, {
      method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(420000),
      headers: { origin: 'http://127.0.0.1:5173', cookie, 'Content-Type': 'application/json' },
    });
    if (!response.ok) throw Error(route + ' ' + response.status + ' ' + (await response.json()).error);
    if (!event) return response.json();
    let buffer = '', result;
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      const parts = buffer.split('\n\n');
      buffer = parts.pop();
      for (const part of parts) {
        const match = /^event: (\w+)\ndata: (.+)/.exec(part);
        if (!match) continue;
        const value = JSON.parse(match[2]);
        if (match[1] === 'subagent') await event(value);
        if (match[1] === 'done') result = value;
      }
    }
    return result;
  };
}

async function verify(provider, manage) {
  const post = api();
  const profile = { provider, model: provider === 'openai' ? cfg.model : cfg.deepseek.model, effort: 'low' };
  const { sessionId } = await post('sessions', { new: true, profile, permission: 'full' });
  const requestId = id(), markers = ['A', 'B'].map(prefix => prefix + id().slice(0, 5).toUpperCase());
  const text = '请立刻真实调用原生 spawn_agent 并行启动两名独立的子智能体。不要模拟、不要自己代做。' +
    '任务名分别为 north 和 south。给 north 的代号是 ' + markers[0] + '，给 south 的代号是 ' + markers[1] + '。' +
    '每位只处理自己的代号，各自先用 update_plan 建立两步执行清单，然后各自在自己的线程中只执行一次命令 ' +
    'node -e "setTimeout(()=>console.log(123),' + (manage ? 16000 : 3500) + ')"，命令完成后更新清单，并原样回复各自代号。' +
    '禁止访问文件、网络和记忆，禁止使用其他工具代替原生子智能体。等待两位结束，每次等待不超过 20 秒。' +
    '已被停止的不要重启或替它做。最终简短汇总各自结果。';
  const states = new Map();
  let checked = false, stopped = '', sent = '';
  const result = await post('turns', { sessionId, requestId, text, profile }, async row => {
    assert.doesNotMatch(JSON.stringify(row), /"threadId"|senderThreadId|agentThreadId|rawResponseItem|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i);
    const prev = states.get(row.id);
    if (prev?.status !== row.status || row.channel !== prev?.channel || row.activity.length !== prev?.activity.length) {
      console.log(provider, row.name, row.status, row.channel || '-', 'task', row.task.length, 'events', row.activity.length, 'steps', row.steps?.length || 0);
    }
    states.set(row.id, row);
    if (!checked && row.canStop && row.channel) {
      checked = true;
      const reload = await post('sessions', { sessionId });
      assert.equal(reload.requestId, requestId);
      assert.ok(reload.messages.at(-1).agents.some(a => a.id === row.id));
      await assert.rejects(api()('subagents', { sessionId, requestId, agentId: row.id, action: 'stop' }), /404/);
      await assert.rejects(post('subagents', { sessionId, requestId: id(), agentId: row.id, action: 'stop' }), /409/);
    }
    const active = [...states.values()].filter(a => a.channel && a.canStop);
    if (manage && !stopped && active.length === 2) {
      const [one, two] = active;
      stopped = two.id;
      const receipt = await post('subagents', { sessionId, requestId, agentId: one.id, action: 'message',
        id: id(), text: '请在原代号后面加上字母 Q，其他要求不变。' });
      assert.equal(receipt.channel, one.channel);
      sent = receipt.channel;
      await post('subagents', { sessionId, requestId, agentId: two.id, action: 'stop' });
    }
  });
  const reply = result.messages.at(-1);
  console.log(profile.model, reply.status, reply.text.slice(0, 140), reply.note || '',
    reply.agents?.map(a => [a.name, a.status, a.result?.slice(0, 80), a.steps?.map(s => s.status), a.activity.map(s => s.kind)]));
  assert.equal(reply.status, 'completed');
  assert.equal(reply.runtime.model, profile.model);
  assert.equal(reply.agents?.length, 2);
  assert.equal(states.size, 2);
  assert.ok(checked);
  if (manage) assert.ok(stopped && sent);
  for (const row of reply.agents) {
    assert.ok((row.task || row.taskName) && row.endedAt && !row.channel && !row.canStop);
    assert.doesNotMatch(JSON.stringify(row), /gAAAAA[A-Za-z0-9_-]{64}/);
    assert.equal(row.status, row.id === stopped ? 'interrupted' : 'completed');
    if (row.id !== stopped) {
      const marker = markers.find(code => row.task.includes(code)) ?? markers[['north', 'south'].indexOf(row.taskName)];
      assert.ok(marker && row.result?.includes(marker));
      assert.ok(row.activity.some(s => s.kind === 'tool' && !s.running && !s.failed));
      if (manage) {
        assert.ok(row.activity.some(s => s.kind === sent));
        assert.ok(row.result.includes(marker + 'Q'), '子任务未采用补充的编号后缀');
      }
    }
  }
  assert.equal(agent.live.get(sessionId).client.subagents.size, 0);
  await assert.rejects(post('subagents', { sessionId, requestId, action: 'stopAll' }), /409/);
  return async () => {
    const saved = (await post('sessions', { sessionId })).messages.at(-1).agents;
    assert.deepEqual(saved, reply.agents);
    console.log(provider, 'confirmed after gateway restart');
  };
}

try {
  await start();
  const runs = await Promise.allSettled(['openai', 'deepseek'].map(p => verify(p, process.argv.includes('--manage'))));
  await stop();
  await start();
  for (const run of runs) {
    if (run.status === 'fulfilled') await run.value();
    else { console.error(run.reason); process.exitCode = 1; }
  }
} finally {
  await stop();
  await rm(dir, { recursive: true, force: true, maxRetries: 4 });
}
