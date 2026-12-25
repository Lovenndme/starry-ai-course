/**
 * 第二课原创绘本：核心模块测试（数据契约 / 工具函数 / 渲染器 / 本地存储 / DeepSeek 代理与测试服务）。
 *
 * 运行：node --test starry-frontend/tests/picturebook-core.test.mjs
 * 测试不访问真实 DeepSeek、不读取真实 .env.local、不写入仓库内文件。
 */
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

import * as utils from '../scripts/deepseek-picturebook-utils.mjs';
import { createDeepSeekTestServer } from '../scripts/deepseek-test-server.mjs';
import {
  PROMPT_STYLES,
  PromptInputError,
  buildPrompt,
  buildRevisePrompt,
} from '../src/lib/picturebook/prompt-builder.origin.mjs';
import {
  escapeHtml,
  renderPicturebookHtml,
} from '../src/lib/picturebook/renderer.ts';
import {
  PICTUREBOOK_CATALOG_KEY,
  PICTUREBOOK_DB_NAME,
  PICTUREBOOK_DB_VERSION,
  PICTUREBOOK_STORE_NAME,
  clearPicturebookStorage,
  createSourceArtifactId,
  deletePicturebookDraft,
  listPicturebookCatalog,
  loadPicturebookDraft,
  savePicturebookDraft,
} from '../src/lib/picturebook/storage.ts';
import {
  DEFAULT_PICTUREBOOK_ENDPOINT,
  generatePicturebookDraft,
  generatePicturebookImages,
  mergePicturebookImageProgress,
  parseReviseIntent,
  probePicturebookHealth,
  revisePicturebookDraft,
} from '../src/lib/picturebook/agent.ts';
import { agentAddress } from '../src/lib/agentAddress.ts';

const FRONTEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(FRONTEND_DIR, 'src', 'data', 'picturebook');

const CUSTOM_INPUT = {
  nickname: '小星',
  age: '8 岁',
  storyIdea: '一颗小星星给森林里的小动物送信',
  mode: 'premium',
  pageCount: 10,
  style: 'warm-handpainted',
};

function makeStory(pageCount, overrides = {}) {
  const palette = ['#FBEEDB', '#F6E3C8', '#FCE9D6', '#F1E7D0', '#FAF0E0', '#F7E6D8'];
  const pages = Array.from({ length: pageCount }, (_, i) => {
    const pageNumber = i + 1;
    return {
      pageNumber,
      sceneTitle: `星光场景${pageNumber}`,
      text: `第${pageNumber}页的正文内容，小星星继续向前飞。`,
      visualDescription: `第${pageNumber}页画面：夜空下的森林，暖色灯光。`,
      mood: pageNumber % 2 === 0 ? '开心' : '温暖',
      camera: pageNumber % 2 === 0 ? '近景' : '中景',
      placeholderColor: palette[i % palette.length],
    };
  });
  return {
    title: '星星邮递员',
    subtitle: '夜空下的温暖旅程',
    synopsis: '小星把星星的信送到了森林里。',
    backCoverNote: '谢谢你把故事读完，晚安。',
    characters: [
      {
        name: '小星',
        role: '主角',
        appearance: '短发，眼睛亮亮的',
        outfit: '黄色雨衣',
        traits: '勇敢、善良',
      },
    ],
    pages,
    ...overrides,
  };
}

function makeDraft(overrides = {}) {
  const input = utils.normalizeFormInput(CUSTOM_INPUT);
  const normalized = utils.normalizeGeneratedFields(makeStory(input.pageCount), input);
  assert.equal(normalized.ok, true);
  const draft = utils.buildPicturebookDraft(normalized.fields, input, {
    draftId: 'pb_test_fixture',
    sourceArtifactId: 'pb_art_fixture',
    prompt: '原始提示词',
    now: '2026-12-20T00:00:00.000Z',
  });
  return { ...draft, ...overrides };
}

/** 每页都画好了插画的书 */
const drawn = (draft) => ({ ...draft, pages: draft.pages.map((page) => ({ ...page, imageDataUri: 'data:image/png;base64,AAAA', imageStatus: 'ready' })) });

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function draftSnapshotJson(draft) {
  return JSON.stringify(
    {
      title: draft.title,
      subtitle: draft.subtitle,
      synopsis: draft.synopsis,
      backCoverNote: draft.backCoverNote,
      characters: draft.characters,
      pages: draft.pages.map(({ imageDataUri, imageStatus, ...page }) => page),
    },
    null,
    2,
  );
}

/* --------------------------------------------------------------------------
 * 1. 数据契约与 origin prompt builder
 * ------------------------------------------------------------------------ */

describe('绘本数据契约与 origin prompt builder', () => {
  test('options.json 契约：模式、页数、风格、分支与限制', () => {
    const options = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'options.json'), 'utf8'));
    assert.equal(options.schema, 'starry-picturebook-prompt-options/v1');
    assert.equal(typeof options.promptVersion, 'string');
    assert.ok(options.promptVersion.length > 0);
    assert.equal(typeof options.promptEngine, 'object');
    assert.ok(Array.isArray(options.groups) && options.groups.length > 0);
    assert.deepEqual(Object.keys(options.branches).sort(), ['create', 'revise']);
    const modes = new Map(options.modes.map((item) => [item.value, item]));
    assert.equal(modes.get('quick').defaultPages, 8);
    assert.equal(modes.get('quick').minPages, 6);
    assert.equal(modes.get('quick').maxPages, 8);
    assert.equal(modes.get('premium').defaultPages, 10);
    assert.equal(modes.get('premium').minPages, 10);
    assert.equal(modes.get('premium').maxPages, 10);
    assert.equal(modes.get('custom').minPages, 4);
    assert.equal(modes.get('custom').maxPages, 20);
    const styleValues = options.styles.map((item) => item.value);
    for (const id of ['warm-handpainted', 'fresh-geometric', 'layered-paper', 'cinematic-3d', 'custom']) {
      assert.ok(styleValues.includes(id), `缺少风格 ${id}`);
    }
    assert.equal(options.limits.nickname, 24);
    assert.equal(options.limits.age, 12);
    assert.equal(options.limits.storyIdea, 2000);
    assert.equal(options.limits.customStyle, 300);
    assert.equal(options.limits.revisePages, 120);
    assert.equal(options.limits.reviseNotes, 600);
    assert.equal(options.limits.keepNotes, 400);
  });

  test('references.json 契约：四主风格与参考案例映射', () => {
    const refs = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'references.json'), 'utf8'));
    assert.equal(refs.schema, 'starry-picturebook-prompt-references/v1');
    assert.equal(typeof refs.note, 'string');
    assert.equal(typeof refs.usagePolicy, 'object');
    assert.ok(refs.usagePolicy !== null);
    assert.deepEqual(Object.keys(refs.usagePolicy).sort(), [
      'oldBooksAreStyleReferencesOnly',
      'useOriginalCharacters',
      'useOriginalPages',
      'useOriginalStory',
    ]);
    assert.ok(Object.values(refs.usagePolicy).every((value) => value === true));
    const styleMap = new Map(refs.styles.map((item) => [item.id, item]));
    assert.equal(styleMap.get('warm-handpainted').styleId, 'ST-P01');
    assert.equal(styleMap.get('fresh-geometric').styleId, 'ST-P06');
    assert.equal(styleMap.get('layered-paper').styleId, 'ST-P07');
    assert.equal(styleMap.get('cinematic-3d').styleId, 'ST-P05');
    for (const style of refs.styles) {
      assert.equal(typeof style.palette, 'string');
      assert.match(style.palette, /#?[0-9A-Fa-f]{6}/);
      assert.ok(Array.isArray(style.caseIds) && style.caseIds.length >= 1);
      assert.equal(PROMPT_STYLES[style.id]?.styleId, style.styleId);
      assert.equal(PROMPT_STYLES[style.id]?.label, style.name);
    }
    assert.ok(Array.isArray(refs.references) && refs.references.length === 8);
    const refIds = refs.references.map((item) => item.id).sort();
    assert.deepEqual(refIds, ['alien', 'color', 'court', 'dino', 'idiom', 'race', 'sun', 'wind']);
    for (const item of refs.references) {
      assert.equal(typeof item.id, 'string');
      assert.equal(typeof item.title, 'string');
      assert.equal(typeof item.ref, 'string');
      assert.match(item.styleId, /^ST-P0\d$/);
    }
  });

  test('types 与 prompt-builder 声明文件存在且声明关键类型', () => {
    const types = fs.readFileSync(path.join(FRONTEND_DIR, 'src/lib/picturebook/types.ts'), 'utf8');
    for (const name of [
      'PicturebookDraft',
      'PicturebookFormInput',
      'PicturebookPage',
      'PicturebookCharacter',
      'PicturebookStyleKey',
      'PicturebookMode',
      'PicturebookCatalogEntry',
      'PicturebookReviseScope',
      'PicturebookHealth',
    ]) {
      assert.match(types, new RegExp(`export (interface|type) ${name}\\b`));
    }
    const dts = fs.readFileSync(
      path.join(FRONTEND_DIR, 'src/lib/picturebook/prompt-builder.origin.d.ts'),
      'utf8',
    );
    assert.match(dts, /export function buildPrompt/);
    assert.match(dts, /export function buildRevisePrompt/);
    assert.match(dts, /export class PromptInputError/);
    assert.match(dts, /export const PROMPT_STYLES/);
  });

  test('origin buildPrompt 生成学生提示词且不泄露内部风格编号', () => {
    const prompt = buildPrompt({
      nickname: '小星',
      age: '8 岁',
      storyIdea: '一颗小星星给森林送信',
      mode: 'quick',
      pageCount: 6,
      style: 'warm-handpainted',
    });
    assert.equal(typeof prompt, 'string');
    assert.ok(prompt.length > 200);
    assert.ok(prompt.includes('小星'));
    assert.ok(prompt.includes('一颗小星星给森林送信'));
    assert.ok(prompt.includes('6 页'));
    assert.ok(prompt.includes('温暖手绘童话风'));
    assert.ok(!prompt.includes('ST-P01'));

    const custom = buildPrompt({
      nickname: '小星',
      storyIdea: '小狐狸的雨天',
      mode: 'custom',
      pageCount: 5,
      style: 'custom',
      customStyle: '水彩蜡笔风',
    });
    assert.ok(custom.includes('水彩蜡笔风'));

    assert.throws(
      () => buildPrompt({ nickname: '  ', storyIdea: 'x', mode: 'quick', style: 'warm-handpainted' }),
      (error) => error instanceof PromptInputError && /昵称/.test(error.message),
    );
    assert.throws(
      () =>
        buildPrompt({
          nickname: '小星',
          storyIdea: 'x',
          mode: 'quick',
          pageCount: 3,
          style: 'warm-handpainted',
        }),
      (error) => error instanceof PromptInputError,
    );
  });

  test('origin buildRevisePrompt 正常生成并支持空 revisePages', () => {
    const base = buildRevisePrompt({
      nickname: '小星',
      age: '8 岁',
      reviseTargets: ['title', 'text'],
      revisePages: '第 2 页',
      reviseNotes: '把书名改得更有趣，第 2 页文字短一点',
    });
    assert.equal(typeof base, 'string');
    assert.ok(base.includes('小星'));
    assert.ok(base.includes('修订目标页或位置'));
    assert.ok(base.includes('第 2 页'));
    assert.ok(base.includes('书名'));
    const emptyPages = buildRevisePrompt({
      nickname: '小星',
      reviseTargets: ['title'],
      revisePages: '',
      reviseNotes: '改一下书名',
      keepNotes: '其余保持不变',
    });
    assert.equal(typeof emptyPages, 'string');
    assert.ok(emptyPages.includes('改一下书名'));
    assert.ok(emptyPages.includes('其余保持不变'));
  });
});

/* --------------------------------------------------------------------------
 * 2. 工具函数（deepseek-picturebook-utils.mjs）
 * ------------------------------------------------------------------------ */

