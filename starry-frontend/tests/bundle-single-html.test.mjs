// 运行：node --test starry-frontend/tests/bundle-single-html.test.mjs
// 覆盖：public/courseware -> preview/courseware 干净同步、陈旧文件清理、字节级一致性与 bundleSingleHtml 全流程。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.join(HERE, '..');
const PUBLIC_COURSEWARE = path.join(PKG, 'public', 'courseware');
const PREVIEW_DIR = path.join(PKG, 'docs', 'pipeline', 'preview');
const PREVIEW_BUNDLE = path.join(PREVIEW_DIR, 'Starry-01至09-完整组合版.html');
const PREVIEW_COURSEWARE = path.join(PREVIEW_DIR, 'courseware');

const require = createRequire(import.meta.url);
const { syncCoursewareDir, bundleSingleHtml } = require('../scripts/bundle-single-html.cjs');

const REQUIRED_COURSEWARE_FILES = [
  'lesson1-ppt.html',
  'lesson2-ppt.html',
  path.join('shared', 'deck-engine.css'),
  path.join('shared', 'deck-engine.js'),
  path.join('lesson1', 'assets', 'shiba-surf-bgm.mp3'),
  'lesson3-ppt.html',
  path.join('shared', 'starry-stage.js'),
  path.join('shared', 'starry-sound.js'),
  path.join('shared', 'starry-puppets.js'),
  path.join('lesson3', 'pack-cat.js'),
  path.join('lesson3', 'pack-race.js'),
  path.join('lesson3', 'pack-color.js'),
  path.join('lesson3', 'pack-dino.js'),
  path.join('lesson3', 'walk.mp4'),
  path.join('lesson3', 'films', 'race.mp4'),
  path.join('lesson3', 'films', 'race-flip.webp'),
];

function listFileNames(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
}

function assertCoursewareMatchesSource(destCoursewareDir) {
  assert.ok(fs.existsSync(destCoursewareDir), `Missing courseware output directory: ${destCoursewareDir}`);

  for (const rel of REQUIRED_COURSEWARE_FILES) {
    const srcFile = path.join(PUBLIC_COURSEWARE, rel);
    const destFile = path.join(destCoursewareDir, rel);
    assert.ok(fs.existsSync(srcFile), `Missing source courseware file: ${srcFile}`);
    assert.ok(fs.existsSync(destFile), `Missing synced courseware file: ${destFile}`);
    assert.ok(
      fs.readFileSync(srcFile).equals(fs.readFileSync(destFile)),
      `Byte mismatch for courseware file: ${rel}`,
    );
  }

  const srcAssetsDir = path.join(PUBLIC_COURSEWARE, 'lesson1', 'assets');
  const destAssetsDir = path.join(destCoursewareDir, 'lesson1', 'assets');
  assert.ok(fs.existsSync(destAssetsDir), `Missing synced assets directory: ${destAssetsDir}`);

  const srcAssetNames = listFileNames(srcAssetsDir);
  const destAssetNames = listFileNames(destAssetsDir);
  assert.equal(destAssetNames.length, srcAssetNames.length);
  assert.deepEqual(destAssetNames, srcAssetNames);

  const srcL2AssetsDir = path.join(PUBLIC_COURSEWARE, 'lesson2', 'assets');
  const destL2AssetsDir = path.join(destCoursewareDir, 'lesson2', 'assets');
  assert.ok(fs.existsSync(destL2AssetsDir), `Missing synced lesson2 assets directory: ${destL2AssetsDir}`);

  const srcL2AssetNames = listFileNames(srcL2AssetsDir).filter((n) => n.endsWith('.webp'));
  const destL2AssetNames = listFileNames(destL2AssetsDir).filter((n) => n.endsWith('.webp'));
  assert.equal(srcL2AssetNames.length, 32, 'Expected 32 WebP assets in lesson2/assets');
  assert.equal(destL2AssetNames.length, srcL2AssetNames.length);
  assert.deepEqual(destL2AssetNames, srcL2AssetNames);
}

test('syncCoursewareDir clears stale files and copies courseware byte-for-byte', (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'starry-cw-sync-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const destCourseware = path.join(tmpRoot, 'courseware');
  const staleFile = path.join(destCourseware, 'stale-old.txt');
  fs.mkdirSync(destCourseware, { recursive: true });
  fs.writeFileSync(staleFile, 'stale content', 'utf8');
  assert.ok(fs.existsSync(staleFile));

  const result = syncCoursewareDir(PUBLIC_COURSEWARE, destCourseware, tmpRoot);
  assert.equal(result.synced, true);
  assert.ok(result.fileCount >= REQUIRED_COURSEWARE_FILES.length);
  assert.match(result.message, /courseware\/: copied \d+ files/);
  assert.equal(fs.existsSync(staleFile), false, 'stale-old.txt should be removed before copying');

  assertCoursewareMatchesSource(destCourseware);

  const missingResult = syncCoursewareDir(path.join(tmpRoot, 'does-not-exist'), path.join(tmpRoot, 'unused'), tmpRoot);
  assert.equal(missingResult.synced, false);
  assert.equal(missingResult.fileCount, 0);
  assert.equal(missingResult.message, 'courseware/: not present yet (skipped)');
});

test('bundleSingleHtml emits single-file HTML with sibling courseware and matches existing preview output', (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'starry-bundle-e2e-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const tmpDist = path.join(tmpRoot, 'dist');
  const tmpOut = path.join(tmpRoot, 'preview');
  fs.mkdirSync(path.join(tmpDist, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(tmpDist, 'assets', 'app.css'), 'body{margin:0}', 'utf8');
  fs.writeFileSync(path.join(tmpDist, 'assets', 'app.js'), 'console.log("./assets/starry-logo.png");', 'utf8');
  fs.writeFileSync(
    path.join(tmpDist, 'index.html'),
    '<!doctype html><html><head><link rel="stylesheet" href="./assets/app.css"></head><body><div id="root"></div><script type="module" src="./assets/app.js"></script></body></html>',
    'utf8',
  );

  const stalePreviewFile = path.join(tmpOut, 'courseware', 'stale-old.txt');
  fs.mkdirSync(path.dirname(stalePreviewFile), { recursive: true });
  fs.writeFileSync(stalePreviewFile, 'old', 'utf8');

  const res = bundleSingleHtml({ distDir: tmpDist, outDir: tmpOut, repoRoot: tmpRoot });
  assert.ok(fs.existsSync(res.outFile));
  const bundledHtml = fs.readFileSync(res.outFile, 'utf8');
  assert.ok(bundledHtml.includes('window.__STARRY_LEGACY_B64__'));
  assert.ok(bundledHtml.includes('window.__STARRY_TEMPLATES_INLINE__'));
  assert.equal(fs.existsSync(stalePreviewFile), false);
  assert.equal(res.courseware.synced, true);
  assert.match(res.coursewareMessage, /courseware\/: copied \d+ files/);

  assertCoursewareMatchesSource(path.join(tmpOut, 'courseware'));

  if (fs.existsSync(PREVIEW_BUNDLE)) {
    assertCoursewareMatchesSource(PREVIEW_COURSEWARE);
  }
});
