import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { SAMPLE_FILM_BOOKS } from '../src/lib/animation/books.ts';

/** 站位和镜头：纸偶戏、从插画里剪下来的角色，站在哪儿、怎么拍，都由放映机当场排。不飘在半空、不走出画、不留半张脸。 */

const courseware = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'courseware');
const box = vm.createContext({ console });
box.self = box;
const pen = () => new Proxy({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), canvas: { width: 4, height: 4 }, getParameter: () => 4096 }, { get: (own, key) => (key in own ? own[key] : () => pen()), set: (own, key, value) => ((own[key] = value), true) });
box.document = { createElement: () => ({ width: 0, height: 0, addEventListener() {}, getContext: pen }) };
for (const name of ['shared/starry-stage', 'shared/starry-sound', 'shared/starry-puppets', ...['race', 'color', 'dino'].map((id) => `lesson3/pack-${id}`)]) vm.runInContext(fs.readFileSync(path.join(courseware, `${name}.js`), 'utf8'), box);
const { StarryStage: stage, StarryPuppets: puppets } = box;
stage.registerPack();

const LOOKS = { 小兔: '白色的小兔，长长的耳朵', 刺猬: '圆圆的小刺猬', 长颈鹿: '高高的长颈鹿', 螃蟹: '红色的小螃蟹', 汽车: '红色的小汽车', 小鸟: '蓝色的小鸟', 小丑鱼: '橙色的小丑鱼，身上有白条纹', 海龟: '绿色的老海龟，戴着眼镜', 蜗牛: '橙色的小蜗牛，背着圆圆的壳', 蚂蚁: '黑色的小蚂蚁', 骆驼: '棕色的小骆驼，背上有两个驼峰', 乌龟: '绿色的小乌龟，背着硬硬的壳' };
const PLACES = ['meadow', 'forest', 'mountain', 'city', 'snow', 'sea', 'sky', 'space', 'room', 'pond', 'desert', 'deep', 'cabin', 'cave', 'stage'];
/** 一场纸偶戏的布景 */
const theatre = (place, ...names) => puppets.scene({ characters: names.map((name) => ({ name, appearance: LOOKS[name] })) }, { segmentId: 's', plot: `${names.join('和')}在一起。` }, { time: 'day', place });
/** 从插画里剪下来的一个角色、一页 */
const cut = (id, at, more) => ({ id, kind: 'character', flat: true, z: 10, faces: 'front', box: at, foot: [at[0] + at[2] / 2, at[1] + at[3]], ...more });
const page = (...actors) => ({ id: 'p', w: 1000, h: 562.5, actors });
/** 动作写成 [谁, 做什么, 第几秒, 去哪儿, 别的] */
const play = (scene, beats, more) => stage.compileShot({ seconds: 7, mood: 'sunny', beats: beats.map(([actor, action, start, to, rest]) => ({ actor, action, start, seconds: 1.4, ...(to ? { to } : {}), ...rest })), camera: [{ move: 'still', start: 0, seconds: 7 }], effects: [], ...more }, scene);
const pose = (shot, id, t) => stage.poseAt(shot, id, t);
const times = Array.from({ length: 71 }, (_, i) => i / 10);
const onGround = (shot, id, t) => Math.abs(pose(shot, id, t).y - pose(shot, id, t).land) < 1;

test('在地上走的去「上面」：走到坡上，小一点，脚不离地，头和耳朵都在画面里；会飞的、说了飞的，才往天上去', () => {
  for (const place of PLACES) {
    for (const name of ['小兔', '长颈鹿', '螃蟹', '汽车']) {
      const scene = theatre(place, name), shot = play(scene, [['c1', name === '汽车' ? 'drive' : 'walk', 0.5, 'up']]), p = pose(shot, 'c1', 5), said = `${place} 里的${name}`;
      assert.ok(times.every((t) => onGround(shot, 'c1', t)), `${said}飘起来了`);
      assert.ok(p.y < 0 && p.far < 1, `${said}没有往远处走`);
      assert.ok(shot.tracks.c1.fy + p.y >= scene.land - 1, `${said}走过了地的尽头`);
      assert.ok(stage.anchorAt(shot, 'c1', 5).top > shot.frame.T, `${said}头出画了`);
    }
    for (const name of ['小兔', '小鸟']) assert.ok(pose(play(theatre(place, name), [['c1', 'fly', 0.5, 'up']]), 'c1', 4).y < -60, `${place} 里的${name}没飞起来`);
  }
});

test('大家一起走上坡：队形不散，谁也不飘；再往上走还踩着地，走下来变回原来大小；飞上天以后再走，先落回地上', () => {
  const scene = theatre('mountain', '小兔', '刺猬', '长颈鹿'), shot = play(scene, [['all', 'walk', 0.3, 'up'], ['c1', 'run', 2.4, 'up'], ['all', 'walk', 4.6, 'down']]), gap = (t) => pose(shot, 'c3', t).x - pose(shot, 'c2', t).x;
  for (const id of ['c1', 'c2', 'c3']) {
    assert.ok(times.every((t) => onGround(shot, id, t)));
    assert.ok(pose(shot, id, 4.4).far < 1 && shot.tracks[id].fy + pose(shot, id, 4.4).y >= scene.land - 1);
    assert.ok(Math.abs(pose(shot, id, 7).y) < 1 && pose(shot, id, 7).far === 1, `${id} 没有走回来`);
  }
  assert.ok(Math.abs(gap(4) - gap(0)) < 2, '队形散了');
  const back = play(theatre('forest', '小兔'), [['c1', 'fly', 0.2, 'up'], ['c1', 'walk', 2.5]]);
  assert.ok(pose(back, 'c1', 2.2).y < -60 && Math.abs(pose(back, 'c1', 6).y) < 1);
});

/** 图是假的，只看画了哪几笔 */
const blank = (shot) => { for (const part of [shot.scene, shot.scene.next, ...shot.scene.actors].filter(Boolean)) part['bg' in part ? '_bg' : '_img'] = { width: 4, height: 4 }; };
/** 画一格，数一数有多少笔画在玻璃里（剪裁过的）、多少笔画在玻璃外面 */
function strokes(shot, t) {
  const count = { inside: 0, outside: 0 }, kept = []; let glass = false;
  const add = () => { count[glass ? 'inside' : 'outside'] += 1; };
  const own = { save: () => kept.push(glass), restore: () => { glass = kept.pop() ?? false; }, clip: () => { glass = true; }, stroke: add, drawImage: add, createRadialGradient: () => ({ addColorStop() {} }), createLinearGradient: () => ({ addColorStop() {} }), measureText: () => ({ width: 10 }) };
  blank(shot);
  const g = new Proxy(own, { get: (o, key) => (key in o ? o[key] : () => undefined), set: (o, key, value) => ((o[key] = value), true) });
  stage.paintShot({ width: 640, height: 360, getContext: () => g }, shot, t);
  return count;
}

