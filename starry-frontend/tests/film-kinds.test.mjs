import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { PUPPET_SHAPES } from '../scripts/deepseek-picturebook-utils.mjs';

/** 纸偶认人：书里写的是谁就剪成谁。
 *  没有插画的书全靠它：认不出来的角色会被剪成一个小男孩，小海鸥就成了「戴帽子的孩子」。 */

const courseware = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'courseware', 'shared');
const box = vm.createContext({ console });
box.self = box;
const pen = () => new Proxy({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), canvas: { width: 4, height: 4 } }, { get: (own, key) => (key in own ? own[key] : () => pen()), set: (own, key, value) => ((own[key] = value), true) });
box.document = { createElement: () => ({ width: 0, height: 0, getContext: pen }) };
for (const name of ['starry-stage', 'starry-sound', 'starry-puppets']) vm.runInContext(fs.readFileSync(path.join(courseware, `${name}.js`), 'utf8'), box);
const { StarryStage: stage, StarryPuppets: puppets } = box;

const table = (text) => text.trim().split('\n').map((line) => line.trim().split('｜'));
const look = (name, appearance = '', outfit = '', role = '') => puppets.look({ name, appearance, outfit, role });

test('小蓝真写出来的角色：海里的、小虫子、蔬菜、文具、天气，都认得', () => {
  for (const [name, appearance, want] of table(`
    横横｜一只圆滚滚的小螃蟹，有着橘红色的壳和两只大大的钳子，眼睛圆溜溜的，爱笑。｜crab
    壳壳｜一只背着螺旋形海螺壳的寄居蟹，壳上长着几根嫩绿的海草，眼睛从壳里探出来，总是好奇地张望。｜crab
    星星｜一只五角星形状的小海星，身体是柔和的粉紫色，表面有细小的白色斑点，像夜空中的星星。｜star
    海马爷爷｜一只年长的海马，身体是温暖的橙黄色，尾巴卷曲着，戴着一副圆圆的贝壳眼镜，胡须是细长的海草。｜seahorse
    豆丁｜小小的棕色蚂蚁，圆圆的脑袋，两根灵活的触角，一双亮晶晶的大眼睛，六条细细的腿。｜bug
    蜻蜓｜修长的身体，四片透明的翅膀在阳光下闪着蓝绿色的光，大大的复眼。｜bee
    毛毛虫｜胖乎乎的绿色身体，一节一节的，头顶有两根小触角，脸上总是挂着微笑。｜worm
    蝉｜深棕色的身体，透明的翅膀，大大的眼睛，肚子圆鼓鼓的。｜bee
    胡萝卜小红｜细细长长的橙色胡萝卜，头顶三片嫩绿叶子，眼睛圆圆的，脸颊有淡淡红晕｜radish
    土豆墩墩｜圆滚滚的浅黄色土豆，身上有几个小芽点，眼睛弯弯的像月牙｜lump
    小蘑菇点点｜小小的红伞蘑菇，伞盖上有白色圆点，细短的白色菌柄，眼睛亮晶晶｜mushroom
    叮叮｜圆圆的黄铜色老闹钟，头顶有两个小铃铛，脸上有两只大大的、总是滴答转的眼睛，指针是细细的红色。｜clock
    怀表奶奶｜小巧的银色怀表，表壳上刻着精致的花纹，表盘是温暖的奶油色，指针是优雅的蓝色。｜clock
    铅笔｜瘦瘦高高的黄色铅笔，头顶有一块粉红色橡皮，笔尖削得尖尖的，总是精神抖擞。｜pencil
    橡皮擦｜白白胖胖的方形橡皮擦，身上画着笑脸，边角被用得圆圆的。｜box
    彩彩｜独角兽，有着柔和的白色皮毛，鬃毛和尾巴是彩虹色的，额头有一只闪闪发光的金色独角。｜horse
    小考拉｜考拉，灰扑扑的绒毛，圆滚滚的大耳朵，黑亮的小鼻子。｜bear
    长颈鹿｜高高的长颈鹿，身上有温暖的黄色和棕色斑纹，长长的脖子，温柔的大眼睛。｜deer
    河马｜圆滚滚的河马，紫灰色的皮肤，大大的嘴巴，小小的耳朵。｜hippo
    点点｜一只金黄色的小猎豹，身上有圆圆的黑色斑点，尾巴长长的，耳朵圆圆的，眼睛又大又亮。｜cat
    小水獭｜一只棕色的小水獭，毛茸茸的，嘴巴扁扁的，胡须长长的，尾巴像桨一样。｜otter
    小浣熊｜一只灰色的小浣熊，眼睛周围有黑色的眼罩花纹，尾巴上有黑白相间的条纹。｜bear
    小石头｜圆滚滚的灰色小石头，表面有浅浅的白色纹路，长着一双亮晶晶的黑眼睛和弯弯的小嘴。｜lump
    风娃娃｜半透明的淡蓝色小精灵，身体像一缕卷曲的气流，有一双圆溜溜的眼睛和红扑扑的脸蛋。｜cloud
    小雪花｜六角形的白色小雪花，边缘闪着银光，有小小的笑脸。｜snow
    蒲公英种子｜毛茸茸的白色小伞兵，头顶一簇蓬松的绒毛，有一双好奇的大眼睛。｜fluff
    铁钩船长｜圆圆的红鼻子，浓密的白胡子，一只眼睛戴着黑眼罩，左手是闪亮的铁钩。｜boy
    鹦鹉波波｜羽毛是彩虹色的，头顶有一撮俏皮的黄色冠羽，大眼睛圆溜溜的。｜bird
    章鱼厨师墨墨｜八条灵活的触手，皮肤是柔和的紫色，眼睛像两颗黑葡萄。｜octopus`)) assert.equal(look(name, appearance).kind, want, `${name}：${appearance}`);
});

