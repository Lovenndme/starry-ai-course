import test from 'node:test';
import assert from 'node:assert/strict';
import { actorsOf, backdropOf } from '../src/lib/animation/backdrop.ts';
import { distanceTo, fillHole, followLoop, inSteps, liftPiece } from '../src/lib/animation/scissors.ts';

/** 小蓝自动剪的角色和他们身后的布景：角色不带白边、不带背后的颜色；洞补好，两边接宽，画还在正中间。 */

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
const circle = (cx, cy, r, points = 60) => Array.from({ length: points }, (_, i) => [cx + r * Math.cos((i * 2 * Math.PI) / points), cy + r * Math.sin((i * 2 * Math.PI) / points)]);
const finish = (work) => inSteps(work, 1000);
const at = ({ data, width }, x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
const isRed = ([r, g, b]) => r > 170 && g < 110 && b < 110;

const RED = [214, 60, 50];
const bear = { id: 'c1', name: '小熊', kind: 'character', aliases: [] };
const cutOut = (picture, x, y, r) => liftPiece(picture, followLoop(circle(x, y, r)), 0);
const spriteOf = (piece, actor = bear) => ({ actor, shape: { x: 0, y: 0, scale: 1, w: 1, h: 1, mask: new Uint8ClampedArray([255]) }, piece, uri: 'data:,', faces: 'front' });

test('自动剪的没有白边：最外面一圈是软的，颜色是角色自己的，不沾背后的天和草', () => {
  const picture = paint(400, 400, [[disc(200, 210, 70), RED]]);
  const piece = cutOut(picture, 200, 210, 70.4); // 圈得松了一个点，最外面沾着背后的景
  let soft = 0;
  for (let i = 0; i < piece.width * piece.height; i++) {
    const [r, g, b, a] = piece.data.subarray(i * 4, i * 4 + 4);
    if (a < 8) continue;
    assert.ok(isRed([r, g, b]), `边上混进了别的颜色 ${r},${g},${b}`);
    if (a < 250) soft++;
  }
  assert.ok(soft > 100, '边是软的');
  const white = liftPiece(picture, followLoop(circle(200, 210, 70)), 4);
  assert.ok(Array.from({ length: white.width * white.height }, (_, i) => at(white, i % white.width, Math.floor(i / white.width))).some(([r, g, b, a]) => a === 255 && r + g + b === 765), '手剪的还有白纸边');
});

test('布景接宽成 16:9：原画在正中间，中间一个点都不改，两边接的是天和草', async () => {
  const picture = paint(300, 300, [[disc(150, 180, 40), RED]]);
  const { data, width, height, wide } = await finish(backdropOf(picture, [cutOut(picture, 150, 180, 41)]));
  assert.deepEqual([width, height, wide], [534, 300, true]);
  const back = { data, width };
  for (const [x, y] of [[40, 30], [150, 60], [260, 280], [60, 200]]) assert.deepEqual(at(back, x + 117, y), at(picture, x, y));
  for (let y = 0; y < height; y += 7) {
    for (let x = 0; x < width; x += 7) {
      const [r, g, b, a] = at(back, x, y);
      assert.equal(a, 255);
      assert.ok(!isRed([r, g, b]), `${x},${y} 补出了角色的颜色`);
      if (y < 130) assert.ok(b > g - 10, '上面是天');
      if (y > 210) assert.ok(g > b + 30, '下面是草地');
    }
  }
  assert.deepEqual((await finish(backdropOf(picture, [cutOut(picture, 150, 180, 41)]))).data, data, '同一张画每次补得一样');
});

test('原画本来就够宽，就只补洞，不接两边', async () => {
  const picture = paint(480, 270, [[disc(150, 180, 40), RED]]);
  const back = await finish(backdropOf(picture, [cutOut(picture, 150, 180, 41)]));
  assert.deepEqual([back.width, back.height, back.wide], [480, 270, false]);
  assert.ok(!isRed(at(back, 150, 180)));
});

test('旁边没剪的东西不拿来补洞，免得冒出好几个；它自己原样留着', async () => {
  const apple = disc(215, 150, 26);
  const picture = paint(300, 300, [[apple, RED]]);
  const inside = disc(150, 150, 42);
  const hole = Uint8Array.from({ length: 300 * 300 }, (_, i) => (inside(i % 300, Math.floor(i / 300)) && !apple(i % 300, Math.floor(i / 300)) ? 1 : 0));
  const shy = Uint8Array.from(distanceTo(Uint8Array.from({ length: 300 * 300 }, (_, i) => (apple(i % 300, Math.floor(i / 300)) ? 0 : 1)), 300, 300), (d) => (d < 3 ? 1 : 0));
  const filled = await finish(fillHole(picture, hole, shy));
  for (let i = 0; i < hole.length; i++) {
    const color = [...filled.subarray(i * 4, i * 4 + 3)];
    if (hole[i]) assert.ok(!isRed(color), '洞里冒出了苹果');
    else assert.deepEqual(color, [...picture.data.subarray(i * 4, i * 4 + 3)]);
  }
  const all = new Uint8Array(300 * 300).fill(1);
  assert.deepEqual(await finish(fillHole(picture, hole, all)), await finish(fillHole(picture, hole)), '哪儿都不许抄，就当没说');
});

test('上场的位置按原画宽 1000 算；画边上只画了半截的，记下直边从哪儿到哪儿', () => {
  const picture = paint(500, 500, [[disc(20, 250, 60), RED], [disc(300, 470, 60), RED], [disc(380, 120, 40), RED]]);
  const [left, low, whole] = actorsOf([spriteOf(cutOut(picture, 20, 250, 60)), spriteOf(cutOut(picture, 300, 470, 60)), spriteOf(cutOut(picture, 380, 120, 40), { ...bear, kind: 'flyer' })], 500, 500);
  assert.deepEqual(Object.keys(left.edge), ['left']);
  assert.ok(Math.abs(left.edge.left[0] - 387) < 8 && Math.abs(left.edge.left[1] - 613) < 8, left.edge.left.join());
  assert.deepEqual(Object.keys(low.edge), ['bottom']);
  assert.equal(whole.edge, undefined);
  assert.ok(Math.abs(whole.box[0] - 680) < 6 && Math.abs(whole.box[3] - 160) < 8, whole.box.join());
  assert.deepEqual([left.hang, whole.hang, low.flat], [false, true, true]);
  assert.ok(low.z > left.z && left.z > whole.z, '站得靠下的在前面');
});

test('自动剪得不全的，把大约漏了几成带给演员；剪全了的、学生自己剪的，不带', () => {
  const picture = paint(500, 500, [[disc(300, 300, 60), RED]]);
  const sprite = spriteOf(cutOut(picture, 300, 300, 60));
  const [some, whole, own] = actorsOf([{ ...sprite, lost: 0.1234 }, { ...sprite, lost: 0.003 }, sprite], 500, 500);
  assert.equal(some.lost, 0.12);
  assert.ok(!('lost' in whole) && !('lost' in own));
});
