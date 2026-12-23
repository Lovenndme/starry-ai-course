/**
 * 本地导演：不联网，把孩子说的一句话排成一段剧本。
 * hear() 只管听懂「谁、做什么、镜头、效果」；arrange() 管排时间；directSegment() 把两步连起来。
 */
import {
  ACTION_LOOKUP,
  ACTIONS,
  CAMERA_PHRASES,
  CAST_KINDS,
  CHINESE_RE,
  chineseNumber,
  clamp,
  cleanLine,
  coerceSay,
  coerceTransition,
  hasOwn,
  ID_RE,
  isPlainObject,
  maskRange,
  resolveAction,
  round2,
  toInt,
  toNumber,
} from './film-vocabulary.mjs';

const NEGATION_RE = /(不要|不用|不许|不能|别再|没有|没|勿|别)/g;

/** 在哪里断句；「0.5 秒」里的小数点不算 */
export const SENTENCE_END = /(?:[，,。；;！!？?\n]|\.(?!\d))+/;

/** 「小熊跳的时候，小兔拍手」：前后两小句同时演 */
const WHILE = /(?:的时候|的同时)[，,\s]*|(?<![同及准平有小当到随临])时[，,]\s*/g;

const QUOTE = /[“"「『][^“”"「」『』]*[”"」』]/g;
const TOLD = /[，,：:]?\s*[“"「『][^“”"「」『』]*[”"」』]/g;
const SPOKEN_BEFORE = /(?:说|喊|叫|问|道|答|讲|吼|嚷|[：:])\s*[，,：:]?\s*$/;
const SPOKEN_AFTER = /^\s*[，,]?[^，,。！!？?“"「：:]{0,10}(?:说|喊|叫|问|道|答|讲|吼|嚷)/;

/** 「跳到最高的时候停一下」：停住要套在跳里面 */
export const HANGING = '停在半空';

/** 「打了个大大的哈欠」「翻了两个跟头」「许了一个愿望」：夹在中间的字挪开，才认得出是哪个动作 */
const SPLIT_VERB = new RegExp(
  `(?:${['打|哈欠|喷嚏|盹|瞌睡|呼噜|招呼|滚', '伸|懒腰', '许|愿', '叹|气', '翻|跟头|跟斗', '跳|舞', '唱|歌', '拍|手(?!机|电)', '扮|鬼脸', '做|鬼脸', '吐|舌头']
    .map((words) => words.split('|'))
    .map(([verb, ...things]) => `(${verb})(?:起了|起|了|着)?(好几|[一两二三四五六七八九十几\\d])?[个口声下首支]?((?:[^，,。；;！!？?\\s的]{1,4}的)?)(${things.join('|')})`)
    .join('|')})`,
  'g',
);
const joinVerb = (words, ...groups) => {
  const at = groups.findIndex((part, index) => index % 4 === 0 && part);
  const [verb, count = '', how = '', thing] = groups.slice(at, at + 4);
  return `${how}${verb}${thing}${/^(?:好几|[一几])?$/.test(count) ? '' : `${count}下`}`;
};

/** 角色说出来的话是台词，不是动作：“快跑！”橘橘喊。「吓了小兔一跳」换成「小兔吓了一跳」，跳起来的是小兔。 */
function plainWords(text) {
  return text
    .replace(SPLIT_VERB, joinVerb)
    .replace(/了(?=(?:起|过|下|上|出|回|进)(?:来|去))/g, '')
    .replace(/(?:在|到)?最高(?:的时候|的地方|的那一刻|处|点)?(?=[^，,。；;！!？?]{0,3}停)/g, '，在半空')
    .replace(/(跳[^，,。；;！!？?]{0,6}[，,])它?跳(?:到|，在)(?=半空|空中)/g, '$1在') // 「高高跳起来，跳到最高的时候停一下」：说的是同一跳
    .replace(QUOTE, (words, at) =>
      SPOKEN_BEFORE.test(text.slice(0, at)) || SPOKEN_AFTER.test(text.slice(at + words.length)) ? ' '.repeat(words.length) : words,
    )
    .replace(/(把)?(吓了?)([^，,。；;！!？?\s吓]{1,6}?)(一大?跳)/g, (_, ba = '', scare, who, jump) => ba + who + scare + jump);
}

function splitIdeaIntoClauses(idea) {
  const text = String(idea ?? '').replace(/\r\n?/g, '\n').replace(/[\u0001\u0002]/g, '').replace(WHILE, '\u0002');
  const clauses = [];
  // 顿号常用来并列角色（“蓝蓝、阿轮一起转圈”），不能把名字从动作上切断。
  const rawParts = text.split(SENTENCE_END);
  let partIndex = 0;
  for (const rawPart of rawParts) {
    const part = rawPart.trim();
    if (!part) continue;
    partIndex += 1;
    let group = null;
    let piece = '';
    const flush = () => {
      const clean = piece.trim();
      piece = '';
      if (clean) clauses.push({ text: clean, sim: Boolean(group), simGroup: group, part: partIndex });
    };
    const connector = /(\u0002|一边|同时|一起|然后|接着|最后|突然|随后|于是|首先|先|再(?!见|次)|(?<!了)又)/g;
    let last = 0;
    let match;
    while ((match = connector.exec(part)) !== null) {
      piece += part.slice(last, match.index);
      const word = match[1];
      if (word === '\u0002') {
        group ??= `sim-${partIndex}`;
        flush();
      } else if (['一边', '同时', '一起'].includes(word)) {
        // 同时/一边/一起 后的整段话共用一个开始时间；不把前面的主语切断。
        // “一起”保留在文字里：没有点名角色时它按规格代表 all，有点名时再让点名者一起做。
        if (word === '一起') piece += word;
        if (!group) group = `sim-${partIndex}`;
      } else {
        flush();
        group = null;
      }
      last = match.index + word.length;
    }
    piece += part.slice(last);
    flush();
  }
  return clauses;
}

function findNegationIndex(text) {
  NEGATION_RE.lastIndex = 0;
  let match;
  while ((match = NEGATION_RE.exec(text)) !== null) {
    if (match[1] === '别') {
      const before = match.index > 0 ? text[match.index - 1] : '';
      if (before && '特分区差类个告性'.includes(before)) continue;
    }
    if (match[1] === '没' && (text[match.index + 1] === '有' || text[match.index - 1] === '变')) continue;
    return match.index;
  }
  return -1;
}

const MOOD_PATTERNS = [
  ['sad', /垂头丧气|低头叹气|叹气|难过|伤心|沮丧|委屈|失落|低着头|低头(?![看吃喝闻找想一])/g],
  ['calm', /悄悄|安静|轻缓|静静|轻轻|轻悄悄/g],
  ['night', /天黑|天(?:色)?(?:慢慢|渐渐)?(?:变)?暗|晚上|夜里|夜晚|黑夜|半夜|月亮(?:出来|升|爬)|画面变(?:暗|黑)|关灯/g],
  ['warm', /温暖|温馨|夕阳|暖洋洋|暖融融/g],
  ['tense', /紧张|害怕|危急|差点撞上|差点儿撞上|急得|惊慌/g],
  ['funny', /搞笑|滑稽|有趣|笑话|逗笑/g],
  ['magic', /魔法|神奇|梦幻|奇迹|仙境/g],
  ['sunny', /庆祝|开心|高兴|快乐|欢呼|兴奋|明快|欢快|欢庆|天亮|出太阳|太阳(?:出来|升)|晴天/g],
];

function detectMood(text) {
  const cues = [];
  for (const [mood, regex] of MOOD_PATTERNS) {
    regex.lastIndex = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      cues.push({ mood, index: match.index });
    }
  }
  cues.sort((a, b) => a.index - b.index);
  return cues.length > 0 ? cues[cues.length - 1].mood : null;
}

const TRANSITION_PATTERNS = [
  ['page', /翻页|翻一页|像翻书/],
  ['curtain', /拉开(?:大)?幕布?|幕布(?:拉开|打开)/],
  ['iris', /圆圈(?:慢慢)?(?:打开|变大|展开)|从(?:一个)?圆圈里/],
  ['fade', /淡入|淡出|(?:画面|屏幕|全部|整个画面)?慢慢变(?:暗|黑)|从黑(?:里|暗中)?慢慢(?:变)?亮/],
  ['dissolve', /慢慢叠|叠过去|叠化/],
  ['cut', /直接(?:切|换到|跳到)/],
];

/** 说换场的话先遮住，别把「开场」「拉开」听成开车。 */
const TRANSITION_TALK = /(?:用|像)?(?:翻页|翻一页|翻书|圆圈|拉开大?幕布?|幕布)[^，,。；;！!？?\n]{0,6}?(?:一样|的?(?:办法|方式))?(?:开场|换场|转场|打开|拉开|变大|展开|进来|过来|(?=$|[，,。；;！!？?\n]))/g;

/** 怎么换到这一段：「翻页」「圆圈打开」；没说就是 null。 */
function hearTransition(text) {
  const hit = TRANSITION_PATTERNS.find(([, pattern]) => pattern.test(text));
  return hit ? hit[0] : null;
}

const DIRECTION_WORDS = [
  ['最左边', 'left'],
  ['最右边', 'right'],
  ['左边', 'left'],
  ['左侧', 'left'],
  ['左面', 'left'],
  ['左', 'left'],
  ['右边', 'right'],
  ['右侧', 'right'],
  ['右面', 'right'],
  ['右', 'right'],
  ['中间', 'center'],
  ['中央', 'center'],
  ['上面', 'up'],
  ['上边', 'up'],
  ['上方', 'up'],
  ['天上', 'up'],
  ['上', 'up'],
  ['下面', 'down'],
  ['下边', 'down'],
  ['下方', 'down'],
  ['地上', 'down'],
  ['下', 'down'],
  ['左场外', 'out-left'],
  ['右场外', 'out-right'],
  ['上方场外', 'out-up'],
  ['原来的位置', 'home'],
  ['原来位置', 'home'],
  ['原位', 'home'],
  ['回家', 'home'],
];

function findDirectionTo(text) {
  const pattern = /(?:到|向|往|朝|去|(?<=[落停站坐跑走飞躲放掉趴躺蹲跳待留])在)\s*(?:最)?(左边|左侧|左面|左|右边|右侧|右面|右|中间|中央|上面|上边|上方|上|天上|下面|下边|下方|下|地上|左场外|右场外|上方场外|原来的位置|原来位置|原位|原地|原处|起点|出发点)/;
  const match = pattern.exec(text);
  if (match) {
    const found = DIRECTION_WORDS.find(([word]) => word === match[1]);
    if (found) return found[1];
  }
  if (/回家|回来|回到原地|回到原处|返回原地|返回原处|落回原地|落回原处|回到起点|回到出发点/.test(text)) return 'home';
  return null;
}

function travelTargetFromText(text) {
  if (/落地|落下来|降下来|降落|回到原地|回原地|原处|返回原位|回原位|回来|回家/.test(text)) return 'home';
  if (/飞起来|飞上天|飞上天空|(?:飞|扔|踢|抛|游)到天上|飞得?好高|吹得好高|高高飞起|飞向空中/.test(text)) return 'up';
  // “往左边跑出去”说的是离场方向，不是跑到左边的站位。
  if (/开出去|走出去|跑出去|飞出去|冲出去|(?:扔|踢|抛|丢)(?:了?出去|飞|走|掉)|(?:跑|飞|开|溜|逃)掉|逃(?:跑|走)|[走冲开跑飞蹦滑滚游]出画面|画面外|跑远|开远|飞远|冲出很远|跑到很远|跑到很远的地方|不见了|消失|飞走了|跑走了|开走了|飞走|跑走|开走|走开|溜走/.test(text)) {
    return /左/.test(text) ? 'out-left' : /[从往向朝]上|上[面边方]/.test(text) ? 'out-up' : 'out-right';
  }
  const dir = findDirectionTo(text);
  if (dir) return dir;
  if (/开到.*(?:不见|没影)|跑到.*(?:不见|没影)|飞到.*(?:不见|没影)|(?:开|跑|飞|冲)走了/.test(text)) return 'out-right';
  return null;
}

function findDirectionFrom(text) {
  const match = /从\s*(左边|左面|右侧?|右边|上面|上边|上方|下面|下边|下边|下方)/.exec(text);
  if (!match) return null;
  const word = match[1];
  if (word.startsWith('左')) return 'left';
  if (word.startsWith('右')) return 'right';
  if (word.startsWith('下')) return 'down';
  return 'up';
}

const ALL_WORDS = ['三辆赛车', '三辆车', '赛车们', '大家', '所有人', '所有', '全员', '三辆', '它们', '她们', '他们'];
const TWO_WORDS = ['两个人', '两人', '两位', '二位', '他俩', '她俩', '它们俩'];
const PRONOUN_WORDS = ['它', '他', '她'];
const NOISE_WORDS = [
  '一辆接一辆', '一个接一个', '一顿', '一边', '一起', '同时', '并排', '慢慢', '缓缓', '轻轻', '轻缓',
  '偷偷', '悄悄', '静静', '飞快', '飞速', '快速', '迅速', '急速', '赶快', '赶紧', '急忙', '连忙',
  '突然', '忽然', '猛地', '猛然', '一下子', '立刻', '马上', '差点', '差点儿', '非常', '特别', '用力',
  '使劲', '狠狠', '重重', '大大', '高高', '稍微', '微微', '渐渐', '重新', '大声', '小声', '轻声',
  '远远', '久久', '不停', '不断', '一直', '终于', '然后', '接着', '最后', '首先', '于是', '后来',
  '但是', '可是', '结果', '那个', '这个', '就是', '只是', '然后呢', '嗯', '呃', '呢', '…', '...',
  '砰的一声', '砰', '啪', '呼的一声', '呼呼', '嗖', '咚', '叮', '一声', '兴奋', '开心', '高兴', '快乐',
  '吓得', '急得', '忍不住', '周围', '马上', '正要', '打算', '想要', '想让', '准备', '一下子',
];
const LIFT_WORDS = ['高高举起', '举起来', '举起了', '举过头顶', '举着', '举起', '举高', '举起手来', '托起', '举'];
const EFFECT_LEXICON = [
  ['sparkle', ['闪闪发光', '亮晶晶', '一闪一闪', '闪一闪', '闪了闪', '闪闪', '闪耀', '闪亮', '发亮']],
  ['stars', ['星星', '星空', '星光', '繁星']],
  ['hearts', ['小爱心', '爱心', '红心', '好喜欢', '太喜欢']],
  ['petals', ['撒花瓣', '桃花瓣', '樱花', '花瓣', '落花']],
  ['leaves', ['落叶', '枫叶', '树叶', '叶子']],
  ['snow', ['大雪', '小雪', '飘雪', '下起了雪', '下起雪', '下雪', '雪花', '白雪']],
  ['rain', ['下起了雨', '下起雨', '下雨', '下大雨', '大雨', '小雨', '雨滴', '雨']],
  ['fireworks', ['放烟花', '烟花', '焰火', '烟火', '放鞭炮']],
  ['lightning', ['电闪雷鸣', '一道闪电', '闪电', '打雷', '雷声', '雷电']],
  ['wind', ['一阵大风', '一阵风', '刮大风', '刮风', '起风', '狂风', '风吹来', '大风', '风']],
  ['dust', ['灰尘', '尘土', '扬尘', '尘土飞扬', '烟尘']],
  ['fire', ['小火苗', '火苗', '火焰', '火光', '大火', '着火', '喷火', '冒火', '火花', '火']],
  ['rainbow', ['一道彩虹', '彩虹', '七彩桥']],
  ['steam', ['小热气', '热气', '蒸汽', '水汽', '冒烟', '白气']],
  ['notes', ['音符', '音乐', '歌声', '乐曲', '唱歌', '唱起歌', '唱着歌', '跳舞', '跳起舞', '跳着舞']],
  ['confetti', ['彩纸', '纸屑', '彩带', '礼花', '撒花']],
  ['bubbles', ['泡泡', '水泡', '气泡']],
  ['light', ['太阳出来', '太阳升起', '出太阳', '天亮', '光亮', '阳光', '光芒', '灯光', '金光', '亮光', '一亮']],
  ['zzz', ['呼呼睡觉']],
  ['surprise', ['惊喜', '惊讶']],
  ['drops', ['水滴', '水珠', '汗珠', '大汗', '口水']],
  ['fireflies', ['萤火虫']],
];
const EXTRA_ROLE_ACTION_WORDS = {
  walk: ['躲到', '躲进', '藏到', '藏进', '爬到', '爬上', '走到', '走进', '跑到', '跑到', '跑向'],
  run: ['猛冲', '冲上前', '往前冲', '追上去', '追着', '追赶', '追', '跑'],
  fall: ['摔了一跤', '摔一跤', '摔一交', '摔个跟头', '摔了个跟头', '摔倒了', '摔倒', '跌倒', '跌一跤', '绊倒', '栽倒'],
  lean: ['碰一碰', '碰碰', '碰了一下', '碰一碰', '撞一下', '贴贴', '贴一贴', '抱一抱', '抱抱', '亲一下', '亲亲'],
  startle: ['吓得跳起来', '被吓得跳起来', '吓得直跳', '吓坏了', '被吓', '惊呆', '吓呆'],
  spin: ['转圈圈', '绕圈圈', '绕一圈', '绕了三圈', '绕圈', '旋转', '转动', '打着转'],
  sway: ['晃来晃去', '摇摇晃晃', '轻轻晃', '轻晃', '晃动', '摇晃', '摆动', '摇摆', '转弯', '拐弯'],
  shake: ['抖动', '发抖', '哆嗦', '颤动', '颤抖', '抖'],
  nod: ['说对不起', '对不起', '道歉', '点点头', '点头', '鞠躬', '答应'],
  laugh: ['哈哈大笑', '哈哈笑', '笑一笑', '笑起来', '大笑', '笑'],
  stretch: ['举起双手', '伸懒腰', '伸伸腰', '耸肩', '打哈欠', '伸腰', '深吸一口气', '深吸一口气'],
  cheer: ['加油', '欢呼', '庆祝', '鼓掌', '拍手', '喝彩', '耶'],
  look: ['挠头', '挠挠头', '想一想', '东张西望', '眨眼', '眨眨眼', '偷看', '偷偷看', '四处看', '偷偷瞄', '瞄着', '瞄一眼', '瞄', '盯着', '注视', '环顾四周'],
  wave: ['指着', '指向', '挥手', '招招手', '招手', '挥挥手', '摆手', '挥手致意', '指指点点'],
  flap: ['扑翅膀', '拍翅膀', '扑扑翅膀', '扇翅膀', '拍打翅膀', '扑腾', '扇动翅膀'],
  sad: ['哭', '哭了', '大哭', '流泪', '流眼泪', '掉眼泪', '眼泪汪汪', '伤心', '叹气'],
  sleep: ['打鼾', '打呼噜', '睡着', '睡着了'],
  eat: ['吸走', '吸掉', '吸干', '吸进嘴里', '吸进', '吃掉', '吃了', '舔', '舔舔', '舔一舔', '咬', '啃', '尝一口'],
  grow: ['鼓起来', '变胖', '胖起来', '越来越大', '越变越大'],
  shrink: ['越来越小', '缩成一团', '缩小', '变小'],
  hold: ['停下', '停下来', '刹车', '刹住', '憋住', '忍住', '呆住', '愣住', '停住'],
  appear: ['长出', '长出小芽', '发芽', '冒芽', '冒出来', '喷出', '冒出'],
  float: ['飘起来', '飘了起来', '飘起', '浮起来', '浮起', '悬浮', '飘浮', '漂浮'],
  blow: ['吹出', '吹气', '吹一口气', '吹'],
  color: ['有颜色了'],
};
/**
 * 用意思最接近的动作来演的说法：剧本上照写孩子的原词（beat.say），不改成标准说法。
 * touch：挨着对方才演得出来，先走过去；toss：手里的东西飞出去；still：没说清去哪时改演这个；
 * arrive：前面已经有「跑」「飞」就不再走一遍（「跑回家」）；aimless：没有要去的地方，走两步就是；
 * 其余字段是这个词自带的快慢、幅度、去处。
 */
const SAYINGS = [
  ['look', '听见 听到 听着 听了听 听一听 听听 挠头 挠挠头 挠了挠头 眨眼 眨眨眼 眨了眨眼 眨眼睛 眨了眨眼睛 低头一看 抬头一看 回头一看 转头一看 仔细一看 抬头看天 抬头看 抬起头 抬头 仰起头 仰头 仰望 回头看 回头 回过头 转过头 转头 扭过头 扭头 东看看西看看 左看看右看看 左看右看 东看西看 看来看去 看看 看着 看到 看见 看 发现 瞧瞧 瞧见 瞧 望着 望向 睁开眼睛 睁大眼睛 竖起耳朵 耳朵竖起来 动脑筋 想办法 想了想 思考'],
  ['lean', '低头看 看书 读书 念书 画画 写字 开门 关门 开灯 拿起 拿着 拿出 捡起 捧起 捧着 敲门 敲敲 敲了敲 洗手 洗澡 刷牙 闻闻 闻一闻 闻了闻'],
  ['lean', '拿来 端来 端着 递来 搬起 搬来 接住 捂住 捂着 摘下 戴上 穿上 系上 盖上 放下 放进 装进 种下 种花 种树 挖 浇水 浇花 擦汗 擦擦 擦了擦 揉揉 揉了揉 收拾 整理 敲响 擦掉 擦眼泪 堆雪人 搭积木 做饭 写信 钓鱼 伸出手 伸手'],
  ['lean', '闻到 闻见', { say: '闻了闻' }],
  ['lean', '打开 关上 张开 合上 撑开 翻开 掀开 拉开 解开 揭开', { byItself: true }],
  ['lean', '抱住 抱着 抱抱 抱一抱 抱了抱 抱起 抱在一起 抱成一团 拥抱 抱 亲亲 亲一下 亲一口 亲了一口 亲了亲', { touch: true, effects: ['hearts'] }],
  ['lean', '拉住 拉着 拉起 拉了拉 牵住 牵起 牵着 拍拍 拍一拍 拍了拍 摸摸 摸一摸 摸了摸 摸 推推 推一推 推了推 推 碰碰 碰一碰 碰了碰 碰了一下 贴贴 贴一贴 戳一戳 戳了戳 扶起 扶住 扶着 抓住 抓紧 抓着 握住 握着 背起来 背起 凑近 贴近 安慰 挠痒痒', { touch: true }],
  ['lean', '踢 踢飞 踢走 踢出去 扔 扔掉 扔出去 抛 抛出去 丢出去 丢掉 放飞 放走 松开', { toss: true, pace: 'fast' }],
  ['lean', '踢了一脚 踢了踢 递给 送给 交给 分给 拿给 还给', { toss: true }],
  ['run', '撞到 撞了上去 撞上去 撞向 撞在', { pace: 'fast' }],
  ['fly', '落在', { say: '' }],
  ['walk', '停在 站在 守在 等在', { say: '', still: 'hold' }],
  ['hop', '跳到 跳向 跳上', { say: '', still: 'jump' }],
  ['jump', '站起来 站起身 站直 坐起来 爬起来 起身 躲开', { amount: 'small' }],
  ['jump', '跃出水面 跳出水面 跃过 跨过'],
  ['stretch', '醒来 醒过来 睡醒 醒了 起床 打哈欠'],
  ['enter', '跳出来 飞出来 跑出来 走出来 冲出来'],
  ['run', '扑过来 扑过去 扑上去'],
  ['cheer', '拍手 拍拍手 鼓掌'],
  ['shake', '抖了抖 抖抖 抖一抖 打哆嗦'],
  ['sit', '坐下 坐下来 坐着 坐好 蹲下 蹲下来 蹲着 蹲 趴下 趴下来 趴着 跪下'],
  ['sit', '坐在 坐到', { say: '坐下' }],
  ['sit', '蹲在 蹲到', { say: '蹲下' }],
  ['sit', '趴在 趴到', { say: '趴下' }],
  ['fall', '躺下 躺下来 躺着 躺倒', { amount: 'small', pace: 'slow' }],
  ['fall', '躺在 躺到', { say: '躺下', amount: 'small', pace: 'slow' }],
  ['sleep', '闭上眼睛 闭着眼睛 闭上眼 闭眼 许愿 许个愿 许了个愿', { amount: 'small' }],
  ['walk', '爬过来 爬过去 爬回来 爬回去 爬出来 爬 踮着脚 踮起脚 蹑手蹑脚', { pace: 'slow' }],
  ['walk', '爬到', { pace: 'slow' }],
  ['walk', '过来', { afterName: true, arrive: true, aimless: true }],
  ['walk', '爬上 登上 走上山 跑上山 走上楼', { to: 'up' }],
  ['walk', '走下山 跑下山 走下楼', { to: 'down' }],
  ['walk', '走来走去'],
  ['walk', '来到 赶到 走向 回到 前往 去左边 去右边 去中间', { arrive: true }],
  ['walk', '回家 回去 出发 出门 上学 放学 散步 骑车 骑自行车 骑着自行车 划船', { arrive: true, aimless: true }],
  ['run', '跑来跑去'],
  ['fly', '飞来飞去'],
  ['walk', '后退一步 后退 往后退 向后退 退后 倒退 往后走 倒着走 往后倒 倒车', { to: 'back' }],
  ['fall', '往后倒下 向后倒下'],
  ['vanish', '躲起来 躲好 躲 藏起来 藏好 变没 隐身 爆了 爆炸 炸开 破了 碎了 钻进'],
  ['appear', '探出头 探头 露出头 冒出头 伸出头 钻出来 变出'],
  ['appear', '出来', { afterName: true }],
  ['dance', '扭屁股 扭扭屁股 扭来扭去 扭一扭 扭了扭 扭扭 手舞足蹈'],
  ['wave', '举手 举起手 举起小手 打招呼 打个招呼 打了个招呼 说再见 说你好 再见 拜拜 敬礼'],
  ['bounce', '跺脚 跺跺脚 跺了跺脚 拍球'],
  ['shake', '害怕 好怕 着急 急坏了'],
  ['startle', '惊讶 吃惊', { amount: 'small' }],
  ['hold', '安静下来 安静 发呆 呆呆地 站着不动 一动不动 站住'],
  ['talk', '大喊 喊叫 喊道 喊 大叫 尖叫 叫道 叫起来 大吼 吼叫 吼 问道 问 回答 答道 讲故事 唱歌 唱起歌 唱着歌 唱 说悄悄话 按喇叭 鸣笛 朗读 喵喵叫 汪汪叫 嘎嘎叫 咩咩叫 哞哞叫 呱呱叫 咕咕叫 嗷嗷叫 哇哇叫 吱吱叫 呜呜叫 嘀嘀叫 滴滴叫 叽叽叫 叽叽喳喳'],
  ['eat', '喝水 喝汤 喝光 喝 吞下 吞掉 流口水 尝尝 尝一尝 尝了尝 尝一口 尝'],
  ['blow', '吹灭 吹熄'],
  ['laugh', '做鬼脸 扮鬼脸 吐舌头', { amount: 'small' }],
  ['roll', '翻跟头 翻跟斗 打滚'],
  ['slide', '滑下去 滑下来', { say: '滑了下去', to: 'down' }],
  ['fly', '掉下来 掉下去 落下去 坠落 下山 落山', { to: 'down' }],
  ['fly', '升上天空 升到天上 升上去 升起来 升起 飘上天', { to: 'up' }],
  ['slide', '漂移 溜冰 滑冰 滑雪 滑滑梯'],
  ['drive', '加速', { pace: 'fast' }],
  ['spin', '转身 转过身 掉头 掉了个头 团团转'],
  ['sway', '手拉手 手牵手 拉手 牵手 摇尾巴 摇着尾巴 甩尾巴 害羞 得意 饿了 肚子饿 头晕', { amount: 'small' }],
  ['sad', '叹气 低下头 低下了头 累了 好累 累坏了 喘气 气喘吁吁 失望 没精打采'],
  ['sleep', '打盹 打瞌睡 做梦 做了一个梦 做了个梦 进入梦乡'],
  ['nod', '谢谢 说谢谢 感谢 抱歉'],
  ['cheer', '赢了 赢啦 胜利'],
  ['glow', '亮了'],
  ['gray', '灭了 熄灭 枯萎'],
  ['grow', '开花了 开花 绽放 盛开'],
];
for (const [id, words] of [...SAYINGS.map(([action, list]) => [action, list.split(' ')]), ...Object.entries(EXTRA_ROLE_ACTION_WORDS)]) {
  for (const word of words) if (!ACTION_LOOKUP.has(word)) ACTION_LOOKUP.set(word, id);
}
/** 只说了一个字、后面又没接名字时，剧本上写得完整一点；空的就用标准说法 */
const ONE_WORD = { 放飞: '松开手', 放走: '松开手', 撞到: '撞了上去', 撞上去: '撞了上去', 撞向: '撞了上去', 撞在: '撞了上去', 看: '', 瞧: '', 踢: '踢了一脚', 扔: '扔东西', 抛: '抛东西', 推: '推了推', 摸: '摸了摸', 抱: '抱一抱', 喝: '喝一口', 躲: '躲起来', 蹲: '蹲下', 爬: '往前爬', 唱: '唱歌', 喊: '喊了一声', 问: '问了一句', 吼: '吼了一声', 尝: '尝了尝', 挖: '挖了挖', 喊道: '喊了一声', 叫道: '叫了一声', 问道: '问了一句', 答道: '答了一句' };
/** 后面得跟着东西才算说完整的词：「拿起手电筒」「望着远处的灯光」，剧本上连着写 */
const NEEDS_OBJECT = new Set(
  '听见 听到 听着 收拾 整理 敲响 擦掉 揉揉 揉了揉 擦擦 擦了擦 摸摸 摸了摸 摸一摸 拍拍 拍了拍 拍一拍 敲敲 敲了敲 爬到 看到 看见 看着 发现 瞧见 望着 望向 盯着 拿起 拿着 拿出 拿来 捡起 捧起 捧着 端来 端着 递来 搬起 搬来 接住 捂住 捂着 摘下 戴上 穿上 系上 盖上 放下 放进 装进 种下 挖 打开 关上 张开 合上 撑开 翻开 掀开 拉开 解开 揭开 抱住 抱着 抱起 拉住 拉着 拉起 牵住 牵起 牵着 扶起 扶住 扶着 抓住 抓紧 抓着 握住 握着 递给 送给 交给 分给 拿给 还给 喝 吞下 吞掉 尝 吹灭 吹熄 来到 赶到 走向 回到 前往 爬上 登上 跃过 跨过 钻进 感谢 安慰 举起 举着 托起'.split(' '),
);
/** 「小熊的帽子掉下来了」：掉的是帽子，不是小熊。身上长的（肚子、尾巴）才算小熊自己 */
const SOMEONES_THING = /^的(?!(?:[小大圆长短左右两双一只]{0,3})(?:肚子|肚皮|鼻子|眼睛|眼皮|尾巴|耳朵|手|脚|头|脸|嘴|翅膀|身子|身体|脖子|肩膀|心|腿|胳膊|爪子))[^，,。]{1,8}$/;
/** 「小熊看见小兔跳起来」「小熊让小兔坐下」：后面的动作是小兔做的 */
const HANDS_OVER = /(?:看见|看到|看着|瞧见|望着|发现|听见|听到|听|让|叫|请|等|等着)了?$/;
/** 「把朵朵吹进城堡」「把小兔抱在怀里」：做动作的是前面说着的那个，不是「把」后面的 */
const DOES_TO = new Set(['lean', 'blow', 'eat', 'look', 'talk', 'wave']);
const THINGS_DO = new Set(['glow', 'float', 'fly', 'enter', 'exit', 'vanish', 'appear', 'melt', 'gray', 'color', 'roll', 'slide', 'fall', 'grow', 'shrink']);
/** 里面藏着动作字、其实不是动作的词 */
const NOT_ACTIONS = '看起来 看上去 看来 看样子 看似 好看 好吃 好喝 好玩 好笑 好听 好香 难看 看不见 看不到 看不清 看清 抱怨 推荐 睡帽 睡衣 睡袋 驾驶 飞船 飞机 飞毯 飞碟 跳绳 滑梯 滚筒 回到第 回到上 回到刚才 回到之前 回到以前 回到最开始 回到一开始 听说 据说 传说 小说 说明 说不定 怎么说 说什么 我说 我想说 我要说 问题 疑问 唱片 躲避 开始'.split(' ');

function isRainbowPlaceText(text, start) {
  const tail = text.slice(start);
  return /^彩虹(?:坡道|桥|路|门|大道|滑梯|跑道|屋顶|房子|小屋|村庄|小镇|幼儿园|学校)/.test(tail);
}

function buildDirectorLexicon(cast) {
  const byWord = new Map();
  const touch = (word, patch = {}) => {
    const key = String(word || '').trim();
    if (!key) return null;
    let entry = byWord.get(key);
    if (!entry) {
      entry = { word: key };
      byWord.set(key, entry);
    }
    for (const [field, value] of Object.entries(patch)) {
      if (field === 'effects') entry.effects = Array.from(new Set([...(entry.effects || []), ...value]));
      else if (value) entry[field] = entry[field] || value;
    }
    return entry;
  };
  for (const item of cast) {
    for (const word of [item.name, ...(item.aliases || [])]) {
      const entry = touch(word);
      if (entry && !entry.nameId) entry.nameId = item.id;
    }
  }
  for (const word of ALL_WORDS) touch(word, { nameId: 'all' });
  for (const word of TWO_WORDS) touch(word, { two: true });
  for (const word of PRONOUN_WORDS) touch(word, { pronoun: true });
  for (const [action, words, patch] of SAYINGS) for (const word of words.split(' ')) touch(word, { action, say: word, ...patch });
  for (const word of NOT_ACTIONS) touch(word, { noise: true, noiseOnly: true });
  for (const [word, action] of ACTION_LOOKUP) {
    if (!CHINESE_RE.test(word) || word === action) continue;
    touch(word, { action });
  }
  for (const [word, action] of Object.entries({ 翻跟头: 'roll', 翻个跟头: 'roll', 翻了个跟头: 'roll', 飞起来: 'fly', 落地: 'fly', 落回地面: 'fly', 降落: 'fly', 生气: 'refuse', 摇头: 'refuse' })) {
    touch(word, { action });
  }
  const names = Array.from(byWord.values()).filter((entry) => entry.nameId).map((entry) => entry.word);
  for (const [type, words] of EFFECT_LEXICON) {
    // 场上有「太阳」这个角色时，「太阳出来」说的是它，不是一片光
    for (const word of words) if (type !== 'light' || !names.some((name) => word !== name && word.startsWith(name))) touch(word, { effects: [type] });
  }
  // 「庆祝」既是动作，也会撒彩纸；其余效果词里同名角色由上面合并成同一枚词。
  touch('庆祝', { action: 'cheer', effects: ['confetti'] });
  for (const word of ['喷出', '喷出来', '冒出', '冒出来']) touch(word, { action: 'appear', emit: true });
  for (const word of ['长出', '长出小芽', '出现', '突然出现', '冒出来', '喷出来']) touch(word, { action: 'appear', emit: true });
  for (const word of ['飞走', '跑走', '开走', '走开', '溜走']) touch(word, { action: 'exit' });
  for (const word of ['喷出彩虹', '喷出一道彩虹', '喷出七彩彩虹']) touch(word, { sprayRainbow: true });
  touch('落地', { landing: true });
  touch('落回地面', { landing: true });
  touch('降落', { landing: true });
  for (const word of LIFT_WORDS) touch(word, { lift: true });
  for (const word of NOISE_WORDS) {
    const entry = touch(word, { noise: true });
    if (entry && !entry.action && !entry.nameId && !entry.two && !entry.pronoun && !entry.effects && !entry.lift) entry.noiseOnly = true;
  }
  const entries = Array.from(byWord.values()).sort((a, b) => b.word.length - a.word.length);
  return { byWord, entries };
}

function scanDirector(text, lexicon) {
  const tokens = [];
  let index = 0;
  while (index < text.length) {
    let hit = null;
    for (const entry of lexicon.entries) {
      if (text.startsWith(entry.word, index)) {
        hit = entry;
        break;
      }
    }
    if (hit) {
      if (!(hit.effects && hit.effects.includes('rainbow') && isRainbowPlaceText(text, index))) {
        tokens.push({ entry: hit, start: index, end: index + hit.word.length });
      }
      index += hit.word.length;
    } else {
      index += 1;
    }
  }
  return tokens;
}

function paceOf(text) {
  if (/慢慢|缓缓|轻轻|轻缓|慢悠悠|慢吞吞|徐徐|越来越慢|越开越慢|慢下来/.test(text)) return 'slow';
  if (/飞快|赶紧|赶快|急忙|连忙|迅速|急速|猛地|猛冲|猛然|快速|立刻|马上|一下子|急得|飞速/.test(text)) return 'fast';
  return 'normal';
}

function amountOf(text) {
  if (/大声|大喊|大叫|尖叫|吼|巨大|[好很]高|高高|很大|非常大|好多|用力|使劲|狠狠|重重|大大|整个/.test(text)) return 'big';
  if (/稍微|轻轻|小小|微微|小声|悄悄话/.test(text)) return 'small';
  return 'medium';
}

function numberOf(text) {
  const n = chineseNumber(text);
  return Number.isFinite(n) && n > 0 ? n : NaN;
}

function cameraCuesFromClause(text, clauseIndex) {
  const cues = [];
  const occupied = [];
  const add = (move, start, end, pace) => {
    if (occupied.some(([a, b]) => start < b && end > a)) return;
    occupied.push([start, end]);
    cues.push({ move, index: start, end, pace: pace || paceOf(text) });
  };
  const reversePatterns = [
    ['right', /从(?:最)?(?:左边|左侧|左面).*?到(?:最)?(?:右边|右侧|右面)/],
    ['left', /从(?:最)?(?:右边|右侧|右面).*?到(?:最)?(?:左边|左侧|左面)/],
    ['down', /从(?:最)?(?:上边|上面|上方).*?到(?:最)?(?:下边|下面|下方)/],
    ['up', /从(?:最)?(?:下边|下面|下方).*?到(?:最)?(?:上边|上面|上方)/],
  ];
  for (const [move, pattern] of reversePatterns) {
    const match = pattern.exec(text);
    if (match) add(move, match.index, match.index + match[0].length, paceOf(match[0]));
  }
  const cameraWords = /镜头|画面|特写/g;
  let cameraWordRanges = Array.from(text.matchAll(cameraWords), (m) => [m.index, m.index + m[0].length]);
  for (const [move, phrases] of Object.entries(CAMERA_PHRASES)) {
    for (const phrase of phrases) {
      let from = 0;
      while (from < text.length) {
        const index = text.indexOf(phrase, from);
        if (index < 0) break;
        from = index + phrase.length;
        const before = text[index - 1] || '';
        if (move === 'push' && phrase === '靠近' && /慢慢|缓缓/.test(text.slice(Math.max(0, index - 3), index))) {
          add(move, index, index + phrase.length, 'slow');
        } else if (before === '一' || before === '不' || before === '没') {
          // “一动”“不动”不是镜头平移。
        } else {
          add(move, index, index + phrase.length);
        }
      }
    }
  }
  const side = /(?:镜头|画面)[^，,。]{0,4}?(?:移|转|摇)(?:到|向)(?:最)?([左右上下])/.exec(text);
  if (side) add({ 左: 'left', 右: 'right', 上: 'up', 下: 'down' }[side[1]], side.index, side.index + side[0].length);
  else if (!cues.some((cue) => cue.move === 'push')) {
    const special = /(?:镜头|画面)[^，,。]{0,4}?(?:对准|对着|转到|转向|移到|移向|切到|给到|给|推到|推向|看向|看着|拍到|拍|落在|停在)|停在.*?脸上|特写|看清(?!整|全|所有|大家|周围)/.exec(text);
    if (special) add('push', special.index, special.index + special[0].length, paceOf(special[0].includes('特写') ? text : special[0].includes('停下') ? text : ''));
  }
  for (const cue of cues) cue.clause = clauseIndex;
  return cues;
}

/** 只有活的才能做的动作。 */
const ONLY_LIVING_CAN = new Set([
  'sneeze', 'laugh', 'eat', 'blow', 'wave', 'nod', 'refuse', 'look', 'lean',
  'sad', 'sleep', 'cheer', 'startle', 'stretch',
]);

function maskSimiles(original, cast) {
  const names = cast.flatMap((item) => [item.name, ...(item.aliases || [])]).filter(Boolean).sort((a, b) => b.length - a.length);
  const marker = /好像|就像|像|如同|仿佛/g;
  let masked = '';
  let last = 0;
  let match;
  while ((match = marker.exec(original)) !== null) {
    const start = match.index;
    const rest = original.slice(start + match[0].length);
    const boundary = rest.search(/[，,。.；;！!？?\n]/);
    const span = boundary >= 0 ? rest.slice(0, boundary) : rest;
    const suffix = /一样|似的/.exec(span);
    let end = -1;
    if (suffix && suffix.index <= 30) {
      end = start + match[0].length + suffix.index + suffix[0].length;
    } else {
      let hit = null;
      for (const name of names) {
        const at = span.indexOf(name);
        if (at >= 0 && at <= 20 && (!hit || at < hit.at || (at === hit.at && name.length > hit.name.length))) {
          hit = { at, length: name.length };
        }
      }
      if (hit) {
        end = start + match[0].length + hit.at + hit.length;
        const after = /^(?:一样|似的)/.exec(original.slice(end));
        if (after) end += after[0].length;
      }
    }
    if (end > start) {
      masked += original.slice(last, start) + ' '.repeat(end - start);
      last = end;
      marker.lastIndex = end;
    }
  }
  return masked + original.slice(last);
}

/**
 * 听懂一句话：谁、做什么、镜头、效果、气氛、转场。只听，不排时间。
 * @param {string} idea
 * @param {{ id: string, name: string, kind: string, aliases?: string[] }[]} cast
 * @param {string | null} [subject] 上一句说的是谁；这一句没提名字时就是它
 */
export function hear(idea, cast, subject = null) {
  const castById = new Map(cast.map((item) => [item.id, item]));
  const mainActor = cast.length > 0 ? cast[0].id : 'all';
  const lexicon = buildDirectorLexicon(cast);
  const spoken = plainWords(String(idea ?? ''));
  const clauses = splitIdeaIntoClauses(hearTransition(spoken) ? spoken.replace(TRANSITION_TALK, (words) => ' '.repeat(words.length)) : spoken);
  // group：上一小句是几个人一起做的（「橘橘和蓝蓝跳一下，再转个圈」），后面没说是谁就还是他们
  const state = { lastActor: subject, group: null, lastAlive: null, recent: [], inferredDrive: new Set(), thing: null };
  const clauseRoles = new Map();
  const openings = []; // 每一小句：动词前面点了谁的名，前面还写了什么（storyActions 用）
  const isLiving = (actor) => {
    if (!actor || actor === 'all') return false;
    const person = castById.get(actor);
    return Boolean(person && person.kind !== 'thing' && person.kind !== 'place');
  };
  const firstLiving = () => cast.find((item) => item.kind !== 'thing' && item.kind !== 'place')?.id || mainActor;
  const rawBeats = [];
  const rawCues = [];
  const rawEffects = [];
  const seenEffects = new Set();
  let mood = 'sunny';
  let moodSeen = false;
  let windPending = false;
  let eventSerial = 0;
  let activeClause = -1;
  const autoDropsActors = new Set();

  const actorIdsForToken = (token) => {
    const entry = token.entry;
    if (entry.nameId === 'all') return ['all'];
    if (entry.two) {
      const preferred = state.recent.length >= 2 ? state.recent.slice(0, 2) : cast.slice(0, 2).map((item) => item.id);
      return preferred;
    }
    if (entry.pronoun) return [state.lastActor ?? mainActor];
    if (entry.nameId) return [entry.nameId];
    return [];
  };
  const addEffectToken = (token) => {
    for (const type of token.entry.effects || []) {
      if (seenEffects.has(type)) continue;
      seenEffects.add(type);
      const secondsForEffect = type === 'rainbow' || type === 'fire' ? 1.8 : 1.4;
      rawEffects.push({ type, at: null, seconds: secondsForEffect, _clause: activeClause, _tokenStart: token.start });
    }
  };
  const makeBeat = (actor, action, options = {}) => {
    if (!hasOwn(ACTIONS, action)) return null;
    let resolved = action;
    if (actor !== 'all') {
      const person = castById.get(actor);
      if (!person) return null;
      resolved = resolveAction(person.kind, action);
      if (!resolved) return null;
      if (action === 'drive' && !options.to && (person.kind === 'thing' || person.kind === 'place')) [resolved, options.say] = ['sway', '打开']; // 「大门开了」不是开车
    }
    const info = ACTIONS[resolved];
    const pace = options.pace || 'normal';
    let duration = options.seconds;
    if (!Number.isFinite(duration)) {
      duration = info.seconds * (pace === 'slow' ? 1.4 : pace === 'fast' ? 0.7 : 1);
    }
    const beat = {
      actor,
      action: resolved,
      seconds: Math.max(0.3, round2(duration)),
      times: clamp(options.times || 1, 1, 6),
      amount: options.amount || 'medium',
      pace,
      _group: options.group,
      _tokenStart: options.tokenStart ?? 0,
      _explicit: Boolean(options.explicit),
      _order: options.order ?? eventSerial,
      _clause: activeClause,
    };
    if (options.say) beat.say = options.say;
    if (options.to) beat.to = options.to;
    if (resolved === 'enter' && options.from) beat.from = options.from;
    return beat;
  };
  const emitClause = (clause, clauseIndex) => {
    activeClause = clauseIndex;
    const original = clause.text;
    const negIndex = findNegationIndex(original);
    let text = negIndex >= 0 ? maskRange(original, negIndex, original.length) : original;
    // “橘橘像气球一样飞起来”——喻体只作比较，不参加演出。
    text = maskSimiles(text, cast);
    const moodCue = detectMood(original);
    if (moodCue) {
      mood = moodCue;
      moodSeen = true;
    }
    // “别让橘橘动”“橘橘不要动”“蓝蓝别动”：被点名的角色停住，而不是做默认动作。
    const stopCommand = negIndex >= 0 &&
      /^(?:别让|不要让?|别|不许|不能|不用|勿)[^，,。；;！!？?\n]{0,10}(?:乱动|动)(?:一下|下来|起来)?(?=$|[，,。；;！!？?\s])/.test(original.slice(negIndex));
    if (stopCommand) {
      const beforeNeg = scanDirector(original.slice(0, negIndex), lexicon)
        .filter((token) => !token.entry.action && (token.entry.nameId || token.entry.two || token.entry.pronoun));
      const afterNeg = scanDirector(original.slice(negIndex), lexicon)
        .filter((token) => !token.entry.action && !token.entry.effects && (token.entry.nameId || token.entry.two || token.entry.pronoun));
      const source = beforeNeg.length > 0 ? beforeNeg : afterNeg;
      let ids = [];
      for (const token of source) {
        const actor = token.entry.two ? actorIdsForToken(token)[0] : token.entry.nameId || actorIdsForToken(token)[0];
        if (actor && !ids.includes(actor)) ids.push(actor);
      }
      const actor = ids[0] || state.lastActor || mainActor;
      const beat = makeBeat(actor, 'hold', { group: `neg:${clauseIndex}`, tokenStart: 0, order: eventSerial++ });
      if (beat) beat._explicitStop = true;
      if (beat) rawBeats.push(beat);
      state.recent = [actor];
      state.lastActor = actor;
    }
    if (!text.trim()) {
      openings.push({ before: '', acts: false });
      return;
    }
    const tokens = scanDirector(text, lexicon);
    /** 动词后面到这一小句结尾，短短几个字、里面没有别的动作和角色，就是它的宾语 */
    const objectEnd = (at) => {
      const rest = /^[了着]?[\u4e00-\u9fff]{1,6}$/.exec(text.slice(at));
      return rest && !/^[了着]$/.test(rest[0]) && !tokens.some((item) => item.start >= at && (item.entry.action || item.entry.nameId || item.entry.two || item.entry.pronoun)) ? text.length : 0;
    };
    for (const token of tokens) if (token.entry.effects && !(token.entry.touch && NEEDS_OBJECT.has(token.entry.word) && objectEnd(token.end))) addEffectToken(token); // 抱着枕头不冒爱心
    const isWindClause = tokens.some((token) => token.entry.effects && token.entry.effects.includes('wind'));
    if (isWindClause) windPending = true;

    // 镜头提示先单独收好，同一句里如果还有孩子的动作（如“镜头靠近嘟嘟叹气的样子”）再继续读。
    const cameraWords = /镜头|画面|特写|拉近|拉远|推近|推远|跟着|跟拍|跟住|跟随|靠近|放大|缩小|推进|凑近|退后|后退|退远|移向|移到|平移|停在|看清|往上|往下|往左|往右|往上|向下|向上|震动|晃动一下|抖一下|摇一下|晃一下/.test(original);
    let cuesHere = [];
    if (cameraWords) {
      cuesHere = cameraCuesFromClause(text, clauseIndex);
      if (!/镜头|画面|特写/.test(original)) {
        const roleStarts = tokens
          .filter((token) => token.entry.nameId || token.entry.two || token.entry.pronoun)
          .map((token) => token.start);
        cuesHere = cuesHere.filter((cue) => !roleStarts.some((start) => start < cue.index) && !(state.lastActor && /^(?:后退|退后)/.test(text.slice(cue.index))));
      }
    }
    const cameraRanges = cuesHere.map((cue) => [cue.index, cue.end]);
    const semanticMaskedTokens = cameraRanges.length > 0
      ? tokens.map((token) => ({ ...token, entry: cameraRanges.some(([a, b]) => token.start < b && token.end > a) ? { ...token.entry, action: null, lift: false, landing: false, sprayRainbow: false, emit: false } : token.entry }))
      : tokens;
    const roleTokens = semanticMaskedTokens.filter((token) =>
      (token.entry.nameId || token.entry.two || token.entry.pronoun) && !(token.entry.noiseOnly) &&
      !(token.entry.nameId === 'rainbow' && /^(?:喷嚏|鼻子|鼻|口气|嘴巴)/.test(text.slice(token.end))),
    );
    // 「小熊的皮球飞走了」「小熊和小兔的皮球」：说的是皮球，前面的名字只是主人
    const owners = new Set();
    for (let index = roleTokens.length - 1; index > 0; index -= 1) {
      const between = text.slice(roleTokens[index - 1].end, roleTokens[index].start);
      if (between === '的' || (owners.has(roleTokens[index]) && /^[和跟与及、]$/.test(between))) owners.add(roleTokens[index - 1]);
    }
    const roleWithIds = roleTokens.filter((token) => !owners.has(token)).map((token) => ({ token, ids: actorIdsForToken(token) })).filter((item) => item.ids.length > 0);
    const thingMoves = (at) => { // 这个词说的是谁家的东西，画面里又没有单独的它可演
      const nearest = roleTokens.filter((item) => item.end <= at).at(-1);
      return nearest ? SOMEONES_THING.test(text.slice(nearest.end, at)) : state.thing === clause.part;
    };
    clauseRoles.set(clauseIndex, roleWithIds.map((item) => ({
      start: item.token.start,
      end: item.token.end,
      ids: item.ids.slice(),
    })));
    let semanticTokens = semanticMaskedTokens.filter((token) =>
      (token.entry.action || token.entry.lift || token.entry.landing || token.entry.sprayRainbow || token.entry.emit) &&
      !(token.entry.action === 'gray' &&
        /^黑白(?:的)?(?:小镇|世界|画面|照片|电视|电影|场景|城市|村庄|王国)/.test(text.slice(token.start))),
    );
    semanticTokens = semanticTokens.filter((token) => !(THINGS_DO.has(token.entry.action) && thingMoves(token.start)) &&
      !(token.entry.arrive && semanticTokens.some((item) => item.start < token.start && ACTIONS[item.entry.action]?.group === 'travel')));
    // 「小兔出来了」才是出场，「笑出来」不是
    semanticTokens = semanticTokens.filter((token) => !token.entry.afterName || roleTokens.some((item) => item.end === token.start));
    if (roleTokens.length === 0) {
      // 「树叶飘下来」：飘的是树叶，不是主角。「镜头拉远，看到整个小镇」：看到的是观众
      const afterCamera = rawCues.at(-1)?.clause === clauseIndex - 1;
      semanticTokens = semanticTokens.filter((token) =>
        !(['float', 'fly', 'appear', 'slide', 'roll'].includes(token.entry.action) && tokens.some((item) => item.entry.effects && !item.entry.action && item.end <= token.start)) &&
        !(afterCamera && token.entry.action === 'look'));
    }
    // 「小熊说我们快跑吧」：说的话是台词，后面不再当动作听
    const speech = semanticTokens.find((token) => /^(?:说|喊道|叫道|问道?|答道)$/.test(token.entry.word));
    if (speech) semanticTokens = semanticTokens.filter((token) => token.start <= speech.start);
    // 「小熊牵着小兔走」：两个一起走
    const along = roleWithIds.filter((item) =>
      /(?:牵着|带着?|领着?|陪着?|拉着|背着|抱着|驮着|载着|推着|拖着|拿着|举着|捧着|提着)\s*$/.test(text.slice(0, item.token.start)) &&
      semanticTokens.some((token) => token.start >= item.token.end && ACTIONS[token.entry.action]?.group === 'travel'));
    if (along.length > 0) semanticTokens = semanticTokens.filter((token) => !token.entry.touch && !token.entry.lift && !/着$/.test(token.entry.word));
    const firstSemantic = semanticTokens[0] || null;

    if (cuesHere.length > 0) {
      const beforeMentions = roleWithIds.filter((item) => !firstSemantic || item.token.start < firstSemantic.start);
      const targetCandidates = roleWithIds.filter((item) => item.token.start > cuesHere[0].index);
      for (const cue of cuesHere) {
        const afterCue = roleWithIds.find((item) => item.token.start >= cue.end || (item.token.start > cue.index && item.token.start >= cue.index));
        const target = afterCue || beforeMentions[0] || roleWithIds[0];
        const rawCue = { move: cue.move, pace: cue.pace, clause: clauseIndex, index: cue.index };
        if (cue.move === 'follow' && !target) rawCue.target = state.lastActor ?? mainActor;
        else if (target && target.ids[0] !== 'all') rawCue.target = target.ids[0];
        else if (target && target.ids[0] === 'all') rawCue.target = 'all';
        rawCues.push(rawCue);
      }
    }

    const textForAction = text;
    const foundNamed = roleWithIds.filter((item) => item.token.entry.nameId && item.token.entry.nameId !== 'all').map((item) => item.token.entry.nameId);
    if (foundNamed.length > 0) state.recent = Array.from(new Set(foundNamed));

    // 风把东西吹高 / 卷走：被带走的是宾语，不是“风”在动。
    const windVerb = /(吹跑|吹走|卷走|刮走|刮跑|吹倒|吹得|吹高|吹起|吹到|吹上|吹飞|飞走)/.exec(textForAction);
    const windAvailable = windPending || isWindClause || Boolean(windVerb && windVerb[1] !== '飞走');
    let windHandled = false;
    // 「小熊吹起了泡泡」：是小熊在吹，不是风
    const blower = windVerb?.[1].startsWith('吹') && !windPending && !isWindClause && !/被|把|将/.test(textForAction) && roleWithIds.some((item) => item.token.end <= windVerb.index && item.ids.some(isLiving));
    if (windAvailable && windVerb && negIndex < 0 && !blower) {
      const verb = windVerb[1];
      const targetAfter = roleWithIds.find((item) => item.token.start >= windVerb.index + verb.length && item.ids[0] !== 'all');
      const anyObject = roleWithIds.find((item) => item.ids[0] !== 'all');
      const target = targetAfter || roleWithIds.find((item) => /[把将]$/.test(textForAction.slice(0, item.token.start))) || anyObject;
      if (targetAfter ? SOMEONES_THING.test(textForAction.slice(targetAfter.token.end)) : thingMoves(windVerb.index)) {
        semanticTokens = semanticTokens.filter((token) => token.start < windVerb.index || token.start >= windVerb.index + verb.length); // 吹走的是小熊的围巾，不是小熊
      } else if (target) {
        const verbPart = textForAction.slice(windVerb.index, windVerb.index + verb.length + 8);
        const flyUp = /吹飞/.test(verb) || /吹高|吹起|吹到.*(?:天|空)|吹上.*(?:天|空)|吹得.*(?:高|飞)|飞高|飞上/.test(verbPart);
        const targetActor = target.ids[0];
        const action = flyUp ? 'fly' : 'exit';
        const beat = makeBeat(targetActor, action, {
          group: `wind:${clauseIndex}`,
          tokenStart: target.token.start,
          order: eventSerial++,
          to: flyUp ? 'up' : undefined,
          amount: /高/.test(textForAction) ? 'big' : 'medium',
          pace: paceOf(textForAction),
        });
        if (beat) rawBeats.push(beat);
        windHandled = true;
        if (windPending) windPending = false;
        if (verb !== '飞走' && !seenEffects.has('wind')) {
          seenEffects.add('wind');
          rawEffects.push({ type: 'wind', at: null, seconds: 1.4, _clause: clauseIndex, _tokenStart: windVerb.index });
        }
      }
    }
    if (windHandled && windVerb) {
      const windEnd = windVerb.index + windVerb[0].length;
      semanticTokens = semanticTokens.filter((token) => token.start < windVerb.index || token.start >= windEnd);
    }
    // “没电了/越来越慢”的赛车：用开车变慢来表达，别让它凭空瞬移。
    if (semanticTokens.length === 0 && cuesHere.length === 0 && /没电|越来越慢|越开越慢|慢下来/.test(textForAction)) {
      const subject = roleWithIds.find((item) => item.ids[0] !== 'all') || null;
      const actor = subject ? subject.ids[0] : state.lastActor ?? mainActor;
      const person = castById.get(actor);
      if (person && person.kind === 'vehicle' && !state.inferredDrive.has(actor)) {
        state.inferredDrive.add(actor);
        const beat = makeBeat(actor, 'drive', { group: `infer:${clauseIndex}`, tokenStart: 0, pace: 'slow', order: eventSerial++ });
        if (beat) rawBeats.push(beat);
        state.lastActor = actor;
      }
    }
    if (semanticTokens.length === 0) {
      openings.push({ who: roleWithIds[0], before: text.slice(0, roleWithIds[0]?.token.start), acts: false });
      if (roleWithIds.length > 0) {
        const first = roleWithIds[0];
        const named = Array.from(new Set(roleWithIds.flatMap((item) => item.ids)));
        state.group = named.length > 1 && !named.includes('all') && /和|跟|与|及|、/.test(textForAction) ? named : null;
        if (first.ids[0] === 'all') state.lastActor = 'all';
        else if (first.token.entry.two) state.lastActor = first.ids[first.ids.length - 1];
        else state.lastActor = first.ids[0];
        if (SOMEONES_THING.test(text.slice(roleTokens.at(-1).end))) state.thing = clause.part; // 「小熊的帽子，突然飞走了」
      } else if (windHandled) {
        const obj = roleWithIds.find((item) => item.ids[0] !== 'all');
        if (obj) state.lastActor = obj.ids[0] === 'all' ? 'all' : obj.ids[0];
      }
      return;
    }

    const leading = roleWithIds.filter((item) => item.token.start < firstSemantic.start && !(DOES_TO.has(firstSemantic.entry.action) && !firstSemantic.entry.byItself && /[把将]$/.test(text.slice(0, item.token.start))));
    openings.push({ who: leading[0], before: text.slice(0, leading[0]?.token.start ?? firstSemantic.start), acts: true, waits: /等/.test(text.slice(0, firstSemantic.start)) });
    const allowMulti = leading.some((item, index) => item.token.entry.two || leading[index - 1]?.token.end === item.token.start) || (/和|跟(?!着|在)|与|及|、/.test(textForAction) && !/跟[^，。]{1,8}(?:说|讲|道歉|打招呼|挥手|招手)/.test(textForAction));
    // “把冰淇淋举起来”“冰淇淋被嘟嘟举起来”：被举的东西是宾语，不是做动作的人。
    const planLift = (token) => {
      const before = roleWithIds.filter((item) => item.token.end <= token.start && !item.ids.includes('all'));
      const after = roleWithIds.filter((item) => item.token.start >= token.end && !item.ids.includes('all'));
      const object =
        before.find((item) => /(?:把|将)\s*$/.test(textForAction.slice(Math.max(0, item.token.start - 4), item.token.start))) ||
        before.find((item) => /^被/.test(textForAction.slice(item.token.end, token.start))) ||
        after[0] ||
        null;
      const actorCandidates = object ? before.filter((item) => item !== object) : before;
      let actors = [];
      if (actorCandidates.length > 0) {
        const firstActor = actorCandidates[0];
        if (firstActor.ids.includes('all')) actors = ['all'];
        else if (allowMulti) actors = Array.from(new Set(actorCandidates.flatMap((item) => item.ids)));
        else actors = [firstActor.ids[0]];
      }
      return { object, actors };
    };
    const carried = state.group ?? [state.lastActor ?? mainActor];
    let clauseActors = [];
    const liftActors = firstSemantic.entry.lift ? planLift(firstSemantic).actors : [];
    if (liftActors.length > 0) {
      clauseActors = liftActors;
    } else if (firstSemantic.entry.lift && leading.length === 0) {
      clauseActors = textForAction.includes('一起') ? ['all'] : carried;
    } else if (firstSemantic.entry.emit) {
      const appearingThing = roleWithIds.find((item) => item.token.start > firstSemantic.start && item.ids[0] !== 'all');
      if (!appearingThing && leading.length > 0) {
        if (leading[0].ids.includes('all')) clauseActors = ['all'];
        else if (allowMulti) clauseActors = Array.from(new Set(leading.flatMap((item) => item.ids)));
        else clauseActors = [leading[0].ids[0]];
      } else {
        clauseActors = [];
      }
    } else if (leading.length > 0) {
      const first = leading[0];
      if (first.ids.includes('all')) clauseActors = ['all'];
      else if (allowMulti) clauseActors = Array.from(new Set(leading.flatMap((item) => item.ids)));
      else clauseActors = [first.ids[0]];
    } else if (firstSemantic.entry.action === 'cheer' || firstSemantic.entry.sprayRainbow) {
      clauseActors = textForAction.includes('加油') || textForAction.includes('大家') ? ['all'] : carried;
      if (textForAction.includes('大家')) clauseActors = ['all'];
    } else {
      clauseActors = textForAction.includes('一起') ? ['all'] : carried;
    }
    if (clauseActors.length === 0) clauseActors = carried;
    if (along.length > 0 && !clauseActors.includes('all')) clauseActors = Array.from(new Set([...clauseActors, ...along.flatMap((item) => item.ids)]));
    const info = ({ action }) => ACTIONS[action] ?? {};
    /** 剧本上照写孩子的原词，紧跟着的名字和方向一起带上：「抱住小兔」「往左看」 */
    const sayOf = ({ entry, start, end }) => {
      if (!entry.say || entry.say !== entry.word) return entry.say;
      const looking = entry.action === 'look';
      const from = looking ? /(?:往|向|朝)[左右上下前后]边?$/.exec(text.slice(0, start))?.index ?? start : start;
      const held = entry.touch && roleTokens.find((item) => item.end <= start && /[把将]$/.test(text.slice(0, item.start)));
      if (held) return coerceSay(`${{ 抱: '抱住', 拉: '拉住' }[entry.word] ?? entry.word.replace(/起来$/, '起')}${text.slice(held.start, held.end)}`) || entry.word; // 「把小兔抱在怀里」→「抱住小兔」
      const near = looking || entry.action === 'lean' || entry.action === 'run' ? roleTokens.find((item) => item.start === end || (item.start === end + 1 && text[end] === '了')) : null;
      const name = near && (looking || entry.touch || entry.toss || entry.action === 'run' || near.end >= text.length - 1) ? near : null; // 「拿出胖橘打翻水杯的照片」：拿出的不是胖橘
      let to = name ? name.end + (text.startsWith('的手', name.end) ? 2 : 0) : end + (looking ? /^(?:左边|右边|上面|下面|前面|后面|远处|四周|天空|天上)?/.exec(text.slice(end))[0].length : 0);
      if (NEEDS_OBJECT.has(entry.word) && (!name || entry.word.endsWith('给'))) to = objectEnd(name ? name.end : end) || to;
      const say = coerceSay(text.slice(from, to)) || coerceSay(text.slice(from, to).replace('了', '')) || entry.word;
      return ONE_WORD[say] ?? (info(entry).group === 'travel' && NEEDS_OBJECT.has(say) ? undefined : say);
    };

    const clauseBeats = [];
    let lastEffectiveActor = null;
    const chooseLivingFallback = (token) => {
      const mentionedLiving = roleWithIds
        .filter((item) => item.token.end <= token.start && item.ids.some(isLiving))
        .sort((a, b) => b.token.end - a.token.end)[0];
      if (mentionedLiving) return mentionedLiving.ids.find(isLiving);
      const nearbyLiving = roleWithIds
        .map((item) => ({ item, distance: Math.min(Math.abs(item.token.start - token.start), Math.abs(item.token.end - token.end)) }))
        .filter(({ item }) => item.ids.some(isLiving))
        .sort((a, b) => a.distance - b.distance)[0];
      if (nearbyLiving) return nearbyLiving.item.ids.find(isLiving);
      if (isLiving(state.lastAlive)) return state.lastAlive;
      return firstLiving();
    };
    for (const token of semanticTokens) {
      const entry = token.entry;
      const groupKey = clause.simGroup ? `sim:${clause.simGroup}` : `seq:${clauseIndex}:${token.start}`;
      const heardPace = paceOf(textForAction);
      const heardAmount = amountOf(textForAction);
      const baseOptions = {
        pace: heardPace === 'normal' ? entry.pace : heardPace,
        amount: heardAmount === 'medium' ? entry.amount : heardAmount,
        group: groupKey,
        tokenStart: token.start,
        order: eventSerial++,
      };
      if (entry.lift) {
        const { object } = planLift(token);
        if (object) {
          const beat = makeBeat(object.ids[0], 'float', baseOptions);
          if (beat) clauseBeats.push(beat);
        } else if (objectEnd(token.end)) { // 「举起话筒」：画面里没有单独的话筒，就演举手
          for (const actor of clauseActors) {
            const beat = makeBeat(isLiving(actor) || actor === 'all' ? actor : chooseLivingFallback(token), 'wave', { ...baseOptions, say: sayOf({ ...token, entry: { ...entry, say: entry.word } }) });
            if (beat) clauseBeats.push(Object.assign(beat, { _word: entry.word }));
          }
        }
        continue;
      }
      if (entry.sprayRainbow) {
        const sprayActor = clauseActors[0] || state.lastActor || mainActor;
        const beat = makeBeat(sprayActor, 'sneeze', baseOptions);
        if (beat) {
          clauseBeats.push(beat);
          const rainbowThing = cast.find((item) =>
            (item.id === 'rainbow' || item.name === '彩虹' || (item.aliases || []).includes('彩虹')) &&
            item.kind === 'thing',
          );
          if (rainbowThing) {
            const appears = makeBeat(rainbowThing.id, 'appear', { ...baseOptions, order: eventSerial++ });
            if (appears) clauseBeats.push(appears);
          }
        }
        if (!seenEffects.has('rainbow')) {
          seenEffects.add('rainbow');
          rawEffects.push({ type: 'rainbow', at: null, seconds: 1.8, _clause: clauseIndex, _tokenStart: token.start, _sprayed: true });
        }
        continue;
      }
      let actors = clauseActors;
      // 「小熊看着小兔笑了」：看着别人时笑、难过的，还是自己
      const handed = roleWithIds.filter((item) => item.token.end <= token.start && HANDS_OVER.test(text.slice(0, item.token.start))).at(-1);
      if (handed && !(/[看望]着了?$/.test(text.slice(0, handed.token.start)) && ['laugh', 'cheer', 'sad', 'nod'].includes(entry.action))) actors = handed.ids;
      if (entry.emit) {
        const after = roleWithIds.find((item) => item.token.start > token.start && item.ids[0] !== 'all');
        if (after) actors = [after.ids[0]];
      }
      // 「大门打开了」说的就是门自己；别的只有活的能做，轮到离得最近的活角色
      const itself = entry.byItself && leading.length > 0 && !leading.some((item) => item.ids.some(isLiving));
      if (ONLY_LIVING_CAN.has(entry.action) && !itself) {
        const fallback = chooseLivingFallback(token);
        actors = Array.from(new Set(actors.map((actor) => (isLiving(actor) || actor === 'all' ? actor : fallback))));
      }
      for (const actor of actors) {
        const action = entry.landing ? 'fly' : entry.action;
        if (!action) continue;
        const afterRoles = roleWithIds.filter((item) =>
          item.token.start > token.start && item.ids[0] !== 'all' && !actors.includes(item.ids[0]) &&
          !(entry.emit && item.ids[0] === actor) && !/比\s*$/.test(textForAction.slice(0, item.token.start)),
        );
        let targetMention = afterRoles[0] || null;
        if (!targetMention) {
          // 目标也可以放在动词前：“朝蓝蓝跑”“向阿轮开过去”“追着红花”。
          targetMention = roleWithIds.find((item) => {
            if (item.token.start >= token.start || item.ids[0] === 'all' || actors.includes(item.ids[0])) return false;
            return /(?:朝|向|往|追|跟着|跟在|找|给|把|将|扑向|躲到|奔向|冲向|飞到|跑到|开到|走到|爬到|来到|去到|接近|绕到)\s*$/.test(
              textForAction.slice(0, item.token.start),
            );
          }) || null;
        }
        const options = { ...baseOptions, say: sayOf(token) };
        const info = ACTIONS[action];
        if (entry.touch && actor !== 'all') {
          // 挨着对方才抱得到、拍得到：先走过去；上一步已经走到了就不再走
          const it = roleWithIds.find((item) => item.token.entry.pronoun && item.token.start >= token.end);
          const target = targetMention?.ids[0] ?? (it && state.recent.find((id) => id !== actor));
          const arrived = [...rawBeats, ...clauseBeats].filter((beat) => beat.actor === actor && ACTIONS[beat.action].group === 'travel').at(-1)?.to === target;
          const walk = target && !arrived && makeBeat(actor, castById.get(actor)?.kind === 'flyer' ? 'fly' : 'walk', { ...baseOptions, pace: 'normal', amount: 'medium', to: target, seconds: 1.2, group: `near:${clauseIndex}:${token.start}` });
          if (walk) clauseBeats.push(walk);
        }
        if (entry.landing) {
          options.to = 'home';
        } else if (info.group === 'travel') {
          if (action === 'enter' || action === 'exit') {
            const fromDir = findDirectionFrom(textForAction);
            if (action === 'enter' && fromDir) {
              options.from = fromDir;
              delete options.say;
            }
            if (action === 'exit' && fromDir && fromDir !== 'down') options.to = `out-${fromDir}`;
          }
          if (targetMention) {
            options.to = targetMention.ids[0];
            if (!options.say?.includes(textForAction.slice(targetMention.token.start, targetMention.token.end))) delete options.say; // 去谁身边比怎么去要紧
          } else {
            const dir = entry.to || (!entry.aimless && travelTargetFromText(textForAction));
            if (dir) options.to = dir;
            if (dir && entry.arrive) delete options.say;
            else if (action === 'fly' && /飞起来|飞起|飞上|空中/.test(textForAction)) options.to = 'up';
          }
        }
        if (action === 'vanish' && !entry.say) {
          options.to = travelTargetFromText(textForAction) || (/左/.test(textForAction) ? 'out-left' : 'out-right');
        }
        // “跑出去”“飞走”已经带着离场方向；不要再叠一个一模一样的 exit。
        if (action === 'exit' && clauseBeats.some((prior) =>
          prior.actor === actor && ['run', 'walk', 'drive', 'fly', 'swim', 'roll'].includes(prior.action) &&
          typeof prior.to === 'string' && prior.to.startsWith('out-'),
        )) continue;
        const mine = [...rawBeats, ...clauseBeats].filter((item) => item.actor === actor).at(-1);
        if (mine?._midair && options.to === 'home') continue; // 「再落下来」：跳的后一半就是落下来
        const beat = makeBeat(actor, entry.still && !options.to ? entry.still : action, options);
        if (beat?.action === 'hold' && mine?.action === 'jump' && /半空|空中/.test(textForAction)) Object.assign(beat, { say: HANGING, _midair: true });
        const before = clauseBeats.at(-1);
        // 「追着皮球跑」：已经说了往哪去，后面光秃秃的一个「跑」不再演一遍
        if (beat && !beat.to && !beat.say && info.group === 'travel' && before?.actor === actor && before.to && ACTIONS[before.action].group === 'travel') continue;
        if (beat) {
          beat._word = entry.word;
          if (beat.action === 'hold' && /停|定格|刹住|刹车|站住|不动|别(?:让.{0,8})?动|不要(?:让.{0,8})?动/.test(textForAction)) {
            beat._explicitStop = true;
          }
          clauseBeats.push(beat);
          if (actors !== handed?.ids || leading.length === 0) lastEffectiveActor = actor; // 「小熊看着小兔转圈，也转起来」：接着说的还是小熊
          // 哭、流泪时补一点眼泪；同一个角色同一段话只补一次。
          if (beat.action === 'sad' && /哭|泪/.test(original) && !autoDropsActors.has(actor) && !seenEffects.has('drops')) {
            autoDropsActors.add(actor);
            rawEffects.push({
              type: 'drops', at: actor, seconds: 1.4, _clause: clauseIndex, _tokenStart: token.start, _forceAt: actor, _autoDrops: true,
            });
          }
        }
        // 「把皮球扔出去」「踢皮球」：脚一踢，球飞起来
        if (entry.toss) {
          const thing = roleWithIds.find((item) => castById.get(item.ids[0])?.kind === 'thing' && !actors.includes(item.ids[0]));
          const catcher = roleWithIds.find((item) => item !== thing && item.token.start > token.start && item.ids[0] !== 'all' && !actors.includes(item.ids[0]));
          const flight = thing && makeBeat(thing.ids[0], 'fly', { group: `toss:${clauseIndex}:${token.start}`, tokenStart: token.start, order: eventSerial++, to: catcher?.ids[0] ?? travelTargetFromText(textForAction) ?? 'up' });
          if (flight) clauseBeats.push(flight);
        }
        // “吃掉/吸走颜色”之后，被吃掉了颜色的东西自动褪成灰色。
        if (entry.action === 'eat' && /颜色|色彩|彩色/.test(textForAction)) {
          const objectAfter = roleWithIds.find((item) =>
            item.token.start > token.start && item.ids[0] !== 'all' && !actors.includes(item.ids[0]),
          );
          const object = objectAfter || roleWithIds
            .filter((item) => item.token.end <= token.start && item.ids[0] !== 'all' && !actors.includes(item.ids[0]))
            .sort((a, b) => b.token.end - a.token.end)[0];
          const objectNames = object ? [castById.get(object.ids[0])?.name, ...(castById.get(object.ids[0])?.aliases || [])].filter(Boolean) : [];
          const laterExplicitGray = clauses.slice(clauseIndex + 1).some((next) =>
            /灰|黑白/.test(next.text) && objectNames.some((name) => next.text.includes(name)),
          );
          if (object && !laterExplicitGray && object.ids[0] !== 'all') {
            const grayBeat = makeBeat(object.ids[0], 'gray', {
              group: `auto-gray:${clauseIndex}:${token.start}`,
              tokenStart: token.start,
              order: eventSerial++,
              pace: 'normal',
              amount: 'medium',
            });
            if (grayBeat) clauseBeats.push(grayBeat);
          }
        }
      }
    }

    // 次数、秒数跟着最近的前一个动词，支持“跳 3 次”“用 2 秒开到右边”“飞了三圈”。
    const timesRegex = /(\d+|[零一二两三四五六七八九十]+)\s*(?:次|下|回|遍|圈)/g;
    for (const match of textForAction.matchAll(timesRegex)) {
      const count = numberOf(match[1]);
      if (!Number.isFinite(count)) continue;
      let target = null;
      for (const beat of clauseBeats) if (beat._tokenStart <= match.index) target = beat;
      if (!target) target = clauseBeats[0];
      if (target) {
        target.times = clamp(Math.round(count), 1, 6);
        target._timesExplicit = true;
      }
    }
    const secondsRegex = /(?:用|花|要|花了|用了)?\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十]+)\s*秒/g;
    for (const match of textForAction.matchAll(secondsRegex)) {
      const value = numberOf(match[1]);
      if (!Number.isFinite(value) || value <= 0) continue;
      let target = null;
      for (const beat of clauseBeats) if (beat._tokenStart <= match.index) target = beat;
      if (!target) target = clauseBeats[0];
      if (target) {
        target.seconds = Math.max(0.3, round2(value));
        target._explicit = true;
      }
      break;
    }
    // 同一串“跳跳跳/加油加油”合并成一个动作并累计次数。
    for (const beat of clauseBeats) {
      const previous = rawBeats[rawBeats.length - 1];
      const canMerge = previous && previous._clause === clauseIndex && (!clause.simGroup || previous._group === beat._group) &&
        !(previous.say && beat.say && previous.say !== beat.say) && previous.actor === beat.actor && previous.action === beat.action && previous.to === beat.to && previous.from === beat.from &&
        previous._explicit === beat._explicit && previous.seconds === beat.seconds;
      if (canMerge) {
        // 「跳跳跳」是跳三下；「伤心地哭了」还是哭一回
        if (previous._word === beat._word) previous._reps = (previous._reps || 1) + 1;
        if (!previous._timesExplicit) previous.times = clamp(previous._reps, 1, 6);
        previous.amount = beat.amount;
        previous._order = previous._order ?? beat._order;
      } else {
        beat._reps = 1;
        beat._clause = clauseIndex;
        rawBeats.push(beat);
      }
    }
    state.group = clauseActors.length > 1 ? clauseActors : null;
    if (lastEffectiveActor) {
      state.lastActor = lastEffectiveActor;
      if (isLiving(lastEffectiveActor)) state.lastAlive = lastEffectiveActor;
    } else if (clauseActors[0]) {
      state.lastActor = clauseActors[0] === 'all' ? 'all' : clauseActors[clauseActors.length - 1];
      if (isLiving(state.lastActor)) state.lastAlive = state.lastActor;
    }
  };

  clauses.forEach((clause, index) => emitClause(clause, index));

  // 效果归属：谁身上、谁弄出来的就挂谁；风、天气和没有主人的背景效果不硬塞给角色。
  for (const effect of rawEffects) {
    if (!Number.isFinite(effect._clause)) continue;
    if (effect._forceAt) {
      effect.at = effect._forceAt;
      continue;
    }
    if (effect.type === 'wind') {
      effect.at = null;
      continue;
    }
    const clauseText = clauses[effect._clause]?.text || '';
    const roles = clauseRoles.get(effect._clause) || [];
    const tokenStart = Number.isFinite(effect._tokenStart) ? effect._tokenStart : -1;
    const roleAt = roles.find((item) => item.start <= tokenStart && item.end > tokenStart);
    const isRainbowModifier = effect.type === 'rainbow' && tokenStart >= 0 &&
      /^彩虹(?:喷嚏|鼻子|鼻|口气|嘴巴|气体)/.test(clauseText.slice(tokenStart));
    const isRainbowSpray = effect.type === 'rainbow' && (effect._sprayed || roleAt?.ids.includes('rainbow'));
    if (isRainbowSpray) {
      const performer = roles
        .filter((item) => item.start < tokenStart && item.ids.some(isLiving))
        .sort((a, b) => b.end - a.end)[0];
      effect.at = performer?.ids.find(isLiving) || state.lastAlive || firstLiving();
      continue;
    }
    if (isRainbowModifier) {
      const performer = roles
        .filter((item) => item.end <= tokenStart && item.ids.some(isLiving))
        .sort((a, b) => b.end - a.end)[0] || roles.find((item) => item.ids.some(isLiving));
      effect.at = performer?.ids.find(isLiving) || state.lastAlive || firstLiving();
      continue;
    }
    if (roleAt) {
      effect.at = roleAt.ids[0] || null;
      continue;
    }
    const before = roles
      .filter((item) => item.end <= tokenStart)
      .sort((a, b) => b.end - a.end)[0];
    const after = roles
      .filter((item) => item.start >= tokenStart)
      .sort((a, b) => a.start - b.start)[0];
    const distance = (item) => item
      ? Math.min(Math.abs(item.start - tokenStart), Math.abs(item.end - tokenStart))
      : Infinity;
    const nearest = distance(before) <= distance(after) ? before : after;
    effect.at = nearest?.ids[0] || null;
  }

  const named = Array.from(clauseRoles.values()).flatMap((roles) => roles.flatMap((role) => role.ids));
  return {
    beats: rawBeats,
    cues: rawCues,
    effects: rawEffects,
    mood: moodSeen ? mood : null,
    transition: hearTransition(idea),
    named: Array.from(new Set(named)),
    subject: state.lastActor,
    openings,
  };
}

