import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  classifyStudioInput,
  createSingleFlightGuard,
  deriveStudioStage,
  getPrimaryActionDescriptor,
} from "../src/lib/picturebook/studioFlow.ts";

const ALL_STAGES = [
  "collecting",
  "confirm-story",
  "story-ready-confirm-draw",
  "drawing",
  "partial-missing",
  "complete-ready",
  "legacy-short",
];

const STAGE_BASE = {
  hasDraft: true,
  isLegacyShort: false,
  isChecklistConfirmed: false,
  isGeneratingStory: false,
  isGeneratingImages: false,
  redrawingTarget: null,
  readyImageCount: 0,
  totalImageCount: 12,
  imageGenerationState: "idle",
};

const FORBIDDEN_COPY = /右上角|DOM|CSS|API|token|状态机|接口|异步|并发|单飞|补丁/i;

describe("deriveStudioStage 阶段推导", () => {
  test("无初稿时按清单是否确认区分 collecting 与 confirm-story", () => {
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        hasDraft: false,
        isChecklistConfirmed: false,
      }),
      "collecting",
    );
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        hasDraft: false,
        isChecklistConfirmed: true,
      }),
      "confirm-story",
    );
  });

  test("无初稿优先级高于短绘本与完成状态", () => {
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        hasDraft: false,
        isChecklistConfirmed: false,
        isLegacyShort: true,
        readyImageCount: 12,
        totalImageCount: 12,
        imageGenerationState: "complete",
      }),
      "collecting",
    );
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        hasDraft: false,
        isChecklistConfirmed: true,
        isLegacyShort: true,
        readyImageCount: 12,
        totalImageCount: 12,
        imageGenerationState: "complete",
      }),
      "confirm-story",
    );
  });

  test("正在写故事、画插画或单页重画时一律优先 drawing", () => {
    const completeBase = {
      ...STAGE_BASE,
      readyImageCount: 12,
      totalImageCount: 12,
      imageGenerationState: "complete",
    };
    const busyCases = [
      { ...completeBase, isGeneratingStory: true },
      { ...completeBase, isGeneratingImages: true },
      { ...completeBase, redrawingTarget: "cover" },
      { ...completeBase, redrawingTarget: "backcover" },
      { ...completeBase, redrawingTarget: 3 },
      { ...completeBase, redrawingTarget: 0 },
      {
        ...STAGE_BASE,
        hasDraft: false,
        isChecklistConfirmed: true,
        isGeneratingStory: true,
      },
      {
        ...STAGE_BASE,
        hasDraft: false,
        isChecklistConfirmed: false,
        isGeneratingImages: true,
      },
      {
        ...STAGE_BASE,
        isLegacyShort: true,
        redrawingTarget: 2,
      },
    ];
    for (const params of busyCases) {
      assert.equal(deriveStudioStage(params), "drawing");
    }
  });

  test("短绘本优先于插画完成与缺页状态", () => {
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        isLegacyShort: true,
        readyImageCount: 12,
        totalImageCount: 12,
        imageGenerationState: "complete",
      }),
      "legacy-short",
    );
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        isLegacyShort: true,
        readyImageCount: 2,
        totalImageCount: 12,
        imageGenerationState: "partial",
      }),
      "legacy-short",
    );
  });

  test("全书画完且状态 complete 才进入 complete-ready", () => {
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        readyImageCount: 12,
        totalImageCount: 12,
        imageGenerationState: "complete",
      }),
      "complete-ready",
    );
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        readyImageCount: 13,
        totalImageCount: 12,
        imageGenerationState: "complete",
      }),
      "complete-ready",
    );
    // 数量齐了但状态仍不是 complete，不冒充完成态。
    for (const state of ["idle", "partial", "error", "disabled", undefined]) {
      assert.equal(
        deriveStudioStage({
          ...STAGE_BASE,
          readyImageCount: 12,
          totalImageCount: 12,
          imageGenerationState: state,
        }),
        "story-ready-confirm-draw",
      );
    }
    // total 为 0 时即使状态是 complete 也不算全书画完。
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        readyImageCount: 0,
        totalImageCount: 0,
        imageGenerationState: "complete",
      }),
      "story-ready-confirm-draw",
    );
  });

  test("已有部分插画但未齐进入 partial-missing，边界清晰", () => {
    for (const state of ["idle", "partial", "complete", "error", undefined]) {
      assert.equal(
        deriveStudioStage({
          ...STAGE_BASE,
          readyImageCount: 5,
          totalImageCount: 12,
          imageGenerationState: state,
        }),
        "partial-missing",
      );
    }
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        readyImageCount: 1,
        totalImageCount: 12,
      }),
      "partial-missing",
    );
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        readyImageCount: 11,
        totalImageCount: 12,
      }),
      "partial-missing",
    );
    // 缺页但总数异常为 0，不落入 partial-missing。
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        readyImageCount: 3,
        totalImageCount: 0,
      }),
      "story-ready-confirm-draw",
    );
  });

  test("有初稿、未在忙碌、未进入完成或缺页时停留在待确认绘制", () => {
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        readyImageCount: 0,
        totalImageCount: 12,
      }),
      "story-ready-confirm-draw",
    );
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        readyImageCount: 0,
        totalImageCount: 0,
        imageGenerationState: undefined,
      }),
      "story-ready-confirm-draw",
    );
  });

  test("异常数量输入不会崩溃且回落到安全阶段", () => {
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        readyImageCount: Number.NaN,
        totalImageCount: 12,
      }),
      "story-ready-confirm-draw",
    );
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        readyImageCount: 3,
        totalImageCount: Number.NaN,
      }),
      "story-ready-confirm-draw",
    );
  });

  test("缺失的 redrawingTarget 不冒充正在重画", () => {
    assert.equal(
      deriveStudioStage({
        ...STAGE_BASE,
        redrawingTarget: undefined,
      }),
      "story-ready-confirm-draw",
    );
  });
});

