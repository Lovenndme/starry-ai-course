import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { TINTS, wishesOf } from '../src/lib/animation/casting.ts';

/** 纸偶剧场：书里写的是谁就剪成谁，名字里的字不会变成道具，谁也不叠在别人身上。 */

/** 引擎和纸偶照浏览器的顺序读进来；画笔是假的，只看剪了谁、站在哪、怎么动 */
const courseware = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'courseware');
const box = vm.createContext({ console });
box.self = box;
const pen = () => new Proxy({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), canvas: { width: 4, height: 4 } }, { get: (own, key) => (key in own ? own[key] : () => pen()), set: (own, key, value) => ((own[key] = value), true) });
box.document = { createElement: () => ({ width: 0, height: 0, getContext: pen }) };
for (const name of ['shared/starry-stage', 'shared/starry-sound', 'shared/starry-puppets', 'lesson3/pack-race']) vm.runInContext(fs.readFileSync(path.join(courseware, `${name}.js`), 'utf8'), box);
const { StarryStage: stage, StarryPuppets: puppets } = box;

const who = (name, appearance = '', role = '', outfit = '') => ({ name, appearance, role, outfit });
const table = (text) => text.trim().split('\n').map((line) => line.trim().split('｜'));

test('书里写明了是孩子就剪孩子，是东西就剪那个东西', () => {
  for (const [name, appearance, role, want] of table(`
    小星｜九岁男孩，圆圆的脸蛋，黑色短发｜主角｜boy
    小星｜圆圆的脸，黑色短发｜九岁的小男孩｜boy
    小鱼儿｜七岁的小女孩，扎着羊角辫｜｜girl
    小虎｜八岁男孩，虎头虎脑｜｜boy
    莉莉｜扎着马尾辫的小女孩｜｜girl
    小杰｜穿着恐龙睡衣的小男孩｜｜boy
    灯灯｜九岁男孩，眼睛像灯一样亮｜｜boy
    风爷爷｜一位会唱歌的老人，长长的白胡须｜｜boy
    小兰｜会跳舞的姐姐｜｜girl
    气球叔叔｜胖胖的叔叔，拿着一大把气球｜｜boy
    阿球｜圆滚滚的小刺猬，背上的刺是暖棕色｜主角｜hedgehog
    小灯｜一只小小的萤火虫｜｜bee
    雪球｜一只雪白的小狗，毛茸茸｜｜dog
    花花｜一只三花小猫，尾巴长长的｜｜cat
    兔兔｜一只爱穿裙子的兔子女孩｜｜rabbit
    星星｜亮晶晶的，挂在天上｜｜star
    月亮婆婆｜圆圆的脸，慈祥的笑容，银白色长发｜｜moon
    云宝宝｜一团软绵绵的小云朵，身体像棉花糖一样蓬松｜｜cloud
    嘟嘟｜一辆红色的小汽车，圆圆的大眼睛｜｜car
    铁蛋｜一台圆滚滚的银色小机器人｜｜robot
    红雨伞｜一把鲜艳的红色长柄雨伞，伞柄是弯弯的黄色钩子｜｜umbrella
    丁丁｜小小的，会说话的雨伞｜｜umbrella
    书书｜一本厚厚的蓝色旧书｜｜book
    小亮｜一盏旧台灯，绿色的灯罩｜｜lantern
    圆圆｜一只红色的气球，系着细细的白线｜｜balloon
    皮皮球｜蓝色的，会弹起来｜｜ball
    果果｜一颗红苹果｜｜apple
    糕糕｜一块粉色的蛋糕｜｜cake
    礼礼｜一个会说话的礼物｜｜gift
    飘飘｜一只橙色的风筝｜｜kite
    钥钥｜一把金色的钥匙｜｜key
    小信｜一封白色的信，信封软软的｜｜letter
    笔笔｜一支会画画的黄铅笔｜｜pencil
    咕嘟｜一把绿色的茶壶，有一双大眼睛｜｜cup
    杯杯｜一个会说话的蓝色水杯｜｜cup
    石头｜一块灰色的鹅卵石｜｜lump
    咕噜｜一只紫色的小家伙，头上有两只角｜｜monster`)) assert.equal(puppets.look(who(name, appearance, role)).kind, want, `${name}：${appearance}`);

  assert.equal(puppets.look(who('红雨伞', '一把鲜艳的红色长柄雨伞')).hue, puppets.look(who('果果', '一颗红苹果')).hue, '颜色照书里写的');
  assert.equal(puppets.look(who('杯杯', '一个会说话的蓝色水杯')).hue, puppets.look(who('书书', '一本厚厚的蓝色旧书')).hue);
  /* 黑的是眼睛、深灰的是斑点、奶白的是花纹，身上还是原来的颜色；「像一条小船」说的是整个月牙 */
  const hue = (...one) => puppets.look(who(...one)).hue;
  assert.equal(hue('点点', '一只圆滚滚的小雪豹，毛茸茸的浅灰色皮毛上点缀着深灰色斑点，尾巴又长又蓬松，眼睛大大的，像两颗黑葡萄。'), hue('阿灰', '一只浅灰色的小猫'));
  assert.equal(hue('朵朵', '高高的长颈鹿，浅棕色皮毛上有奶白色圆斑，脖子上系着一条淡黄色小丝巾'), hue('阿棕', '一只浅棕色的小鹿'));
  assert.equal(hue('牛角包', '圆滚滚的小牛角包，金黄色酥皮上有层层叠叠的纹路'), hue('小面包', '一个金黄色的面包'));
  assert.equal(hue('月牙', '弯弯的银白色月牙，像一条小船'), hue('月牙', '弯弯的银白色月牙'));
  for (const sock of ['一只蓝白条纹的短袜，袜口有一圈红色花边', '和小左一模一样的蓝白条纹短袜，袜口有红色花边']) assert.equal(hue('小右', sock), hue('小右', '一只蓝色的短袜'), `条纹是蓝白的，整只就是蓝的：${sock}`);
  assert.equal(hue('阿寅', '一只橙色的小老虎，身上有黑白条纹'), hue('阿寅', '一只橙色的小老虎'));
  const top = (outfit) => puppets.look(who('爷爷', '慈祥的老爷爷', '', outfit)).items.find(({ id }) => id === 'shirt' || id === 'coat');
  assert.equal(top('穿着洗得发白的蓝色布衫，一条宽松的深色裤子').hue, top('穿着蓝色的上衣').hue);
  assert.equal(top('灰色羽绒服').hue, top('灰色外套').hue);
  const hoodie = puppets.look(who('小星', '九岁男孩', '', '穿着天蓝色的连帽卫衣'));
  assert.deepEqual([...hoodie.items].map((item) => item.id), ['shirt'], '连帽卫衣不是帽子');
});

