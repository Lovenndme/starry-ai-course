import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FILM_JOB_SCHEMA,
  FILM_SCRIPT_SCHEMA,
  ACTIONS,
  CAMERA_MOVES,
  TRANSITIONS,
  EFFECTS,
  MOODS,
  PLACES,
  CAST_KINDS,
  PromptInputError,
  resolveAction,
  normalizeFilmJob,
  normalizeFilmScript,
  mergeRevisedSegment,
  directSegment,
  directLocally,
  reviseSegmentLocally,
  describeBeat,
  describeCamera,
  describeEffect,
  scriptLines,
  splitBookIntoSegments,
} from '../src/lib/animation/film-script.mjs';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');

const CAST_RACE = [
  { id: 'orange', name: '橘橘', kind: 'vehicle' },
  { id: 'yellow', name: '阿轮', kind: 'vehicle' },
  { id: 'teal', name: '蓝蓝', kind: 'vehicle' },
  { id: 'flag', name: '终点线', kind: 'thing', aliases: ['布带', '终点布带'] },
  { id: 'mill', name: '风车', kind: 'thing' },
  { id: 'balloon', name: '气球', kind: 'flyer' },
];

const CAST_GURU = [
  { id: 'guru', name: '咕噜', kind: 'character' },
  { id: 'jiujiu', name: '啾啾', kind: 'flyer' },
  { id: 'flower', name: '红花', kind: 'thing' },
];

const CAST_SWEET = [
  { id: 'dudu', name: '嘟嘟', kind: 'character' },
  { id: 'icecream', name: '冰淇淋', kind: 'thing' },
  { id: 'rabbit', name: '小兔子', kind: 'character' },
];

function makeJob(idea, { cast = CAST_RACE, seconds = 8, extra = {} } = {}) {
  return {
    schema: FILM_JOB_SCHEMA,
    requestId: 'req-test',
    sessionId: 'sess-test',
    targetVersion: 1,
    baseJobId: null,
    voluntaryChangeNote: null,
    targetTotalSeconds: 30,
    originalBook: {
      sourceArtifactId: 'art-1',
      picturebookId: 'pb-1',
      sourceVersion: 2,
      title: '赛车比赛',
      authorNickname: '小星',
      styleLabel: '水彩',
      pageCount: 4,
      synopsis: '三辆赛车比赛。',
    },
    segments: [
      {
        order: 1,
        segmentId: 'seg1',
        title: '热身',
        pageNumbers: [1],
        approxSec: seconds,
        source: 'student',
        studentIdea: idea,
        sourceText: idea,
        cast,
        ...extra,
      },
    ],
  };
}

function directed(idea, options = {}) {
  const job = normalizeFilmJob(makeJob(idea, options));
  const script = directLocally(job);
  return { job, script, seg: script.segments[0] };
}

const beatsOf = (seg, actor) => seg.beats.filter((beat) => beat.actor === actor);
const firstIndex = (seg, predicate) => seg.beats.findIndex(predicate);

/* -------------------------------------------------------------------------- */
/* 常量、词汇表和 resolveAction                                                */
/* -------------------------------------------------------------------------- */

test('规格常量、中文词汇表齐全且全部冻结', () => {
  assert.equal(FILM_JOB_SCHEMA, 'starry-animation-film-job/v1');
  assert.equal(FILM_SCRIPT_SCHEMA, 'starry-film-script/v1');
  const expectedActions = [
    'walk', 'run', 'hop', 'drive', 'fly', 'slide', 'roll', 'swim', 'enter', 'exit',
    'jump', 'spin', 'sway', 'shake', 'nod', 'refuse', 'wave', 'look', 'lean', 'bounce', 'dance', 'talk', 'sit', 'float',
    'flap', 'stretch', 'eat', 'blow', 'sneeze', 'laugh', 'sad', 'startle', 'cheer', 'sleep', 'hold', 'fall',
    'grow', 'shrink', 'appear', 'vanish', 'glow', 'melt', 'gray', 'color',
  ];
  assert.deepEqual(Object.keys(ACTIONS).sort(), expectedActions.slice().sort());
  assert.deepEqual(Object.keys(ACTIONS).filter((id) => ACTIONS[id].group === 'travel').sort(), ['drive', 'enter', 'exit', 'fly', 'hop', 'roll', 'run', 'slide', 'swim', 'walk']);
  assert.equal(ACTIONS.jump.label, '跳');
  assert.equal(ACTIONS.hold.label, '停住');
  assert.equal(ACTIONS.melt.label, '融化');
  assert.equal(CAMERA_MOVES.push.label, '推近');
  assert.equal(CAMERA_MOVES.follow.label, '跟着');
  assert.equal(TRANSITIONS.curtain.label, '拉幕布');
  assert.equal(MOODS.warm.label, '温馨');
  assert.equal(EFFECTS.wind.label, '大风');
  assert.equal(CAST_KINDS.vehicle.label, '车');
  assert.ok(Object.keys(PLACES).length > 0);
  const maps = { ACTIONS, CAMERA_MOVES, TRANSITIONS, EFFECTS, MOODS, PLACES, CAST_KINDS };
  for (const [name, map] of Object.entries(maps)) {
    assert.equal(Object.isFrozen(map), true, `${name} 要冻结`);
    for (const info of Object.values(map)) {
      assert.equal(Object.isFrozen(info), true, `${name} 的条目要冻结`);
      assert.equal(typeof info.label, 'string');
      assert.ok(info.label.length > 0);
    }
  }
  for (const info of Object.values(ACTIONS)) {
    assert.ok(['travel', 'act', 'change'].includes(info.group));
    assert.equal(typeof info.seconds, 'number');
  }
  assert.throws(() => { ACTIONS.jump.label = '飞'; }, TypeError);
});

test('resolveAction 按角色种类换成能做到的动作，未知返回 null', () => {
  assert.equal(resolveAction('character', 'jump'), 'jump');
  assert.equal(resolveAction('character', 'drive'), 'run');
  assert.equal(resolveAction('character', 'fly'), 'fly');
  assert.equal(resolveAction('vehicle', 'walk'), 'drive');
  assert.equal(resolveAction('vehicle', 'drive'), 'drive');
  assert.equal(resolveAction('vehicle', 'melt'), 'shrink');
  assert.equal(resolveAction('vehicle', 'flap'), 'bounce');
  assert.equal(resolveAction('vehicle', 'wave'), 'wave');
  assert.equal(resolveAction('flyer', 'walk'), 'hop');
  assert.equal(resolveAction('flyer', 'drive'), 'fly');
  assert.equal(resolveAction('flyer', 'flap'), 'flap');
  assert.equal(resolveAction('thing', 'walk'), 'slide');
  assert.equal(resolveAction('thing', 'run'), 'slide');
  assert.equal(resolveAction('thing', 'hop'), 'slide');
  assert.equal(resolveAction('thing', 'drive'), 'slide');
  assert.equal(resolveAction('thing', 'wave'), 'bounce');
  assert.equal(resolveAction('thing', 'nod'), 'bounce');
  assert.equal(resolveAction('thing', 'cheer'), 'bounce');
  assert.equal(resolveAction('thing', 'laugh'), 'bounce');
  assert.equal(resolveAction('thing', 'sneeze'), 'shake');
  assert.equal(resolveAction('thing', 'startle'), 'shake');
  assert.equal(resolveAction('thing', 'flap'), 'float');
  for (const [from, to] of [['sad', 'sway'], ['sleep', 'sway'], ['look', 'sway'], ['refuse', 'sway'], ['blow', 'sway'], ['eat', 'sway'], ['stretch', 'sway']]) {
    assert.equal(resolveAction('thing', from), to);
  }
  assert.equal(resolveAction('thing', 'spin'), 'spin');
  assert.equal(resolveAction('place', 'glow'), 'glow');
  assert.equal(resolveAction('place', 'shake'), 'shake');
  assert.equal(resolveAction('place', 'gray'), 'gray');
  assert.equal(resolveAction('place', 'color'), 'color');
  assert.equal(resolveAction('place', 'hold'), 'hold');
  assert.equal(resolveAction('place', 'jump'), 'sway');
  assert.equal(resolveAction('place', 'run'), 'sway');
  assert.equal(resolveAction('character', 'juggle'), null);
  assert.equal(resolveAction('vehicle', 'toString'), null);
  assert.equal(resolveAction('vehicle', '__proto__'), null);
  assert.equal(resolveAction('vehicle', 'constructor'), null);
  assert.equal(resolveAction('truck', 'jump'), 'jump');
  assert.equal(resolveAction('vehicle', null), null);
  assert.equal(resolveAction('vehicle', 42), null);
  for (const id of Object.keys(ACTIONS)) {
    for (const kind of Object.keys(CAST_KINDS)) {
      const resolved = resolveAction(kind, id);
      assert.ok(resolved === null || Object.hasOwn(ACTIONS, resolved), `${kind} ${id}`);
    }
  }
});

/* -------------------------------------------------------------------------- */
/* normalizeFilmJob                                                            */
/* -------------------------------------------------------------------------- */

test('normalizeFilmJob 收拾字段、截断超长文本、去控制字符且不改输入', () => {
  const input = makeJob('  橘橘\u0000跳一下\u0007  ', {
    extra: {
      title: '热身\u0001',
      sourceText: '长'.repeat(700),
      studentIdea: '想'.repeat(400),
      cast: [
        { id: 'orange', name: '  橘橘\u0002 ', kind: 'truck', aliases: Array.from({ length: 10 }, (_, i) => `小${i}`) },
        { id: 'flag', name: '终点线', kind: 'thing', aliases: '不是数组' },
      ],
      cast2: undefined,
    },
  });
  input.segments[0].cast[0].aliases.push('多出来的', '多出来的2');
  input.segments[0].title = '热'.repeat(50);
  input.originalBook.synopsis = '概'.repeat(500);
  input.originalBook.picturebookId = ' pb\u0007 ';
  const before = JSON.stringify(input);
  const job = normalizeFilmJob(input);
  assert.equal(JSON.stringify(input), before, '不修改输入');
  assert.equal(job.schema, FILM_JOB_SCHEMA);
  assert.equal(job.version, undefined);
  assert.equal(job.targetVersion, 1);
  const seg = job.segments[0];
  assert.equal(seg.order, 1);
  assert.equal(seg.title.length, 40);
  assert.equal(seg.studentIdea.length, 300);
  assert.equal(seg.studentIdea.includes('\u0000'), false);
  assert.equal(seg.sourceText.length, 600);
  assert.equal(job.originalBook.synopsis.length, 400);
  assert.equal(job.originalBook.picturebookId, 'pb');
  assert.equal(seg.cast.length, 2);
  assert.equal(seg.cast[0].kind, 'thing', '不认识 kind 按 thing');
  assert.equal(seg.cast[0].name, '橘橘');
  assert.deepEqual(seg.cast[0].aliases, ['小0', '小1', '小2', '小3', '小4', '小5', '小6', '小7']);
  assert.deepEqual(seg.cast[1].aliases, []);
  assert.notEqual(job, input);
  assert.notEqual(job.segments[0], input.segments[0]);
});

test('normalizeFilmJob 收拾 approxSec、别名和可选字段', () => {
  const input = makeJob('走');
  input.segments[0].approxSec = 100;
  input.segments[0].cast[0].aliases = ['橘橘', ' 小橘 ', '小橘', '', '小\u0001橘2', 'a', 'b', 'c', 'd', 'e', 'f', 'g'];
  assert.equal(normalizeFilmJob(input).segments[0].approxSec, 10);
  input.segments[0].approxSec = -2;
  assert.equal(normalizeFilmJob(input).segments[0].approxSec, 3);
  input.segments[0].approxSec = '6.126';
  assert.equal(normalizeFilmJob(input).segments[0].approxSec, 6.13);
  input.segments[0].approxSec = 'abc';
  assert.equal(normalizeFilmJob(input).segments[0].approxSec, 5);
  input.segments[0].cast[0].aliases = ['橘橘', ' 小橘 ', '小橘', '', '小\u0001橘2', 'a', 'b', 'c', 'd', 'e', 'f', 'g'];
  const job = normalizeFilmJob(input);
  assert.deepEqual(job.segments[0].cast[0].aliases, ['小橘', '小橘2', 'a', 'b', 'c', 'd', 'e', 'f']);
  const bare = { schema: FILM_JOB_SCHEMA, segments: [{ segmentId: 'a', cast: [{ id: 'x', name: '小x' }] }] };
  const normalizedBare = normalizeFilmJob(bare);
  assert.equal(normalizedBare.originalBook.title, '');
  assert.equal(normalizedBare.originalBook.pageCount, 0);
  assert.equal(normalizedBare.targetTotalSeconds, 30);
  assert.equal(normalizedBare.segments[0].source, 'student');
  assert.equal(normalizedBare.segments[0].approxSec, 5);
  assert.equal(normalizedBare.baseJobId, null);
  assert.equal(normalizedBare.change, undefined);
  assert.equal(normalizedBare.baseScript, undefined);
  assert.equal(normalizedBare.segments[0].cast[0].kind, 'thing');
});

test('normalizeFilmJob 不支持的结构抛出儿童能懂的中文 PromptInputError', () => {
  const bad = [
    null,
    'abc',
    [],
    {},
    { schema: 'wrong', segments: [] },
    { schema: FILM_JOB_SCHEMA },
    { schema: FILM_JOB_SCHEMA, segments: [] },
    { schema: FILM_JOB_SCHEMA, segments: 'nope' },
    { schema: FILM_JOB_SCHEMA, segments: Array.from({ length: 9 }, (_, i) => ({ segmentId: `s${i}`, cast: [{ id: 'a', name: '甲' }] })) },
  ];
  const base = makeJob('走');
  const cases = [
    () => { const j = structuredClone(base); j.segments[0].segmentId = ''; return j; },
    () => { const j = structuredClone(base); j.segments[0].segmentId = 'bad id!'; return j; },
    () => { const j = structuredClone(base); j.segments[0].segmentId = 'x'.repeat(49); return j; },
    () => { const j = structuredClone(base); j.segments[0].segmentId = '__proto__'; return j; },
    () => { const j = structuredClone(base); j.segments[1] = { ...j.segments[0] }; return j; },
    () => { const j = structuredClone(base); j.segments[0] = null; return j; },
    () => { const j = structuredClone(base); j.segments[0].cast = []; return j; },
    () => { const j = structuredClone(base); j.segments[0].cast = Array.from({ length: 9 }, (_, i) => ({ id: `c${i}`, name: `角色${i}` })); return j; },
    () => { const j = structuredClone(base); j.segments[0].cast[0] = null; return j; },
    () => { const j = structuredClone(base); j.segments[0].cast[0].id = 'all'; return j; },
    () => { const j = structuredClone(base); j.segments[0].cast[0].id = 'bad id'; return j; },
    () => { const j = structuredClone(base); j.segments[0].cast[1].id = 'orange'; return j; },
    () => { const j = structuredClone(base); j.segments[0].cast[0].name = '   '; return j; },
    () => { const j = structuredClone(base); j.segments[0].cast[0].name = 123; return j; },
    () => { const j = structuredClone(base); j.change = 'seg1'; return j; },
    () => { const j = structuredClone(base); j.change = { segmentId: 'seg2', note: '改一下' }; return j; },
    () => { const j = structuredClone(base); j.baseScript = null; j.change = { segmentId: 'seg1', note: '改一下' }; return j; },
    () => { const j = structuredClone(base); j.baseScript = { schema: 'x', segments: [] }; j.change = { segmentId: 'seg1', note: '改一下' }; return j; },
    () => { const j = structuredClone(base); j.baseScript = directLocally(j); j.change = { segmentId: 'seg1', note: '   ' }; return j; },
    () => { const j = structuredClone(base); j.baseScript = directLocally(j); j.change = { segmentId: 'seg1', note: '改'.repeat(201) }; return j; },
    () => { const j = structuredClone(base); j.baseScript = { schema: FILM_SCRIPT_SCHEMA, segments: [{ segmentId: 'other' }] }; j.change = { segmentId: 'seg1', note: '改一下' }; return j; },
  ];
  bad.push(...cases.map((make) => make()));
  for (const input of bad) {
    let thrown = null;
    try {
      normalizeFilmJob(input);
    } catch (error) {
      thrown = error;
    }
    assert.ok(thrown, `应当抛错：${JSON.stringify(input)?.slice(0, 180)}`);
    assert.equal(thrown.name, 'PromptInputError');
    assert.ok(thrown instanceof PromptInputError);
    assert.ok(thrown instanceof Error);
    assert.match(thrown.message, /[\u3400-\u9fff]/);
    assert.ok(thrown.message.length <= 80);
    assert.equal(/[A-Za-z_]/.test(thrown.message.replace(/PromptInputError|all/g, '')), false, thrown.message);
  }
});

