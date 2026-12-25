import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { SCENE_PLACES, SCENE_TIMES } from '../scripts/deepseek-picturebook-utils.mjs';

/** 一段故事搭成一台戏：谁在台上，在哪儿，什么时辰。
 *  小蓝写书的时候在画面描述后面交代过一句〔谁、谁|在哪儿|什么时辰〕，就听它的；老书没有，才从字里猜。 */

const courseware = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'courseware', 'shared');
const box = vm.createContext({ console });
box.self = box;
const pen = () => new Proxy({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), canvas: { width: 4, height: 4 } }, { get: (own, key) => (key in own ? own[key] : () => pen()), set: (own, key, value) => ((own[key] = value), true) });
box.document = { createElement: () => ({ width: 0, height: 0, getContext: pen }) };
for (const name of ['starry-stage', 'starry-sound', 'starry-puppets']) vm.runInContext(fs.readFileSync(path.join(courseware, `${name}.js`), 'utf8'), box);
const { StarryStage: stage, StarryPuppets: puppets } = box;

const table = (text) => text.trim().split('\n').map((line) => line.trim().split('｜'));
/** 「小雨：一个小女孩；橘子：一只橘猫」→ 书里的角色 */
const cast = (text) => text.split('；').map((one) => { const [name, appearance = ''] = one.split('：'); return { name, appearance }; });
const on = (people, text, seen) => [...puppets.castOf({ characters: typeof people === 'string' ? cast(people) : people, pages: [] }, text, seen)].map(({ name }) => name).join(' ');
/** 一段一段的故事 → 每段的布景，写成「地方 时辰 别的」 */
const scenery = (...parts) => [...puppets.places(parts.map((part) => (typeof part === 'string' ? { sourceText: part } : part)))].map(({ time, place, ...more }) => [place, time, ...Object.keys(more).filter((key) => more[key])].join(' '));

/* ---------- 谁在台上 ---------- */

test('小蓝说豆豆是蝙蝠，书里只叫「小蝙蝠」，也知道说的是他；同一种剪法的蝴蝶不会弄混', () => {
  const pair = [['豆豆', '蝙蝠'], ['彩彩', '蝴蝶']].map(([name, being]) => ({ name, appearance: '薄薄的翅膀，圆圆的小脸', puppet: 'butterfly', being }));
  assert.equal(on(pair, '小蝙蝠倒挂在树枝上，睁开了眼睛。'), '豆豆');
  assert.equal(on(pair, '小蝴蝶停在石头上。'), '彩彩');
});

test('书里换了个叫法，也知道说的是谁；说的是别人、是一群、是一样东西，就不算', () => {
  const pets = '小雨：一个扎辫子的小女孩；橘子：一只胖胖的橘猫；大白：一只白色的大鹅', kungfu = '小虎：一只小老虎；熊猫师父：胖胖的大熊猫；慢慢：一只树懒';
  for (const [people, text, want] of [
    [pets, '小雨推开门，看见一只橘猫趴在台阶上。', '小雨 橘子'],
    [pets, '小雨蹲下来，那只小猫蹭了蹭小雨的手。', '小雨 橘子'],
    [pets, '小雨数着路边的鹅卵石。', '小雨'],
    [pets, '三只小橘猫从小雨身边跑过去。', '小雨'],
    [pets, '小雨画了一只猫，贴在墙上。', '小雨'],
    [pets, '远处的猫妈妈在叫，小雨抬起头。', '小雨'],
    [pets, '小雨有一个愿望：和一只橘猫一起睡午觉。', '小雨'],
    [kungfu, '师父点点头，小虎开始练功。', '小虎 熊猫师父'],
    [kungfu, '小虎慢慢地走过去。', '小虎'],
    [kungfu, '慢慢笑了，小虎也笑了。', '小虎 慢慢'],
  ]) assert.equal(on(people, text), want, text);
  const maths = '数字8：胖乎乎的数字，两个圆圈叠在一起；数字3：弯弯的数字；加号：小小的十字';
  assert.equal(on(maths, '8拉着加号的手转圈。'), '数字8 加号');
  assert.equal(on(maths, '加号数了数，一共有8颗糖。'), '加号', '「8颗糖」不是数字8');
});

