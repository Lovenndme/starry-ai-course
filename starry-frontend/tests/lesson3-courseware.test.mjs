import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { DEMO_FILMS } from '../src/lib/animation/films.ts';

/** 第 3 课课件、八部案例片，以及它们和宿主页面之间的约定。 */
const PKG = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LESSON3 = path.join(PKG, 'public', 'courseware', 'lesson3');
const html = fs.readFileSync(path.join(PKG, 'public', 'courseware', 'lesson3-ppt.html'), 'utf8');
const source = (...at) => fs.readFileSync(path.join(PKG, 'src', ...at), 'utf8');
const code = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));

/** 源码里写给孩子看的话：去掉注释，从一个汉字开始，读到引号、括号这类代码符号为止 */
const wordsIn = (text) => text.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(?<=^|[\s;])\/\/.*$/gm, '').match(/[\u4e00-\u9fff][\u4e00-\u9fff\u3000-\u303f\uff00-\uffef\u2010-\u2026\w ,.!?:;%·-]*/g) ?? [];
/** 除了 AI 这几个名字，不该出现的英文 */
const foreign = (lines) => lines.filter((line) => /[A-Za-z]{2,}/.test(line.replace(/AI|PPT|Chrome|Edge|Starry/g, '')));

test('课件是一份能双击打开的网页：脚本没有语法错误，用到的文件都在，没有多余的', () => {
  assert.doesNotThrow(() => new vm.Script(code));
  assert.doesNotMatch(html, /type="module"|https?:\/\//);
  for (const [, file] of html.matchAll(/(?:src|href|poster)="\.\/([^"]+)"/g)) assert.ok(fs.existsSync(path.join(PKG, 'public', 'courseware', file)), `缺少 ${file}`);
  const icons = fs.readdirSync(path.join(LESSON3, 'icons'));
  const used = new Set([...html.matchAll(/icons\/([\w-]+)\.webp/g), ...html.matchAll(/icon: '([\w-]+)'/g)].map((match) => `${match[1]}.webp`));
  assert.deepEqual(icons.filter((icon) => !used.has(icon)), [], '没用到的图标');
  assert.deepEqual([...used].filter((icon) => !icons.includes(icon)), [], '缺少的图标');
});

test('6 页 22 步：每一步都有画面和一句提示', () => {
  const steps = [...code.match(/slides: \[(.+?)\],\n/)[1].matchAll(/maxStep: (\d)/g)].map((match) => Number(match[1]) + 1);
  assert.deepEqual(steps, [3, 4, 5, 4, 4, 2]);
  steps.forEach((count, index) => {
    const page = code.slice(code.indexOf(`const page${index + 1} = {`));
    const subs = vm.runInNewContext(`[${page.match(/subs: \[(.+?)\],\n/)[1].replace('pics.sub', "'手翻书'")}]`);
    const scenes = vm.runInNewContext(`[${page.match(/scenes: \[(.+?)\]/)[1]}]`);
    assert.equal(subs.length, count, `第 ${index + 1} 页的提示`);
    assert.equal(scenes.length, count, `第 ${index + 1} 页的画面`);
    const slide = html.slice(html.indexOf(`data-slide="${index}"`)).split('</section>\n\n      <!--')[0];
    const drawn = [...slide.matchAll(/data-scene="([^"]+)"/g)].flatMap((match) => match[1].split(','));
    for (const scene of scenes) assert.ok(drawn.includes(scene), `第 ${index + 1} 页缺少「${scene}」这一幕`);
  });
});

test('课件演的小绘本，画面和演员都在素材包里', () => {
  const box = vm.createContext({});
  box.self = box;
  for (const file of ['shared/starry-stage.js', 'lesson3/pack-cat.js']) vm.runInContext(fs.readFileSync(path.join(PKG, 'public', 'courseware', file), 'utf8'), box);
  box.StarryStage.registerPack();
  const used = new Set([...code.matchAll(/'(cat-[a-z]+)'/g)].map((match) => match[1]));
  assert.deepEqual([...used].sort(), Object.keys(box.StarryStage.scenes).sort());
  for (const scene of used) assert.ok(box.StarryStage.scenes[scene].actors.some((actor) => actor.id === 'cat'), scene);
  for (const [, action] of code.matchAll(/act\('(\w+)'/g)) assert.ok(box.StarryStage.ACTIONS.includes(action), action);
});

test('屏幕上的字只用孩子懂的中文，概念说得对', () => {
  const shown = wordsIn(html.slice(html.indexOf('<body')));
  assert.ok(shown.length > 200);
  assert.deepEqual(foreign(shown), []);
  const all = shown.join('\n');
  assert.doesNotMatch(all, /AI\s*(?:直接|自动)?(?:生成|变出|做出)(?:了)?(?:视频|动画)/, 'AI 写剧本，动画是电脑照剧本演的');
  assert.match(all, /由 AI 来写：谁出场、怎么走、走多快/);
  assert.match(all, /照着剧本当场演/);
  for (const [tag, words] of [['s1Focal', '快速连着放'], ['s2Focal', '当场演'], ['s3Focal', '开头、结尾和用几秒'], ['s4Focal', '镜头怎么拍'], ['s5Focal', '一次只改一处']]) assert.match(code, new RegExp(`conclude\\('${tag}'.*${words}`), tag);
});

test('片场、详情页和小蓝的回话也只用孩子懂的中文', () => {
  const files = [
    ...['animation/BookWall', 'animation/CompareView', 'animation/MoveBook', 'animation/PreviewCheck', 'animation/ScriptSheet', 'animation/SetBoard', 'animation/StudioShell', 'animation/TakeHome', 'animation/Theater', 'AnimationDetailPage', 'AnimationStudioPage'].map((name) => ['pages', `${name}.tsx`]),
    ['pages', 'animation', 'useStudio.ts'],
    ...['agent.ts', 'books.ts', 'director.ts', 'engine.ts', 'exportFilm.ts', 'storage.ts', 'film-script.mjs', 'film-revise.mjs'].map((name) => ['lib', 'animation', name]),
  ];
  let count = 0;
  for (const file of files) {
    const shown = wordsIn(source(...file));
    count += shown.length;
    assert.deepEqual(foreign(shown), [], file.join('/'));
  }
  assert.ok(count > 150, `只找到 ${count} 句`);
});

test('课件和宿主说得上话：学完进片场、切走就停、带着学生挑的片子来', () => {
  assert.match(code, /type: 'starry-ppt-complete', lesson: 3, action: 'enter-build'/);
  assert.match(code, /'starry-ppt-pause'/);
  const studio = source('pages', 'AnimationStudioPage.tsx');
  const shell = source('pages', 'animation', 'StudioShell.tsx');
  assert.match(studio + shell, /starry-ppt-complete/);
  assert.match(studio + shell, /starry-ppt-pause/);
  assert.match(studio, /lesson3-ppt\.html/);
  for (const key of ['film', 'title', 'say']) {
    assert.match(code, new RegExp(`asked\\.get\\('${key}'\\)`));
    assert.match(studio, new RegExp(`\\b${key}\\b`));
  }
  // 课件嵌在页面里要铺满，不能缩成浏览器默认的一小块
  assert.match(source('styles', 'film-studio.css'), /\.pb-ppt-host>iframe\{[^}]*width:100%;height:100%/);
});

test('航线、三节课的小地图、个人中心都能走到第 3 课', () => {
  const app = source('App.tsx');
  assert.match(app, /kind: 'lesson3-detail', hash: '#lesson3'/);
  assert.match(app, /kind: 'lesson3-studio', hash: '#lesson3-studio'/);
  for (const page of ['CourseRoutePage', 'LessonDetailPage', 'PicturebookDetailPage']) assert.match(source('pages', `${page}.tsx`), /#lesson3\b/, page);
  assert.match(source('pages', 'ProfilePage.tsx'), /#lesson3-studio\?film=/);
});

test('八部案例片：影片、封面、三拍定格、手翻书都齐，也没有多余的文件', () => {
  assert.equal(DEMO_FILMS.length, 8);
  assert.equal(new Set(DEMO_FILMS.map((film) => film.id)).size, 8);
  assert.equal(new Set(DEMO_FILMS.map((film) => film.move)).size, 8, '每部片教一招，不重样');
  const expected = DEMO_FILMS.flatMap(({ id }) => [`${id}.mp4`, `${id}.webp`, `${id}-1.webp`, `${id}-2.webp`, `${id}-3.webp`, `${id}-flip.webp`]);
  assert.deepEqual(fs.readdirSync(path.join(LESSON3, 'films')).sort(), expected.sort());
  for (const film of DEMO_FILMS) {
    assert.ok(film.from >= 0 && film.from < film.to && film.to <= film.seconds, `${film.id} 的起止时间`);
    assert.equal(film.say.length, 3, `${film.id} 分三拍`);
    film.say.forEach((beat, index) => assert.ok(beat.at >= film.from && beat.at < film.to && (index === 0 || beat.at > film.say[index - 1].at), `${film.id} 第 ${index + 1} 拍`));
    assert.ok(film.flip.from >= 0 && film.flip.from + 40 / 24 <= film.seconds, `${film.id} 的手翻书超出了片子`);
    assert.match(film.id, /^[a-z]+$/, '课件用它拼文件名');
    for (const text of [film.title, film.author, film.move, film.tip, film.tryIt, film.flip.say, ...film.say.map((beat) => beat.text)]) assert.ok(text && !/[A-Za-z]/.test(text), `${film.id}：${text}`);
    const image = fs.readFileSync(path.join(LESSON3, 'films', `${film.id}-flip.webp`));
    const at = image.indexOf('VP8 ') + 14; // 有损 webp 的宽高各 14 位
    assert.deepEqual([image.readUInt16LE(at) & 0x3fff, image.readUInt16LE(at + 2) & 0x3fff], [2800, 2520], `${film.id} 的手翻书大图应当是横 5 竖 8、每格 560×315`);
  }
});