test('normalizeFilmJob 接受带 baseScript 与 change 的改一处任务', () => {
  const baseScript = directLocally(makeJob('橘橘跳一下'));
  const input = { ...makeJob('橘橘慢慢走到右边'), targetVersion: 3, change: { segmentId: 'seg1', note: ' 改成橘橘快速跳到左边 ' }, baseScript };
  const job = normalizeFilmJob(input);
  assert.deepEqual(job.change, { segmentId: 'seg1', note: '改成橘橘快速跳到左边' });
  assert.deepEqual(job.baseScript, baseScript);
  assert.equal(job.targetVersion, 3);
  assert.notEqual(job.baseScript, baseScript);
  assert.notEqual(job.baseScript.segments[0], baseScript.segments[0]);
  const note = '改'.repeat(200);
  assert.equal(normalizeFilmJob({ ...input, change: { segmentId: 'seg1', note } }).change.note.length, 200);
});

/* -------------------------------------------------------------------------- */
/* 本地导演：验收 B 的 16 句话和否定句                                           */
/* -------------------------------------------------------------------------- */

test('B1 三辆赛车并排晃动热身，镜头缓缓拉近看清它们兴奋的表情', () => {
  const { seg } = directed('三辆赛车并排晃动热身，镜头缓缓拉近看清它们兴奋的表情');
  assert.deepEqual(beatsOf(seg, 'all').map((beat) => beat.action), ['sway']);
  const push = seg.camera.find((cue) => cue.move === 'push');
  assert.ok(push, '要有 push 镜头');
  assert.ok(push.seconds >= seg.seconds / 2, `${push.seconds} 应不少于 ${seg.seconds / 2}`);
});

test('B2 一阵大风卷走终点布带，三辆赛车先愣住一下再猛冲追上去', () => {
  const { seg } = directed('一阵大风卷走终点布带，三辆赛车先愣住一下再猛冲追上去');
  assert.ok(seg.beats.some((beat) => beat.actor === 'flag' && beat.action === 'exit'), '终点布带要离场');
  assert.ok(seg.effects.some((effect) => effect.type === 'wind'), '要有 wind 效果');
  const holdIndex = firstIndex(seg, (beat) => beat.actor === 'all' && beat.action === 'hold');
  const runIndex = firstIndex(seg, (beat) => beat.actor === 'all' && beat.action === 'run');
  assert.ok(holdIndex >= 0 && runIndex >= 0, 'all 要 hold 再 run');
  assert.ok(holdIndex < runIndex);
  assert.ok(seg.beats.slice(holdIndex + 1).some((beat) => beat.actor === 'all' && beat.action === 'run'));
  assert.ok(beatsOf(seg, 'all').some((beat) => beat.action === 'run' && beat.pace === 'fast'));
});

test('B3 风车转动，三辆车绕圈差点撞上，蓝蓝指着风吹的方向', () => {
  const { seg } = directed('风车转动，三辆车绕圈差点撞上，蓝蓝指着风吹的方向');
  assert.ok(seg.beats.some((beat) => beat.actor === 'mill' && beat.action === 'spin'));
  assert.ok(seg.beats.some((beat) => beat.actor === 'all' && ['spin', 'drive'].includes(beat.action)));
  assert.ok(seg.beats.some((beat) => beat.actor === 'teal' && ['wave', 'look'].includes(beat.action)));
  assert.ok(seg.effects.some((effect) => effect.type === 'wind'));
  assert.ok(seg.beats.every((beat) => !['red', 'green'].includes(beat.actor)));
});

test('B4 蓝蓝冲上彩虹坡道高高跃起，空中稍微停半拍抓住终点线', () => {
  const { seg } = directed('蓝蓝冲上彩虹坡道高高跃起，空中稍微停半拍抓住终点线');
  const runIndex = firstIndex(seg, (beat) => beat.actor === 'teal' && beat.action === 'run');
  const jumpIndex = firstIndex(seg, (beat) => beat.actor === 'teal' && beat.action === 'jump');
  const holdIndex = firstIndex(seg, (beat) => beat.actor === 'teal' && beat.action === 'hold');
  assert.ok(runIndex >= 0 && jumpIndex >= 0 && holdIndex >= 0, JSON.stringify(seg.beats));
  assert.ok(runIndex < jumpIndex && jumpIndex < holdIndex);
  assert.equal(seg.beats[jumpIndex].amount, 'big');
  assert.equal(seg.effects.some((effect) => effect.type === 'rainbow'), false, '彩虹坡道是地点，不是 rainbow 效果');
});

test('B5 三辆车并排冲过终点线欢呼，一阵风又吹跑气球收尾定格', () => {
  const { seg } = directed('三辆车并排冲过终点线欢呼，一阵风又吹跑气球收尾定格');
  const runIndex = firstIndex(seg, (beat) => beat.actor === 'all' && beat.action === 'run');
  const cheerIndex = firstIndex(seg, (beat) => beat.actor === 'all' && beat.action === 'cheer');
  assert.ok(runIndex >= 0 && cheerIndex >= 0 && runIndex < cheerIndex);
  assert.ok(seg.beats.some((beat) => beat.actor === 'balloon' && beat.action === 'exit'));
  assert.ok(seg.effects.some((effect) => effect.type === 'wind'));
  const maxStart = Math.max(...seg.beats.map((beat) => beat.start));
  const last = seg.beats.find((beat) => beat.start === maxStart && beat.action === 'hold');
  assert.ok(last, '最后要是 hold');
  assert.equal(seg.beats[seg.beats.length - 1].action, 'hold');
});

test('B6 橘橘跳 3 次，然后用 2 秒开到右边', () => {
  const { seg } = directed('橘橘跳 3 次，然后用 2 秒开到右边');
  const jump = seg.beats.find((beat) => beat.actor === 'orange' && beat.action === 'jump');
  const drive = seg.beats.find((beat) => beat.actor === 'orange' && beat.action === 'drive');
  assert.ok(jump && drive);
  assert.equal(jump.times, 3);
  assert.equal(drive.seconds, 2);
  assert.equal(drive.to, 'right');
  assert.ok(jump.start + jump.seconds <= drive.start + 1e-9, 'drive 在 jump 之后');
});

test('B7 橘橘追蓝蓝', () => {
  const { seg } = directed('橘橘追蓝蓝');
  assert.ok(seg.beats.some((beat) => beat.actor === 'orange' && beat.action === 'run' && beat.to === 'teal'), JSON.stringify(seg.beats));
});

test('B8 一边转圈一边变大（没有主语）同时开始', () => {
  const { seg } = directed('一边转圈一边变大');
  const spin = seg.beats.find((beat) => beat.actor === 'orange' && beat.action === 'spin');
  const grow = seg.beats.find((beat) => beat.actor === 'orange' && beat.action === 'grow');
  assert.ok(spin && grow);
  assert.equal(spin.start, grow.start);
});

test('B9 镜头先拉远，再跟着阿轮：两个镜头先后不重叠', () => {
  const { seg } = directed('镜头先拉远，再跟着阿轮');
  assert.equal(seg.camera.length, 2);
  const [pull, follow] = seg.camera;
  assert.equal(pull.move, 'pull');
  assert.equal(follow.move, 'follow');
  assert.equal(follow.target, 'yellow');
  assert.ok(pull.start < follow.start);
  assert.ok(pull.start + pull.seconds <= follow.start + 1e-9);
});

test('B10 好看一点：兜底主角 sway 与镜头 push', () => {
  const { seg } = directed('好看一点');
  assert.ok(seg.beats.some((beat) => beat.actor === 'orange' && beat.action === 'sway'));
  assert.ok(seg.camera.some((cue) => cue.move === 'push'));
});

test('B11 咕噜鼻子抖动蓄力停半拍，突然打出巨大的彩虹喷嚏', () => {
  const { seg } = directed('咕噜鼻子抖动蓄力停半拍，突然打出巨大的彩虹喷嚏', { cast: CAST_GURU });
  const shake = firstIndex(seg, (beat) => beat.actor === 'guru' && beat.action === 'shake');
  const hold = firstIndex(seg, (beat) => beat.actor === 'guru' && beat.action === 'hold');
  const sneeze = firstIndex(seg, (beat) => beat.actor === 'guru' && beat.action === 'sneeze');
  assert.ok(shake >= 0 && hold >= 0 && sneeze >= 0, JSON.stringify(seg.beats));
  assert.ok(shake < hold && hold < sneeze);
  assert.equal(seg.beats[sneeze].amount, 'big');
  assert.ok(seg.effects.some((effect) => effect.type === 'rainbow'));
});

test('B12 小鸟啾啾急得扑翅膀，镜头拉远露出整座黑白小镇', () => {
  const { seg } = directed('小鸟啾啾急得扑翅膀，镜头拉远露出整座黑白小镇', { cast: CAST_GURU });
  assert.ok(seg.beats.some((beat) => beat.actor === 'jiujiu' && beat.action === 'flap'));
  assert.ok(seg.camera.some((cue) => cue.move === 'pull'));
});

test('B13 咕噜偷偷瞄着红花，啾啾赶紧飞过去捂住它的嘴定格', () => {
  const { seg } = directed('咕噜偷偷瞄着红花，啾啾赶紧飞过去捂住它的嘴定格', { cast: CAST_GURU });
  assert.ok(seg.beats.some((beat) => beat.actor === 'guru' && beat.action === 'look'));
  const fly = seg.beats.find((beat) => beat.actor === 'jiujiu' && beat.action === 'fly');
  assert.ok(fly);
  assert.equal(fly.pace, 'fast');
  assert.equal(fly.to, 'guru');
  assert.equal(seg.beats[seg.beats.length - 1].action, 'hold');
});

test('B14 嘟嘟吸气耸肩停半拍打喷嚏，火苗喷出，冰淇淋慢慢化塌', () => {
  const { seg } = directed('嘟嘟吸气耸肩停半拍打喷嚏，火苗喷出，冰淇淋慢慢化塌', { cast: CAST_SWEET });
  const dudu = (action) => firstIndex(seg, (beat) => beat.actor === 'dudu' && beat.action === action);
  const inhale = seg.beats.findIndex((beat) => beat.actor === 'dudu' && ['stretch', 'lean'].includes(beat.action));
  const hold = dudu('hold');
  const sneeze = dudu('sneeze');
  assert.ok(inhale >= 0 && hold >= 0 && sneeze >= 0, JSON.stringify(seg.beats));
  assert.ok(inhale < hold && hold < sneeze);
  assert.ok(seg.effects.some((effect) => effect.type === 'fire'));
  const melt = seg.beats.find((beat) => beat.actor === 'icecream' && beat.action === 'melt');
  assert.ok(melt);
  assert.equal(melt.pace, 'slow');
});

test('B15 镜头慢慢靠近嘟嘟低头叹气的样子，动作轻缓安静', () => {
  const { seg } = directed('镜头慢慢靠近嘟嘟低头叹气的样子，动作轻缓安静', { cast: CAST_SWEET });
  const push = seg.camera.find((cue) => cue.move === 'push');
  assert.ok(push);
  assert.equal(push.target, 'dudu');
  assert.ok(seg.beats.some((beat) => beat.actor === 'dudu' && beat.action === 'sad'));
  assert.ok(['sad', 'calm'].includes(seg.mood));
});

test('B16 大家一起举起甜筒轻晃庆祝，镜头慢慢拉远停在温暖的夕阳门前', () => {
  const { seg } = directed('大家一起举起甜筒轻晃庆祝，镜头慢慢拉远停在温暖的夕阳门前', { cast: CAST_SWEET });
  assert.ok(seg.beats.some((beat) => beat.actor === 'all' && ['cheer', 'sway'].includes(beat.action)), JSON.stringify(seg.beats));
  assert.ok(seg.camera.some((cue) => cue.move === 'pull'));
  assert.equal(seg.mood, 'warm');
});

test('本地导演：不要、别、没有后面的动作不当成要做的动作', () => {
  const { seg } = directed('橘橘别跳，慢慢开到右边');
  assert.deepEqual(seg.beats.filter((beat) => beat.action !== 'bounce').map((beat) => beat.action), ['drive']);
  const tail = seg.beats.filter((beat) => beat.action === 'bounce');
  assert.ok(tail.every((beat) => beat.actor === 'orange' && beat.amount === 'small' && beat.start >= seg.beats[0].start + seg.beats[0].seconds - 0.011));
  assert.equal(seg.beats.some((beat) => ['jump', 'spin'].includes(beat.action)), false);
  assert.equal(seg.beats[0].actor, 'orange');
  assert.equal(seg.beats[0].to, 'right');
  assert.equal(seg.beats[0].pace, 'slow');
  const more = directed('橘橘没有跳，也不要转圈，走到左边');
  assert.equal(more.seg.beats.some((beat) => ['jump', 'spin'].includes(beat.action)), false);
  assert.ok(more.seg.beats.some((beat) => beat.action === 'drive' && beat.to === 'left'));
  const negEffect = directed('橘橘跳一下，不要彩虹');
  assert.equal(negEffect.seg.effects.some((effect) => effect.type === 'rainbow'), false);
  const notNegated = directed('橘橘特别开心地跳一下');
  assert.ok(notNegated.seg.beats.some((beat) => beat.action === 'jump'));
});

