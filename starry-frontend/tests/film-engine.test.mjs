import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { SAMPLE_FILM_BOOKS, creditsOf, filmOf } from '../src/lib/animation/books.ts';
import { ACTIONS, CAMERA_MOVES, EFFECTS, MOODS, TRANSITIONS } from '../src/lib/animation/film-script.mjs';

/**
 * 放映引擎的「排戏」部分（不画图）：剧本写了什么，演员就真的动什么；画面只由剧本和时间决定。
 * 引擎是课件和片场共用的普通脚本，这里照浏览器的加载顺序读进来。
 */
const COURSEWARE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'courseware');
const read = (...at) => fs.readFileSync(path.join(COURSEWARE, ...at), 'utf8');
const box = vm.createContext({ console });
box.self = box;
for (const file of ['shared/starry-stage.js', 'shared/starry-sound.js', ...['cat', 'race', 'color', 'dino'].map((id) => `lesson3/pack-${id}.js`)]) vm.runInContext(read(file), box);
const engine = box.StarryStage;
engine.registerPack();

const firstCut = (book) => filmOf(book, { segments: book.segments.map((segment) => segment.script) }, creditsOf(book, '小导演'));
const FILMS = SAMPLE_FILM_BOOKS.map((book) => ({ book, film: engine.compileFilm(firstCut(book)) }));
const segments = SAMPLE_FILM_BOOKS.flatMap((book) => book.segments.map((segment) => ({ book, segment, label: `《${book.title}》第 ${segment.order} 段` })));

/** 两个姿势差多少：1 大约是看得出来的一点点动 */
const SCALE = { x: 6, y: 6, lift: 6, rot: 0.03, spin: 0.05, turn: 0.2, sx: 0.02, sy: 0.02, scale: 0.03, bend: 0.02, lean: 0.02, blink: 0.4, grin: 0.5, wide: 0.3, mouth: 0.25, alpha: 0.1, gray: 0.15, glow: 0.15, melt: 0.1, flip: 0.3, reveal: 0.1, hued: 0.15 };
function gap(a, b) {
  let sum = 0;
  for (const key of Object.keys(SCALE)) sum += Math.abs((a[key] ?? 0) - (b[key] ?? 0)) / SCALE[key];
  for (const joint of new Set([...Object.keys(a.j), ...Object.keys(b.j)])) sum += Math.abs((a.j[joint] ?? 0) - (b.j[joint] ?? 0)) / 0.06;
  return sum;
}

test('剧本里能写的动作、镜头、气氛、效果、转场，放映机都会演', () => {
  const missing = (words, known) => Object.keys(words).filter((word) => !known.includes(word));
  assert.deepEqual(missing(ACTIONS, engine.ACTIONS), []);
  assert.deepEqual(missing(MOODS, engine.MOODS), []);
  assert.deepEqual(missing(EFFECTS, engine.EFFECTS), []);
  assert.deepEqual(missing(TRANSITIONS, engine.TRANSITIONS), []);
  const lens = (move) => engine.compileShot({ scene: 'race-2', seconds: 6, beats: [], camera: [{ move, target: 'orange', start: 1, seconds: 3, amount: 'medium' }] });
  const still = lens('still');
  for (const move of Object.keys(CAMERA_MOVES)) {
    const shot = lens(move);
    const moved = Math.max(...[1.3, 1.8, 2.4, 3, 3.6].map((t) => { const a = engine.cameraAt(shot, t), b = engine.cameraAt(still, t); return Math.hypot(a.x - b.x + a.sx, a.y - b.y + a.sy, a.w - b.w); }));
    if (move === 'still') assert.equal(moved, 0); else assert.ok(moved > 2, `镜头「${CAMERA_MOVES[move]?.label ?? move}」没有动`);
  }
});

