import test from 'node:test';
import assert from 'node:assert/strict';
import { assembleScript, rehearse } from '../src/lib/animation/books.ts';
import { newProject, planWriting, withCut, withIdea, withOwn, withVersion } from '../src/lib/animation/project.ts';
import { carryOver, changedIn, takeBack } from '../src/lib/animation/rebook.ts';
import { unchangedOf } from '../src/lib/animation/takes.ts';

/* 第 2 课改了绘本，第 3 课接着拍：没变的段什么都不丢，变了的段换新的，旧的那部不动 */

const TEXTS = ['团团跳了起来。', '阿球挖了一个坑。', '团团和阿球坐下。', '下起了小雨，团团叹气。', '团团看着星星。'];
const cast = [
  { id: 'c1', name: '团团', kind: 'character', aliases: [] },
  { id: 'c2', name: '阿球', kind: 'character', aliases: [] },
];
const bookOf = (texts, { names = ['团团', '阿球'], images, ...more } = {}) => ({
  id: 'pb_1', sourceArtifactId: 'pb_1', version: 1, title: '星星种子', author: '喵喵', styleLabel: '', pageCount: 10, synopsis: '', art: images ? 'page' : 'puppet',
  characters: names.map((name) => ({ name, role: '', appearance: '', outfit: '', traits: '' })),
  segments: texts.map((sourceText, index) => ({
    segmentId: `seg${index + 1}`, order: index + 1, title: `第 ${index + 1} 幕`, pageNumbers: [index * 2 + 1, index * 2 + 2], approxSec: 6, sourceText, hint: '',
    cast: cast.map((actor, at) => ({ ...actor, name: names[at] })), defaultIdea: `${names[0]}跳一下，第 ${index + 1} 幕${sourceText.length}`,
    ...(images ? { image: { uri: images[index], ratio: 1 } } : { visualText: '草地' }),
  })),
  ...more,
});
const swap = (list, at, value) => list.map((item, index) => (index === at ? value : item));
/** 小蓝写的一版 */
const byAi = (film) => withVersion(film, assembleScript(film.book, film.ideas, film.book.segments.map((segment) => ({ ...rehearse(segment, film.ideas[segment.segmentId]), by: 'ai', note: `小蓝写的${segment.segmentId}` }))));

test('只改了一页：那一段重写，别的段说过的话和写好的剧本照搬，旧片子一个字不动', () => {
  let old = withIdea(newProject(bookOf(TEXTS), '喵喵'), 'seg1', ['团团转个圈']);
  old = byAi(old);
  const before = structuredClone(old);
  const next = bookOf(swap(TEXTS, 1, '阿球抱着种子转了一个圈，差点摔倒。'));
  const { film, changed } = carryOver(old, next, '喵喵');

  assert.deepEqual(old, before);
  assert.notEqual(film.id, old.id);
  assert.deepEqual(changed, [2]);
  assert.deepEqual(film.versions, []);
  assert.deepEqual(film.ideas, { seg1: ['团团转个圈'] });
  assert.equal(film.book.segments[1].sourceText, '阿球抱着种子转了一个圈，差点摔倒。');
  assert.deepEqual(unchangedOf(film).map(({ segmentId, note }) => [segmentId, note]), ['seg1', 'seg3', 'seg4', 'seg5'].map((id) => [id, `小蓝写的${id}`]));

  /* 头一次生成：请小蓝写的只有变了的那一段 */
  const keep = unchangedOf(film);
  assert.deepEqual(planWriting(film).write.filter((id) => !keep.some(({ segmentId }) => segmentId === id)), ['seg2']);
  /* 出了新的一版，接过来的就用完了 */
  const done = withVersion(film, assembleScript(film.book, film.ideas, keep));
  assert.equal(done.carried, undefined);
  assert.deepEqual(done.versions[0].script.segments.map(({ by }) => by), ['ai', 'local', 'ai', 'ai', 'ai']);
});

test('没变的段又说了新的话：接过来的剧本不用了，照新说的写', () => {
  const { film } = carryOver(byAi(newProject(bookOf(TEXTS), '喵喵')), bookOf(swap(TEXTS, 1, '阿球睡着了。')), '喵喵');
  const said = withIdea(film, 'seg3', ['阿球挥挥手']);
  assert.deepEqual(unchangedOf(said).map(({ segmentId }) => segmentId), ['seg1', 'seg4', 'seg5']);
});

