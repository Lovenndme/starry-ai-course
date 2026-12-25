import test from 'node:test';
import assert from 'node:assert/strict';
import { awayFrom, dropShape, fillIn, gapBetween, heartOf, holds, joinShapes, leaveOut, sharedSize, sizeOf, tapOnce } from '../src/lib/animation/snips.ts';

/** 剪纸台上点一下：剪下来；漏了的，再点一下补上；多出来的，点一下去掉。这里只管形状怎么变，剪刀是假的。 */

const disc = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) < r;
const box = (left, top, right, bottom) => (x, y) => x >= left && x < right && y >= top && y < bottom;

/** 照着 inside 做一片：从 (x, y) 起，铺 w×h 格，一格有 cell 个像素宽 */
function shape(inside, { x = 0, y = 0, w = 200, h = 120, cell = 2 } = {}) {
  const mask = Uint8ClampedArray.from({ length: w * h }, (_, i) => (inside(x + ((i % w) + 0.5) * cell, y + (Math.floor(i / w) + 0.5) * cell) ? 255 : 0));
  return { x, y, scale: 1 / cell, w, h, mask };
}

const about = (value, wanted, slack = 0.04) => assert.ok(Math.abs(value - wanted) <= wanted * slack, `${value.toFixed(0)} 和 ${wanted.toFixed(0)} 差太多`);
/** 画有这么大 */
const meadow = { width: 400, height: 240 };
const area = (r) => Math.PI * r * r;

/** 画上有一只小熊，尾巴和身子隔着一条细缝；远处还有一个朋友 */
const bear = disc(150, 130, 42);
const tail = disc(208, 140, 14);
const friend = disc(320, 120, 26);

/** 假剪刀：最后点到谁身上，就剪下谁。记下每次点了哪些地方 */
function scissors(things) {
  const asked = [];
  const snip = async (taps) => {
    asked.push(taps);
    const [x, y] = taps.at(-1);
    const found = things.find((inside) => inside(x, y));
    return found ? shape(found) : null;
  };
  return { snip, asked };
}

test('点一下，剪下点到的那一个；点在空的地方，就说没剪到', async () => {
  const { snip } = scissors([bear, tail, friend]);
  const cut = await tapOnce(snip, null, [150, 130], meadow);
  assert.equal(cut.did, 'cut');
  assert.deepEqual(cut.taps, [[150, 130]]);
  about(sizeOf(cut.shape), area(42));
  assert.deepEqual(await tapOnce(snip, null, [20, 20], meadow), { did: 'miss' });
  assert.deepEqual(await tapOnce(snip, cut, [20, 20], meadow), { did: 'miss' }, '手里那一片还在，只是这一下没剪到');
});

test('尾巴漏了，点一下补上：拼成一片，细缝合上，原来那一片一点都没变', async () => {
  const { snip } = scissors([bear, tail, friend]);
  const cut = await tapOnce(snip, null, [150, 130], meadow);
  const more = await tapOnce(snip, cut, [210, 140], meadow);
  assert.equal(more.did, 'add');
  assert.equal(more.whose, 'his', '小小一块挨着他，是他漏掉的');
  assert.deepEqual(more.taps, [[150, 130], [210, 140]]);
  for (const point of [[150, 130], [210, 140], [193, 138]]) assert.ok(holds(more.shape, point), `${point} 该在里面`);
  for (const point of [[150, 60], [230, 140], [320, 120]]) assert.ok(!holds(more.shape, point), `${point} 不该在里面`);
  about(sizeOf(more.shape), area(42) + area(14), 0.05);
  assert.equal(sharedSize(cut.shape, more.shape), sizeOf(cut.shape));
});

test('两片的格子粗细不一样、一片在另一片外面，也拼得准', () => {
  const [coarse, fine] = [shape(bear, { x: 100, y: 80, w: 25, h: 25, cell: 4 }), shape(tail, { x: 191, y: 121, w: 36, h: 36, cell: 1 })];
  for (const joined of [joinShapes(coarse, fine), joinShapes(fine, coarse)]) {
    assert.equal(joined.scale, 1);
    about(sizeOf(joined), area(42) + area(14), 0.06);
    assert.ok(holds(joined, [112, 130]) && holds(joined, [219, 140]));
  }
});

test('隔着一段的是另一个角色，挨着的大个子说不准：单独的那一片一起交回来', async () => {
  const { snip } = scissors([bear, tail, friend]);
  const cut = await tapOnce(snip, null, [150, 130], meadow);
  const far = await tapOnce(snip, cut, [320, 120], meadow);
  assert.equal(far.did, 'add');
  assert.equal(far.whose, 'other');
  about(sizeOf(far.alone), area(26));
  about(gapBetween(cut.shape, far.alone), 102);
  assert.equal(gapBetween(shape(box(0, 0, 40, 40)), shape(box(40, 0, 80, 40))), 0);
  const buddy = disc(216, 130, 25); // 和小熊手拉着手
  assert.equal((await tapOnce(scissors([buddy]).snip, cut, [220, 130], meadow)).whose, 'unsure');
});