test('屋里下雨、下雪、刮风、打雷：只在窗玻璃里看得见，声音照放；没有窗户就看不见。到了外面还是满天都下', () => {
  const [room, field] = ['room', 'meadow'].map((place) => theatre(place, '小兔', '刺猬'));
  for (const [type, cue] of [['rain', 'rain'], ['snow'], ['wind', 'wind'], ['lightning', 'thunder']]) {
    const weather = { effects: [{ type, start: 0.3, seconds: 5 }] }, t = type === 'lightning' ? 0.6 : 2, inside = play(room, [], weather), calm = strokes(play(room, []), t);
    const seen = strokes(inside, t), blind = strokes(play({ ...room, room: {} }, [], weather), t), open = strokes(play(field, [], weather), t);
    assert.ok(seen.inside > 3, `${type}：窗户里看不见`);
    assert.ok(seen.outside <= calm.outside + 1 && blind.outside <= calm.outside + 1 && !blind.inside, `${type}：下到屋里来了`);
    assert.ok(open.outside > strokes(play(field, []), t).outside + 3 && !open.inside, `${type}：外面不下了`);
    if (cue) assert.ok(inside.cues.some(({ name }) => name === cue), `${type}：没有声音`);
    assert.deepEqual([pose(inside, 'c1', t).flutter, pose(inside, 'c1', t).x], [pose(play(room, []), 'c1', t).flutter, pose(play(room, []), 'c1', t).x], '屋里没有风');
  }
  for (const place of PLACES) { const { room } = theatre(place, '小兔'); assert.equal(room ? (room.panes.length ? '看得见外面' : '看不见外面') : '在外面', { room: '看得见外面', cabin: '看得见外面', cave: '看得见外面', stage: '看不见外面' }[place] ?? '在外面', place); }
});

/** 这一秒画了几次乌云，画在多高的地方（0 上下是全放下来，-200 以上是收在画外） */
function stormAt(shot, t) {
  const veils = [shot.scene.veil, shot.scene.next?.veil], hits = []; blank(shot);
  const g = new Proxy({ drawImage: (img, x, y) => { if (img && veils.includes(img)) hits.push(Math.round(y)); } }, { get: (own, key) => (key in own ? own[key] : () => pen()), set: (own, key, value) => ((own[key] = value), true) });
  stage.paintShot({ width: 640, height: 360, getContext: () => g }, shot, t); return hits;
}

test('外面下雨、打雷：乌云放下来遮住太阳、月亮，雨停了再收上去；屋里、太空里没有；不下雨就一直晴着', () => {
  const field = theatre('meadow', '小兔'), storm = (type, start, seconds) => play(field, [], { effects: [{ type, start, seconds }] });
  for (const type of ['rain', 'lightning']) {
    const shot = storm(type, 2, 2); assert.deepEqual([0.5, 1.4].map((t) => stormAt(shot, t).length), [0, 0], `${type}：还没下，云就来了`);
    const [down] = stormAt(shot, 3); assert.ok(down > -30, `${type}：云没有放到底`); assert.equal(stormAt(shot, 5.5).length, 0, `${type}：雨停了，云还在`);
  }
  assert.ok(stormAt(storm('rain', 0.4, 6), 0)[0] > -30, '一开场就在下的，云本来就在');
  const thunder = play(field, [], { effects: [{ type: 'lightning', start: 0.4, seconds: 0.8 }, { type: 'rain', start: 2.4, seconds: 2.4 }] });
  for (const t of [0.8, 1.5, 1.8, 2.2, 3, 4.5]) assert.ok(stormAt(thunder, t)[0] > -30, `打完雷，过一会儿才下雨：第 ${t} 秒云却收上去了`);
  assert.equal(stormAt(play(field, [], { effects: [{ type: 'lightning', start: 0.2, seconds: 0.6 }, { type: 'rain', start: 5, seconds: 2 }] }), 3).length, 0, '隔得久了，中间就放晴');
  for (const type of ['snow', 'wind', 'rainbow', 'leaves']) assert.equal(stormAt(storm(type, 0, 6), 2).length, 0, type);
  for (const place of PLACES) assert.equal(Boolean(theatre(place, place === 'deep' ? '小丑鱼' : '小兔').veil), !/room|cabin|cave|stage|space|deep/.test(place), place);
  /* 太阳、月亮的光晕跟着暗下去，窗户里的灯不暗 */
  const night = puppets.scene({ characters: [{ name: '小兔', appearance: LOOKS.小兔 }] }, { segmentId: 's', plot: '小兔来了。' }, { time: 'night', place: 'city' }); assert.ok(night.soft.some(({ t, up }) => t === 'glow' && up) && night.soft.some(({ t, up }) => t === 'glow' && !up) && night.soft.filter(({ t }) => t === 'star').every(({ up }) => up));
  const trip = twoPlaces(['小兔'], ['小兔在屋里。', '小兔|room|day'], ['小兔跑到海边。', '小兔|sea|day']), wet = play(trip, [], { effects: [{ type: 'rain', start: 0, seconds: 7 }], turnAt: 3 });
  assert.deepEqual([stormAt(wet, 1.5).length, stormAt(wet, 5).length], [0, 1], '屋里看不见乌云，到了外面才看得见');
});

test('山洞外的雨照着洞口的弧线下，到地面为止，不铺到洞里的地上', () => {
  const mouths = ['小兔', '刺猬', '长颈鹿', '螃蟹', '汽车', '小鸟', '海龟'].map((name) => theatre('cave', name).room.panes);
  assert.equal(new Set(mouths.map(([pane]) => Math.round(pane[0][0] / 100))).size > 1, true, '洞口在左边、在右边的都要看过');
  for (const panes of mouths) {
    assert.equal(panes.length, 1);
    const [pane] = panes, xs = pane.map(([x]) => x), low = Math.max(...pane.map(([, y]) => y));
    assert.ok(low > 395 && low < 431, `最低到 ${low}`);
    const turns = pane.map((at, i) => { const [a, b] = [pane.at(i - 1), pane[(i + 1) % pane.length]], way = (p, q) => Math.atan2(q[1] - p[1], q[0] - p[0]), bend = Math.abs(way(a, at) - way(at, b)); return at[1] < 380 ? Math.min(bend, Math.PI * 2 - bend) : 0; });
    assert.ok(Math.max(...turns) < 0.35, `拐得最急的地方 ${Math.max(...turns).toFixed(2)}：要一条弧线，不要几个角连成的块`);
    assert.ok(Math.max(...xs) - Math.min(...xs) > 300, '盖满洞口');
  }
});

/** 一段有两页、两页不在一处的戏：[原文, 谁|在哪儿|什么时辰] */
function twoPlaces(names, ...pages) {
  const book = { characters: names.map((name) => ({ name, appearance: LOOKS[name] })), pages: [] }, sourceText = pages.map(([text]) => text).join('\n'), visualText = pages.map(([, note]) => `画面。〔${note}〕`).join('\n');
  const segment = { segmentId: 's', sourceText, visualText, pageStarts: pages.map((_, n) => pages.slice(0, n).map(([text]) => text).join('').length), cast: puppets.castOf(book, sourceText, visualText) };
  return puppets.scene(book, segment, puppets.places([segment])[0]);
}

