import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { groupFiles, tablePreview, compareText, canRender, canInspect, isHtml, isPicture, versionName, withLive } from '../src/lib/xiaolanFiles.ts';
import { coverPage, keepPage, pointPage } from '../scripts/xiaolan/cover.mjs';

test('文件版本按相对路径归组，重用不会产生新版本，同名输入不合并', () => {
  const file = { name:'one', title:'首页.html', relativePath:'outputs/首页.html', kind:'file' };
  const same = { ...file, name:'two', relativePath: '首页.html' };
  const upload = { ...file, name:'three', kind:'attachment' };
  const final = { ...file, name:'four' };
  assert.deepEqual(groupFiles([{media:[file, same]}, {media:[upload,final]}, {media:[{...file,kind:'attachment'}]}]),
    [[file,final], [upload], [same]]);
  assert.equal(isHtml(file),true);
  assert.equal(canInspect(upload),true);
  assert.equal(canRender(upload),false);
  assert.equal(canInspect({...file, draft:true}), true);
  assert.equal(isHtml({...file, draft:true}), false);
  for (const title of ['首页.html','动画.svg','说明.md','数据.csv','数据.tsv','照片.png','影片.mp4']) {
    assert.equal(canRender({...file, draft:true, title}), false);
  }
  assert.equal(canInspect({...file, draft:true, title:'绘画.png'}),false);
  assert.equal(canInspect({...file, title:'表格.xlsx'}), false);
  for (const title of ['结构.svg','画面.png','清单.md','数据.csv','短片.mp4']) assert.equal(canRender({...file,title}),true);
});

test('卡片和文件面板用同一套版本叫法，没写完的不当图片显示', () => {
  const versions = [{}, { draft:true }, {}];
  assert.deepEqual(versions.map((_, i) => versionName(versions, i)), ['版本 1','版本 2 · 草稿','版本 3 · 最新']);
  assert.equal(versionName([{}, { draft:true }], 1), '版本 2 · 草稿');
  const file = { title:'星.svg', mime:'application/octet-stream', kind:'file' };
  assert.equal(isPicture(file), true);
  assert.equal(isPicture({...file, draft:true}), false);
  assert.equal(isPicture({...file, title:'小蓝画的', mime:'image/png'}), true);
  assert.equal(isPicture({...file, title:'短片', mime:'video/mp4'}), false);
});

test('正在做的作品站在最后一条回复里，交付以后由同名的正式作品接上', () => {
  const file = (name, more) => ({ kind:'file', name, title:name + '.html', relativePath:'outputs/' + name + '.html', url:'/' + name, ...more });
  const old = file('旧', { relativePath:'outputs/新.html' }), making = [file('新', { live:true }), file('另', { live:true, url:'' })];
  const messages = [{ media:[old] }, { media:[] }];
  assert.equal(withLive(messages), messages, '没有正在做的就还是原来那份，不用重画');
  const shown = withLive(messages, making);
  assert.deepEqual([shown[1].media, messages[1].media, shown[0]], [making, [], messages[0]]);
  const versions = groupFiles(shown).find(group => group.length === 2);
  assert.deepEqual(versions.map((_, i) => versionName(versions, i)), ['版本 1','正在做']);
  assert.deepEqual(making.map(canInspect), [true, false], '还没有样子的点不开');
  const done = file('新'), delivered = [{ media:[old] }, { media:[done] }];
  assert.deepEqual(withLive(delivered, making)[1].media, [done, making[1]], '一件一件交付时不会多出一张');
  assert.deepEqual(withLive([], making), []);
});

test('网页换新的一张时，说得出滚到了哪里、动到了哪里，还在做的不抢键盘', () => {
  const load = prepare => {
    const [, script] = /^<!doctype html><script>([^]*)<\/script><p>$/.exec(prepare('<!doctype html><p>'));
    const heard = { scroll: [], message: [] }, sent = [], moved = [], focused = [];
    class HTMLElement { focus() { focused.push('元素'); } }
    const swing = { currentTime: 4200 }, fade = { currentTime: 900 }, drawing = { now: 4.2, getCurrentTime() { return this.now; }, setCurrentTime(t) { this.now = t; } };
    const page = { parent: { postMessage: data => sent.push(JSON.parse(JSON.stringify(data))) }, HTMLElement, SVGElement: class { focus() {} }, navigator: { userActivation: {}, vendor: '' },
      scrollX: 0, scrollY: 640, scrollTo: at => moved.push(JSON.parse(JSON.stringify(at))), focus: () => focused.push('窗口'), addEventListener: (name, fn) => { heard[name].push(fn); },
      requestAnimationFrame() {}, setTimeout() {}, setInterval() {}, performance: { now: () => 0 }, Date: { now: () => 5000 },
      document: { createElement: () => ({}), querySelectorAll: () => [drawing], getAnimations: () => [swing, fade, { currentTime: {}, 名字: '跟着滚动走的' }] } };
    page.window = page;
    vm.runInNewContext(script, page);
    const on = Object.fromEntries(Object.entries(heard).map(([name, fns]) => [name, event => fns.forEach(fn => fn(event))]));
    return { page, on, sent, moved, focused, swing, fade, drawing, HTMLElement };
  };
  const { page, on, sent, moved, focused, swing, fade, drawing, HTMLElement } = load(keepPage);
  on.scroll();
  assert.deepEqual(sent, [{ type:'starry:place', x:0, y:640 }]);
  let hidden = 0;
  const say = (data, source) => on.message({ data, source, stopImmediatePropagation() { hidden++; } });
  say(sent[0], {}); say({ type:'别的' }, page.parent); say(undefined, page.parent);
  assert.deepEqual([moved, hidden], [[], 0], '别的页面说了不算，不是给它的话原样放过');
  say(sent[0], page.parent);
  assert.deepEqual([moved, hidden, swing.currentTime], [[{ left:0, top:640, behavior:'instant' }], 1, 4200]);
  say({ type:'starry:place' }, page.parent);
  assert.deepEqual(sent.at(-1), { type:'starry:place', x:0, y:640, at:[4200, 4.2, 5000] }, '没说放到哪里就是在问');
  say({ type:'starry:place', x:0, y:0, at:[9000, 9, 4500] }, page.parent);
  assert.deepEqual([swing.currentTime, fade.currentTime, drawing.now], [9500, 9500, 9.5], '新的一张从旧的那一刻接着动，不从头来，话在路上走的半秒也算');
  new HTMLElement().focus(); page.focus();
  assert.deepEqual(focused, [], '学生还在输入框里打字');
  page.navigator.userActivation.hasBeenActive = true;
  new HTMLElement().focus(); page.focus();
  assert.deepEqual(focused, ['元素','窗口'], '点过它以后，里面的输入框照常能用');
  const finished = load(pointPage);
  finished.page.focus();
  assert.deepEqual(finished.focused, ['窗口'], '做好的作品照旧能自己接过键盘，游戏一打开就能玩');
});

