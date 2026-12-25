import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { SPOT_SIDE, TOUCH_SIDE, openEyes } from '../src/lib/animation/nets.ts';

/** 自动剪刀的两只眼睛：素材包读得进来，算出来和官方程序一样，点谁就圈出谁。 */

const LESSON3 = new URL('../public/courseware/lesson3/', import.meta.url);
const source = fs.readFileSync(new URL('cutter-pack.js', LESSON3), 'utf8');
const page = { window: {} };
vm.runInNewContext(source, page);
const pack = page.window.StarryCutter;
const eyes = await openEyes(pack);

/* 天空和草地上有一个方块、一个球，颜色都和草地差不多，算歪一点就圈不准 */
const inBox = (x, y) => Math.abs(x - 0.3) < 0.1 && Math.abs(y - 0.56) < 0.14;
const inBall = (x, y) => Math.hypot(x - 0.74, y - 0.6) < 0.13;
const BOX = [0.3, 0.56];
const BALL = [0.74, 0.6];
const spots = (side) => Array.from({ length: side * side }, (_, i) => [((i % side) + 0.5) / side, (Math.floor(i / side) + 0.5) / side]);
const paint = (side) => Uint8ClampedArray.from(spots(side).flatMap(([x, y]) => [...(inBox(x, y) ? [176, 190, 112] : inBall(x, y) ? [146, 184, 150] : y < 0.45 ? [168, 212, 240] : [150, 196, 120]), 255]));
const small = paint(SPOT_SIDE);
const large = paint(TOUCH_SIDE);

/* 官方程序算同一张画的结果，分成 8×8 大格取平均，只记不全是 0 的第 4～6 行。
   spot 用 onnxruntime，touch 用 MediaPipe 0.10.21 */
const OFFICIAL = {
  spot: [[0, 0.262, 0.649, 0.13, 0, 0.121, 0.085, 0], [0, 0.403, 1, 0.198, 0.064, 0.961, 0.868, 0], [0, 0.241, 0.609, 0.117, 0.019, 0.691, 0.578, 0]],
  box: [[0, 0.261, 0.641, 0.129, 0, 0, 0, 0], [0, 0.409, 1, 0.203, 0, 0, 0, 0], [0, 0.241, 0.599, 0.118, 0, 0, 0, 0]],
  ball: [[0, 0, 0, 0, 0, 0.108, 0.077, 0], [0, 0, 0, 0, 0.056, 0.96, 0.86, 0], [0, 0, 0, 0, 0.016, 0.691, 0.573, 0]],
};

const finish = (work) => {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
};

function sameAs(official, seen, side) {
  assert.equal(seen.length, side * side);
  const blocks = Array(64).fill(0);
  seen.forEach((v, i) => {
    assert.ok(v >= 0 && v <= 1);
    blocks[Math.floor(i / side / (side / 8)) * 8 + Math.floor((i % side) / (side / 8))] += v / (side / 8) ** 2;
  });
  blocks.forEach((v, i) => {
    const want = official[Math.floor(i / 8) - 3]?.[i % 8] ?? 0;
    assert.ok(Math.abs(v - want) < 0.006, `第 ${i} 大格应该是 ${want}，算成了 ${v.toFixed(3)}`);
  });
}

/** 圈出来的和真的有多重合 */
function overlap(seen, inside) {
  let both = 0;
  let any = 0;
  spots(Math.sqrt(seen.length)).forEach(([x, y], i) => {
    both += Number(seen[i] > 0.5 && inside(x, y));
    any += Number(seen[i] > 0.5 || inside(x, y));
  });
  return both / any;
}

test('看一眼整张画：和官方程序算的一样，方块和球最显眼', () => {
  const seen = finish(eyes.spot(small));
  sameAs(OFFICIAL.spot, seen, SPOT_SIDE);
  assert.ok(overlap(seen, (x, y) => inBox(x, y) || inBall(x, y)) > 0.95);
});

test('点一下：和官方程序圈的一样，点方块圈出方块，点球圈出球', () => {
  const box = finish(eyes.touch(large, [BOX]));
  const ball = finish(eyes.touch(large, [BALL]));
  sameAs(OFFICIAL.box, box, TOUCH_SIDE);
  sameAs(OFFICIAL.ball, ball, TOUCH_SIDE);
  assert.ok(overlap(box, inBox) > 0.97);
  assert.ok(overlap(ball, inBall) > 0.97);
});

test('点两下当作一个东西，两块都圈进来', () => {
  assert.ok(overlap(finish(eyes.touch(large, [BOX, BALL])), (x, y) => inBox(x, y) || inBall(x, y)) > 0.95);
});

test('分成很多小步，中途能停：再看下一张不受影响，停下的那张作废', () => {
  const left = eyes.touch(large, [BALL]);
  for (let i = 0; i < 100; i++) assert.equal(left.next().done, false);
  sameAs(OFFICIAL.box, finish(eyes.touch(large, [BOX])), TOUCH_SIDE);
  assert.throws(() => left.next(), /不算了/);
});

test('画的大小不对、电脑算不了，都直接说出来', async () => {
  assert.throws(() => eyes.touch(small, [BOX]).next(), /512/);
  assert.throws(() => eyes.spot(large).next(), /320/);
  await assert.rejects(openEyes({ ...pack, kernels: btoa('broken') }));
});

test('素材包双击网页也能读，两个网络的出处和许可证放在旁边', () => {
  assert.doesNotMatch(source, /<\/script|<!-{2}|^\s*(?:import|export)\s/im);
  assert.match(source.slice(0, 400), /cutter\/pack\.py 生成，不要手改/);
  const licence = fs.readFileSync(new URL('cutter-pack.LICENSE.txt', LESSON3), 'utf8');
  for (const words of ['github.com/xuebinqin/U-2-Net', 'magic_touch.tflite', 'Apache License', 'END OF TERMS AND CONDITIONS']) assert.ok(licence.includes(words), words);
  assert.deepEqual([pack.graph.spot.side, pack.graph.touch.side], [SPOT_SIDE, TOUCH_SIDE]);
});