describe("classifyStudioInput 正向确认", () => {
  test("待确认绘制阶段的全部明确确认短语只返回 confirm-draw", () => {
    const phrases = [
      "确认生成",
      "开始画吧",
      "开始画",
      "画吧",
      "开始绘制",
      "画插画",
      "绘制全书",
      "确认绘制",
      "开始生成插画",
      "确认生成！",
      " 开始画吧。 ",
      "确认生成！！！",
      "画吧～",
    ];
    for (const text of phrases) {
      assert.deepEqual(
        classifyStudioInput(text, "story-ready-confirm-draw"),
        { kind: "confirm-draw" },
        `应确认绘制：${text}`,
      );
    }
  });

  test("缺页阶段仅补画短语返回 fill-missing，不误触发整本重画", () => {
    const phrases = [
      "补齐缺页",
      "继续画",
      "补画",
      "重试",
      "确认生成",
      "开始画吧",
      "补齐缺页吧！",
      "重试。",
      "开始画吧~",
    ];
    for (const text of phrases) {
      assert.deepEqual(
        classifyStudioInput(text, "partial-missing"),
        { kind: "fill-missing" },
        `应补齐缺页：${text}`,
      );
    }
  });

  test("确认故事阶段只返回 confirm-story", () => {
    const phrases = [
      "确认生成",
      "开始创作",
      "开始创作绘本",
      "确认创作",
      "开始写故事",
      "开始生成绘本",
      "确认",
      "开始吧",
      "开始画吧",
      "开始创作绘本！",
    ];
    for (const text of phrases) {
      assert.deepEqual(
        classifyStudioInput(text, "confirm-story"),
        { kind: "confirm-story" },
        `应确认故事：${text}`,
      );
    }
  });

  test("drawing / complete-ready / collecting / legacy-short 下确认短语一律 noop", () => {
    const phrases = ["确认生成", "开始画吧", "画吧", "开始绘制", "开始生成插画"];
    for (const stage of [
      "drawing",
      "complete-ready",
      "collecting",
      "legacy-short",
    ]) {
      for (const text of phrases) {
        assert.deepEqual(
          classifyStudioInput(text, stage),
          { kind: "noop" },
          `${stage} 不应因「${text}」重新生成`,
        );
      }
    }
  });

  test("错阶段的确认短语不会跨阶段误触发", () => {
    const wrongStageCases = [
      ["story-ready-confirm-draw", "补齐缺页"],
      ["story-ready-confirm-draw", "继续画"],
      ["story-ready-confirm-draw", "补画"],
      ["story-ready-confirm-draw", "重试"],
      ["story-ready-confirm-draw", "开始创作绘本"],
      ["partial-missing", "开始画"],
      ["partial-missing", "画吧"],
      ["partial-missing", "开始绘制"],
      ["partial-missing", "开始创作"],
      ["partial-missing", "确认"],
      ["confirm-story", "补齐缺页"],
      ["confirm-story", "重试"],
      ["confirm-story", "继续画"],
      ["confirm-story", "补画"],
      ["collecting", "确认"],
    ];
    for (const [stage, text] of wrongStageCases) {
      assert.deepEqual(
        classifyStudioInput(text, stage),
        { kind: "noop" },
        `${stage} 下「${text}」应为 noop`,
      );
    }
  });

  test("非确认的正常修改仍落入 revise-text", () => {
    for (const stage of ALL_STAGES) {
      assert.deepEqual(
        classifyStudioInput("把第2页文字再写有趣一点", stage),
        { kind: "revise-text", raw: "把第2页文字再写有趣一点" },
      );
    }
  });
});

