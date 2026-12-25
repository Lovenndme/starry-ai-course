import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { assembleScript, creditsOf, filmOf, inventIdea } from '../src/lib/animation/books.ts';
import { buildFilmPage } from '../src/lib/animation/exportFilm.ts';
import { newProject, withCut, withLooked, withOwn, withVersion } from '../src/lib/animation/project.ts';
import { distanceTo, fillHole, followLoop, holesOf, inSteps, liftPiece, outline, traceLoop } from '../src/lib/animation/scissors.ts';

/** 剪纸台：随手圈一圈也剪得准，剪走以后的洞补得像没剪过，原画一个点都不改。 */

const noise = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

/** 上面是天、下面是草地，都带一点纸纹；things 从后往前画：[是不是在里面(x, y), 颜色] */
function paint(width, height, things) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = things.findLast(([inside]) => inside(x, y))?.[1] ?? (y < height * 0.55 ? [170, 214, 240] : [118, 176, 92]);
      const grain = (noise(y * width + x) - 0.5) * 22;
      data.set([...color.map((v) => v + grain), 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}
const disc = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) < r;
const circle = (cx, cy, r, points = 40) => Array.from({ length: points }, (_, i) => [cx + r * Math.cos((i * 2 * Math.PI) / points), cy + r * Math.sin((i * 2 * Math.PI) / points)]);
const finish = (work) => inSteps(work, 1000);

/** 剪下来的那一片盖住了哪些点（白纸边不算） */
const covered = (piece, { width, height }) => holesOf([piece], width, height);
function overlap(mask, inside, { width, height }) {
  let both = 0;
  let any = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const a = mask[y * width + x] === 1, b = inside(x, y); both += Number(a && b); any += Number(a || b); }
  return both / any;
}

const body = disc(150, 130, 42);
const hat = (x, y) => x > 122 && x < 178 && y > 68 && y < 96;
const bear = (x, y) => body(x, y) || hat(x, y);
const meadow = paint(320, 240, [[body, [214, 120, 60]], [hat, [60, 80, 190]]]);

test('随手画一圈，松一点紧一点，都沿着角色的边剪下来', async () => {
  for (const [label, loop] of [['松松的', circle(150, 122, 82)], ['画歪了的', circle(158, 128, 76)]]) {
    const piece = liftPiece(meadow, await finish(traceLoop(meadow, loop)), 3);
    const same = overlap(covered(piece, meadow), bear, meadow);
    assert.ok(same > 0.93, `${label}一圈只对上了 ${(same * 100).toFixed(0)}%`);
  }
});

test('剪下来的是原画里的样子，外面一圈白纸边，脚底量得准；原画没有动过', async () => {
  const before = meadow.data.slice();
  const piece = liftPiece(meadow, await finish(traceLoop(meadow, circle(150, 122, 82))), 4);
  const at = (x, y) => [...piece.data.subarray(((y - piece.y) * piece.width + x - piece.x) * 4, ((y - piece.y) * piece.width + x - piece.x) * 4 + 4)];
  assert.deepEqual(at(150, 130), [...meadow.data.subarray((130 * 320 + 150) * 4, (130 * 320 + 150) * 4 + 4)]);
  const left = Array.from({ length: 30 }, (_, i) => at(piece.x + i, 130));
  assert.equal(left[0][3], 0, '最外面是空的');
  assert.ok(left.some(([r, g, b, a]) => r === 255 && g === 255 && b === 255 && a === 255), '有一圈白边');
  assert.ok(Math.abs(piece.foot[0] - 150) < 4 && Math.abs(piece.foot[1] - 172) < 4, piece.foot.join());
  assert.deepEqual(meadow.data, before);
});

test('前面的先剪走，再剪后面的，不会把前面那个的颜色带走', async () => {
  const front = disc(190, 150, 34);
  const scene = paint(320, 240, [[body, [214, 120, 60]], [front, [250, 240, 235]]]);
  const first = covered(liftPiece(scene, await finish(traceLoop(scene, circle(192, 150, 50))), 3), scene);
  assert.ok(overlap(first, front, scene) > 0.9);
  const second = covered(liftPiece(scene, await finish(traceLoop(scene, circle(150, 130, 62), first)), 3, first), scene);
  assert.ok(second.every((v, i) => !(v && first[i])), '剪走的地方不能再剪一次');
  assert.ok(overlap(second, (x, y) => body(x, y) && !first[y * 320 + x], scene) > 0.9);
});

