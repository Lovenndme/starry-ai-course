// 运行：node --test starry-frontend/tests/lesson2-courseware.test.mjs
// 覆盖：deck-engine 新增 4 组件导出、lesson2-ppt.html 资产/坐标/口径/通信契约与双段宿主保活集成。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.join(HERE, '..');
const PUBLIC_DIR = path.join(PKG, 'public');
const COURSEWARE_DIR = path.join(PUBLIC_DIR, 'courseware');
const L2_HTML_PATH = path.join(COURSEWARE_DIR, 'lesson2-ppt.html');
const L2_ASSETS_DIR = path.join(COURSEWARE_DIR, 'lesson2', 'assets');
const DECK_JS_PATH = path.join(COURSEWARE_DIR, 'shared', 'deck-engine.js');
const DECK_CSS_PATH = path.join(COURSEWARE_DIR, 'shared', 'deck-engine.css');

test('deck-engine preserves Lesson 1 APIs and exports all 4 Lesson 2 reusable components', () => {
  const js = fs.readFileSync(DECK_JS_PATH, 'utf8');
  const css = fs.readFileSync(DECK_CSS_PATH, 'utf8');

  for (const name of [
    'StarryDeckEngine',
    'CategorySortBoard',
    'ImageVariantLab',
    'ChatCompareStage',
    'FlipCardGrid',
    'FocalConclusionCard',
    'DenoiseWipeSlider',
    'HotspotInspectBoard',
    'BookSpreadFlipper',
    'showToast',
    'typewriteText',
    'staggerElements',
    'prefersReducedMotion',
  ]) {
    assert.ok(js.includes(`${name}: ${name}`), `deck-engine.js missing export: ${name}`);
  }

  for (const cls of [
    '.sd-focal-card',
    '.sd-denoise-viewport',
    '.sd-inspect-board',
    '.sd-spread-row',
    '.sd-anchor-slot',
  ]) {
    assert.ok(css.includes(cls), `deck-engine.css missing style class: ${cls}`);
  }
});

test('lesson2-ppt.html references all 32 WebP assets, valid covers, exact hotspots, and clean pedagogy copy', () => {
  const html = fs.readFileSync(L2_HTML_PATH, 'utf8');

  const assetFiles = fs
    .readdirSync(L2_ASSETS_DIR)
    .filter((f) => f.endsWith('.webp'))
    .sort();
  assert.equal(assetFiles.length, 32, 'Expected exactly 32 WebP assets in lesson2/assets');

  for (const file of assetFiles) {
    assert.ok(
      html.includes(`./lesson2/assets/${file}`),
      `lesson2-ppt.html should reference ./lesson2/assets/${file}`,
    );
  }

  // Referenced picturebook covers exist
  const coverRefs = [...html.matchAll(/\.\.\/picturebook\/([a-z0-9_-]+)\/cover\.webp/gi)].map((m) => m[1]);
  assert.ok(coverRefs.length >= 4, 'Expected at least 4 representative sample covers');
  for (const id of new Set(coverRefs)) {
    const coverPath = path.join(PUBLIC_DIR, 'picturebook', id, 'cover.webp');
    assert.ok(fs.existsSync(coverPath), `Missing picturebook cover: ${coverPath}`);
  }

  // Exact Slide 5 hotspot coordinates
  assert.match(html, /x:\s*56\.5,\s*y:\s*44\.5,\s*r:\s*10/);
  assert.match(html, /x:\s*74\.0,\s*y:\s*40\.5,\s*r:\s*15/);
  assert.match(html, /x:\s*87\.0,\s*y:\s*84\.5,\s*r:\s*12/);

  // 4 styles matching PicturebookDetailPage
  for (const label of ['温暖手绘童话风', '清新几何版画风', '精品立体剪纸风', '精品3D动画电影风']) {
    assert.ok(html.includes(label), `Missing style label: ${label}`);
  }

  // Required communication contracts
  assert.ok(html.includes('starry-lesson2-context'));
  assert.ok(html.includes('starry_lesson2_selected_sample'));
  assert.ok(html.includes('starry-ppt-complete'));
  assert.ok(html.includes('enter-build'));
  assert.ok(html.includes('starry-ppt-pause'));

  // Required pedagogy phrasing and zero internal leaks
  assert.ok(html.includes('示意画面'));
  assert.ok(html.includes('很多 AI 画图工具'));
  assert.ok(html.includes('起雾的玻璃窗'));
  assert.ok(html.includes('不拿现成动画角色'));
  assert.ok(html.includes('不拿同学照片去生成'));
  assert.equal(html.includes('AI 去网上拼图'), false);
  assert.equal(html.includes('所有 AI'), false);
  assert.equal(html.includes('搭积木'), false);
  assert.equal(/ST-P0\d/.test(html), false, 'Should not leak internal style IDs to PPT');
  assert.equal(/NO\.0\d/.test(html), false, 'Should not contain stray badge numbers');
});