test('「不见了」「没有来」的不在台上；到了最后一页还画着他，就还在', () => {
  const people = '小雨：一个小女孩；橘子：一只橘猫';
  assert.equal(on(people, '小雨醒来，橘子不见了。'), '小雨');
  assert.equal(on(people, '今天橘猫没有来，小雨等了很久。'), '小雨');
  assert.equal(on(people, '小雨放下碗。第二天，橘子没有来。', '小雨和橘子坐在台阶上。\n小雨一个人看着空空的碗。'), '小雨', '前一页还画着，最后一页没有了');
  assert.equal(on(people, '橘子不见了！小雨回头一看，橘子躲在门后。'), '小雨 橘子', '找着了，就又在了');
  assert.equal(on(people, '小雨看着天边的晚霞，心里有点着急：橘子怎么还没来呢？', '小雨等着。〔小雨|meadow|dusk〕'), '小雨', '在想他怎么还没来，就是没来');
  assert.equal(on(people, '小雨伸手一抱，橘子没来得及躲开。'), '小雨 橘子', '「没来得及」不是没来');
});

test('画面描述里画着谁，谁就在；嘴里提到的人不在，「我是阿木」就是阿木', () => {
  const people = '小雨：一个小女孩；奶奶：白头发的奶奶；阿木：一个小木偶';
  assert.equal(on(people, '小雨说：“奶奶一定会喜欢的！”', '小雨捧着一束花，站在路口。'), '小雨');
  assert.equal(on(people, '小木偶眨了眨眼：“你好，我是阿木。”小雨吓了一跳。', '小雨和一个会说话的木偶面对面。'), '小雨 阿木');
  assert.equal(on(people, '门开了。', '奶奶端着热汤，小雨跑过来。'), '小雨 奶奶');
});

test('小蓝交代过谁在画面里，就听它的：猜错的不上，漏掉的补上，最多四个；它没说（写「?」），再从字里猜', () => {
  const people = '小雨：一个小女孩；橘子：一只橘猫；奶奶：白头发的奶奶；大白：一只白鹅；阿木：一个小木偶';
  const seen = (names, text = '院子里的画面。') => `${text}〔${names}|city|day〕`;
  assert.equal(on(people, '他们一起坐在台阶上。', seen('小雨、奶奶')), '小雨 奶奶', '「他们」是谁，字里看不出来');
  assert.equal(on(people, '小雨想起了橘子。', seen('小雨')), '小雨', '想起来的，人不在');
  assert.equal(on(people, '小雨走进院子。', seen('小雨、隔壁的叔叔')), '小雨', '书里没有这个角色');
  assert.equal(on(people, '小雨、橘子、奶奶、大白和阿木都来了，小雨抱着橘子，奶奶牵着大白。', seen('小雨、橘子、奶奶、大白、阿木')), '小雨 橘子 奶奶 大白');
  assert.equal(on(people, '小雨看见一只橘猫。', seen('?', '小雨蹲在院子里。')), '小雨 橘子');
  assert.equal(on(people, '小雨在前院，奶奶在后院。', `${seen('小雨')}\n${seen('奶奶')}`), '小雨 奶奶', '一段有两页，两页的人都在');
});

