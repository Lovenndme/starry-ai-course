import test from 'node:test';
import assert from 'node:assert/strict';
import { cutPage, pressShape, readPage, sampleOf, seekPerson, sheetOf, shyOf, squareOf } from '../src/lib/animation/autocut.ts';
import { TINTS, castFigures, fits, leftover, tintOfHex, wishesOf } from '../src/lib/animation/casting.ts';
import { SPOT_SIDE, TOUCH_SIDE } from '../src/lib/animation/nets.ts';
import { GRID, findFigures, hueMap, palette } from '../src/lib/animation/spotter.ts';

/** 自动剪：找得到人、认得对人、剪得到位。两张小网是假的（谁显眼、点到谁，由下面的画说了算），真的那两张在 film-nets 里考。 */

const [WIDTH, HEIGHT] = [640, 480];
const ORANGE = [240, 130, 30];
const WHITE = [245, 245, 245];
const BLUE = [60, 110, 220];
const GREEN = [150, 200, 120];

const disc = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) < r;
const box = (left, top, right, bottom) => (x, y) => x >= left && x < right && y >= top && y < bottom;

/** 狐狸：橙色，肚皮是白的。小猫：白色，穿蓝背心。都按原画的像素说位置 */
const fox = (x, y, r = 70) => ({ inside: disc(x, y, r), color: (u, v) => (Math.hypot(u - x, v - y - r * 0.4) < r * 0.4 ? WHITE : ORANGE), shine: 1 });
const cat = (x, y, r = 60) => ({ inside: disc(x, y, r), color: (u, v) => (v > y + r * 0.2 ? BLUE : WHITE), shine: 1 });

function paint(things) {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const thing = things.find(({ inside }) => inside(x + 0.5, y + 0.5));
      data.set([...(thing ? thing.color(x, y) : GREEN), 255], (y * WIDTH + x) * 4);
    }
  }
  return { data, width: WIDTH, height: HEIGHT };
}

/** 画摆进正方形里算：0～1 的位置乘上长的那条边，就是原画的像素 */
const LONG = Math.max(WIDTH, HEIGHT);
const everywhere = (side, value) => Float32Array.from({ length: side * side }, (_, i) => value((((i % side) + 0.5) / side) * LONG, ((Math.floor(i / side) + 0.5) / side) * LONG));

/** parts：长在他身上、小网拿不准的几块。body(第几次点到他) 是点到身子时给这一块几分把握，点到这一块自己就看得一清二楚（alone 是 false 的，点了也看不清） */
function eyesOn(things) {
  const asked = [];
  const under = ([x, y]) => things.find(({ inside }) => inside(x * LONG, y * LONG));
  const times = new Map();
  return {
    asked,
    *spot(rgba) {
      assert.equal(rgba.length, SPOT_SIDE * SPOT_SIDE * 4);
      return everywhere(SPOT_SIDE, (x, y) => things.find(({ inside }) => inside(x, y))?.shine ?? 0);
    },
    *touch(rgba, taps) {
      assert.equal(rgba.length, TOUCH_SIDE * TOUCH_SIDE * 4);
      asked.push(taps);
      const hit = taps.map(under).filter(Boolean);
      for (const thing of hit) times.set(thing, (times.get(thing) ?? 0) + 1);
      yield;
      return everywhere(TOUCH_SIDE, (x, y) => Math.max(0, ...hit.map((thing) => {
        const part = thing.parts?.find(({ inside }) => inside(x, y));
        if (part) return part.body(times.get(thing));
        if (thing.of) return thing.inside(x, y) && thing.alone !== false ? 1 : 0;
        return thing.inside(x, y) ? 1 : 0;
      })));
    },
  };
}

const finish = (work) => {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
};
const look = (things, want = 3) => {
  const eyes = eyesOn(things);
  return { eyes, page: finish(readPage(eyes, paint(things), want)) };
};
/** 原画上的这一点，是第几个角色 */
const whoAt = (page, x, y) => page.figures.findIndex(({ mask }) => mask[Math.floor((y / LONG) * GRID) * GRID + Math.floor((x / LONG) * GRID)] > 127);
/** 剪下来的这一片，盖没盖住原画上的这一点 */
const covers = ({ piece }, x, y) => x >= piece.x && y >= piece.y && x < piece.x + piece.width && y < piece.y + piece.height && piece.data[((y - piece.y) * piece.width + x - piece.x) * 4 + 3] > 127;
const about = (value, wanted, slack) => assert.ok(Math.abs(value - wanted) <= slack, `${value} 和 ${wanted} 差太多`);