test('片子里要响的每个声音都有', () => {
  const names = new Set([...read('shared', 'starry-sound.js').matchAll(/^ {6}(\w+): \(t/gm)].map((match) => match[1]));
  assert.ok(names.size > 35);
  const everything = engine.compileShot({ scene: 'race-2', seconds: 60, beats: engine.ACTIONS.map((action, i) => ({ actor: 'orange', action, start: i, seconds: 1 })), effects: engine.EFFECTS.map((type) => ({ type, start: 0, seconds: 2 })) });
  assert.deepEqual([...new Set(everything.cues.map((cue) => cue.name))].filter((name) => !names.has(name)), []);
  for (const { film } of FILMS) assert.deepEqual([...new Set(film.cues.map((cue) => cue.name))].filter((name) => !names.has(name)), []);
});

test('三本样书：每一段的画面、演员和剧本都对得上，双击网页也读得到图', () => {
  for (const { segment, label } of segments) {
    const scene = engine.scenes[segment.scene];
    assert.ok(scene, `${label} 没有画面`);
    const onStage = [...scene.actors.map((actor) => actor.id), ...(scene.groups ?? []).map((group) => group.id)];
    for (const actor of segment.cast.filter((item) => item.kind !== 'place')) assert.ok(onStage.includes(actor.id), `${label} 的画面里没有「${actor.name}」`);
    // 图片都写在脚本里：本地双击打开时，单独的图片文件会让画布不能录像
    for (const picture of [scene.bg, ...scene.actors.flatMap((actor) => [actor.img, ...(actor.lids ?? [])])]) assert.match(picture, /^data:image\//, label);
  }
});

test('剧本上的每个动作都看得见：去掉它，画面就不一样', () => {
  for (const { segment, label } of segments) {
    const { scene, script } = segment;
    const whole = engine.compileShot({ ...script, scene });
    script.beats.forEach((beat, index) => {
      const without = engine.compileShot({ ...script, scene, beats: script.beats.filter((_, i) => i !== index) });
      const who = beat.actor === 'all' ? segment.cast.map((actor) => actor.id).filter((id) => whole.tracks[id]) : [beat.actor];
      if (!who.some((id) => whole.tracks[id])) return assert.ok(whole.groups[beat.actor]?.beats.length || whole.page.some((item) => item.action === beat.action), `${label}「${beat.actor}」没人演`);
      const seen = Math.max(...who.filter((id) => whole.tracks[id]).flatMap((id) => [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map((u) => { const t = beat.start + beat.seconds * u; return gap(engine.poseAt(whole, id, t), engine.poseAt(without, id, t)); })));
      return assert.ok(seen > 1, `${label}「${beat.actor} ${beat.action}」演了等于没演（${seen.toFixed(2)}）`);
    });
  }
});

test('不管谁来演哪个动作，姿势都正常，会动的角色都真的动起来', () => {
  for (const [id, scene] of Object.entries(engine.scenes)) {
    const rest = engine.compileShot({ scene: id, seconds: 6, beats: [] });
    for (const actor of scene.actors.filter((item) => item.kind !== 'part')) {
      for (const action of engine.ACTIONS) {
        const shot = engine.compileShot({ scene: id, seconds: 6, beats: [{ actor: actor.id, action, start: 0.5, seconds: 2 }] });
        let most = 0;
        for (let t = 0; t <= 6; t += 0.25) {
          const pose = engine.poseAt(shot, actor.id, t);
          const numbers = [...Object.keys(SCALE).map((key) => pose[key] ?? 0), ...Object.values(pose.j)];
          assert.ok(numbers.every(Number.isFinite) && pose.scale > 0, `${id} ${actor.name} ${action} 在 ${t} 秒姿势不对`);
          most = Math.max(most, gap(pose, engine.poseAt(rest, actor.id, t)));
        }
        if (['character', 'vehicle', 'flyer'].includes(actor.kind) && action !== 'color' && !(action === 'gray' && actor.hue)) assert.ok(most > 1, `${id} 的「${actor.name}」演「${ACTIONS[action]?.label ?? action}」看不出动作（${most.toFixed(2)}）`);
      }
    }
  }
});

test('整页插画的书没有单独的演员：动作换成整页一起动，四边不会露出来', () => {
  const flat = { id: 'page', w: 1000, h: 562.5, bg: '', actors: [], soft: [] };
  for (const action of engine.ACTIONS) {
    const shot = engine.compileShot({ seconds: 4, beats: [{ actor: 'hero', action, start: 0.5, seconds: 2, amount: 'big', to: 'left' }] }, flat);
    let most = 0;
    for (let t = 0; t <= 4; t += 0.05) {
      const page = engine.pageAt(shot, t);
      most = Math.max(most, Math.abs(page.x) + Math.abs(page.y) + Math.abs(page.rot) * 300 + Math.abs(page.z - 1) * 100 + page.gray + page.wash);
      for (const [x, y] of [[0, 0], [1000, 0], [0, 562.5], [1000, 562.5]]) { // 画面的四个角，换算回原画上的位置
        const dx = x - page.x - 500, dy = y - page.y - 281.25, c = Math.cos(page.rot) / page.z, s = Math.sin(page.rot) / page.z;
        const u = 500 + dx * c + dy * s, v = 281.25 - dx * s + dy * c;
        assert.ok(u > -0.5 && u < 1000.5 && v > -0.5 && v < 563, `「${ACTIONS[action]?.label ?? action}」在 ${t.toFixed(2)} 秒露出了画外`);
      }
    }
    if (action !== 'hold' && action !== 'shake') assert.ok(most > 0.9, `「${ACTIONS[action]?.label ?? action}」整页没有动`); // 停住本来就不动，抖动由镜头来演
  }
});

test('学生自己剪的角色是一整片：不知道脸朝哪边就不翻面，点头张望时上半身会弯', () => {
  const act = (faces, action, to) => {
    const bear = { id: 'bear', name: '小熊', kind: 'character', flat: true, faces, z: 10, box: [600, 200, 160, 300], foot: [680, 496], img: '' };
    const shot = engine.compileShot({ seconds: 4, beats: [{ actor: 'bear', action, to, start: 0.5, seconds: 2 }] }, { id: 'mine', w: 1000, h: 562.5, bg: '', soft: [], actors: [bear] });
    return Array.from({ length: 41 }, (_, i) => engine.poseAt(shot, 'bear', i / 10));
  };
  assert.ok(act('front', 'walk', 'left').every((pose) => pose.flip === 1 && Number.isFinite(pose.x)));
  assert.ok(act('front', 'walk', 'left').some((pose) => pose.x < -100), '还是要走过去');
  assert.ok(act('right', 'walk', 'left').some((pose) => pose.flip < 0), '知道脸朝右，往左走就转身');
  for (const action of ['nod', 'look', 'talk', 'sleep']) assert.ok(Math.max(...act('front', action).map((pose) => Math.abs(pose.j.head ?? 0))) > 0.05, action);
});

test('同一份剧本、同一个时刻，永远是同一个画面：先看后面再看前面也一样', () => {
  for (const { book, film } of FILMS) {
    const again = engine.compileFilm(firstCut(book));
    film.shots.forEach((shot, index) => {
      const times = Array.from({ length: 25 }, (_, i) => (i * shot.seconds) / 24);
      const look = (target, t) => JSON.stringify([engine.cameraAt(target, t), ...target.list.map((track) => engine.poseAt(target, track.id, t))]);
      const forward = times.map((t) => look(shot, t));
      const shuffled = times.map((t, i) => [t, i]).sort((a, b) => ((a[1] * 7) % 25) - ((b[1] * 7) % 25));
      for (const [t, i] of shuffled) assert.equal(look(again.shots[index], t), forward[i], `《${book.title}》第 ${index + 1} 段 ${t.toFixed(2)} 秒`);
    });
  }
});

test('没写离场的角色一直在画面里，镜头不出画、也不突然跳', () => {
  for (const { segment, label } of segments) {
    const shot = engine.compileShot({ ...segment.script, scene: segment.scene });
    const { frame } = shot;
    const leaves = new Set(segment.script.beats.filter((beat) => /enter|exit|appear|vanish/.test(beat.action) || /^out-/.test(beat.to ?? '')).map((beat) => beat.actor));
    let last = null;
    for (let t = 0; t <= segment.script.seconds; t += 1 / 30) {
      for (const track of shot.list.filter((item) => item.living && !leaves.has(item.id) && !leaves.has('all'))) {
        const spot = engine.anchorAt(shot, track.id, t);
        assert.ok(spot.x > frame.L - 5 && spot.x < frame.R + 5, `${label} 的「${track.a.name}」在 ${t.toFixed(1)} 秒跑出了画面`);
      }
      const lens = engine.cameraAt(shot, t);
      assert.ok(lens.x - lens.w / 2 > -0.01 && lens.x + lens.w / 2 < 1000.01 && lens.y - lens.h / 2 > -0.01 && lens.y + lens.h / 2 < shot.scene.h + 0.01, `${label} 的镜头在 ${t.toFixed(1)} 秒拍到了画外`);
      if (last) assert.ok(Math.hypot(lens.x - last.x, lens.y - last.y, lens.w - last.w) < lens.w * 0.045, `${label} 的镜头在 ${t.toFixed(2)} 秒跳了一下`);
      last = lens;
    }
  }
});

test('镜头跟着角色，角色离开了画面，镜头不追出去：灯光和雨雪没铺到的地方看得出接缝', () => {
  for (const [id, scene] of Object.entries(engine.scenes)) {
    for (const actor of scene.actors.filter((item) => ['character', 'vehicle', 'flyer'].includes(item.kind))) {
      for (const to of ['out-up', 'out-left', 'out-right']) {
        const shot = engine.compileShot({ scene: id, seconds: 6, beats: [{ actor: actor.id, action: 'fly', to, start: 1, seconds: 2 }], camera: [{ move: 'follow', target: actor.id, start: 0, seconds: 6 }] });
        for (let t = 0; t <= 6; t += 0.25) {
          const { x, y, w, h } = engine.cameraAt(shot, t);
          const over = Math.max(shot.frame.L - (x - w / 2), x + w / 2 - shot.frame.R, shot.frame.T - (y - h / 2), y + h / 2 - shot.frame.B);
          assert.ok(over < 90, `${id} ${actor.name} ${to} 第 ${t} 秒，镜头出了取景框 ${Math.round(over)}`);
          const gone = engine.anchorAt(shot, actor.id, t);
          if (t > 3.2) assert.ok(gone.x + gone.w / 2 < x - w / 2 || gone.x - gone.w / 2 > x + w / 2 || gone.y + gone.h / 2 < y - h / 2, `${id} ${actor.name} ${to}：已经离场了，第 ${t} 秒还看得见`);
        }
      }
    }
  }
});

test('镜头跟着的角色离场以后，镜头退回来拍留下的人；大家一起离场，也都走到镜头外面', () => {
  for (const [id, scene] of Object.entries(engine.scenes)) {
    const movers = scene.actors.filter((item) => ['character', 'vehicle', 'flyer'].includes(item.kind));
    for (const to of ['out-up', 'out-left', 'out-right']) {
      const camera = [{ move: 'follow', target: movers[0].id, start: 0, seconds: 7 }];
      const alone = engine.compileShot({ scene: id, seconds: 7, beats: [{ actor: movers[0].id, action: 'run', to, start: 1, seconds: 2 }], camera });
      const { x, y, w } = engine.cameraAt(alone, 4.5), V = alone.frame;
      assert.ok(Math.abs(x - V.x) < 4 && Math.abs(y - V.y) < 4 && w > V.w * 0.98, `${id} ${movers[0].name} ${to}：人都走了，镜头还停在 ${Math.round(x - V.x)}、${Math.round(y - V.y)}，宽 ${(w / V.w).toFixed(2)}`);
      if (movers.length < 2) continue;
      const all = engine.compileShot({ scene: id, seconds: 7, beats: [{ actor: 'all', action: 'run', to, start: 1, seconds: 2 }], camera });
      for (let at = 3.1; at < 7; at += 0.3) {
        const cam = engine.cameraAt(all, at);
        for (const actor of movers) {
          const gone = engine.anchorAt(all, actor.id, at);
          assert.ok(gone.x + gone.w / 2 < cam.x - cam.w / 2 || gone.x - gone.w / 2 > cam.x + cam.w / 2 || gone.y + gone.h / 2 < cam.y - cam.h / 2, `${id} 大家 ${to}：第 ${at.toFixed(1)} 秒还看得见${actor.name}`);
        }
      }
    }
  }
});

test('先后去同一边：后到的停在旁边，不叠在一起', () => {
  for (const [id, scene] of Object.entries(engine.scenes)) {
    const movers = scene.actors.filter((item) => ['character', 'vehicle'].includes(item.kind) && !item.hang).slice(0, 3);
    if (movers.length < 2) continue;
    for (const to of ['left', 'center', 'right']) {
      const shot = engine.compileShot({ scene: id, seconds: 8, beats: movers.map((actor, i) => ({ actor: actor.id, action: 'walk', to, start: 0.4 + i, seconds: 1.4 })) });
      const spots = movers.map((actor) => ({ name: actor.name, x: engine.anchorAt(shot, actor.id, 7).x, w: actor.box[2] })).sort((a, b) => a.x - b.x);
      for (let i = 1; i < spots.length; i += 1) assert.ok(spots[i].x - spots[i - 1].x > Math.min(spots[i].w, spots[i - 1].w) * 0.3, `${id} 都去 ${to}：${spots[i - 1].name}和${spots[i].name}叠在一起了`);
    }
  }
});

test('没说推近谁的时候，正在演的几位都留在画面里', () => {
  const shot = engine.compileShot({ scene: 'race-2', seconds: 6, beats: [{ actor: 'orange', action: 'jump', start: 0.5, seconds: 1 }, { actor: 'teal', action: 'walk', to: 'left', start: 2, seconds: 2 }], camera: [{ move: 'push', start: 0, seconds: 4, amount: 'small' }] });
  for (let t = 0; t <= 6; t += 0.25) {
    const view = engine.cameraAt(shot, t);
    for (const id of ['orange', 'teal']) {
      const { x } = engine.anchorAt(shot, id, t);
      assert.ok(x > view.x - view.w / 2 && x < view.x + view.w / 2, `${t} 秒时「${id}」被镜头切在外面`);
    }
  }
});

test('跳到最高的时候停一下：真的停在半空，停完再落下来', () => {
  const beats = [{ actor: 'cat', action: 'jump', start: 0.4, seconds: 1.8 }, { actor: 'cat', action: 'hold', start: 1, seconds: 0.8 }];
  const shot = engine.compileShot({ scene: 'cat-walk', seconds: 4, beats });
  const lift = (t) => engine.poseAt(shot, 'cat', t).lift;
  const top = Math.max(...Array.from({ length: 80 }, (_, i) => lift(i / 20)));
  assert.ok(top > 40, `跳起来了（${top}）`);
  for (const t of [1.05, 1.4, 1.75]) assert.ok(lift(t) > top * 0.9, `${t} 秒还在最高处`);
  assert.ok(lift(0.42) < top * 0.1 && lift(2.3) < top * 0.1, '起跳前、落地后都在地上');
});

test('从嘴里喷出来的东西：喷的那个角色走了、变没了，它不会一个人留在半空', () => {
  for (const [id, scene] of Object.entries(engine.scenes)) {
    for (const thing of scene.actors.filter((actor) => actor.born)) {
      for (const action of ['exit', 'vanish']) {
        const shot = engine.compileShot({ scene: id, seconds: 6, beats: [{ actor: thing.born, action, start: 0.5, seconds: 2 }] });
        assert.equal(engine.poseAt(shot, thing.id, 0.4).alpha, 1, `${id} 的「${thing.name}」一开始应该在`);
        assert.ok(engine.poseAt(shot, thing.id, 4).alpha < 0.02, `${id} 的「${thing.name}」还留在半空（${action}）`);
      }
    }
  }
});

test('整片时长：片头片尾在剧本的 30 秒之外，每一段接着上一段', () => {
  for (const { book, film } of FILMS) {
    let at = engine.PRE;
    for (const [index, shot] of film.shots.entries()) {
      assert.ok(Math.abs(shot.t0 - at) < 1e-6);
      at += book.segments[index].script.seconds;
    }
    assert.ok(Math.abs(film.total - (at + engine.POST)) < 1e-6);
    for (const shot of film.shots) for (const line of shot.captions) assert.ok(line.t0 >= 0 && line.t1 <= shot.seconds + 0.01 && line.t1 - line.t0 >= 0.8, `《${book.title}》有一句字幕来不及看：${line.text}`);
  }
});

test('放映时画面每一帧都画，进度条和剧本高亮一秒只动十来下；停下和拖动马上就动', () => {
  let frame = null;
  let drawn = 0;
  const told = [];
  box.requestAnimationFrame = (next) => { frame = next; return 1; };
  const stage = new engine.Stage({ getContext: () => ({}) }, { fixed: true, onTime: (time, { playing }) => told.push([time, playing]) });
  stage.film = FILMS[0].film;
  stage.draw = () => { drawn += 1; };
  stage.play();
  for (let i = 0; i <= 60; i += 1) { const next = frame; frame = null; next(1000 + (i * 1000) / 60); }
  assert.equal(drawn, 61);
  assert.ok(told.length >= 9 && told.length <= 16, `一秒里动了 ${told.length} 下`); // 每动一下，整页都要重新排版：慢电脑上比画画面还费时间
  stage.seek(5);
  assert.deepEqual([...told.at(-1)], [5, true]);
  stage.pause();
  assert.deepEqual([...told.at(-1)], [5, false]);
});
