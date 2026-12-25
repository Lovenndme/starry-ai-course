/**
 * 拿没见过的故事考一考：请真的 AI 当场写书、当场拍，每段画四张大图，和书里写的、要演的摆在一起，一本一张卷子。
 * 走不走得通看 loop.mjs。角色画得对不对、谁在台上、布景、站位、字幕、中途换地方，看这个，一次看八本。
 *
 *   node .claude/skills/starry-loop/scripts/exam.mjs                           八个现成的题目，约一分钟
 *   node .claude/skills/starry-loop/scripts/exam.mjs "故事一" "故事二"          自己出题。规则就是照着看过的故事改的，要考就想几个没考过的
 *   node .claude/skills/starry-loop/scripts/exam.mjs again <上一次的文件夹>     不问 AI：同样的书和剧本，照现在的规则再画一遍，只把变了的段摆出来，上面旧、下面新
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkKey, whereKeyIs } from './key.mjs';
import { APP, freshFolder, openBrowser, readLog, sheet, startProxy, startSite, toProxy, use } from './kit.mjs';

/* 八个题目各考一样：水底、屋里、东西会说话、冬天、车厢、用「我」讲、人多、天上 */
const TOPICS = [
  '小海马和寄居蟹在海底找一颗会唱歌的珍珠，路上遇见一只迷路的小海龟。',
  '停电的晚上，小女孩朵朵和爷爷、小猫灰灰在屋里用手影讲故事。',
  '文具盒里，断了头的铅笔不肯上学，橡皮和小尺子想办法哄它。',
  '小狐狸在雪地里捡到一只手套，挨家挨户去问是谁丢的，最后送给了雪人。',
  '小男孩石头和奶奶坐夜里的火车去看外公，车上认识了一个会变魔术的叔叔。',
  '我和我的小狗团子去山里露营，半夜听见帐篷外面有奇怪的声音。',
  '森林运动会上，乌龟、兔子、小熊和青蛙接力赛跑，棒子掉进了池塘。',
  '一朵不会下雨的小云跟着老鹰爷爷学本领，去救干渴的向日葵。',
];
const AT_ONCE = 6;

const [first, ...rest] = process.argv.slice(2);
const again = first === 'again';
const ideas = first ? [first, ...rest] : TOPICS;
const from = again && path.resolve(rest[0] ?? '');
if (again ? !rest[0] || !existsSync(path.join(from, '考过的书.json')) : ideas.some((idea) => idea.length < 10)) {
  console.error(again ? 'again 后面要写上一次考试的文件夹，里面有「考过的书.json」。' : '每个故事写一句完整的话，至少十个字，用引号括起来。');
  process.exit(2);
}

const began = Date.now();
const out = freshFolder();
const logDir = path.join(out, 'log');
const open = [];
let bad = 0;

/** 写一本、拍一部，走的是网站自己的代码。小蓝没答上来，就再问一次 */
const write = (page, idea) =>
  page.evaluate(async (idea) => {
    const [{ generatePicturebookDraft }, { bookFromDraft }, { buildFilmJob, writeFilmSegments }] = await Promise.all([import('/src/lib/picturebook/agent.ts'), import('/src/lib/animation/books.ts'), import('/src/lib/animation/agent.ts')]);
    const ask = async (what) => ((first) => (first.ok ? first : what()))(await what());
    const made = await ask(() => generatePicturebookDraft({ nickname: '小雨', age: '9岁', storyIdea: idea, mode: 'quick', pageCount: 10, style: 'warm-handpainted' }));
    if (!made.ok) return { idea, error: made.error };
    const job = buildFilmJob(await bookFromDraft(made.draft), {}, { requestId: `req_${made.draft.id}`, sessionId: `sess_${made.draft.id}`, version: 1 });
    const film = await ask(() => writeFilmSegments(job));
    return { idea, draft: made.draft, written: film.ok ? film.segments : [] };
  }, idea);

/** 照现在的规则请演员、搭景、配字幕，每段挑四个时候画下来；中途换了地方的，换之前、换之后各两张 */
const play = (page, { draft, written }) =>
  page.evaluate(
    async ([draft, written]) => {
      const [books, agent, engine] = await Promise.all([import('/src/lib/animation/books.ts'), import('/src/lib/animation/agent.ts'), import('/src/lib/animation/engine.ts')]);
      const stage = await engine.loadStage();
      const book = await books.bookFromDraft(draft);
      const job = agent.buildFilmJob(book, {}, { requestId: 'req_exam', sessionId: 'sess_exam', version: 1 });
      const script = books.assembleScript(book, {}, written.map((one) => agent.tidySegment(one, job)).filter(Boolean));
      const places = window.StarryPuppets.places(book.segments);
      const canvas = Object.assign(document.createElement('canvas'), { width: 960, height: 540 });
      const parts = [];
      for (const [index, { sceneData, ...shot }] of books.filmOf(book, script).shots.entries()) {
        const { sourceText, title, cast } = book.segments[index];
        const { seconds, turnAt, by } = shot;
        const compiled = stage.compileShot(shot, await stage.loadScene(sceneData));
        const times = turnAt ? [turnAt * 0.4, turnAt - 0.5, turnAt + 0.5, seconds * 0.93] : [0.12, 0.38, 0.64, 0.9].map((part) => part * seconds);
        const on = cast.map(({ name }) => name);
        parts.push({
          title,
          by,
          seconds,
          turnAt,
          text: sourceText,
          cast: on,
          absent: draft.characters.map(({ name }) => name).filter((name) => sourceText.includes(name) && !on.includes(name)),
          places: [places[index], ...(turnAt ? [places[index].then] : [])].map(({ place, time }) => [place, time]),
          acts: books.linesOf(book, script.segments[index]).map(({ text }) => text),
          captions: shot.captions.map(({ text }) => text),
          pictures: times.map((time) => {
            stage.paintShot(canvas, compiled, time, { captions: true });
            return canvas.toDataURL('image/jpeg', 0.9);
          }),
        });
      }
      return parts;
    },
    [draft, written],
  );