describe('绘本工具函数：输入与消息构造', () => {
  test('normalizeFormInput 默认值、页数规则与非法输入', () => {
    const defaulted = utils.normalizeFormInput({
      nickname: ' 小星 ',
      storyIdea: ' 星星送信 ',
      style: 'fresh-geometric',
    });
    assert.equal(defaulted.nickname, '小星');
    assert.equal(defaulted.mode, 'premium');
    assert.equal(defaulted.pageCount, 10);
    assert.equal(defaulted.style, 'fresh-geometric');
    assert.equal('age' in defaulted, false);
    assert.equal('customStyle' in defaulted, false);
    assert.equal('referenceBookId' in defaulted, false);

    const custom = utils.normalizeFormInput({
      nickname: '小星',
      age: '8 岁',
      storyIdea: '星星送信',
      mode: 'custom',
      pageCount: 12,
      style: 'custom',
      customStyle: '水彩蜡笔风',
      referenceBookId: 'ref_1',
      referenceBookTitle: '参考绘本',
    });
    assert.equal(custom.pageCount, 12);
    assert.equal(custom.customStyle, '水彩蜡笔风');
    assert.equal(custom.age, '8 岁');
    assert.equal(custom.referenceBookId, 'ref_1');
    assert.equal(custom.referenceBookTitle, '参考绘本');

    const premium = utils.normalizeFormInput({
      nickname: '小星',
      storyIdea: '星星',
      mode: 'premium',
      pageCount: 10,
      style: 'cinematic-3d',
    });
    assert.equal(premium.pageCount, 10);

    const truncated = utils.normalizeFormInput({
      nickname: '名'.repeat(40),
      storyIdea: '故'.repeat(2100),
      mode: 'custom',
      pageCount: 10,
      style: 'custom',
      customStyle: '风'.repeat(350),
    });
    assert.equal(truncated.nickname.length, 24);
    assert.equal(truncated.storyIdea.length, 2000);
    assert.equal(truncated.customStyle.length, 300);

    const invalidCases = [
      [{ nickname: '', storyIdea: 'x' }, /昵称/],
      [{ nickname: '小星', storyIdea: 'x', mode: 'premium', pageCount: 9 }, /10|页/],
      [{ nickname: '小星', storyIdea: 'x', mode: 'quick', pageCount: 8 }, /10|页/],
      [{ nickname: '小星', storyIdea: 'x', mode: 'custom', pageCount: 6 }, /10|页/],
      [{ nickname: '小星', storyIdea: 'x', mode: 'custom', pageCount: 21 }, /10|20|页/],
      [{ nickname: '小星', storyIdea: 'x', mode: 'custom', pageCount: 10, style: 'custom' }, /画风/],
      [{ nickname: '小星', storyIdea: 'x', style: 'unknown-style' }, /画风/],
    ];
    for (const [input, pattern] of invalidCases) {
      assert.throws(
        () => utils.normalizeFormInput(input),
        (error) =>
          error instanceof PromptInputError &&
          typeof error.message === 'string' &&
          /[\u4e00-\u9fff]/.test(error.message) &&
          pattern.test(error.message),
      );
    }
  });

  test('buildPicturebookGenerateMessages 组合 prompt 与结构化 JSON 要求', () => {
    const built = utils.buildPicturebookGenerateMessages({
      nickname: '小星',
      storyIdea: '小狐狸雨天借伞',
      mode: 'premium',
      pageCount: 10,
      style: 'layered-paper',
    });
    assert.equal(built.normalizedInput.pageCount, 10);
    const expectedPrompt = buildPrompt(built.normalizedInput);
    assert.equal(built.basePrompt, expectedPrompt);
    assert.ok(Array.isArray(built.messages) && built.messages.length === 2);
    assert.equal(built.messages[0].role, 'system');
    assert.equal(built.messages[1].role, 'user');
    assert.ok(built.messages[1].content.includes(expectedPrompt));
    for (const key of [
      'title',
      'subtitle',
      'synopsis',
      'backCoverNote',
      'characters',
      'pages',
      'sceneTitle',
      'visualDescription',
      'placeholderColor',
    ]) {
      assert.ok(built.messages[1].content.includes(key), `缺少结构字段 ${key}`);
    }
    assert.ok(built.messages[1].content.includes('6'));
    assert.ok(!built.messages[0].content.includes('ST-P0'));
    assert.ok(!built.messages[1].content.includes('ST-P0'));
  });

  test('buildPicturebookReviseMessages 快照、范围说明与失败校验', () => {
    const draft = makeDraft();
    const built = utils.buildPicturebookReviseMessages(draft, {
      targets: ['text'],
      pageNumbers: [2],
      instruction: '把第 2 页的文字改短一点',
    });
    assert.deepEqual(built.normalizedScope.targets, ['text']);
    assert.deepEqual(built.normalizedScope.pageNumbers, [2]);
    assert.ok(built.basePrompt.includes('修订目标页或位置'));
    assert.equal(built.messages.length, 2);
    const userContent = built.messages[1].content;
    assert.ok(userContent.includes('星星邮递员'));
    assert.ok(userContent.includes('把第 2 页的文字改短一点'));
    assert.ok(userContent.includes(draftSnapshotJson(draft)));
    assert.match(userContent, /text、sceneTitle/);
    assert.ok(userContent.includes('pageNumber 为 2'));
    assert.ok(!built.messages[0].content.includes('ST-P0'));

    const textOnly = utils.buildPicturebookReviseMessages(draft, {
      targets: ['text'],
      pageNumbers: [],
      instruction: '把所有文字改短',
    });
    assert.match(textOnly.messages[1].content, /每一页/);

    const interiorOnly = utils.buildPicturebookReviseMessages(draft, {
      targets: ['interior'],
      pageNumbers: [],
      instruction: '把插画都调亮',
    });
    assert.ok(interiorOnly.messages[1].content.includes('没有指定可修改的正文页码'));
    assert.ok(interiorOnly.messages[1].content.includes('pages 字段不要返回'));

    const keep = utils.buildPicturebookReviseMessages(draft, {
      targets: ['title'],
      pageNumbers: [],
      instruction: '改书名',
      keepNotes: '其余保持不变',
    });
    assert.ok(keep.messages[1].content.includes('其余保持不变'));

    assert.throws(
      () => utils.buildPicturebookReviseMessages({ ...draft, pages: [] }, { targets: ['title'], pageNumbers: [], instruction: '改书名' }),
      (error) => error instanceof PromptInputError,
    );
    assert.throws(
      () => utils.buildPicturebookReviseMessages(draft, { targets: ['title'], pageNumbers: [], instruction: '   ' }),
      (error) => error instanceof PromptInputError && /修改|要求|说/.test(error.message),
    );
    assert.throws(
      () => utils.buildPicturebookReviseMessages(draft, { targets: [], pageNumbers: [], instruction: '改一下' }),
      (error) => error instanceof PromptInputError,
    );
  });

  test('parsePicturebookJson 容错解析且永不抛错', () => {
    const obj = { title: '书名', pages: [{ pageNumber: 1, text: '正文' }] };
    assert.deepEqual(utils.parsePicturebookJson(JSON.stringify(obj)), { ok: true, data: obj, error: null });
    assert.deepEqual(
      utils.parsePicturebookJson('好的，下面是结果：\n```json\n' + JSON.stringify(obj) + '\n```\n希望喜欢'),
      { ok: true, data: obj, error: null },
    );
    assert.deepEqual(
      utils.parsePicturebookJson('```\n' + JSON.stringify(obj) + '\n```'),
      { ok: true, data: obj, error: null },
    );
    assert.deepEqual(
      utils.parsePicturebookJson('好的，结果如下：' + JSON.stringify(obj)),
      { ok: true, data: obj, error: null },
    );
    assert.deepEqual(
      utils.parsePicturebookJson('<think>先想一想，这段不能输出给用户</think>' + JSON.stringify(obj)),
      { ok: true, data: obj, error: null },
    );
    const unclosedThink = utils.parsePicturebookJson('<think>还没想完' + JSON.stringify(obj));
    assert.equal(unclosedThink.ok, false);
    assert.equal(unclosedThink.data, null);
    assert.match(unclosedThink.error, /[\u4e00-\u9fff]/);
    assert.deepEqual(
      utils.parsePicturebookJson(`先说明一下 {不是 JSON} 再给结果：${JSON.stringify(obj)} 结束`),
      { ok: true, data: obj, error: null },
    );
    assert.deepEqual(
      utils.parsePicturebookJson(`前言 {"a":{"b":1},"c":"}"} 后记 {"d":2}`),
      { ok: true, data: { a: { b: 1 }, c: '}' }, error: null },
    );
    for (const bad of ['', '   ', null, undefined, '根本没有 JSON', '[1,2,3]', 42, '```json\n{oops\n```']) {
      const parsed = utils.parsePicturebookJson(bad);
      assert.equal(parsed.ok, false);
      assert.equal(parsed.data, null);
      assert.equal(typeof parsed.error, 'string');
      assert.match(parsed.error, /[\u4e00-\u9fff]/);
    }
  });

  test('小蓝挑了角色像什么：多写一两个字也认，不在单子上的不记，修稿时不带着走', () => {
    const input = utils.normalizeFormInput(CUSTOM_INPUT);
    const words = ['机器人', '小猫', '男孩', '猫头鹰', '萤火虫', '长条', '镜子', '', undefined];
    const kinds = words.map((puppet) => {
      const payload = makeStory(10);
      payload.characters = [{ name: '阿某', role: '主角', appearance: '圆圆的', outfit: '', puppet }];
      return utils.normalizeGeneratedFields(payload, input).fields.characters[0].puppet;
    });
    assert.deepEqual(kinds, ['robot', 'cat', 'boy', 'owl', 'bee', 'long', undefined, undefined, undefined]);
    const { messages } = utils.buildPicturebookGenerateMessages(CUSTOM_INPUT);
    for (const word of [...Object.keys(utils.PUPPET_SHAPES), ...Object.keys(utils.SCENE_PLACES), ...Object.keys(utils.SCENE_TIMES)]) assert.ok(messages[0].content.includes(word), word);
  });

  test('一个字的词要整个对上：爆米花、老花镜不是花；说的是马，名字是海马，就是海马', () => {
    const input = utils.normalizeFormInput(CUSTOM_INPUT);
    const puppetOf = (puppet, name = '阿某', appearance = '圆圆的') => utils.normalizeGeneratedFields({ ...makeStory(10), characters: [{ name, role: '主角', appearance, outfit: '', puppet }] }, input).fields.characters[0].puppet;
    for (const [said, want] of [['花', 'flower'], ['爆米花', undefined], ['眼镜', 'specs'], ['老花镜', undefined], ['一朵小花', 'flower'], ['小狗狗', 'dog'], ['螃蟹', 'crab'], ['天使', 'fairy'], ['小凳子', 'chair'], ['长条的东西', 'long']]) assert.equal(puppetOf(said), want, said);
    assert.equal(puppetOf('马', '海马爷爷', '一只橙黄色的老海马'), 'seahorse');
    assert.equal(puppetOf('马', '小白马', '一匹白色的小马'), 'horse');
    assert.equal(puppetOf('鱼', '章鱼厨师', '一只紫色的章鱼'), 'octopus');
  });

  test('小蓝挑的那个词也记下来：共用一种剪法的分得清，单子上没有的也留着；是男是女、什么形状的不用记', () => {
    const input = utils.normalizeFormInput(CUSTOM_INPUT);
    const written = (table, page = {}) => {
      const payload = makeStory(10);
      payload.characters = table.map(([name, puppet, appearance = '圆圆的']) => ({ name, role: '主角', appearance, outfit: '', puppet }));
      Object.assign(payload.pages[0], page);
      return utils.normalizeGeneratedFields(payload, input).fields;
    };
    for (const [said, ...want] of [['蝙蝠', 'butterfly', '蝙蝠'], ['蝴蝶', 'butterfly', '蝴蝶'], ['小萤火虫', 'bee', '萤火虫'], ['一条小蛇', 'worm', '蛇'], ['袜子', 'boot', '袜子'], ['外星人', 'monster', '外星人'], ['长颈鹿', undefined, '长颈鹿'], ['男', 'boy', undefined], ['小女孩', 'girl', undefined], ['长条的东西', 'long', undefined], ['没有', undefined, undefined], ['', undefined, undefined], ['rabbit', undefined, undefined]]) {
      const [{ puppet, being }] = written([['豆豆', said]]).characters; assert.deepEqual([puppet, being], want, said);
    }
    const [{ puppet, being }] = written([['海马爷爷', '马', '一只橙黄色的老海马']]).characters; assert.deepEqual([puppet, being], ['seahorse', '海马']);

    const pair = [['豆豆', '蝙蝠'], ['彩彩', '蝴蝶']], who = (...names) => written(pair, { text: '小蝙蝠和小蝴蝶飞来了。', who: names }).pages[0].stage.who;
    assert.deepEqual([who('小蝙蝠'), who('小蝴蝶'), who('小蝴蝶', '小蝙蝠')], [['豆豆'], ['彩彩'], ['彩彩', '豆豆']], '说「小蝙蝠」就是豆豆，不是彩彩');
    const passing = written([pair[1]], { text: '一只小蝙蝠从彩彩头上飞过去。', who: ['彩彩', '小蝙蝠'] }); assert.deepEqual(passing.characters.map(({ name, being }) => [name, being]), [['彩彩', '蝴蝶'], ['小蝙蝠', '蝙蝠']], '路过的蝙蝠不是彩彩');

    const draft = { ...makeDraft(), characters: written(pair).characters }, { messages } = utils.buildPicturebookReviseMessages(draft, { targets: ['text'], pageNumbers: [2], instruction: '改第二页' });
    assert.match(messages[1].content, /"name": "豆豆",[^}]*"being": "蝙蝠"/, '改书的时候，也告诉小蓝豆豆是蝙蝠');
  });

  test('单子上没有的，小蓝写两样：他本来是什么，照哪个词剪。两样都记下来', () => {
    const input = utils.normalizeFormInput(CUSTOM_INPUT);
    const written = (being, puppet, page = {}) => {
      const payload = makeStory(10);
      payload.characters = [{ name: '豆豆', role: '主角', appearance: '圆圆的', outfit: '', being, puppet }, { name: '小雨', role: '配角', appearance: '扎着辫子', outfit: '', being: '女孩', puppet: '女' }];
      Object.assign(payload.pages[0], page);
      return utils.normalizeGeneratedFields(payload, input).fields;
    };
    for (const [being, said, ...want] of [
      ['长颈鹿', '鹿', 'deer', '长颈鹿', '鹿'], ['热水袋', '瓶子', 'cup', '热水袋', '瓶子'], ['变色龙', '怪物', 'monster', '变色龙', '怪物'], ['旧毛毯', '方形的东西', 'box', '旧毛毯', undefined], ['犀牛', '犀牛', undefined, '犀牛', undefined],
      ['猫', '老虎', 'cat', '猫', undefined], ['一只小蝙蝠', '蝴蝶', 'butterfly', '蝙蝠', undefined], ['动物', '兔子', 'rabbit', '兔子', undefined], ['', '蛇', 'worm', '蛇', undefined], ['小男孩', '男', 'boy', undefined, undefined],
    ]) {
      const [{ puppet, being: kept, alike }] = written(being, said).characters;
      assert.deepEqual([puppet, kept, alike], want, `${being}／${said}`);
    }
    assert.deepEqual(written('犀牛', '牛', { text: '小犀牛来了。', who: ['小犀牛', '小雨'] }).pages[0].stage.who, ['豆豆', '小雨'], '说「小犀牛」就是豆豆');
    const { messages } = utils.buildPicturebookGenerateMessages(CUSTOM_INPUT);
    assert.match(messages[0].content, /"being": "他本来是什么[^"]*长颈鹿[^"]*", "puppet": "剪成什么样，只能照抄【剪成什么样】里的一个词/);
  });

  test('小蓝交代了每一页谁在、在哪儿、什么时候：对着角色表认，认不得的不记，什么都没说就没有这一项', () => {
    const input = utils.normalizeFormInput(CUSTOM_INPUT);
    const stageOf = (more) => {
      const payload = makeStory(10);
      payload.characters = ['星星邮递员', '小熊阿布', '小熊阿乐'].map((name) => ({ name, role: '主角', appearance: '圆圆的', outfit: '' }));
      Object.assign(payload.pages[0], more);
      return utils.normalizeGeneratedFields(payload, input).fields.pages[0].stage;
    };
    assert.deepEqual(stageOf({ who: ['星星邮递员', '小熊阿布'], place: '树林', time: '夜里' }), { who: ['星星邮递员', '小熊阿布'], place: 'forest', time: 'night' });
    assert.deepEqual(stageOf({ who: '邮递员、阿布', place: '小院子里', time: '傍晚时分' }), { who: ['星星邮递员', '小熊阿布'], place: 'city', time: 'dusk' }, '写成一句话、少写了几个字，也认');
    assert.deepEqual(stageOf({ who: ['小熊', '隔壁的叔叔', '星星邮递员', '星星邮递员'], place: '月球背面', time: '下课' }), { who: ['星星邮递员'] }, '「小熊」有两只，分不清；书里没有的人不记');
    assert.deepEqual(stageOf({ who: [] }), { who: [] }, '说了画面里一个角色也没有');
    for (const [said, want] of [['屋里', 'room'], ['车厢', 'cabin'], ['船舱里', 'cabin'], ['电影院', undefined], ['剧场里', 'stage'], ['海底', 'deep'], ['池塘边', 'pond'], ['花园', 'meadow'], ['山洞里', 'cave'], ['地洞里', 'cave'], ['泥土下', 'cave'], ['管道里', 'cave']]) assert.equal(stageOf({ place: said })?.place, want, said);
    assert.equal(stageOf({}), undefined);
    assert.equal('stage' in utils.normalizeGeneratedFields(makeStory(10), input).fields.pages[0], false);
  });

  test('正文写着写着才来的人，小蓝在最后补上：排在角色表最后面，也写进他露面的那一页；没露面的不添', () => {
    const input = utils.normalizeFormInput(CUSTOM_INPUT), payload = makeStory(10);
    payload.characters = [{ name: '阿布', role: '主角', appearance: '一本旧书', outfit: '' }];
    payload.pages.forEach((page) => Object.assign(page, { text: '阿布慢慢往前走。', who: ['阿布'], place: '树林', time: '白天' }));
    payload.pages[3].text = '一只蝴蝶停在阿布身上，问：“你要去哪儿？”';
    payload.pages[4].text = '阿布说：“我想去找小鹿。”';
    payload.newCharacters = [['蝴蝶', '蝴蝶'], ['小鹿', '鹿']].map(([name, puppet]) => ({ name, role: '配角', appearance: '黄黄的', outfit: '', puppet }));
    const { fields } = utils.normalizeGeneratedFields(payload, input);
    assert.deepEqual(fields.characters.map(({ name, puppet }) => [name, puppet]), [['阿布', undefined], ['蝴蝶', 'butterfly']], '小鹿只在话里提到，没有来');
    assert.deepEqual([2, 3, 4].map((i) => fields.pages[i].stage.who), [['阿布'], ['阿布', '蝴蝶'], ['阿布']]);
  });

  test('只出来一下的小动物，小蓝只写在那一页的 who 里：字里真有他、听名字就知道是什么的，也请进角色表', () => {
    const input = utils.normalizeFormInput(CUSTOM_INPUT);
    const write = (table, pages) => {
      const payload = makeStory(10);
      payload.characters = table.map(([name, puppet]) => ({ name, role: '主角', appearance: '圆圆的', outfit: '', puppet }));
      payload.pages.forEach((page, i) => Object.assign(page, { text: '小乌云慢慢往前飘。', who: ['小乌云'] }, pages[i]));
      const { characters, pages: [first, second] } = utils.normalizeGeneratedFields(payload, input).fields;
      return { names: characters.map(({ name }) => name).join('、'), who: [first, second].map(({ stage }) => stage.who.join('、')), last: characters.at(-1) };
    };
    const cloud = [['小乌云', '云']];
    const ran = write(cloud, [{ text: '小乌云飘过草地，小兔子赶紧躲进洞里。', who: ['小乌云', '小兔子'] }, { text: '小鱼也沉到水底去了，小乌云想：“小兔子为什么躲着我？”', who: ['小乌云', '鱼'] }]);
    assert.deepEqual([ran.names, ran.who, ran.last.puppet], ['小乌云、小兔子、小鱼', ['小乌云、小兔子', '小乌云、小鱼'], 'fish']);
    for (const [said, text, why] of [
      ['蝴蝶', '小乌云飘过草地。', '只画在边上，字里没有'], ['小兔子', '小乌云说：“小兔子，别怕。”', '只在话里叫到'],
      ['小兔子们', '小兔子们都躲进洞里。', '一群'], ['妈妈', '妈妈抬头看了看天。', '是人，不知道长什么样'], ['麻雀', '麻雀飞走了。', '单子上没有'],
    ]) assert.equal(write(cloud, [{ text, who: ['小乌云', said] }]).names, '小乌云', why);
    const frog = write([...cloud, ['阿豆', '青蛙']], [{ text: '小乌云飘过池塘，小青蛙跳进了水里。', who: ['小乌云', '小青蛙'] }]);
    assert.deepEqual([frog.names, frog.who[0]], ['小乌云、阿豆', '小乌云、阿豆'], '书里正好只有一只青蛙，说的就是它');
    const full = Array.from({ length: 5 }, (_, i) => [`小树${i + 1}号`, '树']);
    assert.equal(write([...cloud, ...full], [{ text: '小兔子躲进洞里。', who: ['小兔子'] }]).names.split('、').length, 6, '满了六个，不再添');
  });

  test('normalizeGeneratedFields 规范化、截断、回退与失败', () => {
    const input = utils.normalizeFormInput(CUSTOM_INPUT);
    const payload = makeStory(10);
    payload.characters = [
      ...Array.from({ length: 8 }, (_, i) => ({
        name: `角色${i + 1}`,
        role: `定位${i + 1}`,
        appearance: `外貌${i + 1}`,
        outfit: `服装${i + 1}`,
        traits: i === 1 ? '   ' : `特点${i + 1}`,
      })),
    ];
    payload.pages[0].placeholderColor = '#abc';
    payload.pages[1].placeholderColor = 'not-a-color';
    payload.pages[2].sceneTitle = '   ';
    payload.pages[3].mood = '';
    payload.pages[3].camera = '';
    payload.pages[0].text = '长'.repeat(400);
    const normalized = utils.normalizeGeneratedFields(payload, input);
    assert.equal(normalized.ok, true);
    assert.equal(normalized.fields.characters.length, 6);
    assert.equal(normalized.fields.characters[0].traits, '特点1');
    assert.equal('traits' in normalized.fields.characters[1], false);
    assert.equal(normalized.fields.pages[0].placeholderColor, '#AABBCC');
    assert.match(normalized.fields.pages[1].placeholderColor, /^#[0-9A-F]{6}$/);
    assert.ok(normalized.fields.pages[2].sceneTitle.includes('3'));
    assert.equal(normalized.fields.pages[0].text.length, 260);
    assert.equal('mood' in normalized.fields.pages[3], false);
    assert.equal('camera' in normalized.fields.pages[3], false);
    assert.equal(normalized.fields.pages.length, 10);

    // 缺省字段回退
    const minimal = utils.normalizeGeneratedFields(
      {
        title: '小故事',
        characters: [{ name: '阿狸', role: '', appearance: '', outfit: '' }],
        pages: Array.from({ length: 10 }, (_, i) => ({
          pageNumber: i + 1,
          text: `正文${i + 1}`,
          visualDescription: `画面${i + 1}`,
        })),
      },
      input,
    );
    assert.equal(minimal.ok, true);
    assert.match(minimal.fields.synopsis, /小故事/);
    assert.match(minimal.fields.backCoverNote, /小故事/);
    assert.equal('subtitle' in minimal.fields, false);
    for (const page of minimal.fields.pages) {
      assert.match(page.sceneTitle, new RegExp(`第${page.pageNumber}页`));
      assert.match(page.placeholderColor, /^#[0-9A-F]{6}$/);
    }

    const longPayload = makeStory(10, {
      title: '书'.repeat(60),
      subtitle: '副'.repeat(70),
      synopsis: '简'.repeat(400),
      backCoverNote: '封'.repeat(300),
    });
    longPayload.pages[0].sceneTitle = '场'.repeat(40);
    longPayload.pages[0].visualDescription = '画'.repeat(400);
    const clipped = utils.normalizeGeneratedFields(longPayload, input);
    assert.equal(clipped.ok, true);
    assert.equal(clipped.fields.title.length, 40);
    assert.equal(clipped.fields.subtitle.length, 50);
    assert.equal(clipped.fields.synopsis.length, 300);
    assert.equal(clipped.fields.backCoverNote.length, 200);
    assert.equal(clipped.fields.pages[0].sceneTitle.length, 24);
    assert.equal(clipped.fields.pages[0].visualDescription.length, 280);

    const failures = [
      [makeStory(9), /页数|10/],
      [makeStory(10, { pages: [] }), /分镜|页/],
      [makeStory(10, { title: '   ' }), /书名/],
      [makeStory(10, { characters: [] }), /角色/],
      [makeStory(10, { characters: [{ name: '   ', role: '主角', appearance: 'a', outfit: 'b' }] }), /角色/],
      [(() => { const s = makeStory(10); s.pages[1].text = '   '; return s; })(), /第 2 页|正文/],
      [(() => { const s = makeStory(10); s.pages[2].visualDescription = ''; return s; })(), /第 3 页|画面/],
    ];
    for (const [payloadCase, pattern] of failures) {
      const failed = utils.normalizeGeneratedFields(payloadCase, input);
      assert.equal(failed.ok, false);
      assert.ok(!('fields' in failed));
      assert.match(failed.error, /[\u4e00-\u9fff]/);
      assert.match(failed.error, pattern);
    }
  });

  test('buildPicturebookDraft、ID 生成与草稿字段', () => {
    const input = utils.normalizeFormInput(CUSTOM_INPUT);
    const fields = utils.normalizeGeneratedFields(makeStory(10), input).fields;
    const draft = utils.buildPicturebookDraft(fields, input);
    assert.match(draft.id, /^pb_[0-9a-f-]{8,}$/i);
    assert.match(draft.sourceArtifactId, /^pb_art_[0-9a-f-]{8,}$/i);
    assert.equal(draft.version, 1);
    assert.equal(draft.isPlaceholderArt, true);
    assert.equal(draft.title, '星星邮递员');
    assert.equal(draft.subtitle, '夜空下的温暖旅程');
    assert.equal(draft.styleLabel, '温暖手绘童话风');
    assert.equal(draft.authorNickname, '小星');
    assert.equal(draft.authorAge, '8 岁');
    assert.equal(draft.input, input);
    assert.equal(draft.prompt, '');
    assert.equal(draft.pages.length, 10);
    assert.equal(draft.createdAt, draft.updatedAt);
    assert.ok(!Number.isNaN(Date.parse(draft.createdAt)));

    const custom = utils.buildPicturebookDraft(
      { ...fields, subtitle: '' },
      input,
      {
        draftId: 'pb_my_draft',
        sourceArtifactId: 'pb_art_my_source',
        prompt: '提示词',
        now: '2026-01-02T03:04:05.000Z',
      },
    );
    assert.equal(custom.id, 'pb_my_draft');
    assert.equal(custom.sourceArtifactId, 'pb_art_my_source');
    assert.equal(custom.prompt, '提示词');
    assert.equal(custom.createdAt, '2026-01-02T03:04:05.000Z');
    assert.equal(custom.updatedAt, '2026-01-02T03:04:05.000Z');
    assert.equal('subtitle' in custom, false);

    const customStyleInput = utils.normalizeFormInput({
      nickname: '小星',
      storyIdea: '小狐狸的雨天',
      mode: 'custom',
      pageCount: 10,
      style: 'custom',
      customStyle: '水彩蜡笔风',
    });
    const fields2 = utils.normalizeGeneratedFields(makeStory(10), customStyleInput).fields;
    const customStyleDraft = utils.buildPicturebookDraft(fields2, customStyleInput);
    assert.equal(customStyleDraft.style, 'custom');
    assert.equal(customStyleDraft.customStyle, '水彩蜡笔风');
    assert.equal(customStyleDraft.styleLabel, '自定画风');

    assert.match(utils.generateDraftId(), /^pb_/);
    assert.match(utils.generateSourceArtifactId(), /^pb_art_/);
    assert.notEqual(utils.generateDraftId(), utils.generateDraftId());
    assert.notEqual(utils.generateSourceArtifactId(), utils.generateSourceArtifactId());
  });
});

describe('绘本工具函数：applyScopedRevision 与摘要', () => {
  test('title / backcover 权限严格、不改原对象、版本递增', () => {
    const base = makeDraft();
    const baseSnapshot = clone(base);
    const { draft, changedParts } = utils.applyScopedRevision(
      base,
      {
        title: '新的书名',
        backCoverNote: '新的封底寄语',
        subtitle: '偷改副标题',
        synopsis: '偷改简介',
        characters: [{ name: '黑客', role: 'x', appearance: 'x', outfit: 'x' }],
        pages: [{ pageNumber: 2, text: '偷改正文', sceneTitle: '偷改标题' }],
        input: { nickname: '黑客' },
        prompt: '偷改提示词',
        id: 'other_id',
        sourceArtifactId: 'other_source',
        version: 99,
        isPlaceholderArt: false,
      },
      { targets: ['title', 'backcover'], pageNumbers: [2], instruction: '改书名和封底' },
    );
    assert.deepEqual(changedParts, ['title', 'backCoverNote']);
    assert.equal(draft.title, '新的书名');
    assert.equal(draft.backCoverNote, '新的封底寄语');
    assert.equal(draft.version, 2);
    assert.equal(draft.updatedAt !== base.updatedAt, true);
    assert.deepEqual(draft.pages, base.pages);
    assert.deepEqual(draft.characters, base.characters);
    assert.equal(draft.subtitle, base.subtitle);
    assert.equal(draft.synopsis, base.synopsis);
    assert.deepEqual(draft.input, base.input);
    assert.equal(draft.prompt, base.prompt);
    assert.equal(draft.id, base.id);
    assert.equal(draft.sourceArtifactId, base.sourceArtifactId);
    assert.equal(draft.isPlaceholderArt, true);
    assert.deepEqual(base, baseSnapshot);

    const unauthorized = utils.applyScopedRevision(
      base,
      { title: '偷改书名', backCoverNote: '偷改封底' },
      { targets: ['cover', 'other'], pageNumbers: [], instruction: '改封面' },
    );
    assert.deepEqual(unauthorized.changedParts, []);
    assert.deepEqual(unauthorized.draft, base);
    assert.notEqual(unauthorized.draft, base);
    assert.equal(unauthorized.draft.version, base.version);
    assert.equal(unauthorized.draft.updatedAt, base.updatedAt);
  });

  test('text + interior 指定页码仅作用于指定页', () => {
    const base = makeDraft();
    const patch = {
      title: '越权书名',
      synopsis: '越权简介',
      characters: [{ name: '越权角色', role: 'npc', appearance: 'a', outfit: 'o' }],
      pages: [1, 2, 3, 4].map((pageNumber) => {
        const page = {
          pageNumber,
          sceneTitle: `新场景${pageNumber}`,
          text: `新正文${pageNumber}`,
          visualDescription: `新画面${pageNumber}`,
          mood: `新氛围${pageNumber}`,
          camera: `新镜头${pageNumber}`,
          placeholderColor: '#abc',
        };
        if (pageNumber === 4) {
          page.visualDescription = base.pages[3].visualDescription;
          page.mood = base.pages[3].mood;
          page.camera = base.pages[3].camera;
          page.placeholderColor = base.pages[3].placeholderColor;
        }
        return page;
      }),
    };
    const { draft, changedParts } = utils.applyScopedRevision(base, patch, {
      targets: ['text', 'interior'],
      pageNumbers: [2, 4],
      instruction: '改第2、4页文字和插画',
    });
    assert.deepEqual(changedParts, [
      'pages[2].sceneTitle',
      'pages[2].text',
      'pages[2].visualDescription',
      'pages[2].mood',
      'pages[2].camera',
      'pages[2].placeholderColor',
      'pages[4].sceneTitle',
      'pages[4].text',
    ]);
    assert.equal(draft.version, 2);
    assert.deepEqual(draft.pages[0], base.pages[0]);
    assert.deepEqual(draft.pages[2], base.pages[2]);
    assert.equal(draft.pages[1].sceneTitle, '新场景2');
    assert.equal(draft.pages[1].text, '新正文2');
    assert.equal(draft.pages[1].visualDescription, '新画面2');
    assert.equal(draft.pages[1].mood, '新氛围2');
    assert.equal(draft.pages[1].camera, '新镜头2');
    assert.equal(draft.pages[1].placeholderColor, '#AABBCC');
    assert.equal(draft.pages[3].sceneTitle, '新场景4');
    assert.equal(draft.pages[3].text, '新正文4');
    assert.equal(draft.pages[3].visualDescription, base.pages[3].visualDescription);
    assert.equal(draft.pages[3].mood, base.pages[3].mood);
    assert.equal(draft.pages[3].camera, base.pages[3].camera);
    assert.equal(draft.pages[3].placeholderColor, base.pages[3].placeholderColor);
    assert.equal(draft.title, base.title);
    assert.equal(draft.synopsis, base.synopsis);
    assert.deepEqual(draft.characters, base.characters);
  });

  test('text-only / interior-only 权限隔离', () => {
    const base = drawn(makeDraft());
    const textOnly = utils.applyScopedRevision(
      base,
      {
        pages: [
          {
            pageNumber: 2,
            sceneTitle: '只改场景名',
            text: '只改正文',
            visualDescription: '不该改画面',
            mood: '不该改氛围',
            camera: '不该改镜头',
            placeholderColor: '#000000',
          },
          { pageNumber: 3, text: '不该改第3页' },
        ],
      },
      { targets: ['text'], pageNumbers: [2], instruction: '改第2页文字' },
    );
    assert.deepEqual(textOnly.changedParts, ['pages[2].sceneTitle', 'pages[2].text']);
    assert.equal(textOnly.draft.pages[1].visualDescription, base.pages[1].visualDescription);
    assert.equal(textOnly.draft.pages[1].mood, base.pages[1].mood);
    assert.equal(textOnly.draft.pages[1].camera, base.pages[1].camera);
    assert.equal(textOnly.draft.pages[1].placeholderColor, base.pages[1].placeholderColor);
    assert.deepEqual(textOnly.draft.pages[2], base.pages[2]);

    const interiorOnly = utils.applyScopedRevision(
      base,
      {
        pages: [
          {
            pageNumber: 2,
            sceneTitle: '不该改场景名',
            text: '不该改正文',
            visualDescription: '新画面2',
            mood: '新氛围2',
            camera: '新镜头2',
            placeholderColor: '#abc',
          },
          {
            pageNumber: 3,
            text: '不该改正文3',
            sceneTitle: '不该改场景3',
            visualDescription: '新画面3',
            mood: base.pages[2].mood,
            camera: base.pages[2].camera,
            placeholderColor: 'red; background:url(x)',
          },
        ],
      },
      { targets: ['interior'], pageNumbers: [2, 3], instruction: '改第2、3页插画' },
    );
    assert.deepEqual(interiorOnly.changedParts, [
      'pages[2].visualDescription',
      'pages[2].mood',
      'pages[2].camera',
      'pages[2].placeholderColor',
      'pages[3].visualDescription',
    ]);
    assert.equal(interiorOnly.draft.pages[1].sceneTitle, base.pages[1].sceneTitle);
    assert.equal(interiorOnly.draft.pages[1].text, base.pages[1].text);
    assert.equal(interiorOnly.draft.pages[1].visualDescription, '新画面2');
    assert.equal(interiorOnly.draft.pages[2].sceneTitle, base.pages[2].sceneTitle);
    assert.equal(interiorOnly.draft.pages[2].text, base.pages[2].text);
    assert.equal(interiorOnly.draft.pages[2].visualDescription, '新画面3');
    assert.equal(interiorOnly.draft.pages[2].placeholderColor, base.pages[2].placeholderColor);
  });

  test('还没有插画的页：文字改了，画面描述跟着改；文字没改的、画好的页不动', () => {
    const draft = makeDraft();
    const base = { ...draft, pages: draft.pages.map((page, index) => (index === 2 ? drawn(draft).pages[2] : page)) };
    const patch = {
      pages: [
        { pageNumber: 1, text: base.pages[0].text, visualDescription: '文字没改，画面也不该改' },
        { pageNumber: 2, text: '小星掉进了雪堆里。', visualDescription: '雪地里，小星只露出两只耳朵。', mood: '不该改氛围' },
        { pageNumber: 3, text: '小星爬了出来。', visualDescription: '画好了，不该改' },
      ],
    };
    const { draft: next, changedParts } = utils.applyScopedRevision(base, patch, { targets: ['text'], pageNumbers: [1, 2, 3], instruction: '改前三页的文字' });
    assert.deepEqual(changedParts, ['pages[2].text', 'pages[2].visualDescription', 'pages[3].text']);
    assert.equal(next.pages[1].visualDescription, '雪地里，小星只露出两只耳朵。');
    assert.equal(next.pages[1].mood, base.pages[1].mood);
    assert.deepEqual([next.pages[0], next.pages[2].visualDescription], [base.pages[0], base.pages[2].visualDescription]);

    // 谁在画面里、在哪儿，跟着新画面走：这次没交代的，旧的也不留；没改画面的页原样
    const noted = { ...base, characters: [{ name: '小星', role: '主角', appearance: '星星', outfit: '' }], pages: base.pages.map((page) => ({ ...page, stage: { who: ['小星'], place: 'room', time: 'day' } })) };
    const change = (more) => utils.applyScopedRevision(noted, { pages: [{ pageNumber: 2, text: '小星掉进了雪堆里。', visualDescription: '雪地里，小星只露出两只耳朵。', ...more }] }, { targets: ['text'], pageNumbers: [2], instruction: '改第二页' }).draft.pages;
    assert.deepEqual(change({ who: ['小星'], place: '雪地', time: '夜里' })[1].stage, { who: ['小星'], place: 'snow', time: 'night' });
    assert.equal('stage' in change({})[1], false);
    assert.deepEqual(change({})[0].stage, noted.pages[0].stage);
    const shown = utils.buildPicturebookReviseMessages(noted, { targets: ['text'], pageNumbers: [2], instruction: '改第二页' }).messages[1].content;
    assert.ok(shown.includes('"place": "屋里"') && shown.includes('"time": "白天"') && !/"stage"|"room"|"puppet": "[a-z]/.test(shown), '给小蓝看的还是它自己的词');

    const asks = (book, scope) => /第 ([\d、]+) 页还没有插画/.exec(utils.buildPicturebookReviseMessages(book, { instruction: '改一下', ...scope }).messages[1].content)?.[1];
    assert.equal(asks(base, { targets: ['text'], pageNumbers: [2, 3] }), '2');
    assert.equal(asks(base, { targets: ['text', 'interior'], pageNumbers: [2] }), '2');
    assert.equal(asks(base, { targets: ['text'], pageNumbers: [] }), '1、2、4、5、6、7、8、9、10', '没说哪一页：除了画好的第 3 页都算');
    assert.equal(asks(base, { targets: ['interior'], pageNumbers: [2] }), undefined);
    assert.equal(asks(drawn(draft), { targets: ['text'], pageNumbers: [2] }), undefined);
  });

  test('改出来的画面里来了新的人：添在角色表最后面，原来的一个不动；没真的来、本来就有、放不下的都不添', () => {
    const [star, bean] = [{ name: '小星', role: '主角', appearance: '星星', outfit: '' }, { name: '阿豆', role: '配角', appearance: '灰色小老鼠', outfit: '' }];
    const cat = { name: '小猫', role: '配角', appearance: '橘色小猫', outfit: '黄雨衣', puppet: '猫' };
    const base = { ...makeDraft(), characters: [star, bean] };
    const scope = { targets: ['text'], pageNumbers: [2], instruction: '改第二页' };
    const rain = { pageNumber: 2, text: '下雨了，一只小猫撑着伞走过来。', visualDescription: '雨里，小猫把伞举到小星头上。', who: ['小星', '小猫'] };
    const change = (newCharacters, page = {}, book = base) => utils.applyScopedRevision(book, { pages: [{ ...rain, ...page }], newCharacters }, scope);
    const names = ({ draft }) => draft.characters.map(({ name }) => name).join('、');

    const { draft, changedParts } = change([cat]);
    assert.deepEqual(draft.characters, [star, bean, { ...cat, puppet: 'cat', being: '猫' }], '第 3 课按位置认人，新来的只能排在后面');
    assert.deepEqual(draft.pages[1].stage.who, ['小星', '小猫']);
    assert.deepEqual(changedParts, ['pages[2].text', 'pages[2].visualDescription', 'characters[小猫]']);
    assert.equal(utils.buildReviseSummary(draft, changedParts), `已修改第2页文字、第2页画面描述、角色表（添了小猫），把《${draft.title}》更新为第 2 版！`);

    assert.equal(names(change([{ ...cat, name: '小狗', puppet: '狗' }], { text: '下雨了，小星撑开了伞。', who: ['小星'] })), '小星、阿豆', '字里、画面里都没有他');
    assert.deepEqual(change([]).draft.characters.at(-1), { name: '小猫', role: '配角', appearance: '路过的小猫', outfit: '', puppet: 'cat', being: '猫' }, '小蓝忘了把他添进角色表，可是 who 里有、字里也有');
    assert.equal(names(change([{ ...cat, name: '小老鼠阿豆' }, { ...cat, name: '小星' }], { who: ['小星', '小老鼠阿豆'] })), '小星、阿豆', '本来就有');
    assert.equal(names(change([{ ...cat, name: '小星妈妈' }, { ...cat, name: '小星妈妈' }], { who: ['小星', '小星妈妈'] })), '小星、阿豆、小星妈妈', '妈妈是另一个人，写了两遍也只添一个');
    const crowd = (length) => ({ ...base, characters: Array.from({ length }, (_, i) => ({ ...star, name: `角色${i + 1}号` })) });
    assert.equal(change([cat], {}, crowd(6)).draft.characters.at(-1).name, '小猫', '写书时最多六个，学生改书时要添的人还得进得来');
    assert.equal(change([cat], {}, crowd(8)).draft.characters.length, 8, '第 3 课一部片子最多认八个');
    assert.equal(names(change([cat], {}, { ...drawn(makeDraft()), characters: [star, bean] })), '小星、阿豆', '画好了的页，画上没有他');
    assert.equal(names(change([cat], { text: base.pages[1].text })), '小星、阿豆', '字没改，画面不换，谁也没来');

    const asked = (book) => utils.buildPicturebookReviseMessages(book, scope).messages[1].content.includes('就在 newCharacters 里把他写上');
    assert.deepEqual([asked(base), asked(drawn(makeDraft()))], [true, false]);
    assert.match(utils.buildPicturebookGenerateMessages(base.input).messages[1].content, /哪怕只出场一页，也要写进 characters/);
  });

  test('未指定页码时：text 可改全部页的 text/sceneTitle，interior 不改任何页', () => {
    const base = drawn(makeDraft());
    const patch = {
      pages: [1, 2, 3, 4].map((pageNumber) => ({
        pageNumber,
        sceneTitle: `全页场景${pageNumber}`,
        text: `全页正文${pageNumber}`,
        visualDescription: `不该改画面${pageNumber}`,
        mood: '不该改氛围',
        camera: '不该改镜头',
        placeholderColor: '#123456',
      })),
    };
    const textAll = utils.applyScopedRevision(base, patch, {
      targets: ['text'],
      pageNumbers: [],
      instruction: '所有文字改简单一点',
    });
    assert.equal(textAll.changedParts.length, 8);
    for (let i = 0; i < 4; i += 1) {
      assert.equal(textAll.draft.pages[i].text, `全页正文${i + 1}`);
      assert.equal(textAll.draft.pages[i].sceneTitle, `全页场景${i + 1}`);
      assert.equal(textAll.draft.pages[i].visualDescription, base.pages[i].visualDescription);
      assert.equal(textAll.draft.pages[i].mood, base.pages[i].mood);
      assert.equal(textAll.draft.pages[i].placeholderColor, base.pages[i].placeholderColor);
    }

    const bothWithoutPages = utils.applyScopedRevision(base, patch, {
      targets: ['text', 'interior'],
      pageNumbers: [],
      instruction: '改一下',
    });
    assert.equal(bothWithoutPages.changedParts.length, 8);
    for (let i = 0; i < 4; i += 1) {
      assert.equal(bothWithoutPages.draft.pages[i].text, `全页正文${i + 1}`);
      assert.equal(bothWithoutPages.draft.pages[i].visualDescription, base.pages[i].visualDescription);
      assert.equal(bothWithoutPages.draft.pages[i].placeholderColor, base.pages[i].placeholderColor);
    }

    const interiorAll = utils.applyScopedRevision(base, patch, {
      targets: ['interior'],
      pageNumbers: [],
      instruction: '把插画都调亮',
    });
    assert.deepEqual(interiorAll.changedParts, []);
    assert.deepEqual(interiorAll.draft, base);
    assert.equal(interiorAll.draft.version, base.version);
    assert.equal(interiorAll.draft.updatedAt, base.updatedAt);
    assert.notEqual(interiorAll.draft, base);
    assert.notEqual(interiorAll.draft.pages, base.pages);
  });

  test('无实际变化、未知页、越界页、非法颜色与字段截断', () => {
    const base = makeDraft();
    const same = utils.applyScopedRevision(
      base,
      {
        title: base.title,
        backCoverNote: base.backCoverNote,
        pages: [
          {
            pageNumber: 1,
            text: base.pages[0].text,
            sceneTitle: base.pages[0].sceneTitle,
            visualDescription: base.pages[0].visualDescription,
          },
        ],
      },
      { targets: ['title', 'backcover', 'text', 'interior'], pageNumbers: [1], instruction: '没变化' },
    );
    assert.deepEqual(same.changedParts, []);
    assert.deepEqual(same.draft, base);
    assert.equal(same.draft.version, base.version);
    assert.equal(same.draft.updatedAt, base.updatedAt);

    const unknown = utils.applyScopedRevision(
      base,
      {
        title: '仍然可以改书名',
        pages: [
          { pageNumber: 99, text: '不存在的页' },
          { pageNumber: base.pages[0].pageNumber + 100, visualDescription: '不存在的画面' },
        ],
      },
      { targets: ['title', 'text', 'interior'], pageNumbers: [1], instruction: '改书名' },
    );
    assert.deepEqual(unknown.changedParts, ['title']);
    assert.deepEqual(unknown.draft.pages, base.pages);

    const clamped = utils.applyScopedRevision(
      base,
      {
        title: '书'.repeat(80),
        backCoverNote: '封'.repeat(260),
        pages: [
          {
            pageNumber: 1,
            text: '文'.repeat(350),
            sceneTitle: '场'.repeat(40),
            visualDescription: '画'.repeat(350),
            mood: '氛'.repeat(40),
            camera: '镜'.repeat(50),
            placeholderColor: '#A1B2C3',
          },
        ],
      },
      { targets: ['title', 'backcover', 'text', 'interior'], pageNumbers: [1], instruction: '改' },
    );
    assert.equal(clamped.draft.title.length, 40);
    assert.equal(clamped.draft.backCoverNote.length, 200);
    assert.equal(clamped.draft.pages[0].text.length, 260);
    assert.equal(clamped.draft.pages[0].sceneTitle.length, 24);
    assert.equal(clamped.draft.pages[0].visualDescription.length, 280);
    assert.equal(clamped.draft.pages[0].mood.length, 24);
    assert.equal(clamped.draft.pages[0].camera.length, 32);

    const nonObjectPatch = utils.applyScopedRevision(base, null, {
      targets: ['title'],
      pageNumbers: [],
      instruction: 'x',
    });
    assert.deepEqual(nonObjectPatch.changedParts, []);
    assert.deepEqual(nonObjectPatch.draft, base);

    assert.throws(() => utils.applyScopedRevision(null, { title: 'x' }, { targets: ['title'], pageNumbers: [], instruction: 'x' }), TypeError);

    // 模型未返回或省略 mood/camera/placeholderColor 时，已有字段不得被删除
    const keepOptional = utils.applyScopedRevision(
      base,
      { pages: [{ pageNumber: 2, visualDescription: '只改画面描述' }] },
      { targets: ['interior'], pageNumbers: [2], instruction: '改第2页插画' },
    );
    assert.deepEqual(keepOptional.changedParts, ['pages[2].visualDescription']);
    assert.equal(keepOptional.draft.pages[1].mood, base.pages[1].mood);
    assert.equal(keepOptional.draft.pages[1].camera, base.pages[1].camera);
    assert.equal(keepOptional.draft.pages[1].placeholderColor, base.pages[1].placeholderColor);
  });

  test('change summary 文案中文且过长截断', () => {
    const base = makeDraft();
    const { draft, changedParts } = utils.applyScopedRevision(
      base,
      { title: '新书名', pages: [{ pageNumber: 2, text: '新文字' }] },
      { targets: ['title', 'text'], pageNumbers: [2], instruction: '改书名和第2页' },
    );
    assert.deepEqual(changedParts, ['title', 'pages[2].text']);
    const described = utils.describeChangedParts(changedParts);
    assert.match(described, /书名/);
    assert.match(described, /第 ?2 ?页/);
    const long = utils.describeChangedParts([
      'pages[1].sceneTitle',
      'pages[1].text',
      'pages[1].visualDescription',
      'pages[1].mood',
      'pages[1].camera',
    ]);
    assert.match(long, /等/);
    assert.match(utils.buildGenerateSummary(draft), /《新书名》/);
    assert.match(utils.buildGenerateSummary(draft), /10 页/);
    const reviseSummary = utils.buildReviseSummary(draft, changedParts);
    assert.match(reviseSummary, /《新书名》/);
    assert.match(reviseSummary, /第 2 版/);
    assert.ok(reviseSummary.includes(described));
  });
});

describe('parseReviseIntent 修改意图解析', () => {
  test('空输入与基础目标关键词', () => {
    assert.deepEqual(parseReviseIntent(''), { targets: ['other'], pageNumbers: [], instruction: '' });
    assert.deepEqual(parseReviseIntent('   '), { targets: ['other'], pageNumbers: [], instruction: '' });
    assert.equal(parseReviseIntent(null).targets[0], 'other');
    assert.equal(parseReviseIntent('改一下书名').targets.includes('title'), true);
    assert.deepEqual(parseReviseIntent('改一下书名').targets, ['title']);
    assert.deepEqual(parseReviseIntent('封底寄语换个说法').targets, ['backcover']);
    assert.deepEqual(parseReviseIntent('把封面调亮一点').targets, ['cover']);
    assert.deepEqual(parseReviseIntent('把文字都改简单一点').targets, ['text']);
    assert.deepEqual(parseReviseIntent('把文字都改简单一点').pageNumbers, []);
    assert.deepEqual(parseReviseIntent('把插画改得鲜艳一些').targets, ['interior']);
    assert.deepEqual(parseReviseIntent('随便美化一点点').targets, ['other']);
    assert.equal(parseReviseIntent('改'.repeat(800)).instruction.length, 600);
  });

  test('阿拉伯数字、范围、列表与中文数字页码', () => {
    const a = parseReviseIntent('把第2页的文字改一下');
    assert.deepEqual(a.targets, ['text']);
    assert.deepEqual(a.pageNumbers, [2]);

    const b = parseReviseIntent('把第2页的插画改一下');
    assert.deepEqual(b.targets, ['interior']);
    assert.deepEqual(b.pageNumbers, [2]);

    const c = parseReviseIntent('把第2到4页改一下');
    assert.deepEqual(c.pageNumbers, [2, 3, 4]);
    assert.deepEqual([...c.targets].sort(), ['interior', 'text']);

    const d = parseReviseIntent('把第2-4页的正文改短');
    assert.deepEqual(d.pageNumbers, [2, 3, 4]);
    assert.deepEqual(d.targets, ['text']);

    const e = parseReviseIntent('把第2~4页的插图重画');
    assert.deepEqual(e.pageNumbers, [2, 3, 4]);
    assert.deepEqual(e.targets, ['interior']);

    const f = parseReviseIntent('把第二页的文字改短');
    assert.deepEqual(f.pageNumbers, [2]);
    assert.deepEqual(f.targets, ['text']);

    const g = parseReviseIntent('把第十页和第十二页的正文改一下', 20);
    assert.deepEqual(g.pageNumbers, [10, 12]);
    assert.deepEqual(g.targets, ['text']);

    const h = parseReviseIntent('把第二至四页的插图改一下', 20);
    assert.deepEqual(h.pageNumbers, [2, 3, 4]);
    assert.deepEqual(h.targets, ['interior']);

    const i = parseReviseIntent('第2、3页的插画换一下', 20);
    assert.deepEqual(i.pageNumbers, [2, 3]);
    assert.deepEqual(i.targets, ['interior']);

    const j = parseReviseIntent('第2页和第4页的正文都改一下', 20);
    assert.deepEqual(j.pageNumbers, [2, 4]);
    assert.deepEqual(j.targets, ['text']);

    const k = parseReviseIntent('2-4页文字改短', 20);
    assert.deepEqual(k.pageNumbers, [2, 3, 4]);
    assert.deepEqual(k.targets, ['text']);
  });

  test('所有页/每页扩展、越界页码过滤、maxPages 生效与通用页码修改', () => {
    const all = parseReviseIntent('把所有页的插画都改得更鲜艳', 6);
    assert.deepEqual(all.pageNumbers, [1, 2, 3, 4, 5, 6]);
    assert.deepEqual(all.targets, ['interior']);

    const every = parseReviseIntent('每一页的文字都改短一些', 5);
    assert.deepEqual(every.pageNumbers, [1, 2, 3, 4, 5]);
    assert.deepEqual(every.targets, ['text']);

    const whole = parseReviseIntent('整本绘本的文字都检查一下', 4);
    assert.deepEqual(whole.pageNumbers, [1, 2, 3, 4]);
    assert.deepEqual(whole.targets, ['text']);

    const ranged = parseReviseIntent('把第2到6页的文字改短', 4);
    assert.deepEqual(ranged.pageNumbers, [2, 3, 4]);
    assert.deepEqual(ranged.targets, ['text']);

    const outOfRange = parseReviseIntent('改一下第9页的插画', 8);
    assert.deepEqual(outOfRange.pageNumbers, []);
    assert.deepEqual(outOfRange.targets, ['other']);
    assert.equal(outOfRange.instruction, '改一下第9页的插画');

    const genericPage = parseReviseIntent('把第3页改一下', 8);
    assert.deepEqual(genericPage.pageNumbers, [3]);
    assert.deepEqual([...genericPage.targets].sort(), ['interior', 'text']);

    const titleAndPage = parseReviseIntent('改书名和第2页', 8);
    assert.deepEqual(titleAndPage.pageNumbers, [2]);
    assert.ok(titleAndPage.targets.includes('title'));
    assert.ok(titleAndPage.targets.includes('text'));
    assert.ok(titleAndPage.targets.includes('interior'));
  });

  test('keepNotes 提取保持语句', () => {
    const a = parseReviseIntent('把第2页的文字改简单一点，其余保持不变');
    assert.deepEqual(a.targets, ['text']);
    assert.deepEqual(a.pageNumbers, [2]);
    assert.match(a.keepNotes, /其余保持不变/);

    const b = parseReviseIntent('把第2页的插图改一下，其他内容保持原样。');
    assert.ok(b.keepNotes.includes('保持原样'));

    const c = parseReviseIntent('把第2页的文字改短一点');
    assert.equal('keepNotes' in c, false);

    const d = parseReviseIntent('把第2页插图改亮一点，原来的人物不要动');
    assert.match(d.keepNotes, /不要动/);
  });
});

/* --------------------------------------------------------------------------
 * 3. 渲染器（renderer.ts）
 * ------------------------------------------------------------------------ */

describe('绘本 HTML 渲染器', () => {
  test('escapeHtml 转义五个关键字符', () => {
    assert.equal(escapeHtml(`& < > " '`), '&amp; &lt; &gt; &quot; &#39;');
    assert.equal(escapeHtml(''), '');
  });

  test('完整离线 HTML：结构、交互脚本与无外部资源', () => {
    const draft = makeDraft();
    draft.pages[0].placeholderColor = '#abc';
    draft.pages[1].placeholderColor = 'red';
    const html = renderPicturebookHtml(draft);
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes('<html lang="zh-CN">'));
    assert.ok(html.includes('<meta charset="utf-8">'));
    assert.ok(html.includes('《星星邮递员》'));
    assert.ok(html.includes('夜空下的温暖旅程'));
    assert.ok(html.includes('小星'));
    assert.ok(html.includes('8 岁'));
    assert.ok(html.includes('温暖手绘童话风'));
    assert.ok(html.includes('共 10 页'));
    assert.equal((html.match(/data-kind="cover"/g) || []).length, 1);
    assert.equal((html.match(/data-kind="page"/g) || []).length, 10);
    assert.equal((html.match(/data-kind="back"/g) || []).length, 1);
    for (const page of draft.pages) {
      assert.ok(html.includes(page.sceneTitle));
      assert.ok(html.includes(page.text));
      assert.ok(html.includes(page.visualDescription));
      assert.ok(html.includes(page.mood));
      assert.ok(html.includes(page.camera));
      assert.ok(html.includes(`第 ${page.pageNumber} 页占位插画`));
    }
    assert.ok(html.includes('场景描述'));
    assert.ok(html.includes('封底寄语'));
    assert.ok(html.includes(draft.backCoverNote));
    assert.ok(html.includes('故事简介'));
    assert.ok(html.includes(draft.synopsis));
    assert.ok(html.includes('小作者：小星'));
    assert.ok(html.includes('登场角色'));

    for (const id of [
      'pb-stage',
      'pb-progress',
      'pb-prev',
      'pb-next',
      'pb-toc-toggle',
      'pb-toc',
      'pb-backdrop',
      'pb-toc-close',
      'pb-mode-toggle',
    ]) {
      assert.ok(html.includes(`id="${id}"`), `缺少元素 ${id}`);
    }
    assert.ok(html.includes('data-goto="0"'));
    assert.ok(html.includes('data-goto="1"'));
    assert.ok(html.includes('data-goto="4"'));
    assert.ok(html.includes('data-goto="5"'));
    assert.ok(html.includes("event.key === 'ArrowRight'"));
    assert.ok(html.includes("event.key === 'ArrowLeft'"));
    assert.ok(html.includes("event.key === 'Escape'"));
    assert.ok(html.includes('is-double'));
    assert.ok(html.includes('@media print'));

    // 合法 3 位色规范化为 6 位；非法颜色回退到安全色板
    assert.ok(html.includes('fill="#AABBCC"'));
    assert.ok(!html.includes('data-kind="page"') === false);
    assert.ok(!html.includes('fill="red"'));
    assert.ok(!/https?:\/\//i.test(html));
    assert.ok(!/xmlns/i.test(html));
    assert.ok(!/<link\b/i.test(html));
    assert.ok(!/<script\s+src/i.test(html));
    assert.ok(!html.includes('ST-P0'));

    const safe = renderPicturebookHtml(null);
    assert.ok(safe.startsWith('<!DOCTYPE html>'));
    assert.ok(safe.includes('我的原创绘本'));
  });

  test('模型文本全量转义，占位颜色不可注入', () => {
    const base = makeDraft();
    const evil = '<script>alert(1)</script>';
    const draft = makeDraft({
      title: `<script>alert('t')</script>`,
      subtitle: `"><img src=x onerror=alert(1)>`,
      authorNickname: '</title><script>alert(2)</script>',
      styleLabel: '</style><script>alert(style)</script>',
      synopsis: '<iframe src=javascript:alert(3)></iframe>',
      backCoverNote: '<svg onload=alert(4)>',
      characters: [
        {
          name: '<b onmouseover="alert(5)">小星</b>',
          role: evil,
          appearance: '" onload="alert(6)',
          outfit: '</svg><script>alert(7)</script>',
          traits: '<img src=x onerror=alert(8)>',
        },
      ],
      pages: base.pages.map((page, i) => ({
        ...page,
        sceneTitle: `场景</title><script>alert(9_${i})</script>`,
        text: `正文 ${evil} "quoted" & 'single'`,
        visualDescription: `画面</style><script>alert(10_${i})</script>`,
        mood: '<em>开心</em>',
        camera: '<script>alert(11)</script>',
        placeholderColor: 'red; background:url(javascript:alert(12))',
      })),
    });
    const html = renderPicturebookHtml(draft);
    for (const raw of [
      '<script>alert(1)</script>',
      "<script>alert('t')</script>",
      '"><img src=x onerror=alert(1)>',
      '</title><script>alert(2)</script>',
      '</style><script>alert(style)</script>',
      '<iframe src=javascript:alert(3)>',
      '<svg onload=alert(4)>',
      '<b onmouseover="alert(5)">',
      '</svg><script>alert(7)</script>',
      '<img src=x onerror=alert(8)>',
      '<script>alert(9_0)</script>',
      '<script>alert(10_0)</script>',
      '<em>开心</em>',
      '<script>alert(11)</script>',
      'javascript:alert(12)',
    ]) {
      assert.ok(!html.includes(raw), `未转义内容泄露：${raw}`);
    }
    assert.ok(html.includes('&lt;script&gt;alert(&#39;t&#39;)&lt;/script&gt;'));
    assert.ok(html.includes('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;'));
    assert.ok(html.includes('&lt;/title&gt;&lt;script&gt;alert(2)&lt;/script&gt;'));
    assert.ok(html.includes('&lt;iframe src=javascript:alert(3)&gt;&lt;/iframe&gt;'));
    assert.ok(html.includes('&lt;svg onload=alert(4)&gt;'));
    assert.ok(html.includes('&lt;b onmouseover=&quot;alert(5)&quot;&gt;小星&lt;/b&gt;'));
    assert.ok(html.includes('正文 &lt;script&gt;alert(1)&lt;/script&gt; &quot;quoted&quot; &amp; &#39;single&#39;'));
    assert.ok(html.includes('&lt;em&gt;开心&lt;/em&gt;'));
    // 非法占位颜色不得进入 fill 属性，统一使用安全色板
    assert.ok(!/fill="[^"]*url\(/i.test(html));
    assert.ok(!/fill="[^"]*;/i.test(html));
  });

  test('画好的书不留边：插画顶着书页铺满，字多的书把印字的地方加高', () => {
    const art = 'data:image/png;base64,iVBORw0KGgo=';
    const cssOf = (texts) => {
      const draft = makeDraft({ isPlaceholderArt: false, imageGenerationState: 'complete', coverImage: { dataUri: art }, backCoverImage: { dataUri: art } });
      draft.pages = draft.pages.map((page, i) => ({ ...page, text: texts[i] ?? texts[0], imageDataUri: art, imageStatus: 'ready' }));
      const html = renderPicturebookHtml(draft);
      assert.equal((html.match(/<img class="art"/g) || []).length, draft.pages.length + 2);
      return /<style>([\s\S]*?)<\/style>/.exec(html)[1];
    };
    const css = cssOf(['我有一个小小的愿望：飞到花丛里。']);
    const rulesOf = (name) => {
      const bodies = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) => selector.split(',').some((part) => part.trim().endsWith(name))).map(([, , body]) => body);
      assert.ok(bodies.length > 0, `样式里没有 ${name}`);
      return bodies.join(';');
    };
    for (const frame of ['.cover-art-frame', '.story-art-frame', '.back-art-frame']) {
      assert.doesNotMatch(rulesOf(frame), /padding|margin|border/, `${frame} 四周又留边了`);
    }
    assert.match(rulesOf('.art'), /width:100%;height:100%;object-fit:cover/);
    assert.doesNotMatch(rulesOf('.art'), /contain|padding|margin|border/);
    // 页码排在字的后面，不再浮在字上面
    assert.doesNotMatch(rulesOf('.folio'), /absolute/);

    const tall = (texts) => Number(/--tall:([\d.]+)/.exec(cssOf(texts))[1]);
    assert.equal(tall(['小龙说：你好！']), 1.25);
    const three = ['小龙说：你好！', Array(3).fill('豆豆嗡嗡地绕着小龙转了整整三大圈，说：“那我陪你一起去找，好不好呀？”').join('\n')];
    assert.ok(tall(three) > 1.25 && tall(three) < 1.46, '只要有一页字多，整本书都加高');
    assert.equal(tall(['从前有一条小龙。'.repeat(200)]), 1.46);
  });
});