test('照画的线剪，就一点不改；圈里什么都没有，就说没剪到', async () => {
  const loop = circle(100, 100, 50);
  assert.ok(overlap(covered(liftPiece(meadow, followLoop(loop), 3), meadow), disc(100, 100, 50), meadow) > 0.97);
  assert.equal(liftPiece(meadow, followLoop(loop), 3, new Uint8Array(320 * 240).fill(1)), null);
});

test('剪走的地方用旁边的画补：天补天，草地补草地，洞外面一个点都不改', async () => {
  const hole = Uint8Array.from({ length: 320 * 240 }, (_, i) => (bear(i % 320, Math.floor(i / 320)) ? 1 : 0));
  const wide = Uint8Array.from(distanceTo(hole.map((v) => 1 - v), 320, 240), (d) => (d < 4 ? 1 : 0));
  const filled = await finish(fillHole(meadow, wide));
  for (let i = 0; i < wide.length; i++) {
    const [r, g, b] = filled.subarray(i * 4, i * 4 + 3);
    if (!wide[i]) assert.deepEqual([r, g, b], [...meadow.data.subarray(i * 4, i * 4 + 3)]);
    else assert.ok(b < 215 || r < 200, '没有补出角色的颜色');
  }
  const color = (x, y) => filled.subarray((y * 320 + x) * 4, (y * 320 + x) * 4 + 3);
  assert.ok(color(150, 80)[2] > 200, '帽子后面是天');
  assert.ok(color(150, 160)[1] > color(150, 160)[2] + 40, '身子下面是草地');
  assert.deepEqual(filled, await finish(fillHole(meadow, wide)), '同一张画每次补得一样');
});

test('自己画的角色：沿最外面的线剪，里面没涂色、线没画拢都算身体', () => {
  const [w, h] = [300, 300];
  const ink = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  for (let k = 0; k < 2000; k++) { // 一个没画拢的圈
    const angle = 0.12 + (k / 2000) * (Math.PI * 2 - 0.12);
    for (let u = -3; u <= 3; u++) for (let v = -3; v <= 3; v++) ink.data.set([40, 40, 60, 255], (Math.round(150 + 80 * Math.sin(angle) + v) * w + Math.round(150 + 80 * Math.cos(angle) + u)) * 4);
  }
  const shape = outline(ink);
  const paper = { data: new Uint8ClampedArray(w * h * 4).fill(250), width: w, height: h };
  assert.ok(overlap(covered(liftPiece(paper, shape, 4), ink), disc(150, 150, 83), ink) > 0.94);
  assert.equal(outline({ ...ink, data: new Uint8ClampedArray(w * h * 4) }), null, '白纸一张');
});

/* ---------- 剪好的角色上场 ---------- */

/** 引擎和纸偶照浏览器的顺序读进来；画笔是假的，只看谁站在哪、怎么动 */
const box = vm.createContext({ console });
box.self = box;
const pen = () => new Proxy({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), canvas: { width: 4, height: 4 } }, { get: (own, key) => (key in own ? own[key] : () => pen()), set: (own, key, value) => ((own[key] = value), true) });
box.document = { createElement: () => ({ width: 0, height: 0, getContext: pen }) };
for (const name of ['starry-stage', 'starry-sound', 'starry-puppets']) vm.runInContext(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'courseware', 'shared', `${name}.js`), 'utf8'), box);
globalThis.window = box;

