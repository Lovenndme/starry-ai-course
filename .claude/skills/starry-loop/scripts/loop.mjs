/**
 * 第 2 课绘本 → 第 3 课动画的闭环联调。一条命令，自己开网站、开后台、开浏览器，用真的 AI 走一遍，走完自己关掉。
 *
 *   node .claude/skills/starry-loop/scripts/loop.mjs          现写一本（没有插画，纸偶演）+ 一本带插画的（自动剪角色），约两分钟
 *   node .claude/skills/starry-loop/scripts/loop.mjs key      只看 Key 通不通，几秒钟
 *   node .claude/skills/starry-loop/scripts/loop.mjs word     只走一本：word 现写，dragon、moon 是两本带插画的样书
 *   node .claude/skills/starry-loop/scripts/loop.mjs all      三本都走。同时剪两本很占处理器，会慢一些
 *   node .claude/skills/starry-loop/scripts/loop.mjs "机器人小铁和会说话的雨伞一起去找彩虹"      换一个故事，当场写、当场拍。可以和上面的写在一起
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { BOOKS, storyBook } from './books.mjs';
import { checkKey, whereKeyIs } from './key.mjs';
import { APP, freshFolder, openBrowser, readLog, sheet, startProxy, startSite, student } from './kit.mjs';

const asked = process.argv.slice(2);
const isStory = (text) => text.length >= 10 && /[\u4e00-\u9fff]/.test(text);
const unknown = asked.filter((name) => !['key', 'all'].includes(name) && !BOOKS[name] && !isStory(name));
if (unknown.length) {
  console.error(`不认识：${unknown.join('、')}。可以写 key、all、${Object.keys(BOOKS).join('、')}，或者用引号括起来的一句故事。`);
  process.exit(2);
}
const named = [...new Set(asked.flatMap((name) => (name === 'all' ? Object.keys(BOOKS) : name === 'key' ? [] : name)))];
const ids = named.length ? named : ['word', 'dragon'];
const stories = ids.filter((id) => !BOOKS[id]);
const books = ids.map((id) => BOOKS[id] ?? storyBook(id, stories.indexOf(id) + 1));
if (!existsSync(path.join(APP, 'node_modules/vite'))) {
  console.error('starry-frontend 里还没装依赖，先在那里跑一次 npm ci。');
  process.exit(2);
}

const began = Date.now();
const out = freshFolder();
const logDir = path.join(out, 'log');

const where = await whereKeyIs();
const proxy = { ...(await startProxy(logDir)), logDir };
const open = [proxy];
let bad = 0;
try {
  if (!(await checkKey(where, proxy, asked.includes('key')))) bad = 1;
  else if (!asked.includes('key')) {
    const { run } = await import('./flow.mjs');
    const [site, ...browsers] = await Promise.all([startSite(), ...ids.map(() => openBrowser())]); // 一人一个浏览器，谁也看不见谁的书
    open.push(site, ...browsers);
    console.log(`\n走闭环：${books.map(({ name }) => name).join('、')}`);
    const all = await Promise.all(books.map(({ name }, index) => student(browsers[index], { name, site: site.url, port: proxy.port, out })));
    await Promise.all(all.map((me, index) => run(me, ids[index], books[index])));

    console.log('\n结果');
    for (const { name, failed, unsure, shots } of all) {
      bad += failed.length + unsure.length;
      const verdict = failed.length ? `✗ ${name}：坏在 ${failed.join('；')}` : unsure.length ? `△ ${name}：走通了，演得不对的有 ${unsure.join('；')}` : `✓ ${name}：全对`;
      console.log(`   ${verdict}${failed.length && unsure.length ? `。另外，演得不对的有 ${unsure.join('；')}` : ''}`);
      for (const group of new Set(shots.map((shot) => shot.group))) {
        const file = path.join(out, `总览-${name}-${group}.png`.replaceAll(' ', ''));
        await sheet(browsers[0], shots.filter((shot) => shot.group === group), file, group === '过程' ? 3 : 4);
        console.log(`     ${file}`);
      }
    }
    const refused = readLog(logDir).filter(({ status }) => status !== 'ok');
    for (const { mode, httpStatus, upstreamStatus, elapsedMs, error } of refused) console.log(`   没答上来的一次：${mode}，回 ${httpStatus}，网址那头 ${upstreamStatus ?? '没连上'}，等了 ${(elapsedMs / 1000).toFixed(1)} 秒，${error}`);
    console.log(`   一共 ${((Date.now() - began) / 1000).toFixed(0)} 秒。✓ 只说明数据对，画面对不对要打开上面的图看；单张的图和数据也在那个文件夹里。`);
  }
} finally {
  for (const item of open.reverse()) await item.close();
}
/* 不用 process.exit：Windows 上刚关掉连接就硬退，Node 会报一句看不懂的断言 */
process.exitCode = bad ? 1 : 0;
