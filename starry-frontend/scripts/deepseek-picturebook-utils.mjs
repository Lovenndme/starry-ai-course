/**
 * 第二课原创绘本 DeepSeek 本地代理纯函数工具（ESM，零外部依赖、零 DOM 依赖）。
 *
 * 职责：
 *  - 复用只读参考包 prompt-builder.origin.mjs 的 buildPrompt / buildRevisePrompt 生成
 *    面向模型的纯正向引导提示词（不向学生暴露内部风格编号）；
 *  - 组装「新建绘本」与「局部修稿」的 chat/completions messages，要求模型只返回 JSON；
 *  - 从模型原始回答中剥离  thinking、提取代码块或裸 JSON，并校验、安全规范化各字段；
 *  - 组装完整 PicturebookDraft 与目录条目所需字段；
 *  - applyScopedRevision：严格只允许修改 scope 指定的标题 / 封底寄语 / 指定页码字段，
 *    其余页面、角色与元数据逐字段保持原样不变；新画面里来了新的人，只往角色表后面添。
 *
 * 本文件不读取环境变量、不发网络请求、不读写磁盘，便于单测。
 */
import { randomUUID } from 'node:crypto';

import {
  buildPrompt,
  buildRevisePrompt,
  validateInput,
  PROMPT_STYLES,
  PROMPT_LIMITS,
  PromptInputError,
} from '../src/lib/picturebook/prompt-builder.origin.mjs';

export const PICTUREBOOK_ADAPTER_ID = 'deepseek-local-proxy';

const VALID_REVISE_TARGETS = ['interior', 'cover', 'backcover', 'title', 'text', 'other'];
const REVISE_TARGET_SET = new Set(VALID_REVISE_TARGETS);

/** 页面占位插画默认柔色，按风格轮换；仅作为模型未给出合法颜色时的确定性兜底。 */
const PLACEHOLDER_COLORS = {
  'warm-handpainted': ['#FBEEDB', '#F6E3C8', '#FCE9D6', '#F1E7D0', '#FAF0E0', '#F7E6D8'],
  'fresh-geometric': ['#DFF3FB', '#E7F7EF', '#FDEFC8', '#FCE4D2', '#E4F2F6', '#F6F1DC'],
  'layered-paper': ['#E6F2EE', '#F3E9D4', '#DDEEF3', '#F7E6D8', '#EFE9DD', '#F4E4E7'],
  'cinematic-3d': ['#F7EAD4', '#E3EFEA', '#F1E2CE', '#E6ECF2', '#F5E6D8', '#EAE3D5'],
  custom: ['#FBEEDB', '#F6E3C8', '#FCE9D6', '#F1E7D0', '#FAF0E0', '#F7E6D8'],
};

/** 字符串长度上限（与前端展示空间匹配，安全截断）。 */
export const PICTUREBOOK_FIELD_LIMITS = Object.freeze({
  title: 40,
  subtitle: 50,
  synopsis: 300,
  backCoverNote: 200,
  characterName: 20,
  characterRole: 24,
  characterAppearance: 120,
  characterOutfit: 120,
  characterTraits: 100,
  sceneTitle: 24,
  pageText: 260,
  visualDescription: 280,
  mood: 24,
  camera: 32,
  maxCharacters: 6, // 写书的时候
  maxCast: 8, // 学生改书时再添人，最多到几个；第 3 课一部片子也最多认八个
  referenceBookId: 80,
  referenceBookTitle: 80,
});

const FRIENDLY_PARSE_ERROR = '这次绘本内容没有整理完整，请再试一次。';
const FRIENDLY_EMPTY_ERROR = '这次没有得到绘本内容，请再试一次。';

const THINK_BLOCK_RE = /<think\b[^>]*>[\s\S]*?<\/think\s*>/gi;
const THINK_TAG_RE = /<\/?think\b[^>]*>/gi;

function safeText(value, max) {
  return String(value ?? '')
    .trim()
    .slice(0, max);
}

