import test from 'node:test';
import assert from 'node:assert/strict';
import { directSegment, keepPromise, reviseSegmentLocally, scriptLines } from '../src/lib/animation/film-script.mjs';

/** 「改一处」只动孩子点到的地方。每条用例都写出改完应有的整段剧本，和实际结果逐字段比较。 */
const beat = (actor, action, start, seconds, more = {}) => ({ actor, action, start, seconds, times: 1, amount: 'medium', pace: 'normal', ...more });

const SNEEZE = {
  title: '打喷嚏融化了',
  cast: [
    { id: 'dudu', name: '嘟嘟', kind: 'character', aliases: ['小恐龙', '恐龙'] },
    { id: 'bunny', name: '小兔子', kind: 'character', aliases: ['兔子'] },
    { id: 'icecream', name: '冰淇淋', kind: 'thing', aliases: ['草莓冰淇淋'] },
    { id: 'fire', name: '小火苗', kind: 'thing', aliases: ['火苗', '火焰'] },
  ],
  script: {
    segmentId: 'seg2',
    order: 2,
    seconds: 6,
    by: 'local',
    mood: 'funny',
    transition: 'page',
    beats: [
      beat('dudu', 'sneeze', 0.3, 2.2, { amount: 'big' }),
      beat('bunny', 'startle', 1.6, 0.9),
      beat('icecream', 'melt', 1.9, 2.4),
      beat('bunny', 'look', 2.9, 1.2),
      beat('dudu', 'sad', 4, 1.7),
    ],
    camera: [
      { move: 'push', target: 'dudu', start: 0, seconds: 1.4, amount: 'small' },
      { move: 'push', target: 'icecream', start: 2.1, seconds: 2.2, amount: 'medium' },
    ],
    effects: [{ type: 'steam', start: 2.2, seconds: 2.6, at: 'icecream' }],
    note: '火苗喷完别急着往下演，让冰淇淋慢慢化。',
  },
};

const RAMP = {
  title: '跳坡抓终点',
  cast: [
    { id: 'orange', name: '橘橘', kind: 'vehicle', aliases: ['橙色的车', '戴帽子的车'] },
    { id: 'yellow', name: '阿轮', kind: 'vehicle', aliases: ['黄色的车', '小黄车'] },
    { id: 'teal', name: '蓝蓝', kind: 'vehicle', aliases: ['蓝色的车', '小蓝车'] },
    { id: 'flag', name: '终点线', kind: 'thing', aliases: ['布带', '黑白格', '旗子'] },
    { id: 'ramp', name: '彩虹坡道', kind: 'place', aliases: ['彩虹', '坡道'] },
  ],
  script: {
    segmentId: 'seg4',
    order: 4,
    seconds: 7,
    by: 'local',
    mood: 'sunny',
    transition: 'dissolve',
    beats: [
      beat('orange', 'drive', 0.3, 1.6, { pace: 'fast', to: 'yellow' }),
      beat('yellow', 'bounce', 0.6, 1.4, { times: 3 }),
      beat('teal', 'jump', 1.9, 1.7, { amount: 'big', pace: 'slow' }),
      beat('teal', 'cheer', 4, 1.5),
      beat('orange', 'jump', 4.2, 0.9),
      beat('yellow', 'jump', 4.5, 0.9),
      beat('all', 'bounce', 5.5, 1.1, { times: 2 }),
    ],
    camera: [
      { move: 'follow', target: 'teal', start: 0.4, seconds: 3.2, amount: 'medium' },
      { move: 'pull', start: 3.9, seconds: 2.2, amount: 'medium' },
    ],
    effects: [
      { type: 'sparkle', start: 2.4, seconds: 1.8, at: 'flag' },
      { type: 'confetti', start: 3.9, seconds: 2.9 },
    ],
    note: '蓝蓝跳起来之前先缩一下，像弹簧一样。',
  },
};

