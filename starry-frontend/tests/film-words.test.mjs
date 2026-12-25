/**
 * 孩子常说的话都要听得懂：一句话一行，右边是应该听成的样子。
 * 写法：角色:动作>去哪×几次「剧本上写的原词」，+效果，镜头:怎么动@拍谁，气氛:什么。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, actedSpots, actedWords, describeBeat, directSegment, halvesOf, hear, normalizeFilmScript, reviseSegmentLocally, turnOf, turnOver, FILM_JOB_SCHEMA } from '../src/lib/animation/film-script.mjs';

const CAST = [
  { id: 'bear', name: '小熊', kind: 'character', aliases: ['熊'] },
  { id: 'bunny', name: '小兔', kind: 'character', aliases: ['兔子', '小白兔'] },
  { id: 'star', name: '小星星', kind: 'flyer', aliases: ['星星'] },
  { id: 'car', name: '橘橘', kind: 'vehicle', aliases: ['橙色的车'] },
  { id: 'tree', name: '大树', kind: 'thing', aliases: ['树'] },
  { id: 'ball', name: '皮球', kind: 'thing', aliases: ['球'] },
];

function told(text) {
  const { beats, cues, effects, mood } = hear(text, CAST);
  return [
    ...beats.map((beat) => `${beat.actor}:${beat.action}${beat.to ? `>${beat.to}` : ''}${beat.from ? `<${beat.from}` : ''}${beat.times > 1 ? `×${beat.times}` : ''}${beat.say ? `「${beat.say}」` : ''}`),
    ...cues.map((cue) => `镜头:${cue.move}${cue.target ? `@${cue.target}` : ''}`),
    ...effects.map((effect) => `+${effect.type}`),
    ...(mood ? [`气氛:${mood}`] : []),
  ].join(' ');
}

const TABLE = `
小熊抬头看天 = bear:look「抬头看天」
小熊抬头看 = bear:look「抬头看」
小熊看着小兔 = bear:look「看着小兔」
小熊回头看 = bear:look「回头看」
小熊低头看 = bear:lean「低头看」
小熊转过头 = bear:look「转过头」
小熊转身 = bear:spin「转身」
小熊往左看 = bear:look「往左看」
小熊看看左边 = bear:look「看看左边」
小熊东看看西看看 = bear:look「东看看西看看」
小熊闭上眼睛 = bear:sleep「闭上眼睛」
小熊睡着了 = bear:sleep
小熊醒来 = bear:stretch「醒来」
小熊站起来 = bear:jump「站起来」
小熊坐下 = bear:sit「坐下」
小熊蹲下来 = bear:sit「蹲下来」
小熊躺下 = bear:fall「躺下」
小熊滑倒 = bear:fall
小熊跌倒又爬起来 = bear:fall bear:jump「爬起来」
小熊爬过来 = bear:walk「爬过来」
小熊后退一步 = bear:walk>back「后退一步」
小熊往后退 = bear:walk>back「往后退」
小熊走出去 = bear:walk>out-right
小熊跑掉了 = bear:run>out-right
小熊抱住小兔 = bear:walk>bunny bear:lean「抱住小兔」 +hearts
小熊抱抱小兔 = bear:walk>bunny bear:lean「抱抱小兔」 +hearts
小熊拉着小兔的手 = bear:walk>bunny bear:lean「拉着小兔的手」
小熊和小兔手拉手 = bear:sway「手拉手」 bunny:sway「手拉手」
小熊牵着小兔走 = bear:walk bunny:walk
小熊拍拍小兔 = bear:walk>bunny bear:lean「拍拍小兔」
小熊推小兔一下 = bear:walk>bunny bear:lean「推小兔」
小熊躲起来 = bear:vanish「躲起来」
小熊躲到大树后面 = bear:walk>tree
小熊藏起来 = bear:vanish「藏起来」
小熊探出头 = bear:appear「探出头」
小熊跳舞 = bear:dance +notes
小熊扭屁股 = bear:dance「扭屁股」
小熊扭来扭去 = bear:dance「扭来扭去」
小熊举手 = bear:wave「举手」
小熊举起手 = bear:wave「举起手」
小熊打招呼 = bear:wave「打招呼」
小熊跺脚 = bear:bounce「跺脚」
小熊害怕 = bear:shake「害怕」 气氛:tense
小熊惊讶 = bear:startle「惊讶」 +surprise
小熊发呆 = bear:hold「发呆」
小熊说话 = bear:talk
小熊大喊 = bear:talk「大喊」
小熊大叫 = bear:talk「大叫」
小熊说：“我们快跑吧！” = bear:talk
“快跑！”小熊喊。 = bear:talk「喊了一声」
小熊唱歌 = bear:talk「唱歌」 +notes
小熊喝水 = bear:eat「喝水」
小熊变成彩色 = bear:color
小熊变没了 = bear:vanish「变没」
小熊游泳 = bear:swim
小熊游到右边 = bear:swim>right
小熊翻个跟斗 = bear:roll「翻跟斗」
小星星掉下来 = star:fly>down「掉下来」
小星星升上天空 = star:fly>up「升上天空」
小星星慢慢升起来 = star:fly>up「升起来」
橘橘按喇叭 = car:talk「按喇叭」
橘橘掉头 = car:spin「掉头」
橘橘漂移 = car:slide「漂移」
橘橘加速 = car:drive「加速」
树叶飘下来 = +leaves
彩带飘下来 = +confetti
撒花瓣 = +petals
打雷了 = +lightning
一道闪电 = +lightning
放烟花 = +fireworks
太阳出来了 = +light 气氛:sunny
天亮了 = +light 气氛:sunny
月亮出来了 = 气氛:night
画面变暗 = 气氛:night
镜头对准小熊 = 镜头:push@bear
镜头转到小兔 = 镜头:push@bunny
特写小熊的脸 = 镜头:push@bear
小熊小兔一起跳 = bear:jump bunny:jump
大家一起跳舞 = all:dance +notes
他们拥抱 = all:lean「拥抱」 +hearts
他们抱在一起 = all:lean「抱在一起」 +hearts
小熊跳的时候小兔拍手 = bear:jump bunny:cheer「拍手」
小熊跳的时候，小兔拍手 = bear:jump bunny:cheer「拍手」
小熊慢慢地走到小兔身边，然后抱住它 = bear:walk>bunny bear:lean「抱住它」 +hearts
小熊飞快地跑到右边，刹住，回头看 = bear:run>right bear:hold bear:look「回头看」
小熊先看看左边，再看看右边，最后跑了 = bear:look「看看左边」 bear:look「看看右边」 bear:run
小熊大吼一声 = bear:talk「大吼」
小熊喵喵叫 = bear:talk「喵喵叫」
小熊摇尾巴 = bear:sway「摇尾巴」
小熊画画 = bear:lean「画画」
小熊打开盒子 = bear:lean「打开盒子」
小熊害羞 = bear:sway「害羞」
小熊把皮球扔出去 = bear:lean「扔出去」 ball:fly>out-right
小熊踢皮球 = bear:lean「踢皮球」 ball:fly>up
皮球弹起来 = ball:bounce
小熊起床 = bear:stretch「起床」
小熊看起来很好吃 =
皮球很好看 =
我说小熊跳一下 = bear:jump
小熊跟小兔说对不起 = bear:nod
怎么说呀 =
橘橘开始跑 = car:run
小熊一下子扑过来 = bear:run「扑过来」
小熊在地上打滚 = bear:roll「打滚」
皮球砰的一声爆了 = ball:vanish「爆了」
小星星拍拍翅膀飞走了 = star:flap star:exit>out-right
小星星落在小熊头上 = star:fly>bear
橘橘撞到了大树 = car:run>tree「撞到了大树」
橘橘撞到了石头 = car:run「撞了上去」
小熊跳到左边 = bear:hop>left
小熊跳到石头上 = bear:jump「跳到石头上」
小熊站在门口 = bear:hold「站在门口」
小熊跑过小桥 = bear:run「跑过小桥」
小熊走到了河边 = bear:walk「走到了河边」
小熊把皮球递给小兔 = bear:lean「递给小兔」 ball:fly>bunny
小熊送给小兔一个皮球 = bear:lean「送给小兔」 ball:fly>bunny
大树慢慢张开了 = tree:sway「张开」
天空下起了大雪 = +snow
小熊伤心地哭了起来 = bear:sad +drops 气氛:sad
小熊给小兔一个拥抱 = bear:walk>bunny bear:lean「拥抱」 +hearts
小熊发现了皮球 = bear:look「发现了皮球」
小兔看呆了 = bunny:look
小熊踢了一脚 = bear:lean「踢了一脚」
小熊拿着皮球跑 = bear:run ball:slide
小兔跑得比小熊快 = bunny:run
小熊跳到大树上 = bear:hop>tree
小熊追着皮球跑 = bear:run>ball
大家一起挥手说再见 = all:wave
镜头慢慢拉远，看到整个小镇 = 镜头:pull
小熊跳出来，吓了小兔一跳 = bear:enter「跳出来」 bunny:startle
小熊把皮球放飞了 = bear:lean「松开手」 ball:fly>up
皮球慢慢升起来 = ball:fly>up「升起来」
小兔看看左边看看右边 = bunny:look「看看左边」 bunny:look「看看右边」
小熊打了个大大的哈欠 = bear:stretch「打哈欠」
小熊伸了个懒腰 = bear:stretch
小熊翻了好几个跟头 = bear:roll「翻跟头」
小熊许了一个愿望 = bear:sleep「许愿」
小熊叹了口气 = bear:sad「叹气」 气氛:sad
小熊打了个盹 = bear:sleep「打盹」
小兔拍着手跑过来 = bunny:cheer「拍手」 bunny:run
小熊跳起了舞 = bear:dance +notes
小熊扑了过去 = bear:run「扑过去」
小熊尝了口辣椒 = bear:eat「尝了口辣椒」
小熊低头一看 = bear:look「低头一看」
小熊撑开伞 = bear:lean「撑开伞」
小熊吹灭了蜡烛 = bear:blow「吹灭了蜡烛」
小熊吹起了泡泡 = bear:blow +bubbles
小熊拿起手电筒 = bear:lean「拿起手电筒」
小熊张开双臂 = bear:lean「张开双臂」
小熊抱着枕头 = bear:lean「抱着枕头」
小熊望着远处的灯光 = bear:look「望着远处的灯光」 +light
小熊举起话筒 = bear:wave「举起话筒」
小熊捂住嘴巴 = bear:lean「捂住嘴巴」
小熊挖了一个小坑 = bear:lean「挖了一个小坑」
小熊把小兔背了起来 = bear:walk>bunny bear:lean「背起小兔」
小熊把小兔抱在怀里 = bear:walk>bunny bear:lean「抱住小兔」 +hearts
小熊翻了两个跟头 = bear:roll×2「翻跟头」
小熊一不小心滑了下去 = bear:slide>down「滑了下去」
风把小熊的围巾吹得飘了起来 = +wind
小熊驾驶飞船来到小兔家 = bear:walk>bunny
小熊来到森林 = bear:walk「来到森林」
小熊回到原来的位置 = bear:walk>home
小熊去右边 = bear:walk>right
小熊跑去右边 = bear:run>right
小熊回家了 = bear:walk「回家」
小熊跑回家 = bear:run>home
小熊骑着自行车去上学 = bear:walk「骑着自行车」
小熊守在门口 = bear:hold「守在门口」
小兔跃出水面 = bunny:jump「跃出水面」
小熊爬上山顶 = bear:walk>up「爬上山顶」
小熊和小兔手拉手走下山 = bear:sway「手拉手」 bunny:sway「手拉手」 bear:walk>down「走下山」 bunny:walk>down「走下山」
小熊跟着小兔跑来跑去 = bear:run>bunny
小熊跑来跑去 = bear:run「跑来跑去」
橘橘往后倒 = car:drive>back「往后倒」
小熊的皮球飞走了 = ball:exit>out-right
小熊和小兔的皮球滚远了 = ball:roll
小熊的肚子越来越大 = bear:grow
小熊的帽子掉下来了 =
小熊的帽子突然飞走了 =
小兔的萝卜不见了 =
小熊看见小兔跳起来了 = bear:look「看见小兔」 bunny:jump
小熊让小兔跳起来 = bunny:jump
小熊叫小兔过来 = bunny:walk「过来」
小熊请小兔坐下 = bunny:sit「坐下」
小熊看着小兔转圈，也转起圈来 = bear:look「看着小兔」 bunny:spin bear:spin
小熊看着小兔笑了 = bear:look「看着小兔」 bear:laugh
小熊听见小兔哭了 = bear:look「听见小兔」 bunny:sad +drops
小熊看着皮球滚远了 = bear:look「看着皮球」 ball:roll
小熊发现小兔睡着了 = bear:look「发现小兔」 bunny:sleep
小兔听小熊讲故事 = bear:talk「讲故事」
小熊让大家安静下来 = all:hold「安静下来」 气氛:calm
小熊带小兔去散步 = bear:walk「散步」 bunny:walk「散步」
小熊用力一吹，把小兔吹走了 = bear:blow bunny:exit +wind
小熊又把小兔吹了一下 = bear:blow
小熊凑近小兔 = bear:walk>bunny bear:lean「凑近小兔」
小熊爬到树上 = bear:walk>tree
小熊爬到屋顶上 = bear:walk「爬到屋顶上」
小熊抖了抖身子 = bear:shake「抖了抖」
小熊揉了揉眼睛 = bear:lean「揉了揉眼睛」
小熊拍拍胸口 = bear:lean「拍拍胸口」
小熊挠挠头 = bear:look「挠挠头」
小熊从书里飞了出来 = bear:enter「飞出来」
小熊从左边跑出来 = bear:enter<left
小熊低头找东西 = bear:look「低头找东西」
小熊找来一根绳子 = bear:lean「找来一根绳子」
小熊深深地吸了一口气 = bear:stretch「深吸一口气」
小熊推开门 = bear:lean「推开门」
小熊摇了摇头 = bear:refuse
小熊和小兔玩游戏 =
小熊的心跳得好快 =
小熊滑稽地笑了 = bear:laugh 气氛:funny
小熊坐在摇椅上 = bear:sit「坐下」
小熊摸摸圆滚滚的肚子 = bear:lean「摸摸圆滚滚的肚子」
小熊端来滚烫的汤 = bear:lean「端来滚烫的汤」
小熊吃力地搬起箱子 = bear:lean「搬起箱子」
小熊许下了一个愿望 = bear:sleep「许愿」
小熊画了一幅画 = bear:lean「画画」
小熊讲了一个有趣的故事 = bear:talk「讲故事」 气氛:funny
小熊披上外套，背上书包 = bear:lean「披上外套」 bear:lean「背上书包」
小星星落到大树上 = star:fly>tree
`
  .trim()
  .split('\n')
  .map((line) => line.split(' =').map((part) => part.trim()));

test('孩子常说的话，一句一句都听得懂', () => {
  const wrong = TABLE.filter(([say, want]) => told(say) !== want).map(([say, want]) => `${say}\n    应该：${want || '（没有动作）'}\n    听成：${told(say) || '（没听出）'}`);
  assert.deepEqual(wrong, [], `\n${wrong.join('\n')}`);
});

test('剧本上写的是孩子自己的词，小蓝照着念一遍还能听成同一个动作', () => {
  for (const [say] of TABLE) {
    for (const beat of hear(say, CAST).beats) {
      const line = describeBeat(beat, { cast: CAST });
      if (beat.say) assert.ok(line.includes(beat.say), `${say} → ${line}`);
      const again = hear(line, CAST).beats.map((item) => item.action);
      assert.ok(again.includes(beat.action), `${say} → ${line} → ${again}`);
    }
  }
});

test('从哪边出画、从哪边进来，听得懂，剧本也写得顺', () => {
  const table = {
    橘橘从左边离开了画面: 'car:exit>out-left',
    橘橘从左边开出画面: 'car:drive>out-left',
    小星星从上面飞出画面: 'star:fly>out-up',
    小熊往上飞出去: 'bear:fly>out-up',
    小熊跑出画面: 'bear:run>out-right',
    皮球滚出画面: 'ball:roll>out-right',
    小兔从左边走进来: 'bunny:enter<left',
  };
  for (const [text, want] of Object.entries(table)) assert.equal(told(text), want, text);
  const line = (beat) => describeBeat({ times: 1, amount: 'medium', pace: 'normal', ...beat }, { cast: CAST });
  assert.equal(line({ actor: 'car', action: 'drive', to: 'out-right', pace: 'fast' }), '橘橘飞快地从右边开出画面');
  assert.equal(line({ actor: 'ball', action: 'exit', to: 'out-left' }), '皮球从左边离开了画面');
  assert.equal(line({ actor: 'bear', action: 'exit' }), '小熊离开了画面');
  assert.equal(line({ actor: 'bunny', action: 'enter', from: 'left' }), '小兔从左边进场');
  for (const action of ['walk', 'run', 'hop', 'drive', 'fly', 'slide', 'roll', 'swim', 'exit'])
    for (const to of ['out-left', 'out-right', 'out-up']) {
      const actor = action === 'drive' ? 'car' : 'bear';
      const [again] = hear(line({ actor, action, to }), CAST).beats;
      assert.deepEqual([again?.action, again?.to], [action, to], line({ actor, action, to }));
    }
});

test('走出画面以后还有他的戏，又没写他回来：停在画面边上，不然演了也看不见', () => {
  const segment = { segmentId: 'seg2', order: 2, approxSec: 6, cast: CAST };
  const acts = (beats, actor) => beats.filter((beat) => beat.actor === actor && !beat.extra).map(({ action, to }) => (to ? `${action}>${to}` : action));
  const plays = (studentIdea) => directSegment({ ...segment, studentIdea }).beats;

  /* 照着说的话排 */
  assert.deepEqual(acts(plays('小熊跑走了，再摔倒'), 'bear'), ['run>right', 'fall']);
  assert.deepEqual(acts(plays('橘橘开出画面，橘橘按喇叭'), 'car'), ['drive>right', 'talk']);
  assert.deepEqual(acts(plays('小熊跑出画面，小熊又跑回来，挥挥手'), 'bear'), ['run>out-right', 'run>home', 'wave'], '说了回来的，就让他先出去');
  assert.deepEqual(acts(plays('小熊跑走了，小兔挥挥手'), 'bear'), ['exit>out-right'], '后面没有他的戏，走了就走了');

  /* 改一处：先演完再走；说了「最后」，就不走了 */
  const base = directSegment({ ...segment, studentIdea: '小熊点点头，小熊跑走了' });
  assert.deepEqual(acts(reviseSegmentLocally(segment, base, '小熊转个圈').beats, 'bear'), ['nod', 'spin', 'exit>out-right']);
  assert.deepEqual(acts(reviseSegmentLocally(segment, base, '最后小熊挥挥手').beats, 'bear'), ['nod', 'run>right', 'wave']);

  /* 模型写漏了：飞出画面以后又让他看月亮 */
  const job = { schema: FILM_JOB_SCHEMA, segments: [{ ...segment, segmentId: 'seg1', order: 1, title: '一', studentIdea: '小星星飞出来，一起看月亮', sourceText: '' }] };
  const written = (...beats) => normalizeFilmScript({ segments: [{ segmentId: 'seg1', beats }] }, job).script.segments[0].beats;
  assert.deepEqual(acts(written({ actor: 'star', action: 'fly', to: 'out-up', start: 1, seconds: 1.6 }, { actor: 'star', action: 'look', start: 4, seconds: 1.2 }), 'star'), ['fly>up', 'look']);
  assert.deepEqual(acts(written({ actor: 'star', action: 'fly', to: 'out-up', start: 1, seconds: 1.6 }, { actor: 'star', action: 'spin', start: 1.4, seconds: 1 }), 'star'), ['fly>out-up', 'spin'], '一边飞走一边转圈，看得见');
  assert.deepEqual(acts(written({ actor: 'car', action: 'exit', start: 0.4, seconds: 1.6 }, { actor: 'car', action: 'enter', from: 'left', start: 3, seconds: 1.2 }), 'car'), ['exit', 'enter']);
});

