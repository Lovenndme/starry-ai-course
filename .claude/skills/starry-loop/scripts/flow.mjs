/**
 * 闭环本身：第 2 课有一本书 → 拍成动画 → 小蓝写剧本 → 点一下改、说一句改 → 重新生成 → 保存、再打开
 *          → 改绘本 → 只重写变了的那一段 → 再保存，新旧两部都在。
 * 几本书走的是同一条路，只有「书怎么来」不一样。
 *
 * check：这一步走通没有，不通就是坏了。expect：走通了，演得对不对；AI 每次写得不一样，偶尔不对再跑一遍，总不对才是毛病。
 */
import path from 'node:path';
import { draftOf, guestFor } from './books.mjs';
import { APP, captionsOf, listBooks, listFilms, readBook, readFilm, readUnsaved, talk, tell, use } from './kit.mjs';

const { actedWords, scriptLines } = await use(path.join(APP, 'src/lib/animation/film-script.mjs'));
const { familyOf } = await use(path.join(APP, 'src/lib/animation/film-vocabulary.mjs'));

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plain = (text) => text.replace(/[^\p{L}\p{N}]/gu, '');
const scriptOf = (film) => film.versions[film.current].script;
/** 两版剧本里不一样的是第几段 */
const changed = (before, after) => scriptOf(after).segments.flatMap((segment, index) => (same(segment, scriptOf(before).segments[index]) ? [] : [index + 1]));
/** 剪好的角色：名字和图都在里面 */
const cutsOf = ({ book }) => book.segments.map(({ cut }) => cut ?? null);
const namesOf = ({ cut }) => cut?.actors.map(({ name }) => name) ?? [];

/** 剧本里真正的动作代号。「书里」「要演」看不出毛病时，看这一行 */
function codesOf(film, order) {
  const { cast } = film.book.segments[order - 1];
  const nameOf = (id) => cast.find((one) => one.id === id)?.name ?? { all: '大家' }[id] ?? id;
  const { beats, camera, effects } = scriptOf(film).segments[order - 1];
  return [
    ...beats.map(({ actor, action, to, times, extra }) => `${nameOf(actor)} ${action}${to ? `→${nameOf(to)}` : ''}${times > 1 ? `×${times}` : ''}${extra ? '（小蓝加的）' : ''}`),
    ...camera.map(({ move, target }) => `镜头 ${move}${target ? `→${nameOf(target)}` : ''}`),
    ...effects.map(({ type }) => `效果 ${type}`),
  ].join('，');
}

/** 他真的做了这件事：蹦也算跳，滚也算转 */
function did(film, order, name, action) {
  const id = film.book.segments[order - 1].cast.find((one) => one.name === name)?.id;
  return scriptOf(film).segments[order - 1].beats.some((beat) => [id, 'all'].includes(beat.actor) && familyOf(action).includes(beat.action));
}

/** 每一段把书里写的和要演的摆在一起，张冠李戴一眼看得出 */
function printScript(me, film, title, only) {
  const lines = scriptOf(film).segments.flatMap((segment, index) => {
    if (only && !only.includes(index + 1)) return [];
    const { sourceText, title: scene, ...rest } = film.book.segments[index];
    return [
      `      第 ${index + 1} 段《${scene}》${segment.by === 'ai' ? '' : '（不是 AI 写的）'}`,
      `        书里：${sourceText.replace(/\s+/g, ' ')}`,
      `        要演：${scriptLines(segment, { ...rest, approxSec: segment.seconds }).map(({ text }) => text).join('，')}`,
      `        代号：${codesOf(film, index + 1)}`,
    ];
  });
  me.say(`${title}的剧本\n${lines.join('\n')}`);
}

/* ---------- 第 2 课 ---------- */

/** 等小蓝把绘本写完、改完 */
async function answered({ page }) {
  await page.waitForSelector('.pb-progress-bubble');
  await page.waitForSelector('.pb-progress-bubble', { state: 'detached', timeout: 90000 });
}

/** 回答几个问题，请 AI 当场写一本 */
async function writeBook(me, { answers }) {
  const { page } = me;
  await page.goto(`${me.site}#lesson2-studio`);
  await page.getByRole('button', { name: /动手创作/ }).first().click();
  await page.waitForSelector('.pb-chat-input');
  await page.waitForTimeout(1000);
  for (const answer of answers) {
    await tell(me, answer);
    await page.waitForTimeout(400);
  }
  await page.locator('.pb-qa-chip', { hasText: '温暖手绘童话风' }).click();
  await page.getByRole('button', { name: /下一步 →/ }).click();
  await page.getByRole('button', { name: /查看确认清单/ }).click();
  await page.getByRole('button', { name: /开始创作绘本/ }).last().click();
  await answered(me);
  const call = me.asked.at(-1);
  me.check('AI 写好一本绘本', call?.status === 200, `${call?.seconds.toFixed(1)} 秒`);
  await me.shot('第 2 课写好的书');
}