test('故事变了的段：照新写的字演，学生以前说的话收在一边，点一下能要回来', () => {
  const first = bookOf(TEXTS);
  const [, two, three] = first.segments;
  let old = newProject(first, '喵喵');
  old = withIdea(old, 'seg2', ['阿球先跳一下', '慢一点']); // 自己说的
  old = withIdea(old, 'seg3', [three.defaultIdea, '镜头拉远']); // 在小蓝准备的上面改的
  const next = bookOf(['团团跳了起来。', '阿球睡着了。', '团团走开了。', '下起了小雨，团团叹气。', '团团看着星星。']);
  const { film, changed } = carryOver(old, next, '喵喵');
  assert.deepEqual(changed, [2, 3]);
  assert.deepEqual(film.ideas, {}, '照着旧话演，新写的字就看不到了');
  assert.deepEqual(film.aside, { seg2: { words: ['阿球先跳一下', '慢一点'] }, seg3: { words: ['镜头拉远'], onto: true } });
  assert.notEqual(next.segments[1].defaultIdea, two.defaultIdea);

  /* 要回来：自己说的照旧，在小蓝准备的上面改的，接在新准备的后面 */
  const back = takeBack(takeBack(film, 'seg2'), 'seg3');
  assert.deepEqual(back.ideas, { seg2: ['阿球先跳一下', '慢一点'], seg3: [next.segments[2].defaultIdea, '镜头拉远'] });
  assert.equal(takeBack(film, 'seg1'), film, '没有收起来的话，什么都不变');
});

test('收在一边的话：再改一次书也还在，名字跟着改；又说了新的，就收新的', () => {
  const texts = (second) => ['团团跳了起来。', second, '团团和阿球坐下。', '下起了小雨，团团叹气。', '团团看着星星。'];
  const old = withIdea(newProject(bookOf(texts('阿球挖了一个坑。')), '喵喵'), 'seg2', ['阿球先跳一下']);
  const { film } = carryOver(old, bookOf(texts('阿球睡着了。')), '喵喵');
  assert.deepEqual(film.aside.seg2.words, ['阿球先跳一下']);

  /* 只改了标点、改了名字，故事没变：现在说的话照旧算数，收起来的也留着 */
  const again = carryOver(film, bookOf(texts('小刺睡着了！').map((text) => text.replaceAll('阿球', '小刺')), { names: ['团团', '小刺'] }), '喵喵').film;
  assert.deepEqual(again.aside.seg2.words, ['小刺先跳一下']);
  const said = carryOver(withIdea(film, 'seg2', ['阿球打呼噜']), bookOf(texts('阿球睡着了！')), '喵喵').film;
  assert.deepEqual(said.ideas.seg2, ['阿球打呼噜'], '标点不算改故事');

  const third = carryOver(withIdea(film, 'seg2', ['阿球打呼噜']), bookOf(texts('阿球醒了过来。')), '喵喵').film;
  assert.equal(third.ideas.seg2, undefined);
  assert.deepEqual(third.aside.seg2.words, ['阿球打呼噜']);
});

test('给角色改了名字：说过的话里跟着改，自己画的演员接着用', () => {
  let old = withIdea(newProject(bookOf(TEXTS), '喵喵'), 'seg2', ['阿球跑到团团身边']);
  old = withOwn(old, { c1: { uri: 'data:,rabbit', ratio: 1, faces: 'right' }, c2: { uri: 'data:,hedgehog', ratio: 1, faces: 'right' } });
  const { film } = carryOver(old, bookOf(TEXTS.map((text) => text.replaceAll('阿球', '小刺')), { names: ['团团', '小刺'] }), '喵喵');
  assert.deepEqual(film.ideas.seg2, ['小刺跑到团团身边']);
  assert.deepEqual(Object.keys(film.book.own), ['c1', 'c2']);

  /* 换了一个角色，不是改名：他的画不能安到别人头上 */
  const { film: other } = carryOver(old, bookOf(TEXTS, { names: ['阿球', '团团'] }), '喵喵');
  assert.equal(other.book.own, undefined);
});

test('插画书：没变的画，剪好的角色照搬；重画的那一页重新剪', () => {
  const images = TEXTS.map((_, index) => `data:,page${index}`);
  const actor = { id: 'c1', name: '团团', kind: 'character', aliases: [], hang: false, z: 10, faces: 'front', flat: true, box: [200, 400, 180, 300], foot: [290, 692], img: 'data:,cut' };
  const guest = { ...actor, id: 'x1', name: '气球', kind: 'prop' };
  let old = withCut(newProject(bookOf(TEXTS, { images }), '喵喵'), 'seg1', { bg: 'data:,bg', actors: [actor, guest] });
  old = withCut(old, 'seg2', { bg: 'data:,bg', actors: [actor] });
  old = withIdea({ ...old, looked: ['seg4', 'seg5'] }, 'seg2', ['阿球跳一下']);
  const { film, changed } = carryOver(old, bookOf(TEXTS, { images: swap(swap(images, 1, 'data:,new'), 4, 'data:,new5') }), '喵喵');
  assert.deepEqual(changed, [2, 5], '请上台的气球只在旧的演员表里，不算变');
  assert.deepEqual(film.ideas, { seg2: ['阿球跳一下'] }, '只换了画，故事没变：说过的话照旧算数');
  assert.deepEqual(film.book.segments.map(({ cut }) => cut?.actors.length ?? 0), [2, 0, 0, 0, 0]);
  assert.ok(film.book.segments[0].cast.some(({ name }) => name === '气球'));
  assert.deepEqual(film.looked, ['seg4']);
});