test('本地导演：句子切分、顺序、同时、速度、局部改一处', () => {
  const seq = directed('橘橘慢慢走，然后飞快跳一下');
  assert.equal(seq.seg.beats[0].action, 'drive');
  assert.equal(seq.seg.beats[0].pace, 'slow');
  assert.equal(seq.seg.beats[1].action, 'jump');
  assert.equal(seq.seg.beats[1].pace, 'fast');
  assert.ok(seq.seg.beats[1].start >= seq.seg.beats[0].start + seq.seg.beats[0].seconds - 0.011);
  const slowNative = ACTIONS.drive.seconds * 1.4;
  assert.ok(seq.seg.beats[0].seconds >= slowNative - 0.011 && seq.seg.beats[0].seconds <= slowNative * 1.35 + 0.022, '自然时长不足时最多放长到 1.35 倍');

  const both = directed('橘橘和蓝蓝一起跳一下');
  const orange = both.seg.beats.find((beat) => beat.actor === 'orange');
  const teal = both.seg.beats.find((beat) => beat.actor === 'teal');
  assert.ok(orange && teal);
  assert.equal(orange.start, teal.start);

  const pronoun = directed('橘橘跳一下，它再转圈');
  assert.ok(pronoun.seg.beats.some((beat) => beat.actor === 'orange' && beat.action === 'spin'));

  const three = directed('橘橘跳 3 下，再走到左边');
  assert.equal(three.seg.beats[0].times, 3);
  assert.equal(three.seg.beats[1].to, 'left');

  const baseRun = directed('橘橘跳一下', { seconds: 6 });
  const base = baseRun.seg;
  const baseTask = baseRun.job.segments[0];
  const slow = reviseSegmentLocally(baseTask, base, '慢一点');
  assert.equal(slow.by, 'local');
  const baseJump = base.beats.find((beat) => beat.action === 'jump');
  const slowJump = slow.beats.find((beat) => beat.action === 'jump');
  assert.equal(slow.seconds, round(base.seconds * 1.3), '没点名就是整段放慢');
  assert.equal(slowJump.seconds, round(baseJump.seconds * 1.3));
  const fast = reviseSegmentLocally(baseTask, base, '快一点');
  assert.ok(fast.seconds < base.seconds);
  assert.ok(fast.beats.find((beat) => beat.action === 'jump').seconds < baseJump.seconds);

  const near = reviseSegmentLocally(baseTask, base, '镜头近一点');
  assert.equal(near.camera[0].move, 'push');
  const far = reviseSegmentLocally(baseTask, base, '镜头远一点');
  assert.equal(far.camera[0].move, 'pull');

  const heldRun = directed('橘橘跳一下停半拍', { seconds: 6 });
  const held = heldRun.seg;
  const heldLonger = reviseSegmentLocally(heldRun.job.segments[0], held, '停久一点');
  assert.ok(heldLonger.beats.find((beat) => beat.action === 'hold').seconds > held.beats.find((beat) => beat.action === 'hold').seconds);

  const twoRun = directed('橘橘又跳又转圈', { seconds: 6 });
  const two = twoRun.seg;
  const twoTask = twoRun.job.segments[0];
  const noJump = reviseSegmentLocally(twoTask, two, '不要跳');
  assert.equal(noJump.beats.some((beat) => beat.action === 'jump'), false);
  assert.ok(noJump.beats.some((beat) => beat.action === 'spin'));

  const windRun = directed('橘橘跳一下，突然刮起大风', { seconds: 6 });
  const withWind = windRun.seg;
  const noWind = reviseSegmentLocally(windRun.job.segments[0], withWind, '不要刮风');
  assert.equal(noWind.effects.some((effect) => effect.type === 'wind'), false);

  const add = reviseSegmentLocally(twoTask, two, '加转圈');
  assert.ok(add.beats.filter((beat) => beat.action === 'spin').length >= 2);
  const told = (segment) => segment.beats.filter((beat) => !beat.extra);
  assert.equal(told(add).length, told(two).length + 1);
  const addAgain = reviseSegmentLocally(three.job.segments[0], three.seg, '再挥挥手');
  assert.ok(addAgain.beats.some((beat) => beat.action === 'wave'));
  assert.ok(addAgain.beats.every((beat) => beat.action !== 'wave' || beat.start + beat.seconds <= addAgain.seconds + 0.011));

  const rewritten = reviseSegmentLocally(baseTask, base, '改成蓝蓝飞到右边');
  assert.ok(rewritten.beats.some((beat) => beat.actor === 'teal' && beat.action === 'fly' && beat.to === 'right'));
  assert.equal(rewritten.beats.some((beat) => beat.actor === 'orange' && beat.action === 'jump'), false);

  assert.deepEqual(reviseSegmentLocally(baseTask, base, '像棉花糖一样软软的'), base, '没听懂就一行都不动');

  const unchangedInput = JSON.stringify(base);
  reviseSegmentLocally(baseTask, base, '慢一点');
  assert.equal(JSON.stringify(base), unchangedInput, '本地改一处不修改传入对象');

  const fit = reviseSegmentLocally(
    { ...baseTask, beats: [
      { actor: 'orange', action: 'walk', start: 0, seconds: 2.8, times: 1, amount: 'medium', pace: 'slow' },
      { actor: 'orange', action: 'walk', start: 3, seconds: 1.5, times: 1, amount: 'medium', pace: 'normal' },
    ] },
    base,
    '再跳一下',
  );
  assert.ok(fit.beats.every((beat) => beat.start + beat.seconds <= fit.seconds + 0.011), '追加后超出要压回本段');
  assert.ok(fit.beats.some((beat) => beat.action === 'jump'));
  assert.ok(fit.beats.every((beat) => beat.seconds >= 0.3));
});