/** 构思阶段：孩子说完第一句，小蓝排好的剧本，接着说第二句 */
const TOLD_TASK = { segmentId: 'seg4', order: 4, title: RAMP.title, cast: RAMP.cast, approxSec: 5, studentIdea: '橘橘先跳两下，再开到右边，镜头慢慢推近' };
const TOLD = { title: RAMP.title, cast: RAMP.cast, script: directSegment(TOLD_TASK) };

const round = (value) => Math.round(value * 100) / 100;
/** 从 at 开始的都晚 by 秒；从头就在的镜头变长 */
const later = (segment, by, at = 0) => {
  segment.beats.forEach((item) => { if (item.start >= at) item.start = round(item.start + by); });
  for (const item of [...segment.camera, ...segment.effects]) {
    if (item.start >= at && item.start > 0) item.start = round(item.start + by);
    else if (item.start + item.seconds > at) item.seconds = round(item.seconds + by);
  }
  segment.seconds = round(segment.seconds + by);
};
const at = (segment, actor, action) => segment.beats.find((item) => item.actor === actor && item.action === action);
const drop = (segment, actor, action) => { segment.beats = segment.beats.filter((item) => !(item.actor === actor && (!action || item.action === action))); };
const push = (target, seconds, amount = 'medium') => ({ move: 'push', target, start: 0, seconds, amount });