test('只有名字、没写长相，也认得出来', () => {
  for (const [want, names] of Object.entries({
    bird: '海鸥 老鹰 仙鹤 喜鹊 啄木鸟 孔雀 麻雀 燕子 公鸡 小鸡 鸽子 乌鸦 蜂鸟', duck: '天鹅 鸭子', bear: '考拉 树懒 浣熊 玩具熊', hippo: '河马 犀牛', horse: '斑马 毛驴 独角兽 小马', camel: '骆驼', cow: '老黄牛 牛魔王', monkey: '孙悟空', otter: '水獭 河狸', whale: '鲸鱼 虎鲸 海豚', seal: '海狮 海豹 海象', cat: '猎豹 黑豹', dog: '牧羊犬 狮子狗', rabbit: '袋鼠',
    crab: '螃蟹 龙虾 小虾 蝎子', octopus: '乌贼 水母', fish: '鲨鱼 金鱼 蝌蚪', bug: '蚂蚁 蚱蜢 甲虫 瓢虫 天牛 蜘蛛', bee: '蜻蜓 蝉 萤火虫', worm: '毛毛虫 蚕宝宝 小蛇', butterfly: '蝙蝠', snail: '蜗牛', frog: '蛤蟆', dino: '壁虎 变色龙 三角龙', dragon: '喷火龙 麒麟',
    boy: '巨人 稻草人 牧羊人 猎人 海盗 哪吒 教练 舞狮叔叔 赛车手', girl: '小精灵 天使 美人鱼 风婆婆 布娃娃', monster: '小怪兽 外星人 灰尘怪 细菌', robot: '机器猫 机器人 奥特曼', snowman: '雪人 雪孩子',
    planet: '地球 土星 小星球', signal: '红绿灯', tooth: '门牙 小牙齿', fiddle: '小提琴 吉他', note: '小音符', sign: '数字7 字母A 加号 小数点 问号', heart: '爱心', train: '小火车',
    snow: '雪花', drop: '雨滴 小溪', cloud: '风 云朵 风宝宝', rainbow: '彩虹', bolt: '闪电', bubble: '泡泡', hill: '大山', flower: '向日葵 荷花 牵牛花', tree: '小树苗 苹果树', leaf: '树叶 小草', seed: '种子 小芽', cactus: '仙人掌',
    lump: '石头 鸡蛋 包子 饼干 花生 牛角包 纽扣', long: '玉米 香蕉 蜡烛 牙刷 勺子 书签 电池', fruit: '橘子 草莓 西瓜 葡萄', chair: '椅子 小板凳', sofa: '沙发', broom: '扫帚 拖把', specs: '老花镜', sub: '潜水艇', sled: '雪橇',
    box: '橡皮 书包 枕头 冰箱 电视机 手机 电脑 积木 斑马线 垃圾桶 魔镜 洗衣机', cup: '杯子 茶壶 花瓶 老水井', clock: '闹钟 手表', house: '小屋 城堡', tower: '灯塔', flame: '火苗', bell: '铃铛', icecream: '冰淇淋', lolly: '棒棒糖', shell: '贝壳 海螺', boot: '袜子 雨靴', mitten: '手套', cap: '帽子',
  })) for (const name of names.split(' ')) assert.equal(look(name).kind, want, name);
});