test('小蓝说是「男」、是「鸟」「蜜蜂」「龙」，书里明明写着「一只小小的长颈鹿」「七星瓢虫」「小鳄鱼」：听书里的；书里没说清的，听小蓝的', () => {
  for (const [puppet, name, appearance, want] of table(`
    boy｜点点｜一只小小的长颈鹿，有着温柔的棕色大眼睛｜deer
    girl｜兔兔｜一只爱穿裙子的兔子女孩｜rabbit
    bird｜猫头鹰爷爷｜一只年长的猫头鹰，羽毛是温暖的灰褐色｜owl
    bird｜阿翅｜一只白色的海鸥｜bird
    bee｜小瓢虫｜一只小小的、圆滚滚的七星瓢虫，红色的背上有七颗黑点点｜bug
    dragon｜阿布｜绿色的小鳄鱼，背上有圆圆的鳞片｜dino
    horse｜海马弟弟｜小小的橙色海马，身体弯弯的像个小问号｜seahorse
    cat｜阿威｜一只像老虎一样威风的小猫｜cat
    dog｜旺旺｜圆圆的脑袋，最爱追蝴蝶｜dog
    boy｜小杰｜穿着恐龙睡衣的小男孩｜boy
    boy｜小虎｜像小老虎一样的男孩，虎头虎脑｜boy
    girl｜小雨｜九岁的小女孩，抱着一只小猫｜girl`)) assert.equal(puppets.look({ ...who(name, appearance), puppet }).kind, want, `${name}：${appearance}`);
});