test('台上的小东西：吊灯、灯笼、车灯分得清；蒲公英的「小伞」不是雨伞；种子发了芽，就换成小芽', () => {
  const things = (text) => on('小熊：棕色的小熊；小兔：白色的兔子', `小熊和小兔。${text}`).split(' ').slice(2).join(' ');
  for (const [text, want] of [['桌上亮着一盏灯', '灯'], ['手里提着一盏红灯笼', '灯笼'], ['远处的车灯一闪', ''], ['路灯亮了', ''], ['撑开一把伞', '雨伞'], ['蒲公英的种子撑着白色的小伞飞走了', ''], ['降落伞打开了', ''], ['一颗星星掉下来', '星星'], ['把种子放进小坑里', '种子'], ['种子长出一棵小苗', '小芽'], ['火苗跳了跳', ''],
    ['手里都捧着礼物', '礼物'], ['这个结是我收到的最好的礼物', ''], ['一个红皮球滚了过来', '球'], ['蒲公英顶着毛茸茸的白球', ''], ['他害羞地缩成了一团小刺球', ''], ['第一次没有缩成球', ''], ['哇，变成了一颗软绵绵的小球', ''], ['缩成一团，不敢去捡球', '球']]) assert.equal(things(text), want, text);
  /* 书里说没有的，就别摆出来：「树上没有果子」，台上却放着一个大苹果 */
  for (const [text, want] of [['树上没有果子，却挂满了小星星', '星星'], ['他们没带雨伞，都淋湿了', ''], ['钥匙不见了', ''], ['弄丢了妈妈的钥匙', ''], ['那不是星星，是萤火虫', ''], ['钥匙不见了，找了半天，在草丛里捡到了钥匙', '钥匙'], ['还没有打开宝箱', '宝箱'], ['天上有没有星星呢', '星星'],
    ['今晚黑漆漆的，一颗星星也没有', ''], ['天上连一颗星星都看不见', ''], ['树上一个苹果也没有', ''], ['一颗星星也没有睡觉', '星星']]) assert.equal(things(text), want, text);
  /* 「信」单说一个字也是信；相信、自信、信号、信箱不是 */
  for (const text of ['他把信背在背上', '收到的信一封一封拿出来看', '一封特别的信', '给外婆写信', '收到了信', '他打开信，笑了', '小女孩接过信', '她拿着信往前跑', '小兔举起信']) assert.equal(things(text), '信', text);
  for (const text of ['我相信你', '他很自信', '发出求救的信号', '小路边有个绿色的信箱', '朋友的信任', '给妈妈发短信', '没有收到信', '还是没有找到信', '又有了信心', '看着信号灯', '带着信任']) assert.equal(things(text), '', text);
  assert.equal(things('提着灯笼，手里的灯晃了晃'), '灯笼', '说的是同一样东西，只摆一个');
  assert.equal(on('小种子：一颗圆圆的种子，有手有脚', '小种子长出了一截嫩芽。'), '小种子', '主角自己发的芽，旁边不再放一棵');
  assert.equal(on('纸箱子：一个棕色的纸箱', '纸箱子小声说，我只是一个旧箱子。'), '纸箱子', '说的是他自己，旁边不再摆宝箱');
});

test('一段里露面的多过四个：主角先上，别因为别人说得多就把他挤下去', () => {
  const book = (lead) => [['露露', '蓝色的小蜗牛'], ['点点', '一只小蜜蜂'], ['阿点', '一只小蜘蛛'], ['阿圆', '一只小老鼠'], ['阿豆', '一只小青蛙']].map(([name, appearance]) => ({ name, appearance, role: name === lead ? '主角' : '配角' }));
  const text = '露露、点点、阿圆和阿豆都来了。点点拉直线，阿圆绕圈圈，阿豆跳着固定，露露慢慢画圆。阿点认真地织着每一根丝。', drawn = '大家围着网。〔露露、点点、阿点、阿圆、阿豆|草地或花园|白天〕';
  for (const seen of [drawn, undefined]) { const names = on(book('阿点'), text, seen).split(' '); assert.ok(names.includes('阿点') && names.length === 4, names.join('、')); }
  assert.ok(on(book(''), text, drawn).split(' ').includes('露露'), '没写谁是主角，头一个就是');
  assert.equal(on(book('阿点'), '露露慢慢画圆。', '画面。〔露露|草地或花园|白天〕'), '露露', '主角不在这一段，就不硬拉上来');
  assert.ok(on(book('阿豆'), text.replace('阿豆跳着固定，', '').replace('和阿豆', ''), drawn).split(' ').includes('阿点'), '主角只在画里、字里没他，就让有戏的上');
  const four = book('').map((one, i) => ({ ...one, role: i === 1 ? '配角' : '主角' }));
  assert.ok(on(four, '点点慢慢飞过来，点点轻轻说：“别吵啦。”露露笑了。', drawn).split(' ').includes('点点'), '四个都写着主角，不能把正在说话的配角挤下去');
});

/* ---------- 在哪儿、什么时辰 ---------- */