const FOX = { id: 'fox', wishes: wishesOf({ kind: 'fox', hue: '#f0821e', items: [] }) };
const CAT = { id: 'cat', wishes: wishesOf({ kind: 'cat', hue: '#f5f5f5', items: [{ id: 'shirt', hue: '#3c6edc' }] }) };

test('画不是正方形也不变形：比例照旧，空出来的地方接着边上的颜色', () => {
  const small = squareOf(paint([fox(320, 240)]), 64);
  const at = (x, y) => [...small.slice((y * 64 + x) * 4, (y * 64 + x) * 4 + 3)];
  assert.deepEqual(at(32, 20), ORANGE);
  assert.deepEqual(at(2, 2), GREEN);
  assert.deepEqual(at(32, 60), GREEN, '原画只到第 48 行，下面接着最后一行的颜色');
});

test('一页里有两个角色：各剪一片，位置和大小都对得上原画', () => {
  const { eyes, page } = look([fox(180, 260), cat(450, 280)]);
  assert.equal(page.figures.length, 2);
  const [one, two] = [whoAt(page, 180, 260), whoAt(page, 450, 280)];
  assert.ok(one >= 0 && two >= 0 && one !== two);

  const pieces = finish(cutPage(eyes, page, [{ k: one }, { k: two }]));
  assert.deepEqual(pieces.map(({ k }) => k).sort(), [0, 1]);
  const { piece } = pieces.find(({ k }) => k === one);
  about(piece.x, 110, 4);
  about(piece.y, 190, 4);
  about(piece.width, 140, 8);
  about(piece.height, 140, 8);
  const middle = (Math.floor(piece.height / 2) * piece.width + Math.floor(piece.width / 2)) * 4;
  assert.equal(piece.data[middle + 3], 255, '身子中间是实的');
  assert.equal(piece.data[3], 0, '角上是空的');
});

test('前面的角色剪走了，后面那个就没有重叠的那一块', () => {
  const [front, back] = [fox(260, 260), cat(350, 260)];
  const { eyes, page } = look([front, back]);
  const pieces = finish(cutPage(eyes, page, page.figures.map((_, k) => ({ k }))));
  assert.equal(pieces.length, 2);
  for (let x = 200; x < 400; x += 10) assert.ok(pieces.filter((item) => covers(item, x, 260)).length < 2, `${x} 被剪了两次`);
});

test('东一块西一块的、占了大半张画的，不当成角色', () => {
  const comb = { inside: (x, y) => x > 60 && x < 580 && y > 60 && y < 420 && x % 24 < 12, color: () => ORANGE, shine: 1 };
  assert.deepEqual(look([comb]).page.figures, []);
  const wall = { inside: box(0, 0, 640, 440), color: () => ORANGE, shine: 1 };
  assert.deepEqual(look([wall]).page.figures, []);
});

test('点的次数有数：一页最多二十来下，同一个地方不点第二遍', () => {
  const { eyes } = look([fox(180, 260), cat(450, 280)]);
  assert.ok(eyes.asked.length <= 24, `点了 ${eyes.asked.length} 下`);
  assert.equal(new Set(eyes.asked.map(String)).size, eyes.asked.length);
});

test('书里写的颜色和画上的对得上：橙狐狸、白猫蓝背心，谁也不会认成谁', () => {
  const { page } = look([fox(180, 260), cat(450, 280)]);
  const [a, b] = [sampleOf(page, page.figures[whoAt(page, 180, 260)]), sampleOf(page, page.figures[whoAt(page, 450, 280)])];
  assert.ok(fits(a.tints, FOX.wishes) > 0.8 && fits(b.tints, CAT.wishes) > 0.8);
  assert.ok(fits(a.tints, FOX.wishes) > fits(b.tints, FOX.wishes) + 0.3);
  assert.ok(fits(b.tints, CAT.wishes) > fits(a.tints, CAT.wishes) + 0.3);
  assert.equal(TINTS[tintOfHex('#f0821e')], 'orange');
  assert.equal(TINTS[tintOfHex('#f5f5f5')], 'white');
});