/* --------------------------------------------------------------------------
 * 4. 本地存储（storage.ts，使用 fake localStorage / IndexedDB）
 * ------------------------------------------------------------------------ */

function makeFakeLocalStorage() {
  const data = new Map();
  return {
    _data: data,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
    clear() {
      data.clear();
    },
    key(index) {
      return Array.from(data.keys())[index] ?? null;
    },
    get length() {
      return data.size;
    },
  };
}

function makeFakeIndexedDb() {
  const databases = new Map();
  const control = { failPut: false, failGet: false, failDelete: false };
  const stats = {
    opens: [],
    createdStores: [],
    puts: [],
    deletes: [],
    gets: [],
    deleteDatabase: [],
    closed: 0,
  };

  function makeRequest() {
    return { result: undefined, error: null, onsuccess: null, onerror: null };
  }

  function open(name, version = 1) {
    stats.opens.push({ name, version });
    const req = {
      result: undefined,
      error: null,
      onupgradeneeded: null,
      onsuccess: null,
      onerror: null,
      onblocked: null,
    };
    setTimeout(() => {
      let db = databases.get(name);
      const needsUpgrade = !db || db._version < version;
      if (!db) {
        const stores = new Map();
        db = {
          name,
          _version: version,
          _closed: false,
          _stores: stores,
          objectStoreNames: {
            contains(storeName) {
              return stores.has(storeName);
            },
          },
          createObjectStore(storeName, options = {}) {
            const storeData = { map: new Map(), keyPath: options.keyPath || 'id' };
            stores.set(storeName, storeData);
            stats.createdStores.push({ name, storeName, keyPath: storeData.keyPath });
            return storeData;
          },
          close() {
            db._closed = true;
            stats.closed += 1;
          },
          transaction(storeName, mode) {
            const storeData = stores.get(storeName);
            if (!storeData) throw new Error('NotFoundError');
            let pending = 0;
            let settled = false;
            const tx = { oncomplete: null, onerror: null, onabort: null };
            const maybeComplete = () => {
              pending -= 1;
              if (pending === 0 && !settled) {
                settled = true;
                setTimeout(() => {
                  if (typeof tx.oncomplete === 'function') tx.oncomplete();
                }, 0);
              }
            };
            const failTx = () => {
              if (settled) return;
              settled = true;
              if (typeof tx.onerror === 'function') tx.onerror();
            };
            tx.objectStore = () => ({
              get(key) {
                const r = makeRequest();
                pending += 1;
                setTimeout(() => {
                  stats.gets.push({ name, storeName, key });
                  if (control.failGet) {
                    r.error = new Error('UnknownError');
                    if (typeof r.onerror === 'function') r.onerror();
                    failTx();
                    return;
                  }
                  r.result = storeData.map.get(key);
                  if (typeof r.onsuccess === 'function') r.onsuccess();
                  maybeComplete();
                }, 0);
                return r;
              },
              put(value) {
                const r = makeRequest();
                pending += 1;
                setTimeout(() => {
                  if (control.failPut) {
                    r.error = new Error('QuotaExceededError');
                    if (typeof r.onerror === 'function') r.onerror();
                    failTx();
                    return;
                  }
                  storeData.map.set(value[storeData.keyPath], value);
                  stats.puts.push({ name, storeName, value });
                  r.result = value[storeData.keyPath];
                  if (typeof r.onsuccess === 'function') r.onsuccess();
                  maybeComplete();
                }, 0);
                return r;
              },
              delete(key) {
                const r = makeRequest();
                pending += 1;
                setTimeout(() => {
                  if (control.failDelete) {
                    r.error = new Error('UnknownError');
                    if (typeof r.onerror === 'function') r.onerror();
                    failTx();
                    return;
                  }
                  storeData.map.delete(key);
                  stats.deletes.push({ name, storeName, key });
                  r.result = undefined;
                  if (typeof r.onsuccess === 'function') r.onsuccess();
                  maybeComplete();
                }, 0);
                return r;
              },
            });
            void mode;
            return tx;
          },
        };
        databases.set(name, db);
      }
      req.result = db;
      if (needsUpgrade) {
        if (typeof req.onupgradeneeded === 'function') req.onupgradeneeded();
      }
      setTimeout(() => {
        if (typeof req.onsuccess === 'function') req.onsuccess();
      }, 0);
    }, 0);
    return req;
  }

  return {
    control,
    stats,
    databases,
    fake: {
      open,
      deleteDatabase(name) {
        stats.deleteDatabase.push(name);
        const req = { onsuccess: null, onerror: null, onblocked: null };
        setTimeout(() => {
          databases.delete(name);
          if (typeof req.onsuccess === 'function') req.onsuccess();
        }, 0);
        return req;
      },
    },
  };
}