test('从字里认地方：故事里真到了的才算，嘴里说的、回忆里的、远处传来的都不算；「医院门口」在外面', () => {
  for (const [text, want] of table(`
    小船划过一望无际的大海，浪花拍打着船头。｜sea
    他们潜到海底，珊瑚丛里藏着一座沉船。｜deep
    池塘里的荷叶圆圆的，青蛙蹲在上面。｜pond
    骆驼翻过一座又一座沙丘，沙漠里静悄悄的。｜desert
    火箭穿过宇宙，落在小小的星球上。｜space
    森林里的大树下，小熊在睡觉。｜forest
    他们爬上山坡，站在山顶大喊。｜mountain
    云朵王国里，小天使坐在云端。｜sky
    操场上，同学们排成一队。｜city
    教室里，粉笔在黑板前跳舞。｜room
    雪地里留下一串脚印。｜snow
    山洞里滴答滴答，石壁上全是水珠。｜cave
    它顺着水流，滑进了黑乎乎的下水道。｜cave
    舞台上的大幕拉开了，观众鼓起掌来。｜stage
    夜里的车厢摇摇晃晃，座椅软软的。｜cabin
    小兔在菜园里浇水，稻草人站在麦田边。｜meadow
    妈妈在医院门口等着他们，马路上车来车往。｜city
    河马先生打了个哈欠，草地上开满了花。｜meadow
    小猫从冰箱里拿出一瓶牛奶。｜room
    巷口传来卖糖葫芦的铃声，小雨从床上跳起来，跑出房间。｜room`)) assert.equal(scenery(text)[0].split(' ')[0], want, text);
  assert.equal(scenery('小雨坐在教室里。', '小雨说：“我好想去看大海！”她把书合上。')[1].split(' ')[0], 'room', '大海是嘴里说的');
  assert.equal(scenery({ sourceText: '爷爷讲起年轻时候的事。', visualText: '客厅里，爷爷坐在沙发上。旁边的回忆画面里，大海翻着浪花，船上站满了人。' })[0].split(' ')[0], 'room', '大海在回忆里');
});

test('没说走开，就还在原来的地方；说了走，才换布景', () => {
  assert.deepEqual(scenery('森林里住着一只小熊，大树下有它的家。', '小熊打了个喷嚏。', '小熊来到海边，沙滩上有贝壳。').map((one) => one.split(' ')[0]), ['forest', 'forest', 'sea']);
});

test('时辰：第二天天亮了，烟花是晚上放的，星空、月光是夜里，夕阳是傍晚；海星叫「星星」不是天黑了', () => {
  for (const [text, want] of table(`
    第二天，小熊又来了。｜day
    夜深了，小熊还没有睡。｜night
    月光照在窗台上。｜night
    夕阳把草地染成橙色。｜dusk
    除夕，烟花一朵一朵地绽开。｜night
    清晨的阳光照进来。｜day`)) assert.equal(scenery(text)[0].split(' ')[1], want, text);
  assert.deepEqual(scenery('夜里下起了雨。', '小熊缩在被子里。', '第二天，太阳出来了。').map((one) => one.split(' ')[1]), ['night', 'night', 'day'], '没说天亮，就还是夜里');
  const starfish = { cast: [{ id: 'c1', name: '星星', aliases: [], kind: 'flyer' }], sourceText: '星星在沙滩上晒太阳，星星和星星的朋友笑了。' };
  assert.equal(scenery(starfish)[0], 'sea day');
});

test('季节一直记着，说到别的季节才换：秋天树是黄的，冬天到处是雪；秋千、白雪公主不是季节', () => {
  assert.deepEqual(scenery('秋天到了，森林里落叶一片一片。', '小熊在大树下散步。', '春天来了，树林里长出嫩芽。'), ['forest day fall', 'forest day fall', 'forest day']);
  assert.deepEqual(scenery('冬天到了，小镇的街上积了厚厚的雪。', '小熊回到屋里，关上窗户。', '草地上，他们打雪仗。').map((one) => one.replace(' day', '')), ['city white', 'room white', 'snow']);
  assert.deepEqual(scenery('公园里，小雨坐在秋千上荡来荡去，秋千吱呀响。', '白雪公主走在草地上，白雪公主唱着歌。'), ['meadow day', 'meadow day']);
  assert.match(scenery('北极的海面上漂着浮冰，海水冷冷的。')[0], /^sea day.* icy/);
});