/** 几页合起来认人，用真找出来的样子 */
const leafOf = (cast, things) => {
  const { page } = look(things);
  return { cast, page, figures: page.figures.map((figure) => sampleOf(page, figure)) };
};

test('故事用「我」来讲，文字里没提主角，主角照样认得出来', () => {
  const leaves = [leafOf(['fox', 'cat'], [fox(180, 260), cat(450, 280)]), leafOf(['cat'], [cat(160, 280), fox(430, 250)]), leafOf(['cat'], [fox(320, 260)])];
  const names = castFigures(leaves, [FOX, CAT]);
  assert.equal(names[1][whoAt(leaves[1].page, 430, 250)], 'fox');
  assert.equal(names[1][whoAt(leaves[1].page, 160, 280)], 'cat');
  assert.deepEqual(names[2], ['fox'], '文字里只有猫，画上只有狐狸：不能把狐狸认成猫');
});

test('谁都不像的东西不硬认，一个人在一页里也不会出现两次', () => {
  const ball = { inside: disc(320, 120, 50), color: () => [150, 40, 190], shine: 1 };
  const leaves = [leafOf(['fox', 'cat'], [fox(160, 300), fox(480, 300), ball])];
  const [names] = castFigures(leaves, [FOX, CAT]);
  assert.equal(names[whoAt(leaves[0].page, 320, 120)], null);
  assert.equal(names.filter((name) => name === 'fox').length, 1);
});

test('不显眼的角色，照着颜色再找一遍；这一页真没有他，就说没有', () => {
  const shyCat = { ...cat(500, 300, 45), shine: 0.05 };
  const things = [fox(180, 260), shyCat];
  const { eyes, page } = look(things);
  assert.equal(whoAt(page, 500, 300), -1, '头一遍没看见');
  const kin = [sampleOf(...(({ page: other }) => [other, other.figures[whoAt(other, 450, 280)]])(look([cat(450, 280)]))).hues];
  assert.equal(finish(seekPerson(eyes, page, [0], CAT, kin)), true);
  assert.equal(whoAt(page, 500, 300), page.figures.length - 1, '找到的排在最后');

  const alone = look([fox(180, 260)]);
  assert.equal(finish(seekPerson(alone.eyes, alone.page, [0], CAT, kin)), false);
  assert.equal(alone.page.figures.length, 1);
});

test('灯光把白猫染黄了：文字里写了他，又只剩这一片，用排除法认出来', () => {
  const lit = { ...cat(450, 280, 75), color: (_, v) => (v > 292 ? [96, 110, 150] : [250, 205, 150]) };
  const leaf = leafOf(['fox', 'cat'], [fox(180, 260), lit]);
  const at = whoAt(leaf.page, 450, 280);
  const names = leaf.figures.map((_, k) => (k === at ? null : 'fox'));
  assert.equal(leftover(leaf.figures, names, CAT, []), at);
  assert.equal(leftover(leaf.figures, leaf.figures.map(() => 'fox'), CAT, []), -1, '都有主了，就不抢');
  const small = leaf.figures.map((figure) => ({ ...figure, area: 0.01 }));
  assert.equal(leftover(small, names, CAT, []), -1, '太小的一片不敢认');
});

/* ───────────── 剪漏的补回来 ───────────── */