/** [孩子说的话, 改完应该差在哪]；没写到的地方必须和上一版一模一样 */
const CASES = {
  打喷嚏: [SNEEZE, [
    ['先停一下，再动', (s) => { later(s, 0.8); s.beats.push(beat('all', 'hold', 0.2, 0.7)); }],
    ['镜头推近，先停一下再变', (s) => { later(s, 0.8); s.camera = [push('dudu', 6.8)]; s.beats.push(beat('all', 'hold', 0.2, 0.7)); }],
    ['最后多停一会儿', (s) => { s.seconds = 7.2; s.beats.push(beat('all', 'hold', 5.8, 1.35)); }],
    ['慢一点', (s) => { for (const item of [...s.beats, ...s.camera, ...s.effects]) Object.assign(item, { start: round(item.start * 1.3), seconds: round(item.seconds * 1.3) }); s.seconds = 7.8; }],
    ['小兔子慢一点', (s) => { Object.assign(at(s, 'bunny', 'startle'), { pace: 'slow', seconds: 1.17 }); Object.assign(at(s, 'bunny', 'look'), { pace: 'slow', seconds: 1.56 }); }],
    ['再跳高一点', (s) => { s.beats.push(beat('dudu', 'jump', 5.85, 0.9, { amount: 'big' })); s.seconds = 7.1; }],
    ['让小兔子跳一下', (s) => { s.beats.push(beat('bunny', 'jump', 4.25, 0.9)); }],
    ['嘟嘟先停一下，再打喷嚏', (s) => { later(s, 0.8); s.beats.push(beat('dudu', 'hold', 0.2, 0.7)); }],
    ['不要镜头', (s) => { s.camera = [{ move: 'still', start: 0, seconds: 6, amount: 'medium' }]; }],
    ['别让小兔子动', (s) => { drop(s, 'bunny'); s.beats.push(beat('bunny', 'hold', 0, 5.9)); }],
    ['天黑下来', (s) => { s.mood = 'night'; }],
    ['下雨了', (s) => { s.effects.unshift({ type: 'rain', start: 0, seconds: 6 }); }],
    ['把垂头丧气改成哈哈笑', (s) => { Object.assign(at(s, 'dudu', 'sad'), { action: 'laugh', seconds: 1.4 }); }],
    ['嘟嘟打喷嚏的时候，小兔子跳起来', (s) => { s.beats.push(beat('bunny', 'jump', 0.3, 0.9)); }],
    ['冰淇淋晚一点再化', (s) => { at(s, 'icecream', 'melt').start = 2.7; }],
    ['小兔子不要吓一跳了，转个圈', (s) => { Object.assign(at(s, 'bunny', 'startle'), { action: 'spin', seconds: 1.2 }); }],
    ['小兔子不要吓一跳了，最后转个圈', (s) => { drop(s, 'bunny', 'startle'); s.beats.push(beat('bunny', 'spin', 5.85, 1.2)); s.seconds = 7.4; }],
  ]],
  冲过终点: [RAMP, [
    ['橘橘开得快一点', (s) => { at(s, 'orange', 'drive').seconds = 1.2; }],
    ['蓝蓝跳得再高一点', (s) => { at(s, 'teal', 'jump').seconds = 2.13; at(s, 'teal', 'cheer').start = 4.13; }],
    ['跳高一点', (s) => {
      for (const item of s.beats) if (['jump', 'bounce'].includes(item.action)) item.amount = 'big';
      at(s, 'teal', 'jump').seconds = 2.13;
      at(s, 'teal', 'cheer').start = 4.13;
    }],
    ['多跳两下', (s) => { Object.assign(at(s, 'teal', 'jump'), { times: 3, seconds: 3.74 }); at(s, 'teal', 'cheer').start = 5.74; s.seconds = 7.6; }],
    ['不要彩纸', (s) => { s.effects.pop(); }],
    ['橘橘不要跳，改成转圈', (s) => { Object.assign(at(s, 'orange', 'jump'), { action: 'spin', seconds: 1.2 }); }],
    ['橘橘不要开那么快', (s) => { Object.assign(at(s, 'orange', 'drive'), { pace: 'normal', seconds: 2.08 }); }],
    ['橘橘开到左边', (s) => { at(s, 'orange', 'drive').to = 'left'; }],
    ['镜头跟着橘橘', (s) => { s.camera = [{ move: 'follow', target: 'orange', start: 0, seconds: 7, amount: 'medium' }]; }],
    ['最后大家一起欢呼', (s) => { s.beats.push(beat('all', 'cheer', 6.75, 1.6)); s.seconds = 8.7; }],
    ['一开始蓝蓝先挥挥手', (s) => { later(s, 1.65); s.seconds = 8.7; s.beats.push(beat('teal', 'wave', 0.3, 1.5)); }],
  ]],
  接着说: [TOLD, [
    ['慢一点', (s) => { for (const item of [...s.beats, ...s.camera]) Object.assign(item, { start: round(item.start * 1.3), seconds: round(item.seconds * 1.3) }); s.seconds = 6.5; }],
    ['再让阿轮转个圈', (s) => { s.beats.push(beat('yellow', 'spin', 4.45, 1.2)); s.seconds = 6; }],
    ['再跳高一点', (s) => { at(s, 'orange', 'jump').amount = 'big'; }],
    ['用翻页开场', (s) => { s.transition = 'page'; }],
    ['跳三下', (s) => { Object.assign(at(s, 'orange', 'jump'), { times: 3, seconds: 1.6 }); at(s, 'orange', 'drive').start = 2.1; }],
    ['改成蓝蓝飞到右边', (s) => { Object.assign(at(s, 'orange', 'drive'), { actor: 'teal', action: 'fly', seconds: 2.4 }); }],
    ['蓝蓝也跟着跳', (s) => { s.beats.push(beat('teal', 'jump', 0.8, 0.9)); }],
    ['开到终点线那里', (s) => { at(s, 'orange', 'drive').to = 'flag'; }],
    ['不想要橘橘开走', (s) => { drop(s, 'orange', 'drive'); }],
  ]],
};
const NOT_UNDERSTOOD = ['今天天气真不错呀你好', '声音大一点', '嗯嗯好', '不要停', '像棉花糖一样软软的'];