test('名字和长相说的不是一样东西：听长相的；孩子叫什么都是孩子', () => {
  for (const [name, appearance, want] of table(`
    小虎｜一只橘色的小猫｜cat
    闪电｜一只黑色的小狗｜dog
    闪电｜红色的小赛车，车身有闪电贴纸｜car
    月亮船｜弯弯的小船，发着银光｜boat
    泡泡｜一条红色的小金鱼｜fish
    小雨滴｜从云朵里掉下来的小家伙｜drop
    兔子老师｜戴着眼镜的兔子｜rabbit
    小熊｜森林里的邮递员，棕色的毛｜bear
    花瓶姐姐｜一只青花瓷花瓶｜cup
    小树｜十岁男孩，瘦瘦高高｜boy
    小云｜长长的黑发，爱穿蓝裙子｜girl
    桃桃｜圆圆的苹果脸，扎着小辫子，黑色长发｜girl
    月亮婆婆｜圆圆的脸，慈祥的笑容，银白色长发｜moon`)) assert.equal(look(name, appearance).kind, want, `${name}：${appearance}`);
  for (const [name, appearance] of table(`
    石头｜虎头虎脑的，黑色短发，爱踢球
    星星｜圆圆的脸，黑色短发，穿着蓝色卫衣
    小红｜戴红帽子，圆圆的脸，黑色短发
    小红｜有一顶红色的帽子，爱笑
    豆豆｜圆圆的脸，爱笑`)) assert.match(look(name, appearance).kind, /^(?:boy|girl)$/, `${name}：${appearance}`);
});

test('考过的题：小蓝写的新书里认错过的，都改对了', () => {
  for (const [name, appearance, want] of table(`
    书签妹妹｜一枚细长的、浅黄色丝带书签，上面绣着几朵淡蓝色的小花。有一双明亮的大眼睛和甜甜的微笑。｜long
    积木国王｜由彩色木块拼成的方形身体，头戴一顶歪斜的纸皇冠，头顶缺了一个角，露出里面的木头纹理。｜box
    小火车嘟嘟｜红色车身，蓝色烟囱，黑色车轮，车头有一盏不亮的圆灯。｜train
    小牙齿白白｜一颗圆润的小门牙，白白胖胖的，头顶有一小撮翘起的呆毛，眼睛圆溜溜的。｜tooth
    牙刷骑士｜身材修长，头部是一簇蓬松的蓝色刷毛，像一顶帅气的头盔。｜long
    蛀牙细菌黑黑｜一团黑紫色、毛茸茸的小怪物，身体软塌塌的，长着两只滴溜溜转的黄色小眼睛。｜monster
    斑马线｜由一条条白色宽条纹组成的小家伙，身体像软软的云朵。｜box
    三角铁｜拟人化的三角铁，银色的三角形金属，闪闪发光。｜wedge
    老石｜一块方方正正的砚台，石面是深青灰色，上面有天然的石纹像皱起的眉头。｜box
    小光｜银红色相间的奥特曼玩具，胸口有蓝色的能量灯，眼睛会发光。｜robot
    咕噜星人｜圆嘟嘟的紫色外星人，有三只眼睛，头顶长着两根会发光的小触角。｜monster
    小芯｜圆柱形旧电池，银灰色外壳上有划痕，顶端正极凸起像戴着小帽子。｜long
    白键们｜一群白色的小精灵，身体像小小的云朵，头顶有两根细细的白色触角。｜ghost`)) assert.equal(look(name, appearance).kind, want, `${name}：${appearance}`);
  for (const [name, appearance] of table(`
    豆豆｜瘦高个儿，一头蓬松的棕色卷发，脸上有几颗小雀斑，总是咧着嘴笑。
    阿宝｜圆脸蛋，肉嘟嘟的腮帮，笑起来眼睛弯成月牙，头发短短的有点乱
    团团｜圆脸蛋，大眼睛，扎着两个小揪揪，笑起来有酒窝。`)) assert.match(look(name, appearance).kind, /^(?:boy|girl)$/, `${name}：${appearance}`);
});

