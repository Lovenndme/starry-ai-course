/**
 * 第二课原创绘本创作台：纯状态机、对话意图识别与单飞互斥逻辑。
 *
 * 约定：
 * - 不依赖 React、DOM、样式、网络或本地存储，所有函数均为确定性纯逻辑（互斥锁除外）。
 * - 状态与文案全部面向儿童，不出现技术词，也不引导用户寻找右上角按钮。
 */

export type StudioStage =
  | "collecting"
  | "confirm-story"
  | "story-ready-confirm-draw"
  | "drawing"
  | "partial-missing"
  | "complete-ready"
  | "legacy-short";

export interface DeriveStudioStageParams {
  hasDraft: boolean;
  isLegacyShort: boolean;
  isChecklistConfirmed: boolean;
  isGeneratingStory: boolean;
  isGeneratingImages: boolean;
  redrawingTarget: string | number | null;
  readyImageCount: number;
  totalImageCount: number;
  imageGenerationState?: string;
}

/**
 * 推导当前创作台所处阶段。
 *
 * 优先级：
 * 1. 正在生成故事 / 正在绘制插画 / 正在单页重画 -> drawing
 * 2. 还没有故事初稿 -> confirm-story（清单已确认）或 collecting（尚未确认）
 * 3. 早期短绘本 -> legacy-short
 * 4. 插画全部完成 -> complete-ready
 * 5. 已有部分插画但未齐 -> partial-missing
 * 6. 其余（故事已就绪） -> story-ready-confirm-draw
 */
export function deriveStudioStage(params: DeriveStudioStageParams): StudioStage {
  const redrawingTarget: unknown = params.redrawingTarget;
  if (
    params.isGeneratingStory ||
    params.isGeneratingImages ||
    (redrawingTarget !== null && redrawingTarget !== undefined)
  ) {
    return "drawing";
  }

  if (!params.hasDraft) {
    return params.isChecklistConfirmed ? "confirm-story" : "collecting";
  }

  if (params.isLegacyShort) {
    return "legacy-short";
  }

  const totalRaw = Number(params.totalImageCount);
  const readyRaw = Number(params.readyImageCount);
  const total = Number.isFinite(totalRaw) ? totalRaw : 0;
  const ready = Number.isFinite(readyRaw) ? readyRaw : 0;

  if (
    total > 0 &&
    ready >= total &&
    params.imageGenerationState === "complete"
  ) {
    return "complete-ready";
  }

  if (ready > 0 && ready < total) {
    return "partial-missing";
  }

  return "story-ready-confirm-draw";
}

export type StudioInputIntent =
  | { kind: "confirm-draw" }
  | { kind: "fill-missing" }
  | { kind: "confirm-story" }
  | { kind: "revise-text"; raw: string }
  | {
      kind: "redraw-page";
      target: "cover" | "backcover" | number;
      instruction: string;
    }
  | { kind: "blocked-negation"; message: string }
  | { kind: "blocked-question"; message: string }
  | { kind: "noop" };

export interface PrimaryActionDescriptor {
  visible: boolean;
  action: "generate-story" | "draw-all" | "fill-missing" | "none";
  label: string;
  disabled: boolean;
  hint?: string;
}

export interface SingleFlightGuard {
  isBusy(): boolean;
  run<T>(
    task: () => Promise<T>,
  ): Promise<{ started: true; value: T } | { started: false }>;
}

const BLOCKED_NEGATION_MESSAGE =
  "好的，先不开始画。已经画好的内容都会保留，等你准备好了再告诉我。";
const BLOCKED_QUESTION_MESSAGE =
  "看出来你还有点拿不准，我先不开始画。确认要开始的时候，直接告诉我「确认生成」或「开始画吧」。";

const REDRAW_LEADING_NOISE_RE =
  /^(?:请|麻烦|帮我|帮忙|给我|把|将|这个|这张|这页|那一?页|的|一下|成|为|画成|改成|换成|变成|弄成|调成|得|画一?下)+/u;