/** 动词前面写的是「高兴得」「第二天」「把它」这样的话，不是别的什么人或东西 */
const NO_SUBJECT = /^(?:(?:[^，,。]{0,8}[地得])|(?:[一第][一二三四五六七八九十]?[天次步口声下会]儿?|一步一步|一天天|有一天|早上|晚上|夜里|这时|这天|从此|原来|每天|正在|正|就|也|还|都|又|才|再|便|却|刚刚|很快|是|赶快|赶紧|连忙|急忙|慢慢|轻轻|紧紧|高高|用力|使劲|悄悄|偷偷|不停|一直|终于|突然|忽然|一不小心|不小心|忍不住|想|要|能|会|来|去|自己)|(?:[把将给对向朝往从在到沿着用跟和][^，,。]{0,14}))*$/;

/**
 * 从书里的原文挑最多三个能演的动作，说得清是谁做的才要：画面外的人、角色的帽子和气球做的，不算到角色头上。
 * 「看见一片蓝蓝的大海」这种演不完整的、台词、一出场就离开画面的也不要。
 */
export function storyActions(text, cast) {
  const { beats, openings } = hear(String(text ?? '').replace(TOLD, '。'), cast);
  let known = false; // 眼下说的是不是画面里的角色
  const sure = openings.map(({ who, before, acts, waits }) => {
    const plain = NO_SUBJECT.test(before.trim());
    if (who && !who.token.entry.pronoun) known = plain;
    else if (!plain && (who || acts)) known = false;
    return known && !waits; // 「小杰等它上学」：还没发生
  });
  const done = new Set();
  let found = beats.filter((beat) => {
    const key = `${beat.actor} ${beat.action} ${beat.say ?? ''}`;
    const leaves = beat.action === 'exit' || beat.to?.startsWith('out-');
    if (!sure[beat._clause] || done.has(key) || leaves || beat._group?.startsWith('near:') || NEEDS_OBJECT.has(beat.say?.replace(/[去来]$/, ''))) return false;
    return done.add(key);
  });
  for (const dull of ['talk', 'look']) if (found.length > 3) found = found.filter((beat) => beat.action !== dull);
  return found.slice(0, 3);
}