/* ---------- 卷子 ---------- */

const { ANIMAL_SHAPES, SCENE_PLACES, SCENE_TIMES } = await use(path.join(APP, 'scripts/deepseek-picturebook-utils.mjs'));
const wordOf = (list, id) => Object.keys(list).find((word) => list[word] === id) ?? id;
const whereabouts = ({ places, turnAt }) => places.map(([place, time]) => `${wordOf(SCENE_PLACES, place)}（${wordOf(SCENE_TIMES, time)}）`).join(' → ') + (turnAt ? `，第 ${turnAt.toFixed(1)} 秒换` : '');
/** 书里露了面、角色表里却没有的：「一只小猫」「小兔子赶紧躲起来」「一个拾贝壳的小女孩」。表里没有的上不了台。打比方的、画上的、嘴里说的不算；一样东西也不算 */
const ANIMALS = Object.keys(ANIMAL_SHAPES).flatMap((word) => word.split('或')).sort((a, b) => b.length - a.length).join('|');
const PEOPLE = '男孩|女孩|孩子|朋友|妈妈|爸爸|爷爷|奶奶|叔叔|阿姨|老人';
const SHOWS_UP = new RegExp(`(?<!(?:像|变成|想起|想到|梦见|[画印写][着了])[^，。；！？、]{0,4})(?:[一两几][个位只条群名头匹][^，。；！？、“”：\\s]{0,7}?(${ANIMALS}|${PEOPLE})|小(${ANIMALS}))(?!也?没|[形灯图玩布娃扎甲])`, 'g');
const strangersIn = (text, { characters }) => {
  const known = characters.map(({ name, role, appearance, traits }) => name + role + appearance + traits).join('\n');
  return [...text.replace(/[“「][^”」]*[”」]/g, '“”').matchAll(SHOWS_UP)].filter(([, one, small]) => !known.includes(one ?? small)).map(([said]) => said);
};
/** 看图的时候要对的几样：有一样变了，或者画面变了，这一段就算变了 */
const NOTES = {
  台上: ({ cast }) => cast.join('、'),
  布景: whereabouts,
  要演: ({ acts }) => acts.join('，'),
  字幕: ({ captions }) => captions.join(' / '),
};
const heading = (part, n) => `第 ${n} 段《${part.title}》${part.by === 'ai' ? '' : '（小蓝没写成，电脑排的）'}`;
const told = (part) => `书里：${part.text.replace(/\n/g, ' ▌ ')}`;
const describe = (part, n) => `${heading(part, n)}　台上：${NOTES.台上(part)}${part.absent.length ? `　书里提到、没上台：${part.absent.join('、')}` : ''}${part.strangers.length ? `　角色表里没有：${part.strangers.join('、')}` : ''}　布景：${NOTES.布景(part)}\n${told(part)}\n要演：${NOTES.要演(part)}`;

/** 把一本书每段的四张图存成文件，返回去掉图以后的记录 */
function keep(name, parts) {
  return parts.map(({ pictures, ...part }, index) => ({
    ...part,
    files: pictures.map((uri, at) => {
      const file = `${name}-第${index + 1}段-${at + 1}.jpg`;
      writeFileSync(path.join(out, file), uri.slice(uri.indexOf(',') + 1), 'base64');
      return file;
    }),
  }));
}
const picturesIn = (folder, { files }) => files.map((file) => ({ file: path.join(folder, file) }));

/** 两张图看得出不一样吗。同一幅画，显卡每次画出来会差一点点，眼睛看不出的不算 */
const repainted = (page, files) =>
  page.evaluate(
    async (uris) => {
      const [a, b] = await Promise.all(
        uris.map(async (src) => {
          const image = Object.assign(new Image(), { src });
          await image.decode();
          const g = new OffscreenCanvas(480, 270).getContext('2d');
          g.drawImage(image, 0, 0, 480, 270);
          return g.getImageData(0, 0, 480, 270).data;
        }),
      );
      return a.filter((value, index) => Math.abs(value - b[index]) > 12).length > 20;
    },
    files.map((file) => `data:image/jpeg;base64,${readFileSync(file, 'base64')}`),
  );