test('网页封面走一会儿就停住，鼠标移上来从原处接着动', () => {
  // 封面脚本是整段塞进作品里的，用到外面的东西就会报错。这里只给它浏览器有的那几样
  const [, script] = /^<!doctype html><script>([^]*)<\/script><p>$/.exec(coverPage('<!doctype html><p>'));
  for (const [head, page] of [['\ufeff<!-- 小蓝写的 -->\n<!DOCTYPE html>', '<p>'], ['', '<p>"<!doctype html>"'], ['', '']]) {
    assert.equal(coverPage(head + page), head + `<script>${script}</script>` + page, '脚本要紧跟在 doctype 后面，没有 doctype 就放最前面');
  }
  let now = 0, queue = [];
  const on = {}, seen = [], none = () => [];
  const page = {
    parent: {}, performance: { now: () => now }, HTMLElement: class {}, SVGElement: class {}, CSSAnimation: class {},
    requestAnimationFrame: fn => queue.push(fn), setTimeout() {}, setInterval() {}, addEventListener: (name, fn) => { on[name] = fn; },
    document: { createElement: () => ({ remove() {} }), querySelectorAll: none, getAnimations: none, documentElement: { append() {} } },
  };
  page.window = page;
  vm.runInNewContext(script, page);
  const wait = ms => { for (const end = now + ms; now < end;) { now += 16; const due = queue; queue = []; for (const fn of due) fn(now); } };
  const say = (data, source = page.parent) => on.message({ data, source, stopImmediatePropagation() {} });
  page.requestAnimationFrame(function step(time) { seen.push(time); page.requestAnimationFrame(step); });
  on.load();
  wait(60000);
  const stopped = seen.length;
  assert.ok(stopped > 50 && stopped < 70, '大约走 0.9 秒，实际走了 ' + stopped + ' 帧');
  say('starry:cover-play', {});
  wait(160);
  assert.equal(seen.length, stopped, '作品里嵌的别的页面说了不算');
  say('starry:cover-play');
  wait(160);
  assert.ok(seen.length >= stopped + 9);
  assert.ok(seen.every((time, i) => !i || time - seen[i-1] < 40), '停住的一分钟算进了作品的时间，游戏会一下子冲出画面');
  say('starry:cover-hold');
  const again = seen.length;
  wait(1600);
  assert.ok(seen.length <= again + 1);
});

test('源码对比保留原始行号与空行，能够重建两份文件，限制最坏情况开销', () => {
  const diff = compareText('页头\r\n旧的\r\n页脚', '页头\n新的\n多一行\n页脚');
  assert.equal(diff.added,2);
  assert.equal(diff.removed,1);
  assert.deepEqual(diff.lines.map(l => [l.left,l.right]), [[1,1],[2,undefined],[undefined,2],[undefined,3],[3,4]]);
  for (const a of ['', 'x', 'x\n', 'x\ny\nx', '\n\n', '日\n月\n星']) {
    for (const b of ['x\nz', '\n', 'x\nx\ny\n', '日\n星\n月', '']) {
      const {lines} = compareText(a,b);
      assert.equal(lines.filter(l => l.type !== 'add').map(l => l.text).join('\n'),a);
      assert.equal(lines.filter(l => l.type !== 'remove').map(l => l.text).join('\n'),b);
    }
  }
  assert.equal(compareText('a\n'.repeat(1800), 'b\n'.repeat(1800)),null);
  assert.equal(compareText('a\n'.repeat(8000),''),null);
});

test('表格预览保留 BOM、中文、引号、换行和空白单元格的含义，限制渲染行列', () => {
  const values = tablePreview('\ufeff日期,备注\r\n1,"晴,多云"\r\n2,"说""好""\n再见"\r\n,\r\n', ',');
  assert.deepEqual(values.rows,[['日期','备注'],['1','晴,多云'],['2','说"好"\n再见'],['','']]);
  assert.equal(values.limited,false);
  assert.deepEqual(tablePreview('甲\t乙\n3\t=123','\t').rows, [['甲','乙'],['3','=123']]);
  const sample = tablePreview(('a,'.repeat(80)+'\n').repeat(300),',');
  assert.equal(sample.limited,true);
  assert.equal(sample.rows.length,201);
  assert.equal(sample.rows[0].length,25);
});