test('蜜蜂的翅膀是浅蓝色，身子还是黄的；只知道是长条、方块，书里没写颜色的，用衣服的颜色', () => {
  for (const [puppet, name, appearance, outfit, want] of table(`
    bee｜嗡嗡｜一只圆胖胖的小蜜蜂，身上有黄黑相间的条纹，翅膀是半透明的浅蓝色｜戴着一顶小草帽｜#f6c94c
    long｜时针先生｜胖胖的、矮矮的，像一根小木棍，头顶圆圆的｜穿着深蓝色的燕尾服，打着领结｜#5b9be0
    long｜分针先生｜瘦瘦的、高高的，像一根细竹竿，头顶尖尖的｜穿着红色的马甲，戴着白手套｜#e0574f
    long｜小棍｜一根棕色的小木棍｜穿着红色的马甲｜#a8754f
    sign｜数字0｜圆圆的像个气球｜穿着绿色小背心，戴着圆框眼镜｜#7cbf6b
    squirrel｜阿栗｜一只红棕色的小松鼠｜无｜#b5633f`)) assert.equal(puppets.look({ ...who(name, appearance, '', outfit), puppet }).hue, want, `${name}：${appearance}，${outfit}`);
});

test('奶奶、婆婆、老伯伯是白头发，老师、小老虎不是', () => {
  const hair = (name) => puppets.look(who(name)).hair;
  for (const name of ['李奶奶', '蒲公英婆婆', '老伯伯']) assert.equal(hair(name), '#e9e6e0', name);
  for (const name of ['王老师', '小老虎']) assert.equal(hair(name), null, name);
});

test('自动剪拿纸偶的颜色去画上找人：改了长相规则，先看这几个的颜色还对不对', () => {
  const seek = (...ch) => wishesOf(puppets.look(who(...ch))).map(({ tint }) => TINTS[tint]).join(' ');
  assert.equal(seek('小龙宝宝', '圆滚滚的绿色小龙，橙色小角，淡青色透明小翅膀，尾巴尖有一团白绒球', '主角', '红色围巾，上面有一朵小白花'), 'green red');
  assert.equal(seek('豆豆', '胖乎乎的小蜜蜂，黄黑条纹', '好朋友', '背着一罐花蜜'), 'yellow black');
  assert.equal(seek('蒲公英婆婆', '白色蒲公英绒球脸，戴小眼镜', '指路人', '绿色叶子'), 'skin white', '画上的她是米白色的，当成粉色的花就找不着了');
  assert.equal(seek('阿寅', '橙色小老虎，黑色条纹，大嘴巴', '主角', '红色星星围巾'), 'orange black red');
  assert.equal(seek('米粒', '白色小猫，粉色耳朵', '好朋友', '蓝色背带裤，挎着装彩纸和剪刀的小包'), 'white blue');
});

test('名字里的「球」「灯」「伞」不是道具，比方也不是；书里真有的才摆上台', () => {
  const seeds = { characters: [who('团团', '圆脸小兔子'), who('阿球', '圆滚滚的小刺猬')] };
  const night = { characters: [who('笨笨', '圆滚滚的棕色小熊'), who('小灯', '一只小小的萤火虫')] };
  const rain = { characters: [who('米米', '橙色小狐狸'), who('红雨伞', '一把鲜艳的红色长柄雨伞'), who('小松鼠', '棕色的小松鼠')] };
  const on = (book, text) => [...puppets.castOf(book, text)].map((item) => item.name).join(' ');
  for (const [book, text, want] of [
    [seeds, '团团跑去找好朋友阿球。阿球凑近看了看。', '团团 阿球'],
    [seeds, '团团和阿球踢皮球。', '团团 阿球 球'],
    [seeds, '团团和阿球打着同一把伞，听雨滴落在伞面上。', '团团 阿球 雨伞'],
    [night, '玻璃罐里的小灯轻轻飞了出来，笨笨笑了。', '笨笨 小灯'],
    [seeds, '团团唱起歌，歌声像一盏灯笼，照亮了路。', '团团'],
    [rain, '突然，红雨伞自己撑开了，伞面上的波点一闪一闪。米米吓了一跳。', '米米 红雨伞'],
    [rain, '米米把伞往小松鼠那边挪了挪。', '米米 红雨伞 小松鼠'],
  ]) assert.equal(on(book, text), want, text);
  assert.equal(on(seeds, '天亮了，到处静悄悄的。'), '团团 阿球', '没提到名字，就请前两位上场');
});