test('小蓝写书的时候说了他是什么，就听小蓝的；小蓝能挑的词，纸偶剧场都剪得出来', () => {
  const told = (puppet, name, appearance = '') => puppets.look({ name, appearance, puppet }).kind;
  for (const [word, id] of Object.entries(PUPPET_SHAPES)) assert.equal(told(id, '阿某'), { fairy: 'girl', scarecrow: 'boy' }[id] || id, word); // 仙子是长翅膀的孩子，稻草人是稻草扎的孩子
  assert.equal(told('robot', '小光', '银色头盔，额头有一颗会发光的蓝色水晶'), 'robot', '光看文字猜不出来的');
  assert.equal(told('long', '蚯蚓先生', '一条胖乎乎的粉红色蚯蚓'), 'worm', '小蓝只说了形状，文字里明明是蚯蚓');
  assert.equal(told('cloudy', '小兔子跳跳'), 'rabbit', '不认得的词不算数');
  assert.equal(told('long', '红条纹袜', '长条形，红白相间条纹'), 'boot', '小蓝说是「长条的东西」，名字里写着是袜子');
  assert.equal(told('lump', '灰尘怪', '一团灰扑扑的绒毛'), 'monster', '「怪」是小怪兽');
  assert.match(told('box', '收音机小人儿', '方方的身体，头上有天线'), /^(?:boy|girl)$/, '「小人儿」是人');
});

test('单子上没有的动物，小蓝会挑个像的；名字里写明了，就听名字的', () => {
  const told = (puppet, name, appearance = '圆圆的脑袋，毛茸茸的身体') => puppets.look({ name, appearance, puppet }).kind;
  assert.equal(told('cat', '小树懒'), 'bear', '树懒说成猫');
  assert.equal(told('mouse', '袋鼠妈妈'), 'rabbit', '袋鼠说成老鼠');
  assert.equal(told('cat', '小老虎', '一只橘色的小猫，圆圆的脑袋'), 'cat', '叫小老虎的猫，长相里写着是猫');
  assert.equal(told('fox', '小熊猫', '红棕色的毛，尾巴一圈一圈的'), 'fox', '小熊猫不是黑白的');
  assert.equal(told('dog', '阿虎', '圆圆的脑袋'), 'dog', '名字里只有一个字像的，不算');
});

test('书里只说了是哪一类（会飞的昆虫、不会飞的鸟），听小蓝挑的；东西的名字和长相说的是一样，听书里的', () => {
  const told = (puppet, name, appearance) => puppets.look({ name, appearance, puppet }).kind;
  for (const [puppet, name, appearance, want] of [
    ['bee', '萤火虫', '小小的、会飞的昆虫，尾巴上有一个小灯笼', 'bee'], ['bee', '点点', '一只会发光的小虫子', 'bee'], ['bug', '萤火虫', '一只会发光的小虫子', 'bee'], ['penguin', '波波', '一只不会飞的鸟', 'penguin'], ['whale', '大蓝', '一条很大很大的鱼', 'whale'],
    ['bee', '毛毛', '一条绿色的毛毛虫', 'worm'], ['cat', '啾啾', '一只圆滚滚的小鸟', 'bird'],
    ['clock', '收音机', '一台老式棕色木头收音机，喇叭网像一张微笑的嘴', 'box'], ['clock', '录音机', '一台旧录音机', 'box'], ['flower', '爆米花', '圆滚滚的黄色爆米花，头顶戴着小纸帽', 'lump'], ['mitten', '红袜子', '一只红色棉袜，袜口有一圈白色条纹', 'boot'], ['boat', '小雪橇', '红色木质雪橇，前端微微翘起', 'sled'], ['lump', '老花镜', '一副圆圆的、金丝边的老花镜', 'specs'],
    ['seed', '小花生', '圆滚滚的浅棕色花生仁，头顶冒出一点小芽', 'seed'], ['shell', '珍珠姐姐', '圆润的河蚌，壳是淡粉色的', 'shell'], ['fluff', '蒲公英', '细长的茎秆顶着一团白色绒毛球', 'fluff'], ['box', '纸箱子', '一个普通的棕色纸箱', 'box'], ['box', '老箱子', '一个旧旧的木头箱子', 'chest'],
  ]) assert.equal(told(puppet, name, appearance), want, `${name}：${appearance}`);
});