/** 听到的内容排上时间；一个动作都没听到时，至少让主角晃一下。 */
function arrange(heard, cast, seconds) {
  const { beats: rawBeats, cues: rawCues, effects: rawEffects } = heard;
  const mainActor = cast.length > 0 ? cast[0].id : 'all';
  // “橘橘不要动，只要镜头推近”：镜头里只有这一位主角，推近自然落在它身上。
  const soleActor = rawBeats.length > 0 && new Set(rawBeats.map((beat) => beat.actor)).size === 1 && rawBeats[0].actor !== 'all'
    ? rawBeats[0].actor
    : null;
  if (soleActor) {
    for (const cue of rawCues) if (cue.move === 'push' && !cue.target) cue.target = soleActor;
  }
  // 兜底：没有角色动作时至少让主角晃一下；整句都没听懂时再推近镜头。
  const hadNothingBeforeFallback = rawBeats.length === 0 && rawCues.length === 0 && rawEffects.length === 0;
  if (rawBeats.length === 0) {
    rawBeats.push({ actor: mainActor, action: 'sway', seconds: ACTIONS.sway.seconds, times: 1, amount: 'medium', pace: 'normal', _group: 'fallback', _order: 0 });
  }
  if (hadNothingBeforeFallback) {
    rawCues.push({ move: 'push', target: mainActor, pace: 'slow', index: 0, extra: true });
  }
  // 孩子没提镜头时，本地导演也补一个不抢戏的镜头（记上 extra）：单人跟主角，多人或全体只轻推画面。
  if (rawCues.length === 0 && rawEffects.some((effect) => ['fireworks', 'lightning', 'rainbow'].includes(effect.type) && !effect._sprayed)) {
    rawCues.push({ move: 'pull', pace: 'normal', amount: 'small', index: 0, extra: true }); // 天上有好看的：退后一点，别把它推出画面
  } else if (rawCues.length === 0) {
    const actors = Array.from(new Set(rawBeats.map((beat) => beat.actor)));
    if (actors.length === 1 && actors[0] !== 'all') {
      rawCues.push({ move: 'push', target: actors[0], pace: 'normal', index: 0, extra: true });
    } else {
      rawCues.push({ move: 'push', pace: 'normal', amount: 'small', index: 0, extra: true });
    }
  }
  return rhythmAndFinish({ rawBeats, rawCues, rawEffects, total: round2(seconds), mood: heard.mood || 'sunny', cast });
}