test('一段里换了地方：演到那一秒背后换景，屋里的雨换到外面就满天都下；没跟来的人淡出，才来的人淡进，镜头不对着空地方', () => {
  const scene = twoPlaces(['小兔', '刺猬', '螃蟹'], ['小兔和刺猬躲在屋里。', '小兔、刺猬|room|night'], ['小兔跑到海边，螃蟹来了。', '小兔、螃蟹|sea|day']), [bunny, hedgehog, crab] = ['小兔', '刺猬', '螃蟹'].map((name) => scene.actors.find((actor) => actor.name === name).id);
  assert.deepEqual(JSON.parse(JSON.stringify(scene.next.who)), [[bunny, hedgehog], [bunny, crab]]); assert.ok(scene.room && scene.night && !scene.next.room && !scene.next.night && scene.next.page === 1);
  const weather = { effects: [{ type: 'rain', start: 0, seconds: 7 }] }, turn = { turnAt: 3, gone: [hedgehog], came: [crab] }, wet = play(scene, [], { ...weather, ...turn }), dry = play(scene, [], turn), rain = (t) => { const [a, b] = [strokes(wet, t), strokes(dry, t)]; return { inside: a.inside - b.inside, outside: a.outside - b.outside }; };
  assert.ok(rain(1.5).inside > 3 && rain(1.5).outside <= 1, '在屋里：只在窗玻璃里下'); assert.ok(rain(5).outside > 3 && !rain(5).inside, '到了海边：满天都下');
  const seen = (t) => [bunny, hedgehog, crab].map((id) => pose(dry, id, t).alpha);
  assert.deepEqual([seen(0), seen(2.5), seen(3.5), seen(6.9)], [[1, 1, 0], [1, 1, 0], [1, 0, 1], [1, 0, 1]]);
  const chase = play(scene, [], { ...turn, camera: [{ move: 'follow', target: hedgehog, start: 0, seconds: 7 }] }); assert.ok(stage.cameraAt(chase, 2.4).w < 900 && stage.cameraAt(chase, 6).w > 960, '跟着的人没来，就退回来拍留下的人');
  const old = play(scene, []); assert.deepEqual([bunny, hedgehog, crab].map((id) => pose(old, id, 6).alpha), [1, 1, 1], '早先存的片子没写什么时候换，就不换'); assert.equal(old.turnAt, undefined);
  /* 两页说的是同一处，或者都成了雪地：没什么好换的 */
  /* 东西跟不跟着换：灯留在屋里；抱着的气球带得走；后一页才写到的，换了景再摆；还在原处的都留着，只有天亮了，星星就没了 */
  for (const [first, second, want] of [[['屋里亮着一盏灯。', 'room|night'], ['小兔跑到海边。', 'sea|day'], 'p_lamp > '], [['小兔抱着气球在屋里。', 'room|day'], ['小兔跑到海边。', 'sea|day'], undefined], [['小兔在屋里。', 'room|day'], ['小兔在海边放气球。', 'sea|day'], ' > p_balloon'], [['屋里亮着一盏灯。', 'room|night'], ['小兔醒了。', 'room|day'], undefined], [['小兔看着天上的星星。', 'meadow|night'], ['小兔醒了。', 'meadow|day'], 'p_star > ']]) {
    const { what } = twoPlaces(['小兔'], ...[first, second].map(([text, note]) => [text, `小兔|${note}`])).next; assert.equal(what && Array.from(what, (list) => [...list].join()).join(' > '), want, first[0] + second[0]);
  }
  /* 灯亮着的那几页都在屋里，才从天花板上吊下来；有一页在外面，就立在地上，不挂在天上 */
  for (const [first, second, hung] of [[['小兔在屋里吃面包。', 'room|day'], ['街上的灯还亮着。', 'city|night'], false], [['屋里亮着一盏灯。', 'room|night'], ['小兔又点起一盏灯，出了门。', 'city|night'], false], [['小兔在街上走。', 'city|dusk'], ['小兔回到屋里，点亮了灯。', 'room|night'], true], [['屋里亮着一盏灯。', 'room|night'], ['小兔跑到海边。', 'sea|day'], true]]) {
    const lamp = twoPlaces(['小兔'], ...[first, second].map(([text, note]) => [text, `小兔|${note}`])).actors.find(({ id }) => id === 'p_lamp'); assert.equal(Boolean(lamp.hang), hung, first[0] + second[0]);
  }
  assert.equal(twoPlaces(['小兔'], ['小兔在屋里。', '小兔|room|day'], ['小兔笑了。', '小兔|room|day']).next, undefined);
  assert.equal(twoPlaces(['小兔'], ['下雪了，草地上积了厚厚的雪，小兔堆雪人。', '小兔|meadow|day'], ['小兔爬上雪山，雪花飘飘。', '小兔|mountain|day']).next, undefined);
  assert.deepEqual([[['小兔|meadow|day'], ['小兔|meadow|night']], [['小兔|meadow|day'], ['小兔|sea|day']]].map(([a, b]) => twoPlaces(['小兔'], ['小兔来了。', a], ['小兔笑了。', b]).next.same), [true, undefined], '只是天黑了，还在原处');
});

/** 固定的「随机」：同一个种子永远排出同一份剧本 */
function dice(seed) {
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return { next, pick: (list) => list[Math.floor(next() * list.length)] };
}
function wild({ next, pick }, ids) {
  let at = 0;
  const beats = Array.from({ length: 4 }, () => {
    const actor = pick([...ids, ...ids, 'all']), action = pick(['walk', 'run', 'jump', 'cheer', 'talk', 'fly', 'hop', 'spin', 'grow', 'sit', 'startle', 'roll', 'exit']), to = pick([undefined, undefined, 'left', 'right', 'center', 'up', 'down', 'home', 'back', ...ids]), start = at;
    at += next() * 1.5;
    return [actor, action, start, /walk|run|fly|hop|roll/.test(action) && to !== actor ? to : undefined];
  });
  const target = pick([undefined, 'all', 'all', ...ids]);
  return { beats, target, camera: next() < 0.12 ? [] : [{ move: pick(['push', 'push', 'follow', 'pull', 'left', 'right', 'up', 'down']), target, start: next() * 2, seconds: 1 + next() * 2.5, amount: pick(['small', 'medium', 'big']) }] };
}
/** 脸在哪儿：整片的看上半身中间那一块，纸偶看头，会飞的和车整个身子就是脸 */
function faceAt(shot, id, t) {
  const T = shot.tracks[id], a = stage.anchorAt(shot, id, t), h = a.h * pose(shot, id, t).sy, whole = T.hang || T.wheels, x = T.flat ? a.x : a.hx, half = a.w * (T.flat ? 0.36 : T.hang ? (T.a.wide || 0.5) * 0.5 : T.wheels ? 0.4 : 0.268), V = shot.frame;
  return { l: Math.max(x - half, V.L), r: Math.min(x + half, V.R), u: Math.max(a.top + h * (whole ? 0.12 : 0.05), V.T), d: Math.min(a.top + h * (whole ? 0.78 : 0.52), V.B) };
}
const near = (a, b) => Math.abs(a.x - b.x) < 3 && Math.abs(a.y - b.y) < 3 && Math.abs(a.w - b.w) < 5;