function restoreGlobal(name, descriptor) {
  if (descriptor) {
    Object.defineProperty(globalThis, name, descriptor);
  } else {
    try {
      delete globalThis[name];
    } catch {
      /* ignore */
    }
  }
}

describe('本地绘本存储（fake localStorage + IndexedDB）', () => {
  let savedLocalStorage;
  let savedIndexedDB;
  let ls;
  let fakeIdb;
  let control;
  let stats;

  beforeEach(() => {
    savedLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    savedIndexedDB = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    ls = makeFakeLocalStorage();
    fakeIdb = makeFakeIndexedDb();
    control = fakeIdb.control;
    stats = fakeIdb.stats;
    Object.defineProperty(globalThis, 'localStorage', {
      value: { ...ls, _data: ls._data },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      value: fakeIdb.fake,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    restoreGlobal('localStorage', savedLocalStorage);
    restoreGlobal('indexedDB', savedIndexedDB);
  });

  test('存储常量与 createSourceArtifactId 格式唯一', () => {
    assert.equal(PICTUREBOOK_CATALOG_KEY, 'starry_picturebook_catalog_v1');
    assert.equal(PICTUREBOOK_DB_NAME, 'starry_picturebook_db');
    assert.equal(PICTUREBOOK_STORE_NAME, 'drafts');
    assert.equal(PICTUREBOOK_DB_VERSION, 1);
    const a = createSourceArtifactId();
    const b = createSourceArtifactId();
    assert.match(a, /^pb_art_[A-Za-z0-9_-]+$/);
    assert.match(b, /^pb_art_[A-Za-z0-9_-]+$/);
    assert.notEqual(a, b);
  });

  test('目录容错读取：空、损坏、非数组、无效条目与无 localStorage', () => {
    assert.deepEqual(listPicturebookCatalog(), []);
    ls.setItem(PICTUREBOOK_CATALOG_KEY, '{bad json');
    assert.deepEqual(listPicturebookCatalog(), []);
    ls.setItem(PICTUREBOOK_CATALOG_KEY, JSON.stringify({ id: 'not-array' }));
    assert.deepEqual(listPicturebookCatalog(), []);
    const valid = {
      id: 'pb_1',
      sourceArtifactId: 'pb_art_1',
      title: '绘本一',
      authorNickname: '小星',
      style: 'warm-handpainted',
      styleLabel: '温暖手绘童话风',
      pageCount: 8,
      version: 1,
      status: 'draft',
      synopsis: '简介',
      createdAt: '2026-12-20T00:00:00.000Z',
      updatedAt: '2026-12-20T00:00:00.000Z',
      lesson: 2,
    };
    ls.setItem(
      PICTUREBOOK_CATALOG_KEY,
      JSON.stringify([
        valid,
        { ...valid, id: 'pb_bad_lesson', lesson: 1 },
        { ...valid, id: 'pb_bad_title', title: 5 },
        { ...valid, id: '', title: '空 id' },
        null,
        'oops',
      ]),
    );
    const list = listPicturebookCatalog();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, 'pb_1');

    Object.defineProperty(globalThis, 'localStorage', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    assert.deepEqual(listPicturebookCatalog(), []);
  });

  test('保存、读取、目录排序、sourceArtifactId 与 createdAt 稳定', async () => {
    const draft = makeDraft();
    const entry = await savePicturebookDraft(draft);
    assert.equal(entry.id, draft.id);
    assert.equal(entry.sourceArtifactId, draft.sourceArtifactId);
    assert.equal(entry.title, draft.title);
    assert.equal(entry.authorNickname, draft.authorNickname);
    assert.equal(entry.style, draft.style);
    assert.equal(entry.styleLabel, draft.styleLabel);
    assert.equal(entry.pageCount, 10);
    assert.equal(entry.version, 1);
    assert.equal(entry.status, 'draft');
    assert.equal(entry.synopsis, draft.synopsis);
    assert.equal(entry.createdAt, draft.createdAt);
    assert.equal(entry.updatedAt, draft.updatedAt);
    assert.equal(entry.lesson, 2);
    assert.deepEqual(Object.keys(entry).sort(), [
      'authorNickname',
      'createdAt',
      'id',
      'lesson',
      'pageCount',
      'sourceArtifactId',
      'status',
      'style',
      'styleLabel',
      'synopsis',
      'title',
      'updatedAt',
      'version',
    ].sort());

    assert.equal(stats.opens[0].name, PICTUREBOOK_DB_NAME);
    assert.equal(stats.opens[0].version, PICTUREBOOK_DB_VERSION);
    assert.equal(stats.createdStores[0].storeName, PICTUREBOOK_STORE_NAME);
    assert.equal(stats.createdStores[0].keyPath, 'id');
    assert.equal(stats.puts.length, 1);
    assert.equal(stats.puts[0].storeName, PICTUREBOOK_STORE_NAME);
    assert.deepEqual(stats.puts[0].value, draft);
    assert.ok(stats.closed >= 1);

    const storedCatalog = JSON.parse(ls.getItem(PICTUREBOOK_CATALOG_KEY));
    assert.deepEqual(storedCatalog, [entry]);

    // 保存后修改原对象不影响已存内容（写入的是深拷贝快照）
    draft.pages[0].text = '被外部修改';
    draft.title = '被外部修改';
    const loaded = await loadPicturebookDraft(entry.id);
    assert.equal(loaded.title, '星星邮递员');
    assert.equal(loaded.pages[0].text, '第1页的正文内容，小星星继续向前飞。');
    assert.equal(loaded.id, entry.id);
    assert.equal(loaded.version, 1);

    // 第二本保存后置顶
    const second = makeDraft({ id: 'pb_second', createdAt: '2026-12-21T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z' });
    const secondEntry = await savePicturebookDraft(second, 'saved');
    assert.equal(secondEntry.status, 'saved');
    let catalog = listPicturebookCatalog();
    assert.equal(catalog.length, 2);
    assert.equal(catalog[0].id, 'pb_second');
    assert.equal(catalog[1].id, entry.id);

    // 第一本再次更新：保持原 sourceArtifactId / createdAt，更新 version / updatedAt / status
    const updated = {
      ...makeDraft(),
      title: '更新后的书名',
      version: 2,
      sourceArtifactId: 'pb_art_changed_should_be_ignored',
      createdAt: '2026-12-22T00:00:00.000Z',
      updatedAt: '2026-12-22T12:00:00.000Z',
      pages: makeStory(4).pages.slice(0, 3),
    };
    const updatedEntry = await savePicturebookDraft(updated, 'saved');
    assert.equal(updatedEntry.id, draft.id);
    assert.equal(updatedEntry.sourceArtifactId, entry.sourceArtifactId);
    assert.equal(updatedEntry.createdAt, entry.createdAt);
    assert.equal(updatedEntry.updatedAt, '2026-12-22T12:00:00.000Z');
    assert.equal(updatedEntry.version, 2);
    assert.equal(updatedEntry.pageCount, 3);
    assert.equal(updatedEntry.status, 'saved');
    assert.equal(updatedEntry.title, '更新后的书名');
    catalog = listPicturebookCatalog();
    assert.equal(catalog.length, 2);
    assert.equal(catalog[0].id, draft.id);
    assert.equal(catalog[1].id, 'pb_second');
    const reloaded = await loadPicturebookDraft(draft.id);
    assert.equal(reloaded.title, '更新后的书名');
    assert.equal(reloaded.version, 2);
    assert.equal(reloaded.pages.length, 3);

    assert.equal(await loadPicturebookDraft('pb_not_exists'), null);
    assert.equal(await loadPicturebookDraft('   '), null);
    assert.equal(await loadPicturebookDraft(null), null);
  });

  test('loadPicturebookDraft 对异常存储形状与缺失 indexedDB 返回 null', async () => {
    await savePicturebookDraft(makeDraft());
    const db = fakeIdb.databases.get(PICTUREBOOK_DB_NAME);
    const store = db._stores.get(PICTUREBOOK_STORE_NAME);
    store.map.set('pb_broken', { id: 'pb_broken', pages: [] });
    assert.equal(await loadPicturebookDraft('pb_broken'), null);
    store.map.set('pb_not_object', 'oops');
    assert.equal(await loadPicturebookDraft('pb_not_object'), null);

    control.failGet = true;
    assert.equal(await loadPicturebookDraft('pb_test_fixture'), null);

    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    assert.equal(await loadPicturebookDraft('pb_test_fixture'), null);
  });

  test('删除单本绘本：IDB 与目录同步删除，未知 id 幂等', async () => {
    const draft = makeDraft();
    await savePicturebookDraft(draft);
    const second = makeDraft({ id: 'pb_keep' });
    await savePicturebookDraft(second);
    const db = fakeIdb.databases.get(PICTUREBOOK_DB_NAME);
    const store = db._stores.get(PICTUREBOOK_STORE_NAME);
    assert.equal(store.map.has(draft.id), true);

    await deletePicturebookDraft(draft.id);
    assert.equal(store.map.has(draft.id), false);
    assert.equal(await loadPicturebookDraft(draft.id), null);
    assert.deepEqual(listPicturebookCatalog().map((item) => item.id), ['pb_keep']);
    assert.ok(stats.deletes.some((item) => item.key === draft.id));

    await deletePicturebookDraft('pb_does_not_exist');
    assert.deepEqual(listPicturebookCatalog().map((item) => item.id), ['pb_keep']);

    await deletePicturebookDraft('   ');
    assert.deepEqual(listPicturebookCatalog().map((item) => item.id), ['pb_keep']);
  });

  test('清空存储：移除目录与数据库，可重复调用并支持重新保存', async () => {
    await savePicturebookDraft(makeDraft());
    await clearPicturebookStorage();
    assert.equal(ls.getItem(PICTUREBOOK_CATALOG_KEY), null);
    assert.deepEqual(listPicturebookCatalog(), []);
    assert.deepEqual(stats.deleteDatabase, [PICTUREBOOK_DB_NAME]);
    assert.equal(fakeIdb.databases.has(PICTUREBOOK_DB_NAME), false);

    await clearPicturebookStorage();
    assert.equal(stats.deleteDatabase.length, 2);

    await savePicturebookDraft(makeDraft());
    assert.equal(stats.createdStores.length, 2, '删除数据库后重新保存应重新建表');
    assert.equal(listPicturebookCatalog().length, 1);
    assert.equal((await loadPicturebookDraft('pb_test_fixture')).title, '星星邮递员');

    // 缺失 API 时清空不抛错
    Object.defineProperty(globalThis, 'localStorage', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    await clearPicturebookStorage();
  });

  test('save 校验失败与存储错误均抛出中文友好错误', async () => {
    const draft = makeDraft();
    await assert.rejects(
      () => savePicturebookDraft({ ...draft, id: '   ' }),
      (error) => error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) && !/Error|undefined/.test(error.message),
    );
    await assert.rejects(
      () => savePicturebookDraft({ ...draft, pages: [] }),
      (error) => error instanceof Error && /[\u4e00-\u9fff]/.test(error.message),
    );
    await assert.rejects(
      () => savePicturebookDraft(null),
      (error) => error instanceof Error && /[\u4e00-\u9fff]/.test(error.message),
    );
    await assert.rejects(
      () => savePicturebookDraft(draft, 'unknown'),
      (error) => error instanceof Error && /[\u4e00-\u9fff]/.test(error.message),
    );
    assert.equal(stats.puts.length, 0);

    // IndexedDB 不可用
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    await assert.rejects(
      () => savePicturebookDraft(draft),
      (error) =>
        error instanceof Error &&
        /[\u4e00-\u9fff]/.test(error.message) &&
        !/IndexedDB|indexedDB|Error/.test(error.message),
    );
    assert.deepEqual(listPicturebookCatalog(), []);
    await savePicturebookDraft; // keep reference
    Object.defineProperty(globalThis, 'indexedDB', {
      value: fakeIdb.fake,
      configurable: true,
      writable: true,
    });

    // IDB 写入失败
    control.failPut = true;
    await assert.rejects(
      () => savePicturebookDraft(draft),
      (error) => error instanceof Error && /[\u4e00-\u9fff]/.test(error.message),
    );
    assert.deepEqual(listPicturebookCatalog(), []);
    control.failPut = false;

    // localStorage 写入失败
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: () => null,
        setItem: () => {
          throw new Error('QuotaExceededError: localStorage full');
        },
        removeItem: () => {},
      },
      configurable: true,
      writable: true,
    });
    await assert.rejects(
      () => savePicturebookDraft(draft),
      (error) =>
        error instanceof Error &&
        /[\u4e00-\u9fff]/.test(error.message) &&
        !/Quota|localStorage/.test(error.message),
    );
  });

  test('delete 失败抛出中文错误且保留目录；无 indexedDB 时仍可清理目录', async () => {
    const draft = makeDraft();
    await savePicturebookDraft(draft);
    control.failDelete = true;
    await assert.rejects(
      () => deletePicturebookDraft(draft.id),
      (error) => error instanceof Error && /[\u4e00-\u9fff]/.test(error.message),
    );
    assert.deepEqual(listPicturebookCatalog().map((item) => item.id), [draft.id]);
    control.failDelete = false;

    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    await deletePicturebookDraft(draft.id);
    assert.deepEqual(listPicturebookCatalog(), []);
  });
});

