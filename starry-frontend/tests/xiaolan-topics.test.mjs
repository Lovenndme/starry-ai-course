import test from 'node:test';
import assert from 'node:assert/strict';
import { topicState } from '../src/lib/xiaolanTopics.ts';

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