test('停下来的镜头里，每张脸要么整张都在，要么全在外面；说了拍大家，就谁都在；镜头不突然跳', () => {
  const random = dice(23), { pick } = random, names = Object.keys(LOOKS);
  const theatres = Array.from({ length: 24 }, (_, i) => theatre(PLACES[i % PLACES.length], ...names.slice(i % 6).concat(names).slice(0, 1 + (i % 4))));
  const pages = [
    page(cut('c1', [90, 130, 330, 400]), cut('c2', [600, 300, 170, 230])),
    page(cut('c1', [0, 150, 280, 380], { edge: { left: [150, 530] } }), cut('c2', [360, 330, 150, 200]), cut('c3', [640, 90, 300, 440])),
    page(cut('c1', [260, 240, 380, 280]), cut('c2', [360, 180, 120, 130], { z: 11 }), cut('c3', [760, 340, 130, 180], { faces: 'left' })),
    page(cut('c1', [420, 60, 180, 160], { kind: 'flyer', hang: true }), cut('c2', [120, 280, 210, 250]), cut('c3', [680, 260, 320, 270], { edge: { right: [260, 530] } })),
  ];
  let resting = 0;
  for (let i = 0; i < 240; i += 1) {
    const scene = pick(i % 2 ? theatres : pages), ids = scene.actors.filter(({ kind }) => kind !== 'prop').map(({ id }) => id), { beats, camera, target } = wild(random, ids), shot = play(scene, beats, { camera }), story = JSON.stringify({ beats, camera, who: scene.actors.map((a) => a.box) });
    let last = null;
    for (const t of times) {
      const view = stage.cameraAt(shot, t);
      if (last) assert.ok(Math.hypot(view.x - last.x, view.y - last.y, (view.w - last.w) / 2) < 110, `${t} 秒镜头跳了一下：${story}`);
      last = view;
      if (!near(view, stage.cameraAt(shot, Math.max(0, t - 0.4))) || !near(view, stage.cameraAt(shot, Math.min(7, t + 0.4)))) continue;
      const [L, R, U, D] = [view.x - view.w / 2, view.x + view.w / 2, view.y - view.h / 2, view.y + view.h / 2];
      for (const id of ids) {
        const T = shot.tracks[id], moves = [...T.moves, ...(T.ride ? T.ride.moves : [])];
        if (pose(shot, id, t).alpha < 0.9 || moves.some((m) => (t > m.t0 - 0.1 && t < m.t1 + 0.5) || (m.act === 'exit' && t >= m.t0))) continue;
        const { l, r, u, d } = faceAt(shot, id, t);
        if (r - l < 8 || d - u < 8) continue;
        resting += 1;
        const all = l >= L - 4 && r <= R + 4 && u >= U - 4 && d <= D + 4, none = r <= L + 4 || l >= R - 4 || d <= U + 4 || u >= D - 4;
        assert.ok(all || (none && target !== 'all'), `${t} 秒 ${id} 只露了半张脸，或者没拍到：${story}`);
      }
    }
  }
  assert.ok(resting > 8000, `只看了 ${resting} 次`);
});

/** 纸偶的眼睛和嘴在银幕上的位置：0 是最左、最上，1 是最右、最下 */
function features(shot, id, t) {
  const T = shot.tracks[id], p = pose(shot, id, t), V = stage.cameraAt(shot, t), k = (p.scale || 1) * (p.far || 1);
  return [...T.a.eyes, T.a.mouth].map(([x, y]) => [(T.fx + p.x + (x - T.fx) * k * p.sx - V.x) / V.w + 0.5, (T.fy + p.y - p.lift + (y - T.fy) * k * p.sy - V.y) / V.h + 0.5]);
}

test('推近一个人：眼睛和嘴都在画面里，不被字幕盖住；脸长在身子上的螃蟹也一样', () => {
  for (const place of ['meadow', 'room', 'sea']) for (const names of [['螃蟹'], ['小兔', '螃蟹'], ['刺猬', '长颈鹿', '螃蟹'], ['小鸟', '小兔']]) names.forEach((name, i) => {
    const id = `c${i + 1}`, shot = play(theatre(place, ...names), [[id, 'talk', 2.5]], { captions: ['他们笑了。'], camera: [{ move: 'push', target: id, start: 0.5, seconds: 2, amount: 'big' }] });
    for (const [x, y] of features(shot, id, 6)) assert.ok(x > 0.03 && x < 0.97 && y > 0.03 && y < 0.86, `${place} ${names} 推近${name}：${x.toFixed(2)}，${y.toFixed(2)}`);
  });
});

test('镜头正在推近，有人从地里钻出来：钻出来以后整张脸都在画面里', () => {
  for (const target of [undefined, 'c2', 'all']) {
    const shot = play(theatre('meadow', '小兔', '刺猬', '螃蟹'), [['c1', 'look', 0.2], ['c2', 'enter', 1, undefined, { from: 'down' }], ['c2', 'talk', 3]], { captions: ['他们笑了。'], camera: [{ move: 'push', ...(target ? { target } : {}), start: 0.3, seconds: 2.5, amount: 'big' }] });
    for (const [x, y] of features(shot, 'c2', 4)) assert.ok(x > 0 && x < 1 && y > 0 && y < 0.86, `推近${target ?? '（没说是谁）'}：${x.toFixed(2)}，${y.toFixed(2)}`);
  }
});

test('镜头正在推近主角，又有人走上场：上了场就一直在画面里，不接着走出去', () => {
  for (const place of ['meadow', 'city']) for (const at of [1.5, 2.6]) for (const from of [undefined, 'left', 'right']) for (const first of [['c1', 'jump', 0.4], ['c1', 'run', 0.4, 'center'], ['c1', 'run', 0.4, 'left']]) {
    const shot = play(theatre(place, '小兔', '长颈鹿', '螃蟹', '刺猬'), [first, ['c4', 'enter', at, undefined, from ? { from } : {}], ['c1', 'cheer', 4.5]], { captions: ['他们笑了。'], camera: [{ move: 'push', target: 'c1', start: 0, seconds: 6, amount: 'medium' }] });
    for (const t of [4.6, 5.5, 6.8]) { const { hx } = stage.anchorAt(shot, 'c4', t), V = stage.cameraAt(shot, t); assert.ok(Math.abs(hx - V.x) < V.w / 2 - 6, `${place}，第 ${at} 秒${from ? `从${from === 'left' ? '左' : '右'}边` : ''}上场的刺猬，第 ${t} 秒不在画面里`); }
  }
});

test('轮到地上的东西演，镜头也把它拍进来：小芽冒出来、灯亮了，在字幕上面露出大半截，主角也不切掉一边；天上的星星自己闪，照旧推近', () => {
  const theatreWith = (thing, place) => puppets.scene({ characters: ['小兔', '刺猬'].map((name) => ({ name, appearance: LOOKS[name] })) }, { segmentId: 's', plot: `小兔和刺猬在一起。${thing}` }, { time: 'day', place });
  const run = (scene, move, act, effects = []) => play(scene, [['c1', 'talk', 0.2], ...act], { captions: ['他们笑了。'], camera: [{ move, target: 'c1', start: 0.2, seconds: 2, amount: 'big' }], effects });
  let looked = 0;
  for (const place of ['meadow', 'room', 'snow']) for (const move of ['push', 'follow']) for (const [thing, how] of [['土里冒出一棵小芽', 'appear'], ['地上放着一盏灯', 'glow'], ['地上有一封信', 'roll'], ['地上有一颗种子', 'sparkle'], ['地上有一把雨伞', 'float']]) {
    const scene = theatreWith(thing, place), prop = scene.actors.find(({ kind }) => kind === 'prop'), why = `${place} ${move} ${thing}`;
    assert.ok(prop, `${why}：台上没有这样东西`);
    const shot = how === 'sparkle' ? run(scene, move, [], [{ type: 'sparkle', at: prop.id, start: 3, seconds: 1.4 }]) : run(scene, move, [[prop.id, how, 3]]), calm = run(scene, move, []);
    if (prop.hang) continue; // 屋里的灯吊在天花板上
    for (const t of [5, 6, 7]) {
      const V = stage.cameraAt(shot, t), a = stage.anchorAt(shot, prop.id, t), me = stage.anchorAt(shot, 'c1', t), top = a.y - a.h / 2, y = (v) => (v - V.y) / V.h + 0.5, x = (v) => (v - V.x) / V.w + 0.5;
      assert.ok(y(top) > 0 && y(top + a.h * 0.7) < 0.88 && x(a.x - a.w / 2) > -0.01 && x(a.x + a.w / 2) < 1.01, `${why}，${t} 秒没拍全：上 ${y(top).toFixed(2)} 下 ${y(top + a.h * 0.7).toFixed(2)} 左 ${x(a.x - a.w / 2).toFixed(2)} 右 ${x(a.x + a.w / 2).toFixed(2)}`);
      assert.ok(x(me.x - me.w / 2) > -0.01 && x(me.x + me.w / 2) < 1.01, `${why}，${t} 秒主角被切掉一边`);
      for (const [fx, fy] of features(shot, 'c1', t)) assert.ok(fx > 0 && fx < 1 && fy > 0 && fy < 0.88, `${why}，${t} 秒主角的脸没拍全`);
      looked += 1;
    }
    assert.ok(near(stage.cameraAt(shot, 1.8), stage.cameraAt(calm, 1.8)), `${why}：还没轮到它，镜头就动了`);
  }
  assert.ok(looked >= 60, `只看了 ${looked} 次`);
  const sky = theatreWith('天上有一颗星星', 'meadow'), star = sky.actors.find(({ kind }) => kind === 'prop');
  assert.ok(star.hang);
  for (const t of [4, 5.5, 7]) assert.ok(near(stage.cameraAt(run(sky, 'push', [[star.id, 'glow', 3]]), t), stage.cameraAt(run(sky, 'push', []), t)), '星星自己闪，镜头照旧');
  const both = theatreWith('天上有一颗星星，土里冒出一棵小芽', 'meadow'), [up, low] = [true, false].map((high) => both.actors.find(({ kind, hang }) => kind === 'prop' && Boolean(hang) === high)), shot = run(both, 'push', [[low.id, 'appear', 2.6], [up.id, 'glow', 3]]);
  for (const t of [5, 6, 7]) { const V = stage.cameraAt(shot, t), a = stage.anchorAt(shot, up.id, t); assert.ok(a.y - a.h / 2 > V.y - V.h / 2 - 1, `${t} 秒镜头低下去看小芽，把正在闪的星星切掉了`); }
});

