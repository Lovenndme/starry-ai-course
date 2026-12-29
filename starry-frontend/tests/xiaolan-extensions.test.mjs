import test from 'node:test';
import assert from 'node:assert/strict';
import { extensionSwitches, isOn } from '../src/lib/xiaolanExtensions.ts';

const names = { figma: 'Figma', pdf: 'PDF', chrome: 'Chrome' };
/** 一个假网关：和真的一样，只动说到的那几个。 */
function setup({ selected = ['figma', 'pdf'], save } = {}) {
  const sent = [], told = [];
  const catalog = more => ({ selected: { deepseek: selected },
    items: Object.keys(names).map(id => ({ id, type: 'plugin', label: names[id], ...(id === 'chrome' && { blocked: '要单独登录。' }) })), ...more });
  const gateway = {
    sent, told,
    accept(moved, more) {
      selected = Object.keys(names).filter(id => moved[id] ?? selected.includes(id));
      return catalog(more);
    },
  };
  const box = extensionSwitches({
    read: async () => catalog(),
    save: async (_session, moved) => {
      sent.push(Object.fromEntries(moved));
      return save ? save(sent.at(-1), gateway) : gateway.accept(sent.at(-1));
    },
    tell: text => told.push(text),
  });
  return { box, gateway, on: id => isOn(box.get(), id) };
}
const later = () => { let done; const promise = new Promise(resolve => { done = resolve; }); return { promise, done }; };

test('开关当场就动，网关后到；等的这会儿又动的，合成下一次一起发', async () => {
  const gate = later();
  const { box, gateway, on } = setup({ save: async (moved, g) => { if (g.sent.length === 1) await gate.promise; return g.accept(moved); } });
  await box.load('s');
  const all = box.turn('s', ['figma'], false);
  assert.equal(on('figma'), false, '不等网关');
  void box.turn('s', ['pdf'], false);
  void box.turn('s', ['figma'], true);
  assert.deepEqual([on('figma'), on('pdf')], [true, false]);
  gate.done();
  await all;
  assert.deepEqual(gateway.sent, [{ figma: false }, { figma: true, pdf: false }], '第一次是当时的样子，后两下合成一次');
  assert.deepEqual([on('figma'), on('pdf'), box.get().moved.size], [true, false, 0]);
});

test('没打开的那一个自己弹回去，说清是哪个、为什么；别的照开', async () => {
  const { box, gateway, on } = setup({ selected: [], save: (moved, g) => g.accept({ ...moved, figma: false }, { failed: [{ id: 'figma', reason: '里面有疑似密钥。' }] }) });
  await box.load('s');
  await box.turn('s', ['figma', 'pdf'], true);
  assert.deepEqual([on('figma'), on('pdf')], [false, true]);
  assert.deepEqual(gateway.told, ['「Figma」没能打开。里面有疑似密钥。']);
});

test('只告诉网关自己拨了哪几个：另一个标签页刚关掉的，不会因为这边的旧清单又打开', async () => {
  const { box, gateway, on } = setup();
  await box.load('s');
  gateway.accept({ figma: false });
  assert.equal(on('figma'), true, '这边还不知道');
  await box.turn('s', ['pdf'], false);
  assert.deepEqual(gateway.sent, [{ pdf: false }]);
  assert.deepEqual([on('figma'), on('pdf'), gateway.told], [false, false, []]);
});

test('连不上时全部退回原样，只说一次；修好以后还能再开关', async () => {
  let down = true;
  const { box, gateway, on } = setup({ save: (moved, g) => { if (down) throw new Error('暂时连不上小蓝。'); return g.accept(moved); } });
  await box.load('s');
  await box.turn('s', ['figma', 'pdf'], false);
  assert.deepEqual([on('figma'), on('pdf'), gateway.told], [true, true, ['暂时连不上小蓝。']]);
  down = false;
  await box.turn('s', ['figma'], false);
  assert.deepEqual([on('figma'), on('pdf')], [false, true]);
});

test('正在存的时候读到的旧清单不算数，开关不会自己跳回去', async () => {
  const gate = later();
  const { box, on } = setup({ save: async (moved, g) => { await gate.promise; return g.accept(moved); } });
  await box.load('s');
  const all = box.turn('s', ['pdf'], false);
  await box.load('s');
  assert.equal(on('pdf'), false, '刚读到的清单里它还开着');
  gate.done();
  await all;
  assert.equal(on('pdf'), false);
});