/** 和上一次比：字变了的写出来，画面变了的说几张 */
async function difference(page, old, now) {
  const words = Object.entries(NOTES).flatMap(([what, tell]) => (tell(old) === tell(now) ? [] : [`${what}：${tell(old) || '（没有）'}　→　${tell(now) || '（没有）'}`]));
  const pairs = now.files.map((file, index) => [path.join(from, old.files[index]), path.join(out, file)]).filter(([a, b]) => !readFileSync(a).equals(readFileSync(b)));
  const seen = (await Promise.all(pairs.map((pair) => repainted(page, pair)))).filter(Boolean).length;
  return words.length || seen ? [...words, `画面：${seen} 张不一样`] : null;
}

try {
  const [site, browser] = await Promise.all([startSite(), openBrowser()]);
  open.push(site, browser);
  const page = await browser.newPage();
  page.on('pageerror', ({ message }) => (bad++, console.log(`   页面报错：${message}`)));

  let films;
  let before;
  if (again) {
    films = JSON.parse(readFileSync(path.join(from, '考过的书.json'), 'utf8'));
    before = JSON.parse(readFileSync(path.join(from, '演成什么样.json'), 'utf8'));
  } else {
    const where = await whereKeyIs(); // 要抢在开后台之前看：后台一开，就把 .env.local 读进环境变量了
    const proxy = { ...(await startProxy(logDir)), logDir };
    open.push(proxy);
    if (await checkKey(where, proxy)) {
      await toProxy(page, proxy.port);
      await page.goto(site.url);
      await page.waitForSelector('#root > *');
      console.log(`\n写 ${ideas.length} 本，拍 ${ideas.length} 部，同时写 ${Math.min(AT_ONCE, ideas.length)} 本`);
      films = [];
      const queue = [...ideas.entries()];
      await Promise.all(
        Array.from({ length: AT_ONCE }, async () => {
          for (let next = queue.shift(); next; next = queue.shift()) {
            const film = await write(page, next[1]);
            films[next[0]] = film;
            console.log(film.draft ? `   《${film.draft.title}》写好、拍好了` : `   ✗ 没写成：${film.idea}　${film.error}`);
          }
        }),
      );
      for (const { mode, httpStatus, upstreamStatus, error } of readLog(logDir).filter(({ status }) => status !== 'ok')) console.log(`   没答上来的一次：${mode}，回 ${httpStatus}，网址那头 ${upstreamStatus ?? '没连上'}，${error}`);
      bad += films.filter(({ draft }) => !draft).length;
      films = films.filter(({ draft }) => draft);
    } else bad++;
  }

  if (films?.length) {
    if (again) await page.goto(site.url);
    writeFileSync(path.join(out, '考过的书.json'), JSON.stringify(films));
    const shown = [];
    for (const [index, film] of films.entries()) {
      const { title } = film.draft;
      const name = `${index + 1}-${title.replace(/[\\/:*?"<>|\s]/g, '')}`;
      const parts = (await play(page, film)).map((part) => ({ ...part, strangers: strangersIn(part.text, film.draft) }));
      shown.push({ title, name, parts: keep(name, parts) });
    }
    writeFileSync(path.join(out, '演成什么样.json'), JSON.stringify(shown, null, 1));

    if (again) {
      const all = shown.flatMap(({ title, parts }, b) => parts.map((part, i) => ({ title, part, n: i + 1, old: before[b].parts[i] })));
      const changed = [];
      for (const one of all) {
        const news = await difference(page, one.old, one.part);
        if (news) changed.push({ ...one, news });
      }
      for (const { title, part, n, news } of changed) console.log(`\n《${title}》${heading(part, n)}\n${told(part)}\n   ${news.join('\n   ')}`);
      console.log(`\n${all.length} 段里变了 ${changed.length} 段${changed.length ? '。上面一行是旧的，下面一行是新的，每一处都要看过，有变差的就别留：' : ''}`);
      for (let at = 0; at < changed.length; at += 4) {
        const file = path.join(out, `变了的-${at / 4 + 1}.png`);
        await sheet(browser, changed.slice(at, at + 4).flatMap(({ title, part, n, old, news }) => [{ text: `《${title}》${heading(part, n)}\n${told(part)}\n${news.join('\n')}` }, ...picturesIn(from, old), ...picturesIn(out, part)]), file, 4);
        console.log(`   ${file}`);
      }
    } else {
      console.log('\n卷子（毛病要自己看图，看什么写在 SKILL.md 里）');
      for (const { title, name, parts } of shown) {
        const file = path.join(out, `卷子-${name}.png`);
        await sheet(browser, [{ text: `《${title}》` }, ...parts.flatMap((part, i) => [{ text: describe(part, i + 1) }, ...picturesIn(out, part)])], file, 4);
        console.log(`   ${file}`);
      }
      console.log(`\n改了规则以后，不用再问 AI，看看变了哪些：\n   node .claude/skills/starry-loop/scripts/exam.mjs again "${out}"`);
    }
  }
  console.log(`一共 ${((Date.now() - began) / 1000).toFixed(0)} 秒`);
} finally {
  for (const item of open.reverse()) await item.close();
}
process.exitCode = bad ? 1 : 0;