const REDRAW_TRAILING_NOISE_RE =
  /(?:吧|哦|呀|啊|呢|嘛|啦|一下|好吗|行吗|可以吗|谢谢)+$/u;

const PAIRED_QUOTE_RE =
  /"[^"]+"|“[^”]+”|'[^']+'|‘[^’]+’|「[^」]+」|『[^』]+』|＂[^＂]+＂/;
const GENERAL_EDIT_RE =
  /(?:把|将)[^，,。；;！!？?\n]{1,24}?(?:改成|改为|换成|换为|写成|写为|修改为|替换为|变成|调整成)/;
const TEXT_EDIT_SCOPE_RE =
  /书名|标题|题名|《[^》]+》|封底|寄语|封面|书皮|台词|正文|文字|句子|段落|故事|简介|内容|结尾|开头|对话|昵称|年龄|画风|页数|模式|第\s*(?:\d+|[零〇一二两三四五六七八九十百]+)\s*页|(?:这|那|该|某一?|最后|第一)页|所有页|每一?页/;
const EDIT_VERB_RE =
  /改成|改为|改一下|改一改|改掉|改写|改好|改(?:书名|标题|题名|封面|封底|台词|正文|文字|故事|内容|寄语|画面|插画|名字|页数|画风)|修改|更改|换成|换为|写成|写为|替换为?|编辑|调整|更新为|变更为|重写/;
const REDRAW_TEXT_EDIT_NOUN_RE =
  /书名|标题|题名|台词|正文|文字|句子|段落|对话|寄语/;
const NEGATED_TEXT_EDIT_RE =
  /(?:先别|暂时别|(?<![特分区类级个性能告离差辨鉴派])别|不要|不用|不必|勿|无需|无须|切勿)[^，,。；;！!？?\n]{0,8}(?:改|修改|动)(?:文字|台词|正文|原文|内容|书名|标题|封底|寄语)/;

const DRAW_ACTION_RE =
  /生成|绘制|重画|重新画|重绘|补画|补齐|配图|出图|生图|作画|创作|重试|写故事|写绘本|确认(?:生成|创作|故事|绘制|开始|绘本)|(?<![图漫动绘插笔])画(?![面风家册卷像廊板布质框作])/;
const QUESTION_TONE_RE =
  /[?？]|吗|能不能|要不要|是不是|可不可以|能否|是否|可否|行不行|好不好|该不该|会不会|有没有|怎么|如何|为什么|为何|什么时候|哪(?:里|个|些|一?页|张|幅|儿|天|次|本|位|种)|多少|行吗|成吗|对吗|好吗|用不用|需不需要|画不画|生成不生成|写不写|(?:可以|能不能|可不可以|行|能)[^?？\n]{0,16}么(?=[？?。!！\s]|$)/;
const NEGATION_DRAW_RE =
  /(?:先别|暂时别|暂别|(?<![特分区类级个性能告离差辨鉴派])别(?:再)?|暂时不要|暂不要|先不要|不要|不用|不必|不想|不打算|不准备|不急着|不急|勿|甭|莫|没打算|没想|无需|无须|禁止|停止|暂停|终止|先不|暂不|暂时不|不)(?:急着|着急|那么快|这么快|马上|立刻|现在|先|再|开始|继续|直接|去|来|帮我|帮忙|给我|把|将|整本|全书|全部|所有|重新|确认|进行|忙着|要|想|需要|一起|第\s*(?:\d+|[零〇一二两三四五六七八九十百]+)\s*页|封面|封底|插画|图片|绘本|画面|一下)*?(?:画|绘制|重画|重新画|重绘|生成|补画|补齐|配图|出图|生图|作画|创作|重试|写故事|写绘本)/;

const CONFIRM_DRAW_PHRASES = new Set([
  "确认生成",
  "开始画吧",
  "开始画",
  "画吧",
  "开始绘制",
  "画插画",
  "绘制全书",
  "确认绘制",
  "开始生成插画",
]);