test('补错了，再点它一下就去掉：连着的边和碎屑都不留，原来点过的地方也不再算', async () => {
  const cloud = box(180, 20, 260, 128); // 压着小熊右边的一块
  const whole = shape((x, y) => bear(x, y) || cloud(x, y));
  const { snip } = scissors([(x, y) => cloud(x, y) && !box(180, 20, 186, 26)(x, y), bear]); // 剪刀差一个角没剪到
  const less = await tapOnce(snip, { shape: whole, taps: [[140, 130], [230, 50]] }, [240, 60], meadow);
  assert.equal(less.did, 'drop');
  assert.deepEqual(less.taps, [[140, 130]]);
  assert.ok(holds(less.shape, [140, 130]));
  for (const point of [[240, 60], [183, 23], [200, 120]]) assert.ok(!holds(less.shape, point), `${point} 该去掉`);
  about(sizeOf(less.shape), sizeOf(shape((x, y) => bear(x, y) && !cloud(x, y))), 0.05);
});

test('去掉一片天空，剪刀捎上了小熊的眼睛、大半个身子：都是他的，留着', async () => {
  const sky = (x, y) => box(4, 24, 396, 90)(x, y) || disc(135, 118, 9)(x, y); // 比小熊大得多
  const pressed = async (taps) => shape(taps.at(-1)[1] < 80 ? sky : bear);
  const less = await tapOnce(pressed, { shape: shape((x, y) => bear(x, y) || sky(x, y)), taps: [[150, 140], [60, 40]] }, [100, 40], meadow);
  assert.equal(less.did, 'drop');
  assert.ok(holds(less.shape, [135, 118]), '眼睛还在');
  assert.ok(!holds(less.shape, [100, 40]) && !holds(less.shape, [380, 80]), '天空没了');
  about(sizeOf(less.shape), area(42), 0.05);
  const foot = (x, y) => box(130, 160, 170, 200)(x, y) || (bear(x, y) && x > 140); // 点脚下一小块，剪刀连大半个身子一起认
  const kept = await tapOnce(async (taps) => shape(taps.at(-1)[1] > 176 ? foot : bear), { shape: shape((x, y) => bear(x, y) || foot(x, y)), taps: [[125, 130], [150, 196]] }, [150, 190], meadow);
  assert.equal(kept.did, 'drop');
  assert.ok(!holds(kept.shape, [150, 190]) && holds(kept.shape, [165, 130]));
  about(sizeOf(kept.shape), area(42), 0.05);
});

test('点在手里本来就有的地方，先不动；剪得开的一块，去掉它是什么样也算好了', async () => {
  const { snip } = scissors([bear, tail]);
  const body = await tapOnce(snip, null, [150, 130], meadow);
  assert.deepEqual(await tapOnce(snip, body, [150, 160], meadow), { did: 'same' });
  const half = async () => shape((x, y) => bear(x, y) && y > 124); // 剪刀只认出半个身子，可是连着最早点的地方
  assert.deepEqual(await tapOnce(half, body, [150, 160], meadow), { did: 'same' });
  assert.deepEqual(await tapOnce(half, { shape: body.shape, taps: [] }, [150, 160], meadow), { did: 'same' }, '小蓝剪的没有点过，就看最厚实的地方');
  const apple = disc(150, 160, 10); // 头一下就连着苹果一起剪下来了
  const held = async (taps) => shape(apple(...taps.at(-1)) ? apple : bear);
  const same = await tapOnce(held, { shape: shape(bear), taps: [[150, 120]] }, [150, 162], meadow);
  assert.equal(same.did, 'same');
  assert.ok(!holds(same.less.shape, [150, 160]) && holds(same.less.shape, [150, 120]));
  const both = shape((x, y) => bear(x, y) || tail(x, y)); // 小蓝剪的，尾巴也在
  const whole = await tapOnce(snip, { shape: both, taps: [] }, [210, 140], meadow);
  assert.equal(whole.did, 'same', '点了尾巴，尾巴还在');
  assert.ok(!holds(whole.less.shape, [210, 140]) && holds(whole.less.shape, [150, 130]));
  const added = await tapOnce(snip, { shape: both, taps: [[150, 130], [212, 142]] }, [206, 138], meadow);
  assert.equal(added.did, 'drop', '尾巴是刚才点了补上的，再点一下就去掉');
  about(sizeOf(added.shape), area(42));
});

test('点到背景：贴着一大圈画边的不剪；贴着长长一段的先剪下来，再点哪里都重新剪，不往上补', async () => {
  const wall = (x, y) => y < 200 && !bear(x, y);
  const lawn = (x, y) => y > 186 && x < 270;
  const { snip } = scissors([wall, lawn, bear]);
  assert.deepEqual(await tapOnce(snip, null, [20, 20], meadow), { did: 'miss' });
  const grass = await tapOnce(scissors([lawn]).snip, null, [60, 220], meadow);
  assert.equal(grass.did, 'cut');
  assert.equal(grass.vague, true);
  const again = await tapOnce(snip, grass, [150, 130], meadow);
  assert.equal(again.did, 'cut');
  assert.equal(again.vague, undefined);
  assert.deepEqual(again.taps, [[150, 130]]);
  assert.ok(!holds(again.shape, [60, 220]));
  assert.deepEqual(await tapOnce(snip, again, [20, 20], meadow), { did: 'miss' }, '手里有他了，背景也补不上去');
});