const WING = [170, 225, 240];
const RED = [205, 40, 60];
/** 狐狸身上多出来的一块：排在他前面，画的时候盖住他；点到这一块，就只看见这一块 */
const withPart = (animal, part) => {
  const piece = { shine: 0, ...part, of: animal };
  return [{ ...animal, inside: (x, y) => animal.inside(x, y) && !part.inside(x, y), parts: [piece] }, piece];
};
/** 狐狸在别的页里的颜色：身上总有一对浅蓝的翅膀 */
const winged = [0, 1, 2].map(() => {
  const { page } = look([fox(320, 240)]);
  const own = sampleOf(page, page.figures[0]).hues;
  const wing = palette(hueMap(new Uint8ClampedArray([...WING, 255])), () => true);
  return own.map((v, h) => v * 0.8 + wing[h] * 0.2);
});
/** 只剪狐狸，看看剪到了哪儿 */
const cutFox = (things, kin = winged) => {
  const { eyes, page } = look(things);
  const k = whoAt(page, 255, 290);
  const [clip] = finish(cutPage(eyes, page, [{ k, kin }]));
  return { eyes, page, clip };
};

test('脸上有一块小网吃不准：是他身上的就补上，多大都补；它认定了不是他的，才是透出来的景', () => {
  const cheek = (sure) => withPart(fox(300, 260), { inside: disc(300, 260, 18), color: () => [240, 150, 110], body: () => sure });
  assert.ok(covers(cutFox(cheek(0.37)).clip, 300, 260), '红脸蛋占了身子的百分之六，也补');
  assert.ok(!covers(cutFox(cheek(0.1)).clip, 300, 260), '胳膊和身子中间透出来的景，留着');
  const pin = withPart(fox(300, 260), { inside: disc(300, 260, 7), color: () => ORANGE, body: () => 0 });
  assert.ok(covers(cutFox(pin).clip, 300, 260), '针眼大的一律补');
});

test('身上的一块被别人占去、别人又没剪，不会留下一个洞', () => {
  const { eyes, page } = look([fox(300, 260)]);
  const { mask } = page.figures[0];
  const spot = disc(300, 260, 18);
  for (let i = 0; i < mask.length; i++) if (spot((((i % GRID) + 0.5) / GRID) * LONG, ((Math.floor(i / GRID) + 0.5) / GRID) * LONG)) mask[i] = 0;
  const [clip] = finish(cutPage(eyes, page, [{ k: 0, kin: winged }]));
  assert.ok(covers(clip, 300, 260));
});

test('尾巴只有一次点出来过，一平均就漏了：接得上、颜色对，补回来；旁边的花不要', () => {
  const beside = (color) => withPart(fox(300, 260), { inside: disc(385, 270, 24), color: () => color, body: (nth) => (nth === 1 ? 1 : 0), alone: false });
  const { clip, page } = cutFox(beside(ORANGE));
  assert.ok(page.figures[0].taps.length > 2, '点了好几下，只有头一下带着尾巴');
  assert.ok(covers(clip, 395, 270), '尾巴补上了');
  assert.ok(clip.lost < 0.02);
  assert.ok(!covers(cutFox(beside([150, 40, 190])).clip, 395, 270), '他身上从来没有紫色');
});

test('翅膀小网拿不准：专门去点一下看清楚，颜色和别的页里一样才补', () => {
  const beside = (color, more) => withPart(fox(300, 260), { inside: disc(385, 240, 26), color: () => color, body: () => 0.25, ...more });
  const { eyes, clip } = cutFox(beside(WING));
  assert.ok(covers(clip, 395, 240), '翅膀补上了');
  assert.ok(eyes.asked.some((taps) => disc(385, 240, 26)(taps[0][0] * LONG, taps[0][1] * LONG)), '点过翅膀');
  assert.ok(clip.lost < 0.02);

  assert.ok(!covers(cutFox(beside(RED)).clip, 395, 240), '红花不是他的');
  const cloud = cutFox(beside(WING, { inside: disc(410, 220, 58) })).clip;
  assert.ok(!covers(cloud, 420, 200), '点出来一大片，快赶上他了，不会是翅膀');
  const unclear = cutFox(beside(WING, { alone: false })).clip;
  assert.ok(!covers(unclear, 395, 240));
  assert.ok(unclear.lost > 0.05 && unclear.lost < 0.2, `点了也看不清：记下来他剪得不全（${unclear.lost}）`);
});