function rhythmAndFinish({ rawBeats, rawCues, rawEffects, total, mood, cast }) {
  const groups = [];
  const byGroup = new Map();
  for (const beat of rawBeats.slice().sort((a, b) => a._order - b._order)) {
    let group = byGroup.get(beat._group);
    if (!group) {
      group = { key: beat._group, beats: [], explicit: false, native: 0, frozen: false };
      byGroup.set(beat._group, group);
      groups.push(group);
    }
    group.beats.push(beat);
    if (beat._explicit) group.explicit = true;
    if (beat.action === 'hold' || beat.action === 'startle') group.frozen = true;
    group.native = Math.max(group.native, beat.seconds);
  }
  // 一段最多 10 个动作：人多动作多时，同一拍里按人轮着留，每个人都有得演
  let room = 10;
  for (const group of groups) {
    const seen = new Map();
    const turn = (beat) => seen.set(beat.actor, (seen.get(beat.actor) ?? 0) + 1).get(beat.actor);
    group.beats = group.beats.map((beat) => [turn(beat), beat]).sort((a, b) => a[0] - b[0]).slice(0, room).map(([, beat]) => beat);
    room -= group.beats.length;
  }
  while (groups.length > 1 && groups.at(-1).beats.length === 0) groups.pop();
  const safeTotal = Math.max(3, Number.isFinite(total) ? total : 5);
  let gap = 0.15;
  let startAt = 0.4;
  const minEnd = safeTotal * 0.78;
  const maxEnd = safeTotal * 0.97;
  const targetEnd = safeTotal * 0.86;
  for (const group of groups) group.duration = group.native;
  const durationSum = () => groups.reduce((sum, group) => sum + group.duration, 0);
  const layoutEnd = () => startAt + durationSum() + gap * Math.max(0, groups.length - 1);
  let end = layoutEnd();

  if (end < minEnd) {
    // 先只把自然长度不足的弹性动作放长，最多 1.35 倍；显式秒数、hold、startle 不放长。
    const stretchable = groups.filter((group) => !group.explicit && !group.frozen);
    const stretchNative = stretchable.reduce((sum, group) => sum + group.native, 0);
    if (stretchNative > 0) {
      const factor = Math.min(1.35, Math.max(1, 1 + (targetEnd - end) / stretchNative));
      for (const group of stretchable) group.duration = round2(Math.max(0.3, group.native * factor));
      end = layoutEnd();
    }

    const last = groups[groups.length - 1];
    if (end < minEnd && last.beats.every((beat) => beat.action === 'hold' && beat._explicitStop && !beat._midair)) {
      // “定格/停下来”是孩子明确要求的收尾，不往它后面接动作，把这口气留到最后。
      last.duration = round2(last.duration + Math.max(0, targetEnd - end));
      end = layoutEnd();
    }
  } else if (end > maxEnd) {
    // 太长时按比例缩短；用户写明的秒数尽量保留，先缩弹性动作，实在放不下才一起缩。
    const shrinkAt = (start, useGap, available, groupsToShrink, floor = 0.3) => {
      const totalNative = groupsToShrink.reduce((sum, group) => sum + group.native, 0);
      if (totalNative <= 0) return;
      let scale = available / totalNative;
      if (floor > 0) {
        const minimum = groupsToShrink.reduce((sum, group) => sum + Math.min(floor, group.native), 0);
        if (minimum > available) scale = available / minimum;
      }
      for (const group of groupsToShrink) group.duration = round2(Math.max(Math.min(floor, group.native), group.native * scale));
      startAt = start;
      gap = useGap;
    };
    const explicitGroups = groups.filter((group) => group.explicit);
    const flexGroups = groups.filter((group) => !group.explicit);
    const explicitSum = explicitGroups.reduce((sum, group) => sum + group.native, 0);
    let solved = false;
    if (explicitGroups.length > 0 && explicitGroups.length < groups.length) {
      const normalAvailable = targetEnd - startAt - gap * (groups.length - 1) - explicitSum;
      const flexMinimum = flexGroups.reduce((sum, group) => sum + Math.min(0.3, group.native), 0);
      if (normalAvailable >= flexMinimum) {
        shrinkAt(startAt, gap, normalAvailable, flexGroups);
        solved = true;
      } else {
        const earlyStart = 0.05;
        const earlyGap = 0.1;
        const earlyAvailable = maxEnd - 0.02 - earlyStart - earlyGap * (groups.length - 1) - explicitSum;
        if (earlyAvailable >= flexMinimum) {
          shrinkAt(earlyStart, earlyGap, earlyAvailable, flexGroups);
          solved = true;
        }
      }
    }
    if (!solved) {
      const available = targetEnd - 0.4 - 0.15 * (groups.length - 1);
      shrinkAt(0.4, 0.15, available, groups);
      if (groups.reduce((sum, group) => sum + group.duration, 0) + 0.4 + 0.15 * (groups.length - 1) > maxEnd) {
        const earlyGap = 0.1;
        const earlyStart = 0.05;
        const availableEarly = maxEnd - 0.02 - earlyStart - earlyGap * (groups.length - 1);
        shrinkAt(earlyStart, earlyGap, availableEarly, groups);
      }
    }
    end = layoutEnd();
    if (end > maxEnd) {
      // 极端数量下光缩时长仍放不下：先压间隔到允许的最小值，再移去最早的起始余量。
      gap = 0.1;
      startAt = Math.max(0.05, startAt - Math.max(0, end - maxEnd));
      end = layoutEnd();
    }
    while (end > safeTotal - 0.05 && groups.length > 1) {
      groups.pop();
      end = layoutEnd();
    }
  }

  // 第一个动作从 0.4 秒起，每组之间留 0.15 秒呼吸；同组的角色同起同停。
  let cursor = startAt;
  const beats = [];
  const byClause = new Map();
  for (const group of groups) {
    const duration = Math.max(0.3, round2(group.duration));
    for (const beat of group.beats) {
      const { _group, _tokenStart, _explicit, _explicitStop, _order, _reps, _timesExplicit, _clause, _word, _midair, ...clean } = beat;
      clean.start = round2(cursor);
      clean.seconds = duration;
      const jump = _midair && beats.filter((item) => item.actor === clean.actor && item.action === 'jump').at(-1);
      if (jump) {
        clean.start = round2(jump.start + (jump.seconds * (jump.times - 0.5)) / jump.times);
        jump.seconds = round2(cursor + duration - jump.start);
      }
      beats.push(clean);
      byClause.set(_clause, (byClause.get(_clause) || []).concat({ token: _tokenStart, beat: clean }));
    }
    cursor = round2(cursor + duration + gap);
  }
  return {
    beats: addTail(beats, safeTotal, cast),
    camera: timeCamera(rawCues, safeTotal, byClause),
    effects: timeEffects(rawEffects, safeTotal, byClause),
    mood,
  };
}