/** 剪这个角色的时候，剪刀走过的每一步 */
function snips(character) {
  const real = box.document.createElement, steps = [], own = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), canvas: { width: 4, height: 4 } };
  const g = new Proxy(own, { get: (o, key) => (key in o ? o[key] : (...at) => { steps.push([key, ...at.map((v) => (typeof v === 'number' ? Math.round(v) : ''))].join(' ')); return pen(); }), set: (o, key, value) => ((o[key] = value), true) });
  box.document.createElement = () => ({ width: 0, height: 0, getContext: () => g });
  try { for (let i = 0; i < 2; i++) { steps.length = 0; puppets.portrait({ characters: [character] }, 'c1'); } } finally { box.document.createElement = real; } // 头一遍要现做纸的纹理，只看第二遍
  return steps.join('\n');
}

test('名字叫豆豆、长相里也没写是什么，照小蓝说的那个词剪：蝴蝶和蝙蝠记成一种剪法，剪出来可不一样', () => {
  const plain = '圆圆的脑袋，小小的身子', told = (being, puppet, appearance = plain) => ({ name: '豆豆', appearance, puppet, being });
  for (const [being, puppet, plainer] of [['蝙蝠', 'butterfly', '蝴蝶'], ['萤火虫', 'bee', '蜜蜂'], ['蜘蛛', 'bug', '蚂蚁'], ['蛇', 'worm', '毛毛虫'], ['蝎子', 'crab', '螃蟹'], ['瓶子', 'cup', '杯子'], ['袜子', 'boot', '鞋子'], ['凳子', 'chair', '椅子']]) {
    const [mine, named, other] = [told(being, puppet), { name: being, appearance: plain }, told(plainer, puppet)].map((one) => ({ steps: snips(one), hue: puppets.look(one).hue }));
    assert.equal(mine.steps, named.steps, `${being}：和名字就叫${being}的剪得一样`); assert.equal(mine.hue, named.hue, being); assert.notEqual(mine.steps, other.steps, `${being}不是${plainer}`);
  }
  for (const being of ['长颈鹿', '爆米花', '收音机', '热气球']) assert.equal(snips(told(being)), snips({ name: being, appearance: plain }), `单子上没有${being}，照样认得`);
  for (const [being, puppet, alike] of [['犀牛', 'cow', '牛'], ['变色龙', 'monster', '怪物'], ['袋鼠', 'deer', '鹿'], ['小鳄鱼', 'monster', '怪物'], ['水母', 'bubble', '泡泡'], ['海星', 'fish', '鱼'], ['蜻蜓', 'butterfly', '蝴蝶'], ['长颈鹿', 'long']])
    assert.equal(snips({ ...told(being, puppet), alike }), snips({ name: being, appearance: plain }), `挑的最像的是${alike}，剧场认得${being}，就照${being}剪`);
  for (const [being, puppet, alike] of [['沙漏', 'clock', '钟表'], ['热水袋', 'cup', '瓶子'], ['芦苇', 'tree', '树']]) assert.equal(snips({ ...told(being, puppet), alike }), snips(told(alike, puppet)), `剧场不认得${being}，就照${alike}剪`);
  assert.equal(puppets.look({ name: '萤火虫', appearance: '一只小小的甲虫，尾巴会发光', puppet: 'bee', being: '萤火虫' }).kind, 'bee', '萤火虫也是甲虫，可他就叫萤火虫');
  assert.equal(puppets.look(told('书虫')).kind, 'worm', '书虫是一条小虫子，不是一团');
  assert.deepEqual([told('鸡', 'bird'), told('鸟', 'bird'), told('猫', 'cat')].map((one) => [...puppets.castOf({ characters: [one], pages: [] }, '豆豆来了。')][0].kind), ['character', 'flyer', 'character'], '小鸡在地上走，不飞在天上');
  assert.equal(puppets.look(told('鸟', 'bird', '一只年长的猫头鹰')).like, '豆豆，一只年长的猫头鹰', '书里写明了是猫头鹰，小蓝说的就不算');
  assert.notEqual(puppets.look(told('鸡', 'bird', '胖乎乎的身子，红红的冠子')).hue, look('红色的小鸟').hue, '红的是冠子，不是整只鸡');
  assert.equal(look('大树妈妈', '高大的枫树，树冠像一把红色的大伞').hue, look('红色的树').hue, '树冠的颜色就是树的颜色');
});