const FILL_MISSING_PHRASES = new Set([
  "补齐缺页",
  "继续画",
  "补画",
  "重试",
  "确认生成",
  "开始画吧",
]);

const CONFIRM_STORY_PHRASES = new Set([
  "确认生成",
  "确认创作",
  "确认绘本",
  "确认故事",
  "确认开始",
  "确认并开始",
  "确认",
  "开始创作",
  "开始创作绘本",
  "开始创作故事",
  "开始生成",
  "开始生成绘本",
  "开始写故事",
  "开始写绘本",
  "开始吧",
  "可以开始了",
  "现在开始",
  "写故事",
  "写绘本",
  "生成绘本",
  "创作绘本",
  // 清单确认后，孩子也可能直接用「开始画」表达愿意开工。
  "开始画吧",
  "开始画",
  "画吧",
  "开始绘制",
  "画插画",
  "绘制全书",
  "确认绘制",
  "开始生成插画",
]);

const REDRAW_VERB_RE = /重新绘制|重新画|重画|重绘/;
const PAGE_TOKEN_SOURCE = "第\\s*([0-9]+|[零〇一二两三四五六七八九十百]+)\\s*页";

const CN_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parsePageNumber(token: string): number {
  const cleaned = token.trim();
  if (/^[0-9]+$/.test(cleaned)) {
    const value = Number.parseInt(cleaned, 10);
    return Number.isFinite(value) ? value : Number.NaN;
  }
  if (!cleaned) return Number.NaN;

  let total = 0;
  let current = 0;
  for (const ch of cleaned) {
    if (ch in CN_DIGITS) {
      current = CN_DIGITS[ch];
    } else if (ch === "十") {
      total += (current || 1) * 10;
      current = 0;
    } else if (ch === "百") {
      total += (current || 1) * 100;
      current = 0;
    } else {
      return Number.NaN;
    }
  }
  return total + current;
}

interface RedrawTargetMatch {
  target: "cover" | "backcover" | number;
  token: string;
  index: number;
  valid: boolean;
}

function collectRedrawTargets(
  text: string,
  maxPages: number,
): RedrawTargetMatch[] {
  const matches: RedrawTargetMatch[] = [];

  const pageRe = new RegExp(PAGE_TOKEN_SOURCE, "g");
  let pageMatch: RegExpExecArray | null;
  while ((pageMatch = pageRe.exec(text)) !== null) {
    const page = parsePageNumber(pageMatch[1]);
    const valid =
      Number.isInteger(page) && page >= 1 && page <= maxPages;
    matches.push({
      target: valid ? page : Number.NaN,
      token: pageMatch[0],
      index: pageMatch.index,
      valid,
    });
  }

  const backCoverRe = /封底/g;
  let backMatch: RegExpExecArray | null;
  while ((backMatch = backCoverRe.exec(text)) !== null) {
    matches.push({
      target: "backcover",
      token: backMatch[0],
      index: backMatch.index,
      valid: true,
    });
  }

  const coverRe = /封面|书皮/g;
  let coverMatch: RegExpExecArray | null;
  while ((coverMatch = coverRe.exec(text)) !== null) {
    matches.push({
      target: "cover",
      token: coverMatch[0],
      index: coverMatch.index,
      valid: true,
    });
  }

  return matches.sort((a, b) => a.index - b.index);
}

function extractRedrawInstruction(text: string, token: string, index: number): string {
  let rest = `${text.slice(0, index)} ${text.slice(index + token.length)}`;
  rest = rest.replace(REDRAW_VERB_RE, " ");
  rest = rest.replace(/[，,。；;！!？?：:、…\s]+/g, "");

  for (let i = 0; i < 6; i += 1) {
    const before = rest;
    rest = rest.replace(REDRAW_LEADING_NOISE_RE, "");
    rest = rest.replace(REDRAW_TRAILING_NOISE_RE, "");
    if (rest === before) break;
  }

  if (/^(?:的?插画|插图|画面|图片|配图)$/u.test(rest)) {
    return "";
  }
  return rest.trim().slice(0, 600);
}