test('说出口的话写成「说……」，别的原词照写', () => {
  const line = (say, more) => describeBeat({ actor: 'bear', action: 'talk', times: 1, amount: 'medium', pace: 'normal', say, ...more }, { cast: CAST });
  assert.equal(line('对不起', { pace: 'slow' }), '小熊慢慢说「对不起」');
  assert.equal(line('没关系', { amount: 'small' }), '小熊小声说「没关系」');
  assert.equal(line('我来帮你'), '小熊说「我来帮你」');
  for (const say of ['说对不起', '许愿', '肚子咕咕叫', '唱歌', '打招呼']) assert.equal(line(say), `小熊${say}`);
});

test('有人就叫「小雨」「星星」「抱抱」「开心」：说到他，天上不下雨、不冒星星，也不多做动作；真说下小雨了，还是下', () => {
  const heard = (text, ...cast) => hear(text, cast.map((name, index) => ({ id: `c${index + 1}`, name, kind: 'character', aliases: [] })));
  for (const name of ['小雨', '小雪', '雪花', '星星', '泡泡', '彩虹', '闪闪', '音符', '萤火虫', '抱抱', '拍拍', '贴贴', '开心', '看看', '笑笑', '跳跳', '蹦蹦跳跳']) {
    const { beats, effects } = heard(`${name}跳一下，和小熊一起笑`, name, '小熊');
    assert.deepEqual([beats[0].actor, beats[0].action, effects], ['c1', 'jump', []], name);
  }
  const effects = (text, ...cast) => heard(text, ...cast).effects.map(({ type }) => type).join(' ');
  for (const text of ['小雨跑过来，下小雨了', '下起了小雨，小雨撑开伞', '天上下着小雨，小雨坐下', '小雨跳一下，下起大雨']) assert.equal(effects(text, '小雨'), 'rain', text);
  assert.equal(effects('下起了小雪，小雪笑了', '小雪'), 'snow'); assert.equal(effects('小雨跳一下，下起大雪', '小雨'), 'snow');
  assert.equal(hear('彩虹出来了', [{ id: 'bow', name: '彩虹', kind: 'thing', aliases: [] }]).effects[0]?.type, 'rainbow', '天上的彩虹不是人，说到它就是要彩虹');
});