test('稻草人剪成稻草扎的孩子，不是一棵草，也不是戴草帽的人', () => {
  const look = (ch) => { const { kind, straw, items } = puppets.look(ch); return [kind, straw, items.some((one) => one.id === 'straw')].join(); };
  assert.equal(look({ name: '阿草', appearance: '稻草做的身体，圆圆的脑袋上戴着一顶破旧的草帽' }), 'boy,true,true', '小蓝没说，照文字也认得');
  assert.equal(look({ name: '阿禾', appearance: '圆圆的麻布脑袋，笑弯弯的眼睛', puppet: 'scarecrow' }), 'boy,true,true', '没写帽子的，给他戴一顶');
  assert.equal(look({ name: '稻草人老禾', appearance: '脸上画着笑弯弯的眼睛', puppet: 'boy' }), 'boy,true,true');
  assert.equal(look({ name: '李爷爷', appearance: '花白的头发，头上戴着稻草编的帽子', puppet: 'boy' }).startsWith('boy,false'), true, '戴草帽的老人还是老人');
  assert.equal(look({ name: '稻草人的朋友', appearance: '一只棕色的小麻雀', puppet: 'bird' }).startsWith('bird,false'), true);
});

test('没写男孩女孩的，看书里叫他「他」还是「她」', () => {
  const kindIn = (text, name, appearance = '圆圆的脸，爱笑') => puppets.castOf({ characters: [{ name, appearance }], pages: [{ text }] }, text).find((one) => one.name === name).C.kind;
  for (const name of ['小胖', '阿某', '乐乐', '小满']) {
    assert.equal(kindIn(`${name}跑向球门。他深吸一口气。`, name), 'boy', name);
    assert.equal(kindIn(`${name}跑向球门。她深吸一口气。`, name), 'girl', name);
  }
  assert.equal(kindIn('船长举起望远镜。她看见了小岛。', '船长'), 'girl', '船长也可以是女的');
  assert.equal(kindIn('小胖说：“她在哪儿？”他们都笑了，其他人也笑了。', '小胖', '黑色短发'), 'boy', '嘴里说的、「他们」「其他」都不算');
});

test('小蓝说是男孩，书里却一直叫「她」、穿着裙子：听书里的；仙子有翅膀，没说是男是女就是女孩', () => {
  const inBook = (text, ch) => puppets.castOf({ characters: [ch], pages: [{ text }] }, text)[0].C;
  assert.equal(inBook('小满跑过来。她笑了。她坐下。她又笑了。', { name: '小满', appearance: '圆脸', outfit: '黄色的裙子', puppet: 'boy' }).kind, 'girl');
  assert.equal(inBook('小满跑过来。她笑了。', { name: '小满', appearance: '一个小男孩', puppet: 'boy' }).kind, 'boy', '写明了是男孩，不改');
  for (const [name, want] of [['露珠仙子', 'girl'], ['花仙子哥哥', 'boy']]) { const { kind, wings } = puppets.look({ name, appearance: '背后有一对透明的翅膀', puppet: 'fairy' }); assert.deepEqual([kind, wings], [want, true], name); }
});

