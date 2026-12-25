import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilmJob } from '../src/lib/animation/agent.ts';
import { assembleScript, inThirdPerson, inventIdea, narratorOf, rehearse } from '../src/lib/animation/books.ts';
import { hiddenIn } from '../src/lib/animation/takes.ts';

/** 请小蓝写剧本：哪些话是学生说的，请谁来演。 */

const TIGER = { id: 'c1', name: '阿寅', kind: 'character', aliases: ['小老虎'] };
const CAT = { id: 'c2', name: '米粒', kind: 'character', aliases: ['小猫'] };
const piece = (actor, x) => ({ ...actor, src: 'data:image/png;base64,AA==', box: [x, 200, 200, 400], foot: [x + 100, 600] });

/** 一本有插画的书：第 1 段只剪下了阿寅，第 2 段两个都剪了，第 3 段还没剪 */
function pictureBook() {
  const part = (order, sourceText, cut) => {
    const base = { segmentId: `seg${order}`, order, title: `第 ${order} 段`, pageNumbers: [order], approxSec: 6, sourceText, cast: [TIGER, CAT], image: { uri: 'data:image/png;base64,AA==', ratio: 1 }, ...(cut ? { cut: { bg: '', auto: true, actors: cut } } : {}) };
    return { ...base, defaultIdea: inventIdea(base, 3), hint: '' };
  };
  return {
    id: 'book', sourceArtifactId: 'art', version: 1, title: '纸月亮', author: '喵喵', styleLabel: '', pageCount: 3, synopsis: '', art: 'page', characters: [{ name: '阿寅' }, { name: '米粒' }],
    segments: [part(1, '阿寅张开大嘴。米粒坐下来剪纸。', [piece(TIGER, 100)]), part(2, '阿寅和米粒一起跳舞。', [piece(TIGER, 100), piece(CAT, 600)]), part(3, '阿寅睡着了。')],
  };
}
const options = { requestId: 'req', sessionId: 'film', version: 1 };
const castIn = (job, segmentId) => job.segments.find((segment) => segment.segmentId === segmentId).cast.map(({ name }) => name);

test('没剪出来的角色动不了：不请他演，免得剧本里写了、画面上看不到；一个都没剪的段照旧', () => {
  const job = buildFilmJob(pictureBook(), {}, options);
  assert.deepEqual(castIn(job, 'seg1'), ['阿寅']);
  assert.deepEqual(castIn(job, 'seg2'), ['阿寅', '米粒']);
  assert.deepEqual(castIn(job, 'seg3'), ['阿寅', '米粒']);
  assert.deepEqual(job.segments.map(({ source }) => source), ['default', 'default', 'default']);
});

test('学生点名要他演，或者底稿里已经有他的戏，就还写在任务里', () => {
  const book = pictureBook();
  const said = buildFilmJob(book, { seg1: ['小猫跳一下'] }, options);
  assert.deepEqual(castIn(said, 'seg1'), ['阿寅', '米粒'], '叫的是外号也认得');
  assert.equal(said.segments[0].source, 'student');

  const plain = assembleScript(book, {});
  const ask = (note, base = plain) => castIn(buildFilmJob(book, {}, { ...options, only: ['seg1'], change: { segmentId: 'seg1', note, base } }), 'seg1');
  assert.deepEqual(ask('慢一点'), ['阿寅']);
  assert.deepEqual(ask('让米粒挥挥手'), ['阿寅', '米粒']);
  assert.deepEqual(ask('慢一点', assembleScript(book, { seg1: ['米粒跳一下'] })), ['阿寅', '米粒'], '底稿里有他的动作，改别处时不能弄丢');
});

