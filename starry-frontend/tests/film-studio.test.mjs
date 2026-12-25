import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_FILM_BOOKS, assembleScript, bookFromDraft, inventIdea, isPolished, linesOf, rehearse } from '../src/lib/animation/books.ts';
import { awayIn, compareScripts, kindOf, parseSegmentRef, readDirector, retell, tellAway, tellChange } from '../src/lib/animation/director.ts';
import { fileNameOf, shootingList } from '../src/lib/animation/exportFilm.ts';
import { newProject, planWriting, versionOf, withIdea, withRevision, withVersion } from '../src/lib/animation/project.ts';
import { actTweaks, atVersion, isMine, keepsActs, lookOf, mineCount, moversOf, paceTweaks, pendingOf, preparedTakes, retake, retakeOne, withNextTake, withNextTakes } from '../src/lib/animation/takes.ts';

/** 创作台背后的纯逻辑：听懂小导演的话、记住说过什么、只改一处、带走拍摄单。 */
const [race, color, dino] = SAMPLE_FILM_BOOKS;
const linesIn = (book) => (segment) => linesOf(book, segment);
const said = (phase, text, active = 0) => readDirector(text, { phase, active, segments: race.segments });

/** 三本样书的第一版：一句话都没说，全用准备好的演法 */
function firstCut(book) {
  const project = newProject(book, '小导演');
  return withVersion(project, assembleScript(book, project.ideas));
}

test('听得出是新说动作，还是在原来的演法上改一改', () => {
  const [first] = race.segments;
  for (const text of ['橘橘先跳一下，再开到右边', '大家一起欢呼']) assert.equal(kindOf(first, text), 'scene', text);
  for (const text of ['慢一点', '天黑下来', '镜头推近橘橘', '不要跳', '再跳高一点', '先停一下']) assert.equal(kindOf(first, text), 'tweak', text);
  for (const text of ['像棉花糖一样软软的', '好玩']) assert.equal(kindOf(first, text), null, text);
});

test('一段一段说想法时，每句话都有去处', () => {
  assert.deepEqual(said('ideas', '橘橘跳一下', 2), { kind: 'idea', index: 2, text: '橘橘跳一下' });
  assert.deepEqual(said('ideas', '第 4 段橘橘跳一下'), { kind: 'idea', index: 3, text: '橘橘跳一下' });
  assert.deepEqual(said('ideas', '第三段'), { kind: 'goto', index: 2 });
  assert.equal(said('ideas', '好了').kind, 'next');
  assert.equal(said('ideas', '你来定').kind, 'default');
  assert.equal(said('ideas', '怎么说呀？').kind, 'question');
  assert.deepEqual(said('ideas', '像棉花糖一样', 1), { kind: 'unclear', index: 1, text: '像棉花糖一样' });
  assert.equal(said('ideas', '   ').kind, 'noop');
});

test('看整片脚本和放映时，没说是哪一段就先问，不乱改', () => {
  assert.equal(said('script', '一键生成').kind, 'generate');
  assert.equal(said('script', '先不生成').kind, 'wait');
  assert.deepEqual(said('script', '慢一点'), { kind: 'which', text: '慢一点' });
  assert.deepEqual(said('film', '最后一段多停一会儿'), { kind: 'revise', index: 4, text: '多停一会儿' });
  assert.deepEqual(said('film', '慢一点'), { kind: 'which', text: '慢一点' });
  assert.equal(said('film', '再放一遍').kind, 'replay');
  assert.equal(parseSegmentRef('第 9 段慢一点', 5), null);
});