test('车厢、船舱、飞船里不是同一个样子；后面一段没说清，还是前面那一种', () => {
  const ship = scenery('海盗船的船舱里，鹦鹉飞来飞去。', { sourceText: '阿力打开一个大木箱，里面全是旧帽子。', visualText: '船舱里的木箱。〔|cabin|day〕' }, { sourceText: '玛丽翻着一本书。', visualText: '木箱旁边。〔|cabin|day〕' });
  assert.deepEqual(ship, Array(3).fill('cabin day afloat'));
  assert.deepEqual(scenery('夜里的火车上，车厢摇摇晃晃。', { sourceText: '小雨靠着座椅睡着了。', visualText: '〔|cabin|night〕' }), ['cabin night', 'cabin night']);
  assert.deepEqual(scenery('飞船的机舱里，按钮一闪一闪。'), ['cabin day starry']);
  const cinema = scenery('夜里的电影院，银幕亮了。', { sourceText: '小雨睁大了眼睛。', visualText: '〔|stage|night〕' }, { sourceText: '小雨走上舞台，演出开始了。', visualText: '〔|stage|night〕' });
  assert.deepEqual(cinema, ['stage night screen', 'stage night screen', 'stage night']);
  assert.equal(scenery({ sourceText: '小火车嘟嘟的车厢里坐满了小动物，小火车开过草地。', cast: [{ id: 'c1', name: '嘟嘟', aliases: ['小火车'], kind: 'vehicle' }] })[0].split(' ')[0], 'meadow', '主角就是那列火车：在它外面看着');
});

test('小蓝交代过在哪儿、什么时辰，就听它的；两页不在一处，先搭前一页的，再换到后一页的；它写了认不得的词，再从字里猜', () => {
  const lay = (sourceText, ...notes) => ({ sourceText, visualText: notes.map((note) => `画面。〔|${note}〕`).join('\n') }), then = ({ then }) => (then ? ` → ${then.place} ${then.time} ${then.page}` : '');
  const at = (...one) => { const [{ place, time, ...more }] = puppets.places([lay(...one)]); return `${place} ${time}${then(more)}`; };
  assert.equal(at('小雨抬头看了看。', 'cave|dusk'), 'cave dusk');
  assert.equal(at('小雨说：“去年在大海边，沙滩真软。”海浪、沙滩、贝壳，她全记得。', 'room|night'), 'room night');
  assert.equal(at('他们离开家，走进森林，大树下有一只兔子。', 'room|day', 'forest|day'), 'room day → forest day 1');
  assert.equal(at('他们数星星，数着数着天亮了。', 'meadow|night', 'meadow|day'), 'meadow night → meadow day 1', '过了一夜，也要换');
  assert.equal(at('大家在屋里说话，说完就出门了。', 'room|day', 'room|day', 'city|dusk'), 'room day → city dusk 2');
  assert.equal(at('他们一直在屋里。', 'room|night', 'room|night'), 'room night');
  /* 还在老地方，傍晚又变回了白天：字里没说过了一天，是小蓝记岔了，一段只用一个时辰 */
  assert.equal(at('小雨笑了。', 'meadow|dusk', 'meadow|day'), 'meadow day');
  assert.equal(at('小雨笑了。', 'room|night', 'room|dusk'), 'room night');
  assert.equal(at('第二天，小雨笑了。', 'meadow|dusk', 'meadow|day'), 'meadow dusk → meadow day 1');
  assert.equal(at('小雨笑了。', 'meadow|dusk', 'sea|day'), 'meadow dusk → sea day 1', '换了地方，时辰也跟着换');
  assert.equal(at('他们一直在屋里，后来下雨了。', 'room|night', '|'), 'room night', '有一页没交代，就不换');
  assert.deepEqual(Array.from(puppets.places([lay('他们走进了森林。', 'room|day', 'forest|night'), { sourceText: '小雨笑了。' }]), ({ place, time }) => `${place} ${time}`), ['room day', 'forest night'], '下一段没说在哪儿，接着上一段最后的地方');
  assert.equal(at('森林里的大树下，小熊在睡觉。', 'moonbase|teatime'), 'forest day');
  for (const [word, place] of Object.entries(SCENE_PLACES)) for (const [said, time] of Object.entries(SCENE_TIMES)) assert.equal(at('小雨抬头看了看。', `${place}|${time}`).split(' ').slice(0, 2).join(' '), `${place} ${time}`, `小蓝能挑的「${word}、${said}」，剧场都搭得出来`);
});

