import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileSize, firstOf, versionName, versionTime, withAdded } from '../src/lib/xiaolanFiles.ts';

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');

test('换回来的那一版写明来自哪一版', () => {
  const versions = [{ name:'一' }, { name:'二' }, { name:'三', from:'一' }];
  assert.equal(versionName(versions, 2), '版本 3 · 最新（来自版本 1）');
  const later = [...versions, { name:'四', draft:true }];
  assert.deepEqual(later.map((_, i) => versionName(later, i)), ['版本 1','版本 2','版本 3（来自版本 1）','版本 4 · 草稿']);
  assert.equal(versionName([{ name:'三', from:'不见了' }], 0), '版本 1 · 最新', '找不到来处就不写');
});

test('版本的时间：今天只写几点，以前的带上日期，不知道就不写', () => {
  const at = (day, hour, minute) => new Date(2026, 11, day, hour, minute).getTime();
  const messages = [{ media:[{ name:'旧' }], startedAt:at(24, 14, 10), durationMs:600000 },
    { media:[{ name:'新' }], startedAt:at(29, 9, 5) }, { media:[{ name:'不知道' }] }];
  const time = file => versionTime(messages, file, new Date(2026, 11, 29, 20, 0));
  assert.deepEqual(['旧','新','不知道'].map(name => time({ name })), ['12/24 14:20','09:05','']);
  assert.equal(time({ name:'旧', at:at(29, 18, 30) }), '18:30', '换回来的按换的那一刻算');
  assert.equal(time({ name:'新', live:true }), '');
});

test('同一版退回两次，中间又聊过一轮，不多出一张卡片', () => {
  const back = { name:'三', from:'一' }, messages = [{ id:'a', media:[{ name:'一' }, back] }, { id:'b', media:[] }];
  assert.deepEqual(withAdded(messages, [back]), messages, '网关回的是已经有的那一版，它在前一条回复上');
  assert.deepEqual(withAdded(messages, [back, { name:'四', from:'二' }]).map(m => m.media.map(f => f.name)), [['一','三'],['四']]);
});

test('文件大小的数字和单位不拆成两行', () => {
  assert.deepEqual([0, 512, 62157, 3 * 1048576].map(size => fileSize(size)), ['','512\u00a0B','60.7\u00a0KB','3.0\u00a0MB']);
});

test('换版本不闪：预览不关掉重开，内容一样的版本用同一页', () => {
  const versions = [{ name:'一' }, { name:'二' }, { name:'三', from:'一' }, { name:'四', from:'三' }];
  assert.deepEqual(versions.map(file => firstOf(versions, file).name), ['一','二','一','一']);
  const lost = { name:'五', from:'不见了' };
  assert.equal(firstOf([...versions, lost], lost), lost);
  const [, key, file] = /<Viewer key=\{([^}]*)\} file=\{([^}]*)\}/.exec(read('components/XiaolanInspector.tsx'));
  assert.doesNotMatch(key, /file\b/, 'key 跟着版本变，预览就会先空一下再出来');
  assert.equal(file, 'firstOf(allVersions, file)');
});

test('刚换过去就换回来，看到的是选中的那一版', t => {
  t.mock.timers.enable({ apis:['setTimeout'] });
  // 只够跑这一个 hook 的 React：状态一变就重画，画完再跑 effect
  const slots = [];
  let at, after, src, now;
  const draw = () => { at = 0; after = []; now = useSwap(src, 120); after.forEach(run => run()); };
  const useRef = current => slots[at++] ??= { current };
  const useState = value => { const slot = slots[at++] ??= { value }; return [slot.value, next => { slot.value = next; draw(); }]; };
  const useEffect = (run, deps) => {
    const slot = slots[at++] ??= {};
    if (slot.deps?.every((d, i) => d === deps[i])) return;
    slot.deps = deps;
    after.push(() => { slot.undo?.(); slot.undo = run(); });
  };
  const [code] = /function useSwap\([^]*?\n\}\n/.exec(read('components/XiaolanTransitions.tsx').replaceAll('\r\n', '\n'));
  const useSwap = Function('useRef', 'useState', 'useEffect', 'window', stripTypeScriptTypes(code) + 'return useSwap;')(useRef, useState, useEffect, globalThis);
  const show = next => { src = next; draw(); };
  show('一'); now.loaded('一');
  show('二'); now.loaded('二'); t.mock.timers.tick(120);
  assert.deepEqual([now.shown, now.layers], ['二', ['一','二']], '新的淡进来时，旧的还垫在下面');
  show('一');
  assert.deepEqual([now.shown, now.layers], ['一', ['一','二']], '小窗在页面里挪了位置会重新加载，所以先后不变');
  t.mock.timers.tick(240);
  assert.deepEqual([now.shown, now.layers], ['一', ['一']]);
  assert.match(read('components/XiaolanLivePage.tsx'), /inert=\{!!shown && layers\.indexOf\(layer\) > layers\.indexOf\(shown\)\}/, '压在选中那一版上面的都看不见');
});

test('有一版打不开，不影响看别的版本', () => {
  const panel = read('components/XiaolanInspector.tsx');
  assert.match(panel, /const fail = \(text: string\) => \{ setError\(text\); setBlob\(''\); setSource\(undefined\); \};/);
  assert.doesNotMatch(panel, /setError\('[^']/, '所有版本共用一个预览。说打不开时用 fail()，把那一版留下的东西一起清掉');
});

test('退回时先锁上再发，连点两下只发一次，期间也发不出消息', () => {
  const [body] = /async function restore\([^]*?\n  \}/.exec(read('lib/useXiaolan.ts'));
  const steps = ['if (locked.current || ','locked.current = true;','await restoreVersion('].map(step => body.indexOf(step));
  assert.deepEqual(steps, [...steps].sort((a, b) => a - b));
  assert.ok(steps[0] > 0, '少了一步：' + steps);
});

test('版本菜单和别的菜单一个样子，不用系统自带的下拉框', () => {
  for (const name of ['XiaolanInspector','XiaolanVersions']) assert.doesNotMatch(read('components/' + name + '.tsx'), /<select\b/);
});