test('常说的口令也听得懂，不当成没听清', () => {
  const table = {
    ideas: {
      next: ['好了', '下一段', '拍下一段', '就这样，拍下一段', '可以了，下一段吧', '好的继续', '拍完了', '就这么多', '没了'],
      default: ['你来定', '用小蓝准备的', '就用你准备的演法吧', '你帮我写吧', '跳过', '小蓝你来写吧', '交给你了', '都行', '听你的', '我不想说了'],
      stuck: ['我不会', '我想不出来', '不知道', '还没想好', '我不知道怎么说', '帮我想一个', '给我出个主意', '有什么招'],
      rest: ['剩下的都用小蓝准备的', '后面的都你来吧', '全部用你准备的', '直接看整片', '直接看整片脚本吧', '开拍'],
      generate: ['一键生成', '生成动画'],
      retake: ['换个演法'],
      forget: ['重新说', '这一段重来', '重说一遍', '刚才说的不要了', '删掉'],
      wrong: ['不对', '不是这样', '不像'],
      leave: ['换一本', '换一本书吧'],
      question: ['为什么它不动'],
      replay: ['再演一遍', '再放一次', '再看一遍'],
      desk: ['剪下来', '我想把小熊剪下来', '我想再剪一个角色', '再剪一个', '拿剪刀', '我来画演员', '我想自己画', '换成我画的'],
    },
    script: { desk: ['我来画', '剪角色'], generate: ['一键生成', '开拍吧', '好了，生成动画', '都满意，开始生成'], replay: ['再演一遍'] },
    film: {
      desk: ['换成我画的', '我想把小熊剪下来'],
      replay: ['再放一遍', '从头放'],
      again: ['重新生成', '再生成一次', '重拍', '换一版'],
      save: ['保存', '保存作品', '存起来吧'],
      script: ['改整片', '回去改剧本'],
      praise: ['好看', '太棒了', '哇，真好看', '谢谢小蓝，我很喜欢'],
      compare: ['并排看两版', '和上一版比一比'],
      tools: ['关掉字幕', '慢放', '全屏', '下载', '我想分享给妈妈', '录视频', '声音呢'],
      leave: ['再拍一部', '换一本'],
      question: ['为什么它不动'],
    },
  };
  for (const [phase, kinds] of Object.entries(table)) for (const [kind, texts] of Object.entries(kinds)) for (const text of texts) assert.equal(said(phase, text, 2).kind, kind, `${phase}「${text}」`);
  assert.notEqual(said('ideas', '橘橘自己画画').kind, 'desk');
  assert.deepEqual(said('ideas', '上一段', 2), { kind: 'goto', index: 1 });
  assert.deepEqual(said('ideas', '回到上一段', 0), { kind: 'goto', index: 0 });
  assert.deepEqual(said('ideas', '下一段橘橘跳一下', 1), { kind: 'idea', index: 2, text: '橘橘跳一下' });
  assert.deepEqual(said('film', '回到第一版'), { kind: 'version', index: 0 });
  assert.deepEqual(said('film', '还是第 2 版好看'), { kind: 'version', index: 1 });
  assert.deepEqual(said('film', '换回上一版'), { kind: 'version', index: -1 });
});

test('口令里带着动作时，先听动作', () => {
  assert.equal(said('ideas', '橘橘再跳一遍').kind, 'idea');
  assert.equal(said('ideas', '橘橘看上一段的终点线，跳一下').kind, 'idea');
  assert.equal(said('film', '第 2 段重新来，橘橘跳一下').kind, 'revise');
});

test('点了名的角色不在这一段：不让别人顶替，说清这一段有谁、他在哪几段', () => {
  const as = (id, name, kind = 'character') => ({ id, name, kind, aliases: [] });
  const [gull, mom, crab, whale] = [as('c1', '白白', 'flyer'), as('c2', '海鸥妈妈', 'flyer'), as('c3', '横横'), as('c4', '大鲸鱼')];
  const [moon, stars] = [as('p_moon', '月亮', 'thing'), as('p_star', '星星', 'thing')];
  const casts = [[gull, mom], [gull, crab, moon, stars], [mom, crab]];
  const book = { characters: [gull, mom, crab, whale].map(({ name }) => ({ name })), segments: casts.map((cast, index) => ({ segmentId: `seg${index + 1}`, order: index + 1, cast })) };

  // 第 3 段里没有白白
  for (const text of ['让白白先跳三下，再转个圈，镜头推近白白', '镜头推近白白', '白白慢一点', '不要让白白动', '白白和海鸥妈妈一起跳', '海鸥妈妈点点头，白白跳一下']) assert.equal(awayIn(book, 2, text), '白白', text);
  assert.equal(tellAway(book, 2, '让白白跳一下'), '第 3 段里没有白白。可以换海鸥妈妈、横横来演，也可以去第 1、2 段找白白。');
  assert.equal(tellAway(book, 0, '横横跳一下'), '第 1 段里没有横横。可以换白白、海鸥妈妈来演，也可以去第 2、3 段找横横。');
  assert.equal(tellAway(book, 2, '大鲸鱼喷水'), '第 3 段里没有大鲸鱼。可以换海鸥妈妈、横横来演。', '角色表里有、书里一直没露面的也认得');
  assert.equal(awayIn(book, 2, '月亮发光'), '月亮', '不能算到海鸥妈妈头上');
  // 动的是在场的人，或者不用谁来演：照样做
  for (const text of ['横横朝白白挥挥手', '横横去找白白', '大声喊白白', '横横学白白转个圈', '跳得像白白一样高', '大家一起跳', '他跳一下', '慢一点', '镜头推近', '星星闪一闪', '横横跳一下，星星闪一闪']) assert.equal(awayIn(book, 2, text), undefined, text);
  // 剪过角色的画：只说剪下来、能动的那几个
  const cut = { ...book, segments: book.segments.map((segment, index) => (index === 2 ? { ...segment, cut: { bg: '', actors: [{ id: 'c3' }] } } : segment)) };
  assert.equal(tellAway(cut, 2, '白白跳一下'), '第 3 段里没有白白。可以换横横来演，也可以去第 1、2 段找白白。');
  // 样书里准备好的话、原文，一句都不误拦
  for (const sample of SAMPLE_FILM_BOOKS) {
    for (const [index, { defaultIdea, hint, sourceText }] of sample.segments.entries()) {
      for (const text of [defaultIdea, hint, sourceText, '大家一起跳', '一阵风吹过', '太阳出来了']) assert.equal(tellAway(sample, index, text), '', `《${sample.title}》第 ${index + 1} 段：${text}`);
    }
  }
  assert.match(tellAway(color, 0, '斑马转个圈'), /^第 1 段里没有斑马。/);
});

