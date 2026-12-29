import test from 'node:test';
import assert from 'node:assert/strict';
import { addSent, arrived, blank, composerDraft, dropSent, moveDraft, saveDraft, settle, standIn } from '../src/lib/xiaolanPending.ts';

const said = (id, text) => ({ id, role: 'user', text, media: [] });
const reply = (id, more = {}) => ({ id, role: 'assistant', text: '好', media: [], status: 'completed', ...more });
const star = { sessionId: 'star', title: '夏夜星图', messages: [said('u1', '画星图'), reply('a1')], permission: 'ask', profile: { model: 'm1', effort: 'max' } };
const nothing = { sessionId: '', title: '', messages: [], pending: 'unknown' };
const seen = (...chats) => ({ chats: new Map(chats.map(c => [c.sessionId, c])),
  history: [{ id: 'star', title: '夏夜星图', updated: 2, running: 0 }, { id: 'old', title: '旧对话', updated: 1, running: 0, archived: 1 }] });
const typed = (draft, more = {}) => ({ ...blank, draft, ...more });
const picture = { name: '小狐狸.png', dataUrl: 'data:image/png;base64,AA==', size: 1 };

test('计划模式只暂时盖住已选权限。重开计划、主动退出、实施和发送失败时与当前轮次一致', () => {
  for (const permission of ['full', 'ask', 'approve']) {
    const drafts = new Map();
    const chat = { ...star, permission, messages: [reply('p1', { runtime: { plan: true } })] };
    assert.equal(composerDraft(drafts, chat).plan, true, '刷新后从上次方案恢复');
    saveDraft(drafts, 'star', { plan: false, exitedPlan: 'p1' });
    assert.equal(composerDraft(drafts, chat).plan, false, '退出只影响这一份方案');
    const next = { ...chat, messages: [...chat.messages, reply('p2', { runtime: { plan: true } })] };
    assert.equal(composerDraft(drafts, next).plan, true);
    const implementing = addSent(next, 'r2', '实施', [], false);
    assert.equal(composerDraft(drafts, implementing).plan, false);
    assert.equal(implementing.permission, permission);
    assert.equal(composerDraft(drafts, dropSent(implementing)).plan, true, '实施没有发出时仍是只读');
    assert.equal(chat.permission, permission);
  }
});

test('运行、排队和重连中的模式优先使用网关返回的实际值', () => {
  const drafts = new Map();
  const queued = { ...star, queue: [{ plan: true }] };
  assert.equal(composerDraft(drafts, queued).plan, true);
  assert.equal(composerDraft(drafts, { ...queued, activePlan: false }).plan, false);
  assert.equal(composerDraft(drafts, { ...star, activePlan: true }).plan, true);
  assert.equal(composerDraft(drafts, addSent(star, 'p1', '先规划', [], true)).plan, true);
  saveDraft(drafts, 'star', { plan: true });
  assert.equal(composerDraft(drafts, { ...star, activePlan: false }).plan, false);
  assert.equal(composerDraft(drafts, { ...star, queue: [{ plan: false }] }).plan, false);
  assert.equal(composerDraft(drafts, star).plan, true, '临时状态不改写草稿');
});

test('点一段对话，马上就是那一段', () => {
  const back = standIn(nothing, 'star', false, seen(star));
  assert.deepEqual([back.sessionId, back.messages, back.pending], ['star', star.messages, 'copy'], '看过的先显示上次的内容');

  const first = standIn(star, 'old', false, seen(star));
  assert.deepEqual([first.sessionId, first.title, first.archived, first.messages.length, first.pending], ['old', '旧对话', 1, 0, 'unknown'],
    '没看过的先换标题，内容不能说成是空的');
  assert.deepEqual([first.permission, first.profile], [star.permission, star.profile], '模型和权限先沿用，免得按钮闪没了');

  const fresh = standIn(star, undefined, true, seen(star));
  assert.deepEqual([fresh.sessionId, fresh.title, fresh.messages.length, fresh.pending], ['', '新对话', 0, 'new']);
  assert.equal(standIn(nothing, undefined, false, seen()).pending, 'unknown', '第一次打开还不知道会是哪一段');
  assert.equal(standIn(first, 'old', false, seen()).pending, 'unknown', '重新连接时，不知道的还是不知道');
  assert.equal(standIn({ ...star, pending: 'saving' }, 'star', false, seen()).pending, 'copy', '换设置时关了窗口，再打开不能一直停在「正在保存」');
});

test('先显示的旧内容里，没有要小蓝在场才能用的按钮', () => {
  const live = { ...star, requestId: 'r', activePlan: true, canSteer: true, status: '正在处理', liveTitle: '画星星', approvals: [{ approvalId: 'x' }], queue: [{ id: 'q', text: '下一条' }] };
  for (const copy of [standIn(nothing, 'star', false, seen(live)), standIn(live, 'star', false, seen())])
    for (const key of ['requestId', 'activePlan', 'canSteer', 'status', 'liveTitle', 'approvals', 'queue']) assert.equal(copy[key], undefined, key);
});