test('头发、胡子、裤子照书里写的剪；胡子眉毛的颜色不当成身子的颜色', () => {
  const girl = (appearance, outfit = '') => look('小雨', `一个小女孩，${appearance}`, outfit);
  for (const [text, want] of [['扎着两个小辫子', 'pigtails'], ['扎着高高的马尾辫', 'ponytail'], ['扎着两个小揪揪', 'buns'], ['头发盘成圆圆的发髻', 'bun'], ['齐耳短发', '']]) assert.equal(girl(text).hairdo, want, text);
  assert.equal(look('阿墨', '九岁的小男孩，头发用一根蓝布条扎成小髻').hair, null, '蓝的是布条，不是头发');
  assert.equal(look('老杰克', '灰白相间的大胡子').beard, look('灰色的气球').hue); assert.equal(look('保安大叔', '下巴上有一点点胡茬').beard, null);
  assert.equal(look('小雪', '小女孩', '蓝色球衣，白色短裤，红色球鞋').pants, look('白色的气球').hue);
  assert.equal(look('龙王', '长长的白胡子像海草一样飘着').hue, look('龙').hue, '白的是胡子');
  assert.equal(look('彗星', '一颗会发光的蓝色星星').hue, look('蓝色的气球').hue, '「发光」不是头发');
});

test('没见过的，照它的样子猜一个最像的，不会变成孩子', () => {
  for (const [name, appearance, want] of table(`
    小不点｜一只羽毛蓬松的小家伙｜bird
    阿毛｜一只毛茸茸的小动物，圆圆的耳朵｜bear
    咚咚｜一个会说话的指南针｜clock
    呼呼｜一把会扇风的大蒲扇｜lump
    小方｜一台老旧的打字机｜box
    细细｜一根银色的绣花针｜long
    燕子风筝｜一只轻飘飘的燕子风筝｜kite
    兔子灯｜一盏圆滚滚的兔子灯｜lantern`)) assert.equal(look(name, appearance).kind, want, `${name}：${appearance}`);
});

test('没写颜色就用它本来的颜色；「像一顶小帽子」不是帽子，围裙不是裙子', () => {
  const same = (a, b) => assert.equal(look(a).hue, look('气球', b).hue, `${a}是${b}`);
  for (const [a, b] of [['海鸥', '白色的气球'], ['考拉', '灰色的气球'], ['小鸡', '黄色的气球'], ['草莓', '红色的气球'], ['茄子', '紫色的气球'], ['蚂蚁', '棕色的气球'], ['瓢虫', '红色的气球']]) same(a, b);
  assert.equal(look('叮叮', '圆圆的老闹钟，指针是细细的红色').hue, look('闹钟').hue, '指针的颜色不是它的颜色');
  for (const [name, appearance, outfit, b] of [
    ['燕子风筝', '一只轻飘飘的燕子风筝', '身上画着黄色的条纹', '黄色的气球'], ['旧沙发', '一张蓝色的旧沙发，软软的', '', '蓝色的气球'], ['红条纹袜', '长条形，红白相间条纹，袜口有一圈蓝色边', '', '红色的气球'], ['蓝圆点袜', '浅蓝色底布满白色圆点，袜口有黄色边', '', '蓝色的气球'], ['黑板擦', '一块方方正正的黑板擦', '身上沾着白白的粉笔灰', '天蓝色的气球'],
  ]) assert.equal(look(name, appearance, outfit).hue, look('气球', b).hue, `${name}是${b}`);
  const wears = (...ch) => [...look(...ch).items].map((item) => item.id).join(' ');
  assert.equal(wears('小石头', '圆滚滚的灰色小石头', '没有衣物，身上长着一小片嫩绿的青苔，像一顶小帽子。'), '');
  assert.equal(wears('河马', '圆滚滚的河马', '腰间系着一条用荷叶做的围裙。'), 'apron');
  assert.equal(wears('彩彩', '白色的独角兽', '脖子上系着一条天蓝色的丝带'), 'scarf');
  const santa = look('圣诞老人', '圆滚滚的肚子，白花花的大胡子', '红色镶白边的圣诞套装，黑色皮带，一顶红帽子');
  assert.equal(wears('圣诞老人', '白花花的大胡子', '红色镶白边的圣诞套装，一顶红帽子'), 'coat santa'); assert.ok([...santa.items].every(({ hue }) => hue === look('红色的气球').hue) && santa.beard, '圣诞老人一身红，白胡子');
});