test('摔倒、往后退都不出画、不从别人身上穿过去', () => {
  const fallen = (box, faces) => pose(play(page(cut('c1', box, { faces })), [['c1', 'fall', 0.5]]), 'c1', 4).rot;
  assert.ok(fallen([330, 200, 260, 330], 'right') > 0.5 && fallen([330, 200, 260, 330], 'left') < -0.5, '往脸朝着的那边倒');
  assert.ok(fallen([740, 200, 240, 330], 'right') < -0.5 && fallen([20, 200, 240, 330], 'left') > 0.5, '那边就是画边，往另一边倒');
  for (const name of ['螃蟹', '刺猬']) {
    const shot = play(theatre('meadow', '小兔', name, '长颈鹿'), [['c2', 'walk', 0.5, 'back']]), at = (id, t) => shot.tracks[id].cx + pose(shot, id, t).x;
    assert.ok(times.every((t) => at('c1', t) < at('c2', t) && at('c2', t) < at('c3', t)), '退着退着穿过去了');
  }
});

test('低低地飘在旁边的也让一让：鱼游到中间，不停在海龟的脸前面；高高地飞在天上的，底下照样走', () => {
  const shot = play(theatre('deep', '小丑鱼', '海龟'), [['c1', 'swim', 0.5, 'center']]), [fish, turtle] = ['c1', 'c2'].map((id) => stage.anchorAt(shot, id, 6));
  assert.ok(Math.abs(fish.hx - turtle.hx) > 120, `鱼停在 ${Math.round(fish.hx)}，海龟的脸在 ${Math.round(turtle.hx)}`);
  const under = play(theatre('meadow', '小兔', '小鸟'), [['c2', 'fly', 0.2, 'up'], ['c1', 'walk', 2.5, 'center']]);
  assert.ok(Math.abs(under.tracks.c1.cx + pose(under, 'c1', 6).x - 500) < 40, '小鸟在天上，小兔照样走到中间');
});

test('去他身边，是往他跟前凑：本来就挨着的，不会为了「站到旁边」反倒退开', () => {
  const pages = [theatre('meadow', '小兔', '刺猬'), theatre('meadow', '小兔', '刺猬', '长颈鹿'), theatre('meadow', '小兔', '刺猬', '长颈鹿', '螃蟹'), page(cut('c1', [120, 200, 300, 330]), cut('c2', [330, 210, 280, 320], { z: 11 })), page(cut('c1', [40, 200, 260, 330]), cut('c2', [680, 210, 260, 320]))];
  for (const scene of pages) for (const { id } of scene.actors) for (const { id: to } of scene.actors) if (id !== to) for (const first of [[], [[to, 'walk', 0.2, 'center']]]) for (const action of ['walk', 'run', 'hop']) {
    const shot = play(scene, [...first, [id, action, 2, to]]), at = (who, t) => shot.tracks[who].cx + pose(shot, who, t).at[0], gap = (t) => Math.abs(at(id, t) - at(to, t));
    assert.ok(gap(6.5) < gap(1.95) + 16, `${id} ${action} 到 ${to} 身边，从 ${Math.round(gap(1.95))} 走到了 ${Math.round(gap(6.5))}`);
  }
});

test('立着的伞也让一让：小小的蚂蚁不停在伞后头，高高的小兔站在伞后面照样看得见脸', () => {
  const rainy = (...people) => puppets.scene({ characters: people.map(([name, appearance]) => ({ name, appearance })) }, { segmentId: 's', plot: `${people.map(([name]) => name).join('和')}撑开一把雨伞。` }, { time: 'day', place: 'meadow' });
  const far = (scene) => { const shot = play(scene, [['c1', 'run', 0.4, 'center']]), umbrella = shot.tracks.p_umbrella; assert.ok(umbrella, '台上有伞'); return Math.abs(shot.tracks.c1.cx + pose(shot, 'c1', 6).x - umbrella.cx); };
  const ants = ['豆豆', '蚂蚁爸爸', '蚂蚁妈妈', '蚂蚁爷爷'].map((name) => [name, '黑色的小蚂蚁']);
  for (const n of [3, 4]) assert.ok(far(rainy(...ants.slice(0, n))) > 90, `${n} 只蚂蚁`);
  assert.ok(far(rainy(['小兔', LOOKS.小兔], ['刺猬', LOOKS.刺猬])) < 60);
});

test('没说去哪儿的走和跑，停下来整个人都在画面里：走到边上就停，走不开就掉头或者在原地演', () => {
  const scenes = [theatre('meadow', '小兔', '刺猬', '长颈鹿'), theatre('city', '汽车', '小兔'), page(cut('c1', [40, 160, 340, 370], { faces: 'left' }), cut('c2', [560, 200, 400, 330], { faces: 'right' })), page(cut('c1', [20, 60, 940, 480]))];
  for (const scene of scenes) for (const { id } of scene.actors) for (const actor of [id, 'all']) for (const action of ['walk', 'run', 'hop', 'roll']) {
    const shot = play(scene, [[actor, action, 0.2], [actor, action, 2.2], [actor, action, 4.2]]), { frame, tracks: { [id]: T } } = shot;
    for (const t of [2.1, 4.1, 6.5]) { const x = T.cx + pose(shot, id, t).at[0], half = T.W * (T.flat ? 0.5 : 0.25); assert.ok(x - half > frame.L - 1 && x + half < frame.R + 1, `${id} ${action} 到了 ${Math.round(x)}`); }
  }
});

const middle = (shot, id, t) => shot.tracks[id].cx + pose(shot, id, t).x;

test('说了去左边、右边，就往那边走：那边站着人就在旁边停下，挤不过去就少走几步，不反着走', () => {
  for (const names of [['小兔', '刺猬'], ['小兔', '刺猬', '长颈鹿'], ['长颈鹿', '小兔', '汽车', '刺猬']]) for (const from of names.keys()) for (const back of [false, true]) for (const [to, way] of [['left', -1], ['right', 1]]) {
    const ids = names.map((_, i) => `c${((i + from) % names.length) + 1}`), order = back ? ids.reverse() : ids, shot = play(theatre('meadow', ...names), order.map((id, i) => [id, 'walk', 0.4 + i * 1.5, to]));
    order.forEach((id, i) => { const [a, b] = [0.35, 1.85].map((t) => middle(shot, id, t + i * 1.5)); assert.ok((b - a) * way > -45, `${order.map((q) => shot.tracks[q].a.name).join('、')}先后去 ${to}，${shot.tracks[id].a.name}从 ${Math.round(a)} 走到了 ${Math.round(b)}`); });
  }
});