test('Lesson 2 host integrates dual-stage keep-alive tabs and session handoff', () => {
  const detailSrc = fs.readFileSync(path.join(PKG, 'src', 'pages', 'PicturebookDetailPage.tsx'), 'utf8');
  const studioSrc = fs.readFileSync(path.join(PKG, 'src', 'pages', 'PicturebookStudioPage.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(PKG, 'src', 'App.tsx'), 'utf8');

  assert.ok(detailSrc.includes('starry_lesson2_selected_sample'));
  assert.ok(appSrc.includes('starry_lesson2_selected_sample'));

  assert.ok(studioSrc.includes("initialDraftId ? 'build' : 'explore'"));
  assert.ok(studioSrc.includes('id="lesson2PptFrame"'));
  assert.ok(studioSrc.includes('知识探险'));
  assert.ok(studioSrc.includes('动手创作'));
  assert.ok(studioSrc.includes("hidden={stageTab !== 'explore'}"));
  assert.ok(studioSrc.includes("hidden={stageTab !== 'build'}"));
  assert.ok(studioSrc.includes('starry-ppt-pause'));
  assert.ok(studioSrc.includes('starry-lesson2-context'));
  assert.ok(studioSrc.includes('starry-ppt-complete'));
  assert.ok(studioSrc.includes('enter-build'));
});

test('lesson2-ppt.html covers all 8 samples, normalizes coverUrl paths, and avoids duplicate media hidden rule', () => {
  const html = fs.readFileSync(L2_HTML_PATH, 'utf8');

  const expectedSamples = ['dino', 'color', 'race', 'sun', 'wind', 'alien', 'court', 'idiom'];
  for (const id of expectedSamples) {
    assert.match(html, new RegExp(`id:\\s*'${id}'`), `Missing sample id in SAMPLES: ${id}`);
    const coverPath = path.join(PUBLIC_DIR, 'picturebook', id, 'cover.webp');
    assert.ok(fs.existsSync(coverPath), `Missing sample cover file: ${coverPath}`);
    assert.ok(
      html.includes(`../picturebook/${id}/cover.webp`),
      `Expected normalized coverUrl ../picturebook/${id}/cover.webp`,
    );
  }

  // Extract and execute normalizeCoverUrl directly
  const fnMatch = html.match(/function normalizeCoverUrl\(url, fallbackId\) \{[\s\S]*?\n      \}/);
  assert.ok(fnMatch, 'Expected normalizeCoverUrl helper in lesson2-ppt.html');
  const normalizeCoverUrl = new Function(`${fnMatch[0]}; return normalizeCoverUrl;`)();

  assert.equal(normalizeCoverUrl('./picturebook/race/cover.webp', 'race'), '../picturebook/race/cover.webp');
  assert.equal(normalizeCoverUrl('picturebook/race/cover.webp', 'race'), '../picturebook/race/cover.webp');
  assert.equal(normalizeCoverUrl('/picturebook/race/cover.webp', 'race'), '../picturebook/race/cover.webp');
  assert.equal(normalizeCoverUrl('../picturebook/race/cover.webp', 'race'), '../picturebook/race/cover.webp');
  assert.equal(normalizeCoverUrl('data:image/webp;base64,AAA', 'race'), 'data:image/webp;base64,AAA');
  assert.equal(normalizeCoverUrl('', 'alien'), '../picturebook/alien/cover.webp');

  // Compact viewport media query covers 1280x720 standalone without duplicate nested [hidden]
  assert.ok(html.includes('@media (max-height: 760px)'), 'Expected compact media query covering 1280x720');
  const bareHiddenCount = (html.match(/^\s*\[hidden\]\s*\{/gm) || []).length;
  assert.equal(bareHiddenCount, 1, `Expected single global [hidden] rule, found ${bareHiddenCount}`);
});
