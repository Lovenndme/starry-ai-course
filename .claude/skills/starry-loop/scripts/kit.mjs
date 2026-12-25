/* 联调用的工具：开网站、开小蓝的后台、开浏览器、记账、拼总览图。不改仓库里的文件，也不打印 Key。 */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
export const APP = path.join(ROOT, 'starry-frontend');
/** 浏览器驱动、截图、日志都放系统的临时文件夹 */
export const TEMP = path.join(os.tmpdir(), 'starry-loop');
const DRIVER = '1.66.1';

export const use = (file) => import(pathToFileURL(file).href);

/** 每跑一次开一个新文件夹，名字就是开始的时间 */
export function freshFolder() {
  const now = new Date();
  const stamp = path.join(TEMP, new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace(/\D/g, '-'));
  let out = stamp;
  for (let n = 2; existsSync(out); n++) out = `${stamp}-${n}`;
  mkdirSync(out, { recursive: true });
  return out;
}

/* ---------- 网站和后台 ---------- */

/** 开一个只给联调用的网站：别人改文件时页面不会自己刷新，不占 npm run dev 的端口和缓存 */
export async function startSite() {
  const { createServer } = await use(path.join(APP, 'node_modules/vite/dist/node/index.js'));
  const server = await createServer({ root: APP, configFile: path.join(APP, 'vite.config.ts'), cacheDir: path.join(TEMP, 'vite'), logLevel: 'error', server: { host: '127.0.0.1', port: 5310, hmr: false } });
  await server.listen();
  return { url: server.resolvedUrls.local[0], close: () => server.close() };
}

/**
 * 开小蓝的后台。用随便一个空端口，再把页面发往 4180 的请求转过来（toProxy）：
 * 4180 上可能还开着一个旧的，它不认识刚改过的提示词和 Key。
 */
export async function startProxy(logDir) {
  const { startServer } = await use(path.join(APP, 'scripts/deepseek-test-server.mjs'));
  /* 它一开就报出 AI 的网址。这里的输出常常要贴给别人看，先让它别出声；Key 和网址的情况由 key.mjs 来说 */
  const { log } = console;
  console.log = () => {};
  const server = await startServer({ port: 0, logDir }).finally(() => (console.log = log));
  return {
    port: server.address().port,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}

export const toProxy = (target, port) => target.route('http://127.0.0.1:4180/**', (route) => route.continue({ url: route.request().url().replace(':4180/', `:${port}/`) }));

/** 后台记下的每次请求（已经抹掉 Key）：看是谁拒绝的、等了多久 */
export function readLog(logDir) {
  if (!existsSync(logDir)) return [];
  return readdirSync(logDir)
    .filter((name) => name.endsWith('.jsonl'))
    .flatMap((name) => readFileSync(path.join(logDir, name), 'utf8').trim().split('\n'))
    .map((line) => JSON.parse(line));
}

/* ---------- 浏览器 ---------- */

/** 浏览器驱动不进网站的依赖：头一次用时装到临时文件夹，以后直接用 */
let driver;
async function install() {
  const home = path.join(TEMP, `driver-${DRIVER}`);
  const entry = path.join(home, 'node_modules/playwright-core/index.mjs');
  if (!existsSync(entry)) {
    console.log('头一次用，先装浏览器驱动 playwright-core（装在临时文件夹里，不动仓库）…');
    mkdirSync(home, { recursive: true });
    writeFileSync(path.join(home, 'package.json'), '{ "private": true }');
    execSync(`npm install --no-audit --no-fund --loglevel=error playwright-core@${DRIVER}`, { cwd: home, stdio: 'inherit' });
  }
  return (await use(entry)).chromium;
}

/** 用电脑上已有的 Chrome，没有就用 Edge */
export async function openBrowser() {
  const chromium = await (driver ??= install());
  const args = process.platform === 'win32' ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] : [];
  let reason;
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({ channel, headless: true, args });
    } catch (error) {
      reason ??= error;
    }
  }
  throw new Error(`这台电脑上没找到能用的 Chrome 或 Edge：${reason.message.split('\n')[0]}`);
}