function round(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/* -------------------------------------------------------------------------- */
/* 校验与归一化：normalizeFilmScript                                            */
/* -------------------------------------------------------------------------- */

function aiRaw(overrides = {}) {
  return {
    segments: [
      {
        segmentId: 'seg1',
        seconds: 8,
        mood: 'sunny',
        transition: 'curtain',
        note: '橘橘先跳一下，再慢慢开到右边。',
        beats: [
          { actor: 'orange', action: 'jump', start: 0, seconds: 1.2, times: 1, amount: 'medium', pace: 'normal' },
          { actor: 'orange', action: 'drive', start: 1.5, seconds: 2.5, to: 'right', times: 1, amount: 'medium', pace: 'slow' },
        ],
        camera: [{ move: 'push', target: 'orange', start: 0, seconds: 4, amount: 'medium' }],
        effects: [{ type: 'sparkle', start: 0.5, seconds: 1.5 }],
        ...overrides,
      },
    ],
  };
}

test('normalizeFilmScript 接受合规的 AI 剧本并保留字段', () => {
  const job = makeJob('橘橘跳一下再开到右边');
  const { ok, script, issues } = normalizeFilmScript(aiRaw(), job);
  assert.equal(ok, true);
  assert.deepEqual(issues, []);
  assert.equal(script.schema, FILM_SCRIPT_SCHEMA);
  assert.equal(script.version, 1);
  assert.equal(script.by, 'ai');
  assert.equal(script.totalSeconds, 8);
  const seg = script.segments[0];
  assert.equal(seg.segmentId, 'seg1');
  assert.equal(seg.order, 1);
  assert.equal(seg.by, 'ai');
  assert.equal(seg.seconds, 8);
  assert.equal(seg.note, '橘橘先跳一下，再慢慢开到右边。');
  assert.equal(seg.beats[0].action, 'jump');
  assert.equal(seg.beats[1].to, 'right');
  assert.equal(seg.camera[0].move, 'push');
  assert.equal(seg.effects[0].type, 'sparkle');
  assert.equal(job.segments[0].studentIdea, '橘橘跳一下再开到右边');
  assert.equal(normalizeFilmScript(aiRaw(), job).script.segments[0].beats[0].seconds, 1.2, '同样输入结果稳定');
});

test('normalizeFilmScript：缺段补本地、坏段补本地、by 为 mixed 或 local，fillMissing=false 不补', () => {
  const job = {
    schema: FILM_JOB_SCHEMA,
    targetVersion: 2,
    segments: [
      { segmentId: 'a', approxSec: 6, studentIdea: '橘橘跳一下', cast: [{ id: 'orange', name: '橘橘', kind: 'vehicle' }] },
      { segmentId: 'b', approxSec: 7, studentIdea: '蓝蓝转圈', cast: [{ id: 'blue', name: '蓝蓝', kind: 'vehicle' }] },
      { segmentId: 'c', approxSec: 8, studentIdea: '阿轮跑到左边', cast: [{ id: 'yellow', name: '阿轮', kind: 'character' }] },
    ],
  };
  const raw = aiRaw({ segmentId: 'a' });
  raw.segments.push({ segmentId: 'b', beats: [{ actor: 'blue', action: 'spin', start: 0, seconds: 1.2 }], camera: [], effects: [], note: '蓝蓝转圈圈。' });
  const mixed = normalizeFilmScript(raw, job);
  assert.equal(mixed.ok, true);
  assert.equal(mixed.script.by, 'mixed');
  assert.equal(mixed.script.version, 2);
  assert.deepEqual(mixed.script.segments.map((seg) => seg.segmentId), ['a', 'b', 'c']);
  assert.deepEqual(mixed.script.segments.map((seg) => seg.by), ['ai', 'ai', 'local']);
  assert.deepEqual(mixed.script.segments.map((seg) => seg.order), [1, 2, 3]);
  assert.equal(mixed.script.segments[2].seconds, 8);
  assert.ok(mixed.issues.length >= 1);
  assert.equal(mixed.script.totalSeconds, 6 + 7 + 8);

  const noFill = normalizeFilmScript({ segments: [] }, job, { fillMissing: false });
  assert.equal(noFill.ok, false);
  assert.deepEqual(noFill.script.segments, []);
  assert.equal(noFill.script.by, 'local');

  const onlyBad = normalizeFilmScript({ segments: [{ segmentId: 'a', beats: 'nope' }] }, job);
  assert.equal(onlyBad.ok, false);
  assert.equal(onlyBad.script.by, 'local');
  assert.equal(onlyBad.script.segments.length, 3);
  assert.ok(onlyBad.script.segments.every((seg) => seg.by === 'local'));
  assert.ok(onlyBad.issues.length >= 1);
});

test('normalizeFilmScript：未知 actor/action、非法时间、重叠移动、超量都安全处理且不抛异常', () => {
  const job = makeJob('橘橘跳', { seconds: 8 });
  const raw = aiRaw({
    seconds: 8,
    beats: [
      { actor: 'ghost', action: 'jump', start: 0, seconds: 1 },
      { actor: 'orange', action: 'fly', start: 0, seconds: 1 },
      { actor: 'orange', action: 'juggle', start: 0, seconds: 1 },
      { actor: 'orange', action: 'jump', start: -5, seconds: 1.2, times: '3' },
      { actor: 'orange', action: 'run', start: 0, seconds: '2', to: 'right', pace: 'turbo', amount: 'huge' },
      { actor: 'orange', action: 'walk', start: 2.5, seconds: 2, to: 'moon' },
      { actor: 'all', action: 'hold', start: 30, seconds: 2 },
      { actor: 'all', action: 'spin', start: 'abc', seconds: -4 },
      { actor: 'all', action: 'spin', start: 0.5, seconds: 0.01 },
      { actor: 'orange', action: 'jump', start: 0, seconds: 9999, times: 99 },
      null,
      'bad',
      { actor: 'orange', action: 'run', start: 1, seconds: 3, to: 'teal' },
      { actor: 'orange', action: 'run', start: 2, seconds: 3 },
      { actor: 'orange', action: 'run', start: 3, seconds: 3 },
      { actor: 'orange', action: 'run', start: 4, seconds: 3 },
      ...Array.from({ length: 80 }, (_, i) => ({ actor: 'orange', action: 'run', start: (i % 8) * 0.2, seconds: 0.5 })),
    ],
    camera: [
      { move: 'nope', start: 0, seconds: 1 },
      { move: 'push', start: -1, seconds: 1 },
      { move: 'pull', target: 'ghost', start: 6, seconds: 9 },
      { move: 'follow', target: 'teal', start: 2, seconds: 2 },
      { move: 'push', start: 0, seconds: 1 },
      ...Array.from({ length: 20 }, (_, i) => ({ move: 'push', start: i % 7, seconds: 30 })),
    ],
    effects: [
      { type: 'unknown', start: 0, seconds: 1 },
      { type: 'rainbow', at: 'ghost', start: 1, seconds: 1 },
      ...Array.from({ length: 20 }, (_, i) => ({ type: 'sparkle', start: i * 0.1, seconds: 1 })),
    ],
    note: '橘橘跳一下再跑。',
  });
  const result = normalizeFilmScript(raw, job);
  assert.equal(result.ok, true);
  const seg = result.script.segments[0];
  assert.ok(seg.beats.length <= 10 && seg.beats.length >= 1);
  assert.ok(seg.camera.length <= 2);
  assert.ok(seg.effects.length <= 3);
  assert.equal(seg.beats.some((beat) => beat.actor === 'ghost'), false);
  assert.equal(seg.beats.some((beat) => ['juggle', 'teleport'].includes(beat.action)), false);
  assert.equal(seg.camera.some((cue) => cue.move === 'nope'), false);
  assert.equal(seg.camera.some((cue) => cue.target === 'ghost'), false);
  assert.equal(seg.effects.some((effect) => effect.type === 'unknown'), false);
  assert.equal(seg.effects.some((effect) => effect.at === 'ghost'), false);
  for (const beat of seg.beats) {
    assert.ok(Object.values(ACTIONS).some((info) => info.label));
    assert.ok(beat.start >= 0 && beat.seconds >= 0.3 && beat.start + beat.seconds <= seg.seconds + 0.011, JSON.stringify(beat));
    assert.ok(['small', 'medium', 'big'].includes(beat.amount));
    assert.ok(['slow', 'normal', 'fast'].includes(beat.pace));
    assert.ok(Number.isInteger(beat.times) && beat.times >= 1 && beat.times <= 6);
  }
  for (const cue of seg.camera) {
    assert.ok(Object.hasOwn(CAMERA_MOVES, cue.move));
    assert.ok(cue.start >= 0 && cue.seconds >= 0.3 && cue.start + cue.seconds <= seg.seconds + 0.011, JSON.stringify(cue));
  }
  for (const effect of seg.effects) {
    assert.ok(Object.hasOwn(EFFECTS, effect.type));
    assert.ok(effect.start >= 0 && effect.seconds >= 0.3 && effect.start + effect.seconds <= seg.seconds + 0.011);
  }
  // 同一角色同类移动动作不重叠
  const travel = seg.beats.filter((beat) => beat.actor === 'orange' && ACTIONS[beat.action].group === 'travel').sort((a, b) => a.start - b.start);
  for (let i = 1; i < travel.length; i += 1) {
    assert.ok(travel[i].start >= travel[i - 1].start + travel[i - 1].seconds - 0.011, `${JSON.stringify(travel[i - 1])} vs ${JSON.stringify(travel[i])}`);
  }
  const numeric = normalizeFilmScript(aiRaw({
    beats: [{ actor: 'orange', action: 'jump', start: '1.5', seconds: '2', times: '3' }],
    camera: [{ move: 'push', start: '0', seconds: '4' }],
    effects: [{ type: 'sparkle', start: '2', seconds: '1.5' }],
  }), job);
  assert.equal(numeric.ok, true);
  assert.equal(numeric.script.segments[0].beats[0].start, 1.5);
  assert.equal(numeric.script.segments[0].beats[0].seconds, 2);
  assert.equal(numeric.script.segments[0].beats[0].times, 3);
  assert.equal(numeric.script.segments[0].camera[0].start, 0);
  assert.equal(numeric.script.segments[0].effects[0].start, 2);
});

test('normalizeFilmScript：中文动作/效果转成词汇表 id，段乱序、重复、外来段、多给段都安全', () => {
  const job = makeJob('橘橘跳', { seconds: 8 });
  const raw = {
    segments: [
      { segmentId: 'seg1', seconds: 8, mood: '温馨', transition: '淡出淡入', note: '<script>alert(1)</script>', beats: [{ actor: 'orange', action: '跳', start: 0, seconds: 1, pace: '飞快' }], camera: [{ move: '推近', start: 0, seconds: 3 }], effects: [{ type: '彩虹', start: 0, seconds: 1 }] },
      { segmentId: 'seg1', seconds: 8, beats: [{ actor: 'orange', action: 'spin', start: 0, seconds: 1 }], note: '重复段不用。' },
      { segmentId: 'segX', seconds: 8, beats: [{ actor: 'orange', action: 'spin', start: 0, seconds: 1 }], note: '多给的段。' },
      'garbage',
      null,
      { segmentId: 'seg2', beats: [{ actor: 'orange', action: 'jump', start: 0, seconds: 1 }] },
    ],
  };
  const result = normalizeFilmScript(raw, job);
  assert.equal(result.ok, true);
  assert.equal(result.script.segments.length, 1, '只保留任务里的段');
  const seg = result.script.segments[0];
  assert.equal(seg.mood, 'warm');
  assert.equal(seg.transition, 'curtain', '首段总是拉幕布开场');
  assert.equal(seg.note, '', 'note 带标签就留空');
  assert.equal(seg.beats[0].action, 'jump');
  assert.equal(seg.beats[0].pace, 'fast');
  assert.equal(seg.camera[0].move, 'push');
  assert.equal(seg.effects[0].type, 'rainbow');

  const many = normalizeFilmScript({ segments: Array.from({ length: 3000 }, (_, i) => ({ segmentId: 'seg1', beats: aiRaw().segments[0].beats, note: `第${i}段。` })) }, job);
  assert.equal(many.ok, true);
  assert.equal(many.script.segments[0].seconds, 8);
});

test('normalizeFilmScript：note 清洗、首段幕布、原型污染键、超大数组与坏输入从不抛异常', () => {
  const job = makeJob('橘橘跳', { seconds: 8 });
  const cleanNote = normalizeFilmScript(aiRaw({ note: 'AI 真好用，请看 https://x.test' }), job).script.segments[0].note;
  assert.equal(/AI|https|test|真/.test(cleanNote.replace(/真/g, '')), false);
  assert.equal(cleanNote, '', 'note 带英文或网址就留空');
  let longNote = '好'.repeat(100);
  assert.ok(normalizeFilmScript(aiRaw({ note: longNote }), job).script.segments[0].note.length <= 40);
  longNote = '好'.repeat(20) + 'abc';
  assert.equal(/[a-z]/.test(normalizeFilmScript(aiRaw({ note: longNote }), job).script.segments[0].note), false);
  const curtain = normalizeFilmScript(aiRaw({ transition: 'fade' }), job).script.segments[0];
  assert.equal(curtain.transition, 'curtain');

  const polluting = JSON.parse('{"segments":[{"segmentId":"seg1","__proto__":{"polluted":true},"beats":[{"actor":"orange","action":"jump","start":0,"seconds":1,"__proto__":{"x":1}}],"note":"安全。"}]}');
  const result = normalizeFilmScript(polluting, job);
  assert.equal(result.ok, true);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
  assert.equal(Object.hasOwn(result.script.segments[0], 'polluted'), false);
  const protoAction = normalizeFilmScript(aiRaw({ beats: [{ actor: 'orange', action: '__proto__', start: 0, seconds: 1 }] }), job);
  assert.equal(protoAction.script.segments[0].by, 'local');
  const protoJob = normalizeFilmScript(aiRaw(), { ...job, __proto__: { polluted: true } });
  assert.equal(protoJob.ok, true);

  const huge = Array.from({ length: 20000 }, () => ({ type: 'sparkle', start: 0, seconds: 1 }));
  const hugeRaw = aiRaw({ beats: Array.from({ length: 20000 }, () => ({ actor: 'orange', action: 'jump', start: 0, seconds: 1 })), camera: huge, effects: huge });
  const hugeResult = normalizeFilmScript(hugeRaw, job);
  assert.equal(hugeResult.ok, true);
  assert.ok(hugeResult.script.segments[0].beats.length <= 10);

  for (const weird of [undefined, null, 0, 'x', [], { segments: null }, { segments: 'abc' }, { segments: [null, 1, 'x'] }, { segments: [{ segmentId: { toString: null } }] }]) {
    assert.doesNotThrow(() => normalizeFilmScript(weird, job));
  }
  const none = normalizeFilmScript(null, job);
  assert.equal(none.ok, false);
  assert.deepEqual(none.issues, ['模型没有给出剧本内容。']);
  assert.equal(none.script.by, 'local');
  assert.equal(none.script.segments.length, 1);
  assert.equal(none.script.segments[0].by, 'local');
  assert.doesNotThrow(() => normalizeFilmScript(aiRaw(), null));
  assert.equal(normalizeFilmScript(aiRaw(), null).ok, false);
  const circular = aiRaw();
  circular.self = circular;
  circular.segments[0].beats[0].loop = circular.segments[0];
  const circularResult = normalizeFilmScript(circular, job);
  assert.equal(circularResult.ok, true);
});

test('normalizeFilmScript：被任务拒绝的输入返回 ok:false 而不是抛 PromptInputError', () => {
  const result = normalizeFilmScript(aiRaw(), { schema: 'bad' });
  assert.equal(result.ok, false);
  assert.equal(result.script, null);
  assert.equal(result.issues.length, 1);
  assert.match(result.issues[0], /[\u3400-\u9fff]/);
});

/* -------------------------------------------------------------------------- */
/* mergeRevisedSegment                                                         */
/* -------------------------------------------------------------------------- */

test('mergeRevisedSegment 只替换点名段，其他段逐字相同，版本加 1，不改输入', () => {
  const job = {
    schema: FILM_JOB_SCHEMA,
    targetVersion: 4,
    segments: [
      { segmentId: 's1', approxSec: 8, studentIdea: '橘橘跳一下', cast: [{ id: 'orange', name: '橘橘', kind: 'vehicle' }] },
      { segmentId: 's2', approxSec: 9, studentIdea: '蓝蓝转圈', cast: [{ id: 'blue', name: '蓝蓝', kind: 'vehicle' }] },
      { segmentId: 's3', approxSec: 7, studentIdea: '阿轮跑到左边', cast: [{ id: 'yellow', name: '阿轮', kind: 'character' }] },
    ],
  };
  const base = normalizeFilmScript({ segments: [
    aiRaw({ segmentId: 's1', seconds: 8 }).segments[0],
    aiRaw({ segmentId: 's2', seconds: 9, beats: [{ actor: 'blue', action: 'spin', start: 0, seconds: 1.2 }] }).segments[0],
    aiRaw({ segmentId: 's3', seconds: 7, beats: [{ actor: 'yellow', action: 'run', start: 0, seconds: 1.6, to: 'left' }] }).segments[0],
  ] }, job).script;
  const baseJson = JSON.stringify(base);
  const revised = {
    segmentId: 's2', order: 99, seconds: 9, by: 'ai', mood: 'funny', transition: 'curtain',
    beats: [{ actor: 'blue', action: 'spin', start: 0, seconds: 3, times: 2, amount: 'big', pace: 'fast' }],
    camera: [{ move: 'pull', start: 0, seconds: 9 }], effects: [], note: '蓝蓝转了两大圈。',
  };
  const merged = mergeRevisedSegment(base, revised);
  assert.notEqual(merged, base);
  assert.notEqual(merged.segments, base.segments);
  assert.equal(JSON.stringify(base), baseJson, 'base 不变');
  assert.equal(revised.segmentId, 's2');
  assert.equal(merged.version, base.version + 1);
  assert.equal(merged.schema, FILM_SCRIPT_SCHEMA);
  assert.equal(merged.by, 'ai');
  assert.equal(merged.segments.length, 3);
  assert.equal(JSON.stringify(merged.segments[0]), JSON.stringify(base.segments[0]));
  assert.equal(JSON.stringify(merged.segments[2]), JSON.stringify(base.segments[2]));
  assert.notEqual(JSON.stringify(merged.segments[1]), JSON.stringify(base.segments[1]));
  assert.equal(merged.segments[1].order, 2, '段序沿用上一版');
  assert.equal(merged.segments[1].beats[0].seconds, 3);
  assert.notEqual(merged.segments[1], revised);
  assert.equal(merged.totalSeconds, 8 + 9 + 7);

  const same = mergeRevisedSegment(base, { ...base.segments[1], note: '蓝蓝开心地转圈。' });
  assert.equal(JSON.stringify(same.segments[0]), JSON.stringify(base.segments[0]));
  assert.equal(JSON.stringify(same.segments[2]), JSON.stringify(base.segments[2]));
  assert.equal(same.segments[1].note, '蓝蓝开心地转圈。');
  assert.equal(same.version, base.version + 1);

  // 点名段被模型多塞/替换成别的 id 也只会替换点名段
  const wrongId = mergeRevisedSegment(base, { ...revised, segmentId: 'ghost' });
  assert.equal(wrongId.version, base.version);
  assert.equal(JSON.stringify(wrongId.segments), JSON.stringify(base.segments));
  assert.equal(JSON.stringify(mergeRevisedSegment(null, revised).schema), JSON.stringify(FILM_SCRIPT_SCHEMA));
  assert.doesNotThrow(() => mergeRevisedSegment({}, null));
  assert.doesNotThrow(() => mergeRevisedSegment(base, null));
});

/* -------------------------------------------------------------------------- */
/* 儿童能懂的一行话、scriptLines、分绘本段                                       */
/* -------------------------------------------------------------------------- */

test('describeBeat / describeCamera / describeEffect 输出中文一行，不含英文 id', () => {
  const job = makeJob('橘橘跳到右边，刮起大风');
  const { seg, job: normalized } = directed('橘橘跳到右边，刮起大风', { seconds: 7 });
  void job;
  const jobSegment = normalized.segments[0];
  assert.equal(describeBeat({ actor: 'orange', action: 'jump', times: 1 }, { cast: normalized.segments[0].cast }), '橘橘跳一下');
  assert.equal(describeBeat({ actor: 'orange', action: 'jump', times: 3 }, { cast: normalized.segments[0].cast }), '橘橘跳 3 下');
  assert.match(describeBeat({ actor: 'orange', action: 'drive', to: 'right', pace: 'slow' }, jobSegment), /^橘橘慢慢开到右边$/);
  assert.match(describeBeat({ actor: 'orange', action: 'run', to: 'teal', pace: 'fast' }, jobSegment), /^橘橘飞快地跑到蓝蓝身边$/);
  assert.equal(describeBeat({ actor: 'all', action: 'sway' }, jobSegment), '大家一起摇晃');
  assert.match(describeBeat(null, null), /[\u3400-\u9fff]/);
  assert.match(describeCamera({ move: 'push', target: 'orange', seconds: 7 }, jobSegment), /镜头慢慢推近橘橘/);
  assert.match(describeCamera({ move: 'follow', target: 'yellow', seconds: 2 }, jobSegment), /镜头跟着阿轮/);
  assert.equal(describeEffect({ type: 'wind' }, jobSegment), '刮起大风');
  assert.match(describeEffect({ type: 'sparkle', at: 'orange' }, jobSegment), /橘橘.*闪闪发光/);
  for (const id of Object.keys(ACTIONS)) {
    for (const actor of ['orange', 'blue', 'all']) {
      const text = describeBeat({ actor, action: id, times: 1, pace: 'normal', amount: 'medium' }, jobSegment);
      assert.match(text, /^[\u3400-\u9fff0-9，]+$/, `${id} -> ${text}`);
    }
  }
  for (const id of Object.keys(CAMERA_MOVES)) {
    const text = describeCamera({ move: id, target: 'orange', seconds: 2 }, jobSegment);
    assert.match(text, /^[\u3400-\u9fff，]+$/, `${id} -> ${text}`);
  }
  for (const id of Object.keys(EFFECTS)) {
    const text = describeEffect({ type: id }, jobSegment);
    assert.match(text, /^[\u3400-\u9fff]+$/, `${id} -> ${text}`);
  }
  for (const id of Object.keys(MOODS)) assert.match(MOODS[id].label, /^[\u3400-\u9fff]+$/);
});

test('scriptLines 按开始时间排好动作、镜头、效果，带 start/end/kind/actor/text', () => {
  const { seg, job } = directed('镜头推近橘橘，橘橘跳到右边，突然刮起大风', { seconds: 8 });
  const lines = scriptLines(seg, job.segments[0]);
  assert.ok(lines.length >= 3);
  assert.deepEqual(new Set(lines.map((line) => line.kind)), new Set(['beat', 'camera', 'effect']));
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    assert.equal(typeof line.start, 'number');
    assert.equal(typeof line.end, 'number');
    assert.ok(line.end >= line.start);
    assert.ok(['beat', 'camera', 'effect'].includes(line.kind));
    assert.equal(typeof line.actor, 'string');
    assert.equal(typeof line.text, 'string');
    assert.match(line.text, /^[\u3400-\u9fff0-9，]+$/, line.text);
    if (i > 0) assert.ok(line.start >= lines[i - 1].start);
  }
  const fx = lines.find((line) => line.kind === 'effect');
  assert.equal(fx.text, '刮起大风');
  assert.ok(lines.some((line) => line.kind === 'beat' && line.actor === 'orange' && /橘橘/.test(line.text)));
  assert.deepEqual(scriptLines(null, null), []);
  assert.doesNotThrow(() => scriptLines({ beats: [{ action: 'jump', actor: 'orange' }], camera: [{}], effects: [{}] }, {}));
});

test('splitBookIntoSegments 分成最多 5 段，页码连续不漏不重，hero 选动作词最多的页', () => {
  const pages = Array.from({ length: 7 }, (_, i) => ({
    pageNumber: i + 1,
    sceneTitle: `第${i + 1}页标题`,
    text: i === 0 ? '今天天气很好，大家来到公园。' : i === 4 ? '橘橘跳起来，然后跑到右边，蓝蓝转圈。' : i === 5 ? '橘橘跳一下。' : `这是第${i + 1}页的故事内容。`,
    visualDescription: '',
  }));
  const segments = splitBookIntoSegments(pages);
  assert.equal(segments.length, 5);
  assert.deepEqual(segments.map((segment) => segment.order), [1, 2, 3, 4, 5]);
  assert.deepEqual(segments.map((segment) => segment.segmentId), ['seg1', 'seg2', 'seg3', 'seg4', 'seg5']);
  assert.deepEqual(segments.flatMap((segment) => segment.pageNumbers), [1, 2, 3, 4, 5, 6, 7]);
  for (const segment of segments) {
    assert.deepEqual(Object.keys(segment).sort(), ['approxSec', 'heroPage', 'order', 'pageNumbers', 'segmentId', 'sourceText', 'title']);
    assert.ok(segment.approxSec >= 4 && segment.approxSec <= 8);
    assert.ok(Number.isInteger(segment.approxSec));
    assert.ok(segment.pageNumbers.includes(segment.heroPage));
    assert.equal(segment.pageNumbers.length >= 1, true);
  }
  assert.equal(segments.reduce((sum, segment) => sum + segment.approxSec, 0), 30);
  // 7 页分 5 段：[1,2] [3,4] [5] [6] [7]
  assert.deepEqual(segments.map((segment) => segment.pageNumbers.length), [2, 2, 1, 1, 1]);
  const segThree = segments[2];
  assert.equal(segThree.heroPage, 5);
  assert.equal(segThree.title, '第5页标题');
  // 第 3 段两页文字较短（同权重时取靠前）
  const tie = splitBookIntoSegments(Array.from({ length: 5 }, (_, i) => ({ pageNumber: i + 1, sceneTitle: '标题', text: '橘橘跳一下' })));
  assert.deepEqual(tie.map((segment) => segment.heroPage), [1, 2, 3, 4, 5]);
  // 第 5、6 页属于不同段；给第 4 段两页时并列取靠前
  const tie2 = splitBookIntoSegments(Array.from({ length: 6 }, (_, i) => ({ pageNumber: i + 1, sceneTitle: '', text: '橘橘跳一下' })));
  assert.deepEqual(tie2.map((segment) => segment.pageNumbers), [[1, 2], [3], [4], [5], [6]]);
  assert.equal(tie2[0].heroPage, 1);
  assert.equal(tie2[0].title, '橘橘跳一下');
  assert.equal(tie2[1].title, '橘橘跳一下');
});