test('挑字幕用的词：原文里写着台上正演的动作的那几个', () => {
  const text = '花丛到了！小鸟从花里飞出来，围着我转了三圈，然后开心地落在我的鼻子上。小熊睡着了。';
  assert.deepEqual(actedWords(text, [{ actor: 'star', action: 'enter' }, { actor: 'star', action: 'spin', times: 3 }]), ['飞出来', '转']);
  assert.deepEqual(actedWords(text, [{ actor: 'bear', action: 'sleep', say: '呼呼大睡' }, { actor: 'bunny', action: 'spin', extra: true }]), ['睡着', '呼呼大睡'], '小蓝自己补的动作不算');
  assert.deepEqual(actedWords('', []), []);
  /* 字幕按位置挑：「纸飞机」的「飞」、名字里的「跳跳」不是在演 */
  const flown = '小兔跳跳坐上纸飞机。\n纸飞机带着他，慢慢飞回了家。';
  const spots = actedSpots(flown, [{ actor: 'bunny', action: 'fly' }, { actor: 'bunny', action: 'jump' }], ['跳跳']), bare = flown.replace(/\s+/g, '');
  assert.deepEqual(spots.map(([from, to]) => bare.slice(from, to)), ['飞回'.slice(0, spots[0][1] - spots[0][0])]);
  assert.equal(spots[0][0], bare.lastIndexOf('飞'));
});