test('单点剪不出来的一块，连着原来点过的地方再试；没点过的，就当点的是最厚实的地方', async () => {
  const asked = [];
  const snip = async (taps) => {
    asked.push(taps);
    return taps.length > 1 ? shape((x, y) => bear(x, y) || tail(x, y)) : null;
  };
  const body = shape(bear);
  const tapped = await tapOnce(snip, { shape: body, taps: [[160, 120]] }, [210, 140], meadow);
  assert.equal(tapped.did, 'add');
  assert.deepEqual(asked, [[[210, 140]], [[160, 120], [210, 140]]]);
  const [[[x, y], last]] = (await tapOnce(snip, { shape: body, taps: [] }, [210, 140], meadow), asked.slice(-1));
  assert.ok(Math.hypot(x - 150, y - 130) < 3, `${x}, ${y}`);
  assert.deepEqual(last, [210, 140]);
});

test('手里空着的时候点一下：量得出离谁最近', () => {
  assert.equal(awayFrom(shape(bear), [150, 130]), 0);
  about(awayFrom(shape(bear), [150, 30]), 58);
  assert.ok(awayFrom(shape(tail), [230, 140]) < awayFrom(shape(bear), [230, 140]));
});

test('最厚实的地方：大头小尾巴的在大头中间，贴着画边的也不会跑到边上', () => {
  const [x, y] = heartOf(shape((u, v) => bear(u, v) || box(190, 126, 300, 134)(u, v)));
  assert.ok(Math.hypot(x - 150, y - 130) < 3, `${x}, ${y}`);
  const [u, v] = heartOf(shape(() => true, { w: 50, h: 30 }));
  assert.ok(Math.abs(v - 30) < 3 && u >= 28 && u <= 72, `${u}, ${v}`);
});

test('去掉一块不会改动手里原来的那一片', () => {
  const body = shape(bear);
  const before = body.mask.slice();
  dropShape(body, shape(tail));
  joinShapes(body, shape(tail));
  assert.deepEqual(body.mask, before);
});

/** 和画一样大的一张：inside 里的点已经剪走了 */
const goneAt = (inside) => Uint8Array.from({ length: meadow.width * meadow.height }, (_, i) => (inside((i % meadow.width) + 0.5, Math.floor(i / meadow.width) + 0.5) ? 1 : 0));
const nothing = goneAt(() => false);

test('画在白纸上的：脸上漏了一块也补满；别人从他身子前面剪走的，不算漏', () => {
  const cheek = disc(160, 120, 14);
  const torn = shape((x, y) => bear(x, y) && !cheek(x, y));
  assert.ok(!holds(torn, [160, 120]));
  const whole = fillIn(torn, nothing, meadow.width);
  assert.ok(holds(whole, [160, 120]));
  assert.equal(sizeOf(whole), sizeOf(shape(bear)), '只补里面的洞，外面的边不动');
  assert.ok(!holds(fillIn(torn, goneAt(cheek), meadow.width), [160, 120]), '那里是另一个角色剪走以后留下的');
  const open = shape((x, y) => bear(x, y) && !box(100, 125, 150, 135)(x, y));
  assert.equal(sizeOf(fillIn(open, nothing, meadow.width)), sizeOf(open), '通到外面的缺口不是洞');
});

test('照片里点一下，剪下来就没有洞；补上的一块、去掉的一块，也按补满了的算', async () => {
  const cheek = disc(160, 120, 14);
  const ring = (x, y) => tail(x, y) && !disc(208, 140, 5)(x, y);
  const { snip } = scissors([(x, y) => bear(x, y) && !cheek(x, y), ring]);
  const polish = (one) => fillIn(one, nothing, meadow.width);
  const cut = await tapOnce(snip, null, [130, 150], meadow, polish);
  assert.ok(holds(cut.shape, [160, 120]));
  const more = await tapOnce(snip, cut, [208, 130], meadow, polish);
  assert.equal(more.did, 'add');
  assert.ok(holds(more.shape, [208, 140]) && holds(more.alone, [208, 140]));
  const less = await tapOnce(snip, more, [208, 130], meadow, polish);
  assert.equal(less.did, 'drop');
  assert.ok(!holds(less.shape, [208, 140]), '补满的那一点也一起去掉');
  about(sizeOf(less.shape), area(42), 0.05);
});

test('别人剪走的地方不留在形状里：下回先摆谁、后摆谁都一样', () => {
  const bee = disc(150, 130, 12);
  const apart = leaveOut(shape(bear), goneAt(bee), meadow.width);
  assert.ok(!holds(apart, [150, 130]) && holds(apart, [120, 130]));
  about(sizeOf(apart), area(42) - area(12), 0.05);
  const same = shape(bear);
  assert.equal(leaveOut(same, goneAt(friend), meadow.width), same, '没碰着，就原样不动');
});