test('splitBookIntoSegments 边界：1 页、3 页、20 页，各段时长范围、页码与输入不改', () => {
  for (let count = 1; count <= 20; count += 1) {
    const pages = Array.from({ length: count }, (_, i) => ({ pageNumber: i + 1, sceneTitle: `场景${i + 1}`, text: '文'.repeat(i % 5 === 0 ? 100 : 10), visualDescription: '画面' }));
    const before = JSON.stringify(pages);
    const segments = splitBookIntoSegments(pages);
    assert.equal(segments.length, Math.min(5, count), `${count} 页`);
    assert.equal(JSON.stringify(pages), before);
    assert.deepEqual(segments.flatMap((segment) => segment.pageNumbers), Array.from({ length: count }, (_, i) => i + 1));
    for (let i = 0; i < segments.length; i += 1) {
      assert.ok(segments[i].approxSec >= (segments.length === 5 ? 4 : 5) && segments[i].approxSec <= 8, `${count} 页 ${segments[i].approxSec}`);
      assert.equal(segments[i].sourceText.length > 0, true);
      assert.ok(segments[i].sourceText.length <= 600);
    }
    if (segments.length === 5) assert.equal(segments.reduce((sum, segment) => sum + segment.approxSec, 0), 30);
  }
  const one = splitBookIntoSegments([{ pageNumber: 1, sceneTitle: '', text: '第一页有橘橘跳起来。' }]);
  assert.equal(one.length, 1);
  assert.equal(one[0].segmentId, 'seg1');
  assert.deepEqual(one[0].pageNumbers, [1]);
  assert.equal(one[0].heroPage, 1);
  assert.equal(one[0].title, '第一页有橘橘跳起');
  assert.ok(one[0].approxSec >= 5 && one[0].approxSec <= 8);
  // 页乱序传入时按页码顺序重排
  const shuffled = splitBookIntoSegments([
    { pageNumber: 3, sceneTitle: '丙', text: '第三页。' },
    { pageNumber: 1, sceneTitle: '甲', text: '第一页。' },
    { pageNumber: 2, sceneTitle: '乙', text: '第二页。' },
  ]);
  assert.deepEqual(shuffled.map((segment) => segment.pageNumbers), [[1], [2], [3]]);
  assert.deepEqual(shuffled.map((segment) => segment.title), ['甲', '乙', '丙']);
});

test('splitBookIntoSegments 无效输入抛中文 PromptInputError', () => {
  for (const bad of [null, undefined, 'pages', [], {}, Array.from({ length: 21 }, (_, i) => ({ pageNumber: i + 1, text: '文' }))]) {
    assert.throws(() => splitBookIntoSegments(bad), (error) => error.name === 'PromptInputError' && /[\u3400-\u9fff]/.test(error.message));
  }
  assert.throws(() => splitBookIntoSegments([{ pageNumber: 1, text: 'a' }, { pageNumber: 1, text: 'b' }]), { name: 'PromptInputError' });
  assert.throws(() => splitBookIntoSegments([{ pageNumber: 1, text: 'a' }, { pageNumber: 3, text: 'b' }]), { name: 'PromptInputError' });
  assert.throws(() => splitBookIntoSegments([{ pageNumber: 0, text: 'a' }]), { name: 'PromptInputError' });
  assert.throws(() => splitBookIntoSegments([null]), { name: 'PromptInputError' });
  const huge = splitBookIntoSegments(Array.from({ length: 20 }, (_, i) => ({ pageNumber: i + 1, text: '橘橘跳一下。'.repeat(500), sceneTitle: '长'.repeat(200) })));
  for (const segment of huge) {
    assert.ok(segment.sourceText.length <= 600);
    assert.ok(segment.title.length <= 40);
    assert.ok(segment.approxSec >= 4 && segment.approxSec <= 8);
  }
  assert.equal(huge.reduce((sum, segment) => sum + segment.approxSec, 0), 30);
});