test('两个人一起去中间：一左一右走到一块儿，还对着正中间；第三个人站在中间，就不往他身上挤', () => {
  for (const names of [['小兔', '刺猬'], ['长颈鹿', '小兔'], ['蚂蚁', '刺猬']]) for (const beats of [[['all', 'walk', 0.4, 'center']], [['c1', 'walk', 0.4, 'center'], ['c2', 'walk', 0.4, 'center']]]) {
    const shot = play(theatre('meadow', ...names), beats), apart = (t) => middle(shot, 'c2', t) - middle(shot, 'c1', t);
    assert.ok(apart(4) < apart(0) - 40 && apart(4) > 120, `${names} 隔着 ${Math.round(apart(4))}`);
    assert.ok(Math.abs((middle(shot, 'c1', 4) + middle(shot, 'c2', 4)) / 2 - shot.frame.x) < 20, `${names} 没走到正中间`);
  }
  const three = play(theatre('meadow', '小兔', '长颈鹿', '刺猬'), [['c1', 'walk', 0.4, 'center'], ['c3', 'walk', 0.4, 'center']]);
  for (const id of ['c1', 'c3']) assert.ok(Math.abs(middle(three, id, 4) - middle(three, 'c2', 4)) > 90, `${id} 站到长颈鹿身上了`);
});

test('小蜗牛的脸在最前头，不在身子正中：从它身边走过去的，不停在它脸前面', () => {
  for (const names of [['蜗牛', '小兔'], ['蜗牛', '蚂蚁'], ['蜗牛', '蚂蚁', '刺猬'], ['小兔', '蜗牛', '蚂蚁']]) for (const id of names.map((_, i) => `c${i + 1}`).filter((id, i) => names[i] !== '蜗牛')) for (const to of ['center', 'left', 'right', 'c1', 'c2', undefined]) {
    if (to === id) continue;
    const snail = `c${names.indexOf('蜗牛') + 1}`, shot = play(theatre('meadow', ...names), [[id, 'walk', 0.4, to]]), T = shot.tracks[id];
    if (T.a.z > shot.tracks[snail].a.z) assert.ok(Math.abs(stage.anchorAt(shot, snail, 4).mouth[0] - middle(shot, id, 4)) > T.W * T.a.wide * 0.5, `${T.a.name}去 ${to}，挡住了小蜗牛的脸`);
  }
});

test('脸伸在身子前头的（骆驼、乌龟、蜗牛）走到哪儿，自己的脸都不贴到别人脸上，也不伸到画边上', () => {
  for (const names of [['骆驼', '小兔'], ['刺猬', '骆驼'], ['乌龟', '蜗牛'], ['小兔', '乌龟', '蜗牛'], ['蜗牛', '小兔', '骆驼'], ['小兔', '乌龟', '长颈鹿', '刺猬']]) for (const [i, name] of names.entries()) for (const action of ['walk', 'run', 'slide']) for (const to of ['left', 'center', 'right', undefined, ...names.map((_, k) => `c${k + 1}`)]) {
    const id = `c${i + 1}`; if (!/骆驼|乌龟|蜗牛/.test(name) || to === id) continue;
    const shot = play(theatre('meadow', ...names), [[id, action, 0.4, to]]), face = (one) => stage.anchorAt(shot, one, 4).mouth, [x, y] = face(id), where = `${names} 里的${name} ${action} 去 ${to}`;
    assert.ok(x > 60 && x < 940, `${where}，脸到了画边上 ${Math.round(x)}`);
    for (const other of names.map((_, k) => `c${k + 1}`)) if (other !== id) { const [u, v] = face(other); assert.ok(Math.hypot(x - u, y - v) > 95, `${where}，和${names[other.slice(1) - 1]}脸贴脸了`); }
  }
});

test('四个人站满了，又没说去哪儿：走几步就停，不插到两个人中间挡着脸；跑起来的照样跑远', () => {
  const names = ['小兔', '刺猬', '长颈鹿', '螃蟹'], go = (id, action) => { const shot = play(theatre('meadow', ...names), [[id, action, 0.4]]), x = (one) => middle(shot, one, 4); return { far: Math.abs(x(id) - middle(shot, id, 0)), gap: Math.min(...names.map((_, k) => `c${k + 1}`).filter((one) => one !== id).map((one) => Math.abs(x(one) - x(id)))) }; };
  for (const id of ['c1', 'c2', 'c3', 'c4']) for (const action of ['walk', 'hop']) { const { far, gap } = go(id, action); assert.ok(far > 40 && gap > 140, `${names[id.slice(1) - 1]} ${action} 走了 ${Math.round(far)}，离最近的人 ${Math.round(gap)}`); }
  assert.ok(go('c1', 'run').far > 250);
});

test('骑在别人背上的，底下的走到哪儿他跟到哪儿；自己写了去处就按自己的；挨着站的各走各的', () => {
  const dragon = cut('c1', [120, 250, 380, 270]), bee = cut('c2', [240, 190, 120, 130], { z: 11 }), rabbit = cut('c3', [700, 330, 120, 190]);
  const apart = (shot, t) => { const [a, b] = ['c1', 'c2'].map((id) => pose(shot, id, t)); return Math.hypot(b.at[0] - a.x, b.at[1] - a.y + a.lift); };
  for (const [action, to] of [['fly', 'right'], ['fly', 'up'], ['walk', 'center'], ['run', undefined]]) {
    const shot = play(page(dragon, bee, rabbit), [['c1', action, 0.3, to], ['c2', 'cheer', 2.5]]), { x, y } = pose(shot, 'c1', 5);
    assert.ok(Math.hypot(x, y) > 80 && times.every((t) => apart(shot, t) < 45), `${action} ${to ?? ''}：背上的没跟住`);
    assert.deepEqual([...pose(shot, 'c3', 5).at], [0, 0], '站在旁边的跟着走了');
    assert.ok(stage.anchorAt(shot, 'c2', 5).top > shot.frame.T - 1, '驮着人飞上去，背上的头出画了');
  }
  const off = play(page(dragon, bee, rabbit), [['c2', 'hop', 0.3, 'right'], ['c1', 'walk', 3, 'center']]);
  assert.ok(pose(off, 'c2', 2).at[0] > 200, '自己说了往右跳');
  assert.ok(Math.abs(pose(off, 'c2', 6).at[0] - pose(off, 'c2', 2.8).at[0]) < 1, '下来了，就不再跟着走');
  const team = play(page(dragon, bee, rabbit), [['all', 'fly', 0.3, 'center']]);
  assert.ok(times.every((t) => apart(team, t) < 45), '大家一起走，背上的还坐在背上');
  const turned = play(page({ ...dragon, box: [500, 250, 380, 270], foot: [690, 520], faces: 'right' }, { ...bee, box: [620, 190, 120, 130], foot: [680, 320] }), [['c1', 'walk', 0.3, 'left']]);
  assert.equal(pose(turned, 'c2', 4).face, pose(turned, 'c1', 4).face, '底下的掉头，背上的也掉头');
  const beside = page(dragon, cut('c2', [440, 330, 120, 190], { z: 11 }));
  assert.deepEqual([...pose(play(beside, [['c1', 'walk', 0.3, 'left']]), 'c2', 4).at], [0, 0], '并排站着、只挡住一点的，不算骑着');
  for (const scene of [theatre('meadow', '小兔', '刺猬'), ...Object.values(stage.scenes)]) assert.ok(play(scene, []).list.every((T) => !T.ride), '纸偶戏和样书里没有骑着的');
});