/** 清理模型输出的单行文本：去掉控制字符、折叠空白、截断。 */
function cleanLine(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** 清理模型输出的多行文本：保留换行、去控制字符、截断。 */
function cleanMultiline(value, max) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

function hasOwn(obj, key) {
  return Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function uniqueStrings(list) {
  const out = [];
  for (const item of list) {
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

/** 规范化 3 位或 6 位十六进制颜色；非法时返回 fallback（可能为空字符串）。 */
export function normalizeHexColor(value, fallback = '') {
  const raw = typeof value === 'string' ? value.trim() : '';
  let match = /^#([0-9a-fA-F]{6})$/.exec(raw);
  if (match) return `#${match[1].toUpperCase()}`;
  match = /^#([0-9a-fA-F]{3})$/.exec(raw);
  if (match) {
    const [r, g, b] = match[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

function placeholderFallback(style, index) {
  const colors = PLACEHOLDER_COLORS[style] || PLACEHOLDER_COLORS['warm-handpainted'];
  return colors[index % colors.length];
}

function styleLabelOf(style) {
  const rule = PROMPT_STYLES[style];
  return rule ? rule.label : PROMPT_STYLES['warm-handpainted'].label;
}

function resolveEffectivePageCount(modeKey, raw) {
  if (raw === undefined || raw === null || raw === '') {
    if (modeKey === 'quick' || modeKey === 'premium') return 10;
    return 0;
  }
  const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isInteger(value) ? value : 0;
}

/**
 * 校验并规范化表单输入，返回可直接写入 draft.input 的普通对象。
 * 校验失败抛出 PromptInputError（message 为学生可读中文）。
 *
 * @param {object} input
 * @returns {object}
 */
export function normalizeFormInput(input) {
  const src = isPlainObject(input) ? input : {};
  // The frozen reference builder still defines quick as 6–8 pages. Route
  // new requests through its supported 10-page or custom mode instead.
  const requested = String(src.mode ?? '').trim() || 'quick';
  const pageCount = resolveEffectivePageCount(requested, src.pageCount);
  const mode = requested === 'quick' ? (pageCount === 10 ? 'premium' : 'custom') : requested;
  const validation = validateInput({ ...src, mode, pageCount });
  const first = validation.errors[0];
  if ((!first || first.field === 'pageCount') && (pageCount < 10 || pageCount > 20)) {
    throw new PromptInputError('请选择 10 到 20 页正文，封面和封底另算。', 'pageCount', 'INVALID_PAGE_COUNT');
  }
  if (first) throw new PromptInputError(first.message, first.field, first.code);
  const style =
    src.style === undefined || src.style === null || src.style === ''
      ? 'warm-handpainted'
      : String(src.style).trim();

  const normalized = {
    nickname: safeText(src.nickname, PROMPT_LIMITS.nickname),
    storyIdea: safeText(src.storyIdea, PROMPT_LIMITS.storyIdea),
    mode,
    pageCount,
    style,
  };
  const age = safeText(src.age, PROMPT_LIMITS.age);
  if (age) normalized.age = age;
  const customStyle = safeText(src.customStyle, PROMPT_LIMITS.customStyle);
  if (customStyle) normalized.customStyle = customStyle;
  const referenceBookId = cleanLine(src.referenceBookId, PICTUREBOOK_FIELD_LIMITS.referenceBookId);
  if (referenceBookId) normalized.referenceBookId = referenceBookId;
  const referenceBookTitle = cleanLine(
    src.referenceBookTitle,
    PICTUREBOOK_FIELD_LIMITS.referenceBookTitle,
  );
  if (referenceBookTitle) normalized.referenceBookTitle = referenceBookTitle;
  return normalized;
}

/** 单子里的动物。只出来一下的小动物，也照这个认 */
export const ANIMAL_SHAPES = {
  猫: 'cat', 狗: 'dog', 兔子: 'rabbit', 熊: 'bear', 熊猫: 'panda', 狐狸: 'fox', 狼: 'wolf', 老虎: 'tiger', 狮子: 'lion', 老鼠: 'mouse', 松鼠: 'squirrel', 刺猬: 'hedgehog', 猪: 'pig', 牛: 'cow', 羊: 'sheep', 马: 'horse', 骆驼: 'camel', 鹿: 'deer', 大象: 'elephant', 猴子: 'monkey', 河马: 'hippo', 水獭: 'otter', 恐龙: 'dino', 龙: 'dragon',
  鸟: 'bird', 鸡: 'bird', 鸭子: 'duck', 企鹅: 'penguin', 猫头鹰: 'owl', 青蛙: 'frog', 乌龟: 'turtle', 海豹: 'seal', 鱼: 'fish', 鲸鱼: 'whale', 章鱼: 'octopus', 螃蟹: 'crab', 蝎子: 'crab', 海马: 'seahorse',
  蝴蝶: 'butterfly', 蝙蝠: 'butterfly', 蜜蜂: 'bee', 萤火虫: 'bee', 蚂蚁: 'bug', 甲虫: 'bug', 蜘蛛: 'bug', 毛毛虫: 'worm', 蛇: 'worm', 蜗牛: 'snail',
};

/**
 * 角色剪成纸偶是什么样子。小蓝写书的时候就挑好，第 3 课照它剪，不用再从「外形特征」里猜。
 * 左边的词给小蓝挑，右边是纸偶剧场（starry-puppets.js）认得的样子。几样共用一个样子的，一样写一个词：小蓝另外照实写他本来是什么（being），剧场先听那个词：给蝙蝠剪蝙蝠的翅膀、给萤火虫点灯；单子上没有的，挑中的词记在 alike。
 */
export const PUPPET_SHAPES = {
  男: 'boy', 女: 'girl', 仙子: 'fairy', 天使: 'fairy', 机器人: 'robot', 怪物: 'monster', 外星人: 'monster', 幽灵: 'ghost', 雪人: 'snowman', 稻草人: 'scarecrow',
  ...ANIMAL_SHAPES,
  花: 'flower', 树: 'tree', 叶子: 'leaf', 种子: 'seed', 蘑菇: 'mushroom', 仙人掌: 'cactus',
  星星: 'star', 星球: 'planet', 月亮: 'moon', 太阳: 'sun', 云: 'cloud', 水滴: 'drop', 雪花: 'snow', 彩虹: 'rainbow', 闪电: 'bolt', 火苗: 'flame', 泡泡: 'bubble', 蒲公英种子: 'fluff', 山: 'hill', 贝壳: 'shell',
  汽车: 'car', 火车: 'train', 飞机: 'plane', 火箭: 'rocket', 船: 'boat', 潜水艇: 'sub', 雪橇: 'sled', 房子: 'house', 高塔: 'tower', 红绿灯: 'signal',
  苹果: 'apple', 水果: 'fruit', 萝卜: 'radish', 蛋糕: 'cake', 冰淇淋: 'icecream', 糖果: 'lolly',
  书: 'book', 笔: 'pencil', 雨伞: 'umbrella', 灯: 'lantern', 气球: 'balloon', 风筝: 'kite', 皮球: 'ball', 礼物: 'gift', 宝箱: 'chest', 钥匙: 'key', 信: 'letter', 钟表: 'clock', 杯子: 'cup', 瓶子: 'cup', 铃铛: 'bell', 提琴: 'fiddle', 音符: 'note', 数字: 'sign', 符号: 'sign', 爱心: 'heart', 牙齿: 'tooth', 鞋子: 'boot', 袜子: 'boot', 手套: 'mitten', 帽子: 'cap', 眼镜: 'specs', 扫帚: 'broom', 沙发: 'sofa', 椅子: 'chair', 凳子: 'chair',
  长条的东西: 'long', 方形的东西: 'box', 圆形的东西: 'lump', 三角形的东西: 'wedge',
};

/**
 * 每一页谁在画面里、在哪儿、什么时候。也是小蓝写书的时候交代清楚，第 3 课照着请演员、搭布景。
 * 左边的词给小蓝挑，右边是纸偶剧场认得的地方和时辰。
 */
export const SCENE_PLACES = {
  屋里: 'room', 车厢或船舱里: 'cabin', 舞台或剧场里: 'stage', 山洞或地洞里: 'cave', 泥土下或管道里: 'cave', 街上或院子里: 'city', 草地或花园: 'meadow', 树林: 'forest', 山上: 'mountain', 雪地: 'snow',
  海边: 'sea', 河边或池塘边: 'pond', 水里或海底: 'deep', 沙漠: 'desert', 天上: 'sky', 太空: 'space',
};
export const SCENE_TIMES = { 白天: 'day', 傍晚: 'dusk', 夜里: 'night' };

const GENERATE_SYSTEM_PROMPT = [
  '你是一位擅长为小学生创作原创绘本的儿童文学作家与分镜设计师。',
  '请根据学生的创作信息，构思完整、温暖、充满想象力的原创故事，并整理为结构化 JSON。',
  '只输出一个 json 代码块，不要输出任何解释、思考过程或额外文字。',
  '全部使用原创角色、原创剧情与原创画面，旧书只作美术画风参考。',
  'JSON 结构如下：',
  '{',
  '  "title": "书名，简短有童趣",',
  '  "subtitle": "副书名，可省略",',
  '  "synopsis": "故事简介，2 到 3 句",',
  '  "backCoverNote": "封底寄语，温暖的一句话或两句话",',
  '  "characters": [',
  '    { "name": "角色名", "role": "主角或配角", "appearance": "外形特征", "outfit": "服饰", "traits": "性格特点", "being": "他本来是什么，照实写两三个字，比如 长颈鹿、沙漏、男孩", "puppet": "剪成什么样，只能照抄【剪成什么样】里的一个词，比如 鹿、钟表、男" }',
  '  ],',
  '  "pages": [',
  '    {',
  '      "pageNumber": 1,',
  '      "sceneTitle": "场景小标题",',
  '      "text": "本页正文，适合小学生朗读，1 到 3 句",',
  '      "visualDescription": "本页插画画面描述：角色动作、表情、场景、光线与配色",',
  '      "who": ["这幅画里看得见的人和动物，一个不漏：characters 里有的照抄 name，只出来一下、characters 里没有的，照正文里的叫法写（比如 小兔子）；一个也没有就空着"],',
  '      "place": "这幅画在哪儿，照抄【在哪儿】里的一个词",',
  '      "time": "白天、傍晚或夜里",',
  '      "mood": "画面氛围",',
  '      "camera": "镜头景别或视角",',
  '      "placeholderColor": "#FBEEDB，六位十六进制浅色"',
  '    }',
  '  ],',
  '  "newCharacters": [',
  '    { "name": "写完正文回头看一遍：露了面、说了话，characters 里却漏了的人和动物，补在这里；没有漏就空着", "role": "配角", "appearance": "外形特征", "outfit": "服饰", "traits": "性格特点", "being": "他本来是什么", "puppet": "剪成什么样" }',
  '  ]',
  '}',
  `【剪成什么样】${Object.keys(PUPPET_SHAPES).join('、')}`,
  '动物和会说话的东西，都挑它本来是什么，不挑男、女；没有正好的词，就挑样子最像的那个（长颈鹿挑 鹿，沙漏挑 钟表），再没有就按形状挑。',
  `【在哪儿】${Object.keys(SCENE_PLACES).join('、')}`,
  '教室、医院、商店里都算屋里，电影院算剧场；没有正好的词，挑最像的那个。只是说到、想到的角色和地方不算，变成角色的东西露了面就算。',
].join('\n');

const REVISE_SYSTEM_PROMPT = [
  '你是一位细致、克制的儿童绘本修稿编辑。',
  '请严格按照给定的修订范围，只修改指定部分，其他内容保持原样。',
  '只输出一个 json 代码块，不要输出任何解释、思考过程或额外文字。',
  'JSON 中只出现本次允许修改的字段；不需要修改的字段不要返回。',
].join('\n');

/**
 * 组装新建绘本的 chat/completions messages。
 * 使用 prompt-builder.origin.mjs 的 buildPrompt 生成正向创作提示词（脱敏，不含内部编号）。
 *
 * @param {object} input PicturebookFormInput
 * @returns {Array<{role:'system'|'user', content:string}>}
 */
export function buildPicturebookGenerateMessages(input) {
  const normalized = normalizeFormInput(input);
  const basePrompt = buildPrompt(normalized);
  const styleRule = PROMPT_STYLES[normalized.style];
  const userContent = [
    basePrompt,
    '',
    '【本次结构化交付要求】',
    `1. 请严格按上述创作信息完成 ${normalized.pageCount} 页正文，封面与封底独立计数，不增页也不减页。`,
    `2. 美术风格为「${styleRule ? styleRule.label : '温暖手绘童话风'}」，画面描述要写清当前页具体看得见的角色、动作、场景、光线与配色。`,
    '3. 正文每页用 1 到 3 句适合小学生朗读的短句，前后剧情连贯，有开头、经过与温暖结尾。',
    '4. 角色设定保持全书一致，至少给出 1 个角色，最多 6 个角色。正文里露了面、说了话、做了事的人和动物，哪怕只出场一页，也要写进 characters，写着写着才想到的，补在最后的 newCharacters 里；放不下的，就别让他出场。',
    '5. placeholderColor 请给出与本页氛围相符的六位十六进制浅色。',
    '6. 只输出一个 json 代码块，字段包含：title、subtitle（可省略）、synopsis、backCoverNote、characters、pages、newCharacters。',
    '7. pages 数组长度必须正好等于正文页数，每页包含 pageNumber、sceneTitle、text、visualDescription、who、place、time、mood、camera、placeholderColor。',
  ].join('\n');

  return {
    normalizedInput: normalized,
    basePrompt,
    messages: [
      { role: 'system', content: GENERATE_SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ],
  };
}

function composeRevisePages(targets, pageNumbers) {
  const parts = pageNumbers.map((n) => `第${n}页`);
  if (targets.includes('title')) parts.push('书名');
  if (targets.includes('backcover')) parts.push('封底');
  if (targets.includes('cover')) parts.push('封面');
  if (parts.length === 0) {
    if (targets.includes('text')) parts.push('正文文字');
    if (targets.includes('interior')) parts.push('内页插画');
  }
  if (parts.length === 0 && targets.includes('other')) parts.push('其他');
  return parts.join('、').slice(0, PROMPT_LIMITS.revisePages);
}

/**
 * 规范化修订范围，只保留合法目标与有效页码。
 * @param {object} draft
 * @param {object} scope
 */
export function normalizeReviseScope(draft, scope) {
  const src = isPlainObject(scope) ? scope : {};
  const pages = isPlainObject(draft) && Array.isArray(draft.pages) ? draft.pages : [];
  const maxPage = pages.reduce((max, page) => {
    const n = Number(page && page.pageNumber);
    return Number.isFinite(n) ? Math.max(max, n) : max;
  }, 0);
  const targets = Array.isArray(src.targets)
    ? uniqueStrings(
        src.targets
          .map((item) => String(item ?? '').trim())
          .filter((item) => REVISE_TARGET_SET.has(item)),
      )
    : [];
  const pageSet = new Set();
  if (Array.isArray(src.pageNumbers)) {
    for (const raw of src.pageNumbers) {
      const n = Number(raw);
      if (Number.isInteger(n) && n >= 1 && n <= maxPage) pageSet.add(n);
    }
  }
  const pageNumbers = Array.from(pageSet).sort((a, b) => a - b);
  const instruction = safeText(src.instruction, PROMPT_LIMITS.reviseNotes);
  const keepNotes = safeText(src.keepNotes, PROMPT_LIMITS.keepNotes);
  const normalized = { targets, pageNumbers, instruction };
  if (keepNotes) normalized.keepNotes = keepNotes;
  return normalized;
}

/**
 * 还没有插画的页，画面描述只是个打算：文字改了，它要跟着改，不然书上的场景描述、第 3 课的布景和演员都还是旧故事的。
 * 画好的页不动，描述要对得上画。
 */
const isUndrawn = (page) => !page.imageDataUri;

function describeAllowedPatch(targets, pageNumbers, undrawn = []) {
  const allowText = targets.includes('text');
  const allowInterior = targets.includes('interior');
  const allowTitle = targets.includes('title');
  const allowBackcover = targets.includes('backcover');
  const lines = [];
  if (allowTitle) lines.push('可修改 title（书名）。');
  if (allowBackcover) lines.push('可修改 backCoverNote（封底寄语）。');
  const pageFields = [];
  if (allowText) pageFields.push('text', 'sceneTitle');
  if (allowInterior) pageFields.push('visualDescription', 'mood', 'camera', 'placeholderColor');
  if (pageNumbers.length > 0 && pageFields.length > 0) {
    lines.push(
      `可修改 pages 中 pageNumber 为 ${pageNumbers.join('、')} 的页面，仅限这些字段：${uniqueStrings(pageFields).join('、')}。`,
    );
  } else if (allowText) {
    lines.push('可修改 pages 中每一页的 text 与 sceneTitle 字段。');
    if (allowInterior) {
      lines.push('本次没有指定具体页码，插画画面字段（visualDescription、mood、camera、placeholderColor）不要返回。');
    }
  } else {
    lines.push('本次没有指定可修改的正文页码，pages 字段不要返回。');
  }
  if (allowText && undrawn.length > 0) {
    lines.push(
      `第 ${undrawn.join('、')} 页还没有插画：这几页改了 text 的，visualDescription 也要一起返回，写成和新文字相符的画面（谁在画面里、在做什么、在哪里），长短和写法照原来的。`,
    );
  }
  if (undrawn.length > 0 || (allowInterior && pageNumbers.length > 0)) {
    lines.push(
      `返回了 visualDescription 的页，who、place、time 也照新画面一起返回：who 是画面里看得见的人和动物，角色设定里有的照抄 name，没有的照正文里的叫法写；place 从这些词里挑：${Object.keys(SCENE_PLACES).join('、')}；time 是${Object.keys(SCENE_TIMES).join('、')}里的一个。`,
      `新画面里来了角色设定里没有的人或动物，就在 newCharacters 里把他写上，who 里也写上他的 name；being 是他本来是什么，照实写两三个字；puppet 是把他剪成什么样，只能从这些词里挑一个最像的：${Object.keys(PUPPET_SHAPES).join('、')}。没有新来的，就不返回 newCharacters。`,
    );
  }
  if (targets.includes('cover')) {
    lines.push('封面调整请结合现有书名与故事氛围保持原样，不要修改未授权字段。');
  }
  lines.push('不得修改原有的角色设定、故事简介、其它页面、其它字段。');
  return lines;
}

/**
 * 组装局部修稿的 chat/completions messages。
 * 使用 prompt-builder.origin.mjs 的 buildRevisePrompt 生成正向修稿提示词。
 *
 * @param {object} draft PicturebookDraft
 * @param {object} scope PicturebookReviseScope
 * @returns {{ normalizedScope: object, basePrompt: string, messages: Array<{role:string, content:string}> }}
 */
export function buildPicturebookReviseMessages(draft, scope) {
  if (!isPlainObject(draft) || !Array.isArray(draft.pages) || draft.pages.length === 0) {
    throw new PromptInputError('原绘本内容不完整，请先重新生成绘本。', 'draft', 'INVALID_DRAFT');
  }
  const normalizedScope = normalizeReviseScope(draft, scope);
  if (!normalizedScope.instruction) {
    throw new PromptInputError('请先写清想修改成什么样子。', 'instruction', 'REVISE_NOTES_REQUIRED');
  }
  if (normalizedScope.targets.length === 0 && normalizedScope.pageNumbers.length === 0) {
    throw new PromptInputError(
      '请告诉我们要修改哪一页或哪个部分。',
      'targets',
      'REVISE_TARGET_REQUIRED',
    );
  }
  const nickname = safeText(
    (draft.input && draft.input.nickname) || draft.authorNickname || '小作者',
    PROMPT_LIMITS.nickname,
  );
  const age = safeText(
    draft.input && draft.input.age ? draft.input.age : draft.authorAge,
    PROMPT_LIMITS.age,
  );
  const revisePayload = {
    nickname,
    reviseTargets: normalizedScope.targets,
    revisePages: composeRevisePages(normalizedScope.targets, normalizedScope.pageNumbers),
    reviseNotes: normalizedScope.instruction,
  };
  if (age) revisePayload.age = age;
  if (normalizedScope.keepNotes) revisePayload.keepNotes = normalizedScope.keepNotes;

  const basePrompt = buildRevisePrompt(revisePayload);
  const snapshot = {
    title: draft.title,
    subtitle: draft.subtitle,
    synopsis: draft.synopsis,
    backCoverNote: draft.backCoverNote,
    characters: draft.characters?.map(({ name, role, appearance, outfit, traits, being }) =>
      ({ name, role, appearance, outfit, traits, being })),
    // Keep illustration data in the local draft, out of text requests and logs.
    pages: draft.pages.map(({ pageNumber, sceneTitle, text, visualDescription, stage, mood, camera, placeholderColor }) =>
      ({ pageNumber, sceneTitle, text, visualDescription, ...stageInWords(stage), mood, camera, placeholderColor })),
  };
  const undrawn = draft.pages
    .filter((page) => isUndrawn(page) && (normalizedScope.pageNumbers.length === 0 || normalizedScope.pageNumbers.includes(page.pageNumber)))
    .map(({ pageNumber }) => pageNumber);
  const userContent = [
    basePrompt,
    '',
    '【当前绘本内容】',
    '```json',
    JSON.stringify(snapshot, null, 2),
    '```',
    '',
    '【本次允许修改的范围】',
    ...describeAllowedPatch(normalizedScope.targets, normalizedScope.pageNumbers, undrawn).map(
      (line, i) => `${i + 1}. ${line}`,
    ),
    '',
    '【本次修改说明】',
    normalizedScope.instruction,
    '',
    '【输出格式】',
    '只输出一个 json 代码块，例如：',
    '{',
    '  "title": "仅修改书名时提供",',
    '  "backCoverNote": "仅修改封底寄语时提供",',
    '  "pages": [',
    '    { "pageNumber": 2, "text": "仅修改第 2 页文字时提供", "visualDescription": "仅修改第 2 页画面描述时提供", "who": ["跟着画面描述一起提供"], "place": "跟着画面描述一起提供", "time": "跟着画面描述一起提供" }',
    '  ],',
    '  "newCharacters": [',
    '    { "name": "有新来的人或动物时才提供", "role": "配角", "appearance": "外形特征", "outfit": "服饰", "traits": "性格特点", "being": "他本来是什么", "puppet": "剪成什么样" }',
    '  ]',
    '}',
    '只返回需要修改的字段，不要返回未授权字段。',
  ].join('\n');

  return {
    normalizedScope,
    basePrompt,
    messages: [
      { role: 'system', content: REVISE_SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ],
  };
}

function stripThinkContent(raw) {
  let text = String(raw ?? '').replace(/^\uFEFF/, '');
  text = text.replace(THINK_BLOCK_RE, '');
  const unclosed = text.search(/<think\b/i);
  if (unclosed !== -1) text = text.slice(0, unclosed);
  return text.replace(THINK_TAG_RE, '');
}

function collectFences(text) {
  const blocks = [];
  const fenceRe = /```([\s\S]*?)```/g;
  let match;
  while ((match = fenceRe.exec(text)) !== null) {
    let content = match[1];
    let lang = '';
    const firstLine = content.match(/^[ \t]*([A-Za-z0-9_+-]*)[ \t]*\r?\n/);
    if (firstLine) {
      const label = firstLine[1].toLowerCase();
      if (label === '' || /^[a-z0-9_+-]{1,24}$/.test(label)) {
        lang = label;
        content = content.slice(firstLine[0].length);
      }
    } else {
      const inlineLang = content.match(/^[ \t]*([A-Za-z0-9_+-]{1,24})[ \t]+/);
      if (inlineLang) {
        lang = inlineLang[1].toLowerCase();
        content = content.slice(inlineLang[0].length);
      }
    }
    blocks.push({ lang, content });
  }
  return blocks;
}

function parseObjectExact(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const value = JSON.parse(trimmed);
    return isPlainObject(value) ? value : null;
  } catch {
    return null;
  }
}

function findBalancedObject(text) {
  const source = String(text ?? '');
  let start = source.indexOf('{');
  while (start !== -1) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < source.length; i += 1) {
      const ch = source[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          const candidate = source.slice(start, i + 1);
          try {
            const value = JSON.parse(candidate);
            if (isPlainObject(value)) return value;
          } catch {
            /* 继续尝试下一个起点 */
          }
          break;
        }
      }
    }
    start = source.indexOf('{', start + 1);
  }
  return null;
}

/**
 * 解析模型返回的 JSON 对象：剥离  thinking，提取代码块或裸 JSON。
 * 失败时只返回友好中文错误，不携带任何英文异常信息。
 *
 * @param {string} rawContent
 * @returns {{ ok: boolean, data: object | null, error: string | null }}
 */
export function parsePicturebookJson(rawContent) {
  const rawText =
    typeof rawContent === 'string'
      ? rawContent
      : rawContent === null || rawContent === undefined
        ? ''
        : String(rawContent);
  if (rawText.trim() === '') {
    return { ok: false, data: null, error: FRIENDLY_EMPTY_ERROR };
  }
  const cleaned = stripThinkContent(rawText);
  if (cleaned.trim() === '') {
    return { ok: false, data: null, error: FRIENDLY_PARSE_ERROR };
  }

  const fences = collectFences(cleaned);
  const prioritized = fences
    .map((block, index) => ({
      ...block,
      index,
      rank: /^(json|jsonc|javascript|js)$/i.test(block.lang) || block.lang === '' ? 0 : 1,
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index);
  for (const block of prioritized) {
    const parsed = parseObjectExact(block.content) || findBalancedObject(block.content);
    if (parsed) return { ok: true, data: parsed, error: null };
  }

  const direct = parseObjectExact(cleaned) || findBalancedObject(cleaned);
  if (direct) return { ok: true, data: direct, error: null };
  return { ok: false, data: null, error: FRIENDLY_PARSE_ERROR };
}

/** 「一只小猫咪」说的就是猫：量词、大小、颜色和词尾不算 */
const bareWord = (said) =>
  said
    .replace(/^(?:一?[只条个头匹朵棵位颗座本把辆艘架张]|[小大老胖瘦白黑红黄蓝绿花灰棕])+(?=.)/, '')
    .replace(/(?:孩子|[儿子咪孩人性生])$/, '')
    .replace(/^(.)\1$/, '$1');

/**
 * 小蓝从一张词表里挑的词 → [单子上的词, 剧场认得的那个]。多写、少写了一两个字（「小猫」「院子里」）也认；认不出就是空的，拍的时候再从字里猜。
 * 一个字的词要整个对上才算：「爆米花」「老花镜」里都有「花」，它们可不是花。
 */
function pickFrom(list, raw) {
  const said = cleanLine(raw, 16);
  if (!said) return [];
  const words = Object.keys(list).flatMap((key) => [...new Set([key, ...key.split('或')])].map((word) => [word, list[key]]));
  const same = (word) => words.find(([one]) => one === word);
  return same(said) ?? same(bareWord(said)) ??
    words.filter(([one]) => one.length > 1 && said.includes(one)).sort((a, b) => b[0].length - a[0].length)[0] ??
    words.find(([one]) => said.length > 1 && one.includes(said)) ?? [];
}
const pickedFrom = (list, raw) => pickFrom(list, raw)[1];

/** 单子上没有的词（长颈鹿、沙漏）也照样记下来；「动物」「东西」这样的大类等于没说 */
const ownWord = (said) => cleanLine(said, 8).match(/^(?!没有|其[他它]|未知|小?动物$|植物$|东西$)[一-龥]{2,8}$/)?.[0];

/** 角色是什么：[小蓝说的词, 剪成什么样, 照单子上哪个词剪]。单子上有的照单子；没有的（热水袋），记下它自己的词和它挑的最像的那个（瓶子），剧场两样都看。它说的是「马」，名字里明明是「海马」，就听名字的 */
function beingOf(raw) {
  const said = cleanLine(raw.being, 8);
  const listed = [said, bareWord(said)].find((word) => Object.hasOwn(PUPPET_SHAPES, word));
  const [word, id] = listed ? [listed, PUPPET_SHAPES[listed]] : pickFrom(PUPPET_SHAPES, raw.puppet);
  const own = !listed && ownWord(raw.being);
  if (own) return [own, id, word];
  if (!word) return [ownWord(raw.puppet)];
  if (word.length > 1) return [word, id];
  const who = `${cleanLine(raw.name, 40)}，${cleanLine(raw.appearance, 80).split(/[，。；,;]/)[0]}`;
  const fuller = Object.keys(PUPPET_SHAPES).find((one) => one.length > 1 && one.includes(word) && who.includes(one) && !who.replaceAll(one, '').includes(word));
  return fuller ? [fuller, PUPPET_SHAPES[fuller]] : [word, id];
}

/** 说的是不是同一种动物。蝴蝶和蝙蝠剪法记成一种，可不是一种 */
const sameKind = (a, b) => a.puppet === b.puppet && (!a.being || !b.being || a.being === b.being);

const namesIn = (who) => (Array.isArray(who) ? who : typeof who === 'string' ? who.split(/[、，,\s]+/) : undefined);

/** 一页里小蓝交代的：谁在画面里、在哪儿、什么时候。名字对着角色表认，少写了几个字也算；什么都没交代就不记 */
function stageOf(raw, characters) {
  const said = namesIn(raw.who);
  const names = characters.map(({ name }) => name);
  const only = (list) => (list.length === 1 ? list[0] : undefined);
  const alike = (word) => {
    if (word.endsWith('们')) return [];
    const [being, puppet] = pickFrom(ANIMAL_SHAPES, word);
    const same = characters.filter((one) => one.being?.length > 1 && word.includes(one.being)); // 「小犀牛」：单子上没有犀牛，对着他自己的那个词认
    return (same.length > 0 || !puppet ? same : characters.filter((one) => sameKind(one, { being, puppet }))).map(({ name }) => name);
  };
  const called = (word) => names.find((name) => name === word) ??
    only(names.filter((name) => word.length > 1 && (name.includes(word) || word.includes(name)))) ?? only(alike(word));
  const who = said && uniqueStrings(said.map((word) => called(cleanLine(word, PICTUREBOOK_FIELD_LIMITS.characterName))).filter(Boolean));
  const place = pickedFrom(SCENE_PLACES, raw.place);
  const time = pickedFrom(SCENE_TIMES, raw.time);
  return who || place || time ? { ...(who ? { who } : {}), ...(place ? { place } : {}), ...(time ? { time } : {}) } : undefined;
}

/** 改书的时候，把记下来的换回小蓝用的词 */
function stageInWords(stage) {
  if (!stage) return {};
  const wordFor = (list, id) => Object.keys(list).find((word) => list[word] === id);
  return { who: stage.who, place: wordFor(SCENE_PLACES, stage.place), time: wordFor(SCENE_TIMES, stage.time) };
}

function normalizeCharacter(raw) {
  if (!isPlainObject(raw)) return null;
  const name = cleanLine(raw.name, PICTUREBOOK_FIELD_LIMITS.characterName);
  if (!name) return null;
  const character = {
    name,
    role: cleanLine(raw.role, PICTUREBOOK_FIELD_LIMITS.characterRole),
    appearance: cleanLine(raw.appearance, PICTUREBOOK_FIELD_LIMITS.characterAppearance),
    outfit: cleanLine(raw.outfit, PICTUREBOOK_FIELD_LIMITS.characterOutfit),
  };
  const traits = cleanLine(raw.traits, PICTUREBOOK_FIELD_LIMITS.characterTraits);
  if (traits) character.traits = traits;
  const [being, puppet, alike] = beingOf(raw);
  if (puppet) character.puppet = puppet;
  if (being && !/^[男女]$|东西$/.test(being) && !/^(?:boy|girl)$/.test(puppet)) character.being = being;
  if (character.being && alike && !/东西$/.test(alike)) character.alike = alike;
  return character;
}

/** 角色表写好以后才来的人：写书时漏了、最后补上的，或者改书时新添的。名字和原来谁一样，或者只是叫得长一点、短一点（「阿豆」和「小老鼠阿豆」），就不是新来的。most：加上他们，一共最多几个 */
function newcomersIn(patch, characters, most) {
  const isKnown = ({ name }, list) => list.some((one) => one.name.includes(name) || name.endsWith(one.name));
  const newcomers = [];
  for (const one of (Array.isArray(patch.newCharacters) ? patch.newCharacters : []).map(normalizeCharacter)) {
    if (one && !isKnown(one, [...characters, ...newcomers])) newcomers.push(one);
  }
  for (const one of passersBy(patch.pages)) {
    const known = [...characters, ...newcomers];
    if (!isKnown(one, known) && !known.some((other) => sameKind(other, one))) newcomers.push(one);
  }
  return newcomers.slice(0, Math.max(0, most - characters.length));
}

/** 只出来一下的小动物（「小兔子赶紧躲进洞里」），小蓝不当他是角色，只写在那一页的 who 里。正文里真有他、听名字就知道是什么的才算；一群的、是人的、说不清的不算 */
const passersBy = (pages) => (Array.isArray(pages) ? pages : []).filter(isPlainObject).flatMap(({ who, text }) =>
  (namesIn(who) ?? []).flatMap((raw) => {
    const said = cleanLine(raw, PICTUREBOOK_FIELD_LIMITS.characterName);
    const name = [said, `小${said}`].find((word) => word.length > 1 && outsideQuotes(text).includes(word));
    const [being, puppet] = name && !/[们群]$/.test(said) ? pickFrom(ANIMAL_SHAPES, said) : [];
    return puppet ? [{ name, role: '配角', appearance: `路过的${name}`, outfit: '', puppet, being }] : [];
  }));

const outsideQuotes = (text) => cleanLine(text, PICTUREBOOK_FIELD_LIMITS.pageText).replace(/[“「][^”」]*[”」]/g, '');

/** 这一页有没有他：小蓝说他在画面里，或者正文里（不算嘴里说的）叫了他 */
const comesIn = ({ name }, stage, text) => Boolean(stage?.who?.includes(name)) || outsideQuotes(text).includes(name);

/** 新来的人，小蓝常常忘了写进 who：正文里叫了他，就补上 */
const withNewcomers = (stage, text, newcomers) =>
  stage?.who ? { ...stage, who: [...stage.who, ...newcomers.filter((one) => !stage.who.includes(one.name) && comesIn(one, stage, text)).map(({ name }) => name)] } : stage;

/**
 * 校验并规范化模型返回的新建绘本 JSON 字段。
 *
 * @param {object} payload 已解析的 JSON 对象
 * @param {object} input 已规范化的表单输入
 * @returns {{ ok: boolean, fields?: object, error?: string }}
 */
export function normalizeGeneratedFields(payload, input) {
  if (!isPlainObject(payload)) {
    return { ok: false, error: FRIENDLY_PARSE_ERROR };
  }
  const expectedPages = Number(input && input.pageCount);
  if (!Array.isArray(payload.pages) || payload.pages.length === 0) {
    return { ok: false, error: '这次故事分镜还没有整理完整，请再试一次。' };
  }
  if (!Number.isInteger(expectedPages) || payload.pages.length !== expectedPages) {
    return { ok: false, error: `这次需要写满 ${expectedPages || ''} 页正文，故事页数还不完整，请再试一次。` };
  }
  const title = cleanLine(payload.title, PICTUREBOOK_FIELD_LIMITS.title);
  if (!title) {
    return { ok: false, error: '这次书名还没有写好，请再试一次。' };
  }
  const rawCharacters = Array.isArray(payload.characters) ? payload.characters : [];
  const characters = [];
  for (const raw of rawCharacters) {
    const character = normalizeCharacter(raw);
    if (character) characters.push(character);
    if (characters.length >= PICTUREBOOK_FIELD_LIMITS.maxCharacters) break;
  }
  if (characters.length === 0) {
    return { ok: false, error: '这次角色设定还没有写好，请再试一次。' };
  }

  const newcomers = newcomersIn(payload, characters, PICTUREBOOK_FIELD_LIMITS.maxCharacters);
  const style = input && input.style;
  const pages = [];
  for (let i = 0; i < payload.pages.length; i += 1) {
    const raw = payload.pages[i];
    const pageNumber = i + 1;
    if (!isPlainObject(raw)) {
      return { ok: false, error: `第 ${pageNumber} 页的内容还没有整理完整，请再试一次。` };
    }
    const text = cleanMultiline(raw.text, PICTUREBOOK_FIELD_LIMITS.pageText);
    if (!text) {
      return { ok: false, error: `第 ${pageNumber} 页的正文还没有写好，请再试一次。` };
    }
    const visualDescription = cleanLine(raw.visualDescription, PICTUREBOOK_FIELD_LIMITS.visualDescription);
    if (!visualDescription) {
      return { ok: false, error: `第 ${pageNumber} 页的画面描述还没有写好，请再试一次。` };
    }
    const sceneTitle = cleanLine(raw.sceneTitle, PICTUREBOOK_FIELD_LIMITS.sceneTitle) || `第${pageNumber}页`;
    const mood = cleanLine(raw.mood, PICTUREBOOK_FIELD_LIMITS.mood);
    const camera = cleanLine(raw.camera, PICTUREBOOK_FIELD_LIMITS.camera);
    const placeholderColor = normalizeHexColor(
      raw.placeholderColor,
      placeholderFallback(style, pageNumber - 1),
    );
    const page = { pageNumber, sceneTitle, text, visualDescription, mood: mood || undefined, camera: camera || undefined, placeholderColor };
    if (!page.mood) delete page.mood;
    if (!page.camera) delete page.camera;
    const stage = withNewcomers(stageOf(raw, [...characters, ...newcomers]), text, newcomers);
    if (stage) page.stage = stage;
    pages.push(page);
  }
  characters.push(...newcomers.filter((one) => pages.some(({ stage, text }) => comesIn(one, stage, text))));

  const nickname = safeText(input && input.nickname, PROMPT_LIMITS.nickname) || '小作者';
  const synopsis =
    cleanMultiline(payload.synopsis, PICTUREBOOK_FIELD_LIMITS.synopsis) ||
    `这是${nickname}创作的原创绘本《${title}》。`;
  const backCoverNote =
    cleanMultiline(payload.backCoverNote, PICTUREBOOK_FIELD_LIMITS.backCoverNote) ||
    `《${title}》完。谢谢小作者${nickname}带来的好故事！`;
  const subtitle = cleanLine(payload.subtitle, PICTUREBOOK_FIELD_LIMITS.subtitle);
  const fields = { title, synopsis, backCoverNote, characters, pages };
  if (subtitle) fields.subtitle = subtitle;
  return { ok: true, fields };
}

function createDraftId() {
  try {
    return `pb_${randomUUID()}`;
  } catch {
    return `pb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function createSourceArtifactId() {
  try {
    return `pb_art_${randomUUID()}`;
  } catch {
    return `pb_art_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export { createDraftId as generateDraftId, createSourceArtifactId as generateSourceArtifactId };

/**
 * 组装完整 PicturebookDraft（第 1 版，isPlaceholderArt 恒为 true）。
 *
 * @param {object} fields normalizeGeneratedFields 的结果
 * @param {object} normalizedInput normalizeFormInput 的结果
 * @param {{ draftId?: string, sourceArtifactId?: string, prompt?: string, now?: string }} [options]
 * @returns {object} PicturebookDraft
 */
export function buildPicturebookDraft(fields, normalizedInput, options = {}) {
  const now = typeof options.now === 'string' && options.now.trim() ? options.now : new Date().toISOString();
  const draftId =
    typeof options.draftId === 'string' && options.draftId.trim()
      ? options.draftId.trim().slice(0, 96)
      : createDraftId();
  const sourceArtifactId =
    typeof options.sourceArtifactId === 'string' && options.sourceArtifactId.trim()
      ? options.sourceArtifactId.trim().slice(0, 96)
      : createSourceArtifactId();
  const style = normalizedInput.style;
  const styleLabel = styleLabelOf(style);
  const draft = {
    id: draftId,
    sourceArtifactId,
    version: 1,
    title: fields.title,
    authorNickname: normalizedInput.nickname,
    style,
    styleLabel,
    mode: normalizedInput.mode,
    synopsis: fields.synopsis,
    backCoverNote: fields.backCoverNote,
    characters: fields.characters,
    pages: fields.pages,
    coverImage: null,
    backCoverImage: null,
    pageImages: {},
    input: normalizedInput,
    prompt: typeof options.prompt === 'string' ? options.prompt : '',
    createdAt: now,
    updatedAt: now,
    isPlaceholderArt: true,
  };
  if (fields.subtitle) draft.subtitle = fields.subtitle;
  if (normalizedInput.age) draft.authorAge = normalizedInput.age;
  if (normalizedInput.customStyle) draft.customStyle = normalizedInput.customStyle;
  return draft;
}

/**
 * 对原绘本应用「受范围约束」的修改补丁。
 *
 * 严格约束：
 *  - 仅当 scope.targets 含 'title' 时允许改 title；
 *  - 仅当 scope.targets 含 'backcover' 时允许改 backCoverNote；
 *  - 仅当 scope.pageNumbers 明确包含该页，且 targets 含 'text' 或 'interior' 时，
 *    才允许改动该页对应字段（text：sceneTitle / text；interior：visualDescription / mood / camera / placeholderColor）；
 *  - 还没有插画的页，text 真的改了，visualDescription 也可以跟着改；
 *  - visualDescription 改了，stage（谁在画面里、在哪儿、什么时候）跟着它换；
 *  - 换过的画面里真的来了新的人，添在 characters 最后面；第 3 课按位置认人，原来的不能挪；
 *  - 其余所有页面、角色、简介、封面信息、输入、提示词、创建时间等字段逐字段保持原样；
 *  - 不修改传入的 baseDraft；若没有任何字段实际变化，返回深拷贝且版本号与更新时间不变。
 *
 * @param {object} baseDraft 原绘本草稿
 * @param {object} patchJson 模型返回的局部补丁对象
 * @param {object} scope PicturebookReviseScope
 * @returns {{ draft: object, changedParts: string[] }}
 */
export function applyScopedRevision(baseDraft, patchJson, scope) {
  if (!isPlainObject(baseDraft)) {
    throw new TypeError('baseDraft 必须是有效的绘本草稿。');
  }
  if (!Array.isArray(baseDraft.pages) || baseDraft.pages.length === 0) {
    throw new TypeError('baseDraft.pages 不能为空。');
  }
  const next = deepClone(baseDraft);
  const patch = isPlainObject(patchJson) ? patchJson : {};
  const srcScope = isPlainObject(scope) ? scope : {};
  const targets = Array.isArray(srcScope.targets)
    ? uniqueStrings(
        srcScope.targets
          .map((item) => String(item ?? '').trim())
          .filter((item) => REVISE_TARGET_SET.has(item)),
      )
    : [];
  const pageIndexOf = new Map();
  next.pages.forEach((page, index) => {
    const n = Number(page && page.pageNumber);
    if (Number.isInteger(n)) pageIndexOf.set(n, index);
  });
  const scopedPages = new Set();
  if (Array.isArray(srcScope.pageNumbers)) {
    for (const raw of srcScope.pageNumbers) {
      const n = Number(raw);
      if (Number.isInteger(n) && pageIndexOf.has(n)) scopedPages.add(n);
    }
  }
  const changedParts = [];
  const mark = (part) => {
    if (!changedParts.includes(part)) changedParts.push(part);
  };

  if (targets.includes('title') && hasOwn(patch, 'title')) {
    const value = cleanLine(patch.title, PICTUREBOOK_FIELD_LIMITS.title);
    if (value && value !== next.title) {
      next.title = value;
      mark('title');
    }
  }

  if (targets.includes('backcover') && hasOwn(patch, 'backCoverNote')) {
    const value = cleanMultiline(patch.backCoverNote, PICTUREBOOK_FIELD_LIMITS.backCoverNote);
    if (value && value !== next.backCoverNote) {
      next.backCoverNote = value;
      mark('backCoverNote');
    }
  }

  const allowText = targets.includes('text');
  const allowInterior = targets.includes('interior');
  const patchPages = Array.isArray(patch.pages) ? patch.pages : [];
  const newcomers = newcomersIn(patch, next.characters ?? [], PICTUREBOOK_FIELD_LIMITS.maxCast);
  const arrived = new Set();
  if (allowText || allowInterior) {
    for (const rawPage of patchPages) {
      if (!isPlainObject(rawPage)) continue;
      const pageNumber = Number(rawPage.pageNumber);
      if (!Number.isInteger(pageNumber)) continue;
      const index = pageIndexOf.get(pageNumber);
      if (index === undefined) continue;
      const explicitlyScoped = scopedPages.has(pageNumber);
      // 指定了页码时只允许改动这些页；未指定页码时，仅 text 范围可作用于全部页面。
      const canText = allowText && (explicitlyScoped || scopedPages.size === 0);
      const canInterior = allowInterior && explicitlyScoped;
      if (!canText && !canInterior) continue;
      const targetPage = next.pages[index];
      if (canText) {
        if (hasOwn(rawPage, 'sceneTitle')) {
          const value = cleanLine(rawPage.sceneTitle, PICTUREBOOK_FIELD_LIMITS.sceneTitle);
          if (value && value !== targetPage.sceneTitle) {
            targetPage.sceneTitle = value;
            mark(`pages[${pageNumber}].sceneTitle`);
          }
        }
        if (hasOwn(rawPage, 'text')) {
          const value = cleanMultiline(rawPage.text, PICTUREBOOK_FIELD_LIMITS.pageText);
          if (value && value !== targetPage.text) {
            targetPage.text = value;
            mark(`pages[${pageNumber}].text`);
          }
        }
      }
      const isNewText = targetPage.text !== baseDraft.pages[index].text;
      if ((canInterior || (isNewText && isUndrawn(targetPage))) && hasOwn(rawPage, 'visualDescription')) {
        const value = cleanLine(rawPage.visualDescription, PICTUREBOOK_FIELD_LIMITS.visualDescription);
        if (value && value !== targetPage.visualDescription) {
          targetPage.visualDescription = value;
          mark(`pages[${pageNumber}].visualDescription`);
          // 谁在画面里、在哪儿，说的是旧画面：跟着换，没说就不留
          const stage = withNewcomers(stageOf(rawPage, [...(next.characters ?? []), ...newcomers]), targetPage.text, newcomers);
          if (stage) targetPage.stage = stage;
          else delete targetPage.stage;
          for (const one of newcomers) if (comesIn(one, stage, targetPage.text)) arrived.add(one);
        }
      }
      if (canInterior) {
        if (hasOwn(rawPage, 'mood')) {
          const value = cleanLine(rawPage.mood, PICTUREBOOK_FIELD_LIMITS.mood);
          if (value && value !== (targetPage.mood ?? '')) {
            targetPage.mood = value;
            mark(`pages[${pageNumber}].mood`);
          }
        }
        if (hasOwn(rawPage, 'camera')) {
          const value = cleanLine(rawPage.camera, PICTUREBOOK_FIELD_LIMITS.camera);
          if (value && value !== (targetPage.camera ?? '')) {
            targetPage.camera = value;
            mark(`pages[${pageNumber}].camera`);
          }
        }
        if (hasOwn(rawPage, 'placeholderColor')) {
          const existing = normalizeHexColor(targetPage.placeholderColor, '');
          const value = normalizeHexColor(rawPage.placeholderColor, '');
          if (value && value !== existing) {
            targetPage.placeholderColor = value;
            mark(`pages[${pageNumber}].placeholderColor`);
          }
        }
      }
    }
  }

  if (arrived.size > 0) {
    next.characters = [...(next.characters ?? []), ...arrived];
    for (const { name } of arrived) mark(`characters[${name}]`);
  }

  if (changedParts.length > 0) {
    const version =
      Number.isInteger(baseDraft.version) && baseDraft.version >= 1 ? baseDraft.version : 1;
    next.version = version + 1;
    next.updatedAt = new Date().toISOString();
  }
  return { draft: next, changedParts };
}

const PAGE_FIELD_LABELS = {
  sceneTitle: '场景标题',
  text: '文字',
  visualDescription: '画面描述',
  mood: '氛围',
  camera: '镜头',
  placeholderColor: '页面配色',
};

/** 把 changedParts 转成儿童可读的中文短语。 */
export function describeChangedParts(changedParts) {
  const labels = [];
  for (const part of Array.isArray(changedParts) ? changedParts : []) {
    let label = '';
    if (part === 'title') label = '书名';
    else if (part === 'backCoverNote') label = '封底寄语';
    else if (/^characters\[.+\]$/.test(part)) label = `角色表（添了${part.slice(11, -1)}）`;
    else {
      const match = /^pages\[(\d+)\]\.([A-Za-z]+)$/.exec(String(part));
      if (match) {
        const fieldLabel = PAGE_FIELD_LABELS[match[2]] || '';
        label = `第${match[1]}页${fieldLabel}`;
      }
    }
    if (label && !labels.includes(label)) labels.push(label);
  }
  if (labels.length === 0) return '';
  if (labels.length <= 4) return labels.join('、');
  return `${labels.slice(0, 4).join('、')}等`;
}

/** 新建成功摘要（儿童可读中文，不泄露内部信息）。 */
export function buildGenerateSummary(draft) {
  const title = draft && typeof draft.title === 'string' ? draft.title : '我的原创绘本';
  const count = draft && Array.isArray(draft.pages) ? draft.pages.length : 0;
  return `已为你写好《${title}》的故事和 ${count} 页分镜！`;
}

/** 修稿成功摘要（儿童可读中文，不泄露内部信息）。 */
export function buildReviseSummary(draft, changedParts) {
  const title = draft && typeof draft.title === 'string' ? draft.title : '我的原创绘本';
  const desc = describeChangedParts(changedParts);
  const version = draft && Number.isInteger(draft.version) ? draft.version : 1;
  if (desc) return `已修改${desc}，把《${title}》更新为第 ${version} 版！`;
  return `已把《${title}》更新为第 ${version} 版！`;
}

export default {
  PICTUREBOOK_ADAPTER_ID,
  PICTUREBOOK_FIELD_LIMITS,
  normalizeHexColor,
  normalizeFormInput,
  normalizeReviseScope,
  buildPicturebookGenerateMessages,
  buildPicturebookReviseMessages,
  parsePicturebookJson,
  normalizeGeneratedFields,
  createDraftId,
  createSourceArtifactId,
  buildPicturebookDraft,
  applyScopedRevision,
  describeChangedParts,
  buildGenerateSummary,
  buildReviseSummary,
};