/** 照故事搭好的一台戏；画布景的时候一共画了多少个圆，记在 circles 里 */
function staged(people, sourceText, where) {
  const book = { characters: cast(people), pages: [] }, real = box.document.createElement; let circles = 0;
  const own = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), canvas: { width: 4, height: 4 }, ellipse: () => { circles += 1; } }, g = new Proxy(own, { get: (o, key) => (key in o ? o[key] : () => pen()), set: (o, key, value) => ((o[key] = value), true) });
  box.document.createElement = () => ({ width: 0, height: 0, getContext: () => g });
  try { return { ...puppets.scene(book, { segmentId: 's', sourceText }, where ?? puppets.places([{ sourceText, cast: puppets.castOf(book, sourceText) }])[0]), circles }; } finally { box.document.createElement = real; }
}

test('岸边的故事，台上全是水里的，就到水底下去演；有人在，就还在岸上', () => {
  const deep = staged('小鱼：一条小鲤鱼', '小鱼来了。', { time: 'day', place: 'deep' }).land, shore = staged('小雨：一个小女孩', '小雨来了。', { time: 'day', place: 'sea' }).land;
  assert.notEqual(deep, shore);
  assert.equal(staged('小丑鱼：橙色的小丑鱼；章鱼：紫色的章鱼', '大海里，小丑鱼和章鱼在浪花下面捉迷藏。').land, deep);
  assert.equal(staged('小鱼：一条小鲤鱼', '池塘里，小鱼在荷叶下游来游去。').land, deep);
  assert.equal(staged('小丑鱼：橙色的小丑鱼；小雨：一个小女孩', '大海边，小雨在沙滩上看见了小丑鱼。').land, shore);
  /* 小蓝说「水里」，也可能是瓶子漂在水面上：台上没有会游的，字里也没说潜下去，人就还在岸上 */
  assert.equal(staged('小雨：一个小女孩', '小雨把瓶子放进海里。', { time: 'day', place: 'deep' }).land, shore);
  assert.equal(staged('小雨：一个小女孩', '小雨潜到海底，看见一片珊瑚。', { time: 'day', place: 'deep' }).land, deep);
});

test('太阳、月亮自己就在台上，天上不再挂一个', () => {
  const [night, day] = ['night', 'day'].map((time) => (people) => staged(people, '他来了。', { time, place: 'meadow' }).circles), more = (people) => night(people) - day(people);
  assert.ok(more('太阳公公：圆圆的红脸') > more('小熊：棕色的小熊'), '白天，天上还挂着一个太阳');
  assert.ok(more('月亮姐姐：弯弯的月亮') < more('小熊：棕色的小熊'), '夜里，天上还挂着一个月亮');
});

test('字里说月亮、太阳这会儿不在天上，就不挂；说的是月光、是比方，或者后来又出来了，照挂', () => {
  const shines = ({ soft }) => soft.some(({ t, at }) => t === 'glow' && at[1] < 110), scene = (time, text, seen = '') => puppets.scene({ characters: cast('小雨：一个小女孩') }, { segmentId: 's', sourceText: text, visualText: seen, pageStarts: [0] }, { time, place: 'meadow' });
  for (const [time, want, texts] of [
    ['night', false, ['这是一个没有月亮的晚上。', '月亮躲进云里去了，四周黑漆漆的。', '月亮不见了，小雨决定把月亮找回来。', '乌云遮住了月亮。', '今晚看不见月亮。', '月亮还没有出来。', '月亮出来了一会儿，又被乌云遮住了。小雨说：“月亮怎么不见了？”']],
    ['night', true, ['小雨看着月亮。', '没有月亮那么亮的灯。', '月亮躲进云里，过了一会儿，月亮又露出了圆圆的脸。', '乌云遮住了太阳，天黑了。', '月亮终于从云里钻出来了。']],
    ['day', false, ['一大片乌云把太阳遮得严严实实。', '太阳躲到云后面去了。', '乌云飘过来，遮住了太阳。']],
    ['day', true, ['小雨撑开伞，挡住了刺眼的太阳光。', '大树遮住了太阳，树下很凉快。', '太阳出来了。', '月亮不见了，天亮了。', '太阳晒得没有力气。']],
  ]) for (const text of texts) assert.equal(shines(scene(time, text)), want, text);
  assert.equal(shines(scene('day', '小雨抬头看。', '乌云从右边飘来，遮住了太阳。')), false, '写在画面描述里的也算');
  const [{ then, ...first }] = puppets.places([{ sourceText: '', visualText: '画面。〔小雨|city|night〕\n画面。〔小雨|sea|night〕' }]), told = '这是一个没有月亮的晚上，小雨出了门。', two = puppets.scene({ characters: cast('小雨：一个小女孩') }, { segmentId: 's', sourceText: `${told}月亮出来了，海面亮晶晶的。`, visualText: '画面。〔小雨|city|night〕\n画面。〔小雨|sea|night〕', pageStarts: [0, told.length] }, { ...first, then });
  assert.deepEqual([shines(two), shines(two.next)], [false, true], '前一页没有，后一页出来了');
});

