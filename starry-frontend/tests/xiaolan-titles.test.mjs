import test from 'node:test';
import assert from 'node:assert/strict';
import { isOpening, openingTitle, pageTitle, workTitle } from '../scripts/xiaolan/titles.mjs';
import { topicDays } from '../src/lib/xiaolanTopics.ts';

test('作品名去掉表情和说明做法的尾巴，太笼统的和系统起的不算', () => {
  for (const [name, title] of [
    ['御驾摇摇'], ['《御驾摇摇》'], ['第 1 课 · 灵感启航'], ['小喵的 AI 创意空间 · 星光农场'], ['日记 - 2026-12-28'], ['我的第一个网页'],
    ['数据分析报告'], ['pelican_bike'], ['star-map'], ['Pelican Riding a Bicycle'],
    ['御驾摇摇 · SVG 2D 动画', '御驾摇摇'], ['🚲 鹈鹕骑单车 | SVG Animation', '鹈鹕骑单车'], ['熊猫滑滑板（SVG 动画）', '熊猫滑滑板'],
    ['恐龙的冰淇淋店 · 星启 Starry', '恐龙的冰淇淋店'], ['贪吃蛇 - 小游戏', '贪吃蛇'], ['  夏夜\n  星图  ', '夏夜 星图'],
    ...['', ' ', 'index', 'index (1)', 'Document', 'Untitled Document', '无标题', '无标题文档', '未命名', 'SVG 动画', 'SVG动画演示', '成品 1',
      'output_final_v2', 'My Web Page', 'style', '📄', 'GPT 图片', '小蓝循环动画', '小蓝动画', '小蓝插画', '小蓝动图', '小蓝改图', '小蓝绘画'].map(vague => [vague, '']),
  ]) assert.equal(workTitle(name), title ?? name, JSON.stringify(name));
  assert.equal(workTitle('长'.repeat(200)).length, 80, '和改名一样最多 80 个字');
});

test('网页的名字取第一个 title，换行和转义照网页显示的样子', () => {
  assert.equal(workTitle(pageTitle('<!doctype html><head><TITLE lang="zh">\n汤姆 &amp; 杰瑞 &middot; 动画</TITLE></head><svg><title>舞台</title></svg>')), '汤姆 & 杰瑞');
  assert.equal(pageTitle('<svg><title>鹈鹕</title><path/></svg>'), '鹈鹕');
  for (const html of ['', '<p>没有标题</p>', '<title></title>']) assert.equal(pageTitle(html), '');
});

test('认得出哪些标题是照第一句话起的，别的都当有人起过', () => {
  const long = '创建一个html文件，内容是SVG绘制一个秦始皇骑摇摇车的2D动画，要求精美，\n不要测试';
  const photo = [{ title: '小狐狸.png' }];
  for (const [text, files = []] of [['你好'], [long], ['画一张海报。\n要求：蓝色，有星星，四周留白，字要大，不要边框，今天就要'], ['', photo], ['🪐'.repeat(55)], ['', []]]) {
    assert.ok(isOpening(openingTitle(text, files), text, files), text);
  }
  assert.ok(isOpening([...long.replace('\n', ' ')].slice(0, 32).join(''), long, []), '最早的版本直接截 32 个字，没有省略号');
  assert.ok(isOpening('看图聊聊', '', photo), '最早只发图片时统一叫这个');
  for (const title of ['我的摇摇车', '秦始皇骑摇摇车', '创建一个网页']) assert.ok(!isOpening(title, long, photo), title);
});

test('长文标题按字符截取，保留第 32 个双码元字符之后的断句判断', () => {
  const first = '🪐'.repeat(32), rest = '后文 '.repeat(50000);
  for (const separator of ['。', '\n  .\t']) {
    const source = first + separator + rest;
    assert.equal(openingTitle(source, []), first);
    assert.ok(isOpening(first, source, []));
  }
  assert.equal(openingTitle(first + rest, []), '🪐'.repeat(31) + '…');
});

test('按本地的零点分成今天、昨天、更早，置顶的不看日子，归档的不列', () => {
  const chat = (id, ...at) => ({ id, updated: +new Date(2026, ...at) });
  const days = (rows, ...now) => Object.fromEntries(topicDays(rows, +new Date(2026, ...now)).map(([name, list]) => [name, list.map(item => item.id)]));
  const rows = [chat('刚做的', 2, 1, 0, 0), chat('昨晚', 1, 28, 23, 59), chat('昨天零点', 1, 28), chat('前天', 1, 27, 23, 59), chat('去年', -3, 1),
    { ...chat('老置顶', 0, 1), pinned: 1 }, { ...chat('归档', 2, 1), archived: 1 }, { ...chat('置顶又归档', 2, 1), pinned: 1, archived: 1 }];
  assert.deepEqual(days(rows, 2, 1, 0, 1), { 置顶: ['老置顶'], 今天: ['刚做的'], 昨天: ['昨晚', '昨天零点'], 更早: ['前天', '去年'] }, '刚过零点，跨月');
  assert.deepEqual(days(rows, 1, 28, 23, 59), { 置顶: ['老置顶'], 今天: ['刚做的', '昨晚', '昨天零点'], 昨天: ['前天'], 更早: ['去年'] }, '电脑的钟慢了一点，新的也算今天');
});
