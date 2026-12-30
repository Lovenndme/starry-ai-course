import test from 'node:test';
import assert from 'node:assert/strict';
import { newsOf, openState, topicState } from '../src/lib/xiaolanTopics.ts';

const row = more => ({ id: 'star', title: '夏夜星图', updated: 1, running: 0, unread: '', ...more });
const elsewhere = { sessionId: 'hello', title: '你好', messages: [] };
const here = more => ({ sessionId: 'star', title: '夏夜星图', messages: [], ...more });

test('别的对话：等人的最要紧，再是正在做，最后才是做完没看', () => {
  assert.equal(topicState(row(), elsewhere), undefined, '看过的只写时间');
  assert.equal(topicState(row({ unread: 'completed' }), elsewhere), 'done');
  for (const unread of ['failed', 'interrupted']) assert.equal(topicState(row({ unread }), elsewhere), 'unfinished');
  assert.equal(topicState(row({ running: 1, unread: 'completed' }), elsewhere), 'running', '又开始做了，上一次的结果先不提');
  for (const waiting of ['answer', 'approval']) assert.equal(topicState(row({ running: 1, waiting }), elsewhere), waiting);
  assert.equal(topicState({ id: 'star', title: '夏夜星图', updated: 1, running: 0 }, elsewhere), undefined, '旧网关不说看没看过，就和以前一样');
});

test('眼前这段：点开当场就算看过，等不等人以窗口里的为准', () => {
  assert.equal(topicState(row({ unread: 'completed' }), here({ pending: 'copy' })), undefined, '不用等网关回话');
  assert.equal(topicState(row({ running: 1 }), here({ approvals: [{ detail: '安装工具' }] })), 'approval');
  assert.equal(topicState(row({ running: 1 }), here({ approvals: [{ detail: '', questions: [{ label: '什么颜色？' }] }] })), 'answer');
  assert.equal(topicState(row({ running: 1, waiting: 'approval' }), here({ approvals: [] })), 'running', '刚答完，列表还是旧的');
  assert.equal(topicState(row({ running: 1, waiting: 'approval' }), here({ pending: 'copy' })), 'approval', '刚点开、网关还没回话时，先别换来换去地闪');
});

test('窗口里这段对话有没有要说的：等人的最要紧，自己停下来的不算没做完', () => {
  const states = Object.fromEntries(['running', 'completed', 'failed', 'interrupted', undefined].map(status => [status, openState(here(), status)]));
  assert.deepEqual(states, { running: 'running', completed: 'done', failed: 'unfinished', interrupted: undefined, undefined });
  assert.equal(openState(here({ approvals: [{ detail: '安装工具' }] }), 'running'), 'approval');
  assert.equal(openState(here({ approvals: [{ detail: '', questions: [{ label: '什么颜色？' }] }] }), 'running'), 'answer');
});

test('悬浮球先说最要紧的：等人的，再是做好的，还在做的最后', () => {
  const rows = [{ running: 1 }, { unread: 'failed' }, { running: 1, waiting: 'approval', left: 2000, timeoutMs: 300000 }, { unread: 'completed' }, { running: 1, waiting: 'answer' }];
  const news = newsOf(rows.map((more, i) => ({ ...row(more), id: String(i), media: [] })));
  assert.deepEqual(news.map(item => item.state), ['answer', 'approval', 'done', 'unfinished', 'running']);
  assert.equal(news[0].until, undefined);
  assert.equal(news[0].timeoutMs, undefined);
  assert.equal(news[1].timeoutMs, 300000);
  assert.ok(Math.abs(news[1].until - Date.now() - 2000) < 100, '剩下的时间换成这台电脑上的钟点');
  assert.equal(news[2].until, undefined);
});
