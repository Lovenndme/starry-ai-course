import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createXiaolanServer } from '../scripts/xiaolan-codex-server.mjs';
import { HomeAgent } from '../scripts/xiaolan/agent.mjs';
import { CodexClient } from '../scripts/xiaolan/codex.mjs';
import { Chats, id } from '../scripts/xiaolan/storage.mjs';

test('原生线程列表按每批最多 100 个绑定编号查询，处理分页，跳过临时和未授权的线程', async () => {
  const client = new CodexClient({});
  client.ready = async () => {};
  const ids = Array.from({ length: 207 }, () => id());
  const queried = [];
  client.rpc = async (method, { includedThreadIds, cursor, limit, archived, useStateDbOnly }) => {
    assert.equal(method, 'thread/list');
    assert.equal(archived, true);
    assert.equal(useStateDbOnly, true);
    assert.ok(includedThreadIds.length > 0 && includedThreadIds.length <= 100);
    assert.ok(limit <= 100);
    if (!cursor) queried.push(...includedThreadIds);
    const start = Number(cursor || 0), end = start + 37;
    const data = includedThreadIds.slice(start, end).map(key => ({ id: key, ephemeral: key === ids[42] }));
    data.push({ id: 'other-user' });
    return { data, nextCursor: end < includedThreadIds.length ? String(end) : null };
  };
  assert.deepEqual(await client.savedThreads([], true), []);
  const threads = await client.savedThreads(ids, true);
  assert.deepEqual(queried, ids);
  assert.deepEqual(threads.map(t => t.id), ids.filter(key => key !== ids[42]));
});

test('第 101 个对话后还能打开、搜回和恢复最早的归档，同步所有批次的标题', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'starry-many-chats-'));
  const cookie = id(), owner = createHash('sha256').update(cookie).digest('hex');
  const chats = new Chats(dir);
  const threads = new Map();
  let server;
  t.after(async () => {
    if (server?.listening) {
      const closed = once(server, 'close');
      server.shutdown();
      await closed;
    }
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  try {
    chats.db.exec('BEGIN');
    for (let i = 0; i < 103; i++) {
      const chat = chats.create(owner), question = id(), thread = id();
      chat.title = '对话 ' + i;
      chat.messages = [{ id: question, role: 'user', text: '问题', media: [] },
        { id: id(), role: 'assistant', text: '完成', status: 'completed', media: [] }];
      chat.native = { openai: { id: thread, through: 2, turns: { [question]: 'turn' } } };
      chats.put(chat);
      if (!i) await chats.organize(chat, { archived: true });
      threads.set(thread, { id: thread, sessionId: chat.id, question, archived: !i, name: '同步标题 ' + i });
    }
    const draft = chats.create(owner);
    assert.equal(chats.create(owner).id, draft.id);
    assert.equal(chats.list(owner, '对话').length, 103);
    assert.equal(chats.bindings(owner).length, 103);
    assert.deepEqual(chats.bindings('someone-else'), []);
    chats.db.exec('COMMIT');
  } finally { chats.close(); }
  const [first, second] = threads.values(), newest = [...threads.values()].at(-1);
  const client = new CodexClient({});
  client.ready = async () => {};
  client.rpc = async (method, { threadId, includedThreadIds, archived, searchTerm }) => {
    if (method === 'thread/list') {
      assert.ok(includedThreadIds.length <= 100);
      const data = includedThreadIds.map(key => threads.get(key)).filter(row => row.archived === archived);
      return { data: data.map(row => [first, second, newest].includes(row) ? row : { id: row.id }) };
    }
    if (method === 'thread/searchOccurrences') {
      return { data: threadId === first.id && searchTerm === '老对话的正文' ? [{}] : [] };
    }
    assert.equal(threadId, first.id);
    if (method === 'thread/unarchive') { first.archived = false; return {}; }
    assert.equal(method, 'thread/turns/list');
    return { data: [{ id: 'turn', items: [
      { type: 'userMessage', clientId: first.question, content: [{ type: 'text', text: '老对话的正文' }] },
      { type: 'agentMessage', phase: 'final_answer', text: '完成' },
    ] }] };
  };
  const config = { dir, model: 'gpt-test', mode: 'api', origins: [] };
  server = createXiaolanServer(config, new HomeAgent(config, client));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const post = async (route, body) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/xiaolan/' + route, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie: 'starry_home_v1=' + cookie },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const sessionId = first.sessionId;
  const opened = await post('sessions', { sessionId });
  assert.equal(opened.history.length, 103);
  assert.equal(opened.archived, 1);
  assert.equal(opened.title, first.name);
  assert.equal(opened.history.find(row => row.id === second.sessionId).title, second.name);
  assert.equal(opened.history.find(row => row.id === newest.sessionId).title, newest.name);
  assert.equal(opened.messages[0].text, '老对话的正文');
  const found = await post('history', { query: '老对话的正文' });
  assert.deepEqual(found.map(row => row.id), [sessionId]);
  await post('organize', { sessionId, change: { archived: false } });
  assert.equal(first.archived, false);
  assert.equal((await post('sessions', { sessionId })).archived, 0);
});