/** 把一本画好插画的样书放进学生的个人中心，再从第 2 课打开 */
async function placeBook(me, id) {
  const { page } = me;
  const draft = draftOf(id);
  await page.goto(me.site);
  await page.waitForSelector('#root > *');
  await page.evaluate(async (draft) => void (await (await import('/src/lib/picturebook/storage.ts')).savePicturebookDraft(draft, 'saved')), draft);
  await page.goto('about:blank');
  await page.goto(`${me.site}#lesson2-studio?draft=${draft.id}`);
  await opened(me, draft.title);
  me.check('插画齐全的书，在第 2 课打开就是成品', await page.waitForSelector('.pb-preview-iframe').then(() => true, () => false));
  await page.waitForTimeout(800);
  await me.shot('第 2 课打开的书');
}

const opened = ({ page }, title) => page.waitForFunction((title) => [...document.querySelectorAll('.pb-bubble')].some(({ innerText }) => innerText.includes(`《${title}》`)), title);

/** 第 2 课右边摆着的整本书的字 */
async function bookText({ page }) {
  const book = page.locator('.pb-preview-iframe');
  return (await book.count()) ? book.contentFrame().locator('body').textContent() : page.locator('.pb-artboard').innerText();
}

/** 点「拍成动画」，等片场搭好 */
async function toStudio({ page }) {
  await page.getByRole('button', { name: /拍成动画/ }).first().click();
  await page.waitForFunction(() => location.hash.startsWith('#lesson3-studio'));
  await page.waitForSelector('.film-set');
}

/* ---------- 第 3 课 ---------- */

/** 等第 n 版拍好、存下来 */
async function filmed(me, n) {
  await me.page.waitForFunction((n) => document.querySelectorAll('.film-versions button').length >= n && !document.querySelector('.film-making'), n, { timeout: 120000 });
  for (let tries = 0; tries < 40; tries++) {
    const film = await readUnsaved(me);
    if (film?.versions.length >= n) return film;
    await me.page.waitForTimeout(250);
  }
  throw new Error(`第 ${n} 版拍好了，可是没存下来`);
}

/** 停下来截图：每段四张，从开头到结尾。毛病常常只露一小会儿，一段一张看不见 */
async function frames(me, film, group, only) {
  const { page } = me;
  const bar = page.locator('.film-theater-bar input[type=range]');
  const target = page.locator('.film-theater .film-stage').first();
  await page.addStyleTag({ content: '.film-play{display:none!important}' });
  await page.locator('.film-strip button').first().click(); // 点第一格，进度条就到第 1 段的开头，前面是片头
  await page.locator('.film-theater-bar .film-icon-button').first().click();
  let start = Number(await bar.inputValue());
  for (const [index, { seconds }] of scriptOf(film).segments.entries()) {
    for (const [at, part] of !only || only.includes(index + 1) ? [0.2, 0.4, 0.6, 0.8].entries() : []) {
      await bar.fill(String(Math.round((start + seconds * part) * 20) / 20));
      await page.waitForTimeout(80);
      await me.shot(`第 ${index + 1} 段-${at + 1}`, { group, target });
    }
    start += seconds;
  }
}

async function save(me) {
  await me.page.getByRole('button', { name: '保存作品' }).first().click();
  await me.page.getByRole('button', { name: '已保存' }).first().waitFor();
  return listFilms(me);
}

/** 自动剪：同一本书每次剪出来的应该一样，少了谁、把别的认成谁，都是改动带来的 */
async function cutOut(me, { cut }) {
  const began = me.clock();
  await me.page.waitForFunction(() => [...document.querySelectorAll('.pb-bubble')].some(({ innerText }) => /剪好啦|没认出|还粘在画上/.test(innerText)), null, { timeout: 120000 });
  const { book } = await readUnsaved(me);
  const got = book.segments.map(namesOf);
  me.check('角色自动剪下来了', got.every((names) => names.length > 0), `${(me.clock() - began).toFixed(0)} 秒，${got.map((names) => names.join('、') || '没剪到').join('｜')}`);
  const odd = got.flatMap((names, index) => {
    const [less, more] = [cut[index].filter((name) => !names.includes(name)), names.filter((name) => !cut[index].includes(name))];
    return [...(less.length ? [`第 ${index + 1} 段少了${less.join('、')}`] : []), ...(more.length ? [`第 ${index + 1} 段多了${more.join('、')}`] : [])];
  });
  me.expect('剪出来的人和平时一样', odd.length === 0, odd.join('；'));
  await me.shot('剪好角色');
}