const tell = (segment) => ({ segmentId: segment.script.segmentId, order: segment.script.order, title: segment.title, cast: segment.cast, approxSec: segment.script.seconds });
const told = (script) => ({ ...script, beats: script.beats.filter((item) => !item.extra) });
/** 数值差一分以内算一样；时长 pace 这类镜头里可省的字段不比 */
const tidy = (script) => ({
  ...script,
  beats: script.beats.map((item) => ({ ...item })).sort((a, b) => a.start - b.start || a.actor.localeCompare(b.actor)),
  camera: script.camera.map(({ pace, ...item }) => item),
  effects: script.effects.slice().sort((a, b) => a.start - b.start),
});
function sameWithin(actual, expected, path = '') {
  if (typeof expected === 'number' && typeof actual === 'number') return assert.ok(Math.abs(actual - expected) <= 0.021, `${path}：是 ${actual}，应为 ${expected}`);
  if (expected === null || typeof expected !== 'object') return assert.equal(actual, expected, path);
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), `${path} 的字段`);
  for (const key of Object.keys(expected)) sameWithin(actual[key], expected[key], `${path}.${key}`);
}
function checkLimits(script) {
  assert.ok(script.seconds >= 3 && script.seconds <= 10);
  assert.ok(script.beats.length >= 1 && script.beats.length <= 10 && script.camera.length <= 2 && script.effects.length <= 3);
  for (const item of [...script.beats, ...script.camera, ...script.effects]) {
    assert.ok(Number.isFinite(item.seconds) && Number.isFinite(item.start) && item.start >= 0 && item.seconds >= 0.3, JSON.stringify(item));
    assert.ok(item.start + item.seconds <= script.seconds + 0.011, `超出这一段：${JSON.stringify(item)}`);
  }
}

for (const [name, [segment, cases]] of Object.entries(CASES)) {
  for (const [note, change] of cases) {
    test(`改一处（${name}）：${note}`, () => {
      const before = structuredClone(segment.script);
      const after = reviseSegmentLocally(tell(segment), segment.script, note);
      assert.deepEqual(segment.script, before, '不能改传进来的剧本');
      assert.deepEqual(reviseSegmentLocally(tell(segment), segment.script, note), after, '同样的话结果要一样');
      checkLimits(after);
      const expected = structuredClone(told(before));
      expected.note = '';
      change(expected);
      sameWithin(tidy(told(after)), tidy(expected));
      const text = scriptLines(after, { ...tell(segment), seconds: after.seconds }).map((line) => line.text).join('');
      assert.equal(/[A-Za-z]|undefined|NaN/.test(text), false, text);
    });
  }
}

/** 只有这几个动作的一段，用来试边界 */
const segmentOf = (beats, more = {}) => ({ title: '试一试', cast: RAMP.cast, script: { ...RAMP.script, beats, camera: [], effects: [], note: '', ...more } });
const revised = (segment, note) => reviseSegmentLocally(tell(segment), segment.script, note);

test('改一处：唯一的动作也能去掉，换成停住', () => {
  const after = revised(segmentOf([beat('orange', 'jump', 0.4, 0.9)]), '不要跳');
  assert.deepEqual(after.beats.map((item) => item.action), ['hold']);
});

test('改一处：「不要跑」只去掉跑，进场和离场都留着', () => {
  const beats = [beat('orange', 'enter', 0.3, 1.2), beat('orange', 'drive', 1.6, 1.5, { to: 'right' }), beat('orange', 'wave', 3.3, 1), beat('orange', 'exit', 4.5, 1.4, { to: 'out-right' })];
  assert.deepEqual(told(revised(segmentOf(beats), '橘橘不要开了')).beats.map((item) => item.action), ['enter', 'wave', 'exit']);
});

test('改一处：「不要下雨，改成下雪」是换掉，时间照旧，别的效果不动', () => {
  const effects = [{ type: 'rain', start: 1, seconds: 4 }, { type: 'sparkle', start: 2, seconds: 1.5, at: 'flag' }];
  const after = revised(segmentOf(RAMP.script.beats, { effects }), '不要下雨，改成下雪');
  assert.deepEqual(after.effects, [{ type: 'snow', start: 1, seconds: 4 }, effects[1]]);
  assert.deepEqual(after.beats, RAMP.script.beats);
});