const segment = (order, more) => ({
  segmentId: `s${order}`, order, title: `第 ${order} 幕`, pageNumbers: [order], approxSec: 6, sourceText: '小熊看见了小兔。', hint: '',
  cast: [{ id: 'c1', name: '小熊', kind: 'character', aliases: [] }, { id: 'c2', name: '小兔', kind: 'character', aliases: [] }],
  defaultIdea: '小熊跳一下，小兔跳一下', ...more,
});
const book = (art, more) => ({
  id: 'b', sourceArtifactId: 'b', version: 1, title: '我的书', author: '小作者', styleLabel: '', pageCount: 2, synopsis: '', art,
  characters: [{ name: '小熊', role: '', appearance: '棕色的小熊', outfit: '' }, { name: '小兔', role: '', appearance: '白色的兔子', outfit: '' }],
  segments: [segment(1, more), segment(2, more)],
});
const drawn = { image: { uri: 'data:image/png;base64,ORIGINAL', ratio: 0.75 } };
const bearCut = { id: 'c1', name: '小熊', kind: 'character', aliases: [], hang: false, z: 10, faces: 'front', flat: true, box: [200, 400, 180, 300], foot: [290, 692], img: 'data:image/webp;base64,BEAR', shape: { x: 0, y: 0, scale: 1, w: 1, h: 1, mask: new Uint8ClampedArray([255]) } };
const moving = (shot, id) => Math.max(...Array.from({ length: 60 }, (_, i) => box.StarryStage.poseAt(shot, id, i / 10).lift)) > 20;
const asked = (shot) => [...new Set(shot.page.map((beat) => beat.actor))]; // 画面里没有的角色，动作交给整张画
const shotsOf = (project) => filmOf(project.book, assembleScript(project.book, project.ideas)).shots.map((shot) => box.StarryStage.compileShot(shot, shot.sceneData));

test('故事里提到的小东西才摆上台：「星球」不是球，「灯光」不是灯笼，「小花猫」不是花', () => {
  const things = (text) => box.StarryPuppets.castOf(book('puppet'), `小熊和小兔。${text}`).filter((item) => item.kind === 'thing').map((item) => item.name).join(' ');
  for (const [text, want] of [['他们踢皮球', '球'], ['一个红色的球滚过来', '球'], ['床头有一盏灯', '灯'], ['手里提着一盏灯笼', '灯笼'], ['撑开一把伞', '雨伞'], ['路边开着一朵小花', '花'], ['一本图书', '书']]) assert.equal(things(text), want, text);
  for (const text of ['从泡泡星球飞到地球', '滚了一个大雪球', '一团毛线球', '远处有一点灯光', '降落伞打开了', '一只小花猫', '走进图书馆']) assert.equal(things(text), '', text);
});

test('从插画里剪下来的角色自己演，没剪的还是整张画跟着动；剧本和原画都不变', () => {
  const before = newProject(book('page', drawn), '小导演');
  const after = withCut(before, 's1', { bg: 'data:image/webp;base64,FILLED', actors: [bearCut] });
  assert.deepEqual(assembleScript(after.book, {}), assembleScript(before.book, {}));
  assert.equal(after.book.segments[0].image.uri, 'data:image/png;base64,ORIGINAL');

  const [first, second] = shotsOf(after);
  assert.equal(first.scene.bg, 'data:image/webp;base64,FILLED');
  assert.ok(moving(first, 'c1'), '剪下来的小熊自己跳');
  assert.deepEqual(asked(first), ['c2'], '没剪的小兔，整张画替它跳');
  assert.ok(first.frame.T <= 400 && first.frame.B >= 700, '取景框对着剪下来的角色');
  assert.equal(second.scene.bg, 'data:image/png;base64,ORIGINAL', '别的段不动');
  assert.deepEqual(asked(second), ['c1', 'c2']);

  assert.deepEqual(shotsOf(withCut(after, 's1'))[0].scene, shotsOf(before)[0].scene, '都贴回去，就和没剪过一样');
});

test('方方的插画放进宽银幕要裁掉一截：取景框对着画面中间偏下，不切掉站在那里的角色', () => {
  const [{ frame }] = shotsOf(newProject(book('page', { image: { uri: 'data:,', ratio: 1 } }), '小导演'));
  assert.ok(frame.T < 400 && frame.B > 880, `露出来的是 ${Math.round(frame.T)} 到 ${Math.round(frame.B)}`);
});