test('复述只念孩子说过的，不念小蓝补的小动作和效果', () => {
  const [first] = dino.segments;
  assert.equal(retell(linesOf(dino, rehearse(first, ['嘟嘟先挥挥手，再高高跳起来']))), '嘟嘟挥手 → 嘟嘟高高跳一下');
});

test('改了什么，一句话说清楚', () => {
  const [, second] = race.segments;
  const told = (...notes) => tellChange(rehearse(second, notes.slice(0, -1)), rehearse(second, notes), linesIn(race));
  const idea = '橘橘跳一下，再开到右边';
  assert.equal(told(idea, '慢一点'), '整段放慢了，从 6 秒变成 7.8 秒');
  assert.equal(told(idea, '天黑下来'), '气氛变成夜晚');
  assert.equal(told(idea, '用翻页开场'), '开场换成翻页');
  assert.equal(told(idea, '橘橘不要跳，改成转圈'), '「橘橘跳一下」改成了「橘橘转圈」');
  assert.equal(told(idea, '不要跳'), '去掉了「橘橘跳一下」');
  assert.equal(told(idea, '像棉花糖一样软软的'), '');
});

test('两版对着看：同一行配成一对，多一行少一行都标出来', () => {
  const film = firstCut(dino);
  const after = withRevision(withRevision(film, 'seg1', '不要跳'), 'seg1', '嘟嘟转个圈');
  const before = film.versions[0].script;
  const [change, ...others] = compareScripts(before, versionOf(after).script, linesIn(dino));
  assert.equal(others.length, 0, '别的段不该出现');
  assert.equal(change.segmentId, 'seg1');
  assert.ok(change.lines.some((line) => line.state === 'new' && /转圈/.test(line.text) && line.now && !line.was));
  assert.ok(change.lines.every((line) => (line.state === 'same' ? line.was && line.now : line.state === 'gone' ? line.was && !line.now : line.now && !line.was)));
  assert.equal(change.lines.filter((line) => line.now).length, linesOf(dino, versionOf(after).script.segments[0]).length);
});

test('三本样书都是 5 段、约 30 秒，每段的默认演法改一句就听得懂', () => {
  for (const book of [race, color, dino]) {
    const script = versionOf(firstCut(book)).script;
    assert.equal(script.segments.length, 5);
    assert.ok(Math.abs(script.totalSeconds - 30) <= 1, `${book.title} ${script.totalSeconds} 秒`);
    for (const segment of book.segments) {
      assert.equal(isPolished(segment, [segment.defaultIdea, '慢一点']), true, `${book.title} ${segment.title}`);
      assert.equal(isPolished(segment, [segment.defaultIdea, '像棉花糖一样软软的']), false);
      assert.equal(isPolished(segment, ['嘟嘟跳一下']), false);
    }
  }
});

test('生成整片时只请小蓝写说过新想法的段，别的原样留用', () => {
  let film = newProject(race, '小导演');
  assert.deepEqual(planWriting(film), { write: [], keep: [] });
  film = withIdea(film, 'seg2', ['橘橘跳一下']);
  film = withIdea(film, 'seg3', [race.segments[2].defaultIdea, '慢一点']);
  assert.deepEqual(planWriting(film).write, ['seg2']);
  const script = assembleScript(race, film.ideas);
  const written = { ...script, segments: script.segments.map((segment) => (segment.segmentId === 'seg2' ? { ...segment, by: 'ai' } : segment)) };
  film = withVersion(film, written);
  assert.deepEqual(planWriting(film).write, [], '没再改过就不用重写');
  assert.deepEqual(planWriting(film).keep.map((segment) => segment.segmentId), ['seg2']);
  assert.deepEqual(planWriting(withIdea(film, 'seg2', ['橘橘跳一下', '再高一点'])).write, ['seg2']);
  assert.deepEqual(planWriting(withIdea(film, 'seg2', null)).write, [], '忘掉以后改回默认演法');
});

test('只改一处：出新的一版，别的四段一个字都不动', () => {
  const film = firstCut(race);
  for (const note of ['慢一点', '天黑下来', '镜头跟着橘橘', '用渐变开场']) {
    const next = withRevision(film, 'seg3', note);
    assert.ok(next, `「${note}」应该改得动`);
    const [before, after] = [film, next].map((item) => versionOf(item).script.segments);
    assert.notDeepEqual(after[2], before[2]);
    assert.deepEqual(after.filter((_, index) => index !== 2), before.filter((_, index) => index !== 2));
    assert.deepEqual(versionOf(next).changed, { segmentId: 'seg3', note, from: 0 });
    assert.equal(versionOf(next).script.version, 2);
    assert.deepEqual(next.ideas.seg3, [race.segments[2].defaultIdea, note]);
    assert.equal(film.versions.length, 1, '原来那一版还在');
  }
  assert.equal(withRevision(film, 'seg3', '像棉花糖一样软软的'), null);
});