test('用「我」讲的书：讲故事的人也站在台上', () => {
  const book = { characters: [who('米乐', '九岁男孩', '主角'), who('豆豆', '一只小狗'), who('奶奶', '戴着眼镜的奶奶')] };
  const on = (segment) => [...puppets.scene(book, { segmentId: 's1', sourceText: '豆豆围着我转圈，奶奶在旁边笑。', ...segment }).actors].map(({ name }) => name).join(' ');
  assert.equal(on({ plot: '豆豆围着米乐转圈，奶奶在旁边笑。' }), '米乐 豆豆 奶奶');
  assert.equal(on({}), '豆豆 奶奶', '以前存下来的片子没有换过名字，照旧');
});

test('会说话的东西有脸、有手脚，能跳、能挥手、能点头', () => {
  const looks = { umbrella: '一把红雨伞', lantern: '一盏绿色的台灯', book: '一本蓝色的书', pencil: '一支黄铅笔', cake: '一块粉色的蛋糕', gift: '一个会说话的礼物', chest: '一只棕色的宝箱', key: '一把金钥匙', letter: '一封白色的信', apple: '一颗红苹果', ball: '一只蓝色的皮球', balloon: '一只红气球', kite: '一只橙色的风筝' };
  for (const [kind, appearance] of Object.entries(looks)) {
    const book = { characters: [who('阿宝', appearance), who('米米', '橙色小狐狸')] }, scene = puppets.scene(book, { segmentId: 's1', sourceText: '阿宝和米米在草地上。' });
    const actor = scene.actors.find((item) => item.id === 'c1'), joints = [...actor.joints].map((joint) => joint.id).sort().join(' '), flies = /balloon|kite/.test(kind);
    assert.equal(puppets.look(book.characters[0]).kind, kind, appearance);
    assert.equal(actor.kind, flies ? 'flyer' : 'character', kind);
    assert.equal(joints, flies ? 'armL armR' : 'armL armR legL legR', kind);
    assert.equal(actor.eyes.length, 2, kind);
    assert.ok([...actor.eyes.map(([x, y]) => [x, y]), actor.mouth].every(([x, y]) => x > actor.box[0] && x < actor.box[0] + actor.box[2] && y > actor.box[1] && y < actor.box[1] + actor.box[3]), `${kind} 的脸在身子上`);
    const shot = stage.compileShot({ seconds: 8, beats: [{ actor: 'c1', action: 'jump', start: 0.5, seconds: 1 }, { actor: 'c1', action: 'wave', start: 2, seconds: 1.5 }, { actor: 'c1', action: 'nod', start: 4, seconds: 1 }] }, scene);
    const most = (from, to, of) => Math.max(...Array.from({ length: 40 }, (_, i) => Math.abs(of(stage.poseAt(shot, 'c1', from + ((to - from) * i) / 39)))));
    assert.ok(most(0.5, 1.5, (p) => p.lift) > 40, `${kind} 跳起来`);
    assert.ok(most(2, 3.5, (p) => Math.max(...['armL', 'armR'].map((id) => Math.abs(p.j[id] || 0)))) > 0.5, `${kind} 挥手`);
    assert.ok(most(4, 5, (p) => Math.abs(p.lean) + Math.abs(p.bend)) > 0.02, `${kind} 点头`);
  }
});

/* ---------- 不叠在别人身上 ---------- */