test('纯函数模块不依赖 Node 内置模块、DOM 或网络', () => {
  for (const file of ['film-vocabulary', 'film-script', 'film-director', 'film-revise']) {
    const source = fs.readFileSync(path.join(ROOT, `src/lib/animation/${file}.mjs`), 'utf8');
    assert.equal(/from\s+['"](?!\.\/film-)/.test(source), false, file);
    assert.equal(/require\s*\(/.test(source), false, file);
    assert.equal(/\b(document|window|localStorage|XMLHttpRequest)\b/.test(source), false, file);
    assert.equal(/\bfetch\s*\(/.test(source), false, file);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.type, 'module');
});

test('校验：all 与具名角色的走位不能重叠，不同具名角色可以同时走位', () => {
  const job = normalizeFilmJob(makeJob('橘橘跳一下', { seconds: 8, cast: [CAST_RACE[0], CAST_RACE[2]] }));
  const base = directLocally(job);
  const raw = structuredClone(base);
  raw.segments[0].beats = [
    { actor: 'all', action: 'run', start: 0, seconds: 2, times: 1, amount: 'medium', pace: 'normal', to: 'right' },
    { actor: 'orange', action: 'drive', start: 1, seconds: 2, times: 1, amount: 'medium', pace: 'normal', to: 'left' },
    { actor: 'teal', action: 'run', start: 0.5, seconds: 2, times: 1, amount: 'medium', pace: 'normal', to: 'left' },
    { actor: 'orange', action: 'jump', start: 0, seconds: 1, times: 1, amount: 'medium', pace: 'normal' },
  ];
  const checked = normalizeFilmScript(raw, job);
  assert.equal(checked.ok, true);
  const allRun = checked.script.segments[0].beats.find((beat) => beat.actor === 'all' && beat.action === 'run');
  const orangeDrive = checked.script.segments[0].beats.find((beat) => beat.actor === 'orange' && beat.action === 'drive');
  const orangeJump = checked.script.segments[0].beats.find((beat) => beat.actor === 'orange' && beat.action === 'jump');
  const tealRun = checked.script.segments[0].beats.find((beat) => beat.actor === 'teal' && beat.action === 'run');
  assert.ok(allRun && tealRun);
  assert.ok(allRun.start + allRun.seconds <= tealRun.start + 0.011 || tealRun.start + tealRun.seconds <= allRun.start + 0.011);
  assert.ok(orangeDrive.start >= allRun.start + allRun.seconds - 0.011, 'orange 的 drive 要避开 all 的 run');
  assert.equal(orangeJump.start, 0, '原地动作不用避开走位');

  raw.segments[0].beats = [
    { actor: 'all', action: 'run', start: 0, seconds: 2, times: 1, amount: 'medium', pace: 'normal', to: 'right' },
    { actor: 'all', action: 'drive', start: 1, seconds: 2, times: 1, amount: 'medium', pace: 'normal', to: 'left' },
  ];
  const bothAll = normalizeFilmScript(raw, job);
  const allTravel = bothAll.script.segments[0].beats.filter((beat) => beat.actor === 'all');
  assert.equal(allTravel.length, 2);
  assert.ok(allTravel[1].start >= allTravel[0].start + allTravel[0].seconds - 0.011);
});

test('本地导演：同时/一起块内的多个动作共享开始时间，具名“一起”不扩成 all', () => {
  const simultaneous = directed('同时转圈和变大', { seconds: 6 }).seg;
  const spin = simultaneous.beats.find((beat) => beat.actor === 'orange' && beat.action === 'spin');
  const grow = simultaneous.beats.find((beat) => beat.actor === 'orange' && beat.action === 'grow');
  assert.ok(spin && grow);
  assert.equal(spin.start, grow.start);

  const namedTogether = directed('橘橘和蓝蓝一起转圈', { seconds: 6 }).seg;
  const namedSpins = namedTogether.beats.filter((beat) => beat.action === 'spin');
  assert.deepEqual(namedSpins.map((beat) => beat.actor).sort(), ['orange', 'teal']);
  assert.equal(namedTogether.beats.some((beat) => beat.actor === 'all'), false);
  assert.equal(namedSpins[0].start, namedSpins[1].start);
  assert.ok(namedTogether.beats.filter((beat) => beat.action !== 'spin').every((beat) => beat.amount === 'small'));

  const bareTogether = directed('一起转圈', { seconds: 6 }).seg;
  assert.ok(bareTogether.beats.some((beat) => beat.actor === 'all' && beat.action === 'spin'));
});

test('本地导演：吹跑、卷走即使没有另写“风”，也移除被带走的东西', () => {
  const flag = directed('卷走终点布带', { seconds: 6 }).seg;
  assert.ok(flag.beats.some((beat) => beat.actor === 'flag' && beat.action === 'exit'));
  const balloon = directed('吹跑气球', { seconds: 6 }).seg;
  assert.ok(balloon.beats.some((beat) => beat.actor === 'balloon' && beat.action === 'exit'));
});

test('改一处：带主语的“不要”只撤掉点名角色，追加的多角色动作保留各自主语', () => {
  const run = directed('橘橘跳一下，蓝蓝跳一下', { seconds: 6 });
  const withoutTeal = reviseSegmentLocally(run.job.segments[0], run.seg, '不要蓝蓝跳');
  assert.ok(withoutTeal.beats.some((beat) => beat.actor === 'orange' && beat.action === 'jump'));
  assert.equal(withoutTeal.beats.some((beat) => beat.actor === 'teal' && beat.action === 'jump'), false);
  const withoutOrange = reviseSegmentLocally(run.job.segments[0], run.seg, '不要橘橘跳');
  assert.equal(withoutOrange.beats.some((beat) => beat.actor === 'orange' && beat.action === 'jump'), false);
  assert.ok(withoutOrange.beats.some((beat) => beat.actor === 'teal' && beat.action === 'jump'));

  const base = directed('橘橘跳一下', { seconds: 8 });
  const added = reviseSegmentLocally(base.job.segments[0], base.seg, '加蓝蓝转圈，再让阿轮挥手');
  assert.ok(added.beats.some((beat) => beat.actor === 'orange' && beat.action === 'jump'));
  assert.ok(added.beats.some((beat) => beat.actor === 'teal' && beat.action === 'spin'));
  assert.ok(added.beats.some((beat) => beat.actor === 'yellow' && beat.action === 'wave'));
  assert.equal(added.beats.some((beat) => beat.actor === 'teal' && beat.action === 'wave'), false);
});

test('splitBookIntoSegments：气氛词里的“开”不算动作，heroPage 选真正有动作的页', () => {
  const pages = Array.from({ length: 6 }, (_, index) => ({
    pageNumber: index + 1,
    sceneTitle: `第${index + 1}页`,
    text: '今天真好看。',
  }));
  pages[0].text = '今天大家开开心心。';
  pages[1].text = '橘橘跳一下。';
  pages[1].sceneTitle = '跳起来';
  const segments = splitBookIntoSegments(pages);
  assert.equal(segments[0].heroPage, 2);
  assert.equal(segments[0].title, '跳起来');
});

test('normalizeFilmScript：同一段里混进坏动作时保留好动作，但把丢弃写进 issues 供代理重试', () => {
  const job = makeJob('橘橘跳一下', { seconds: 8 });
  const raw = aiRaw({
    beats: [
      { actor: 'orange', action: 'jump', start: 0, seconds: 1.2 },
      { actor: 'ghost', action: 'jump', start: 1.5, seconds: 1 },
      { actor: 'orange', action: '__proto__', start: 1.5, seconds: 1 },
      '坏动作',
    ],
    camera: [{ move: 'push', start: 0, seconds: 3 }, { move: 'nope', start: 3, seconds: 1 }],
    effects: [{ type: 'rainbow', start: 1, seconds: 1 }, { type: 'unknown', start: 2, seconds: 1 }],
  });
  const result = normalizeFilmScript(raw, job);
  assert.equal(result.ok, true);
  assert.equal(result.script.by, 'ai');
  assert.equal(result.script.segments[0].by, 'ai');
  assert.equal(result.script.segments[0].beats.length, 1);
  assert.equal(result.script.segments[0].beats[0].action, 'jump');
  assert.equal(result.script.segments[0].camera.length, 1);
  assert.equal(result.script.segments[0].effects.length, 1);
  assert.equal(result.issues.length, 1);
  assert.match(result.issues[0], /第 1 段.*5 个.*跳过/);
  assert.equal(normalizeFilmScript(aiRaw(), job).issues.length, 0, '整段都好时不应误报');
});

test('normalizeFilmScript：多段响应完全倒序时仍按任务段落顺序重组，版本与秒数以任务为准', () => {
  const rawJob = makeJob('橘橘跳一下', { seconds: 6 });
  rawJob.segments[0].segmentId = 'a';
  rawJob.segments.push(
    { ...rawJob.segments[0], order: 2, segmentId: 'b', studentIdea: '蓝蓝转圈', approxSec: 7 },
    { ...rawJob.segments[0], order: 3, segmentId: 'c', studentIdea: '阿轮挥手', approxSec: 8 },
  );
  const job = normalizeFilmJob(rawJob);
  const third = aiRaw({ segmentId: 'c', seconds: 1 }).segments[0];
  const second = aiRaw({ segmentId: 'b', seconds: 2 }).segments[0];
  const first = aiRaw({ segmentId: 'a', seconds: 3 }).segments[0];
  const result = normalizeFilmScript({ segments: [{ segmentId: 'extra', beats: [] }, third, second, first] }, job);
  assert.equal(result.ok, true, JSON.stringify(result.issues));
  assert.equal(result.script.by, 'ai');
  assert.deepEqual(result.script.segments.map((seg) => seg.segmentId), ['a', 'b', 'c']);
  assert.deepEqual(result.script.segments.map((seg) => seg.order), [1, 2, 3]);
  assert.deepEqual(result.script.segments.map((seg) => seg.seconds), [6, 7, 8]);
  assert.deepEqual(result.script.segments.map((seg) => seg.by), ['ai', 'ai', 'ai']);
});

test('normalizeFilmScript：只有改一处可改秒数并夹到 3～10，动作/镜头/效果按开始时间排序', () => {
  const baseJob = normalizeFilmJob(makeJob('橘橘跳一下', { seconds: 8 }));
  const baseScript = directLocally(baseJob);
  const changeJob = normalizeFilmJob({
    ...baseJob,
    baseScript,
    change: { segmentId: 'seg1', note: '把这一段的节奏改一下' },
  });
  assert.equal(normalizeFilmScript(aiRaw({ seconds: 2 }), changeJob).script.segments[0].seconds, 3);
  assert.equal(normalizeFilmScript(aiRaw({ seconds: 11 }), changeJob).script.segments[0].seconds, 10);
  assert.equal(normalizeFilmScript(aiRaw({ seconds: 2 }), baseJob).script.segments[0].seconds, 8, '非改一处的段忽略模型秒数');

  const ordered = normalizeFilmScript(aiRaw({
    beats: [
      { actor: 'orange', action: 'jump', start: 2, seconds: 0.8 },
      { actor: 'orange', action: 'wave', start: 0, seconds: 0.6 },
      { actor: 'orange', action: 'spin', start: 1, seconds: 0.8 },
    ],
    camera: [{ move: 'pull', start: 4, seconds: 2 }, { move: 'push', start: 0, seconds: 2 }],
    effects: [{ type: 'rainbow', start: 3, seconds: 1 }, { type: 'sparkle', start: 0, seconds: 1 }],
  }), baseJob).script.segments[0];
  assert.deepEqual(ordered.beats.map((beat) => beat.start), [0, 1, 2]);
  assert.deepEqual(ordered.beats.map((beat) => beat.action), ['wave', 'spin', 'jump']);
  assert.deepEqual(ordered.camera.map((cue) => cue.start), [0, 4]);
  assert.deepEqual(ordered.effects.map((effect) => effect.start), [0, 3]);
});

test('normalizeFilmScript：首段幕布/其余缺省淡出淡入、mood 缺省晴天、note 花括号被清掉', () => {
  const rawJob = makeJob('橘橘跳一下', { seconds: 8 });
  rawJob.segments.push({ ...rawJob.segments[0], order: 2, segmentId: 'seg2', approxSec: 9 });
  const job = normalizeFilmJob(rawJob);
  const first = aiRaw({ transition: 'fade' }).segments[0];
  const second = aiRaw({ transition: 'fade' }).segments[0];
  second.segmentId = 'seg2';
  delete second.mood;
  delete second.transition;
  second.note = '橘橘{跳}一下。';
  const result = normalizeFilmScript({ segments: [first, second] }, job);
  assert.equal(result.ok, true);
  assert.equal(result.script.segments[0].transition, 'curtain');
  assert.equal(result.script.segments[1].transition, 'fade');
  assert.equal(result.script.segments[1].mood, 'sunny');
  assert.equal(/[{}]/.test(result.script.segments[1].note), false);
  assert.equal(result.script.segments[1].note, '');
});

test('normalizeFilmScript：确定、不修改调用方传入的 raw 与 job，返回新的嵌套对象', () => {
  const raw = aiRaw();
  const job = normalizeFilmJob(makeJob('橘橘跳一下', { seconds: 8 }));
  const rawBefore = structuredClone(raw);
  const jobBefore = structuredClone(job);
  const first = normalizeFilmScript(raw, job);
  const second = normalizeFilmScript(raw, job);
  assert.deepEqual(first, second);
  assert.deepEqual(raw, rawBefore);
  assert.deepEqual(job, jobBefore);
  assert.notEqual(first.script, second.script);
  assert.notEqual(first.script.segments[0], second.script.segments[0]);
});

test('本地导演：他们/它们/她、蹦起来、飞走、停一下、愣住等口语都按规格落到词汇表', () => {
  const they = directed('他们跳一下').seg;
  assert.ok(they.beats.some((beat) => beat.actor === 'all' && beat.action === 'jump'));
  const them = directed('它们跳一下').seg;
  assert.ok(them.beats.some((beat) => beat.actor === 'all' && beat.action === 'jump'));
  const pronoun = directed('镜头跟着橘橘，她跳一下').seg;
  assert.ok(pronoun.beats.some((beat) => beat.actor === 'orange' && beat.action === 'jump'));
  assert.ok(directed('橘橘蹦起来').seg.beats.some((beat) => beat.actor === 'orange' && beat.action === 'jump'));
  assert.ok(directed('气球飞走').seg.beats.some((beat) => beat.actor === 'balloon' && beat.action === 'exit'));
  assert.ok(directed('橘橘停一下').seg.beats.some((beat) => beat.actor === 'orange' && beat.action === 'hold'));
  assert.ok(directed('橘橘愣住').seg.beats.some((beat) => beat.actor === 'orange' && beat.action === 'hold'));
  const center = directed('橘橘开到中间').seg;
  assert.ok(center.beats.some((beat) => beat.actor === 'orange' && beat.action === 'drive' && beat.to === 'center'));
});

test('本地导演：画面/特写、退后/跟拍/跟住、热气/闪闪/发亮与庆祝气氛都认得出', () => {
  const push = directed('画面推近橘橘').seg;
  assert.ok(push.camera.some((cue) => cue.move === 'push' && cue.target === 'orange'));
  const closeup = directed('特写拉远橘橘').seg;
  assert.ok(closeup.camera.some((cue) => cue.move === 'pull' && cue.target === 'orange'));
  const back = directed('镜头退后').seg;
  assert.ok(back.camera.some((cue) => cue.move === 'pull'));
  const followShot = directed('镜头跟拍阿轮').seg;
  assert.ok(followShot.camera.some((cue) => cue.move === 'follow' && cue.target === 'yellow'));
  const holdShot = directed('镜头跟住橘橘').seg;
  assert.ok(holdShot.camera.some((cue) => cue.move === 'follow' && cue.target === 'orange'));

  const steam = directed('橘橘身边冒热气').seg;
  assert.ok(steam.effects.some((effect) => effect.type === 'steam'));
  const sparkle = directed('橘橘闪闪发光').seg;
  assert.ok(sparkle.effects.some((effect) => effect.type === 'sparkle'));
  const shine = directed('橘橘发亮').seg;
  assert.ok(shine.effects.some((effect) => effect.type === 'sparkle'));
  const celebration = directed('大家庆祝').seg;
  assert.ok(celebration.effects.some((effect) => effect.type === 'confetti'));
  assert.equal(celebration.mood, 'sunny');
});

test('本地导演回归：前一句是镜头时，带主语的“靠近”仍演成角色动作，不吞成第二个镜头', () => {
  const first = directed('镜头推近，橘橘靠近蓝蓝').seg;
  assert.equal(first.camera.length, 1);
  assert.equal(first.camera[0].move, 'push');
  assert.ok(first.beats.some((beat) => beat.actor === 'orange' && beat.action === 'lean'));

  const second = directed('镜头拉近，橘橘慢慢靠近蓝蓝，蓝蓝转圈').seg;
  assert.equal(second.camera.length, 1);
  assert.equal(second.camera[0].move, 'push');
  assert.ok(second.beats.some((beat) => beat.actor === 'orange' && beat.action === 'lean' && beat.pace === 'slow'));
  assert.ok(second.beats.some((beat) => beat.actor === 'teal' && beat.action === 'spin'));
});

/* -------------------------------------------------------------------------- */
/* 返工 1：更会听话的本地导演、整段节奏与新的儿童台词                         */
/* -------------------------------------------------------------------------- */

const CAST_RACE_V2 = [
  { id: 'orange', name: '橘橘', kind: 'vehicle', aliases: ['红色的车', '小红车', '橘色的车'] },
  { id: 'yellow', name: '阿轮', kind: 'vehicle', aliases: ['黄色的车', '小黄车'] },
  { id: 'teal', name: '蓝蓝', kind: 'vehicle', aliases: ['蓝色的车', '小蓝车'] },
  { id: 'flag', name: '终点线', kind: 'thing', aliases: ['布带', '终点布带', '旗子'] },
  { id: 'mills', name: '风车', kind: 'thing', aliases: ['大风车'] },
  { id: 'balloon', name: '气球', kind: 'thing', aliases: [] },
  { id: 'cup', name: '奖杯', kind: 'thing', aliases: [] },
];
const CAST_COLOR_V2 = [
  { id: 'gulu', name: '咕噜', kind: 'character', aliases: ['小怪兽', '怪兽'] },
  { id: 'jiu', name: '啾啾', kind: 'flyer', aliases: ['小鸟', '小黄鸟'] },
  { id: 'flower', name: '红花', kind: 'thing', aliases: ['花', '花朵', '彩虹花'] },
  { id: 'rainbow', name: '彩虹', kind: 'thing', aliases: [] },
  { id: 'friends', name: '小动物们', kind: 'character', aliases: ['动物们'] },
  { id: 'town', name: '小镇', kind: 'place', aliases: ['画面', '整座小镇'] },
];
const CAST_DINO_V2 = [
  { id: 'dudu', name: '嘟嘟', kind: 'character', aliases: ['小恐龙', '恐龙'] },
  { id: 'bunny', name: '小兔子', kind: 'character', aliases: ['兔子'] },
  { id: 'squirrel', name: '小松鼠', kind: 'character', aliases: ['松鼠'] },
  { id: 'fire', name: '小火苗', kind: 'thing', aliases: ['火苗', '火'] },
  { id: 'icecream', name: '冰淇淋', kind: 'thing', aliases: ['甜筒'] },
  { id: 'friends', name: '小动物们', kind: 'character', aliases: ['小熊', '小猫'] },
];
const RACE_V2 = { cast: CAST_RACE_V2, seconds: 8 };
const COLOR_V2 = { cast: CAST_COLOR_V2, seconds: 8 };
const DINO_V2 = { cast: CAST_DINO_V2, seconds: 8 };

function rhythmOk(seg, label = '') {
  const eps = 0.011;
  assert.ok(seg.beats.length >= 1 && seg.beats.length <= 10, `${label} 动作数量`);
  assert.ok(seg.beats.every((beat) => beat.seconds >= 0.3 - eps), `${label} 最短动作`);
  assert.ok(seg.beats.every((beat) => beat.start >= -eps && beat.start + beat.seconds <= seg.seconds + eps), `${label} 不越界`);
  const starts = [...new Set(seg.beats.filter((beat) => beat.say !== '停在半空').map((beat) => beat.start))].sort((a, b) => a - b); // 套在跳里面的停住不另占一拍
  assert.ok(Math.abs(starts[0] - 0.4) <= eps, `${label} 第一个动作应在 0.4 秒，实际 ${starts[0]}`);
  for (let i = 1; i < starts.length; i += 1) {
    const previous = starts[i - 1];
    const previousEnd = Math.max(...seg.beats.filter((beat) => beat.start === previous).map((beat) => beat.start + beat.seconds));
    const gap = starts[i] - previousEnd;
    assert.ok(gap >= 0.1 - eps && gap <= 0.2 + eps, `${label} 第 ${i} 个间隔为 ${gap}`);
  }
  const lastGroup = starts[starts.length - 1];
  const end = Math.max(...seg.beats.filter((beat) => beat.start === lastGroup).map((beat) => beat.start + beat.seconds));
  assert.ok(end >= seg.seconds * 0.78 - eps && end <= seg.seconds * 0.97 + eps, `${label} 收尾在 ${end}/${seg.seconds}`);
  for (const beat of seg.beats) {
    assert.equal(typeof beat.start, 'number');
    assert.equal(typeof beat.seconds, 'number');
    assert.ok(Object.hasOwn(ACTIONS, beat.action), `${label} 动作合法`);
    assert.ok(['small', 'medium', 'big'].includes(beat.amount));
    assert.ok(['slow', 'normal', 'fast'].includes(beat.pace));
    if (beat.to && !Object.hasOwn(PLACES, beat.to)) assert.ok(CAST_RACE_V2.concat(CAST_COLOR_V2, CAST_DINO_V2, CAST_GURU, CAST_SWEET).some((item) => item.id === beat.to), `${label} to 合法`);
  }
  return seg;
}

const hasBeat = (seg, actor, action, extra = {}) =>
  seg.beats.some((beat) => beat.actor === actor && beat.action === action && Object.entries(extra).every(([key, value]) => beat[key] === value));
const indexOfBeat = (seg, actor, action) => seg.beats.findIndex((beat) => beat.actor === actor && beat.action === action);
const expectOrder = (seg, ...steps) => {
  let previous = -1;
  for (const [actor, action] of steps) {
    const index = indexOfBeat(seg, actor, action);
    assert.ok(index >= 0, `缺少 ${actor} ${action}: ${JSON.stringify(seg.beats)}`);
    assert.ok(index > previous, `${actor} ${action} 顺序不对: ${JSON.stringify(seg.beats)}`);
    previous = index;
  }
};

test('返工1 race 1：翻个跟头再哈哈大笑', () => {
  const { seg } = directed('橘橘翻个跟头然后哈哈大笑', RACE_V2);
  rhythmOk(seg, 'race1');
  expectOrder(seg, ['orange', 'roll'], ['orange', 'laugh']);
});

test('返工1 race 2：小红车飞起来绕一圈再落地', () => {
  const { seg } = directed('我想让小红车飞起来绕一圈再落地', RACE_V2);
  rhythmOk(seg, 'race2');
  assert.ok(seg.beats.some((beat) => beat.actor === 'orange' && beat.action === 'fly' && beat.to === 'up'), JSON.stringify(seg.beats));
  assert.ok(hasBeat(seg, 'orange', 'spin'), JSON.stringify(seg.beats));
  const finalFlight = [...seg.beats].reverse().find((beat) => beat.action === 'fly' || beat.action === 'drive');
  assert.ok(finalFlight && finalFlight.actor === 'orange' && finalFlight.to === 'home', JSON.stringify(seg.beats));
  expectOrder(seg, ['orange', 'fly'], ['orange', 'spin']);
  assert.ok(seg.beats.indexOf(finalFlight) > indexOfBeat(seg, 'orange', 'spin'));
});

test('返工1 race 3：三辆车往前冲、扬起灰尘', () => {
  const { seg } = directed('三辆车一起往前冲，扬起好多灰尘', RACE_V2);
  rhythmOk(seg, 'race3');
  assert.ok(hasBeat(seg, 'all', 'run'));
  assert.ok(seg.effects.some((effect) => effect.type === 'dust'));
});

test('返工1 race 4：风吹高布带、橘橘吓一跳', () => {
  const { seg } = directed('风把布带吹得好高好高，橘橘吓了一跳', RACE_V2);
  rhythmOk(seg, 'race4');
  expectOrder(seg, ['flag', 'fly'], ['orange', 'startle']);
  assert.equal(seg.beats.find((beat) => beat.actor === 'flag' && beat.action === 'fly').to, 'up');
  assert.ok(seg.effects.some((effect) => effect.type === 'wind'));
});

test('返工1 race 5：蓝蓝开到橘橘旁边、两个人碰一碰', () => {
  const { seg } = directed('蓝蓝慢慢开到橘橘旁边，两个人碰一碰', RACE_V2);
  rhythmOk(seg, 'race5');
  const drive = seg.beats.find((beat) => beat.actor === 'teal' && beat.action === 'drive');
  assert.ok(drive && drive.to === 'orange' && drive.pace === 'slow', JSON.stringify(seg.beats));
  const leanBeats = seg.beats.filter((beat) => beat.action === 'lean');
  assert.deepEqual(leanBeats.map((beat) => beat.actor).sort(), ['orange', 'teal']);
  assert.equal(leanBeats[0].start, leanBeats[1].start);
  assert.ok(drive.start + drive.seconds < leanBeats[0].start);
});

test('返工1 race 6：三辆车从左边一辆接一辆开进来', () => {
  const { seg } = directed('三辆车从左边开进来，一辆接一辆', RACE_V2);
  rhythmOk(seg, 'race6');
  const enter = seg.beats.find((beat) => beat.actor === 'all' && beat.action === 'enter');
  assert.ok(enter && enter.from === 'left', JSON.stringify(seg.beats));
  assert.equal(seg.beats.filter((beat) => beat.action === 'enter').length, 1);
});

test('返工1 race 7：橘橘没电了越开越慢最后停下', () => {
  const { seg } = directed('橘橘没电了，越来越慢，最后停下来', RACE_V2);
  rhythmOk(seg, 'race7');
  expectOrder(seg, ['orange', 'drive'], ['orange', 'hold']);
  assert.ok(seg.beats.some((beat) => beat.actor === 'orange' && beat.action === 'drive' && beat.pace === 'slow'));
});

test('返工1 race 8：蓝蓝和阿轮一起转圈', () => {
  const { seg } = directed('蓝蓝和阿轮一起转圈', RACE_V2);
  rhythmOk(seg, 'race8');
  assert.ok(hasBeat(seg, 'teal', 'spin') && hasBeat(seg, 'yellow', 'spin'), JSON.stringify(seg.beats));
  assert.equal(seg.beats.some((beat) => beat.actor === 'orange'), false);
  const teal = seg.beats.find((beat) => beat.actor === 'teal' && beat.action === 'spin');
  const yellow = seg.beats.find((beat) => beat.actor === 'yellow' && beat.action === 'spin');
  assert.equal(teal.start, yellow.start);
  assert.ok(seg.beats.filter((beat) => beat.action !== 'spin').every((beat) => beat.amount === 'small' && ['teal', 'yellow'].includes(beat.actor)));
});

test('返工1 race 9：别让橘橘动、只要镜头推近', () => {
  const { seg } = directed('别让橘橘动，只要镜头推近', RACE_V2);
  rhythmOk(seg, 'race9');
  assert.ok(hasBeat(seg, 'orange', 'hold'));
  assert.equal(seg.beats.some((beat) => beat.action !== 'hold'), false, JSON.stringify(seg.beats));
  assert.ok(seg.camera.some((cue) => cue.move === 'push'));
});

test('返工1 race 10：加油加油', () => {
  const { seg } = directed('加油加油！', RACE_V2);
  rhythmOk(seg, 'race10');
  assert.ok(hasBeat(seg, 'all', 'cheer'));
});

test('返工1 race 11：停顿口语后让它飞', () => {
  const { seg } = directed('然后呢就是…嗯…让它飞', RACE_V2);
  rhythmOk(seg, 'race11');
  assert.ok(hasBeat(seg, 'orange', 'fly'), JSON.stringify(seg.beats));
});

test('返工1 color 1：小怪兽吸走颜色、花变成灰色', () => {
  const { seg } = directed('小怪兽张大嘴巴把花的颜色吸走，花变成灰色', COLOR_V2);
  rhythmOk(seg, 'color1');
  expectOrder(seg, ['gulu', 'eat'], ['flower', 'gray']);
  for (const action of ['walk', 'slide', 'exit']) assert.equal(seg.beats.some((beat) => beat.action === action), false, action);
});

test('返工1 color 2：啾啾飞到咕噜头上、咕噜晃来晃去', () => {
  const { seg } = directed('啾啾飞到咕噜头上，咕噜晃来晃去', COLOR_V2);
  rhythmOk(seg, 'color2');
  const fly = seg.beats.find((beat) => beat.actor === 'jiu' && beat.action === 'fly');
  assert.ok(fly && fly.to === 'gulu', JSON.stringify(seg.beats));
  expectOrder(seg, ['jiu', 'fly'], ['gulu', 'sway']);
});

test('返工1 color 3：咕噜忍住、脸变大、喷出彩虹', () => {
  const { seg } = directed('咕噜先忍住，脸越来越大，最后砰的一声喷出彩虹', COLOR_V2);
  rhythmOk(seg, 'color3');
  expectOrder(seg, ['gulu', 'hold'], ['gulu', 'grow'], ['gulu', 'sneeze']);
  assert.ok(seg.effects.some((effect) => effect.type === 'rainbow'));
});

test('返工1 color 4：巨大彩虹喷嚏只让咕噜喷', () => {
  const { seg } = directed('咕噜鼻子抖动蓄力停半拍，突然打出巨大的彩虹喷嚏', COLOR_V2);
  rhythmOk(seg, 'color4');
  expectOrder(seg, ['gulu', 'shake'], ['gulu', 'hold'], ['gulu', 'sneeze']);
  assert.equal(seg.beats.find((beat) => beat.action === 'sneeze').amount, 'big');
  assert.ok(seg.effects.some((effect) => effect.type === 'rainbow'));
  assert.equal(hasBeat(seg, 'rainbow', 'shake'), false);
});

test('返工1 color 5：咕噜飞快吃颜色、肚子像气球一样变圆', () => {
  const { seg } = directed('咕噜飞快吃掉周围颜色，肚子像气球一样越来越圆', COLOR_V2);
  rhythmOk(seg, 'color5');
  expectOrder(seg, ['gulu', 'eat'], ['gulu', 'grow']);
  assert.equal(seg.beats.find((beat) => beat.action === 'eat').pace, 'fast');
  assert.equal(seg.beats.some((beat) => beat.actor === 'balloon' || beat.actor === 'jiu'), false, JSON.stringify(seg.beats));
});

test('返工1 color 6：偷偷瞄彩虹花、啾啾飞过去捂嘴定格', () => {
  const { seg } = directed('咕噜偷偷瞄着彩虹花，啾啾赶紧飞过去捂住它的嘴定格', COLOR_V2);
  rhythmOk(seg, 'color6');
  expectOrder(seg, ['gulu', 'look'], ['jiu', 'fly'], ['jiu', 'hold']);
  const fly = seg.beats.find((beat) => beat.actor === 'jiu' && beat.action === 'fly');
  assert.equal(fly.pace, 'fast');
  assert.equal(fly.to, 'gulu');
  assert.ok(hasBeat(seg, 'jiu', 'hold'));
  assert.equal(seg.effects.some((effect) => effect.type === 'rainbow'), false, '彩虹花是名字，不触发彩虹效果');
});

test('返工1 color 7：啾啾绕咕噜飞三圈', () => {
  const { seg } = directed('啾啾绕着咕噜飞了三圈', COLOR_V2);
  rhythmOk(seg, 'color7');
  const fly = seg.beats.find((beat) => beat.actor === 'jiu' && beat.action === 'fly');
  assert.ok(fly && fly.times === 3, JSON.stringify(seg.beats));
});

test('返工1 color 8：下雨了、咕噜伤心坐地', () => {
  const { seg } = directed('下雨了，咕噜伤心地坐在地上', COLOR_V2);
  rhythmOk(seg, 'color8');
  assert.ok(hasBeat(seg, 'gulu', 'sad'), JSON.stringify(seg.beats));
  assert.ok(seg.effects.some((effect) => effect.type === 'rain'));
  assert.equal(seg.mood, 'sad');
});

test('返工1 color 9：小镇变灰再变回彩色', () => {
  const { seg } = directed('小镇慢慢变成黑白色，然后又变回彩色', COLOR_V2);
  rhythmOk(seg, 'color9');
  expectOrder(seg, ['town', 'gray'], ['town', 'color']);
  assert.equal(seg.beats.find((beat) => beat.actor === 'town' && beat.action === 'gray').pace, 'slow');
});

test('返工1 dino 1：举起冰淇淋、大家鼓掌', () => {
  const { seg } = directed('嘟嘟把冰淇淋举起来，大家鼓掌', DINO_V2);
  rhythmOk(seg, 'dino1');
  expectOrder(seg, ['icecream', 'float'], ['all', 'cheer']);
});

test('返工1 dino 2：小兔子吓一跳、嘟嘟说对不起', () => {
  const { seg } = directed('小兔子被吓得跳起来，嘟嘟说对不起', DINO_V2);
  rhythmOk(seg, 'dino2');
  expectOrder(seg, ['bunny', 'startle'], ['dudu', 'nod']);
});

test('返工1 dino 3：镜头左移右、停在嘟嘟脸上', () => {
  const { seg } = directed('镜头从左边慢慢移到右边，最后停在嘟嘟脸上', DINO_V2);
  rhythmOk(seg, 'dino3');
  const right = seg.camera.find((cue) => cue.move === 'right');
  const push = seg.camera.find((cue) => cue.move === 'push');
  assert.ok(right && push, JSON.stringify(seg.camera));
  assert.equal(push.target, 'dudu');
  assert.ok(right.start < push.start && right.start + right.seconds <= push.start + 0.011);
});

test('返工1 dino 4：喷嚏喷火、冰淇淋化一地', () => {
  const { seg } = directed('嘟嘟打喷嚏，喷出火，冰淇淋化了一地', DINO_V2);
  rhythmOk(seg, 'dino4');
  expectOrder(seg, ['dudu', 'sneeze'], ['fire', 'appear'], ['icecream', 'melt']);
  assert.ok(seg.effects.some((effect) => effect.type === 'fire'));
  assert.ok(hasBeat(seg, 'fire', 'appear'));
});

test('返工1 dino 5：下雪、大家睡着', () => {
  const { seg } = directed('天上下起了雪，然后大家睡着了', DINO_V2);
  rhythmOk(seg, 'dino5');
  assert.ok(seg.effects.some((effect) => effect.type === 'snow'));
  assert.ok(hasBeat(seg, 'all', 'sleep'));
});

test('返工1 dino 6：嘟嘟眼睛一亮拍手再吹热气', () => {
  const { seg } = directed('嘟嘟眼睛一亮拍手，轻轻吹出小热气让顶上的棉花糖微微变金黄', DINO_V2);
  rhythmOk(seg, 'dino6');
  assert.ok(hasBeat(seg, 'dudu', 'glow') || hasBeat(seg, 'dudu', 'cheer'), JSON.stringify(seg.beats));
  assert.ok(hasBeat(seg, 'dudu', 'blow'));
  assert.ok(seg.effects.some((effect) => effect.type === 'steam'));
  const glowOrCheer = Math.min(
    ...[indexOfBeat(seg, 'dudu', 'glow'), indexOfBeat(seg, 'dudu', 'cheer')].filter((index) => index >= 0),
  );
  assert.ok(glowOrCheer < indexOfBeat(seg, 'dudu', 'blow'));
});

test('返工1 dino 7：小火苗突然出现又慢慢消失', () => {
  const { seg } = directed('小火苗突然出现，又慢慢消失', DINO_V2);
  rhythmOk(seg, 'dino7');
  expectOrder(seg, ['fire', 'appear'], ['fire', 'vanish']);
  assert.equal(seg.beats.find((beat) => beat.action === 'vanish').pace, 'slow');
});

test('返工1 dino 8：嘟嘟躲到冰淇淋后面偷偷看一眼', () => {
  const { seg } = directed('嘟嘟躲到冰淇淋后面，偷偷看了一眼', DINO_V2);
  rhythmOk(seg, 'dino8');
  const travel = seg.beats.find((beat) => beat.actor === 'dudu' && ['walk', 'run'].includes(beat.action));
  assert.ok(travel && travel.to === 'icecream', JSON.stringify(seg.beats));
  expectOrder(seg, ['dudu', travel.action], ['dudu', 'look']);
});

test('返工1 dino 9：小松鼠挠头、兔子点头', () => {
  const { seg } = directed('小松鼠挠挠头，兔子点点头', DINO_V2);
  rhythmOk(seg, 'dino9');
  expectOrder(seg, ['squirrel', 'look'], ['bunny', 'nod']);
});

test('返工1 dino 10：星星闪一闪、嘟嘟打哈欠', () => {
  const { seg } = directed('星星一闪一闪，嘟嘟打了个哈欠', DINO_V2);
  rhythmOk(seg, 'dino10');
  assert.ok(seg.effects.some((effect) => ['stars', 'sparkle'].includes(effect.type)), JSON.stringify(seg.effects));
  assert.ok(hasBeat(seg, 'dudu', 'stretch'));
});

test('返工1 dino 11：嘟嘟跳跳跳只算一个动作、次数为三', () => {
  const { seg } = directed('嘟嘟跳跳跳', DINO_V2);
  rhythmOk(seg, 'dino11');
  const jumps = seg.beats.filter((beat) => beat.actor === 'dudu' && beat.action === 'jump');
  assert.equal(jumps.length, 1, JSON.stringify(seg.beats));
  assert.equal(jumps[0].times, 3);
});

test('返工1 dino 12：举甜筒轻晃庆祝、镜头拉远暖夕阳', () => {
  const { seg } = directed('大家一起举起甜筒轻晃庆祝，镜头慢慢拉远停在温暖的夕阳店门前', DINO_V2);
  rhythmOk(seg, 'dino12');
  assert.ok(hasBeat(seg, 'all', 'cheer') || hasBeat(seg, 'all', 'sway'), JSON.stringify(seg.beats));
  assert.ok(seg.camera.some((cue) => cue.move === 'pull'));
  assert.equal(seg.mood, 'warm');
});

test('返工1 dino 13：我不知道用兜底但也要铺满整段节奏', () => {
  const { seg } = directed('我不知道', DINO_V2);
  rhythmOk(seg, 'dino13');
  assert.ok(hasBeat(seg, 'dudu', 'sway'));
  assert.ok(seg.camera.some((cue) => cue.move === 'push'));
});

test('返工1 通用节奏：第五节全部例句逐句满足起点、间隔、收尾和合法值', () => {
  const cases = [
    ['橘橘翻个跟头然后哈哈大笑', RACE_V2],
    ['我想让小红车飞起来绕一圈再落地', RACE_V2],
    ['三辆车一起往前冲，扬起好多灰尘', RACE_V2],
    ['风把布带吹得好高好高，橘橘吓了一跳', RACE_V2],
    ['蓝蓝慢慢开到橘橘旁边，两个人碰一碰', RACE_V2],
    ['三辆车从左边开进来，一辆接一辆', RACE_V2],
    ['橘橘没电了，越来越慢，最后停下来', RACE_V2],
    ['蓝蓝和阿轮一起转圈', RACE_V2],
    ['别让橘橘动，只要镜头推近', RACE_V2],
    ['加油加油！', RACE_V2],
    ['然后呢就是…嗯…让它飞', RACE_V2],
    ['小怪兽张大嘴巴把花的颜色吸走，花变成灰色', COLOR_V2],
    ['啾啾飞到咕噜头上，咕噜晃来晃去', COLOR_V2],
    ['咕噜先忍住，脸越来越大，最后砰的一声喷出彩虹', COLOR_V2],
    ['咕噜鼻子抖动蓄力停半拍，突然打出巨大的彩虹喷嚏', COLOR_V2],
    ['咕噜飞快吃掉周围颜色，肚子像气球一样越来越圆', COLOR_V2],
    ['咕噜偷偷瞄着彩虹花，啾啾赶紧飞过去捂住它的嘴定格', COLOR_V2],
    ['啾啾绕着咕噜飞了三圈', COLOR_V2],
    ['下雨了，咕噜伤心地坐在地上', COLOR_V2],
    ['小镇慢慢变成黑白色，然后又变回彩色', COLOR_V2],
    ['嘟嘟把冰淇淋举起来，大家鼓掌', DINO_V2],
    ['小兔子被吓得跳起来，嘟嘟说对不起', DINO_V2],
    ['镜头从左边慢慢移到右边，最后停在嘟嘟脸上', DINO_V2],
    ['嘟嘟打喷嚏，喷出火，冰淇淋化了一地', DINO_V2],
    ['天上下起了雪，然后大家睡着了', DINO_V2],
    ['嘟嘟眼睛一亮拍手，轻轻吹出小热气让顶上的棉花糖微微变金黄', DINO_V2],
    ['小火苗突然出现，又慢慢消失', DINO_V2],
    ['嘟嘟躲到冰淇淋后面，偷偷看了一眼', DINO_V2],
    ['小松鼠挠挠头，兔子点点头', DINO_V2],
    ['星星一闪一闪，嘟嘟打了个哈欠', DINO_V2],
    ['嘟嘟跳跳跳', DINO_V2],
    ['大家一起举起甜筒轻晃庆祝，镜头慢慢拉远停在温暖的夕阳店门前', DINO_V2],
    ['我不知道', DINO_V2],
  ];
  for (const [idea, options] of cases) rhythmOk(directed(idea, options).seg, idea);
});

test('返工1 节奏回归：上一轮 B1~B16 也逐句满足新节奏规则', () => {
  const cases = [
    ['三辆赛车并排晃动热身，镜头缓缓拉近看清它们兴奋的表情', {}],
    ['一阵大风卷走终点布带，三辆赛车先愣住一下再猛冲追上去', {}],
    ['风车转动，三辆车绕圈差点撞上，蓝蓝指着风吹的方向', {}],
    ['蓝蓝冲上彩虹坡道高高跃起，空中稍微停半拍抓住终点线', {}],
    ['三辆车并排冲过终点线欢呼，一阵风又吹跑气球收尾定格', {}],
    ['橘橘跳 3 次，然后用 2 秒开到右边', {}],
    ['橘橘追蓝蓝', {}],
    ['一边转圈一边变大', {}],
    ['镜头先拉远，再跟着阿轮', {}],
    ['好看一点', {}],
    ['咕噜鼻子抖动蓄力停半拍，突然打出巨大的彩虹喷嚏', { cast: CAST_GURU }],
    ['小鸟啾啾急得扑翅膀，镜头拉远露出整座黑白小镇', { cast: CAST_GURU }],
    ['咕噜偷偷瞄着红花，啾啾赶紧飞过去捂住它的嘴定格', { cast: CAST_GURU }],
    ['嘟嘟吸气耸肩停半拍打喷嚏，火苗喷出，冰淇淋慢慢化塌', { cast: CAST_SWEET }],
    ['镜头慢慢靠近嘟嘟低头叹气的样子，动作轻缓安静', { cast: CAST_SWEET }],
    ['大家一起举起甜筒轻晃庆祝，镜头慢慢拉远停在温暖的夕阳店门前', { cast: CAST_SWEET }],
  ];
  for (const [idea, options] of cases) rhythmOk(directed(idea, options).seg, idea);
});

test('返工1 反例：否定、打比方与最长词优先', () => {
  const neg = directed('橘橘不要跳，慢慢开到右边').seg;
  assert.deepEqual([...new Set(neg.beats.filter((beat) => beat.amount !== 'small').map((beat) => beat.action))], ['drive']);
  assert.ok(neg.beats.every((beat) => ['drive', 'bounce'].includes(beat.action)), '否定只去掉跳，节奏收尾允许连着蹦');
  const noEffect = directed('不要刮风，橘橘笑一笑').seg;
  assert.equal(noEffect.effects.some((effect) => effect.type === 'wind'), false);

  const simile1 = directed('橘橘像气球一样飞起来', RACE_V2).seg;
  assert.ok(simile1.beats.some((beat) => beat.actor === 'orange'), JSON.stringify(simile1.beats));
  assert.equal(simile1.beats.some((beat) => beat.actor === 'balloon'), false);
  const simile2 = directed('啾啾好像红花一样转圈', COLOR_V2).seg;
  assert.ok(simile2.beats.some((beat) => beat.actor === 'jiu' && beat.action === 'spin'), JSON.stringify(simile2.beats));
  assert.equal(simile2.beats.some((beat) => beat.actor === 'flower'), false);

  const longest1 = directed('小怪兽把彩虹花吸走，花变成灰色', COLOR_V2).seg;
  assert.ok(longest1.beats.some((beat) => beat.actor === 'gulu' && beat.action === 'eat'));
  assert.equal(longest1.beats.some((beat) => ['walk', 'slide', 'exit'].includes(beat.action)), false);
  assert.equal(longest1.effects.some((effect) => effect.type === 'rainbow'), false);
  const longest2 = directed('古迹里的大红花开得正好', { cast: [{ id: 'flower', name: '红花', kind: 'thing' }, { id: 'old', name: '古迹', kind: 'place' }] }).seg;
  assert.ok(longest2);
});

test('返工1 七.1 / 七.2：重复编号报儿童能懂的话，PLACES 只列去处且中文名齐全', () => {
  const raw = makeJob('橘橘跳一下');
  raw.segments.push({ ...structuredClone(raw.segments[0]), order: 2 });
  assert.throws(
    () => normalizeFilmJob(raw),
    (error) =>
      error.name === 'PromptInputError' &&
      error.message.includes('两段用了同一个编号') &&
      !error.message.includes('小兵牌'),
  );
  assert.deepEqual(PLACES, {
    left: { label: '左边' },
    center: { label: '中间' },
    right: { label: '右边' },
    up: { label: '上面' },
    down: { label: '下面' },
    home: { label: '原来的位置' },
    back: { label: '身后' },
    'out-left': { label: '左边画面外' },
    'out-right': { label: '右边画面外' },
    'out-up': { label: '上面画面外' },
  });
  assert.ok(Object.isFrozen(PLACES));
});

test('返工1 七.3：describeBeat 说清去处、次数、幅度、快慢，读起来像剧本台词', () => {
  const race = normalizeFilmJob(makeJob('橘橘跳一下', { cast: CAST_RACE_V2 })).segments[0];
  const dino = normalizeFilmJob(makeJob('嘟嘟跳一下', { cast: CAST_DINO_V2 })).segments[0];
  assert.equal(
    describeBeat({ actor: 'orange', action: 'drive', to: 'teal', pace: 'slow', amount: 'medium' }, race),
    '橘橘慢慢开到蓝蓝身边',
  );
  assert.equal(
    describeBeat({ actor: 'orange', action: 'run', to: 'teal', pace: 'fast', amount: 'medium' }, race),
    '橘橘飞快地跑到蓝蓝身边',
  );
  assert.equal(
    describeBeat({ actor: 'orange', action: 'drive', to: 'out-up', pace: 'normal', amount: 'medium' }, race),
    '橘橘从上面开出画面',
  );
  assert.equal(
    describeBeat({ actor: 'dudu', action: 'jump', times: 3, amount: 'big', pace: 'normal' }, dino),
    '嘟嘟高高跳 3 下',
  );
  assert.equal(
    describeBeat({ actor: 'all', action: 'cheer', times: 1, amount: 'medium', pace: 'normal' }, dino),
    '大家一起欢呼',
  );
  assert.equal(
    describeBeat({ actor: 'all', action: 'sway', times: 1, amount: 'medium', pace: 'normal' }, dino),
    '大家一起摇晃',
  );
  assert.equal(
    describeBeat({ actor: 'dudu', action: 'sneeze', times: 1, amount: 'big', pace: 'normal' }, dino),
    '嘟嘟大声打喷嚏',
  );
  assert.equal(
    describeBeat({ actor: 'dudu', action: 'spin', times: 3, amount: 'small', pace: 'normal' }, dino),
    '嘟嘟轻轻转 3 圈',
  );
  for (const sample of [
    { actor: 'orange', action: 'drive', to: 'right', pace: 'slow' },
    { actor: 'dudu', action: 'jump', times: 3, amount: 'big' },
    { actor: 'all', action: 'cheer' },
    { actor: 'dudu', action: 'sneeze', amount: 'big' },
  ]) {
    const line = describeBeat(sample, sample.actor === 'orange' ? race : dino);
    assert.match(line, /^[\u3400-\u9fff0-9， ]+$/);
    assert.equal(/[A-Za-z]|秒/.test(line), false, line);
  }
});

test('返工1 三.10：没提镜头时单人推近主语，all 或多个主语只带小幅度推近且不写 target', () => {
  const single = directed('橘橘跳一下', RACE_V2).seg;
  assert.equal(single.camera.length, 1);
  assert.equal(single.camera[0].move, 'push');
  assert.equal(single.camera[0].target, 'orange');
  assert.equal(single.camera[0].amount, 'medium');
  assert.ok(single.camera[0].seconds >= 0.3 && single.camera[0].start + single.camera[0].seconds <= single.seconds + 0.011);

  const all = directed('三辆车一起往前冲', RACE_V2).seg;
  assert.equal(all.camera.length, 1);
  assert.equal(all.camera[0].move, 'push');
  assert.equal(all.camera[0].amount, 'small');
  assert.equal(Object.hasOwn(all.camera[0], 'target'), false);

  const multi = directed('蓝蓝和阿轮一起转圈', RACE_V2).seg;
  assert.equal(multi.camera.length, 1);
  assert.equal(multi.camera[0].move, 'push');
  assert.equal(multi.camera[0].amount, 'small');
  assert.equal(Object.hasOwn(multi.camera[0], 'target'), false);
  assert.ok(multi.camera[0].seconds >= 0.3 && multi.camera[0].start + multi.camera[0].seconds <= multi.seconds + 0.011);

  const explicit = directed('镜头拉远，阿轮转圈', RACE_V2).seg;
  assert.equal(explicit.camera.length, 1);
  assert.equal(explicit.camera[0].move, 'pull');
  assert.equal(explicit.camera.some((cue) => cue.move === 'push'), false);
});

test('返工1 三补：口语单字动作、只活物回退、住处方向与颜色变化', () => {
  for (const idea of ['红花笑了', '咕噜没有跳，只是笑', '彩虹花笑一笑']) {
    const { seg } = directed(idea, { cast: CAST_GURU });
    assert.ok(
      seg.beats.some((beat) => beat.actor === 'guru' && beat.action === 'laugh'),
      `${idea} 应让离得最近或前面的活角色笑：${JSON.stringify(seg.beats)}`,
    );
    assert.equal(seg.beats.some((beat) => beat.actor === 'flower'), false);
  }
  assert.ok(directed('橘橘往右跑', { cast: CAST_RACE }).seg.beats.some(
    (beat) => beat.actor === 'orange' && ['run', 'drive'].includes(beat.action) && beat.to === 'right',
  ));
  assert.ok(directed('橘橘往左边开出去', { cast: CAST_RACE }).seg.beats.some(
    (beat) => beat.actor === 'orange' && ['run', 'drive'].includes(beat.action) && beat.to === 'out-left',
  ));
  for (const idea of ['红花黑白了', '红花黑白', '红花变黑白了']) {
    const { seg } = directed(idea, { cast: CAST_GURU });
    assert.ok(seg.beats.some((beat) => beat.actor === 'flower' && beat.action === 'gray'), idea);
  }
  const describedTown = directed('镜头拉远露出整座黑白小镇', { cast: CAST_GURU }).seg;
  assert.equal(describedTown.beats.some((beat) => beat.action === 'gray'), false, '“黑白小镇”是画面描述，不是角色变色');
});

/* ---------- 审查补的用例 ---------- */

test('normalizeFilmScript：小提示写成怪东西时只丢小提示，同一份回答里的好段都留着', () => {
  const job = { ...makeJob('橘橘跳一下'), segments: ['a', 'b'].map((segmentId, index) => ({ ...makeJob('橘橘跳一下').segments[0], segmentId, order: index + 1 })) };
  const segments = ['a', 'b'].map((segmentId) => ({ ...aiRaw().segments[0], segmentId }));
  for (const note of [{ toString: null }, [Symbol.iterator], 12, true]) {
    segments[0].note = note;
    const { ok, script } = normalizeFilmScript({ segments }, job);
    assert.equal(ok, true);
    assert.deepEqual(script.segments.map((segment) => segment.by), ['ai', 'ai']);
    assert.equal(typeof script.segments[0].note, 'string');
  }
});

test('normalizeFilmScript：坐轮椅、踩滑板的往前冲是滑过去，不在地上打滚；故事里、孩子的话里真说了翻跟头，才翻', () => {
  const act = (sourceText, idea) => {
    const job = makeJob(idea, { cast: [{ id: 'orange', name: '橘橘', kind: 'character' }] }), raw = { segments: [{ segmentId: 'seg1', beats: [{ actor: 'orange', action: 'roll', start: 0.4, seconds: 2, to: 'right' }] }] };
    job.segments[0].sourceText = sourceText;
    return normalizeFilmScript(raw, job).script.segments[0].beats[0].action;
  };
  assert.equal(act('橘橘用力推起轮椅向前冲。', '橘橘往前冲'), 'slide');
  assert.equal(act('橘橘踩着滑板冲出去。', '橘橘冲出去'), 'slide');
  assert.equal(act('橘橘滑着雪摔了一跤，在雪地里打了个滚。', '橘橘摔倒'), 'roll');
  assert.equal(act('橘橘坐在轮椅上。', '橘橘翻个跟头'), 'roll', '孩子说了翻跟头，就翻');
  assert.equal(act('橘橘在草地上玩。', '橘橘玩得开心'), 'roll', '没有轮子的事，小蓝说滚就滚');
});

test('normalizeFilmScript：一段里只有东西和地方时，「大家」也不会跑起来', () => {
  const cast = [{ id: 'hill', name: '山坡', kind: 'place' }];
  const raw = { segments: [{ segmentId: 'seg1', beats: [{ actor: 'all', action: 'run', start: 0.4, seconds: 2 }] }] };
  const alone = structuredClone(raw);
  alone.segments[0].beats[0].actor = 'hill';
  const job = makeJob('山坡晃一晃', { cast });
  const [together, single] = [raw, alone].map((item) => normalizeFilmScript(item, job).script.segments[0].beats[0].action);
  assert.equal(together, single);
});

test('本地导演：角色再多、动作再多，一段也不超过 10 个动作', () => {
  const cast = ['小甲', '小乙', '小丙', '小丁', '小戊', '小己'].map((name, index) => ({ id: `r${index}`, name, kind: 'character' }));
  const { seg } = directed('小甲、小乙、小丙、小丁、小戊、小己一起跳一下同时挥手', { cast, seconds: 8 });
  assert.ok(seg.beats.length <= 10, `有 ${seg.beats.length} 个`);
  assert.equal(new Set(seg.beats.map((beat) => beat.actor)).size, 6, '每个人都要动');
});

test('本地导演：半秒、一秒半都听得懂', () => {
  assert.equal(directed('橘橘用 0.5 秒转个圈', { seconds: 10 }).seg.beats[0].seconds, 0.5);
  assert.equal(directed('橘橘用1.5秒跳一下，蓝蓝挥手', { seconds: 10 }).seg.beats[0].seconds, 1.5);
  assert.equal(directed('橘橘跳一下.蓝蓝挥手', { seconds: 10 }).seg.beats.filter((beat) => !beat.extra).length, 2, '英文句号照样断句');
});

test('本地导演：几个人一起做的事，后面没说换人就还是他们', () => {
  const who = (idea, action) => directed(idea).seg.beats.filter((beat) => beat.action === action && !beat.extra).map((beat) => beat.actor).sort();
  assert.deepEqual(who('橘橘和蓝蓝跳一下，再转个圈', 'spin'), ['orange', 'teal']);
  assert.deepEqual(who('橘橘和蓝蓝又跳又转圈', 'jump'), ['orange', 'teal']);
  assert.deepEqual(who('橘橘和蓝蓝跳一下，阿轮转个圈，再挥挥手', 'wave').length, 1, '换了人就只剩新说的人');
});