test('关窗时正在做的作品，再打开时卡片先在，旧地址不拿去加载', () => {
  const work = { kind: 'file', live: true, name: 'w', title: '首页.html', url: '/api/xiaolan/live/star/1' };
  assert.deepEqual(standIn({ ...star, live: [work] }, 'star', false, seen()).live, [{ ...work, url: '' }], '那一轮可能已经做完了，旧地址打开是一行报错');
  assert.equal(standIn(star, 'star', false, seen()).live, undefined);
});

test('发出去的话马上出现，小蓝收到以后换成正式的那条', () => {
  const chat = addSent(star, 'r1', '再亮一点', [picture, { ...picture, name: '说明.md', document: true }]);
  const [question, answer] = chat.messages.slice(-2);
  assert.deepEqual([question.id, question.text, question.pending], ['r1', '再亮一点', true]);
  assert.deepEqual(question.media.map(f => [f.kind, f.title, f.url]), [['upload', '小狐狸.png', picture.dataUrl], ['attachment', '说明.md', picture.dataUrl]]);
  assert.deepEqual([answer.role, answer.status, answer.pending], ['assistant', 'running', true]);
  assert.deepEqual(dropSent(chat).messages, star.messages, '没发成就撤掉这两条，别的不动');
});

test('发出去的话在确认之前一直留底', () => {
  const sent = { id: 'r1', draft: '再亮一点', uploads: [picture] };
  const kept = more => new Map([['star', typed('', { sent, ...more })]]);

  const arrived = kept();
  settle(arrived, { ...star, messages: [...star.messages, said('r1', '再亮一点')] });
  assert.equal(arrived.size, 0, '送到了就不用留');

  const lost = kept();
  settle(lost, star);
  assert.deepEqual(lost.get('star'), typed('再亮一点', { uploads: [picture], sent: undefined }), '没送到就放回输入框');

  const more = kept({ draft: '加上月亮', plan: true });
  settle(more, star);
  assert.deepEqual([more.get('star').draft, more.get('star').plan], ['再亮一点\n加上月亮', true], '等的时候又写的字也不能丢');

  const next = kept({ draft: '加上月亮' });
  settle(next, { ...star, messages: [said('r1', '再亮一点')] });
  assert.equal(next.get('star').draft, '加上月亮', '送到了，只留新写的');

  const plan = new Map([['star', typed('', { sent: { ...sent, draft: '', uploads: [], plan: true } })]]);
  settle(plan, star);
  assert.equal(plan.get('star')?.plan, true, '「实施这个计划」没送到，就还在计划模式里');

  const others = kept();
  settle(others, { ...star, sessionId: 'old' });
  assert.ok(others.get('star').sent, '别的对话的消息说明不了这一条');
});

test('新对话拿到编号，已经写的字跟着走', () => {
  const drafts = new Map([['', typed('你好', { plan: true })]]);
  moveDraft(drafts, '', 'new1');
  assert.deepEqual([...drafts], [['new1', typed('你好', { plan: true })]]);

  const gone = new Map([['old', typed('写了一半', { sent: { id: 'r', draft: '没送到的', uploads: [] } })], ['star', typed('本来就有的')]]);
  moveDraft(gone, 'old', 'star');
  assert.deepEqual([gone.has('old'), gone.get('star').draft], [false, '本来就有的\n没送到的\n写了一半'], '原来那段没了，草稿挪到眼前这一段');

  const work = { name: '星图.html', dataUrl: 'http://127.0.0.1/api/xiaolan/media/old/1.file', mediaName: '1.file' };
  const taken = new Map([['old', typed('帽子改成金色', { uploads: [work, picture] })]]);
  moveDraft(taken, 'old', 'star');
  assert.deepEqual(taken.get('star'), typed('帽子改成金色', { uploads: [picture] }), '那段对话里的作品跟着它一起没了，带过来也发不出去');

  const same = new Map([['star', typed('别动')]]);
  moveDraft(same, 'star', 'star');
  assert.equal(same.get('star').draft, '别动');
});

test('草稿清空了就不占地方', () => {
  const drafts = new Map();
  saveDraft(drafts, 'star', { draft: '字' });
  saveDraft(drafts, 'star', { draft: '' });
  assert.equal(drafts.size, 0);
});

test('指着作品说的话，网关收下了才算发出去，没收下要还回来', () => {
  const sent = addSent(star, 'p9', '在作品上说的', []);
  assert.equal(arrived(sent, 'p9'), undefined, '只是先显示出来，还不知道');
  assert.equal(arrived(dropSent(sent), 'p9'), false);
  assert.equal(arrived({ ...star, messages: [...star.messages, said('p9', '在作品上说的')] }, 'p9'), true);
});