/* --------------------------------------------------------------------------
 * 5. 测试服务与前端 agent（fake 上游 DeepSeek，不触网）
 * ------------------------------------------------------------------------ */

async function startStub(handler) {
  const sockets = new Set();
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      const record = { method: req.method, url: req.url, headers: req.headers, text, json };
      requests.push(record);
      let out;
      try {
        out = await handler(record, requests.length - 1);
      } catch {
        out = { status: 500, body: { error: 'stub failure' } };
      }
      if (!out || out.hang) return;
      if (res.writableEnded) return;
      const headers = { 'Content-Type': 'application/json', ...(out.headers || {}) };
      res.writeHead(out.status ?? 200, headers);
      res.end(out.raw !== undefined ? out.raw : JSON.stringify(out.body ?? {}));
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => {
        server.close(resolve);
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
    },
  };
}

async function makeDeadEndpoint() {
  const stub = await startStub(() => ({ status: 200, body: { ok: true } }));
  const url = stub.url;
  await stub.close();
  return url;
}

function chatResponse(content, extra = {}) {
  return {
    id: 'chatcmpl_test',
    object: 'chat.completion',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content,
          ...(extra.reasoning ? { reasoning_content: extra.reasoning } : {}),
        },
        finish_reason: extra.finishReason || 'stop',
      },
    ],
    usage: { prompt_tokens: 11, completion_tokens: 22, total_tokens: 33 },
  };
}