test('颜色一样、又挨着的，要是另有其人，不会并到他身上', () => {
  const ball = { inside: disc(396, 262, 38), color: () => ORANGE, shine: 1 };
  const body = fox(300, 260);
  // 头一下点狐狸，把球也带出来了；球自己是另外找到的一个
  const both = { ...body, parts: [{ inside: (x, y) => ball.inside(x, y) && !body.inside(x, y), body: (nth) => (nth === 1 ? 1 : 0) }] };
  const { page, clip } = cutFox([both, ball]);
  assert.ok(whoAt(page, 405, 260) >= 0 && whoAt(page, 405, 260) !== whoAt(page, 300, 260), '球是单独的一个');
  assert.ok(!covers(clip, 405, 260));
});

test('同一页剪两遍，一模一样', () => {
  const once = () => {
    const things = [...withPart(fox(300, 260), { inside: disc(385, 240, 26), color: () => WING, body: () => 0.25 }), cat(520, 300, 50)];
    const { eyes, page } = look(things);
    return finish(cutPage(eyes, page, page.figures.map((_, k) => ({ k, kin: winged })))).map(({ k, shape, lost }) => [k, lost, shape.x, shape.y, shape.w, [...shape.mask]]);
  };
  assert.deepEqual(once(), once());
});

test('补背景时不许照抄的，正好是还留在画上的显眼东西', () => {
  const apple = { inside: disc(560, 90, 36), color: () => [200, 30, 40], shine: 0.9 };
  const { page } = look([fox(180, 260), cat(420, 280), apple]);
  const shy = shyOf(page, [whoAt(page, 180, 260)]);
  assert.equal(shy.length, WIDTH * HEIGHT);
  const at = (x, y) => shy[y * WIDTH + x];
  assert.equal(at(180, 260), 0, '剪走的不算');
  assert.equal(at(420, 280), 1, '没剪的小猫');
  assert.equal(at(560, 90), 1, '苹果');
  assert.equal(at(40, 40), 0, '草地随便用');
});

test('学生点一下：剪下手指底下的那一个；已经剪走的不再要；点空了就是没有', () => {
  const things = [fox(180, 260), cat(450, 280)];
  const eyes = eyesOn(things);
  const sheet = sheetOf(paint(things));
  const shape = finish(pressShape(eyes, sheet, [[450, 280]]));
  about(shape.x, 390, 5);
  about(shape.y, 220, 5);
  about(shape.w / shape.scale, 120, 10);

  const gone = new Uint8Array(WIDTH * HEIGHT);
  for (let y = 0; y < HEIGHT; y++) gone.fill(1, y * WIDTH + 450, (y + 1) * WIDTH);
  const half = finish(pressShape(eyes, sheet, [[430, 280]], gone));
  about(half.w / half.scale, 60, 10);
  assert.equal(finish(pressShape(eyes, sheet, [[30, 30]])), null);
});

test('学生点一下，点到什么就是什么：吃不准的红脸蛋照样补上，吃不准的翅膀不替他多剪', () => {
  const [body, wing] = withPart(fox(300, 260), { inside: disc(385, 240, 26), color: () => WING, body: () => 0.25 });
  const cheek = { inside: disc(300, 260, 18), body: () => 0.37 };
  const things = [{ ...body, parts: [...body.parts, cheek] }, wing];
  const eyes = eyesOn(things);
  const shape = finish(pressShape(eyes, sheetOf(paint(things)), [[270, 300]]));
  assert.equal(eyes.asked.length, 1);
  const at = (x, y) => shape.mask[Math.floor((y - shape.y) * shape.scale) * shape.w + Math.floor((x - shape.x) * shape.scale)];
  assert.equal(at(300, 260), 255);
  assert.ok((at(395, 240) ?? 0) < 127);
});

test('一点都不显眼的画，也会到中间试着点几下', () => {
  const plain = Float32Array.from({ length: GRID * GRID }, () => 0);
  const work = findFigures({ salience: plain, hues: hueMap(new Uint8ClampedArray(GRID * GRID * 4)) }, 3);
  const asked = [];
  let step = work.next();
  while (!step.done) {
    asked.push(step.value);
    step = work.next(new Uint8Array(GRID * GRID));
  }
  assert.ok(asked.length >= 3);
  assert.deepEqual(step.value, []);
});