test('身上写着字的一直朝正面：站在右边、往左走，「7」都不会反过来；别的角色照样转身', () => {
  const book = { characters: [['小兔', '白色的小兔'], ['数字7', '蓝色的数字7，有手有脚'], ['字母R', '红色的字母R']].map(([name, appearance]) => ({ name, appearance })) };
  const scene = puppets.scene(book, { segmentId: 's', plot: '小兔、数字7和字母R在一起玩。' }, { time: 'day', place: 'room' }), shot = stage.compileShot({ seconds: 6, mood: 'sunny', beats: ['c1', 'c2', 'c3'].map((actor) => ({ actor, action: 'walk', start: 0.4, seconds: 1.4, to: actor === 'c1' ? 'right' : 'left' })).concat({ actor: 'c1', action: 'walk', start: 3, seconds: 1.4, to: 'left' }), camera: [], effects: [] }, scene);
  assert.equal(scene.actors.filter((a) => a.id !== 'c1' && a.faces === 'front').length, 2);
  for (const id of ['c2', 'c3']) for (let t = 0; t < 6; t += 0.2) assert.equal(stage.poseAt(shot, id, t).flip, 1);
  assert.equal(stage.poseAt(shot, 'c1', 5).flip, -1);
});

test('新添的角色都有脸，能走、能挥手或者扇翅膀；飞的游的在半空，别的站在地上', () => {
  const FLY = 'seahorse snow rainbow bolt fluff bubble bee butterfly planet note sub plane fish'.split(' '), RIDE = ['sled', 'boat'];
  const cast = '螃蟹 寄居蟹 龙虾 蚂蚁 瓢虫 蜘蛛 毛毛虫 小蛇 海马 雪花 彩虹 闪电 泡泡 蒲公英种子 蜻蜓 蝙蝠 乌龟 河马 水獭 长颈鹿 考拉 斑马 独角兽 蘑菇 胡萝卜 玉米 草莓 石头 书包 闹钟 茶壶 小屋 灯塔 火苗 树叶 种子 铃铛 仙人掌 冰淇淋 棒棒糖 贝壳 雨靴 手套 帽子 大山 骆驼 蝎子 地球 土星 红绿灯 门牙 小提琴 音符 数字7 爱心 三角铁 书签 牙刷 电池 手机 积木 斑马线 钢琴 垃圾桶 魔镜 洗衣机 纽扣 毛笔 潜水艇 雪橇 扫帚 拖把 沙发 椅子 老花镜 爆米花 老水井 黑板擦 灯笼鱼 纸飞机 小纸船'.split(' ');
  for (const name of cast) {
    const { kind } = look(name), scene = puppets.scene({ characters: [{ name }, { name: '小狐狸' }] }, { segmentId: 's1', sourceText: `${name}和小狐狸在草地上。` }), actor = scene.actors.find((item) => item.id === 'c1');
    assert.equal(actor.kind, RIDE.includes(kind) ? 'vehicle' : FLY.includes(kind) ? 'flyer' : 'character', name);
    assert.equal(!!actor.hang, FLY.includes(kind), `${name} 站在哪`);
    const [bx, by, bw, bh] = actor.box, inside = ([x, y]) => x > bx && x < bx + bw && y > by && y < by + bh;
    assert.ok(actor.eyes.length === 2 && [...actor.eyes, actor.mouth].every(inside), `${name} 的脸在身子上`);
    assert.ok(actor.joints.every((joint) => [...joint.a, ...joint.b, joint.r].every(Number.isFinite)), `${name} 的关节`);
    const shot = stage.compileShot({ seconds: 6, beats: [{ actor: 'c1', action: 'jump', start: 0.5, seconds: 1 }, { actor: 'c1', action: 'walk', start: 2, seconds: 2, to: 'center' }] }, scene);
    const x = (t) => stage.poseAt(shot, 'c1', t).x; assert.ok(Math.abs(x(5) - x(0)) > 20, `${name} 走得动`);
    if (/crab|bug|bat|fruit|lump|box|sofa|chair|broom|specs|clock|cup|house|tower|mushroom|radish|long|signal|tooth|fiddle|sign|heart|wedge/.test(kind)) assert.ok(actor.joints.some((joint) => joint.id === 'armL') && actor.joints.some((joint) => joint.id === 'legR'), `${name} 有手有脚`);
  }
});
