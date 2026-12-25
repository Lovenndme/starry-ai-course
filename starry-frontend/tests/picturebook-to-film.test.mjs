/**
 * 第 2 课接第 3 课：绘本做好后点「拍成动画」，片场打开的就是这一本。
 *
 * 运行：node --test starry-frontend/tests/picturebook-to-film.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const source = (name) => fs.readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');

/** App.tsx 整份要在浏览器里才跑得起来，这里只取出认地址的那一段。 */
function loadNormalizeHash() {
  const app = source('App.tsx');
  const start = app.indexOf('const CLASSROOM_HASHES');
  const end = app.indexOf('function decodeBase64Utf8');
  assert.ok(start > 0 && end > start, 'App.tsx 里找不到认地址的那一段');
  return new Function(`${stripTypeScriptTypes(app.slice(start, end))}\nreturn normalizeHash;`)();
}

test('片场的地址：?draft= 是第 2 课的绘本，?film= 是存过的动画，两样不混', () => {
  const normalizeHash = loadNormalizeHash();
  const open = (address) => {
    const { kind, hash, draftId, filmId } = normalizeHash(address);
    assert.deepEqual([kind, hash], ['lesson3-studio', '#lesson3-studio'], address);
    return { draftId, filmId };
  };
  const none = { draftId: undefined, filmId: undefined };
  assert.deepEqual(open('#lesson3-studio'), none);
  assert.deepEqual(open('#12'), none);
  assert.deepEqual(open('#lesson3-studio?draft='), none);
  assert.deepEqual(open('#lesson3-studio?draft=%20'), none);
  assert.deepEqual(open('#lesson3-studio?draft=pb_1'), { draftId: 'pb_1', filmId: undefined });
  assert.deepEqual(open('#lesson3-studio?film=film_1'), { draftId: undefined, filmId: 'film_1' });
  assert.deepEqual(open('#lesson3-studio?film=film_1&draft=pb_1'), { draftId: 'pb_1', filmId: 'film_1' });

  const odd = 'pb_小龙 1&2?x=3';
  assert.equal(open(`#lesson3-studio?draft=${encodeURIComponent(odd)}`).draftId, odd);
});

test('第 2 课的地址还是照旧认绘本，别的页面不受影响', () => {
  const normalizeHash = loadNormalizeHash();
  assert.deepEqual(normalizeHash('#lesson2-studio?draft=pb_1'), { kind: 'lesson2-studio', hash: '#lesson2-studio', draftId: 'pb_1' });
  assert.equal(normalizeHash('#lesson2-studio').draftId, undefined);
  assert.deepEqual(normalizeHash('#lesson3?draft=pb_1'), { kind: 'lesson3-detail', hash: '#lesson3' });
  assert.deepEqual(normalizeHash(''), { kind: 'identity', hash: '#1' });
});

test('创作台和个人中心都有「拍成动画」，没存的书先存好再去', () => {
  const studio = source('pages/PicturebookStudioPage.tsx');
  const film = /const handleFilm = async \(\) => \{[\s\S]*?\n {2}\};/.exec(studio)?.[0] ?? '';
  const save = film.indexOf('await saveDraft(draft)');
  const leave = film.indexOf('window.location.hash = `#lesson3-studio');
  assert.ok(save > 0 && leave > save, '要先保存，再去片场');
  assert.ok(film.includes('?draft=${encodeURIComponent(draft.id)}'));
  // 「保存作品」还在最右边，也还是工具栏里唯一的主按钮
  const bar = studio.slice(studio.indexOf('className="pb-toolbar-actions"'), studio.indexOf('className="pb-artboard"'));
  assert.ok(bar.indexOf('拍成动画') > 0 && bar.indexOf('拍成动画') < bar.indexOf('保存作品'));
  assert.equal(bar.match(/v2-primary/g)?.length, 1);

  // 在聊天框里说出来也一样；改书的话、不想拍的话都不算
  const said = new Function(`return ${/const FILM_REQUEST_RE =\s+(\/.+\/);/.exec(studio)[1]}`)();
  for (const text of ['拍成动画', '去拍动画', '我想拍动画', '好，拍成动画吧！', '把这本书拍成动画', '帮我把我的绘本变成动画片', '我们把它做成动画吧', '可以拍成动画吗？', '能不能把这本书拍成动画呀？', '我可不可以拍动画']) assert.match(text, said);
  for (const text of ['先不拍动画', '不要拍成动画', '怎么拍成动画？', '能不能先不拍动画？', '把第3页改成小龙在拍动画', '书名改成《拍动画》', '小龙说：我想拍动画', '重画第3页']) assert.doesNotMatch(text, said);

  const profile = source('pages/ProfilePage.tsx');
  assert.ok(profile.includes('拍成动画'));
  assert.ok(profile.includes('#lesson3-studio?draft=${encodeURIComponent('));
  assert.match(source('App.tsx'), /<AnimationStudioPage\s+initialFilmId=\{active\.filmId\}\s+initialDraftId=\{active\.draftId\}/);
});
