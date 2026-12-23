import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_FILM_BOOKS, assembleScript, bookFromDraft, inventIdea, isPolished, linesOf, rehearse } from '../src/lib/animation/books.ts';
import { compareScripts, kindOf, parseSegmentRef, readDirector, retell, tellChange } from '../src/lib/animation/director.ts';
import { fileNameOf, shootingList } from '../src/lib/animation/exportFilm.ts';
import { newProject, planWriting, versionOf, withIdea, withRevision, withVersion } from '../src/lib/animation/project.ts';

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
      rest: ['剩下的都用小蓝准备的', '后面的都你来吧', '全部用你准备的', '直接看整片', '直接看整片脚本吧', '一键生成', '开拍'],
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
`;
  const wrong = [];
  for (const line of table.trim().split('\n')) {
    const [, names, sourceText, want] = /^(.+?) \| (.+) = (.+)$/.exec(line);
    const cast = names.split(' ').map((name, index) => ({ id: `c${index + 1}`, name, kind: name === '小星星' ? 'flyer' : 'character', aliases: [] }));
    const segment = { cast, sourceText, approxSec: 6, order: 1 };
    const idea = inventIdea(segment, 5);
    const usual = inventIdea({ ...segment, sourceText: '嗯。' }, 5);
    const got = idea === usual ? '常用' : idea.replace(/，镜头.*$/, '');
    if (got !== want) wrong.push(`${sourceText}\n    应该：${want}\n    写成：${got}`);
  }
  assert.deepEqual(wrong, [], `\n${wrong.join('\n')}`);
});