test('画边上只画了半截的：转圈换成左右摇，跳舞也不转身，不打滚；没说去哪儿就留在原地；走开的时候不翻面', () => {
  const scene = page(cut('c1', [0, 150, 280, 380], { faces: 'right', edge: { left: [150, 530] } }), cut('c2', [560, 250, 200, 280]));
  for (const action of ['spin', 'dance', 'roll', 'walk', 'hop']) for (const actor of ['c1', 'all']) {
    const shot = play(scene, [[actor, action, 0.3, undefined, { seconds: 2 }]]);
    for (const t of times) { const p = pose(shot, 'c1', t); assert.ok(Math.cos(p.turn) > 0.999 && Math.abs(p.spin) < 0.01 && p.at[0] === 0, `${actor} ${action} ${t} 秒露馅了`); }
    assert.ok(times.some((t) => Math.abs(pose(shot, 'c1', t).rot) > 0.03 || pose(shot, 'c1', t).lift > 5), `${action} 什么都没演`);
  }
  assert.ok(times.some((t) => Math.cos(pose(play(scene, [['c2', 'spin', 0.3]]), 'c2', t).turn) < 0), '全身都在画里的照样转圈');
  const away = play(scene, [['c1', 'walk', 0.3, 'center'], ['c1', 'walk', 3, 'left']]);
  assert.ok(pose(away, 'c1', 2.5).at[0] > 100 && times.every((t) => pose(away, 'c1', t).flip === 1));
});

test('纸偶吓一跳只跳起来一点点；变大、跳到高处，头都不顶出画面', () => {
  const top = (shot) => Math.max(...times.map((t) => pose(shot, 'c1', t).lift));
  for (const name of ['小兔', '螃蟹', '长颈鹿']) {
    const scene = theatre('meadow', name, '刺猬'), startled = top(play(scene, [['c1', 'startle', 0.5]])), jumped = top(play(scene, [['c1', 'jump', 0.5]]));
    assert.ok(startled > 8 && startled < jumped * 0.45, `${name}吓一跳跳了 ${Math.round(startled)}，跳一下是 ${Math.round(jumped)}`);
  }
  for (const scene of [theatre('forest', '长颈鹿'), theatre('forest', '小兔', '刺猬'), page(cut('c1', [300, 70, 330, 450]))]) {
    const shot = play(scene, [['c1', 'grow', 0.2], ['c1', 'grow', 2], ['c1', 'cheer', 4]]), T = shot.tracks.c1;
    assert.ok(pose(shot, 'c1', 3.8).scale > 1.05 && stage.anchorAt(shot, 'c1', 3.8).top > shot.frame.T - T.H * 0.12, '变大以后头出画了');
    assert.ok(times.every((t) => stage.anchorAt(shot, 'c1', t).top > shot.frame.T - T.H * 0.24), '变大以后再跳，半个头跳出去了');
  }
});

/** 这几个字在原文里从第几个到第几个，算作一件正在演的事 */
const acting = (story, ...words) => words.flatMap((word) => Array.from(story.matchAll(word), ({ index }) => [index, index + word.length, word]));

test('字幕先留正在演的那几句；一句太长就按逗号切开，挑装得下的小句，不改写，引号成对；不说演了什么，和以前一样', () => {
  const text = '清晨，小兔推开了木门。门外的草地上落满了金色的叶子。小兔跳上了石头。她说：“今天的风真大呀！”远处的山坡静悄悄的，云也慢慢地走。小兔抱着篮子回家了。';
  const plain = stage.captionsFrom(text, 6, ['小兔']), acted = stage.captionsFrom(text, 6, ['小兔'], acting(text, '叶子', '跳'));
  assert.deepEqual([...stage.captionsFrom(text, 6, ['小兔'], [])], [...plain]);
  assert.ok(!plain.includes('门外的草地上落满了金色的叶子。') && acted.includes('门外的草地上落满了金色的叶子。') && acted.includes('小兔跳上了石头。'), acted.join());
  const long = '他们用身体挡住风雨，阿球张开小刺，团团撑起一片大叶子，两个好朋友紧紧靠在一起，谁也不肯先回家去。', line = stage.captionsFrom(`天黑了。${long}`, 5, ['阿球', '团团'], acting(`天黑了。${long}`, '撑')).at(-1);
  assert.ok(line.includes('团团撑起一片大叶子') && long.includes(line) && !/[，；]$/.test(line), line);
  const said = '小熊想了很久很久，说：“我要把这颗星星送给你，你把它挂在窗边吧，这样就不怕黑了。”然后他就跑开了，跑得比风还快，一眨眼就不见了。';
  for (const act of ['送', '挂', '跑', '说']) for (const seconds of [3, 4, 5, 6]) for (const part of stage.captionsFrom(said, seconds, ['小熊'], acting(said, act))) {
    assert.ok(said.includes(part.replace(/……$|^“|”$/g, '')), `改写了原文：${part}`);
    if (part.includes(act)) assert.equal([...part].filter((c) => c === '“').length, [...part].filter((c) => c === '”').length, `引号不成对：${part}`);
  }
  /* 学生刚改的那一句正在演，就看得到它；同一件事说了两遍的，不挤掉别的事 */
  const changed = '米粒剪了一轮圆圆的纸月亮，阿寅高兴地跳起来，伸手去抱月亮。阿寅小声说：“对不起，我不该吃掉你。”米粒笑着说：“没关系，我们做朋友吧。”';
  assert.deepEqual([...stage.captionsFrom(changed, 5, ['阿寅', '米粒'], acting(changed, '跳起来', '说', '笑'))], ['阿寅高兴地跳起来', '米粒笑着说：“没关系，我们做朋友吧。”']);
  /* 话和说话的人连在一起，不会只剩一句「小水獭问。」 */
  const asked = '一只小水獭从河边探出头来。“你怎么啦？”小水獭问。点点说：“我迷路了，我找不到回家的路了，天也快要黑了。”';
  assert.deepEqual([...stage.captionsFrom(asked, 3, ['点点', '小水獭'], acting(asked, '问'))], ['“你怎么啦？”小水獭问。']);
  const calling = '雨下得很大，树叶沙沙地响着，小路上一个人也没有了。月亮婆婆从云后面探出头，轻轻地说：“阿橙，你每天晚上都来送信，这封信，也许就是寄给你的呀。”';
  for (const seconds of [3, 4, 5]) assert.ok(![...stage.captionsFrom(calling, seconds, ['阿橙', '月亮婆婆'], acting(calling, '说'))].some((line) => line.endsWith('“阿橙”')), '话只剩一声名字，不如不要');
  /* 话只说了一半的也是半句：时间不够，宁可念快一点，也让他说完 */
  for (const [story, seconds, want, ...acts] of [['小豆豆依偎在妈妈身边。萤火虫说：“有了这颗石头，我们再也不怕黑了。”', 5, ['小豆豆依偎在妈妈身边。', '萤火虫说：“有了这颗石头，我们再也不怕黑了。”'], '依偎', '说'], ['小杏小声说：“我怕落下以后，就找不到回家的路了。”', 3.2, ['小杏小声说：“我怕落下以后，就找不到回家的路了。”'], '说'], ['小雨公主把王冠上的水珠轻轻地擦干净了。', 2.8, ['小雨公主把王冠上的水珠轻轻地擦干净了。'], '擦']]) assert.deepEqual([...stage.captionsFrom(story, seconds, ['小豆豆', '萤火虫', '小杏', '小雨公主'], acting(story, ...acts))], want);
  /* 「小啾说，」「“壮壮，”」单独一行，看不出说了什么；从话的中间切开的，两头补上引号 */
  const talking = '“我也怕高，”小啾说，“我从来没飞过那么高，可是和你在一起，我愿意试一试。”他们看着对方，手拉着手，一起站到了窗台上，风轻轻地吹过来。';
  for (const seconds of [3, 4, 5, 6]) for (const line of stage.captionsFrom(talking, seconds, ['小啾', '阿飘'], acting(talking, '说', '看着'))) assert.ok(!/说$|^“?小啾”?$/.test(line) && /^[^”]*(“[^“”]*”[^“”]*)*$/.test(line), line);
  const called = '“壮壮，”旧沙发忽然轻轻地说，“我记得你第一次在我身上翻跟头，摔了个屁股墩儿。”壮壮笑了，眼睛却有点湿。沙发抖了抖坐垫，掉出一颗玻璃弹珠。';
  for (const seconds of [3, 4, 5, 6]) assert.ok(![...stage.captionsFrom(called, seconds, ['壮壮', '旧沙发'], acting(called, '说', '笑', '抖了抖'))].some((line) => /^“?壮壮，?”?$|说$/.test(line)));
  /* 只有两秒多：宁可念快一点，也要一句完整的；再不行挑一小句说得清是谁的；都不行才切短，不从一个词中间切开 */
  for (const [story, seconds, names, want] of [
    ['贝壳姐姐教他们唱一首歌。海马弟弟小声跟着唱，声音越来越大，最后连泡泡也唱起来了。', 2.3, ['贝壳姐姐', '海马弟弟', '泡泡'], '贝壳姐姐教他们唱一首歌。'],
    ['第二天早上，小夏把一颗小小的星星种子种在了窗台上的花盆里面。', 2.4, ['小夏'], '第二天早上……'],
    ['第二天早上，小夏推开了窗户，看见花盆里冒出了一颗绿绿的小芽。', 2.2, ['小夏'], '小夏推开了窗户'],
    ['越来越多的小鱼和贝壳被灯光吸引过来，海沟变得热热闹闹，大家都舍不得回家。', 2.2, ['小黄'], '大家都舍不得回家。'],
    ['老师决定不把那把咯吱咯吱响的旧椅子换掉了因为大家都喜欢它的声音呀。', 2, ['老师'], '老师决定不把那把咯吱咯吱响……'],
    ['雪狐阿雪轻轻蹭了蹭点点的脸颊：“别怕，我小时候也不敢跳。你闭上眼睛，想象自己是一只飞鸟，风会托着你。”', 2.6, ['点点', '雪狐阿雪'], '雪狐阿雪轻轻蹭了蹭点点的脸颊'],
  ]) assert.deepEqual([...stage.captionsFrom(story, seconds, names)], [want]);
  assert.deepEqual([...stage.captionsFrom('…'.repeat(80), 5, [])], []);
  for (const seconds of [1, 2]) assert.ok(stage.captionsFrom(long, seconds, ['阿球']).length === 1, '再短也有一句');
});

