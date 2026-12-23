import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_FILM_BOOKS, assembleScript } from '../src/lib/animation/books.ts';
import { newProject, withVersion } from '../src/lib/animation/project.ts';
import { FILM_CATALOG_KEY, keepUnsaved, listFilmCatalog, loadFilm, loadUnsaved, saveFilm } from '../src/lib/animation/storage.ts';
import { continueRoute, readProfileSnapshot } from '../src/store/profileStore.ts';

/** 片子存得住、找得回，个人中心看得到。浏览器的两种存储都用最小的替身。 */
let full = false;

/** 只做 storage.ts 用到的那几样：开库、建表、put / get / delete。 */
function fakeIndexedDb() {
  const rows = new Map();
  const later = (target, name) => queueMicrotask(() => target[name]?.());
  return {
    open() {
      const request = {};
      request.result = {
        objectStoreNames: { contains: () => true },
        close() {},
        transaction() {
          const transaction = {
            objectStore: () => ({
              put: (row) => (full ? fail() : ok(rows.set(row.id, structuredClone(row)) && row.id)),
              get: (id) => ok(structuredClone(rows.get(id))),
              delete: (id) => ok(void rows.delete(id)),
            }),
          };
          const ok = (result) => (later(transaction, 'oncomplete'), { result });
          const fail = () => ((transaction.error = new Error('QuotaExceededError')), later(transaction, 'onabort'), {});
          return transaction;
        },
      };
      later(request, 'onsuccess');
      return request;
    },
  };
}

beforeEach(() => {
  full = false;
  const items = new Map();
  globalThis.localStorage = { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, String(value)), removeItem: (key) => void items.delete(key) };
  globalThis.window = { localStorage: globalThis.localStorage };
  globalThis.indexedDB = fakeIndexedDb();
});

function film(book = SAMPLE_FILM_BOOKS[0], director = '喵喵') {
  const project = newProject(book, director);
  return withVersion(project, assembleScript(book, project.ideas));
}

test('存过的片子原样找得回，目录里最近存的在前', async () => {
  const [first, second] = [film(), film(SAMPLE_FILM_BOOKS[2])];
  await saveFilm(first, 'data:image/jpeg;base64,AAAA');
  await saveFilm(second);
  assert.deepEqual(await loadFilm(first.id), first);
  assert.deepEqual(listFilmCatalog().map((entry) => entry.id), [second.id, first.id]);
  await saveFilm(first);
  assert.deepEqual(listFilmCatalog().map((entry) => entry.id), [first.id, second.id], '再存一次是更新，不会多出一条');
  assert.equal(await loadFilm('没有这一部'), null);
});

test('没存成就说清楚，目录里也不留空条目', async () => {
  full = true;
  await assert.rejects(saveFilm(film()), /没有存上/);
  assert.deepEqual(listFilmCatalog(), []);
  await keepUnsaved(film());
  await assert.rejects(saveFilm(newProject(SAMPLE_FILM_BOOKS[0], '喵喵')), /先生成动画/);
});

test('拍到一半的片子记着，接着拍时编号不变，正式目录里没有它', async () => {
  const half = film();
  assert.equal(await loadUnsaved(), null);
  await keepUnsaved(half);
  assert.deepEqual(await loadUnsaved(), half);
  assert.deepEqual(listFilmCatalog(), []);
  await keepUnsaved(null);
  assert.equal(await loadUnsaved(), null);
});

test('目录坏了当作没有，不影响别的', () => {
  for (const bad of ['不是数据', '{}', '[1, null, {"lesson": 3}]']) {
    localStorage.setItem(FILM_CATALOG_KEY, bad);
    assert.deepEqual(listFilmCatalog(), []);
    assert.ok(readProfileSnapshot().cards.length > 0);
  }
});

test('个人中心：存过的动画自己一张卡，顶替第 3 课的示例草稿，第 1、2 课的卡不变', async () => {
  const before = readProfileSnapshot().cards;
  const saved = film();
  await saveFilm(saved, 'data:image/jpeg;base64,AAAA');
  const after = readProfileSnapshot().cards;
  const card = after.find((item) => item.filmId === saved.id);
  assert.deepEqual([card.id, card.chip, card.status, card.title, card.meta, card.picture], [saved.id, '第 3 课 · 造梦片场', 'saved', '终点线逃跑啦！', '第 1 版 · 动画 · 30 秒', 'data:image/jpeg;base64,AAAA']);
  assert.equal(before[0].title, '会飞的小蓝动画');
  assert.deepEqual(after.filter((item) => item !== card).map((item) => item.title), before.slice(1).map((item) => item.title));
  assert.equal(new Set(after.map((item) => item.id)).size, after.length, '编号不重复');
  assert.equal(continueRoute(3), '#lesson3-studio');
});