/** 这一段里能自己动的有谁：剪过角色的，看剪下来的；没剪的，看演员表 */
const onStage = ({ cast, cut }) => (cut ? cut.actors : cast.filter(({ kind }) => kind !== 'thing' && kind !== 'place')).map(({ name }) => name);

/** 第一遍：拍出来、改得动、存得住 */
async function shoot(me, book) {
  const { page, asked, check, expect } = me;
  const { hero, change } = book;
  if (book.file) await cutOut(me, book);
  else await me.shot('进了片场');

  await page.locator('.film-generate').click();
  let film = await filmed(me, 1);
  check('剧本是 AI 写的', scriptOf(film).by !== 'director', `${asked.at(-1)?.seconds.toFixed(1)} 秒`);
  printScript(me, film, '第 1 版');
  await me.shot('放映厅');
  await frames(me, film, '第 1 版');

  /* 点一下：只改这一段，不用等 AI */
  let before = film;
  let count = asked.length;
  await page.locator('.film-strip button').first().click();
  const button = page.locator('.film-quick-acts button').first();
  const label = await button.innerText();
  await button.click();
  film = await filmed(me, 2);
  check(`点「${label}」只改第 1 段，也不用问 AI`, same(changed(before, film), [1]) && asked.length === count, changed(before, film));

  /* 说一句：请 AI 只改这一段。挑一段主角在场的，最好就是后面要改绘本的那一段 */
  before = film;
  count = asked.length;
  const { segments } = film.book;
  const has = (segment) => onStage(segment).includes(hero);
  const { order: at } = segments.find((segment) => segment.pageNumbers.includes(change.page) && has(segment)) ?? segments.find(has);
  await tell(me, `第 ${at} 段让${hero}先跳三下，再转个圈，镜头推近${hero}`);
  film = await filmed(me, 3);
  const obeys = (film) => ['jump', 'spin'].every((action) => did(film, at, hero, action));
  check(`说一句，只改第 ${at} 段`, same(changed(before, film), [at]) && asked.length === count + 1, `${asked.at(-1)?.seconds.toFixed(1)} 秒`);
  expect(`${hero}真的跳了、转了`, obeys(film), codesOf(film, at));
  await frames(me, film, '说一句', [at]);

  /* 点了名的角色不在那一段：说清楚，不让别人顶替 */
  const everyone = [...new Set(segments.flatMap(({ cast }) => onStage({ cast })))];
  const [away] = segments.flatMap(({ order, cast }) => everyone.filter((name) => !cast.some((actor) => actor.name === name)).map((name) => ({ order, name })));
  if (away) {
    count = asked.length;
    await tell(me, `第 ${away.order} 段让${away.name}跳一下`);
    await page.waitForTimeout(600);
    const answer = (await talk(me)).at(-1);
    check('点了不在场的角色，不让别人顶替', answer.includes(`第 ${away.order} 段里没有${away.name}`) && asked.length === count && (await page.locator('.film-versions button').count()) === 3, answer);
  }

  /* 重新生成：换一版，说过的话还算数 */
  before = film;
  await page.locator('.film-generate').first().click();
  film = await filmed(me, 4);
  check('重新生成的也是 AI 写的', scriptOf(film).by !== 'director', `${asked.at(-1)?.seconds.toFixed(1)} 秒`);
  check('换了演法', changed(before, film).length >= 3, changed(before, film));
  expect(`第 ${at} 段还照我说的演`, obeys(film), codesOf(film, at));
  printScript(me, film, '重新生成');
  await frames(me, film, '重新生成');

  const [saved, ...more] = await save(me);
  check('存进个人中心', Boolean(saved) && more.length === 0, saved?.title);
  me.keep('第一部', await readFilm(me, saved.id));
  await page.goto('about:blank');
  await page.goto(`${me.site}#lesson3-studio?film=${saved.id}`);
  await page.waitForSelector('.film-theater');
  check('再打开，四版都在', (await page.locator('.film-versions button').count()) === 4);
  me.say('第一遍拍好了');
  return { filmId: saved.id, told: at };
}