test('还有角色粘在画上的时候，没说推近谁就推画面中间，不去追剪下来的那一个', () => {
  const kite = { ...bearCut, id: 'c1', kind: 'flyer', hang: true, box: [600, 40, 120, 120], foot: [660, 160] };
  const { book: cut } = withCut(newProject(book('page', { image: { uri: 'data:,', ratio: 1 } }), '小导演'), 's1', { bg: 'data:,', actors: [kite, { ...bearCut, id: 'c3', box: [200, 600, 180, 300], foot: [290, 892] }] });
  const { sceneData } = filmOf(cut, assembleScript(cut, {})).shots[0];
  const shot = box.StarryStage.compileShot({ seconds: 6, beats: [{ actor: 'c1', action: 'float', start: 0, seconds: 5 }, { actor: 'c2', action: 'jump', start: 1, seconds: 1 }], camera: [{ move: 'push', start: 0, seconds: 3, amount: 'small' }] }, sceneData);
  const { x, y } = box.StarryStage.cameraAt(shot, 5);
  assert.ok(Math.abs(x - shot.frame.x) < 1 && Math.abs(y - shot.frame.y) < 1, `镜头跑到了 ${Math.round(x)}, ${Math.round(y)}`);
});

/* ---------- 布景接宽了的（小蓝自动剪的都是） ---------- */

const square = { image: { uri: 'data:image/png;base64,ORIGINAL', ratio: 1 } };
const wideCut = (...actors) => ({ bg: 'data:image/webp;base64,WIDE', wide: true, actors, auto: true });
const wideShot = (cut, beats = [], camera = []) => {
  const { book: made } = withCut(newProject(book('page', square), '小导演'), 's1', cut);
  const { sceneData } = filmOf(made, assembleScript(made, {})).shots[0];
  return box.StarryStage.compileShot({ seconds: 6, beats, camera }, sceneData);
};
const times = Array.from({ length: 61 }, (_, i) => i / 10);

test('布景接宽了，整张画都在：取景把演员从头到脚框进来，头上留出跳的地方，两边接出来的少露', () => {
  const shot = wideShot(wideCut(bearCut), [{ actor: 'c1', action: 'jump', start: 1, seconds: 1 }], [{ move: 'still', start: 0, seconds: 6 }]);
  const { scene, frame } = shot;
  assert.deepEqual([scene.w, scene.h, scene.bg], [1000, 562.5, 'data:image/webp;base64,WIDE']);
  const [{ box: [x, y, w, h], foot }] = scene.actors;
  assert.deepEqual([x, y, w, h, ...foot], [331.25, 225, 101.25, 168.75, 381.875, 389.25], '原画在正中间，演员跟着换算');
  assert.ok(frame.T < y - h * 0.2 && frame.B > y + h && frame.L < x && frame.R > x + w, '从头到脚都在，头上有空');
  assert.ok(frame.w < 720 && frame.w > 562, `只露一点接出来的两边：${frame.w}`);
  const top = Math.min(...times.map((t) => y - box.StarryStage.poseAt(shot, 'c1', t).lift));
  assert.ok(top < y - h * 0.15 && top > frame.T - 2, '跳得起来，跳到最高头也没切掉');

  const giant = wideShot(wideCut({ ...bearCut, box: [150, 60, 700, 900], foot: [500, 958] })).frame;
  assert.ok(giant.T < 60 * 0.5625 && giant.B > 958 * 0.5625, '大个子也不切头');
});

test('推近一个人，旁边的人也不会只露半张脸', () => {
  const big = { ...bearCut, id: 'c2', name: '小兔', box: [60, 180, 520, 700], foot: [300, 878] };
  const shot = wideShot(wideCut({ ...bearCut, box: [600, 560, 240, 320], foot: [720, 878] }, big), [{ actor: 'c1', action: 'talk', start: 0, seconds: 5 }], [{ move: 'push', target: 'c1', start: 0, seconds: 2 }]);
  const view = box.StarryStage.cameraAt(shot, 4);
  assert.ok(view.w < shot.frame.w * 0.8, '推近了');
  assert.ok(view.y - view.h / 2 < 180 * 0.5625, `小兔的头在 ${180 * 0.5625}，镜头只拍到 ${Math.round(view.y - view.h / 2)}`);
});