/** 一段接一段搭好的戏：天上有没有太阳、月亮，有几颗一闪一闪的星星 */
function skies(...parts) {
  const texts = parts.map((one) => { const [time, text] = one.split('｜'); return { sourceText: text, visualText: `画面。〔|meadow|${time}〕` }; });
  return puppets.places(texts).map((spot, i) => { const { soft } = staged('小雨：一个小女孩', texts[i].sourceText, spot); return { orb: soft.some(({ t, at }) => t === 'glow' && at[1] < 110), stars: soft.filter(({ t }) => t === 'star').length }; });
}

test('没有月亮的那一夜，后面几段也没有；月亮出来了、过了一天，才又有，只拿月亮打比方的不算。乌云遮住了太阳，雨停了才又有', () => {
  const orbs = (...parts) => [...skies(...parts)].map(({ orb }) => (orb ? '有' : '没有')).join(' ');
  assert.equal(orbs('night｜这是一个没有月亮的晚上。', 'night｜小雨提着灯往前走。', 'night｜小雨听见沙沙的响声。', 'night｜月亮出来了，路上亮堂堂的。', 'night｜小雨回家了。'), '没有 没有 没有 有 有');
  assert.equal(orbs('night｜这是一个没有月亮的晚上。', 'night｜小雨踩着月光往前走。'), '没有 有', '说到了月光，就是又有了');
  assert.equal(orbs('night｜这是一个没有月亮的晚上。', 'night｜“把网织成月亮的形状，光就会像月光一样洒下来。”', 'night｜大家把网织成了一个圆圆的月亮。', 'night｜小雨提着月亮形的灯笼。', 'night｜网亮起来了，柔和的光像月光一样洒满森林。'), '没有 没有 没有 没有 没有', '拿月亮打比方、织成月亮的样子，天上还是没有');
  assert.equal(orbs('night｜月亮躲起来了。', 'day｜小雨醒了。', 'night｜小雨又出门了。'), '没有 有 有', '天亮了，是新的一天');
  assert.equal(orbs('night｜月亮躲起来了。', 'night｜第二天夜里，小雨又出门了。'), '没有 有');
  assert.equal(orbs('day｜乌云遮住了太阳。', 'day｜雨哗哗地下。', 'day｜雨停了，小雨收起伞。'), '没有 没有 有');
});

test('字里说星星也躲起来了，夜里就一颗星星也不画，后面几段也一样', () => {
  const stars = (...parts) => [...skies(...parts)].map((one) => (one.stars ? '有' : '没有')).join(' ');
  assert.equal(stars('night｜小雨提着灯往前走。', 'night｜月亮和星星都躲起来了。', 'night｜小雨提着灯往前走。', 'night｜一颗星星亮了起来。'), '有 没有 没有 有');
  assert.equal(stars('night｜这是一个没有月亮的晚上。', 'night｜小雨提着灯往前走。'), '有 有', '只说没有月亮，星星还在');
  assert.equal(stars('night｜小雨提着灯往前走。', 'night｜今晚黑漆漆的，一颗星星也没有。', 'night｜小雨提着灯往前走。'), '有 没有 没有');
});