const NAMES = ['小兔子团团', '小刺猬阿球', '小熊笨笨', '小狐狸米米'];
const sceneOf = (names, more) => ({ ...puppets.scene({ characters: names.map((name) => who(name)), ...more }, { segmentId: 's1', sourceText: names.join('和') }) });
const beat = (actor, action, start, to) => ({ actor, action, start, seconds: 2, ...(to ? { to } : {}) });
const film = (scene, beats, seconds = 10) => stage.compileShot({ seconds, beats }, scene);
const widthOf = (T) => T.W * (T.flat ? 1 : T.a.wide);
/** 每个人在 t 时刻的横坐标 */
const standing = (shot, t = 10) => shot.scene.actors.filter((actor) => /character|flyer|vehicle/.test(actor.kind)).map(({ id }) => Math.round(shot.tracks[id].cx + stage.poseAt(shot, id, t).x));
/** 站定了的两个人叠进去几成，按窄的那个算 */
function covered(shot, seconds) {
  const actors = shot.list.filter((T) => T.living), still = (T, t) => !T.moves.some((move) => t >= move.t0 && t < move.t1 + 0.05);
  let worst = 0;
  for (let t = 0.2; t <= seconds; t += 0.4) {
    const free = actors.filter((T) => still(T, t)).map((T) => ({ T, x: T.cx + stage.poseAt(shot, T.id, t).x }));
    free.forEach((p, i) => free.slice(i + 1).forEach((q) => { worst = Math.max(worst, ((widthOf(p.T) + widthOf(q.T)) / 2 - Math.abs(p.x - q.x)) / Math.min(widthOf(p.T), widthOf(q.T))); }));
  }
  return worst;
}

test('跑到右边、跑起来、去找别人、回家：停下来都在别人旁边，不站到他身后', () => {
  for (const [people, name, beats, order] of [
    [2, '团团跑到右边', [beat('c1', 'run', 0.5, 'right')], 'c2 c1'],
    [2, '团团跑起来', [beat('c1', 'run', 0.5)], 'c1 c2'],
    [2, '团团跑起来，又跑一次', [beat('c1', 'run', 0.5), beat('c1', 'run', 4)], 'c2 c1'],
    [2, '阿球走到左边', [beat('c2', 'walk', 0.5, 'left')], 'c2 c1'],
    [2, '团团去找阿球', [beat('c1', 'walk', 0.5, 'c2')], 'c1 c2'],
    [2, '团团去了右边，阿球才进场', [beat('c1', 'walk', 0.5, 'right'), beat('c2', 'enter', 4)], 'c2 c1'],
    [2, '阿球占了团团的地方，团团再回家', [beat('c1', 'run', 0.5, 'right'), beat('c2', 'run', 0.6, 'left'), beat('c1', 'walk', 4, 'home')], 'c2 c1'],
    [3, '团团走到中间，中间有阿球', [beat('c1', 'walk', 0.5, 'center')], 'c1 c2 c3'],
    [3, '团团去找笨笨，隔着阿球', [beat('c1', 'walk', 0.5, 'c3')], 'c2 c1 c3'],
    [3, '团团和阿球一起到右边，笨笨在那儿', [beat('c1', 'run', 0.5, 'right'), beat('c2', 'run', 0.5, 'right')], undefined],
    [4, '团团跑到右边', [beat('c1', 'run', 0.5, 'right')], undefined],
    [4, '米米走到左边', [beat('c4', 'walk', 0.5, 'left')], undefined],
  ]) {
    const shot = film(sceneOf(NAMES.slice(0, people)), beats), ends = standing(shot);
    assert.ok(covered(shot, 10) < 0.25, `${people} 个人，${name}：停在 ${ends}`);
    if (order) assert.equal(ends.map((x, i) => [x, `c${i + 1}`]).sort(([a], [b]) => a - b).map(([, id]) => id).join(' '), order, name);
  }
  const passing = film(sceneOf(NAMES.slice(0, 2)), [beat('c1', 'run', 0.5)]), [run] = standing(passing);
  assert.equal([...passing.list].map((T) => T.id).join(' '), 'c2 c1', '跑的人从别人前面过，不会被挡住');
  assert.ok(run - 330 > 120, `说了跑起来，就真的跑出去一段，不从阿球脸前面过：${run - 330}`);
});