function storyContent(pageCount, extra = {}) {
  const story = makeStory(pageCount, extra.storyOverrides || {});
  return extra.fenced === false ? JSON.stringify(story) : '```json\n' + JSON.stringify(story) + '\n```';
}

const ENV_KEYS = [
  'DEEPSEEK_BASE_URL',
  'DEEPSEEK_API_KEY',
  'DEEPSEEK_MODEL',
  'DEEPSEEK_MAX_TOKENS',
  'DEEPSEEK_TIMEOUT_MS',
  'DEEPSEEK_THINKING',
];

async function startLocalServer(t, env, logDir) {
  const saved = {};
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  for (const key of ENV_KEYS) {
    if (Object.prototype.hasOwnProperty.call(env, key)) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
  }
  const server = createDeepSeekTestServer({ logDir });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => {
      server.close(resolve);
      if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    });
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });
  return { url, server };
}

async function requestJson(url, init) {
  const response = await fetch(url, init);
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { response, data };
}

function postJson(url, body) {
  return requestJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function makeLogDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pb-core-logs-'));
}

function readLogs(logDir) {
  const files = fs.existsSync(logDir) ? fs.readdirSync(logDir).filter((name) => name.endsWith('.jsonl')) : [];
  let raw = '';
  const entries = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(logDir, file), 'utf8');
    raw += text;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        entries.push(JSON.parse(line));
      } catch {
        /* ignore malformed log line */
      }
    }
  }
  return { files, entries, raw };
}