test('改一处：已经有 10 个动作还要加，让出一个小反应，新说的一定在', () => {
  const beats = Array.from({ length: 10 }, (_, index) => beat(['orange', 'teal', 'yellow'][index % 3], 'look', round(0.3 + index * 0.62), 0.5, { amount: 'small' }));
  const after = revised(segmentOf(beats), '最后橘橘轻轻挥手');
  checkLimits(after);
  assert.equal(after.beats.length, 10);
  assert.ok(at(after, 'orange', 'wave'));
});

test('改一处：加快以后，效果和镜头也不会拖到段外', () => {
  const after = revised(
    segmentOf([beat('orange', 'jump', 0.4, 0.9)], { seconds: 10, camera: [{ move: 'pull', start: 9.7, seconds: 0.3, amount: 'medium' }], effects: [{ type: 'sparkle', start: 9.68, seconds: 0.3 }] }),
    '快一点',
  );
  assert.equal(after.seconds, 7.5);
  checkLimits(after);
});

test('改一处：随便改多少次，时间、数量都不出界，也不会改坏', () => {
  const say = ['慢一点', '快一点', '再跳高一点', '橘橘再转个圈', '最后大家一起欢呼', '先停一下，再动', '不要跳', '镜头跟着蓝蓝', '下雨了', '不要下雨，改成下雪', '蓝蓝先挥挥手', '最后多停一会儿', '多跳两下', '橘橘开到左边', '不要镜头', '别让阿轮动', '改成大家一起转圈', '跳之前先停一下'];
  let seed = 7;
  const next = (count) => (seed = (seed * 1103515245 + 12345) % 2147483648) % count;
  for (const segment of [SNEEZE, RAMP, TOLD]) {
    for (let round = 0; round < 40; round += 1) {
      let { script } = segment;
      const said = [];
      for (let turn = 0; turn < 15; turn += 1) {
        said.push(say[next(say.length)]);
        script = reviseSegmentLocally({ ...tell(segment), approxSec: script.seconds }, script, said.at(-1));
        try {
          checkLimits(script);
        } catch (error) {
          throw new Error(`${said.join(' / ')}：${error.message}`);
        }
      }
    }
  }
});

test('改一处：没听懂就原样返回，连小提示也不动', () => {
  for (const segment of [SNEEZE, RAMP, TOLD]) {
    for (const note of NOT_UNDERSTOOD) assert.deepEqual(reviseSegmentLocally(tell(segment), segment.script, note), segment.script, note);
  }
});

test('改一处：接着说三句，三句都算数', () => {
  let script = TOLD.script;
  for (const note of ['慢一点', '再跳高一点', '镜头跟着橘橘']) script = reviseSegmentLocally({ ...tell(TOLD), approxSec: script.seconds }, script, note);
  assert.equal(script.seconds, 6.5);
  assert.equal(at(script, 'orange', 'jump').amount, 'big');
  assert.deepEqual([script.camera.length, script.camera[0].move, script.camera[0].target], [1, 'follow', 'orange']);
  assert.ok(at(script, 'orange', 'drive'));
});

test('改一处：最长 10 秒，再加就整体压短，一个动作都不丢', () => {
  let script = RAMP.script;
  for (const note of ['最后大家一起欢呼', '一开始蓝蓝先挥挥手', '最后多停一会儿']) script = reviseSegmentLocally({ ...tell(RAMP), approxSec: script.seconds }, script, note);
  checkLimits(script);
  assert.equal(script.seconds, 10);
  assert.equal(script.beats.length, RAMP.script.beats.length + 3);
});

/* ---------- 小蓝改完，再对一遍孩子要的都有了没有 ---------- */

const QUIET = segmentOf([beat('orange', 'talk', 0.4, 1.4), beat('teal', 'look', 1.9, 1.2), beat('orange', 'nod', 3.2, 0.8)], { seconds: 4.5, by: 'ai', note: '原来的' });
/** 小蓝写回来的：底稿上改几笔 */
const written = (beats, more = {}) => ({ ...QUIET.script, beats, note: '小蓝说的', ...more });
const promise = (note, answer) => keepPromise(tell(QUIET), QUIET.script, note, answer);
const doing = ({ beats }) => beats.filter((item) => !item.extra).map(({ actor, action }) => `${actor}.${action}`);