test('两页不在一处，演到第几秒换景：后一页的事一开始就换，听不出来按字数分，两边都留够说一句话的工夫', () => {
  const pages = (first, second) => [`${first}\n${second}`, first.length], script = (seconds, beats, effects = []) => ({ seconds, beats: beats.map(([start, actor, action, to]) => ({ start, actor, action, seconds: 1, ...(to ? { to } : {}) })), effects: effects.map(([type, start, long, at = 'all']) => ({ type, start, seconds: long, at })) });
  const [rainbow, from] = pages('小熊和小兔躲在屋里，外面下起了大雨。', '雨停了，天边挂起彩虹，小熊跑上山坡。');
  assert.equal(turnOf(rainbow, from, script(6, [[0.4, 'bear', 'shake'], [3, 'bear', 'run']])), 2.9, '一跑出去就换');
  assert.equal(turnOf(rainbow, from, script(6, [[0.4, 'bear', 'shake']], [['rainbow', 2.6, 3]])), 2.5, '彩虹一出来就换');
  assert.equal(turnOf(rainbow, from, script(6, [[0.4, 'bear', 'run'], [5.4, 'bear', 'run']])), 2.1, '太早，留够说一句话的工夫');
  assert.equal(turnOf(rainbow, from, script(6, [[5.6, 'bear', 'run']])), 3.9, '太晚也不行');
  const [dull, half] = pages('一二三四五六七八九十。', '一二三四五六七八九十。');
  assert.equal(turnOf(dull, half, script(6, [])), 3); assert.equal(turnOf(dull, half, script(6, [[2.5, 'bunny', 'look']]), [], [['bear'], ['bear', 'bunny']]), 2.4, '只在后一页才有的人一动，就是后一页了');
  const only = (...beats) => turnOf(dull, half, script(6, beats), [], [['bear', 'bunny'], ['bunny']], ['bear']);
  assert.equal(only([3.2, 'bear', 'shake']), 3.8, '只在前一页的人还在演，等他演完');
  assert.equal(only([5.2, 'bear', 'shake']), 3, '太晚了，等不了');
});