/** 一个镜头：慢慢的和跟拍铺满整段，别的走到六成就停住；两个镜头在第二个动作开始时换。 */
export function timeCamera(cues, total, byClause = new Map()) {
  const [first, second] = cues;
  const shape = (cue, start, end) => ({
    move: cue.move,
    ...(cue.target ? { target: cue.target } : {}),
    start: round2(start),
    seconds: round2(end - start),
    amount: cue.amount || 'medium',
    pace: cue.pace || 'normal',
    ...(cue.extra ? { extra: true } : {}),
  });
  if (!first) return [];
  if (!second) return [shape(first, 0, first.pace === 'slow' || first.move === 'follow' ? total : total * 0.6)];
  const turn = clamp(byClause.get(second.clause)?.[0].beat.start ?? total / 2, total * 0.3, total * 0.7);
  return [shape(first, 0, turn - 0.1), shape(second, turn, total)];
}

const ALL_ALONG = new Set(['rain', 'snow', 'stars', 'fireflies']);

/** 效果和同一句里的动作一起开始；喷嚏里喷出来的等喷到一半；下雨下雪从头到尾都在。 */
function timeEffects(effects, total, byClause) {
  return effects.slice(0, 3).map(({ type, seconds, at, _clause, _tokenStart }) => {
    const here = byClause.get(_clause) ?? byClause.get(_clause - 1) ?? [];
    const own = (here.filter((item) => item.token <= _tokenStart).pop() ?? here[0])?.beat;
    let start = 0.3;
    let length = ALL_ALONG.has(type) ? total : seconds;
    if (own && !ALL_ALONG.has(type)) {
      start = own.action === 'sneeze' ? own.start + own.seconds * 0.55 : own.start;
      length = Math.max(seconds, own.seconds);
    }
    start = round2(Math.min(start, total - 0.6));
    return { type, start, seconds: round2(Math.min(length, total - start - 0.05)), ...(at ? { at } : {}) };
  });
}