test('画边上只画了半截的角色：往外挪到银幕边上，直边藏在外面，镜头也不往那边探；没让他走就在原地演', () => {
  const half = { ...bearCut, box: [0, 300, 300, 560], foot: [160, 858], edge: { left: [380, 800] } };
  const beats = [{ actor: 'c1', action: 'walk', start: 0.4, seconds: 2 }, { actor: 'c1', action: 'cheer', start: 3, seconds: 2 }];
  const shot = wideShot(wideCut(half, { ...bearCut, id: 'c2', name: '小兔', box: [600, 500, 200, 350], foot: [700, 848] }), beats, [{ move: 'follow', target: 'c1', start: 0, seconds: 5 }]);
  const { frame, scene: { actors: [{ box: [x] }] } } = shot;
  assert.ok(x < frame.L && x > frame.L - 8, `直边在 ${x}，银幕的边在 ${frame.L}`);
  for (const t of times) {
    const view = box.StarryStage.cameraAt(shot, t);
    assert.ok(view.x - view.w / 2 > frame.L - 1e-6, `${t} 秒镜头探出去了`);
    assert.deepEqual([...box.StarryStage.poseAt(shot, 'c1', t).at], [0, 0], `${t} 秒离开了画边`);
  }
  const asked = wideShot(wideCut(half), [{ actor: 'c1', action: 'walk', to: 'center', start: 0, seconds: 2 }]);
  assert.ok(box.StarryStage.poseAt(asked, 'c1', 3).at[0] > 100, '说了走到中间，就走到中间');
  const away = wideShot(wideCut(half), [{ actor: 'c1', action: 'exit', start: 0, seconds: 2 }]);
  assert.ok(box.StarryStage.poseAt(away, 'c1', 3).at[0] < -100, '离场从贴着的那一边出去');
});

test('默认演法只让剪下来的角色演；画边上只画了半截的，不叫他走来走去', () => {
  const of = (cut, more) => inventIdea({ ...segment(1, { sourceText: '小兔跳了起来。小熊跑到大树下。' }), cut, ...more }, 5);
  assert.match(of(), /小兔.*小熊/);
  assert.match(of(wideCut(bearCut)), /^小熊跑/);
  assert.doesNotMatch(of(wideCut(bearCut)), /小兔/);
  const half = { ...bearCut, edge: { right: [300, 700] } };
  assert.doesNotMatch(of(wideCut(half)), /小兔|跑|走/);
  assert.match(of(wideCut(half, { ...bearCut, id: 'c2', name: '小兔' }), { sourceText: '天亮了。' }), /^小兔/, '全身都在画里的先演');
});

test('小蓝自动剪好了：没说过话的那一段换上能演的默认演法，说过的话一个字不动；都贴回去就记下来，不再自动剪', () => {
  const rabbit = { ...bearCut, id: 'c2', name: '小兔' };
  const before = newProject(book('page', square), '小导演');
  const [first, second] = withCut(before, 's1', wideCut(rabbit)).book.segments;
  assert.match(first.defaultIdea, /^小兔/);
  assert.match(first.hint, /小兔/);
  assert.equal(second, before.book.segments[1], '别的段原样不动');

  const said = withCut({ ...before, ideas: { s1: ['小熊跑到右边'] } }, 's1', wideCut(rabbit));
  assert.deepEqual([said.ideas, said.book.segments[0].defaultIdea], [{ s1: ['小熊跑到右边'] }, before.book.segments[0].defaultIdea]);
  const filmed = withCut(withVersion(before, assembleScript(before.book, {})), 's1', wideCut(rabbit));
  assert.equal(filmed.book.segments[0].defaultIdea, before.book.segments[0].defaultIdea, '片子已经照原来的演法拍了');

  const back = withCut(withCut(before, 's1', wideCut(rabbit)), 's1').book.segments[0];
  assert.deepEqual([back.whole, 'cut' in back], [true, false]);
  const again = withCut({ ...before, book: { ...before.book, segments: [back, second] } }, 's1', { ...wideCut(rabbit), auto: undefined }).book;
  assert.equal('whole' in again.segments[0], false, '又剪了，就不是整张画了');

  const thanks = (made) => creditsOf(made, '小导演').ending.lines.includes('美术　小导演');
  assert.deepEqual([thanks(withCut(before, 's1', wideCut(rabbit)).book), thanks(again)], [false, true], '自己动手剪的才署名美术');
});