test('只改一处：小蓝原样交回来，也照学生的话改了，不会说没听懂', () => {
  const film = firstCut(race);
  const same = structuredClone({ ...versionOf(film).script.segments[2], by: 'ai' });
  const next = withRevision(film, 'seg3', '橘橘变大', same);
  assert.ok(next, '学生说得清清楚楚，要改得动');
  assert.ok(versionOf(next).script.segments[2].beats.some(({ actor, action }) => actor === 'orange' && action === 'grow'));
  assert.equal(withRevision(film, 'seg3', '像棉花糖一样软软的', same), null, '真没听懂的，照旧');
});

test('接着改旧的一版，记下是照着哪一版改的', () => {
  const second = withRevision(firstCut(race), 'seg1', '慢一点');
  const third = withRevision({ ...second, current: 0 }, 'seg2', '慢一点');
  assert.equal(versionOf(third).changed.from, 0);
  assert.equal(versionOf(third).script.version, 3);
  assert.deepEqual(versionOf(third).script.segments[0], second.versions[0].script.segments[0], '第 2 版改过的第 1 段不带进来');
});

test('拍摄单写齐每一镜的时间、原文、想法和剧本', () => {
  const film = withRevision(firstCut(dino), 'seg2', '慢一点');
  const text = shootingList(film);
  assert.match(text, /《恐龙的冰淇淋店》拍摄单/);
  assert.equal((text.match(/第 \d 镜/g) ?? []).length, 5);
  assert.match(text, /小导演说：.*慢一点/);
  assert.doesNotMatch(text, /undefined|NaN|null|\[object/);
  assert.equal(fileNameOf({ ...film, title: '我的/书: 新?版', director: '小 雨' }, 'html'), '我的书新版_小雨.html');
});

test('从学生的原文里也能想出默认演法，每一段都不空着', () => {
  const cast = [{ id: 'c1', name: '小星', kind: 'character', aliases: [] }];
  assert.match(inventIdea({ cast, sourceText: '小星跳上屋顶，慢慢走到烟囱边。', approxSec: 6, order: 1 }, 5), /跳.*走|走.*跳/);
  assert.match(inventIdea({ cast, sourceText: '这是一个很安静的夜晚。', approxSec: 6, order: 5 }, 5), /^小星/);
  assert.equal(typeof bookFromDraft, 'function');
});

test('学生自己的书：参考句说得清是谁、说得完整，别人和东西的动作不算到主角头上', () => {
  // 角色 | 书里的原文 = 参考句（镜头那半句不看）；写「常用」的是原文里挑不出能演的，给一个常用演法
  const table = `
布布 | 布布刷完牙，吃完早餐，可是窗外还是黑漆漆的。布布拿起手电筒，沿着长长的云朵楼梯，一步一步爬上天空。 = 布布吃东西，拿起手电筒，爬上天空
布布 太阳 | 太阳戴着睡帽，抱着枕头，躺在软绵绵的云朵床上。“我已经上了好多好多天的班，今天想休息一下。” = 太阳抱着枕头，慢慢躺下
布布 | 第二天，它精神满满地升了起来，还给布布寄来了一张感谢明信片。布布抬头一看，月亮戴着睡帽正在打瞌睡。 = 布布抬头一看
小兔 狐狸 小象 | 小兔的气球灯被风吹走了。狐狸用镜子反射灯光，只照亮一小块墙。小象的大灯才亮了一会儿，电池就没电了！ = 常用
滴滴 云妈妈 | 滴滴住在一朵软软的云里。它每天都趴在云边往下看。有一天，风把云妈妈的裙子吹得飘了起来，滴滴一不小心滑了下去。 = 滴滴趴下，往下看，滑了下去
滴滴 小鱼 | 滴滴在空中翻了好几个跟头，扑通一声掉进了小河里。小鱼摇着尾巴游过来，说：“别怕，我带你去看大海！” = 滴滴翻跟头，小鱼摇着尾巴，游来游去
滴滴 云妈妈 | 滴滴越飞越高，看见了一片蓝蓝的大海。云妈妈张开双臂，把滴滴紧紧地抱在怀里。 = 滴滴飞了起来，云妈妈张开双臂，抱住滴滴
呼呼 朵朵 | 三只小企鹅戴着帽子，坐在沙丘上吃西瓜。糟糕！森林长到了海底，章鱼爬上了雪山，月亮掉进了巨人的茶杯。呼呼低下了头。 = 呼呼低下了头
朵朵 呼呼 | 朵朵捡起散落的空白纸张，折成了一只巨大的彩色纸风车。呼呼用力一吹，风车转了起来。小恐龙回到了森林，海盗船回到了大海。 = 呼呼用力吹气
可可 胖橘 | 胖橘举起照片：“他非法占用了我的沙发！”可可反驳：“可是，那是我爸爸买的！”原来，胖橘刚刚在花盆里打了个滚，变成了一只泥巴猫！ = 胖橘举起照片，打滚
可可 胖橘 | 可可拿出了胖橘打翻水杯、撕碎作业本、踩坏积木城堡的照片。最后一张，是胖橘凌晨三点趴在他的脸上呼呼大睡！ = 胖橘趴下，睡着了
阿布 小杰 | 总部交给它一项秘密任务：伪装成地球小学生，研究人类。阿布自信地说：“放心吧！我是专业的！”阿布驾驶飞船来到地球，戴上了神奇的伪装帽。 = 阿布说话，来到地球，戴上神奇的伪装帽
铁蛋 | 早上，一棵绿绿的小芽从土里钻了出来！铁蛋高兴得转起圈来。小芽一天天长高，最后开出了一朵金色的大花。 = 铁蛋欢呼，转圈
小樱 铁蛋 | 小樱送给铁蛋一颗种子：“把它种下去，它会开花的。” = 小樱送给铁蛋一颗种子
小熊 小兔 小星星 | 山顶的风好大呀，吹得小熊的围巾飘了起来。小兔紧紧抓住小熊的手。小星星慢慢升上天空，越飞越高，最后回到了它原来的位置。 = 小兔抓住小熊的手，小星星慢慢升上天空
可可 胖橘 | 晚上，胖橘带着可可来到了动物法庭。金毛犬担任法官，兔子负责记录。 = 胖橘和可可来到了动物法庭
朵朵 呼呼 | 朵朵追着呼呼，一下子跳进了太空故事。接着，呼呼又把朵朵吹进了童话城堡。 = 朵朵跑到呼呼身边，呼呼吹气
麦麦 | 比赛前，她在后台整理卡片时，发现一支奇怪的金色话筒。麦麦喊道：“鲤鱼跳龙门！” = 麦麦喊了一声
阿布 小杰 | 阿布翻着观察本，望着同学们的合照。小杰等它上学，踢球时总把球传给它。 = 阿布望着同学们的合照，小杰飞快地踢了一脚
可可 | 第二天，可可又收到了一封传票。起诉理由：胖橘每天骑着我兜风，严重影响工作！ = 常用
团团 阿球 | 傍晚，团团在山坡下的草丛里发现了一点亮光。她拨开草叶，看见一颗圆滚滚的小种子，正一闪一闪地发光。团团捧着种子跑去找好朋友阿球。阿球凑近看了看，小声说：“它好像一颗小星星呀。” = 团团捧着种子，跑到阿球身边，阿球凑近看了看
团团 阿球 | 他们决定把种子种在山坡上。团团用小铲子挖了一个圆圆的坑，阿球把种子轻轻放进去。从那天起，团团每天提着小水壶来浇水。 = 团团挖了一个圆圆的坑，阿球慢慢把种子放进去，团团浇水
团团 阿球 | 一天晚上，树苗忽然亮了起来。树上挂满了小小的星星。团团和阿球坐在星星树下，仰头数着星星。他们知道，最亮的星星，是耐心和好朋友一起种出来的。 = 团团和阿球坐下，仰头数着星星
笨笨 小灯:flyer | 小熊笨笨把头埋进被子里，怎么也不敢闭上眼睛。玻璃罐里的小灯轻轻飞了出来，在她身边转了一个圈。小灯说：“别怕，我陪你去把月亮找回来！” = 小灯慢慢飞出来，转圈，说话
笨笨 小灯:flyer | 笨笨穿上睡衣，围好小围巾，跟着小灯走出了家门。森林里静悄悄的，树叶在风里沙沙响。 = 笨笨穿上睡衣，走到小灯身边
笨笨 小刺猬 | 笨笨眨眨眼睛，好像明白了一点点。路边草丛里，小刺猬正低头找东西。他背上的小背包里，装满了亮晶晶的露珠和花瓣。 = 笨笨眨眨眼睛，小刺猬低头找东西
小灯:flyer 小刺猬 | 小刺猬说：“我也想看月亮！”于是三个小伙伴一起往前走，小灯的光把小路照得亮亮的。走着走着，云层慢慢散开了。 = 小刺猬说话，大家一起往前走
小星 | 夜晚，小星在窗前折了一架纸飞机。他在机翼上画了一颗小星星，许下了一个愿望：飞吧，带我去看看云朵上的世界。小星紧紧抓住飞机的翅膀，风在耳边呼呼地唱歌，城市的灯光在脚下越变越小。 = 小星许愿，抓住飞机的翅膀
小星 云宝宝:flyer | 小星和云宝宝手拉手，小心翼翼地往前走。他挠了挠云宝宝的痒痒，云宝宝忍不住“咯咯”笑出了声！笑声像铃铛一样清脆，在彩虹桥上回荡。 = 小星和云宝宝手拉手，小星往前走，云宝宝往前飞，哈哈笑
皮皮 滴滴 | 皮皮和滴滴手拉着手，紧张又兴奋地走向赛场。别的选手都在飞快地热身，只有皮皮和滴滴慢吞吞的。 = 皮皮和滴滴手拉手，走向赛场
皮皮 滴滴 小兔子跳跳 | 等他们跑到终点时，比赛早就结束了。小兔子跳跳已经拿到了金牌，正在欢呼。皮皮和滴滴喘着气，互相看了看，有点不好意思地笑了。 = 小兔子跳跳欢呼，皮皮和滴滴看了看，笑了
橘子 小鱼 | 橘子把瓶子抱起来，擦掉上面的沙子。瓶子里，一条彩虹色的小鱼正焦急地游来游去，还唱着一首忧伤的歌。 = 橘子抱起瓶子，擦掉上面的沙子，小鱼游来游去
橘子 小鱼 | 橘子点点头，说：“别担心，我一定送你回家！”橘子找来一根结实的海草，把瓶子牢牢地绑在自己的背上。它深吸一口气，朝着大海的方向迈出了第一步。 = 橘子点头，找来一根海草，深吸一口气
橘子 小鱼 | 橘子鼓起勇气，爬上了一块又高又滑的礁石。海风呼呼地吹，但小鱼的歌声让它一点也不害怕。 = 橘子爬上了一块礁石
朵朵 胖胖 | 朵朵跑回家，拿来一个大大的保温箱。她把胖胖小心翼翼地搬进去，盖上厚厚的棉被。“这样你就不会化啦！” = 朵朵跑回家，拿来一个保温箱，盖上厚厚的棉被
米米 红雨伞:thing 小兔子 | 在一棵大橡树下，米米找到了正在哭泣的小兔子。“别怕，我们送你回家！”米米轻声说。小兔子钻到红雨伞下，三个好朋友一起继续往前走。 = 米米跑到小兔子身边，说话，大家一起往前走
米米 小兔子 小松鼠 | 路上，他们又遇到了抱着橡果的小松鼠，它也被雨淋得湿漉漉的。兔妈妈焦急地等在门口，看到小兔子回来，开心地抱住了它。 = 常用
滚滚 圆滚滚 | 滚滚一骨碌滚下了山坡，圆滚滚摸摸热滚滚的包子，跑回了家。 = 滚滚滚下了山坡，圆滚滚摸摸热滚滚的包子，跑回了家
果果 麻雀叔叔:flyer | 麻雀叔叔扑棱着翅膀落到窗台上，歪着头打量满地的饼干。果果的脸一下子红了，低下头小声说：“对不起。” = 麻雀叔叔落到窗台上，果果低下头，小声说话
大牙 小布丁 | 大牙是村里最高的巨人，走起路来咚咚响。小布丁一点也不怕他，还爬到他的肩膀上唱歌。 = 小布丁慢慢爬到大牙的肩膀上，唱歌
小雪 雪人 | 小雪给雪人戴上帽子，又把一朵红色的小花送给雪人。雪人眨了眨眼，一步一步走了过来。 = 小雪给雪人戴上帽子，把小花送给雪人，雪人走过来
可可 胖橘 | 所有动物瞬间安静下来。它们齐刷刷地望向可可的书包。 = 常用
小熊 小兔 | 小熊把彩灯绕在树上。小兔想要飞上天空，可是它不会飞，差点哭了。 = 常用
米粒 大象先生 | 米粒不小心打翻了墨水，墨水顺着桌子流了下来。大象先生没有生气，只是摇了摇头。 = 大象先生摇头
小飞 阿力 | 小飞坐上滑梯，嗖的一声滑了下去。阿力在下面张开双臂，稳稳地接住了他。 = 小飞滑了下去，阿力张开双臂，接住了小飞
豆豆 | 豆豆把种子埋进土里，浇了一点水，然后蹲在旁边等着它发芽。 = 豆豆浇水，蹲下
阿笨 小齿轮 | 他们找到了大钟。阿笨把小齿轮装进大钟里，轻轻一拧。 = 阿笨把小齿轮装进大钟
小熊 小兔 | 小兔把刚刚做好的草莓蛋糕放进圆圆的篮子里，把小熊抱了起来。 = 小兔抱起小熊
小龙宝宝 豆豆:flyer | 小蜜蜂豆豆从花里飞出来，围着小龙宝宝转了三圈，然后落在小龙宝宝的鼻子上。 = 豆豆从花里飞出来，转 3 圈，落在鼻子上
小龙宝宝 豆豆:flyer | 花丛里有一只胖乎乎的小蜜蜂，她叫豆豆。她正抱着一罐花蜜打瞌睡呢。 = 豆豆抱着一罐花蜜，打瞌睡
朵朵 胖胖 | 朵朵堆了一个大大的雪人，取名叫胖胖，给它戴上帽子。 = 朵朵堆雪人
小熊 小兔 | 三只小鸟飞过来，唱起了歌。风筝越飞越高，小熊的帽子也飞走了。 = 常用
小龙宝宝 豆豆:flyer | 一只名叫豆豆的小蜜蜂飞过来，落在小龙宝宝的肩膀上。 = 豆豆飞过来，落在肩膀上
小熊 豆豆:flyer | 从前，花园里住着一只名叫豆豆的小蜜蜂。它抱着一罐花蜜打瞌睡。 = 豆豆抱着一罐花蜜，打瞌睡
小明 | 镇上有个叫小明的男孩，他蹲在路边看蚂蚁。 = 小明蹲下，看蚂蚁
`;
  const wrong = [];
  for (const line of table.trim().split('\n')) {
    const [, names, sourceText, want] = /^(.+?) \| (.+) = (.+)$/.exec(line);
    const cast = names.split(' ').map((word, index) => {
      const [name, kind = name === '小星星' ? 'flyer' : 'character'] = word.split(':'); // 「小灯:flyer」是会飞的
      return { id: `c${index + 1}`, name, kind, aliases: [] };
    });
    const segment = { cast, sourceText, approxSec: 6, order: 1 };
    const idea = inventIdea(segment, 5);
    const usual = inventIdea({ ...segment, sourceText: '嗯。' }, 5);
    const got = idea === usual ? '常用' : idea.replace(/，镜头.*$/, '');
    if (got !== want) wrong.push(`${sourceText}\n    应该：${want}\n    写成：${got}`);
  }
  assert.deepEqual(wrong, [], `\n${wrong.join('\n')}`);
});

const looks = (film) => versionOf(film).script.segments.map(lookOf);

test('重新生成：没说过话时，五段都换一种演法，旧版还在，再来一次结果一样', () => {
  for (const book of [race, color, dino]) {
    const first = firstCut(book);
    let film = first;
    for (let turn = 1; turn <= 3; turn += 1) {
      const before = looks(film);
      const next = retake(withNextTakes(film));
      assert.equal(versionOf(next).script.version, turn + 1);
      assert.equal(versionOf(next).take, turn);
      looks(next).forEach((look, index) => assert.notEqual(look, before[index], `${book.title} 第 ${index + 1} 段没有变`));
      assert.deepEqual(looks(retake(withNextTakes(film))), looks(next), '同一部片子、同一次，结果应该一样');
      assert.equal(mineCount(book, next.ideas), 0, '换演法不算学生说的');
      film = next;
    }
    assert.deepEqual(film.versions[0].script, first.versions[0].script, '旧版一个字都不能动');
  }
});

test('重新生成：学生说过的动作一个都不改，只换拍法', () => {
  let film = withIdea(newProject(race, '小导演'), 'seg2', ['橘橘先跳一下，再开到右边']);
  film = withVersion(film, assembleScript(race, film.ideas));
  const base = versionOf(film).script.segments[1];
  for (let turn = 1; turn <= 3; turn += 1) {
    const next = retake(withNextTakes(film));
    const now = versionOf(next).script.segments[1];
    assert.ok(keepsActs(base, now), `第 ${turn} 次重新生成丢了学生说的动作`);
    assert.notEqual(lookOf(now), lookOf(versionOf(film).script.segments[1]));
    assert.deepEqual(next.ideas.seg2, ['橘橘先跳一下，再开到右边']);
    film = next;
  }
});

test('换个演法只动这一段', () => {
  const film = firstCut(dino);
  const next = retakeOne(film, 'seg3');
  const [before, after] = [looks(film), looks(next)];
  assert.notEqual(after[2], before[2]);
  for (const index of [0, 1, 3, 4]) assert.equal(after[index], before[index]);
  assert.deepEqual({ ...versionOf(next).changed }, { segmentId: 'seg3', note: '换个演法', from: 0 });
});

test('说了、还没生成的话一直留着：改别的段、换个演法、换一版看都不丢，下次生成就演', () => {
  const words = ['橘橘先跳一下，再开到右边'];
  const film = withIdea(firstCut(race), 'seg3', words);
  assert.deepEqual(pendingOf(film), ['seg3']);
  assert.deepEqual(pendingOf(newProject(race, '小导演')), [], '还没生成过，不算');

  // 只改第 1 段
  for (const next of [withRevision(film, 'seg1', '慢一点'), retakeOne(film, 'seg1')]) {
    assert.deepEqual(next.ideas.seg3, words);
    assert.equal(versionOf(next).ideas.seg3, undefined, '这一版没演的，不能记成演了');
    assert.deepEqual(looks(next).slice(1), looks(film).slice(1));
    assert.deepEqual(pendingOf(next), ['seg3']);
    // 换回去看第 1 版：第 1 段跟着换回来，第 3 段说的还在
    const back = atVersion(next, 0);
    assert.deepEqual([back.current, back.ideas], [0, { seg3: words }]);
    assert.deepEqual(atVersion(back, 1).ideas, next.ideas);
  }

  // 改的就是第 3 段：先照正在看的改，说过的接着留
  const slower = withRevision(film, 'seg3', '慢一点');
  assert.deepEqual(slower.ideas.seg3, [...words, '慢一点']);
  assert.deepEqual(versionOf(slower).ideas.seg3, [race.segments[2].defaultIdea, '慢一点']);
  assert.deepEqual(retakeOne(film, 'seg3').ideas.seg3, words);
  assert.doesNotMatch(shootingList(slower), /橘橘先跳一下，再开到右边/, '拍摄单写的是这一版演的');

  // 重新生成：头一回演，照原话演，不急着换拍法；再来一次才换
  const shot = retake(withNextTakes(film));
  assert.equal(looks(shot)[2], lookOf(rehearse(race.segments[2], words)));
  assert.deepEqual(pendingOf(shot), []);
  assert.notEqual(looks(retake(withNextTakes(shot)))[2], looks(shot)[2]);

  // 彩排时换好的演法也一样：重新生成就用它，不再往下换
  const chosen = withNextTake(firstCut(race), race.segments[1]);
  assert.deepEqual(withNextTakes(chosen).ideas.seg2, chosen.ideas.seg2);
});

test('小蓝备好的几种演法各不相同，都不算学生说的', () => {
  for (const book of [race, color, dino]) {
    for (const segment of book.segments) {
      const takes = preparedTakes(book, segment);
      assert.ok(takes.length >= 3, `${book.title} ${segment.title} 只有 ${takes.length} 种`);
      assert.equal(new Set(takes.map((said) => lookOf(rehearse(segment, said)))).size, takes.length);
      for (const said of takes) assert.equal(isMine(segment, said), false);
      assert.equal(isMine(segment, [segment.defaultIdea, '慢一点']), true);
    }
  }
});

test('学生的书换演法：每一种都把书里的事演出来，不拿转圈、跑来跑去顶替', () => {
  const cast = (names) => names.split(' ').map((word, index) => {
    const [name, kind = 'character'] = word.split(':');
    return { id: `c${index + 1}`, name, kind, aliases: [] };
  });
  const segmentOf = (names, sourceText, order) => {
    const segment = { segmentId: `seg${order}`, order, title: '', pageNumbers: [order], approxSec: 6, sourceText, cast: cast(names), hint: '' };
    return { ...segment, defaultIdea: inventIdea(segment, 5) };
  };
  const acts = (segment, said) => rehearse(segment, said).beats.filter(({ extra }) => !extra).map(({ actor, action, say }) => `${actor} ${say ?? action}`);
  const stories = [
    ['团团 阿球', '团团用小铲子挖了一个圆圆的坑，阿球把种子轻轻放进去。', 2],
    ['团团 阿球', '团团和阿球坐在星星树下，仰头数着星星。', 5],
    ['小龙宝宝 豆豆:flyer', '小龙宝宝打了一个大大的哈欠，慢慢躺下，睡着了。', 5],
    ['笨笨 小灯:flyer', '笨笨穿上睡衣，走到小灯身边。', 3],
    ['铁蛋', '铁蛋高兴得跳了起来。', 4],
  ];
  for (const [names, sourceText, order] of stories) {
    const segment = segmentOf(names, sourceText, order);
    const takes = preparedTakes({ art: 'puppet' }, segment);
    assert.equal(takes.length, 5, sourceText);
    const story = acts(segment, takes[0]);
    for (const said of takes) {
      const now = acts(segment, said);
      assert.deepEqual(story.filter((act) => !now.includes(act)), [], `「${said}」少演了书里的事`);
      assert.ok(!now.some((act) => /spin/.test(act)), `「${said}」多转了一个圈`);
      assert.equal(isMine(segment, said), false);
      if (/睡着/.test(sourceText)) assert.ok(!/豆豆/.test(said), `「${said}」有人睡着了，旁边的别闹`);
    }
    assert.equal(new Set(takes.map((said) => lookOf(rehearse(segment, said)))).size, takes.length, `${sourceText}：几种演法要看得出不一样`);
  }
});

test('快捷按钮：给出来的每一个，点了都看得出变化', () => {
  for (const book of [race, color, dino]) {
    for (const segment of book.segments) {
      const script = rehearse(segment);
      const buttons = [...moversOf(book, segment).flatMap((who) => actTweaks(book, segment, script, who)), ...paceTweaks(book, segment, script)];
      assert.ok(buttons.length >= 5, `${book.title} ${segment.title}`);
      for (const { note } of buttons) assert.notEqual(lookOf(rehearse(segment, [segment.defaultIdea, note])), lookOf(script), `${segment.title}「${note}」点了没有变化`);
    }
  }
});