describe("classifyStudioInput 引号与明确文字修改最高优先级", () => {
  const REVISION_TEXTS = [
    "把第3页改为“确认生成”",
    '把第3页改为"开始画吧"',
    "第2页台词改成开始画吧",
    "第2页文字改成确认生成",
    "书名改成确认生成",
    "标题改为开始画吧",
    "把封底寄语改成确认生成",
    "把封面改成确认生成",
    "把第3页改为确认生成",
    "“确认生成”",
    "‘开始画吧’",
    "「补齐缺页」",
    "把《小猫》改成确认生成",
    "第2页台词改成不要生成",
    "把第3页改成可以生成吗？",
    "把第3页改为开始画吧？",
    "书名叫《开始画吧》",
  ];

  test("引号与目标文字修改在所有阶段只返回 revise-text，绝不触发生图", () => {
    for (const stage of ALL_STAGES) {
      for (const text of REVISION_TEXTS) {
        const result = classifyStudioInput(text, stage);
        assert.equal(
          result.kind,
          "revise-text",
          `${stage} 下「${text}」应为 revise-text，实际 ${result.kind}`,
        );
        assert.equal(result.raw, text.trim());
      }
    }
  });

  test("含有修改目标时优先于否定与疑问拦截", () => {
    assert.deepEqual(classifyStudioInput("第2页台词改成不要生成", "partial-missing"), {
      kind: "revise-text",
      raw: "第2页台词改成不要生成",
    });
    assert.deepEqual(
      classifyStudioInput("把第3页改为开始画吧？", "story-ready-confirm-draw"),
      { kind: "revise-text", raw: "把第3页改为开始画吧？" },
    );
  });

  test("明确重画指令后附带画面描述仍按单页重画处理", () => {
    assert.deepEqual(
      classifyStudioInput("把第3页重画一下，改成夜晚", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: 3, instruction: "夜晚" },
    );
    assert.deepEqual(
      classifyStudioInput("重画第3页，改成夜晚", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: 3, instruction: "夜晚" },
    );
    assert.deepEqual(
      classifyStudioInput("重画第3页，不要改文字", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: 3, instruction: "不要改文字" },
    );
    assert.deepEqual(
      classifyStudioInput("重画第3页，别改台词", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: 3, instruction: "别改台词" },
    );
    assert.deepEqual(
      classifyStudioInput("重画第3页，文字改成夜晚", "story-ready-confirm-draw"),
      { kind: "revise-text", raw: "重画第3页，文字改成夜晚" },
    );
  });
});