test('插画书只改了字：画没换，剪好的角色就留着，准备的演法照他们能演的来；整张贴回去的也不再剪', () => {
  const images = TEXTS.map((_, index) => `data:,page${index}`);
  const actor = (id, name) => ({ id, name, kind: 'character', aliases: [], hang: false, z: 10, faces: 'front', flat: true, box: [200, 400, 180, 300], foot: [290, 692], img: 'data:,cut' });
  const cutOf = (...actors) => ({ bg: 'data:,bg', auto: true, actors });
  let old = withCut(newProject(bookOf(TEXTS, { images }), '喵喵'), 'seg1', cutOf(actor('c1', '团团'), actor('c2', '阿球')));
  old = withCut(old, 'seg2', cutOf(actor('c2', '阿球'), { ...actor('x1', '气球'), kind: 'prop' }));
  old = withCut(old, 'seg3');
  old = { ...old, looked: ['seg4'] };
  old = withIdea(old, 'seg1', [old.book.segments[0].defaultIdea, '慢一点']);

  const next = bookOf(['阿球跳了起来，团团挥挥手。', '团团睡着了。阿球挖了一个坑。', '团团和阿球跑了起来。', '团团叹气。', '团团看着星星。'], { images });
  const { film, changed } = carryOver(byAi(old), next, '喵喵');
  assert.deepEqual(changed, [1, 2, 3, 4]);
  const [one, two, three] = film.book.segments;
  assert.deepEqual([one, two].map(({ cut }) => cut.actors.map(({ name }) => name)), [['团团', '阿球'], ['阿球', '气球']]);
  assert.equal(one.sourceText, '阿球跳了起来，团团挥挥手。');
  assert.match(one.defaultIdea, /阿球[^，]*跳|阿球跳/);
  assert.ok(two.defaultIdea.includes('阿球') && !two.defaultIdea.includes('团团'), `团团在这幅画里没剪出来，不请他演：${two.defaultIdea}`);
  assert.ok(two.cast.some(({ name }) => name === '气球'));
  assert.equal(three.whole, true);
  assert.deepEqual(film.looked, ['seg4']);
  assert.equal(film.ideas.seg1, undefined);
  assert.deepEqual(takeBack(film, 'seg1').ideas.seg1, [one.defaultIdea, '慢一点'], '准备的演法换成新的，学生自己说的接在后面');
  assert.deepEqual(unchangedOf(film).map(({ segmentId }) => segmentId), ['seg5'], '剧本只有没变的那一段能照搬');
});

test('插画书给角色改了名字：剪好的那几片跟着改名', () => {
  const images = TEXTS.map((_, index) => `data:,page${index}`);
  const actor = { id: 'c2', name: '阿球', kind: 'character', aliases: [], hang: false, z: 10, faces: 'front', flat: true, box: [200, 400, 180, 300], foot: [290, 692], img: 'data:,cut' };
  const old = withCut(newProject(bookOf(TEXTS, { images }), '喵喵'), 'seg2', { bg: 'data:,bg', auto: true, actors: [actor] });
  const { film } = carryOver(old, bookOf(TEXTS.map((text) => text.replaceAll('阿球', '小刺')), { images, names: ['团团', '小刺'] }), '喵喵');
  assert.deepEqual(film.book.segments[1].cut.actors.map(({ name }) => name), ['小刺']);
  assert.ok(film.book.segments[1].defaultIdea.includes('小刺'));
});

test('以前拍的片子，认人的规矩和现在不一样：书没改就不算改，演员表照旧；书里真换了人，才算改', () => {
  const old = bookOf(TEXTS), now = bookOf(TEXTS), other = { id: 'c3', name: '奶奶', kind: 'character', aliases: [] };
  now.segments[1].cast = [...now.segments[1].cast, other];
  assert.deepEqual(changedIn(old, now), [], '现在多认出一个人来，不是书改了');
  assert.equal(carryOver(newProject(old, '喵喵'), now, '喵喵').film.book.segments[1].cast.length, 2, '剧本是照着旧的演员表写的');
  now.segments[1].visualText = '草地上，奶奶来了';
  assert.deepEqual(changedIn(old, now), [2], '画面描述也换了，又多了一个人：这一段要重新拍');
});

test('字和画都没变就不算改；只换了画面描述，布景跟着换', () => {
  const first = bookOf(TEXTS);
  assert.deepEqual(changedIn(first, bookOf(TEXTS, { title: '新名字' })), []);
  const next = bookOf(swap(TEXTS, 0, '团团睡着了。'));
  next.segments[2].visualText = '海边';
  const { film, changed } = carryOver(newProject(first, '喵喵'), next, '喵喵');
  assert.deepEqual(changed, [1]);
  assert.equal(film.book.segments[2].visualText, '海边');
  assert.equal(film.carried, undefined);
});
