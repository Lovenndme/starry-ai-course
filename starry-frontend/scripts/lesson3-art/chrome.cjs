/**
 * 在本机 Chrome 里开一张空页面，装好放映引擎、小猫素材和纸偶，做完就关。
 * 纸偶里剪彩纸的小工具放在 StarryPuppets.t 里，画图标、画道具都用它。
 * 要先装 playwright-core（不进项目依赖）：npm i --no-save playwright-core
 */
const { chromium } = require('playwright-core'), fs = require('fs'), os = require('os'), path = require('path'), { pathToFileURL } = require('url');
const PUB = path.join(__dirname, '../../public/courseware'), TOOLS = 'sheet, oval, pill, poly, curve, star, puffs, line, dot, brad, dark, light, mix';

exports.inChrome = async (work) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lesson3-art-')), file = path.join(dir, 'page.html');
  const puppets = fs.readFileSync(path.join(PUB, 'shared/starry-puppets.js'), 'utf8').replace(/return \{ look, ([^}]+?) \};/, `return { look, $1, t: { ${TOOLS} } };`);
  const tag = (name) => `<script src="${pathToFileURL(path.join(PUB, name))}"></script>`;
  fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><script>${puppets}</script>${tag('shared/starry-stage.js')}${tag('lesson3/pack-cat.js')}`);
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--allow-file-access-from-files', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (error) => console.log(error.message));
    await page.goto(String(pathToFileURL(file)));
    await work(page, dir);
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

exports.bytes = (uri) => Buffer.from(uri.split(',')[1], 'base64');

/** 把画好的几张图存成 webp */
exports.saveAll = (folder, pictures) => {
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, uri] of Object.entries(pictures)) fs.writeFileSync(path.join(folder, `${name}.webp`), exports.bytes(uri));
  console.log(Object.keys(pictures).join('、'));
};