function getConfirmationVariants(text: string): string[] {
  let base = text.replace(/\s+/g, "");
  base = base.replace(/[。.!！~～，,、；;：:…]+$/u, "");
  base = base.replace(/[。.!！~～，,、；;：:…]+$/u, "");
  const variants = base ? [base] : [];
  const withoutParticle = base.replace(/[吧呀啊哦啦嘛]+$/u, "");
  if (withoutParticle && withoutParticle !== base) {
    variants.push(withoutParticle);
  }
  return variants;
}

function phraseMatch(
  variants: string[],
  phrases: Set<string>,
): boolean {
  return variants.some((variant) => phrases.has(variant));
}

/**
 * 把创作台输入框中的一句话分类为明确意图。
 *
 * 最高优先级防误触发：
 * 1. 引号内容 / 明确的页文字、书名、封底等修改 -> revise-text
 * 2. 疑问语气且涉及生成或绘制 -> blocked-question
 * 3. 否定词且涉及生成或绘制 -> blocked-negation
 * 4. 明确单页重画 -> redraw-page
 * 5. 仅在各自阶段匹配明确正向确认短语；错阶段一律 noop
 * 6. 其余落入 revise-text
 */
export function classifyStudioInput(
  text: string,
  stage: StudioStage,
  maxPages?: number,
): StudioInputIntent {
  const rawInput = typeof text === "string" ? text : "";
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { kind: "noop" };
  }

  const limit =
    typeof maxPages === "number" &&
    Number.isInteger(maxPages) &&
    maxPages > 0
      ? Math.min(maxPages, 200)
      : 20;

  // 规则 a：引号包裹或明确文字修改，绝不触发生图。
  // 明确重画动词出现时，「改成某画面」属于重画描述，而不是文字修改；
  // 但引号内容、明确文字/书名/台词等修改以及「不要改文字」仍按上文规则区分。
  const hasRedrawVerb = REDRAW_VERB_RE.test(trimmed);
  const hasExplicitEdit =
    GENERAL_EDIT_RE.test(trimmed) ||
    (TEXT_EDIT_SCOPE_RE.test(trimmed) && EDIT_VERB_RE.test(trimmed));
  const hasRedrawTextEdit =
    hasRedrawVerb &&
    REDRAW_TEXT_EDIT_NOUN_RE.test(trimmed) &&
    EDIT_VERB_RE.test(trimmed) &&
    !NEGATED_TEXT_EDIT_RE.test(trimmed);
  if (
    PAIRED_QUOTE_RE.test(trimmed) ||
    (hasExplicitEdit && (!hasRedrawVerb || hasRedrawTextEdit))
  ) {
    return { kind: "revise-text", raw: trimmed };
  }

  // 规则 c：疑问语气且涉及生成/绘制，一律拦截为提问。
  if (QUESTION_TONE_RE.test(trimmed) && DRAW_ACTION_RE.test(trimmed)) {
    return { kind: "blocked-question", message: BLOCKED_QUESTION_MESSAGE };
  }

  // 规则 b：明显否定词且涉及生成/绘制，一律拦截为否定。
  if (NEGATION_DRAW_RE.test(trimmed)) {
    return { kind: "blocked-negation", message: BLOCKED_NEGATION_MESSAGE };
  }

  // 规则 d：明确指定单页重画。
  if (REDRAW_VERB_RE.test(trimmed)) {
    const targets = collectRedrawTargets(trimmed, limit);
    if (targets.length === 1 && targets[0].valid) {
      const only = targets[0];
      return {
        kind: "redraw-page",
        target: only.target,
        instruction: extractRedrawInstruction(
          trimmed,
          only.token,
          only.index,
        ),
      };
    }
  }

  const variants = getConfirmationVariants(trimmed);
  const isConfirmDraw = phraseMatch(variants, CONFIRM_DRAW_PHRASES);
  const isFillMissing = phraseMatch(variants, FILL_MISSING_PHRASES);
  const isConfirmStory = phraseMatch(variants, CONFIRM_STORY_PHRASES);

  switch (stage) {
    case "story-ready-confirm-draw":
      if (isConfirmDraw) return { kind: "confirm-draw" };
      if (isFillMissing || isConfirmStory) return { kind: "noop" };
      break;
    case "partial-missing":
      if (isFillMissing) return { kind: "fill-missing" };
      if (isConfirmDraw || isConfirmStory) return { kind: "noop" };
      break;
    case "confirm-story":
      if (isConfirmStory) return { kind: "confirm-story" };
      if (isConfirmDraw || isFillMissing) return { kind: "noop" };
      break;
    default:
      // collecting / drawing / complete-ready / legacy-short：
      // 正向确认短语绝不触发任何生成或重画。
      if (isConfirmDraw || isFillMissing || isConfirmStory) {
        return { kind: "noop" };
      }
      break;
  }

  return { kind: "revise-text", raw: trimmed };
}