test('在准备好的演法上改的：哪些是准备的、哪些是学生说的，分得清', () => {
  const book = pictureBook();
  const { defaultIdea } = book.segments[1];
  const [one, two, three] = buildFilmJob(book, { seg1: ['阿寅跳一下'], seg2: [defaultIdea, '慢一点', '镜头拉远'] }, options).segments;
  assert.deepEqual([one.source, one.readyIdea], ['student', undefined]);
  assert.deepEqual([two.source, two.readyIdea, two.studentIdea], ['student', defaultIdea, `${defaultIdea}；慢一点；镜头拉远`]);
  assert.deepEqual([three.source, three.readyIdea], ['default', undefined]);
});

test('说到的角色没剪出来，查得出是谁；能动的、小蓝顺手补的小动作都不算', () => {
  const book = pictureBook();
  const names = (ideas, at) => hiddenIn(book.segments[at], assembleScript(book, ideas).segments[at]).map(({ name }) => name);
  assert.deepEqual(names({ seg1: ['米粒跳一下，阿寅挥挥手'] }, 0), ['米粒']);
  assert.deepEqual(names({ seg1: ['阿寅跳一下'] }, 0), []);
  assert.deepEqual(names({ seg2: ['米粒跳一下'] }, 1), []);
  assert.deepEqual(names({ seg3: ['米粒跳一下'] }, 2), [], '一个都没剪，是整张画跟着动，另有话说');
});

/* ---------- 用「我」讲的书 ---------- */

test('「我」是谁：写了「我是谁」就是他，没写就是从没被点名的那一个；引号里的「我」不算', () => {
  const who = (texts, names) => narratorOf(texts.map((text) => ({ text })), names.map((name) => ({ name })));
  assert.equal(who(['我是小龙宝宝。我有一个愿望。', '豆豆说：“我想睡觉。”我点点头。'], ['小龙宝宝', '豆豆']), '小龙宝宝');
  assert.equal(who(['大家好，我叫小明。', '小熊拉着我跑。'], ['小熊', '小明']), '小明');
  assert.equal(who(['我的名字是小雨。'], ['妈妈', '小雨']), '小雨');
  assert.equal(who(['我和小熊去公园。', '小熊笑了，我也笑了。'], ['小明', '小熊']), '小明');
  assert.equal(who(['我和小熊去公园。'], ['小熊']), undefined, '「我」不在演员表里，就别安到小熊头上');
  assert.equal(who(['小熊说：“我饿了。”', '兔子想：我也饿了。'], ['小熊', '兔子', '狐狸']), undefined, '不是用「我」讲的书');
  assert.equal(who(['小熊跑回家。'], ['小熊']), undefined);
});

test('讲故事的「我」换成名字，角色嘴里的「我」不动', () => {
  assert.equal(inThirdPerson('豆豆说：“我们出去玩吧！”我驮着她飞过花丛，她在我耳边唱歌。', '小龙'), '豆豆说：“我们出去玩吧！”小龙驮着她飞过花丛，她在小龙耳边唱歌。');
  assert.equal(inThirdPerson('我们挤在同一片花瓣上。小熊问：我能来吗？我点点头。', '小龙'), '大家挤在同一片花瓣上。小熊问：我能来吗？小龙点点头。');
  assert.equal(inThirdPerson('小熊跑了。', '小龙'), '小熊跑了。');
});

test('一段里换了地方：告诉小蓝谁只在前半段、谁只在后半段；整段都在的、没换地方的不写', () => {
  const [bird, bear, tree] = [['c1', '小鸟'], ['c2', '小熊'], ['c3', '大树']].map(([id, name]) => ({ id, name, kind: 'character', aliases: [] }));
  const part = (order, sourceText, pageStarts) => ({ segmentId: `seg${order}`, order, title: '', pageNumbers: [order], approxSec: 6, sourceText, visualText: '', cast: [bird, bear, tree], ...(pageStarts ? { pageStarts } : {}), defaultIdea: '小鸟飞', hint: '' });
  const book = { ...pictureBook(), art: 'puppet', segments: [part(1, '小鸟和大树告别。\n小鸟飞上天，遇见小熊的气球。', [0, 8]), part(2, '小鸟睡着了。')] };
  globalThis.window = { StarryPuppets: { places: ({ length }) => Array(length).fill({}), scene: (_, { segmentId }) => (segmentId === 'seg1' ? { next: { page: 1, who: [['c1', 'c3'], ['c1', 'c2']] } } : {}) } };
  try {
    const whens = buildFilmJob(book, {}, options).segments.map(({ cast }) => cast.map(({ name, when }) => name + (when ?? '')).join(' '));
    assert.deepEqual(whens, ['小鸟 小熊last 大树first', '小鸟 小熊 大树']);
  } finally {
    delete globalThis.window;
  }
});

