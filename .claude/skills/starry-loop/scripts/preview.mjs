/**
 * 离线预览：打包 → 像学生那样双击打开检查 → 和 01_离线预览/ 逐个文件比。约一分钟。
 *
 *   node .claude/skills/starry-loop/scripts/preview.mjs          只检查，说出哪些文件变了
 *   node .claude/skills/starry-loop/scripts/preview.mjs --sync   检查全过，才把变了的抄进 01_离线预览/
 */
import { exec } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { BOOKS, draftOf } from './books.mjs';
import { APP, ROOT, TEMP, openBrowser, startSite } from './kit.mjs';

const MADE = path.join(APP, 'docs/pipeline/preview');
const KEPT = path.join(ROOT, '01_离线预览');
const HOME = 'Starry-01至09-完整组合版.html';
const out = path.join(TEMP, 'preview');
mkdirSync(out, { recursive: true });

const failed = [];
const check = (what, ok, more = '') => {
  if (!ok) failed.push(what);
  console.log(`${ok ? '✓' : '✗'} ${what}${more && `　${more}`}`);
};

/* 打包会留下 dist/ 和 docs/，原来没有的，走的时候带走 */
const leftovers = ['dist', 'docs'].map((name) => path.join(APP, name)).filter((dir) => !existsSync(dir));
const open = [];
try {
  await promisify(exec)('npm run bundle:single', { cwd: APP, maxBuffer: 1e8 });
  const url = pathToFileURL(path.join(MADE, HOME)).href;
  const [browser, site] = await Promise.all([openBrowser(), startSite()]);
  open.push(browser, site);

  /** 双击打开：没有网站、没有 AI、也不许上网。走不下去就截一张图，不拖累别的检查 */
  const visit = async (name, go) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await context.route('http://127.0.0.1:4180/**', (route) => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    const outside = new Set();
    page.on('pageerror', ({ message }) => errors.push(message));
    page.on('request', (request) => /^https?:/.test(request.url()) && !request.url().startsWith('http://127.0.0.1:') && outside.add(request.url()));
    try {
      await go(page);
    } catch (error) {
      await page.screenshot({ path: path.join(out, `${name}-卡在这里.png`) });
      check(`${name}：走到底`, false, error.message.split('\n')[0]);
    }
    check(`${name}：没有报错`, errors.length === 0, errors[0]);
    check(`${name}：没有连外面的网`, outside.size === 0, [...outside].join(' '));
    await context.close();
  };
  /** 生成、放映，隔一会儿看画面有没有在动 */
  const film = async (page, name) => {
    await page.locator('.film-generate').click();
    await page.waitForSelector('.film-theater', { timeout: 60000 });
    const stage = page.locator('.film-theater .film-stage').first();
    await page.waitForTimeout(3500);
    const before = await stage.screenshot();
    await page.waitForTimeout(700);
    const after = await stage.screenshot({ path: path.join(out, `${name}.png`) });
    check(`${name}：连不上 AI 也能生成，放起来画面在动`, !before.equals(after));
  };

  await Promise.all([
    visit('各个页面', async (page) => {
      for (const hash of ['', '#1', '#3', '#4', '#lesson2', '#lesson2-studio', '#lesson3', '#lesson3-studio', '#profile']) {
        await page.goto('about:blank');
        await page.goto(url + hash);
        await page.waitForTimeout(900);
        /* 第 1 课课堂在一个套着的小页面里，要一起数 */
        const words = (await Promise.all(page.frames().map((frame) => frame.evaluate(() => document.body?.innerText.trim() ?? '').catch(() => '')))).join('');
        check(`打得开 ${hash || '首页'}`, words.length > 40, words.length > 40 ? '' : `几乎没有字，可能是白屏：「${words}」`);
      }
    }),

    visit('样书', async (page) => {
      await page.goto(`${url}#lesson3-studio`);
      await page.getByRole('button', { name: /动手创作/ }).first().click();
      await page.locator('button.film-book:not(.is-mine)').first().click();
      await page.waitForSelector('.film-set');
      await film(page, '样书');
    }),

    /* 有插画的书：离线时后台线程最容易坏。先在联调网站里存一本，再把存下来的样子原样搬过来 */
    visit('带插画的书', async (page) => {
      const draft = draftOf('dragon');
      await page.goto(site.url);
      await page.waitForSelector('#root > *');
      const kept = await page.evaluate(async (draft) => {
        const books = await import('/src/lib/picturebook/storage.ts');
        await books.savePicturebookDraft(draft, 'saved');
        const db = await new Promise((done) => (indexedDB.open(books.PICTUREBOOK_DB_NAME).onsuccess = ({ target }) => done(target.result)));
        const record = await new Promise((done) => (db.transaction(books.PICTUREBOOK_STORE_NAME).objectStore(books.PICTUREBOOK_STORE_NAME).get(draft.id).onsuccess = ({ target }) => done(target.result)));
        return { name: books.PICTUREBOOK_DB_NAME, version: db.version, store: books.PICTUREBOOK_STORE_NAME, record, catalog: [books.PICTUREBOOK_CATALOG_KEY, localStorage.getItem(books.PICTUREBOOK_CATALOG_KEY)] };
      }, draft);
      await page.goto(url);
      await page.waitForTimeout(1200);
      await page.evaluate(async ({ name, version, store, record, catalog }) => {
        localStorage.setItem(...catalog);
        const db = await new Promise((done, fail) => {
          const request = indexedDB.open(name, version);
          request.onupgradeneeded = () => request.result.objectStoreNames.contains(store) || request.result.createObjectStore(store, { keyPath: 'id' });
          request.onsuccess = () => done(request.result);
          request.onerror = () => fail(request.error);
        });
        await new Promise((done, fail) => {
          const change = db.transaction(store, 'readwrite');
          change.objectStore(store).put(record);
          change.oncomplete = done;
          change.onerror = () => fail(change.error);
        });
        db.close();
      }, kept);
      await page.goto('about:blank');
      await page.goto(`${url}#lesson3-studio?draft=${draft.id}`);
      await page.waitForSelector('.film-set');
      await page.waitForFunction(() => [...document.querySelectorAll('.pb-bubble')].some(({ innerText }) => /剪好啦|没认出|还粘在画上/.test(innerText)), null, { timeout: 120000 });
      check('带插画的书：离线也能自动剪角色', (await page.locator('.pb-bubble').allInnerTexts()).some((text) => text.includes(BOOKS.dragon.hero) && /自己动/.test(text)));
      await film(page, '带插画的书');
    }),
  ]);

  /* 和 01_离线预览/ 比 */
  const list = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((item) => item.isFile()).map((item) => path.relative(dir, path.join(item.parentPath, item.name)).replaceAll('\\', '/'));
  const [made, kept] = [list(MADE), list(KEPT)];
  const changed = made.filter((name) => !kept.includes(name) || !readFileSync(path.join(MADE, name)).equals(readFileSync(path.join(KEPT, name))));
  const extra = kept.filter((name) => !made.includes(name));
  console.log(changed.length ? `\n和 01_离线预览/ 不一样的 ${changed.length} 个：\n${changed.map((name) => `   ${name}`).join('\n')}` : '\n01_离线预览/ 已经是最新的');
  if (extra.length) console.log(`打包里没有、01_离线预览/ 里多出来的（没有动它们）：\n${extra.map((name) => `   ${name}`).join('\n')}`);
  if (process.argv.includes('--sync') && changed.length) {
    if (failed.length) console.log('检查没有全过，没有抄过去。');
    else {
      for (const name of changed) {
        mkdirSync(path.dirname(path.join(KEPT, name)), { recursive: true });
        copyFileSync(path.join(MADE, name), path.join(KEPT, name));
      }
      console.log('已经抄进 01_离线预览/。');
    }
  }
  console.log(`\n${failed.length ? `✗ 有 ${failed.length} 处不对：${failed.join('；')}` : '✓ 离线版全对'}\n画面 ${out}`);
} finally {
  for (const item of open) await item.close();
  for (const dir of leftovers) rmSync(dir, { recursive: true, force: true });
}
process.exitCode = failed.length ? 1 : 0;