function safeCount(value: number): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
}

/**
 * 给出创作台唯一主按钮的描述，保证语义单一、儿童可读，
 * 文案不出现技术词，也不引导去寻找右上角按钮。
 */
export function getPrimaryActionDescriptor(
  stage: StudioStage,
  params: { readyCount: number; totalCount: number; imageDisabled?: boolean },
): PrimaryActionDescriptor {
  const ready = safeCount(params.readyCount);
  const total = safeCount(params.totalCount);
  const imageDisabled = Boolean(params.imageDisabled);

  switch (stage) {
    case "collecting":
      return {
        visible: false,
        action: "none",
        label: "完成故事清单",
        disabled: true,
        hint: "先在左边和小蓝一起说说故事想法吧。",
      };
    case "confirm-story":
      return {
        visible: true,
        action: "generate-story",
        label: "开始创作绘本",
        disabled: false,
        hint: "清单已经确认好啦，现在就开始写故事和分镜。",
      };
    case "story-ready-confirm-draw":
      return {
        visible: true,
        action: "draw-all",
        label: "绘制全书插画",
        disabled: imageDisabled,
        hint: imageDisabled
          ? "插画绘制暂未开启，可以稍后再试一次。"
          : "故事已经准备好啦，现在可以为全书画上插画。",
      };
    case "drawing":
      return {
        visible: true,
        action: "none",
        label: "正在认真创作中…",
        disabled: true,
        hint: "请稍等一会儿，已经完成的内容都会保留。",
      };
    case "partial-missing": {
      const missing = Math.max(0, total - ready);
      return {
        visible: true,
        action: "fill-missing",
        label: "补齐缺页",
        disabled: imageDisabled,
        hint: imageDisabled
          ? "插画绘制暂未开启，可以稍后再试一次。"
          : `还有 ${missing} 张插画待补齐，点这里只补剩下的页面。`,
      };
    }
    case "complete-ready":
      return {
        visible: false,
        action: "none",
        label: "全书插画已完成",
        disabled: true,
        hint: `全书 ${total} 张插画都画好啦，可以翻页欣赏，也可以在故事与分镜里单独重画某一页。`,
      };
    case "legacy-short":
      return {
        visible: false,
        action: "none",
        label: "保留原来的绘本",
        disabled: true,
        hint: "这本早期绘本页数较少，原来的故事和插画都会好好保留，可以在下面改文字。",
      };
    default:
      return {
        visible: false,
        action: "none",
        label: "绘本创作台",
        disabled: true,
      };
  }
}

/**
 * 单飞互斥守卫：双击、连续回车或重入时，同一时刻只执行一次任务。
 * 任务正常结束、抛错或异步拒绝后都会在 finally 中自动释放。
 */
export function createSingleFlightGuard(): SingleFlightGuard {
  let busy = false;
  return {
    isBusy: () => busy,
    async run<T>(
      task: () => Promise<T>,
    ): Promise<{ started: true; value: T } | { started: false }> {
      if (busy) return { started: false };
      busy = true;
      try {
        const value = await task();
        return { started: true, value };
      } finally {
        busy = false;
      }
    },
  };
}