test('换景的时候，雨和彩虹跟着换，人也跟着换；剧本里还有他的戏就留着，没画全的不算', () => {
  const text = '小熊下雨天躲在屋里。小兔也来了。\n小熊跑到海边，天上有彩虹。', from = 16, who = [['bear', 'bunny'], ['bear', 'star']];
  const over = (beats, effects, seen = who, story = text) => turnOver(story, from, 3, { seconds: 6, beats: beats.map(([start, actor, action, to]) => ({ start, actor, action, ...(to ? { to } : {}) })), effects: effects.map(([type, start, seconds, at = 'all']) => ({ type, start, seconds, at })) }, { who: seen });
  const times = ({ effects }) => effects.map(({ type, start, seconds }) => `${type} ${start}+${seconds}`).join(' ');
  assert.equal(times(over([], [['rain', 0.5, 4], ['rainbow', 2.4, 2], ['hearts', 2, 2]])), 'rain 0.5+2.5 rainbow 3+1.4 hearts 2+2', '雨停在屋里，彩虹等到了外面再来');
  assert.equal(times(over([], [['rain', 0, 6]])), 'rain 0+6', '从头下到尾的，是有意的');
  assert.equal(times(over([], [['stars', 0, 6]], who, '小熊看着天上的星星，看了好久。\n天亮了，小熊笑了。')), 'stars 0+3', '天亮了，星星就不闪了');
  assert.equal(times(over([], [['rain', 2.9, 1]])), '', '只剩一眨眼的，不要了');
  assert.deepEqual([over([], []).gone, over([], []).came], [['bunny'], ['star']]);
  assert.deepEqual(over([[4, 'bunny', 'talk']], []).gone, undefined, '后来还有他的戏'); assert.deepEqual(over([[4, 'bear', 'wave', 'bunny']], []).gone, undefined, '还在和他打招呼'); assert.deepEqual(over([], [['hearts', 4, 1, 'bunny']]).gone, undefined);
  assert.deepEqual(over([[1, 'star', 'glow']], []).came, undefined, '前面就有他的戏'); assert.deepEqual(over([[1, 'bear', 'run', 'star']], []).came, ['star'], '朝他跑过去：跑到了，正好换景');
  assert.deepEqual(over([], [], [['bear', 'bunny'], ['bear']], text.replace('小熊跑到', '他们跑到')).gone, undefined, '说的是「他们」，画里只有一个：没画全');
  for (const seen of [null, [[], ['bear']], [['bear'], []]]) assert.deepEqual(Object.keys(over([], [], seen)), ['effects']);
  assert.deepEqual(Object.keys(turnOver(text, from, 3, { seconds: 6, beats: [] })), ['effects']);
  const [girl, thing] = ['character', 'thing'].map((kind) => [{ id: 'c1', name: '小雨', kind, aliases: [] }]), indoors = '小雨躲在屋里。\n外面下起了大雨。', rain = { seconds: 6, beats: [], effects: [{ type: 'rain', start: 1, seconds: 4 }] };
  assert.equal(times(turnOver(indoors, 7, 3, rain, {}, girl)), 'rain 3+2', '「小雨」是人，雨写在后一页，换了景才下'); assert.equal(times(turnOver(indoors, 7, 3, rain, {}, thing)), 'rain 1+4');
  assert.equal(turnOf(indoors, 7, { seconds: 6, beats: [], effects: [{ type: 'rain', start: 3.4, seconds: 2 }] }, girl), 3.3, '雨一下就换景');
  assert.deepEqual(halvesOf(text, from, { who }), { first: ['bunny'], last: ['star'] }); assert.deepEqual(halvesOf(text, from), { first: [], last: [] });
  /* 小蓝给旁边的人配的小反应：他不在那一处，就挪到他在的那半段；挪不下就不演了 */
  const react = (beats, more = {}) => { const { gone, came, beats: moved = beats } = turnOver(text, from, 3, { seconds: 6, beats }, { who, ...more }); return [gone, came, moved.map(({ actor, start }) => `${actor} ${start}`).join(' ')]; };
  const nod = (actor, start, more) => ({ actor, action: 'nod', start, seconds: 1, amount: 'small', ...more });
  assert.deepEqual(react([nod('bunny', 4)]), [['bunny'], ['star'], 'bunny 1.8']);
  assert.deepEqual(react([nod('bunny', 1.5, { amount: 'medium' }), nod('bunny', 4)]), [['bunny'], ['star'], 'bunny 1.5'], '那时候他正忙着');
  assert.deepEqual(react([nod('star', 1), nod('bear', 1)]), [['bunny'], ['star'], 'star 3.4 bear 1']);
  assert.deepEqual(react([nod('star', 2.8)]), [['bunny'], ['star'], 'star 2.8'], '刚好在换景的时候开始，就照演');
  assert.deepEqual(react([nod('bunny', 4, { extra: true, amount: 'medium' })])[0], ['bunny'], '电脑补的也一样');
  for (const more of [{ amount: 'medium' }, { say: '挥挥手' }, { action: 'walk', to: 'bear' }]) assert.deepEqual(react([nod('bunny', 4, more)]), [undefined, ['star'], 'bunny 4'], '真的有他的戏，就在');
  assert.equal(react([nod('bunny', 4)], { same: true })[0], undefined, '还在原处，看一眼也算在场：天黑了，邮筒还立在那儿');
  /* 台上的东西：灯留在屋里，气球到了外面才拿出来；人没交代清楚的时候，东西照样换；剧本里那时候还用着它，就还在 */
  const things = (beats, effects = []) => { const { gone, came } = turnOver(text, from, 3, { seconds: 6, beats, effects }, { what: [['p_lamp'], ['p_balloon']] }); return [gone, came]; };
  assert.deepEqual(things([]), [['p_lamp'], ['p_balloon']]);
  assert.deepEqual(things([], [{ type: 'light', start: 4, seconds: 1, at: 'p_lamp' }]), [undefined, ['p_balloon']]); assert.deepEqual(things([{ actor: 'p_balloon', action: 'float', start: 1 }]), [['p_lamp'], undefined]);
  /* 还在原处，只是天亮了：奶奶不在画里、字里也没提她，就是走了；两页各画一个人，是特写，两个都在 */
  const night = (second, seen) => { const { gone, came } = turnOver(`夜里，小熊睡着了。\n${second}`, 9, 3, { seconds: 6, beats: [] }, { who: seen, same: true }, CAST); return [gone, came]; };
  assert.deepEqual(night('天亮了，小熊醒了。', [['bear', 'bunny'], ['bear']]), [['bunny'], undefined]);
  assert.deepEqual(night('天亮了，小熊醒了，兔子还在睡。', [['bear', 'bunny'], ['bear']]), [undefined, undefined]);
  assert.deepEqual(night('天亮了，小兔来了。', [['bear'], ['bunny']]), [undefined, undefined]);
});