describe("classifyStudioInput 否定与疑问拦截", () => {
  const NEGATION_TEXTS = [
    "先别画",
    "不要生成",
    "不用画",
    "暂不确认生成",
    "别开始画",
    "不想画",
    "暂时不开始绘制",
    "先别重画第3页",
    "不要开始生成插画",
    "别把封面重画",
    "不用补齐缺页",
    "暂时不要创作",
    "先别画封面",
    "不想重试",
    "不用帮我画",
    "别急着生成",
    "不要继续画",
    "先不开始画",
    "暂不开始画",
    "别补画",
    "先别开始画",
    "无需生成",
    "停止生成",
  ];

  test("明显否定词 + 生成/绘制动作一律 blocked-negation", () => {
    for (const stage of [
      "story-ready-confirm-draw",
      "partial-missing",
      "drawing",
      "complete-ready",
    ]) {
      for (const text of NEGATION_TEXTS) {
        const result = classifyStudioInput(text, stage);
        assert.equal(
          result.kind,
          "blocked-negation",
          `${stage} 下「${text}」应为 blocked-negation，实际 ${result.kind}`,
        );
        assert.equal(typeof result.message, "string");
        assert.ok(result.message.length > 0);
        assert.equal(FORBIDDEN_COPY.test(result.message), false);
      }
    }
  });

  const QUESTION_TEXTS = [
    "要不要生成插画？",
    "能不能开始画",
    "可以画插画吗",
    "是不是要确认生成",
    "重画第3页可以吗？",
    "可以重试吗？",
    "现在开始画吗？",
    "要不要补齐缺页？",
    "这本书是不是要开始创作？",
    "重画封面好吗",
    "能不能不要画？",
    "如何重画第3页",
    "画不画？",
    "确认故事可以吗？",
    "现在可以画了吗",
    "是不是该重画第3页了",
    "重画第3页?",
    "可以画么",
    "重画第3页可否",
  ];

  test("疑问语气 + 生成/绘制动作一律 blocked-question（优先于否定）", () => {
    for (const stage of [
      "story-ready-confirm-draw",
      "partial-missing",
      "confirm-story",
      "drawing",
    ]) {
      for (const text of QUESTION_TEXTS) {
        const result = classifyStudioInput(text, stage);
        assert.equal(
          result.kind,
          "blocked-question",
          `${stage} 下「${text}」应为 blocked-question，实际 ${result.kind}`,
        );
        assert.equal(typeof result.message, "string");
        assert.ok(result.message.length > 0);
        assert.equal(FORBIDDEN_COPY.test(result.message), false);
      }
    }
  });

  test("「要不要」不能被误判为「不要」否定", () => {
    assert.equal(
      classifyStudioInput("要不要生成插画？", "story-ready-confirm-draw").kind,
      "blocked-question",
    );
    assert.equal(
      classifyStudioInput("要不要补齐缺页？", "partial-missing").kind,
      "blocked-question",
    );
    assert.equal(
      classifyStudioInput("这本书要不要开始创作？", "confirm-story").kind,
      "blocked-question",
    );
  });

  test("「特别/区别/分别」等含「别」的普通词不会被否定拦截", () => {
    for (const text of ["特别想画", "特别想生成插画", "区别画法", "分别画封面和封底"]) {
      const result = classifyStudioInput(text, "story-ready-confirm-draw");
      assert.equal(result.kind, "revise-text", `「${text}」不能误判为否定`);
    }
  });

  test("仅询问画面/画风/插画/故事本身怎么改，不误判为生成动作", () => {
    const normalEdits = [
      "画面可以改吗？",
      "画风可以改吗？",
      "插画颜色可以改吗？",
      "故事可以改吗？",
      "这本书的标题可以改吗？",
      "可以改书名吗？",
    ];
    for (const text of normalEdits) {
      assert.equal(
        classifyStudioInput(text, "confirm-story").kind,
        "revise-text",
        `「${text}」应是普通修改`,
      );
      assert.equal(
        classifyStudioInput(text, "complete-ready").kind,
        "revise-text",
        `「${text}」在完成态也是普通修改`,
      );
    }
  });
});