test('字幕不停在才起了个头的地方：「灯一亮，」「走着走着，」连着后面一起放，「“我……”」后面还有话就不单放；时间太短，也留说得清是谁的那半句', () => {
  const lamp = '咪咪想了想，从黄色小挎包里掏出一盏圆滚滚的小夜灯。灯一亮，暖黄色的光就跳了出来。“这把小夜灯借给你吧，”咪咪笑着说，“它是我最喜欢的灯，有它在，黑夜就不可怕了。”';
  assert.equal([...stage.captionsFrom(lamp, 6, ['咪咪', '大灰狼阿呜'], acting(lamp, '一亮', '说'))][0], '灯一亮，暖黄色的光就跳了出来。');
  const walking = '走着走着，它们遇见了小刺猬和小松鼠。小刺猬背上的刺扎了几片树叶，小松鼠抱着一个空篮子。';
  for (const seconds of [2, 2.4, 3, 4, 6]) assert.ok(![...stage.captionsFrom(walking, seconds, ['小刺猬', '小松鼠'], acting(walking, '走着走着', '遇见'))].includes('走着走着'), `${seconds} 秒`);
  const shy = '小刺猬缩成一团。他小声说：“我……我害怕剪刀咔嚓咔嚓的声音。”';
  for (const seconds of [3, 4, 5]) assert.ok(![...stage.captionsFrom(shy, seconds, ['小刺猬'], acting(shy, '缩成', '说'))].some((line) => /我……”?$/.test(line)), `${seconds} 秒`);
  assert.equal([...stage.captionsFrom(shy, 5, ['小刺猬'], acting(shy, '缩成', '说'))].at(-1), '“我害怕剪刀咔嚓咔嚓的声音。”');
  const board = '夜里，小雨凑近一看，木牌子上面写着：明天早上就要砍掉这棵树。';
  for (const [story, seconds, name, want] of [['小刺猬挂起一块木牌子：刺猬理发店。', 2, '小刺猬', '小刺猬挂起一块木牌子'], [board, 2, '小雨', '小雨凑近一看……'], [board, 3.4, '小雨', '木牌子上面写着：明天早上就要砍掉这棵树。']]) assert.deepEqual([...stage.captionsFrom(story, seconds, [name])], [want]);
});

test('轻轻地走、小小地跳，没说去哪儿的，只走一半远；说了去哪儿的，照样走到', () => {
  for (const place of ['meadow', 'room']) for (const act of ['walk', 'hop', 'run']) {
    const scene = theatre(place, '小兔'), gone = (amount, to) => Math.abs(pose(play(scene, [['c1', act, 0.5, to, { amount }]]), 'c1', 5).x), [little, usual] = [gone('small'), gone('medium')];
    assert.ok(usual > 60 && Math.abs(little / usual - 0.5) < 0.05, `${place} ${act}：${Math.round(little)}，平常 ${Math.round(usual)}`);
    assert.ok(Math.abs(gone('small', 'left') - gone('medium', 'left')) < 1, `${place} ${act}：说了往左走`);
  }
});

test('先看后面再看前面，还是同一个画面；三本样书的片子不受这些规矩影响', () => {
  const random = dice(7);
  for (const scene of [theatre('mountain', '小兔', '刺猬', '小鸟'), page(cut('c1', [120, 250, 380, 270]), cut('c2', [240, 190, 120, 130], { z: 11 }))]) for (let i = 0; i < 12; i += 1) {
    const ids = scene.actors.map(({ id }) => id), { beats, camera } = wild(random, ids), look = (shot, t) => JSON.stringify([stage.cameraAt(shot, t), ...ids.map((id) => pose(shot, id, t))], (_, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v));
    const [forward, backward] = [play(scene, beats, { camera }), play(scene, beats, { camera })], seen = times.map((t) => look(forward, t));
    assert.deepEqual([...times].reverse().map((t) => look(backward, t)).reverse(), seen);
  }
  for (const { segments } of SAMPLE_FILM_BOOKS) for (const { script, scene } of segments) {
    const shot = stage.compileShot({ ...script, scene });
    for (const { id } of shot.list) for (let t = 0; t < shot.seconds; t += 0.5) { const p = pose(shot, id, t); assert.ok(p.far === 1 && p.land === 0 && !p.ride, `样书 ${scene} 的 ${id} 被重新排了位置`); }
  }
});