test('跳到最高的时候停一下：停住套在跳里面，直接说、改一处都一样', () => {
  const segment = { segmentId: 'seg2', order: 2, approxSec: 6, cast: CAST };
  const inside = (script, actor) => {
    const own = script.beats.filter((beat) => beat.actor === actor);
    const [jump] = own.filter((beat) => beat.action === 'jump');
    const [hold, ...more] = own.filter((beat) => beat.action === 'hold');
    assert.ok(jump && hold && more.length === 0, JSON.stringify(own));
    const real = jump.seconds - hold.seconds; // 除掉停的时间，才是跳本身
    assert.ok(Math.abs(hold.start - jump.start - (real * (jump.times - 0.5)) / jump.times) < 0.12, '停在最高的那一刻');
    assert.ok(real > 0.6 && hold.start + hold.seconds < jump.start + jump.seconds, '停完还要落下来');
    return own;
  };
  for (const idea of ['小熊跳到最高的时候停一下', '小熊跳起来，在最高的地方停一下，再落下来', '小熊高高跳起来，停在半空', '小熊跳两下，在空中停住', '小熊高高跳起来，跳到最高的时候停一下']) {
    const own = inside(directSegment({ ...segment, studentIdea: idea }), 'bear');
    assert.equal(own.filter((beat) => beat.action === 'jump').length, 1, `${idea}：说的是同一跳`);
    assert.ok(!own.some((beat) => beat.action === 'fly'), `${idea}：落下来就是跳的后一半，不用再飞一次`);
    assert.equal(describeBeat(own.find((beat) => beat.action === 'hold'), segment), '小熊停在半空');
  }
  const base = directSegment({ ...segment, studentIdea: '小熊跳一下，然后小兔转圈' });
  for (const note of ['小熊跳到最高的时候停一下', '小熊在最高的地方停一会儿', '小熊跳慢一点，跳到半空停住']) {
    const next = reviseSegmentLocally(segment, base, note);
    inside(next, 'bear');
    assert.equal(next.beats.filter((beat) => beat.action === 'jump').length, 1, `${note}：还是原来那一跳`);
    assert.deepEqual(next.beats.filter((beat) => beat.actor === 'bunny').map((beat) => beat.action), base.beats.filter((beat) => beat.actor === 'bunny').map((beat) => beat.action), note);
  }
  inside(reviseSegmentLocally(segment, base, '小兔跳起来，在半空停一下'), 'bunny');
  // 模型照提示词这样写，也原样留着
  const job = { schema: FILM_JOB_SCHEMA, segments: [{ ...segment, segmentId: 'seg1', order: 1, title: '一', studentIdea: '小熊跳到最高的时候停一下', sourceText: '' }] };
  const beats = [{ actor: 'bear', action: 'jump', start: 0.4, seconds: 1.8 }, { actor: 'bear', action: 'hold', start: 0.9, seconds: 0.8, say: '停在半空' }];
  const { script, issues } = normalizeFilmScript({ segments: [{ segmentId: 'seg1', seconds: 6, beats }] }, job);
  assert.deepEqual(issues, []);
  inside(script.segments[0], 'bear');
});