describe("classifyStudioInput 单页重画解析", () => {
  test("数字页码、中文数字页码与边界校验", () => {
    assert.deepEqual(classifyStudioInput("重画第3页", "story-ready-confirm-draw"), {
      kind: "redraw-page",
      target: 3,
      instruction: "",
    });
    assert.deepEqual(classifyStudioInput("第4页重新画一下", "partial-missing"), {
      kind: "redraw-page",
      target: 4,
      instruction: "",
    });
    assert.deepEqual(classifyStudioInput("重画第十二页", "complete-ready"), {
      kind: "redraw-page",
      target: 12,
      instruction: "",
    });
    assert.deepEqual(classifyStudioInput("重画第三页", "legacy-short"), {
      kind: "redraw-page",
      target: 3,
      instruction: "",
    });
    assert.deepEqual(
      classifyStudioInput("重画第2页", "story-ready-confirm-draw", 2),
      { kind: "redraw-page", target: 2, instruction: "" },
    );
  });

  test("封面、封底与具体画面指令", () => {
    assert.deepEqual(classifyStudioInput("重新画封面", "story-ready-confirm-draw"), {
      kind: "redraw-page",
      target: "cover",
      instruction: "",
    });
    assert.deepEqual(classifyStudioInput("重画封底", "partial-missing"), {
      kind: "redraw-page",
      target: "backcover",
      instruction: "",
    });
    assert.deepEqual(classifyStudioInput("把封底重画成夜晚", "complete-ready"), {
      kind: "redraw-page",
      target: "backcover",
      instruction: "夜晚",
    });
    assert.deepEqual(
      classifyStudioInput("把第3页重新画成海底世界", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: 3, instruction: "海底世界" },
    );
    assert.deepEqual(classifyStudioInput("把封面重新画成星空", "partial-missing"), {
      kind: "redraw-page",
      target: "cover",
      instruction: "星空",
    });
    assert.deepEqual(
      classifyStudioInput("把第5页重画，加上彩虹", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: 5, instruction: "加上彩虹" },
    );
    assert.deepEqual(
      classifyStudioInput("把第3页重画成夜晚", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: 3, instruction: "夜晚" },
    );
    assert.deepEqual(
      classifyStudioInput("帮我重画第3页", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: 3, instruction: "" },
    );
    assert.deepEqual(
      classifyStudioInput("重画第3页的插画", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: 3, instruction: "" },
    );
    assert.deepEqual(
      classifyStudioInput("把封面重画成夜晚", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: "cover", instruction: "夜晚" },
    );
    assert.deepEqual(
      classifyStudioInput("重画第20页", "story-ready-confirm-draw"),
      { kind: "redraw-page", target: 20, instruction: "" },
    );
  });

  test("越界、多目标、疑问与否定都不会触发生图", () => {
    assert.deepEqual(
      classifyStudioInput("重画第99页", "story-ready-confirm-draw"),
      { kind: "revise-text", raw: "重画第99页" },
    );
    assert.deepEqual(
      classifyStudioInput("重画第12页", "story-ready-confirm-draw", 10),
      { kind: "revise-text", raw: "重画第12页" },
    );
    assert.deepEqual(
      classifyStudioInput("重画第21页", "story-ready-confirm-draw"),
      { kind: "revise-text", raw: "重画第21页" },
    );
    assert.deepEqual(
      classifyStudioInput("重画第0页", "story-ready-confirm-draw"),
      { kind: "revise-text", raw: "重画第0页" },
    );
    assert.deepEqual(
      classifyStudioInput("重画第3页和第4页", "story-ready-confirm-draw"),
      { kind: "revise-text", raw: "重画第3页和第4页" },
    );
    assert.deepEqual(
      classifyStudioInput("重画封面和封底", "story-ready-confirm-draw"),
      { kind: "revise-text", raw: "重画封面和封底" },
    );
    assert.equal(
      classifyStudioInput("重画第3页可以吗？", "story-ready-confirm-draw").kind,
      "blocked-question",
    );
    assert.equal(
      classifyStudioInput("先别重画第3页", "story-ready-confirm-draw").kind,
      "blocked-negation",
    );
    assert.equal(
      classifyStudioInput("把第3页改成夜晚", "story-ready-confirm-draw").kind,
      "revise-text",
    );
  });
});

describe("零输入不变性与纯函数行为", () => {
  test("空字符串、纯空白、null、undefined 在所有阶段都安全返回 noop", () => {
    const emptyInputs = ["", " ", "\n\t", "　　", null, undefined];
    for (const stage of ALL_STAGES) {
      for (const text of emptyInputs) {
        assert.deepEqual(
          classifyStudioInput(text, stage),
          { kind: "noop" },
          `${stage} 空输入必须 noop`,
        );
      }
    }
  });

  test("重复调用结果一致，不修改输入、参数与外部状态", () => {
    const input = "  开始画吧。  ";
    const first = classifyStudioInput(input, "story-ready-confirm-draw");
    const second = classifyStudioInput(input, "story-ready-confirm-draw");
    assert.deepEqual(first, { kind: "confirm-draw" });
    assert.deepEqual(second, first);
    assert.equal(input, "  开始画吧。  ");

    const frozenStageParams = Object.freeze({ ...STAGE_BASE });
    const stageA = deriveStudioStage(frozenStageParams);
    const stageB = deriveStudioStage(frozenStageParams);
    assert.equal(stageA, stageB);

    const frozenActionParams = Object.freeze({
      readyCount: 3,
      totalCount: 10,
      imageDisabled: false,
    });
    const actionA = getPrimaryActionDescriptor(
      "partial-missing",
      frozenActionParams,
    );
    const actionB = getPrimaryActionDescriptor(
      "partial-missing",
      frozenActionParams,
    );
    assert.deepEqual(actionA, actionB);
  });
});

