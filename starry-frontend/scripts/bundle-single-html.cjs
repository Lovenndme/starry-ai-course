/**
 * 将 dist/ 构建产物、public/legacy-01-06.html、静态图片与全部 16 个真实灵感模板（HTML + 封面）
 * 内联打包成单个可双击离线运行的完整 HTML：
 *   docs/pipeline/preview/Starry-01至09-完整组合版.html
 */
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const distDir = path.join(repoRoot, 'dist');
const publicDir = path.join(repoRoot, 'public');
const legacyFile = path.join(publicDir, 'legacy-01-06.html');
const logoFile = path.join(publicDir, 'assets', 'starry-logo.png');
const islandFile = path.join(publicDir, 'assets', '喵喵的个人AI空间-小卡片-1920x1080.png');
const catalogFile = path.join(repoRoot, 'src', 'data', 'inspiration', 'catalog.json');
const outDir = path.join(repoRoot, 'docs', 'pipeline', 'preview');
const outFile = path.join(outDir, 'Starry-01至09-完整组合版.html');
const picturebookSrcDir = path.join(publicDir, 'picturebook');
const picturebookOutDir = path.join(outDir, 'picturebook');
const coursewareSrcDir = path.join(publicDir, 'courseware');
const coursewareOutDir = path.join(outDir, 'courseware');

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function countFilesSync(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      count += countFilesSync(fullPath);
    } else if (entry.isFile()) {
      count += 1;
    }
  }
  return count;
}

function syncCoursewareDir(
  srcDir = coursewareSrcDir,
  destDir = coursewareOutDir,
  baseRoot = repoRoot,
) {
  if (!fs.existsSync(srcDir)) {
    return {
      synced: false,
      fileCount: 0,
      message: 'courseware/: not present yet (skipped)',
    };
  }
  fs.rmSync(destDir, { recursive: true, force: true });
  copyDirSync(srcDir, destDir);
  const fileCount = countFilesSync(destDir);
  return {
    synced: true,
    fileCount,
    message: `courseware/: copied ${fileCount} files to ${path.relative(baseRoot, destDir)}`,
  };
}

function mimeForExt(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.webp') return 'image/webp';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return 'application/octet-stream';
}

function loadInlineTemplates(targetCatalogFile = catalogFile, targetPublicDir = publicDir) {
  const catalog = JSON.parse(fs.readFileSync(targetCatalogFile, 'utf8'));
  const map = {};
  let count = 0;
  for (const tpl of catalog.templates || []) {
    const htmlPath = path.join(targetPublicDir, tpl.template);
    const coverPath = path.join(targetPublicDir, tpl.cover);
    if (!fs.existsSync(htmlPath)) {
      throw new Error(`Missing template HTML for single-file bundle: ${htmlPath}`);
    }
    if (!fs.existsSync(coverPath)) {
      throw new Error(`Missing template cover for single-file bundle: ${coverPath}`);
    }
    const htmlB64 = fs.readFileSync(htmlPath).toString('base64');
    const coverMime = mimeForExt(coverPath);
    const coverDataUri = `data:${coverMime};base64,${fs.readFileSync(coverPath).toString('base64')}`;
    map[tpl.id] = { coverDataUri, htmlB64 };
    count += 1;
  }
  return { map, count };
}