test('停住不分快慢轻重；往后退写成往后退，不写「走到身后」', () => {
  const line = (beat) => describeBeat({ times: 1, amount: 'medium', pace: 'normal', ...beat }, { cast: CAST });
  assert.equal(line({ actor: 'bear', action: 'hold', amount: 'small', pace: 'slow' }), '小熊停住');
  assert.equal(line({ actor: 'bunny', action: 'walk', to: 'back' }), '小兔往后退');
  assert.equal(line({ actor: 'car', action: 'talk', times: 2, say: '按两下喇叭' }), '橘橘按两下喇叭');
  assert.equal(line({ actor: 'car', action: 'talk', times: 2, say: '按喇叭' }), '橘橘按喇叭 2 次');
  assert.equal(line({ actor: 'car', action: 'drive', to: 'back', pace: 'slow' }), '橘橘慢慢往后倒');
  assert.equal(line({ actor: 'all', action: 'run', to: 'back', pace: 'fast' }), '大家一起飞快地往后退');
  for (const actor of ['bear', 'car']) {
    const [again] = hear(line({ actor, action: actor === 'car' ? 'drive' : 'walk', to: 'back' }), CAST).beats;
    assert.equal(again?.to, 'back', actor);
  }
});

test('模型也可以用原词：只收短短的中文，别的当作没写', () => {
  const job = {
    schema: FILM_JOB_SCHEMA,
    segments: [{ segmentId: 'seg1', order: 1, title: '一', approxSec: 6, studentIdea: '小熊蹲下来', sourceText: '', cast: CAST }],
  };
  const say = (value) => {
    const raw = { segments: [{ segmentId: 'seg1', beats: [{ actor: 'bear', action: 'sit', start: 0.4, seconds: 1, say: value }] }] };
    return normalizeFilmScript(raw, job).script.segments[0].beats[0].say;
  };
  assert.equal(say('蹲下来'), '蹲下来');
  for (const bad of ['sit down', '<b>蹲</b>', '蹲下来，然后又跳起来跑到右边去', '', 7, null]) assert.equal(say(bad), undefined);
});