const TAIL_AFTER = { jump: 'bounce', sneeze: 'shake', drive: 'bounce', fly: 'float' };

/**
 * 动作演完了这一段还没完：让刚才的主角再做一两个小动作收尾，画面不会突然定住。
 * 补的动作带 extra: true：不是孩子说的，改一处时先拿掉，改完再重新补。
 */
export function addTail(beats, seconds, cast) {
  const out = beats.slice();
  const endOf = (beat) => beat.start + beat.seconds;
  const latest = () => out.reduce((a, b) => (endOf(b) > endOf(a) ? b : a));
  const living = cast.filter((item) => item.kind !== 'thing' && item.kind !== 'place').map((item) => item.id);
  const who = (actions) => out.filter((beat) => actions.includes(beat.action)).flatMap((beat) => (beat.actor === 'all' ? living : [beat.actor]));
  // 离场的不再叫回来；变小、变灰、睡着、摔倒的保持那个样子。
  const busy = new Set(who(['exit', 'vanish', 'shrink', 'gray', 'sleep', 'fall']));
  const performer = latest().actor;
  const star = living.includes(performer) ? performer : living[0];
  const actor = star && !busy.has(star) ? star : living.find((id) => !busy.has(id));
  for (let count = 0; count < 2 && out.length < 10 && endOf(latest()) < seconds * 0.78; count += 1) {
    const last = latest();
    const start = round2(endOf(last) + 0.15);
    if (!actor) {
      last.seconds = round2(seconds * 0.86 - last.start);
      break;
    }
    out.push({
      actor,
      action: actor !== star || last.action === 'sway' ? 'look' : TAIL_AFTER[last.action] || 'sway',
      start,
      seconds: round2(clamp(seconds * 0.86 - start, 0.3, seconds * 0.4)),
      times: 1,
      amount: 'small',
      pace: 'normal',
      extra: true,
    });
  }
  return out;
}