function bundleSingleHtml(options = {}) {
  const targetRepoRoot = options.repoRoot || repoRoot;
  const targetDistDir = options.distDir || distDir;
  const targetPublicDir = options.publicDir || publicDir;
  const targetLegacyFile = options.legacyFile || path.join(targetPublicDir, 'legacy-01-06.html');
  const targetLogoFile = options.logoFile || path.join(targetPublicDir, 'assets', 'starry-logo.png');
  const targetIslandFile =
    options.islandFile || path.join(targetPublicDir, 'assets', '喵喵的个人AI空间-小卡片-1920x1080.png');
  const targetCatalogFile = options.catalogFile || catalogFile;
  const targetOutDir = options.outDir || outDir;
  const targetOutFile = options.outFile || path.join(targetOutDir, 'Starry-01至09-完整组合版.html');
  const targetPicturebookSrcDir = options.picturebookSrcDir || path.join(targetPublicDir, 'picturebook');
  const targetPicturebookOutDir = path.join(targetOutDir, 'picturebook');
  const targetCoursewareSrcDir = options.coursewareSrcDir || path.join(targetPublicDir, 'courseware');
  const targetCoursewareOutDir = path.join(targetOutDir, 'courseware');

  const indexHtml = fs.readFileSync(path.join(targetDistDir, 'index.html'), 'utf8');
  const legacyHtml = fs.readFileSync(targetLegacyFile, 'utf8');
  const logoDataUri = 'data:image/png;base64,' + fs.readFileSync(targetLogoFile).toString('base64');
  const islandDataUri = 'data:image/png;base64,' + fs.readFileSync(targetIslandFile).toString('base64');
  const { map: inlineTemplates, count: templateCount } = loadInlineTemplates(targetCatalogFile, targetPublicDir);

  const cssMatches = [...indexHtml.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/g)];
  const jsMatches = [...indexHtml.matchAll(/<script[^>]+type="module"[^>]+src="([^"]+)"[^>]*><\/script>/g)];

  let inlineCss = '';
  for (const m of cssMatches) {
    const rel = m[1].replace(/^\.\//, '');
    inlineCss += fs.readFileSync(path.join(targetDistDir, rel), 'utf8') + '\n';
  }

  let inlineJs = '';
  for (const m of jsMatches) {
    const rel = m[1].replace(/^\.\//, '');
    let code = fs.readFileSync(path.join(targetDistDir, rel), 'utf8');
    code = code.replaceAll('./assets/starry-logo.png', logoDataUri).replaceAll('assets/starry-logo.png', logoDataUri);
    code = code.replace(/<\/script>/gi, '<\\/script>');
    inlineJs += code + '\n';
  }

  const legacyB64 = Buffer.from(legacyHtml, 'utf8').toString('base64');
  const templatesJson = JSON.stringify(inlineTemplates).replace(/<\/script>/gi, '<\\/script>');

  const bundled = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Starry 星启 · 01–09 完整交互演示</title>
<style>${inlineCss}</style>
</head>
<body>
<div id="root"></div>
<script>
window.__STARRY_LEGACY_B64__ = "${legacyB64}";
window.__STARRY_LOGO_DATA_URI__ = "${logoDataUri}";
window.__STARRY_ISLAND_DATA_URI__ = "${islandDataUri}";
window.__STARRY_TEMPLATES_INLINE__ = ${templatesJson};
</script>
<script type="module">${inlineJs}</script>
</body>
</html>
`;

  fs.mkdirSync(path.dirname(targetOutFile), { recursive: true });
  fs.writeFileSync(targetOutFile, bundled, 'utf8');

  let pbMsg = 'picturebook/: not present yet (skipped)';
  if (fs.existsSync(targetPicturebookSrcDir)) {
    fs.rmSync(targetPicturebookOutDir, { recursive: true, force: true });
    copyDirSync(targetPicturebookSrcDir, targetPicturebookOutDir);
    const dirs = fs.readdirSync(targetPicturebookOutDir, { withFileTypes: true }).filter((d) => d.isDirectory()).length;
    pbMsg = `picturebook/: copied ${dirs} sample directories to ${path.relative(targetRepoRoot, targetPicturebookOutDir)}`;
  }

  const courseware = syncCoursewareDir(targetCoursewareSrcDir, targetCoursewareOutDir, targetRepoRoot);
  const bytes = Buffer.byteLength(bundled);

  console.log(
    `Bundled ${path.relative(targetRepoRoot, targetOutFile)} with ${templateCount} inline templates (${(bytes / 1024 / 1024).toFixed(2)} MB); ${pbMsg}; ${courseware.message}`,
  );

  return {
    outFile: targetOutFile,
    templateCount,
    bytes,
    picturebookMessage: pbMsg,
    coursewareMessage: courseware.message,
    courseware,
  };
}

if (require.main === module) {
  bundleSingleHtml();
}

module.exports = {
  copyDirSync,
  countFilesSync,
  syncCoursewareDir,
  mimeForExt,
  loadInlineTemplates,
  bundleSingleHtml,
};