test('小蓝看过、一个角色都没认出来的段记下来：不重复，不算改过，画面也不用重新装', () => {
  const before = newProject(book('page', square), '小导演');
  const after = withLooked(withLooked(before, ['s1']), ['s1', 's2']);
  assert.deepEqual(after.looked, ['s1', 's2']);
  assert.equal(after.book, before.book);
  assert.equal(after.updatedAt, before.updatedAt);
});

test('画里别的东西剪下来，也进这一段的演员表，说得出名字就能演', () => {
  const kite = { ...bearCut, id: 'x1', name: '风筝', kind: 'flyer', hang: true, box: [600, 80, 120, 120], foot: [660, 200] };
  const { book: cut } = withCut(newProject(book('page', drawn), '小导演'), 's1', { bg: 'data:,', actors: [bearCut, kite] });
  assert.deepEqual(cut.segments[0].cast.map((actor) => actor.name), ['小熊', '小兔', '风筝']);
  assert.equal(cut.segments[1].cast.length, 2);
  const script = assembleScript(cut, { s1: ['风筝转一圈'] }).segments[0];
  assert.ok(script.beats.some((beat) => beat.actor === 'x1' && beat.action === 'spin'));
});

test('自己画的演员顶替纸偶：五段一起换，站在原来的地方、一样高，别的角色不变', () => {
  const before = newProject(book('puppet'), '小导演');
  const own = { c1: { uri: 'data:image/webp;base64,MINE', ratio: 1.6, faces: 'right', paper: 'data:image/webp;base64,PAPER' } };
  const after = withOwn(before, own);
  const [was, is] = [before, after].map((project) => shotsOf(project).map((shot) => shot.scene.actors));
  for (const index of [0, 1]) {
    const [old, mine] = [was, is].map((shots) => shots[index].find((actor) => actor.id === 'c1'));
    assert.equal(mine.img, 'data:image/webp;base64,MINE');
    assert.deepEqual([...mine.foot], [...old.foot]);
    assert.ok(Math.abs(mine.box[1] - old.box[1]) < 1 && Math.abs(mine.box[3] / mine.box[2] - 1.6) < 1e-6);
    assert.deepEqual([...is[index].find((actor) => actor.id === 'c2').box], [...was[index].find((actor) => actor.id === 'c2').box]);
  }
  assert.ok(moving(shotsOf(after)[0], 'c1'));
  assert.equal(withOwn(after, {}).book.own, undefined, '换回纸偶');
  assert.deepEqual([before, after].map((project) => creditsOf(project.book, '小导演').ending.lines.includes('美术　小导演')), [false, true]);
});

test('带走的网页里，也是学生剪的、画的演员；剪的形状和画纸不带', () => {
  const data = (project) => {
    const code = buildFilmPage(withVersion(project, assembleScript(project.book, project.ideas)), box.StarryStage, box.StarryModules).match(/var DATA = (.*);/)[1];
    return { code, ...JSON.parse(code) };
  };
  const cut = data(withCut(newProject(book('page', drawn), '小导演'), 's1', { bg: 'data:image/webp;base64,FILLED', actors: [bearCut] }));
  assert.equal(cut.shots[0].sceneData.actors[0].img, bearCut.img);
  assert.doesNotMatch(cut.code, /"shape"|ORIGINAL.*ORIGINAL/);
  const own = data(withOwn(newProject(book('puppet'), '小导演'), { c1: { uri: 'data:image/webp;base64,MINE', ratio: 1.6, faces: 'front', paper: 'data:image/webp;base64,PAPER' } }));
  assert.equal(own.puppets.own.c1.uri, 'data:image/webp;base64,MINE');
  assert.doesNotMatch(own.code, /PAPER/);
});