/** 一个学生：自己的浏览器资料、自己的记账本 */
export async function student(browser, { name, site, port, out }) {
  const began = Date.now();
  const failed = [];
  const unsure = [];
  const clock = () => (Date.now() - began) / 1000;
  const print = (mark, text, more) => console.log(`[${name}]${clock().toFixed(0).padStart(4)} 秒 ${mark}${text}${more === undefined || more === '' ? '' : `　${typeof more === 'string' ? more : JSON.stringify(more)}`}`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await toProxy(context, port);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);

  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && !/favicon|404/.test(message.text()) && errors.push(message.text()));

  /* 每次问小蓝：问的是什么、花了几秒。回的内容可能有几十兆，不从这里读，要看就去库里看 */
  const asked = [];
  const since = new Map();
  page.on('request', (request) => since.set(request, Date.now()));
  page.on('response', (response) => {
    const request = response.request();
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/') && request.method() === 'POST') asked.push({ what: pathname, status: response.status(), seconds: (Date.now() - since.get(request)) / 1000, body: JSON.parse(request.postData() ?? '{}') });
  });

  const me = {
    name,
    site,
    page,
    asked,
    failed,
    unsure,
    shots: [],
    /** 从开始到现在的秒数 */
    clock,
    say: (text, more) => print('　', text, more),
    /** 走通没有：✗ 就是坏了 */
    check: (what, ok, more) => {
      if (!ok) failed.push(what);
      print(ok ? '✓ ' : '✗ ', what, more);
    },
    /** 演得对不对：△ 要人看一眼，可能是 AI 这一次没写好，也可能是规则错了 */
    expect: (what, ok, more) => {
      if (!ok) unsure.push(what);
      print(ok ? '✓ ' : '△ ', what, more);
    },
    /** 截一张图。同一组的拼在一张总览图里；文件名就是「书-组-哪一段」，要单看哪张好找 */
    shot: async (label, { group = '过程', target = page } = {}) => {
      const step = group === '过程' ? `${me.shots.filter((shot) => shot.group === group).length + 1}-` : '';
      const file = path.join(out, `${name}-${group}-${step}${label}.png`.replaceAll(' ', ''));
      await target.screenshot({ path: file });
      me.shots.push({ file, label, group });
    },
    /** 留一份数据：对着截图看不出原因时翻它。图太大，不存 */
    keep: (what, data) => writeFileSync(path.join(out, `${name}-${what}.json`), JSON.stringify(data, (_, value) => (typeof value === 'string' && value.startsWith('data:') ? `（一张图，${value.length} 字）` : value), 1)),
    end: async () => {
      me.check('页面没有报错', errors.length === 0, [...new Set(errors)].slice(0, 5).join('｜'));
      me.keep('问过小蓝的', asked);
      await context.close();
    },
  };
  return me;
}

/* ---------- 看和说 ---------- */

/** 左边小蓝说过的话 */
export const talk = async ({ page }) => (await page.locator('.pb-bubble').allInnerTexts()).map((text) => text.replace(/\n+/g, ' | '));

export async function tell({ page }, text) {
  await page.locator('.pb-chat-input').fill(text);
  await page.keyboard.press('Enter');
}

/**
 * 从库里读。插画和剪好的角色一张就有几兆，换成「多长 + 结尾几个字」，比得出一不一样就行。
 * 只在页面打开以后读：抢在页面前面打开空库，会挡住它建表。
 */
const read = ({ page }, what, id) =>
  page.evaluate(
    async ([what, id]) => {
      const [books, films] = await Promise.all([import('/src/lib/picturebook/storage.ts'), import('/src/lib/animation/storage.ts')]);
      const found = await { book: () => books.loadPicturebookDraft(id), books: () => books.listPicturebookCatalog(), film: () => films.loadFilm(id), films: () => films.listFilmCatalog(), unsaved: () => films.loadUnsaved() }[what]();
      return JSON.parse(JSON.stringify(found ?? null, (_, value) => (typeof value === 'string' && value.length > 2000 ? `${value.length}…${value.slice(-40)}` : value)));
    },
    [what, id],
  );
export const readBook = (me, id) => read(me, 'book', id);
export const listBooks = (me) => read(me, 'books');
export const readFilm = (me, id) => read(me, 'film', id);
export const listFilms = (me) => read(me, 'films');
/** 正在拍、还没保存的这一部 */
export const readUnsaved = (me) => read(me, 'unsaved');

/** 正在拍的这一部，每一段放映时出的字幕 */
export const captionsOf = ({ page }) =>
  page.evaluate(async () => {
    const [{ loadUnsaved }, { filmOf }] = await Promise.all([import('/src/lib/animation/storage.ts'), import('/src/lib/animation/books.ts')]);
    const { book, versions, current } = await loadUnsaved();
    return filmOf(book, versions[current].script).shots.map(({ captions }) => captions.map((line) => line.text ?? line));
  });

/* ---------- 总览图 ---------- */

/** 几张图拼成一张：影片一行一段，从左到右是这一段从头到尾。只有字的（text）自己占一行 */
export async function sheet(browser, cells, file, columns) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 200 } });
  const safe = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('\n', '<br>');
  const picture = ({ file: shot, label }) => `<figure><img src="data:image/${shot.endsWith('.jpg') ? 'jpeg' : 'png'};base64,${readFileSync(shot, 'base64')}">${label ? `<figcaption>${safe(label)}</figcaption>` : ''}</figure>`;
  await page.setContent(`<style>body{margin:8px;display:grid;grid-template-columns:repeat(${columns},1fr);gap:8px;font:15px/1.5 sans-serif}figure{margin:0}img{width:100%;display:block}p{grid-column:1/-1;margin:10px 0 0}</style>${cells.map((cell) => (cell.file ? picture(cell) : `<p>${safe(cell.text)}</p>`)).join('')}`);
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
}