test('对一遍：小蓝原样交回来，就照孩子的话直接改', () => {
  for (const [note, act] of [['蓝蓝变大', 'teal.grow'], ['橘橘难过地低下头', 'orange.sad'], ['跳起来', 'orange.jump']]) {
    const after = promise(note, structuredClone(QUIET.script));
    assert.ok(doing(after).includes(act), `「${note}」要有 ${act}，现在是 ${doing(after)}`);
    checkLimits(after);
  }
  const same = promise('像棉花糖一样软软的', structuredClone(QUIET.script));
  assert.deepEqual(same.beats, QUIET.script.beats, '电脑也没听懂，就还是原来的');
});

test('对一遍：漏了一个动作就补上，先后照孩子说的，别的和小蓝写的一样', () => {
  const [talk, look, nod] = QUIET.script.beats;
  const jumps = beat('orange', 'jump', 4.2, 1.4, { times: 3 });
  const spins = beat('orange', 'spin', 4.2, 1.2);
  const later = promise('让橘橘先跳三下，再转个圈', written([talk, look, nod, jumps], { seconds: 6 }));
  assert.deepEqual(doing(later), ['orange.talk', 'teal.look', 'orange.nod', 'orange.jump', 'orange.spin']);
  assert.ok(at(later, 'orange', 'spin').start >= jumps.start + jumps.seconds, '转圈接在跳的后面');
  assert.deepEqual(later.beats.slice(0, 4), [talk, look, nod, jumps], '小蓝写好的不动');
  assert.deepEqual([later.by, later.note], ['ai', '小蓝说的']);
  checkLimits(later);

  const sooner = promise('让橘橘先跳三下，再转个圈', written([talk, look, nod, spins], { seconds: 6 }));
  assert.deepEqual(doing(sooner), ['orange.talk', 'teal.look', 'orange.nod', 'orange.jump', 'orange.spin']);
  assert.ok(at(sooner, 'orange', 'spin').start >= at(sooner, 'orange', 'jump').start + at(sooner, 'orange', 'jump').seconds, '跳插在转圈前面');
  checkLimits(sooner);
});

test('对一遍：叫蓝蓝挥手，小蓝写成橘橘挥手，不算照做', () => {
  const after = promise('蓝蓝挥挥手', written([...QUIET.script.beats, beat('orange', 'wave', 4.2, 1.5)], { seconds: 6 }));
  assert.ok(doing(after).includes('teal.wave'), doing(after).join(' '));
});

test('对一遍：照做了的一个字都不动', () => {
  const [talk, look, nod] = QUIET.script.beats;
  const answers = [
    ['橘橘先害怕得发抖，后来高兴地跳起来', [beat('orange', 'shake', 0.4, 0.9), talk, look, beat('orange', 'jump', 4.2, 0.9)]], // 「高兴地」是怎么跳，不是另一个动作
    ['最后橘橘对着大家鞠躬', [talk, look, nod, beat('orange', 'lean', 4.2, 1, { say: '鞠躬' })]],
    ['大家一起跳起来', [talk, look, nod, beat('orange', 'jump', 4.2, 0.9), beat('teal', 'jump', 4.2, 0.9)]],
    ['把第一个动作改成跳', [beat('orange', 'jump', 0.4, 0.9), look, nod]],
    ['不要点头', [talk, look]],
  ];
  for (const [note, beats] of answers) {
    const answer = written(beats, { seconds: 6 });
    assert.equal(promise(note, answer), answer, note);
  }
  const petals = written(QUIET.script.beats, { effects: [{ type: 'confetti', start: 1, seconds: 2 }] });
  assert.equal(promise('终点线飘下来', petals), petals, '东西飘下来，小蓝用效果演也算');
});