test('书里正下着雨、下着雪，准备的演法也说一声，排练时就看得见；停了的、没下的、名字里带雨的不算', () => {
  const plan = (sourceText, ...names) => { const segment = { segmentId: 's', order: 1, title: '', pageNumbers: [1], approxSec: 6, sourceText, cast: [TIGER, CAT, ...names.map((name, index) => ({ id: `c${index + 3}`, name, kind: 'character', aliases: [] }))] }, defaultIdea = inventIdea(segment, 5); return { defaultIdea, effects: rehearse({ ...segment, defaultIdea }).effects.map(({ type }) => type).filter((type) => /rain|snow/.test(type)).join(' ') }; };
  for (const [text, want] of [['忽然下起了大雨，阿寅跑到大树下面。', 'rain'], ['雨越下越大，阿寅坐下来。', 'rain'], ['雨点噼里啪啦地打在屋顶上，米粒睡着了。', 'rain'], ['大雨下个不停，阿寅趴在窗边。', 'rain'], ['冬天到了，雪花一片一片飘落下来。', 'snow'], ['外面下着厚厚的雪，米粒跳起来。', 'snow'], ['天上飘起了雪花，阿寅笑了。', 'snow']]) {
    const { defaultIdea, effects } = plan(text); assert.equal(effects, want, `${text} → ${defaultIdea}`); assert.match(defaultIdea, /，下起了[雨雪]，镜头/);
  }
  for (const text of ['雨停了，阿寅跑出来。', '下了一夜的雨终于停了，米粒跳起来。', '好久没有下雨了，阿寅走过来。', '要是下起大雨，阿寅就回家。', '米粒撑着雨伞跑过来。', '阿寅堆起了雪人。', '雨过天晴，米粒笑了。']) assert.equal(plan(text).effects, '', text);
  assert.equal(plan('阿寅放下了小雨，小雨跳起来，小雨笑了。', '小雨').effects, '', '「小雨」是一个人');
  assert.equal(plan('下起了大雨，小雨跑过来。', '小雨').effects, 'rain');
});

test('用「我」讲的一段：准备的演法认得出是谁，交给小蓝的也写明是谁', () => {
  const dragon = { id: 'c1', name: '小龙', kind: 'flyer', aliases: [] };
  const bee = { id: 'c2', name: '豆豆', kind: 'flyer', aliases: [] };
  const sourceText = '我张开翅膀，飞了起来。豆豆挥挥手。';
  const base = { segmentId: 'seg1', order: 1, title: '出发', pageNumbers: [1], approxSec: 6, sourceText, plot: inThirdPerson(sourceText, '小龙'), cast: [dragon, bee] };
  const segment = { ...base, defaultIdea: inventIdea(base, 5), hint: '' };
  assert.match(segment.defaultIdea, /小龙[^，]*(?:，[^，]*)?飞/);
  assert.match(segment.defaultIdea, /豆豆挥挥手|豆豆挥手/);
  const [task] = buildFilmJob({ ...pictureBook(), art: 'puppet', segments: [segment] }, {}, options).segments;
  assert.equal(task.sourceText, '小龙张开翅膀，飞了起来。豆豆挥挥手。');
});