describe("getPrimaryActionDescriptor 单一主按钮", () => {
  test("各阶段返回明确且互不混淆的主按钮语义", () => {
    const collecting = getPrimaryActionDescriptor("collecting", {
      readyCount: 0,
      totalCount: 12,
    });
    assert.equal(collecting.visible, false);
    assert.equal(collecting.action, "none");
    assert.equal(collecting.disabled, true);
    assert.ok(collecting.label.length > 0);

    const confirmStory = getPrimaryActionDescriptor("confirm-story", {
      readyCount: 0,
      totalCount: 12,
    });
    assert.equal(confirmStory.visible, true);
    assert.equal(confirmStory.action, "generate-story");
    assert.equal(confirmStory.disabled, false);
    assert.ok(confirmStory.label.length > 0);

    const ready = getPrimaryActionDescriptor("story-ready-confirm-draw", {
      readyCount: 0,
      totalCount: 12,
    });
    assert.equal(ready.visible, true);
    assert.equal(ready.action, "draw-all");
    assert.equal(ready.disabled, false);
    assert.ok(ready.label.length > 0);

    const drawing = getPrimaryActionDescriptor("drawing", {
      readyCount: 4,
      totalCount: 12,
    });
    assert.equal(drawing.action, "none");
    assert.equal(drawing.disabled, true);
    assert.ok(drawing.label.length > 0);

    const partial = getPrimaryActionDescriptor("partial-missing", {
      readyCount: 3,
      totalCount: 10,
    });
    assert.equal(partial.visible, true);
    assert.equal(partial.action, "fill-missing");
    assert.equal(partial.disabled, false);
    assert.ok(partial.hint.includes("7"));

    const complete = getPrimaryActionDescriptor("complete-ready", {
      readyCount: 10,
      totalCount: 10,
    });
    assert.equal(complete.visible, false);
    assert.equal(complete.action, "none");
    assert.equal(complete.disabled, true);
    assert.ok(complete.hint.includes("10"));

    const legacy = getPrimaryActionDescriptor("legacy-short", {
      readyCount: 4,
      totalCount: 4,
    });
    assert.equal(legacy.visible, false);
    assert.equal(legacy.action, "none");
    assert.equal(legacy.disabled, true);
  });

  test("插画功能关闭时待绘制与缺页主按钮禁用并给出儿童可读提示", () => {
    for (const stage of ["story-ready-confirm-draw", "partial-missing"]) {
      const descriptor = getPrimaryActionDescriptor(stage, {
        readyCount: 2,
        totalCount: 8,
        imageDisabled: true,
      });
      assert.equal(descriptor.disabled, true);
      assert.equal(descriptor.visible, true);
      assert.ok(descriptor.hint && descriptor.hint.length > 0);
    }
  });

  test("所有阶段文案无技术词且绝不引导右上角", () => {
    for (const stage of ALL_STAGES) {
      for (const imageDisabled of [false, true]) {
        const descriptor = getPrimaryActionDescriptor(stage, {
          readyCount: 2,
          totalCount: 8,
          imageDisabled,
        });
        assert.equal(typeof descriptor.visible, "boolean");
        assert.equal(typeof descriptor.disabled, "boolean");
        assert.equal(typeof descriptor.label, "string");
        assert.ok(descriptor.label.length > 0);
        assert.equal(FORBIDDEN_COPY.test(descriptor.label), false);
        if (descriptor.hint !== undefined) {
          assert.equal(typeof descriptor.hint, "string");
          assert.ok(descriptor.hint.length > 0);
          assert.equal(FORBIDDEN_COPY.test(descriptor.hint), false);
        }
      }
    }
  });

  test("异常数量不会产生 NaN 文案", () => {
    const partial = getPrimaryActionDescriptor("partial-missing", {
      readyCount: -3,
      totalCount: Number.NaN,
    });
    assert.equal(partial.action, "fill-missing");
    assert.equal(FORBIDDEN_COPY.test(partial.hint), false);
    assert.equal(partial.hint.includes("NaN"), false);

    const complete = getPrimaryActionDescriptor("complete-ready", {
      readyCount: -1,
      totalCount: Number.POSITIVE_INFINITY,
    });
    assert.equal(complete.hint.includes("NaN"), false);
    assert.equal(complete.hint.includes("Infinity"), false);
  });
});

