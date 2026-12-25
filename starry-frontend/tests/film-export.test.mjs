import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { SAMPLE_FILM_BOOKS, assembleScript, filmOf, seenOn } from '../src/lib/animation/books.ts';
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

test('没有插画的书带走以后，还是同样的人、同样的布景：小蓝交代过谁在、在哪儿，演到一半换到哪儿，都一起带走', () => {
  const engine = loadEngine();
  const pen = () => new Proxy({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), canvas: { width: 4, height: 4 } }, { get: (own, key) => (key in own ? own[key] : () => pen()), set: (own, key, value) => ((own[key] = value), true) });
  engine.document = { createElement: () => ({ width: 0, height: 0, getContext: pen }) };
  const before = globalThis.window; globalThis.window = engine;
  try {
    const characters = [{ name: '皮皮', role: '主角', appearance: '一只绿色的小鹦鹉', outfit: '', puppet: 'bird' }, { name: '老船长', role: '配角', appearance: '白胡子', outfit: '坐在一辆蓝色的轮椅上', puppet: 'boy' }];
    const pages = [
      ['海盗船的船舱里，皮皮飞来飞去，老船长打开了木箱。', { who: ['皮皮', '老船长'], place: 'cabin', time: 'day' }],
      ['他一个人看着空空的木箱。', { who: ['老船长'], place: 'cabin', time: 'night' }],
      ['老船长站在沙滩上，浪花一朵一朵。', { place: 'sea', time: 'dusk' }],
      ['皮皮笑了。冬天到了，树林里静悄悄的。', undefined],
      ['夜里，老船长在船舱里点亮了灯。', { who: ['老船长'], place: 'cabin', time: 'night' }, '天亮了，皮皮飞上蓝天，大声唱着歌。', { who: ['皮皮'], place: 'sky', time: 'day' }],
    ];
    const segments = pages.map(([first, stage, second, later], index) => {
      const sourceText = second ? `${first}\n${second}` : first, seen = (stage) => seenOn({ visualDescription: '画面。', ...(stage ? { stage } : {}) }), visualText = second ? `${seen(stage)}\n${seen(later)}` : seen(stage), cast = engine.StarryPuppets.castOf({ characters, pages: [] }, sourceText, visualText).map(({ id, name, kind, aliases }) => ({ id, name, kind, aliases }));
      return { segmentId: `seg${index + 1}`, order: index + 1, title: `第 ${index + 1} 幕`, pageNumbers: second ? [index + 1, index + 2] : [index + 1], ...(second ? { pageStarts: [0, first.length] } : {}), approxSec: 6, sourceText, visualText, cast, hint: '', defaultIdea: `${cast[0].name}跳一下` };
    });
    const book = { id: 'pb_1', sourceArtifactId: 'pb_1', version: 1, title: '藏宝图', author: '喵喵', styleLabel: '', pageCount: 6, synopsis: '', art: 'puppet', characters, segments }, project = newProject(book, '喵喵');
    const script = assembleScript(book, project.ideas), html = buildFilmPage(withVersion(project, script), engine.StarryStage, engine.StarryModules), [modules, code] = scriptsOf(html);
    assert.match(modules, /window\.StarryPuppets = /);

    const page = vm.createContext({ document: engine.document }); page.window = page;
    vm.runInContext(modules, page);
    vm.runInContext(code.slice(0, code.indexOf('};\n') + 2), page);
    const data = page.DATA.puppets, look = (puppets, whole) => { const places = puppets.places(whole.segments); return Array.from(whole.segments, (segment, i) => `${JSON.stringify(places[i])} ${puppets.scene(whole, segment, places[i]).actors.map(({ name, glides }) => name + (glides ?? '')).join(' ')}`); };
    const here = look(engine.StarryPuppets, book);
    assert.deepEqual(look(page.StarryPuppets, data), here);
    assert.equal(here[0], '{"time":"day","place":"cabin","afloat":true} 皮皮 老船长slide', '船舱，不是车厢；坐着轮椅');
    assert.equal(here[1], '{"time":"night","place":"cabin","afloat":true} 老船长slide', '「他」是谁，小蓝交代过');
    assert.match(here[3], /"place":"forest","white":true\} 皮皮$/);
    /* 第五段先在船舱里，天亮了飞上天：换的那一秒、谁留下、谁才来、换之前和换之后各说哪一页的话，网页里都一样 */
    const [shot, kept] = [filmOf(book, script).shots[4], page.DATA.shots[4]], [bird, captain] = ['皮皮', '老船长'].map((name) => segments[4].cast.find((actor) => actor.name === name).id);
    assert.ok(shot.turnAt > 0 && shot.turnAt < shot.seconds && shot.sceneData.next); for (const key of ['turnAt', 'gone', 'came', 'captions']) assert.equal(JSON.stringify(kept[key]), JSON.stringify(shot[key]), key);
    assert.deepEqual([shot.gone, shot.came ?? shot.beats.some(({ actor, start }) => actor === bird && start < shot.turnAt)].flat(), [captain, 'p_lamp', shot.came ? bird : true], '船舱里的灯也留在船舱里');
    for (const { text, start } of shot.captions) assert.ok(pages[4][start < shot.turnAt ? 0 : 2].includes(text.replace(/……$/, '')), `这一句说早了，或者说晚了：${text}`);
    /* 早先存的片子没记着每页从哪儿起：照放，不换景 */
    const old = filmOf({ ...book, segments: segments.map(({ pageStarts: _starts, ...segment }) => segment) }, script).shots[4]; assert.deepEqual([old.turnAt, old.gone, old.captions.length > 0], [undefined, undefined, true]);
  } finally { globalThis.window = before; }
});