test('书里说了是什么颜色的东西，就剪成什么颜色；衣服上的小花不是花；热气球下面有篮子', () => {
  const real = box.document.createElement, drawn = (text) => {
    const fills = new Set(); let steps = 0; const own = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), canvas: { width: 4, height: 4 } }, g = new Proxy(own, { get: (o, key) => (key in o ? o[key] : () => { steps += 1; return pen(); }), set: (o, key, value) => { if (key === 'fillStyle') fills.add(value); o[key] = value; return true; } });
    box.document.createElement = () => ({ width: 0, height: 0, getContext: () => g });
    try { puppets.scene({ characters: cast('小雨：一个小女孩') }, { segmentId: 's', sourceText: text }, { time: 'day', place: 'room' }); } finally { box.document.createElement = real; }
    return { fills, steps };
  }, hue = (name) => puppets.look({ name }).hue;
  for (const [text, want, other] of [['小雨捡到一朵黄色的小花。', '黄色的球', '一朵花'], ['小雨牵着一个蓝气球。', '蓝色的球', '气球'], ['桌上放着一盏绿色的小台灯。', '绿色的球', '黄色的球']]) {
    const { fills } = drawn(text); assert.ok(fills.has(hue(want)), `${text}剪成${want}的颜色`); if (other !== '黄色的球') assert.ok(!fills.has(hue(other)), text);
  }
  assert.equal(on('小雨：一个小女孩', '小雨穿着一条小花裙。'), '小雨'); assert.equal(on('小雨：一个小女孩', '小雨捡到一朵小花。'), '小雨 花');
  /* 长在身上、戴在身上的，不是台上另外一样；用尾巴卷着的、挂在树上的才是 */
  for (const [text, want] of [['小雨看着萤火虫，它尾巴上的小灯笼一闪一闪的。', '小雨'], ['小雨的脖子上挂着一盏小星星灯。', '小雨 灯'], ['小雨的耳朵上别着一朵小红花。', '小雨'], ['小狐狸用尾巴卷起钥匙，递给小雨。', '小雨 钥匙'], ['树上挂着一盏小灯笼，小雨跑过去。', '小雨 灯笼']]) assert.equal(on('小雨：一个小女孩', text), want, text);
  assert.ok(drawn('小雨看见一个热气球。').steps > drawn('小雨看见一个气球。').steps, '热气球多剪一条彩带、一个篮子');
});

test('船和雪橇没有发动机的声音，也不按喇叭；坐轮椅的平平地往前去，不迈步子', () => {
  const cues = (people, action) => { const scene = puppets.scene({ characters: cast(people) }, { segmentId: 's', sourceText: `${cast(people)[0].name}来了。` }, { time: 'day', place: 'snow' }); return [...stage.compileShot({ seconds: 5, beats: [{ actor: 'c1', action, start: 0.5, seconds: 2, to: 'right' }, { actor: 'c1', action: 'talk', start: 3, seconds: 1 }] }, scene).cues].map(({ name }) => name).join(' '); };
  assert.match(cues('小汽车：一辆红色的小汽车', 'enter'), /engine.*honk/);
  for (const people of ['小雪橇：一只红色的雪橇', '小帆船：一艘白色的帆船']) assert.doesNotMatch(cues(people, 'enter') + cues(people, 'drive'), /engine|honk/, people);
  const walker = (outfit) => { const scene = puppets.scene({ characters: [{ name: '小鱼', appearance: '九岁女孩，短发', outfit }] }, { segmentId: 's', sourceText: '小鱼来了。' }, { time: 'day', place: 'city' }), shot = stage.compileShot({ seconds: 5, beats: [{ actor: 'c1', action: 'walk', start: 0.5, seconds: 2, to: 'right' }] }, scene); return { legs: scene.actors[0].joints.filter(({ id }) => /^leg/.test(id)).length, moved: stage.poseAt(shot, 'c1', 4).x, lift: Math.max(...Array.from({ length: 30 }, (_, i) => stage.poseAt(shot, 'c1', 0.6 + i * 0.06).lift)), sound: shot.cues[0].name }; };
  const [seated, afoot] = [walker('黄色T恤，坐在一辆亮黄色的轮椅上'), walker('黄色T恤，推着轮椅')];
  assert.ok(seated.legs === 0 && afoot.legs === 2);
  assert.ok(seated.moved > 60 && seated.lift < afoot.lift, `轮椅颠起来 ${seated.lift}，走路颠起来 ${afoot.lift}`);
  assert.equal(seated.sound, 'slide'); assert.notEqual(afoot.sound, 'slide');
});