/** 第二遍：改绘本，再拍。只有变了的那一段是新的 */
async function shootAgain(me, { file, change }, { filmId, told }) {
  const { page, asked, check, expect } = me;
  const old = await readFilm(me, filmId);
  const bookId = old.book.id;
  const before = await readBook(me, bookId);
  await page.locator('.film-edit-book').click();
  await page.waitForFunction(() => location.hash.startsWith('#lesson2-studio'));
  await opened(me, old.title);
  await page.waitForTimeout(600);
  await tell(me, `把第${change.page}页的文字改成：${change.text}`);
  await answered(me);
  check(`AI 改好第 ${change.page} 页`, asked.at(-1)?.status === 200, `${asked.at(-1)?.seconds.toFixed(1)} 秒`);
  const shown = plain(await bookText(me));
  await me.shot('第 2 课改好的书');

  await toStudio(me);
  await page.waitForTimeout(1500);
  const after = await readBook(me, bookId); // 点了「拍成动画」，改过的书才存下来，早一步读到的是旧的
  const news = after.pages[change.page - 1].text;
  check('别的页、每一页的插画都没动', after.pages.every((item, index) => (index === change.page - 1) === (item.text !== before.pages[index].text) && item.imageDataUri === before.pages[index].imageDataUri), news);
  check('在第 2 课就看得到新写的字', shown.includes(plain(news)));
  check('没有弹窗拦路', (await page.locator('dialog[open]').count()) === 0);
  const fresh = await readUnsaved(me);
  const [order, ...others] = fresh.book.segments.filter(({ sourceText }, index) => sourceText !== old.book.segments[index].sourceText).map(({ order }) => order);
  check('只有一段是新的', Boolean(order) && others.length === 0, `第 ${[order, ...others]} 段`);
  if (file) check('剪好的角色都留着，不用重剪', same(cutsOf(fresh), cutsOf(old)));
  if (order === told) check('以前说的话收在一边，点「还这么演」能要回来', (await page.getByRole('button', { name: '还这么演' }).count()) === 1);
  me.say('小蓝说', (await talk(me)).find((text) => /绘本改过/.test(text)) ?? '（没有交代绘本改过）');
  await me.shot('改完绘本回来');

  const count = asked.length;
  await page.locator('.film-generate').first().click();
  const film = await filmed(me, 1);
  const sent = asked.at(-1)?.body.job?.segments.map((segment) => segment.order);
  check('只请 AI 写这一段', asked.length === count + 1 && same(sent, [order]), `${asked.at(-1)?.seconds.toFixed(1)} 秒`);
  check('这一段是 AI 写的', scriptOf(film).segments[order - 1].by === 'ai');
  check('别的段和上次拍的一样', scriptOf(film).segments.every(({ beats }, index) => index === order - 1 || same(beats, scriptOf(old).segments[index].beats)));
  /* 学生改书，就是为了看到改的那一处。看不到，前面的 ✓ 再多也白搭 */
  const acted = actedWords(news, scriptOf(film).segments[order - 1].beats);
  expect('新写的事演出来了', change.acts.every((word) => acted.some((one) => one.includes(word))), `该有 ${change.acts.join('、')}，演了 ${acted.join('、') || '（一件都没有）'}`);
  if (change.guest) {
    const names = film.book.segments[order - 1].cast.map(({ name }) => name);
    expect(`新来的${change.guest}上台了`, names.some((name) => name.includes(change.guest[1])), names.join('、'));
  }
  const captions = (await captionsOf(me))[order - 1];
  expect('字幕里有新写的字', captions.some((line) => plain(news).includes(plain(line).slice(0, 8))), captions.join(' / '));
  printScript(me, film, '改完绘本', [order]);
  await frames(me, film, '改完绘本', [order]);
  me.keep('改完绘本', film);

  const films = await save(me);
  check('新旧两部都在个人中心', films.length === 2, films.map(({ title, version }) => `${title}（第 ${version} 版）`));
  check('旧的那部一点没变', same(await readFilm(me, filmId), old));
}

/** 走完整个闭环 */
export async function run(me, id, book) {
  try {
    if (book.file) await placeBook(me, id);
    else await writeBook(me, book);
    await toStudio(me);
    const [{ title, id: bookId }] = await listBooks(me);
    me.say('带着书进了片场', `《${title}》`);
    const written = await readBook(me, bookId);
    const hero = book.hero ?? written.characters[0].name;
    const guest = book.change.text.includes('来客') && guestFor(written);
    const ready = { ...book, hero, change: { ...book.change, guest, text: book.change.text.replaceAll('主角', hero).replaceAll('来客', guest) } };
    await shootAgain(me, ready, await shoot(me, ready));
    me.say('走完了');
  } catch (error) {
    me.check('走到底', false, error.message.split('\n').slice(0, 3).join(' '));
    me.say('小蓝最后说', (await talk(me).catch(() => [])).slice(-2));
    await me.shot('卡在这里').catch(() => {});
  }
  await me.end();
}