test('一直没挪地方就「走回家」等于没动：改成走起来；真的走开过，才走回去', () => {
  const job = { schema: FILM_JOB_SCHEMA, segments: [{ segmentId: 'seg1', order: 1, title: '一', approxSec: 8, studentIdea: '', sourceText: '小熊和小兔挥手告别，慢慢走回家。', cast: CAST }] };
  const home = (...beats) => normalizeFilmScript({ segments: [{ segmentId: 'seg1', seconds: 8, beats }] }, job).script.segments[0].beats.filter((beat) => /walk|fly/.test(beat.action)).map(({ actor, to }) => `${actor}→${to ?? '随便'}`).join(' ');
  const go = (actor, action, start, to) => ({ actor, action, start, seconds: 1.5, ...(to ? { to } : {}) });
  assert.equal(home(go('bear', 'wave', 0.4), go('bear', 'walk', 2.2, 'home')), 'bear→随便');
  assert.equal(home(go('bear', 'enter', 0.4), go('bear', 'walk', 2.2, 'home')), 'bear→随便', '刚进场就站在自己的位置上');
  assert.equal(home(go('bear', 'run', 0.4, 'right'), go('bear', 'walk', 2.2, 'home')), 'bear→home');
  assert.equal(home(go('bunny', 'run', 0.4, 'right'), go('bear', 'walk', 2.2, 'home')), 'bear→随便', '走开的是小兔，不是小熊');
});

test('改一处：两个动作都用张望来演时，只动说到的那一个', () => {
  const segment = { segmentId: 'seg2', order: 2, approxSec: 6, studentIdea: '小熊抬头看，然后跳一下，再回头看', cast: CAST };
  const base = directSegment(segment);
  const looks = (script) => script.beats.filter((beat) => beat.actor === 'bear' && !beat.extra).map((beat) => beat.say ?? beat.action);
  assert.deepEqual(looks(base), ['抬头看', 'jump', '回头看']);
  assert.deepEqual(looks(reviseSegmentLocally(segment, base, '不要回头看')), ['抬头看', 'jump']);
  assert.deepEqual(looks(reviseSegmentLocally(segment, base, '把抬头看改成转圈')), ['spin', 'jump', '回头看']);
});

test('新动作都有中文名，每一个都写得成一句剧本', () => {
  for (const action of ['swim', 'talk', 'dance', 'sit']) {
    assert.match(ACTIONS[action].label, /^[\u4e00-\u9fff]+$/);
    assert.doesNotMatch(describeBeat({ actor: 'bear', action, times: 1, amount: 'medium', pace: 'normal' }, { cast: CAST }), /动了一下|[a-z]/);
  }
});
