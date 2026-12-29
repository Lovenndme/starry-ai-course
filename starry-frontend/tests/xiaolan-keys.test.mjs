import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const on = async platform => {
  Object.defineProperty(globalThis, 'navigator', { value: { platform }, configurable: true });
  return import('../src/lib/xiaolanKeys.ts?' + platform);
};

test('快捷键的写法和按法跟着系统走', async () => {
  const windows = await on('Win32'), mac = await on('MacIntel');
  assert.equal(windows.shortcut('Ctrl+K', '⌘K'), 'Ctrl+K');
  assert.equal(mac.shortcut('Ctrl+K', '⌘K'), '⌘K');
  const ctrl = { ctrlKey: true, metaKey: false }, command = { ctrlKey: false, metaKey: true };
  assert.deepEqual([windows.commandKey(ctrl), windows.commandKey(command)], [true, false]);
  // macOS 上 Ctrl+K 是删到行尾，正在打字时不能抢走
  assert.deepEqual([mac.commandKey(ctrl), mac.commandKey(command)], [false, true]);
});

test('界面上写着的快捷键都分两套系统', () => {
  const files = [...readdirSync(new URL('../src/components/', import.meta.url)).filter(name => /Xiaolan.*\.tsx$/.test(name)).map(name => 'components/' + name),
    'pages/XiaolanHomeChat.tsx'];
  for (const file of files) readFileSync(new URL('../src/' + file, import.meta.url), 'utf8').split('\n').forEach((line, i) => {
    if (/^\s*(\/\/|\/?\*)/.test(line)) return;
    assert.ok(!/Ctrl/.test(line) || /shortcut\('Ctrl/.test(line), `${file}:${i + 1} 直接写了 Ctrl，macOS 上会写错。改成 shortcut('Ctrl+B', '⌘B') 这样`);
  });
});