describe('DeepSeek 测试服务与前端 agent 集成', () => {
  const TEST_KEY = 'starry-fixture-token-12345';
  const TEST_MODEL = 'deepseek-test-model';
  const THINK_MARKER = '绝不该出现在日志里的内部思考内容';

  test('health / CORS / 405 / 404 与 /api/agent/health 回归', async (t) => {
    const logDir = makeLogDir();
    t.after(() => fs.rmSync(logDir, { recursive: true, force: true }));
    const dead = await makeDeadEndpoint();
    const upstream = await startStub(() => ({ status: 200, body: chatResponse(storyContent(4)) }));
    t.after(() => upstream.close());
    const srv = await startLocalServer(
      t,
      {
        DEEPSEEK_BASE_URL: upstream.url,
        DEEPSEEK_API_KEY: TEST_KEY,
        DEEPSEEK_MODEL: TEST_MODEL,
      },
      logDir,
    );

    const agentHealth = await requestJson(`${srv.url}/api/agent/health`);
    assert.equal(agentHealth.response.status, 200);
    assert.equal(agentHealth.data.ok, true);
    assert.equal(agentHealth.data.configured, true);
    assert.equal(agentHealth.data.model, TEST_MODEL);
    assert.equal(agentHealth.data.adapterId, 'deepseek-local-proxy');
    assert.ok(agentHealth.data.baseUrlHost.startsWith('127.0.0.1:'));

    const pbHealth = await requestJson(`${srv.url}/api/picturebook/health`);
    assert.equal(pbHealth.response.status, 200);
    assert.equal(pbHealth.data.ok, true);
    assert.equal(pbHealth.data.configured, true);
    assert.equal(pbHealth.data.model, TEST_MODEL);
    assert.equal(pbHealth.data.adapterId, 'deepseek-local-proxy');
    assert.equal(pbHealth.data.baseUrlHost, agentHealth.data.baseUrlHost);

    const health = await probePicturebookHealth(srv.url);
    assert.equal(health.ok, true);
    assert.equal(health.configured, true);
    assert.equal(health.model, TEST_MODEL);
    assert.equal(health.adapterId, 'deepseek-local-proxy');
    assert.equal('baseUrlHost' in health, false);

    assert.equal(await probePicturebookHealth(dead, 400), null);

    const preflight = await fetch(`${srv.url}/api/picturebook/generate`, { method: 'OPTIONS' });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
    assert.match(preflight.headers.get('access-control-allow-methods'), /POST/);
    assert.match(preflight.headers.get('access-control-allow-headers'), /Content-Type/i);

    const wrongMethod = await requestJson(`${srv.url}/api/picturebook/health`, { method: 'POST', body: '{}' });
    assert.equal(wrongMethod.response.status, 405);
    assert.equal(wrongMethod.data.ok, false);
    assert.match(wrongMethod.data.error, /[\u4e00-\u9fff]/);

    const wrongPbMethod = await requestJson(`${srv.url}/api/picturebook/generate`);
    assert.equal(wrongPbMethod.response.status, 405);
    assert.equal(wrongPbMethod.data.ok, false);

    const unknown = await requestJson(`${srv.url}/api/picturebook/not-exist`);
    assert.equal(unknown.response.status, 404);
    assert.equal(unknown.data.ok, false);
    assert.match(unknown.data.error, /[\u4e00-\u9fff]/);

    // 未配置 key：健康检查 configured=false，生成/修改返回中文配置提示
    delete process.env.DEEPSEEK_API_KEY;
    const unconfigured = await requestJson(`${srv.url}/api/picturebook/health`);
    assert.equal(unconfigured.data.configured, false);
    const probeUnconfigured = await probePicturebookHealth(srv.url);
    assert.deepEqual(probeUnconfigured, { ok: true, configured: false, model: TEST_MODEL, adapterId: 'deepseek-local-proxy' });

    const noKeyGenerate = await postJson(`${srv.url}/api/picturebook/generate`, { input: CUSTOM_INPUT });
    assert.equal(noKeyGenerate.response.status, 502);
    assert.equal(noKeyGenerate.data.ok, false);
    assert.match(noKeyGenerate.data.error, /[\u4e00-\u9fff]/);
    assert.equal(upstream.requests.length, 0);
    const logs = readLogs(logDir);
    assert.ok(logs.entries.length >= 1);
    const unconfiguredLog = logs.entries.find((entry) => entry.mode === 'picturebook-generate');
    assert.equal(unconfiguredLog.status, 'error');
    assert.equal(unconfiguredLog.httpStatus, 502);
    assert.ok(!logs.raw.includes(TEST_KEY));
    assert.ok(!logs.raw.includes('starry-fixture-token'));
  });

  test('generate 端到端成功：请求体、返回草稿、ID 保留与脱敏日志', async (t) => {
    const logDir = makeLogDir();
    t.after(() => fs.rmSync(logDir, { recursive: true, force: true }));
    const upstream = await startStub(() => ({
      status: 200,
      body: chatResponse(storyContent(10), { reasoning: THINK_MARKER }),
    }));
    t.after(() => upstream.close());
    const srv = await startLocalServer(
      t,
      {
        DEEPSEEK_BASE_URL: upstream.url,
        DEEPSEEK_API_KEY: TEST_KEY,
        DEEPSEEK_MODEL: TEST_MODEL,
        DEEPSEEK_MAX_TOKENS: '4096',
        DEEPSEEK_TIMEOUT_MS: '5000',
        DEEPSEEK_THINKING: 'disabled',
      },
      logDir,
    );

    const result = await generatePicturebookDraft(CUSTOM_INPUT, {
      endpoint: srv.url,
      draftId: 'pb_custom_001',
      sourceArtifactId: 'pb_art_custom_001',
    });
    assert.equal(result.ok, true);
    assert.equal(result.model, TEST_MODEL);
    const draft = result.draft;
    assert.equal(draft.id, 'pb_custom_001');
    assert.equal(draft.sourceArtifactId, 'pb_art_custom_001');
    assert.equal(draft.version, 1);
    assert.equal(draft.title, '星星邮递员');
    assert.equal(draft.subtitle, '夜空下的温暖旅程');
    assert.equal(draft.authorNickname, '小星');
    assert.equal(draft.authorAge, '8 岁');
    assert.equal(draft.style, 'warm-handpainted');
    assert.equal(draft.styleLabel, '温暖手绘童话风');
    assert.equal(draft.mode, 'premium');
    assert.equal(draft.isPlaceholderArt, true);
    assert.equal(draft.pages.length, 10);
    assert.equal(draft.pages[0].placeholderColor, '#FBEEDB');
    assert.equal(draft.characters.length, 1);
    assert.equal(draft.input.pageCount, 10);
    assert.equal(draft.prompt, buildPrompt(utils.normalizeFormInput(CUSTOM_INPUT)));
    assert.ok(result.summary.includes('星星邮递员'));
    assert.ok(result.summary.includes('10 页'));
    assert.ok(!JSON.stringify(result).includes(THINK_MARKER));
    assert.ok(!Number.isNaN(Date.parse(draft.createdAt)));
    assert.equal(draft.createdAt, draft.updatedAt);

    assert.equal(upstream.requests.length, 1);
    const req = upstream.requests[0];
    assert.equal(req.url, '/chat/completions');
    assert.equal(req.headers.authorization, `Bearer ${TEST_KEY}`);
    assert.equal(req.json.model, TEST_MODEL);
    assert.equal(req.json.max_tokens, 4096);
    assert.equal(req.json.stream, false);
    assert.equal(req.json.thinking.type, 'disabled');
    assert.equal(typeof req.json.temperature, 'number');
    assert.equal(req.json.messages.length, 2);
    assert.equal(req.json.messages[0].role, 'system');
    assert.equal(req.json.messages[1].role, 'user');
    const expectedPrompt = buildPrompt(utils.normalizeFormInput(CUSTOM_INPUT));
    assert.ok(req.json.messages[1].content.includes(expectedPrompt));
    assert.ok(req.json.messages[1].content.includes('10 页'));
    assert.ok(!req.text.includes('ST-P0'));

    const logs = readLogs(logDir);
    assert.ok(logs.files.length >= 1);
    assert.equal(logs.entries.length, 1);
    const entry = logs.entries[0];
    assert.equal(entry.mode, 'picturebook-generate');
    assert.equal(entry.status, 'ok');
    assert.equal(entry.httpStatus, 200);
    assert.equal(entry.model, TEST_MODEL);
    assert.equal(typeof entry.elapsedMs, 'number');
    assert.equal(entry.prompt, expectedPrompt);
    assert.equal(entry.requestPrompt, expectedPrompt);
    assert.equal(entry.instruction, null);
    assert.deepEqual(entry.extraction, { attempted: false, ok: false, htmlLength: 0, error: null });
    assert.deepEqual(entry.usage, { prompt_tokens: 11, completion_tokens: 22, total_tokens: 33 });
    assert.equal(entry.finishReason, 'stop');
    assert.equal(entry.hadReasoningContent, true);
    assert.equal(entry.upstreamStatus, 200);
    assert.equal(entry.error, null);
    assert.ok(!logs.raw.includes(TEST_KEY));
    assert.ok(!logs.raw.includes('starry-fixture-token'));
    assert.ok(!logs.raw.includes(THINK_MARKER));
    assert.ok(!logs.raw.includes('星星邮递员'));
    assert.ok(!logs.raw.includes('chatcmpl_test'));

    // 直接请求服务（不经 agent）与无效自定义 ID 被忽略
    const direct = await postJson(`${srv.url}/api/picturebook/generate`, {
      input: CUSTOM_INPUT,
      draftId: 'bad id with spaces!',
      sourceArtifactId: '../evil',
    });
    assert.equal(direct.response.status, 200);
    assert.equal(direct.data.ok, true);
    assert.match(direct.data.draft.id, /^pb_/);
    assert.match(direct.data.draft.sourceArtifactId, /^pb_art_/);
    assert.equal(direct.data.adapterId, 'deepseek-local-proxy');
    assert.equal(direct.data.draft.pages.length, 10);
    assert.ok(!JSON.stringify(direct.data).includes(THINK_MARKER));
    assert.equal(upstream.requests.length, 2);
  });

  test('generate 重试、上游失败与非法请求的错误处理', async (t) => {
    const logDir = makeLogDir();
    t.after(() => fs.rmSync(logDir, { recursive: true, force: true }));
    let mode = 'retry';
    const upstream = await startStub((req, index) => {
      if (mode === 'retry') {
        if (index === 0) return { status: 200, body: chatResponse('不是 JSON：{oops') };
        return { status: 200, body: chatResponse(storyContent(10)) };
      }
      if (mode === 'always_bad') return { status: 200, body: chatResponse('{仍然不是 JSON oops') };
      if (mode === 'upstream_429') {
        return { status: 429, body: { error: { message: 'rate limit secret detail' } } };
      }
      return { status: 200, body: chatResponse(storyContent(10)) };
    });
    t.after(() => upstream.close());
    const srv = await startLocalServer(
      t,
      {
        DEEPSEEK_BASE_URL: upstream.url,
        DEEPSEEK_API_KEY: TEST_KEY,
        DEEPSEEK_MODEL: TEST_MODEL,
        DEEPSEEK_TIMEOUT_MS: '5000',
      },
      logDir,
    );

    // 第一次返回坏内容、第二次成功；同时验证 think 前缀与 fence 解析
    const retryResult = await generatePicturebookDraft(CUSTOM_INPUT, { endpoint: srv.url });
    assert.equal(retryResult.ok, true);
    assert.equal(retryResult.draft.title, '星星邮递员');
    assert.equal(upstream.requests.length, 2);
    assert.equal(upstream.requests[0].json.temperature, 0.7);
    assert.equal(upstream.requests[1].json.temperature, 0.4);
    let logs = readLogs(logDir);
    assert.equal(logs.entries.length, 1);
    assert.equal(logs.entries[0].status, 'ok');
    assert.equal(logs.entries[0].mode, 'picturebook-generate');
    assert.ok(!logs.raw.includes('不是 JSON'));
    assert.ok(!logs.raw.includes(TEST_KEY));

    // 始终失败：重试 2 次后 502，错误文案为中文且不泄露原始响应/key
    mode = 'always_bad';
    const before = upstream.requests.length;
    const bad = await postJson(`${srv.url}/api/picturebook/generate`, { input: CUSTOM_INPUT });
    assert.equal(bad.response.status, 502);
    assert.equal(bad.data.ok, false);
    assert.match(bad.data.error, /[\u4e00-\u9fff]/);
    assert.ok(!bad.data.error.includes('oops'));
    assert.ok(!bad.data.error.includes(TEST_KEY));
    assert.equal(upstream.requests.length, before + 2);
    logs = readLogs(logDir);
    const errorEntry = logs.entries[logs.entries.length - 1];
    assert.equal(errorEntry.status, 'error');
    assert.equal(errorEntry.httpStatus, 502);
    assert.match(errorEntry.error, /[\u4e00-\u9fff]/);
    assert.ok(!logs.raw.includes('仍然不是 JSON'));
    assert.ok(!logs.raw.includes(TEST_KEY));

    // 上游返回 500/429：返回 502 中文且不重试、不泄露上游原始信息
    mode = 'upstream_429';
    const before429 = upstream.requests.length;
    const failedUpstream = await postJson(`${srv.url}/api/picturebook/generate`, { input: CUSTOM_INPUT });
    assert.equal(failedUpstream.response.status, 502);
    assert.equal(failedUpstream.data.ok, false);
    assert.match(failedUpstream.data.error, /[\u4e00-\u9fff]/);
    assert.ok(!failedUpstream.data.error.includes('rate limit'));
    assert.ok(!failedUpstream.data.error.includes(TEST_KEY));
    assert.equal(upstream.requests.length, before429 + 1);
    const failedLog = readLogs(logDir).entries.at(-1);
    assert.equal(failedLog.status, 'error');
    assert.equal(failedLog.upstreamStatus, 429);

    mode = 'ok';
    // 非法输入：缺昵称 → 400 中文，不调用上游
    const beforeInvalid = upstream.requests.length;
    const missingNickname = await postJson(`${srv.url}/api/picturebook/generate`, {
      input: { ...CUSTOM_INPUT, nickname: '   ' },
    });
    assert.equal(missingNickname.response.status, 400);
    assert.equal(missingNickname.data.ok, false);
    assert.match(missingNickname.data.error, /[\u4e00-\u9fff]/);
    const badJson = await requestJson(`${srv.url}/api/picturebook/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    assert.equal(badJson.response.status, 400);
    assert.match(badJson.data.error, /[\u4e00-\u9fff]/);
    const wrongPages = await postJson(`${srv.url}/api/picturebook/generate`, {
      input: { ...CUSTOM_INPUT, pageCount: 2 },
    });
    assert.equal(wrongPages.response.status, 400);
    assert.match(wrongPages.data.error, /[\u4e00-\u9fff]/);
    assert.equal(upstream.requests.length, beforeInvalid);

    // agent 输入前置校验：不发起网络请求
    const emptyNick = await generatePicturebookDraft({ ...CUSTOM_INPUT, nickname: '   ' }, { endpoint: srv.url });
    assert.equal(emptyNick.ok, false);
    assert.match(emptyNick.error, /昵称/);
    const nonObject = await generatePicturebookDraft(null, { endpoint: srv.url });
    assert.equal(nonObject.ok, false);
    assert.match(nonObject.error, /[\u4e00-\u9fff]/);
    assert.equal(upstream.requests.length, beforeInvalid);
  });

  test('revise 端到端：严格范围应用、越权忽略、摘要与日志', async (t) => {
    const logDir = makeLogDir();
    t.after(() => fs.rmSync(logDir, { recursive: true, force: true }));
    const baseDraft = drawn(makeDraft());
    const baseSnapshot = clone(baseDraft);
    let patchPayload = {
      title: '不该改的书名',
      subtitle: '不该改的副标题',
      synopsis: '不该改的简介',
      backCoverNote: '不该改的封底',
      characters: [{ name: '坏人', role: '配角', appearance: 'a', outfit: 'o' }],
      input: { nickname: '黑客' },
      prompt: '不该改的提示词',
      version: 99,
      pages: [
        { pageNumber: 1, text: '不该改第1页', sceneTitle: '不该改标题1', visualDescription: '不该改画面1' },
        {
          pageNumber: 2,
          sceneTitle: '邮筒旁的新发现',
          text: '小星把信交给了松鼠朋友。',
          visualDescription: '不该改画面2',
          mood: '紧张',
          camera: '特写',
          placeholderColor: '#000000',
        },
        { pageNumber: 3, text: '不该改第3页', visualDescription: '不该改画面3' },
        { pageNumber: 99, text: '不存在的页' },
      ],
    };
    const NEW_TEXT = '小星把信交给了松鼠朋友。';
    const upstream = await startStub(() => ({
      status: 200,
      body: chatResponse(JSON.stringify(patchPayload), { reasoning: THINK_MARKER }),
    }));
    t.after(() => upstream.close());
    const srv = await startLocalServer(
      t,
      {
        DEEPSEEK_BASE_URL: upstream.url,
        DEEPSEEK_API_KEY: TEST_KEY,
        DEEPSEEK_MODEL: TEST_MODEL,
        DEEPSEEK_TIMEOUT_MS: '5000',
      },
      logDir,
    );

    const scope = { targets: ['text'], pageNumbers: [2], instruction: '把第2页的文字改短一点' };
    const result = await revisePicturebookDraft(baseDraft, scope, { endpoint: srv.url });
    assert.equal(result.ok, true);
    assert.equal(result.model, TEST_MODEL);
    assert.deepEqual(result.changedParts, ['pages[2].sceneTitle', 'pages[2].text']);
    assert.ok(result.summary.includes('第 2 版'));
    assert.ok(result.summary.includes('星星邮递员'));
    const draft = result.draft;
    assert.equal(draft.id, baseDraft.id);
    assert.equal(draft.sourceArtifactId, baseDraft.sourceArtifactId);
    assert.equal(draft.version, 2);
    assert.equal(draft.updatedAt !== baseDraft.updatedAt, true);
    assert.equal(draft.title, baseDraft.title);
    assert.equal(draft.subtitle, baseDraft.subtitle);
    assert.equal(draft.synopsis, baseDraft.synopsis);
    assert.equal(draft.backCoverNote, baseDraft.backCoverNote);
    assert.deepEqual(draft.characters, baseDraft.characters);
    assert.deepEqual(draft.input, baseDraft.input);
    assert.equal(draft.prompt, baseDraft.prompt);
    assert.equal(draft.pages[0].text, baseDraft.pages[0].text);
    assert.equal(draft.pages[0].sceneTitle, baseDraft.pages[0].sceneTitle);
    assert.equal(draft.pages[1].sceneTitle, '邮筒旁的新发现');
    assert.equal(draft.pages[1].text, NEW_TEXT);
    assert.equal(draft.pages[1].visualDescription, baseDraft.pages[1].visualDescription);
    assert.equal(draft.pages[1].mood, baseDraft.pages[1].mood);
    assert.equal(draft.pages[1].camera, baseDraft.pages[1].camera);
    assert.equal(draft.pages[1].placeholderColor, baseDraft.pages[1].placeholderColor);
    assert.deepEqual(draft.pages[2], baseDraft.pages[2]);
    assert.deepEqual(draft.pages[3], baseDraft.pages[3]);
    assert.deepEqual(baseDraft, baseSnapshot);

    assert.equal(upstream.requests.length, 1);
    const req = upstream.requests[0];
    assert.equal(req.headers.authorization, `Bearer ${TEST_KEY}`);
    assert.equal(req.json.model, TEST_MODEL);
    assert.equal(req.json.max_tokens, 6000);
    assert.equal(req.json.messages.length, 2);
    const userContent = req.json.messages[1].content;
    assert.ok(userContent.includes(baseDraft.title));
    assert.ok(userContent.includes('把第2页的文字改短一点'));
    assert.ok(userContent.includes(draftSnapshotJson(baseDraft)));
    assert.match(userContent, /text、sceneTitle/);
    assert.ok(!req.text.includes('ST-P0'));

    let logs = readLogs(logDir);
    assert.equal(logs.entries.length, 1);
    const entry = logs.entries[0];
    assert.equal(entry.mode, 'picturebook-revise');
    assert.equal(entry.status, 'ok');
    assert.equal(entry.httpStatus, 200);
    assert.equal(entry.instruction, '把第2页的文字改短一点');
    assert.equal(entry.hadReasoningContent, true);
    assert.equal(entry.upstreamStatus, 200);
    assert.equal(entry.error, null);
    assert.ok(entry.prompt.includes('修订目标页或位置'));
    assert.ok(!logs.raw.includes(TEST_KEY));
    assert.ok(!logs.raw.includes('starry-fixture-token'));
    assert.ok(!logs.raw.includes(THINK_MARKER));
    assert.ok(!logs.raw.includes(NEW_TEXT));
    assert.ok(!logs.raw.includes('chatcmpl_test'));

    // 使用 parseReviseIntent 解析保持语句 + 续改（版本 3）
    patchPayload = {
      title: '偷偷改书名',
      pages: [{ pageNumber: 2, text: '小星把信送给了松鼠朋友。' }],
    };
    const parsedScope = parseReviseIntent('把第二页的文字再改短一点，其余保持不变', 4);
    assert.deepEqual(parsedScope.targets, ['text']);
    assert.deepEqual(parsedScope.pageNumbers, [2]);
    assert.match(parsedScope.keepNotes, /其余保持不变/);
    const secondResult = await revisePicturebookDraft(draft, parsedScope, { endpoint: srv.url });
    assert.equal(secondResult.ok, true);
    assert.equal(secondResult.draft.version, 3);
    assert.deepEqual(secondResult.changedParts, ['pages[2].text']);
    assert.equal(secondResult.draft.pages[1].text, '小星把信送给了松鼠朋友。');
    assert.equal(secondResult.draft.pages[1].sceneTitle, '邮筒旁的新发现');
    assert.equal(secondResult.draft.title, baseDraft.title);
    assert.ok(secondResult.summary.includes('第 3 版'));
    const secondUserContent = upstream.requests[1].json.messages[1].content;
    assert.ok(secondUserContent.includes('其余保持不变'));

    // 无有效改动：服务端重试 2 次后 502 中文；agent 返回失败中文
    patchPayload = { title: '只有越权字段', pages: [{ pageNumber: 3, text: '越权页' }] };
    const beforeNoop = upstream.requests.length;
    const noop = await revisePicturebookDraft(
      draft,
      { targets: ['text'], pageNumbers: [2], instruction: '只改第2页文字' },
      { endpoint: srv.url },
    );
    assert.equal(noop.ok, false);
    assert.match(noop.error, /[\u4e00-\u9fff]/);
    assert.match(noop.error, /没有可以保存的修改|更具体/);
    assert.equal(upstream.requests.length, beforeNoop + 2);
    logs = readLogs(logDir);
    const noopLog = logs.entries.at(-1);
    assert.equal(noopLog.mode, 'picturebook-revise');
    assert.equal(noopLog.status, 'error');
    assert.equal(noopLog.httpStatus, 502);
    assert.match(noopLog.error, /没有可以保存的修改|更具体/);
    assert.ok(!logs.raw.includes(TEST_KEY));

    // 代理前置校验：不合法草稿/空指令/空范围直接失败，不触达上游
    const beforePrecheck = upstream.requests.length;
    const badDraft = await revisePicturebookDraft(null, { targets: ['text'], pageNumbers: [2], instruction: '改' }, { endpoint: srv.url });
    assert.equal(badDraft.ok, false);
    assert.match(badDraft.error, /[\u4e00-\u9fff]/);
    const emptyInstruction = await revisePicturebookDraft(draft, { targets: ['text'], pageNumbers: [2], instruction: '   ' }, { endpoint: srv.url });
    assert.equal(emptyInstruction.ok, false);
    assert.match(emptyInstruction.error, /[\u4e00-\u9fff]/);
    const emptyScope = await revisePicturebookDraft(draft, { targets: [], pageNumbers: [], instruction: '改一下' }, { endpoint: srv.url });
    assert.equal(emptyScope.ok, false);
    assert.match(emptyScope.error, /[\u4e00-\u9fff]/);
    assert.equal(upstream.requests.length, beforePrecheck);

    // 服务端非法请求 400 中文
    const serverBadScope = await postJson(`${srv.url}/api/picturebook/revise`, {
      draft: baseDraft,
      scope: { targets: [], pageNumbers: [], instruction: '改一下' },
    });
    assert.equal(serverBadScope.response.status, 400);
    assert.equal(serverBadScope.data.ok, false);
    assert.match(serverBadScope.data.error, /[\u4e00-\u9fff]/);
    const serverBadDraft = await postJson(`${srv.url}/api/picturebook/revise`, {
      draft: { ...baseDraft, pages: [] },
      scope,
    });
    assert.equal(serverBadDraft.response.status, 400);
    assert.match(serverBadDraft.data.error, /[\u4e00-\u9fff]/);
    assert.equal(upstream.requests.length, beforePrecheck);
  });

  test('网络失败、超时与代理响应校验', async (t) => {
    const logDir = makeLogDir();
    t.after(() => fs.rmSync(logDir, { recursive: true, force: true }));
    const dead = await makeDeadEndpoint();
    const draft = makeDraft();
    const scope = { targets: ['text'], pageNumbers: [2], instruction: '改第2页文字' };

    const genDead = await generatePicturebookDraft(CUSTOM_INPUT, { endpoint: dead, timeoutMs: 800 });
    assert.equal(genDead.ok, false);
    assert.match(genDead.error, /[\u4e00-\u9fff]/);
    const revDead = await revisePicturebookDraft(draft, scope, { endpoint: dead, timeoutMs: 800 });
    assert.equal(revDead.ok, false);
    assert.match(revDead.error, /[\u4e00-\u9fff]/);
    assert.equal(await probePicturebookHealth(dead, 400), null);
    assert.equal(DEFAULT_PICTUREBOOK_ENDPOINT, 'http://127.0.0.1:4180');
    // 自己电脑上（开发、双击离线版）找本机的 4180；网站放到服务器上，就找同一个地址
    for (const [page, address] of [
      ['http://localhost:5173/#lesson3', 'http://127.0.0.1:4180'],
      ['http://127.0.0.1:5310/', 'http://127.0.0.1:4180'],
      ['file:///D:/starry/index.html', 'http://127.0.0.1:4180'],
      ['https://starry.example/#lesson2-studio', 'https://starry.example'],
      ['http://192.0.2.7:8080/', 'http://192.0.2.7:8080'],
    ]) assert.equal(agentAddress(new URL(page)), address, page);

    // 超时：上游挂起，生成服务很快超时
    const hang = await startStub(() => ({ hang: true }));
    t.after(() => hang.close());
    const srv = await startLocalServer(
      t,
      {
        DEEPSEEK_BASE_URL: hang.url,
        DEEPSEEK_API_KEY: TEST_KEY,
        DEEPSEEK_MODEL: TEST_MODEL,
        DEEPSEEK_TIMEOUT_MS: '250',
      },
      logDir,
    );
    const timedOut = await generatePicturebookDraft(CUSTOM_INPUT, { endpoint: srv.url, timeoutMs: 120 });
    assert.equal(timedOut.ok, false);
    assert.match(timedOut.error, /[\u4e00-\u9fff]/);
    await new Promise((resolve) => setTimeout(resolve, 700));

    // 非 JSON 健康检查响应 → null
    const weird = await startStub(() => ({ status: 200, raw: 'not json' }));
    t.after(() => weird.close());
    assert.equal(await probePicturebookHealth(weird.url, 500), null);
    const healthNotOk = await startStub(() => ({ status: 503, body: { ok: false } }));
    t.after(() => healthNotOk.close());
    assert.equal(await probePicturebookHealth(healthNotOk.url, 500), null);

    // 代理响应校验：不完整 draft、版本未递增、changedParts 为空
    const badGen = await startStub(() => ({
      status: 200,
      body: { ok: true, draft: { id: 'pb_x', title: '不完整' }, summary: '好' },
    }));
    t.after(() => badGen.close());
    const genValidated = await generatePicturebookDraft(CUSTOM_INPUT, { endpoint: badGen.url });
    assert.equal(genValidated.ok, false);
    assert.match(genValidated.error, /[\u4e00-\u9fff]/);

    const badRevise = await startStub(() => ({
      status: 200,
      body: {
        ok: true,
        draft: { ...draft, version: draft.version, title: '未递增' },
        changedParts: ['title'],
        summary: '改好了',
      },
    }));
    t.after(() => badRevise.close());
    const revValidated = await revisePicturebookDraft(draft, scope, { endpoint: badRevise.url });
    assert.equal(revValidated.ok, false);
    assert.match(revValidated.error, /[\u4e00-\u9fff]/);

    const mismatchSource = await startStub(() => ({
      status: 200,
      body: {
        ok: true,
        draft: { ...draft, version: 2, sourceArtifactId: 'pb_art_other' },
        changedParts: ['pages[2].text'],
        summary: '改好了',
      },
    }));
    t.after(() => mismatchSource.close());
    const revMismatch = await revisePicturebookDraft(draft, scope, { endpoint: mismatchSource.url });
    assert.equal(revMismatch.ok, false);
    assert.match(revMismatch.error, /[\u4e00-\u9fff]/);

    const noParts = await startStub(() => ({
      status: 200,
      body: {
        ok: true,
        draft: { ...draft, version: 2 },
        changedParts: [],
        summary: '改好了',
      },
    }));
    t.after(() => noParts.close());
    const revNoParts = await revisePicturebookDraft(draft, scope, { endpoint: noParts.url });
    assert.equal(revNoParts.ok, false);
    assert.match(revNoParts.error, /[\u4e00-\u9fff]/);

    const genNoError = await startStub(() => ({ status: 500, body: { error: 'internal' } }));
    t.after(() => genNoError.close());
    const genError = await generatePicturebookDraft(CUSTOM_INPUT, { endpoint: genNoError.url });
    assert.equal(genError.ok, false);
    assert.match(genError.error, /[\u4e00-\u9fff]/);
    assert.ok(!genError.error.includes('internal'));
  });

  test('generatePicturebookImages 断线重连时自动读取已有断点并只续画缺页', async (t) => {
    const draft = makeDraft();
    const img = (seed) => ({
      dataUri: `data:image/png;base64,${Buffer.from(`img-${seed}`).toString('base64')}`,
      hash: `${seed}`.padStart(64, 'a'),
      mimeType: 'image/png',
    });

    const partialProgress = {
      ok: true,
      bookId: draft.id,
      status: 'partial',
      coverImage: img('cover'),
      backCoverImage: null,
      pageImages: { '1': img('1'), '2': img('2') },
      missingTargets: [3, 4, 5, 6, 7, 8, 9, 10, 'backcover'],
    };

    const requests = [];
    const stubPartial = await startStub((req) => {
      requests.push({ method: req.method, url: req.url, body: req.json });
      if (req.method === 'GET' && req.url.startsWith('/api/picturebook/image/progress')) {
        return { status: 200, body: partialProgress };
      }
      if (req.method === 'POST' && req.url === '/api/picturebook/image/generate-book') {
        const allPages = {};
        for (let i = 1; i <= 10; i += 1) allPages[String(i)] = img(String(i));
        return {
          status: 200,
          body: {
            ok: true,
            status: 'complete',
            coverImage: img('cover'),
            backCoverImage: img('back'),
            pageImages: allPages,
            missingTargets: [],
          },
        };
      }
      return { status: 404, body: { ok: false } };
    });
    t.after(() => stubPartial.close());

    const res = await generatePicturebookImages(draft, { retryMissingOnly: false, endpoint: stubPartial.url });
    assert.equal(res.ok, true);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].method, 'GET');
    assert.equal(requests[1].method, 'POST');
    assert.equal(requests[1].body.retryMissingOnly, true);
    assert.equal(res.draft.imageGenerationState, 'complete');
    assert.equal(res.draft.isPlaceholderArt, false);

    // 若服务端 12/12 已全部完成，直接找回成书不再发起 POST 生图
    const completeRequests = [];
    const allPages = {};
    for (let i = 1; i <= 10; i += 1) allPages[String(i)] = img(String(i));
    const stubComplete = await startStub((req) => {
      completeRequests.push({ method: req.method, url: req.url });
      if (req.method === 'GET' && req.url.startsWith('/api/picturebook/image/progress')) {
        return {
          status: 200,
          body: {
            ok: true,
            bookId: draft.id,
            status: 'complete',
            coverImage: img('cover'),
            backCoverImage: img('back'),
            pageImages: allPages,
            missingTargets: [],
          },
        };
      }
      return { status: 500, body: { ok: false } };
    });
    t.after(() => stubComplete.close());

    const resComplete = await generatePicturebookImages(draft, { endpoint: stubComplete.url });
    assert.equal(resComplete.ok, true);
    assert.equal(completeRequests.length, 1);
    assert.equal(completeRequests[0].method, 'GET');

    const mergedCheck = mergePicturebookImageProgress(draft, {
      coverImage: img('cover'),
      pageImages: { '1': img('1') },
      missingTargets: ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'backcover'],
    });
    assert.equal(mergedCheck.addedCount, 2);
    assert.equal(mergedCheck.readyCount, 2);
    assert.equal(mergedCheck.draft.imageGenerationState, 'partial');
  });
});