describe("createSingleFlightGuard 单飞互斥", () => {
  test("并发双击只执行一次，第二个立即返回 started:false", async () => {
    const guard = createSingleFlightGuard();
    assert.equal(guard.isBusy(), false);

    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    let calls = 0;

    const first = guard.run(async () => {
      calls += 1;
      await gate;
      return "ok";
    });
    assert.equal(guard.isBusy(), true);

    const second = guard.run(async () => {
      calls += 1;
      return "second";
    });
    assert.deepEqual(await second, { started: false });
    assert.equal(calls, 1);
    assert.equal(guard.isBusy(), true);

    release();
    assert.deepEqual(await first, { started: true, value: "ok" });
    assert.equal(guard.isBusy(), false);
    assert.equal(calls, 1);

    assert.deepEqual(await guard.run(async () => 42), {
      started: true,
      value: 42,
    });
    assert.equal(guard.isBusy(), false);
  });

  test("同一轮五连击只允许一个任务启动", async () => {
    const guard = createSingleFlightGuard();
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    let calls = 0;

    const pending = Array.from({ length: 5 }, () =>
      guard.run(async () => {
        calls += 1;
        await gate;
        return "done";
      }),
    );
    release();
    const results = await Promise.all(pending);
    const started = results.filter((item) => item.started === true);
    const skipped = results.filter((item) => item.started === false);
    assert.equal(calls, 1);
    assert.equal(started.length, 1);
    assert.equal(started[0].value, "done");
    assert.equal(skipped.length, 4);
    assert.equal(guard.isBusy(), false);
  });

  test("异步 reject 时错误继续抛给调用方且自动释放", async () => {
    const guard = createSingleFlightGuard();
    let rejectGate;
    const gate = new Promise((_, reject) => {
      rejectGate = reject;
    });

    const first = guard.run(async () => {
      await gate;
      return "unreachable";
    });
    const second = guard.run(async () => "should-not-run");
    assert.deepEqual(await second, { started: false });
    assert.equal(guard.isBusy(), true);

    rejectGate(new Error("异步失败"));
    await assert.rejects(first, /异步失败/);
    assert.equal(guard.isBusy(), false);

    assert.deepEqual(await guard.run(async () => "恢复了"), {
      started: true,
      value: "恢复了",
    });
    assert.equal(guard.isBusy(), false);
  });

  test("同步 throw 时错误继续抛给调用方且 busy 复位", async () => {
    const guard = createSingleFlightGuard();
    const failing = guard.run(() => {
      throw new Error("同步抛错");
    });
    await assert.rejects(failing, /同步抛错/);
    assert.equal(guard.isBusy(), false);

    assert.deepEqual(await guard.run(async () => "恢复了"), {
      started: true,
      value: "恢复了",
    });
  });

  test("任务内部重入不会死锁，且完事后释放", async () => {
    const guard = createSingleFlightGuard();
    let innerResult;
    const outer = await guard.run(async () => {
      innerResult = await guard.run(async () => "inner");
      return "outer";
    });
    assert.deepEqual(outer, { started: true, value: "outer" });
    assert.deepEqual(innerResult, { started: false });
    assert.equal(guard.isBusy(), false);
  });

  test("falsy 返回值也保留 started:true 与原始 value", async () => {
    const guard = createSingleFlightGuard();
    assert.deepEqual(await guard.run(async () => 0), {
      started: true,
      value: 0,
    });
    assert.deepEqual(await guard.run(async () => undefined), {
      started: true,
      value: undefined,
    });
    assert.deepEqual(await guard.run(async () => null), {
      started: true,
      value: null,
    });
    assert.equal(guard.isBusy(), false);
  });
});
