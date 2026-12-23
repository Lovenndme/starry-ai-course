import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { SAMPLE_FILM_BOOKS, assembleScript } from '../src/lib/animation/books.ts';
import { buildFilmPage } from '../src/lib/animation/exportFilm.ts';
import { newProject, withVersion } from '../src/lib/animation/project.ts';

/** 带走的网页：一个文件，断网双击就能放；书名和原文里写了什么，都不会把网页弄坏。 */
const PKG = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHARED = path.join(PKG, 'public', 'courseware', 'shared');

/** 和浏览器里一样：依次运行三个普通脚本，拿到引擎和它们登记的源码 */
function loadEngine() {
  const box = vm.createContext({ console });
  box.self = box;
  for (const name of ['starry-stage', 'starry-sound', 'starry-puppets']) vm.runInContext(fs.readFileSync(path.join(SHARED, `${name}.js`), 'utf8'), box);
  return box;
}

const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);

test('打进离线单文件后，页面脚本不会被浏览器截断', () => {
  // 网页脚本里同时出现「<!--」和「<script」时，浏览器会把脚本的结尾当成内容，整页白屏。源码里要写成 <!-{2} 或 <\!--
  const files = fs.readdirSync(path.join(PKG, 'src'), { recursive: true }).filter((file) => /\.(tsx?|mjs|json)$/.test(file));
  assert.ok(files.length > 50);
  assert.deepEqual(files.filter((file) => fs.readFileSync(path.join(PKG, 'src', file), 'utf8').includes('<!--')), []);
});

test('带走的网页自己就能放：引擎、画面、剧本都在里面，不连网', () => {
  const engine = loadEngine();
  const book = structuredClone(SAMPLE_FILM_BOOKS[0]);
  book.title = '终点线</script><script>alert(1)</script><!--';
  book.segments[0].captions = [{ text: '</script><b>哎呀</b><!--', start: 0, seconds: 2 }];
  for (const segment of book.segments) engine.StarryStage.scenes[segment.scene] = { id: segment.scene, w: 1000, h: 562, bg: 'data:image/webp;base64,AA', actors: [], soft: [], _ready: 'x' };
  const project = newProject(book, '小<b>导演');
  const html = buildFilmPage(withVersion(project, assembleScript(book, project.ideas)), engine.StarryStage, engine.StarryModules);

  const scripts = scriptsOf(html);
  assert.equal(scripts.length, 2, '书名和原文里的标签不能变成真的标签');
  for (const code of scripts) assert.doesNotThrow(() => new vm.Script(code));
  assert.equal((html.match(/<!--/g) ?? []).length, 0);
  assert.equal(/<b>/.test(html.replace(/<script>[\s\S]*?<\/script>/g, '')), false);
  assert.equal(/(?:src|href)=|url\(|import\(|fetch\(/.test(html), false, '不能去别处取东西');
  assert.match(scripts[0], /window\.StarryStage = /);
  assert.match(scripts[0], /window\.StarrySound = /);
  assert.doesNotMatch(scripts[0], /window\.StarryPuppets = /, '样书不用纸偶，不带');

  const page = vm.createContext({});
  vm.runInContext(scripts[1].slice(0, scripts[1].indexOf('};\n') + 2), page);
  assert.equal(page.DATA.shots.length, 5);
  assert.equal(page.DATA.shots[0].sceneData.id, book.segments[0].scene);
  assert.equal('_ready' in page.DATA.shots[0].sceneData, false, '引擎的缓存不带走');
  assert.equal(page.DATA.shots[0].captions[0].text, '</script><b>哎呀</b><!--', '孩子写的字一个不少');
  assert.ok(page.DATA.acts.every((act) => act.lines.length > 0));
});