/** 收拾这一段的角色表：编号不对、重复的不要，名字和别名去掉多余空白。 */
export function castOf(raw) {
  const cast = [];
  if (Array.isArray(raw.cast)) {
    for (const item of raw.cast.slice(0, 8)) {
      if (!isPlainObject(item)) continue;
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!ID_RE.test(id) || id === 'all' || cast.some((entry) => entry.id === id)) continue;
      const name = cleanLine(item.name, 16) || id;
      const kind = typeof item.kind === 'string' && hasOwn(CAST_KINDS, item.kind) ? item.kind : 'thing';
      const aliases = [];
      if (Array.isArray(item.aliases)) {
        for (const alias of item.aliases.slice(0, 16)) {
          const text = cleanLine(alias, 24);
          if (text && !aliases.includes(text) && aliases.length < 8) aliases.push(text);
        }
      }
      cast.push({ id, name, kind, aliases });
    }
  }
  return cast;
}

function prepareSegmentForDirector(segment, options = {}) {
  const raw = isPlainObject(segment) ? segment : {};
  const cast = castOf(raw);
  let seconds = toNumber(options.seconds);
  if (!Number.isFinite(seconds)) seconds = toNumber(raw.approxSec);
  if (!Number.isFinite(seconds)) seconds = 5;
  seconds = round2(clamp(seconds, 3, 10));
  let order = toInt(options.order, NaN);
  if (!Number.isFinite(order)) order = toInt(raw.order, 1);
  order = Math.max(1, order);
  const segmentId =
    typeof options.segmentId === 'string' && options.segmentId
      ? options.segmentId
      : typeof raw.segmentId === 'string' && raw.segmentId
        ? raw.segmentId
        : `seg${order}`;
  let transition = coerceTransition(options.transition) || coerceTransition(raw.transition);
  if (!transition) transition = order === 1 ? 'curtain' : 'fade';
  const idea =
    cleanLine(raw.studentIdea, Infinity) ||
    cleanLine(raw.sourceText, Infinity) ||
    cleanLine(raw.title, Infinity) ||
    '';
  return {
    segmentId,
    order,
    seconds,
    transition,
    cast,
    idea,
    title: cleanLine(raw.title, 40),
  };
}

/**
 * 只用规则把一段学生的话排成剧本段。不联网、结果固定、不改传入对象。
 * @param {object} segment 任务里的一段（含 cast、studentIdea）
 * @param {{ seconds?: number, order?: number, segmentId?: string, transition?: string }} [options]
 */
export function directSegment(segment, options = {}) {
  const info = prepareSegmentForDirector(segment, options);
  const heard = hear(info.idea, info.cast);
  const parsed = arrange(heard, info.cast, info.seconds);
  return {
    segmentId: info.segmentId,
    order: info.order,
    seconds: info.seconds,
    by: 'local',
    mood: parsed.mood,
    transition: info.order === 1 ? info.transition : heard.transition || info.transition,
    beats: parsed.beats,
    camera: parsed.camera,
    effects: parsed.effects,
    note: '',
  };
}