test('怎么乱走都不会有人被挡住一半', () => {
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (list) => list[Math.floor(random() * list.length)];
  const scenes = [2, 3, 4].map((n) => sceneOf(NAMES.slice(0, n)));
  for (let i = 0; i < 240; i++) {
    const ids = ['c1', 'c2', 'c3', 'c4'].slice(0, 2 + (i % 3)), beats = [], busy = {};
    let t = 0.3;
    for (let k = 0; k < 5; k++) {
      const actor = pick(ids), start = Math.max(t, busy[actor] || 0);
      beats.push(beat(actor, pick(['walk', 'run', 'hop']), start, pick([undefined, 'left', 'right', 'center', 'home', 'back', ...ids.filter((id) => id !== actor)])));
      busy[actor] = start + 2.1;
      t = start + (random() < 0.3 ? 0.4 : 2.2);
    }
    const shot = film(scenes[i % 3], beats, t + 3), deep = covered(shot, t + 3);
    assert.ok(deep < 0.5, `叠进去 ${Math.round(deep * 100)}%：${beats.map((b) => `${b.actor}→${b.to || '随便'}@${b.start.toFixed(1)}`).join(' ')}`);
  }
});

test('自己画的演员按真身的宽窄让；天上飞的不挡地上走的；别的画面照旧', () => {
  const mine = sceneOf(NAMES.slice(0, 2), { own: { c1: { uri: 'data:,', ratio: 1.4, faces: 'right' } } });
  assert.ok(mine.actors[0].flat && covered(film(mine, [beat('c1', 'run', 0.5)]), 10) < 0.1);

  const [, sky] = [NAMES[0], '小鸟飞飞'], bird = sceneOf([NAMES[0], sky]);
  const under = film(bird, [beat('c2', 'fly', 0.3, 'up'), beat('c1', 'run', 3)]), [x, up] = standing(under);
  assert.ok(Math.abs(x - up) < 60, `小鸟在天上，团团就跑到它下面：${x}，${up}`);

  const page = { ...sceneOf(NAMES.slice(0, 2)), puppet: false }, [there, ball] = standing(film(page, [beat('c1', 'run', 0.5)]));
  assert.ok(Math.abs(there - ball) < 20, '不是纸偶戏，走到哪儿还是原来那样');

  const race = film(stage.scenes['race-3'], [beat('orange', 'drive', 0.4, 'center')], 6), yellow = race.tracks.yellow;
  assert.equal(Math.round(race.tracks.orange.cx + stage.poseAt(race, 'orange', 5).x), 500, '样书里小橙要开到正中间，从小黄前面超过去');
  assert.ok(Math.abs(yellow.cx - 500) < 100);
});

test('一起走的队伍前面站着别人：早点停下，队形不散', () => {
  const [a, b] = [NAMES[0], NAMES[1]], scene = sceneOf([a, b, NAMES[2], NAMES[3]]);
  const shot = film(scene, [beat('c1', 'run', 0.5), beat('c2', 'run', 0.5)]), ends = standing(shot);
  assert.ok(covered(shot, 10) < 0.25, `停在 ${ends}`);
  const all = standing(film(sceneOf(NAMES.slice(0, 3)), [beat('all', 'run', 0.5)]));
  assert.equal(all.map((x, i) => x - [230, 500, 768][i]).join(' '), '140 140 140', '大家一起跑，每个人走得一样远');
});

test('翻跟头翻满整圈，停下来是站着的；说翻两个就翻两个', () => {
  const turns = (more) => { const shot = film(sceneOf(NAMES.slice(0, 2)), [{ ...beat('c1', 'roll', 0.5), ...more }]); return stage.poseAt(shot, 'c1', 9).spin / (Math.PI * 2); };
  assert.ok(Math.abs(turns() - 1) < 1e-6, `翻了 ${turns()} 圈`);
  assert.ok(Math.abs(turns({ times: 2 }) - 2) < 1e-6);
});
