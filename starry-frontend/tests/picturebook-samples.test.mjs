// 运行：node --test tests/picturebook-samples.test.mjs
// 覆盖：8 本样书静态资产封存校验、目录数据与 URL、按需读取与失败重试、隔离外壳（含无 <head> 的 dino）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.join(HERE, '..');
const PUBLIC_ROOT = path.join(PKG, 'public');
const PICTUREBOOK_ROOT = path.join(PUBLIC_ROOT, 'picturebook');

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const countMatches = (text, reOrString) =>
  typeof reOrString === 'string'
    ? text.split(reOrString).length - 1
    : (text.match(reOrString) ?? []).length;

const EXPECTED_BOOKS = [
  {
    id: 'dino',
    title: '恐龙的冰淇淋店',
    styleId: 'ST-P01',
    styleName: '温暖手绘童话风',
    templateBytes: 5_466_398,
    templateSha256: 'ba79e6ba346c94e607b6c7ffa52bec6ffd294fa011170631c954e26ac36b802c',
    coverBytes: 158_378,
    coverSha256: 'd9d66a30f0b2d422cced3fce9e516a7d67314e29c8b431ec18eedef7cda3a695',
    hasHead: false,
  },
  {
    id: 'color',
    title: '偷吃颜色的小怪兽',
    styleId: 'ST-P01',
    styleName: '温暖手绘童话风',
    templateBytes: 6_874_498,
    templateSha256: '00b8a034e2d070e720b6f3a93cdc802a9bad9796b517f56c262ccc32783a2266',
    coverBytes: 206_746,
    coverSha256: '53a3ba89c82723fcf28307760555a23c1a6040cd2a4b1c93db6142f0e755cf1f',
    hasHead: true,
  },
  {
    id: 'race',
    title: '终点线逃跑啦！',
    styleId: 'ST-P06',
    styleName: '清新几何版画风',
    templateBytes: 3_560_867,
    templateSha256: 'f1829f56649b7fe8f6b4e3a2f6e29cff29a87e889c4bd4545f7b7980591f4cf3',
    coverBytes: 101_624,
    coverSha256: 'e65a280b8087658b6c7cb24c26660d85368f671b590d6273e42244bdc8b80b8b',
    hasHead: true,
  },
  {
    id: 'sun',
    title: '太阳今天不上班',
    styleId: 'ST-P06',
    styleName: '清新几何版画风',
    templateBytes: 4_869_602,
    templateSha256: '1267bae0624c47345d5458f79d38bb66ef3186978061f8863f41db210079f272',
    coverBytes: 67_708,
    coverSha256: '1fee66dc77ffbc2aa0a58040dc39cdfc7133eaf128214f13ae0df421ee27f7cb',
    hasHead: true,
  },
  {
    id: 'wind',
    title: '风从图书馆逃跑了',
    styleId: 'ST-P07',
    styleName: '精品立体剪纸风',
    templateBytes: 6_481_141,
    templateSha256: '825f0dcf76c72fa6e7d5e0146b0659a65d85fd7cd6a4adfd4bd1a4d8c1e2129f',
    coverBytes: 154_004,
    coverSha256: 'dc717c2e036e60261f942eaf8cd89308811554fcc7641ba894df16d1be38f0f9',
    hasHead: true,
  },
  {
    id: 'alien',
    title: '全宇宙最失败的外星间谍',
    styleId: 'ST-P07',
    styleName: '精品立体剪纸风',
    templateBytes: 8_475_184,
    templateSha256: '19fbfd1401ee815e62164a38dce5267cb11a020574dae7bb6a769ad99a638fbe',
    coverBytes: 125_908,
    coverSha256: 'c3a10841888b003404ec9a7c533a8569792230d60dedf7070ad2a962f3834399',
    hasHead: true,
  },
  {
    id: 'court',
    title: '我被猫告上法庭了！',
    styleId: 'ST-P05',
    styleName: '精品风格化3D动画电影风',
    templateBytes: 6_411_731,
    templateSha256: '50cdde851bfb9537bad6d39ffd69fc7740b787b5c42365cab35edf8551c43b18',
    coverBytes: 123_104,
    coverSha256: 'd8e9b38c0dccfa565dcdedcf4f3a3628489aab027ffafd7e17634d96f8dba30e',
    hasHead: true,
  },
  {
    id: 'idiom',
    title: '成语成真啦！',
    styleId: 'ST-P05',
    styleName: '精品风格化3D动画电影风',
    templateBytes: 5_112_279,
    templateSha256: '911899fec06d9f40801bfcce13f4f220f7a8ee6f342a4c73c29fb0cad0185093',
    coverBytes: 122_120,
    coverSha256: '04f2bd4b7b1f703608202f161f63b78ba244827d83ab1197c724f93354425518',
    hasHead: true,
  },
];

const EXPECTED_STYLE_NAMES = {
  'ST-P01': '温暖手绘童话风',
  'ST-P06': '清新几何版画风',
  'ST-P07': '精品立体剪纸风',
  'ST-P05': '精品风格化3D动画电影风',
};

const EXPECTED_CSP =
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\';script-src \'unsafe-inline\' \'unsafe-eval\' blob:;style-src \'unsafe-inline\';img-src data: blob:;font-src data:;media-src data: blob:;connect-src \'none\';worker-src blob:;base-uri \'none\';form-action \'none\'">';
const EXPECTED_SHIM =
  '<script>(function(){function mem(){let s=Object.create(null);return {getItem:k=>Object.prototype.hasOwnProperty.call(s,k)?s[k]:null,setItem:(k,v)=>{s[k]=String(v)},removeItem:k=>{delete s[k]},clear:()=>{s=Object.create(null)},key:i=>Object.keys(s)[i]??null,get length(){return Object.keys(s).length}}}for(const k of [\'localStorage\',\'sessionStorage\']){try{Object.defineProperty(window,k,{value:mem(),configurable:true})}catch(e){}}})();<\/script>';
const ISOLATION_TAG = EXPECTED_CSP + EXPECTED_SHIM;

const rawPath = (id, filename) => path.join(PICTUREBOOK_ROOT, id, filename);

// 验证模块导入阶段不发起任何网络请求。
let importFetchCalls = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = (...args) => {
  importFetchCalls += 1;
  return Promise.reject(new Error(`unexpected fetch during import: ${String(args[0])}`));
};
let samplesModule;
try {
  samplesModule = await import('../src/lib/picturebook/samples.ts');
} finally {
  globalThis.fetch = originalFetch;
}

const { picturebookSamples, loadPicturebookSample, isolatePicturebookHtml } = samplesModule;

test('模块导入不触发网络读取，且仅导出所需 API', () => {
  assert.equal(importFetchCalls, 0);
  assert.equal(typeof loadPicturebookSample, 'function');
  assert.equal(typeof isolatePicturebookHtml, 'function');
  assert.ok(Array.isArray(picturebookSamples));
});

test('8 本样书静态资产与封存清单逐字节一致', () => {
  const dirs = readdirSync(PICTUREBOOK_ROOT).sort();
  assert.deepEqual(dirs, EXPECTED_BOOKS.map((b) => b.id).sort());

  let totalTemplateBytes = 0;
  let totalCoverBytes = 0;
  for (const expected of EXPECTED_BOOKS) {
    const dir = path.join(PICTUREBOOK_ROOT, expected.id);
    assert.deepEqual(readdirSync(dir).sort(), ['cover.webp', 'template.html']);

    const templateBuf = readFileSync(path.join(dir, 'template.html'));
    assert.equal(templateBuf.length, expected.templateBytes, `${expected.id} template bytes`);
    assert.equal(sha256(templateBuf), expected.templateSha256, `${expected.id} template sha256`);
    totalTemplateBytes += templateBuf.length;

    const coverBuf = readFileSync(path.join(dir, 'cover.webp'));
    assert.equal(coverBuf.length, expected.coverBytes, `${expected.id} cover bytes`);
    assert.equal(sha256(coverBuf), expected.coverSha256, `${expected.id} cover sha256`);
    assert.equal(coverBuf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(coverBuf.subarray(8, 12).toString('ascii'), 'WEBP');
    totalCoverBytes += coverBuf.length;

    const raw = templateBuf.toString('utf8');
    assert.ok(Buffer.from(raw, 'utf8').equals(templateBuf), `${expected.id} UTF-8 round trip`);
    assert.equal(countMatches(raw, /https?:\/\//g), 0, `${expected.id} no external URLs`);
    assert.equal(countMatches(raw, /<link\b/gi), 0, `${expected.id} no link tags`);
    assert.equal(countMatches(raw, /<head\b/gi), expected.hasHead ? 1 : 0, `${expected.id} head count`);
    assert.equal(countMatches(raw, EXPECTED_CSP), 0);
    assert.equal(countMatches(raw, EXPECTED_SHIM), 0);
  }
  assert.equal(totalTemplateBytes, 47_251_700);
  assert.equal(totalCoverBytes, 1_059_592);
});

test('picturebookSamples 元数据、分组、只读与 URL 解析正确', () => {
  assert.equal(Object.isFrozen(picturebookSamples), true);
  assert.equal(picturebookSamples.length, 8);
  assert.deepEqual(
    picturebookSamples.map((s) => s.id),
    EXPECTED_BOOKS.map((b) => b.id),
  );

  const styleCounts = new Map();
  for (let i = 0; i < EXPECTED_BOOKS.length; i++) {
    const expected = EXPECTED_BOOKS[i];
    const sample = picturebookSamples[i];
    assert.equal(sample.id, expected.id);
    assert.equal(sample.title, expected.title);
    assert.equal(sample.styleId, expected.styleId);
    assert.equal(sample.styleName, expected.styleName);
    assert.equal(EXPECTED_STYLE_NAMES[sample.styleId], sample.styleName);
    assert.equal(Object.isFrozen(sample), true);
    assert.deepEqual(Object.keys(sample).sort(), [
      'coverUrl',
      'htmlUrl',
      'id',
      'styleId',
      'styleName',
      'title',
    ]);
    styleCounts.set(sample.styleId, (styleCounts.get(sample.styleId) ?? 0) + 1);

    assert.equal(sample.coverUrl, `./picturebook/${expected.id}/cover.webp`);
    assert.equal(sample.htmlUrl, `./picturebook/${expected.id}/template.html`);

    // 相对 URL：部署在子路径或本地 file:// 均解析到对应静态文件。
    assert.equal(
      new URL(sample.coverUrl, 'https://school.example/app/').href,
      `https://school.example/app/picturebook/${expected.id}/cover.webp`,
    );
    assert.equal(
      new URL(sample.htmlUrl, 'https://school.example/app/').href,
      `https://school.example/app/picturebook/${expected.id}/template.html`,
    );
    assert.equal(
      new URL(sample.coverUrl, 'file:///tmp/starry-demo/starry/index.html').href,
      `file:///tmp/starry-demo/starry/picturebook/${expected.id}/cover.webp`,
    );
    assert.equal(
      new URL(sample.htmlUrl, 'file:///tmp/starry-demo/starry/index.html').href,
      `file:///tmp/starry-demo/starry/picturebook/${expected.id}/template.html`,
    );

    // URL 指向真实存在的静态资产。
    assert.ok(existsSync(path.join(PUBLIC_ROOT, 'picturebook', expected.id, 'cover.webp')));
    assert.ok(existsSync(path.join(PUBLIC_ROOT, 'picturebook', expected.id, 'template.html')));
  }
  assert.equal(styleCounts.size, 4);
  for (const styleId of Object.keys(EXPECTED_STYLE_NAMES)) {
    assert.equal(styleCounts.get(styleId), 2, `${styleId} should have 2 books`);
  }
});

test('loadPicturebookSample 拒绝非法 id 且不触发 fetch', async () => {
  const calls = [];
  const savedFetch = globalThis.fetch;
  globalThis.fetch = (...args) => {
    calls.push(args);
    return Promise.resolve({ ok: true, status: 200, text: async () => 'should-not-load' });
  };
  try {
    const badIds = [
      undefined,
      null,
      123,
      {},
      [],
      '',
      '   ',
      'unknown',
      'DINO',
      ' dino ',
      '../dino',
      'dino/../color',
      'dino/template.html',
      'ST-P01',
    ];
    for (const id of badIds) {
      await assert.rejects(loadPicturebookSample(id), (err) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message, '未知的绘本样书');
        return true;
      });
    }
    assert.equal(calls.length, 0);
  } finally {
    globalThis.fetch = savedFetch;
  }
});

test('loadPicturebookSample 按需读取单本原始 HTML、缓存成功结果且不改写原文', async () => {
  const expectedRawBuf = readFileSync(rawPath('dino', 'template.html'));
  const expectedRaw = expectedRawBuf.toString('utf8');
  const calls = [];
  const savedFetch = globalThis.fetch;
  globalThis.fetch = (url) => {
    calls.push(url);
    return Promise.resolve({
      ok: true,
      status: 200,
      text: async () => expectedRaw,
    });
  };
  try {
    const first = await loadPicturebookSample('dino');
    assert.equal(first, expectedRaw);
    assert.ok(!first.includes(EXPECTED_CSP));
    assert.ok(!first.includes(EXPECTED_SHIM));
    assert.equal(sha256(Buffer.from(first, 'utf8')), EXPECTED_BOOKS[0].templateSha256);
    assert.deepEqual(calls, ['./picturebook/dino/template.html']);

    // 成功后复用内存结果，不重复请求。
    const second = await loadPicturebookSample('dino');
    assert.equal(second, expectedRaw);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = savedFetch;
  }
});

test('loadPicturebookSample 并发请求同一本时只读取一次', async () => {
  const raw = '<!doctype html><html><head></head><body>race</body></html>';
  let resolveFetch;
  const calls = [];
  const savedFetch = globalThis.fetch;
  globalThis.fetch = (url) => {
    calls.push(url);
    return new Promise((resolve) => {
      resolveFetch = () => resolve({ ok: true, status: 200, text: async () => raw });
    });
  };
  try {
    const a = loadPicturebookSample('race');
    const b = loadPicturebookSample('race');
    assert.equal(calls.length, 1);
    assert.equal(calls[0], './picturebook/race/template.html');
    resolveFetch();
    const [ra, rb] = await Promise.all([a, b]);
    assert.equal(ra, raw);
    assert.equal(rb, raw);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = savedFetch;
  }
});

test('loadPicturebookSample 失败不缓存，可重试成功', async () => {
  const raw = readFileSync(rawPath('sun', 'template.html'), 'utf8');
  let call = 0;
  const savedFetch = globalThis.fetch;
  globalThis.fetch = () => {
    call += 1;
    if (call === 1) {
      return Promise.reject(new TypeError('network down'));
    }
    if (call === 2) {
      return Promise.resolve({ ok: false, status: 503, text: async () => 'unavailable' });
    }
    if (call === 3) {
      return Promise.resolve({
        ok: true,
        status: 200,
        text: async () => {
          throw new Error('stream interrupted');
        },
      });
    }
    return Promise.resolve({ ok: true, status: 200, text: async () => raw });
  };
  try {
    for (let attempt = 1; attempt <= 3; attempt++) {
      await assert.rejects(loadPicturebookSample('sun'), (err) => {
        assert.ok(err instanceof Error);
        assert.equal(err.message, '绘本样书加载失败，请稍后重试');
        assert.ok(!err.message.includes('http'));
        assert.ok(!err.message.includes('picturebook'));
        return true;
      });
      assert.equal(call, attempt);
    }

    const html = await loadPicturebookSample('sun');
    assert.equal(call, 4);
    assert.equal(html, raw);
    assert.equal(sha256(Buffer.from(html, 'utf8')), EXPECTED_BOOKS[3].templateSha256);
  } finally {
    globalThis.fetch = savedFetch;
  }
});

test('loadPicturebookSample 在无 fetch 环境安全失败', async () => {
  const savedFetch = globalThis.fetch;
  globalThis.fetch = undefined;
  try {
    await assert.rejects(loadPicturebookSample('wind'), {
      name: 'Error',
      message: '绘本样书加载失败，请稍后重试',
    });
  } finally {
    globalThis.fetch = savedFetch;
  }
});

test('隔离外壳常量与拆解包版本逐字一致', () => {
  assert.equal(EXPECTED_CSP.length, 273);
  assert.equal(
    sha256(EXPECTED_CSP),
    'd9c66e379c21fb560f4ebce95f5073cc0490db3bc05b8461f482d6f2555cdf22',
  );
  assert.equal(EXPECTED_SHIM.length, 444);
  assert.equal(
    sha256(EXPECTED_SHIM),
    '1325981d9d9f7d9b2e0183fcbce31c9c4007b651d678e600139277927eee811e',
  );

  // 无 <head> 的 dino：CSP 与 shim 顺位在 <html> 之后、<meta charset> 之前，且只新增一个合法 <head>。
  const raw =
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
    '<title>恐龙的冰淇淋店</title><style>body{color:red}</style>' +
    '<body><p>正文</p></body></html>';
  const out = isolatePicturebookHtml(raw);
  assert.equal(
    out,
    '<!doctype html><html lang="zh-CN"><head>' +
      ISOLATION_TAG +
      '<meta charset="utf-8"><title>恐龙的冰淇淋店</title><style>body{color:red}</style></head><body><p>正文</p></body></html>',
  );
  assert.equal(countMatches(out, /<head\b/gi), 1);
  assert.equal(countMatches(out, /<\/head>/gi), 1);
  assert.equal(countMatches(out, EXPECTED_CSP), 1);
  assert.equal(countMatches(out, EXPECTED_SHIM), 1);
  assert.equal(out.replace('<head>' + ISOLATION_TAG, '').replace('</head><body>', '<body>'), raw);
});

test('隔离外壳兼容有 <head>、无 <body>、无 <html>、空值及外链样式剥离', () => {
  const withHead =
    '<!doctype html><html><head lang="zh-CN"><title>T</title>' +
    '<link rel="stylesheet" href="https://evil.example/a.css">' +
    '<link rel="stylesheet" href=\'http://evil.example/b.css\'>' +
    '<link rel="stylesheet" href="local.css"></head><body><p>ok</p></body></html>';
  const withHeadOut = isolatePicturebookHtml(withHead);
  assert.equal(
    withHeadOut,
    withHead
      .replace(/<link\b[^>]*href=["']https?:\/\/[^>]*>/gi, '')
      .replace(/<head\b[^>]*>/i, (m) => m + ISOLATION_TAG),
  );
  assert.ok(withHeadOut.includes('<link rel="stylesheet" href="local.css">'));
  assert.ok(!withHeadOut.includes('https://evil.example'));
  assert.ok(!withHeadOut.includes('http://evil.example'));

  const noBody = '<!doctype html><html><meta charset="utf-8"><p>x</p>';
  assert.equal(
    isolatePicturebookHtml(noBody),
    '<!doctype html><html><head>' + ISOLATION_TAG + '</head><meta charset="utf-8"><p>x</p>',
  );

  assert.equal(
    isolatePicturebookHtml('<!DOCTYPE html><title>x</title><p>hi</p>'),
    '<!DOCTYPE html><head>' + ISOLATION_TAG + '</head><title>x</title><p>hi</p>',
  );
  assert.equal(
    isolatePicturebookHtml('<title>no doctype</title>'),
    '<title>no doctype</title>',
  );
  assert.equal(isolatePicturebookHtml(''), '');
  assert.equal(isolatePicturebookHtml(/** @type {any} */ (null)), '');
  assert.equal(isolatePicturebookHtml(/** @type {any} */ (undefined)), '');
  assert.equal(isolatePicturebookHtml(/** @type {any} */ (123)), '');

  // 纯函数：调用前后入参不变；重复调用仅是新字符串，不影响原始字符串。
  const original = '<!doctype html><html><head></head><body><script>1+1</script></body></html>';
  const snapshot = original;
  const isolated = isolatePicturebookHtml(original);
  assert.notEqual(isolated, original);
  assert.equal(original, snapshot);
  assert.ok(original.includes('<head></head>'));
  assert.equal(countMatches(original, EXPECTED_CSP), 0);
});

test('隔离外壳对 8 本原书逐本匹配拆解包规则且不破坏原文件', () => {
  for (const expected of EXPECTED_BOOKS) {
    const templatePath = rawPath(expected.id, 'template.html');
    const rawBuf = readFileSync(templatePath);
    assert.equal(sha256(rawBuf), expected.templateSha256, `${expected.id} raw file unchanged`);
    const raw = rawBuf.toString('utf8');
    const out = isolatePicturebookHtml(raw);

    const expectedOut = expected.hasHead
      ? raw.replace(/<head\b[^>]*>/i, (m) => m + ISOLATION_TAG)
      : raw
          .replace(/<html\b[^>]*>/i, (m) => `${m}<head>${ISOLATION_TAG}`)
          .replace(/<body\b[^>]*>/i, (m) => `</head>${m}`);
    assert.equal(out, expectedOut, `${expected.id} isolation output`);
    assert.equal(
      out.length,
      raw.length + ISOLATION_TAG.length + (expected.hasHead ? 0 : '<head></head>'.length),
      `${expected.id} injected length`,
    );
    assert.equal(countMatches(out, /<head\b/gi), 1, `${expected.id} single head`);
    assert.equal(countMatches(out, /<\/head>/gi), 1, `${expected.id} single close head`);
    assert.equal(countMatches(out, EXPECTED_CSP), 1, `${expected.id} one CSP`);
    assert.equal(countMatches(out, EXPECTED_SHIM), 1, `${expected.id} one shim`);
    assert.equal(countMatches(out, /https?:\/\//g), 0, `${expected.id} no external URLs`);
    assert.equal(countMatches(out, /data:image\//g), countMatches(raw, /data:image\//g));
    assert.equal(countMatches(out, /data:font\//g), countMatches(raw, /data:font\//g));

    if (expected.id === 'dino') {
      assert.ok(out.startsWith('<!doctype html><html lang="zh-CN"><head>' + ISOLATION_TAG));
      assert.ok(
        out.indexOf('<meta charset="utf-8">') >
          out.indexOf(EXPECTED_SHIM),
      );
      assert.ok(out.includes('<body'));
    } else {
      assert.ok(out.startsWith('<!doctype html>'));
    }

    // 原始 HTML 未包含隔离注入，下载/新页打开应继续使用原始文本。
    assert.ok(!raw.includes(EXPECTED_CSP), `${expected.id} raw lacks CSP`);
    assert.ok(!raw.includes(EXPECTED_SHIM), `${expected.id} raw lacks shim`);
    assert.equal(
      sha256(readFileSync(templatePath)),
      expected.templateSha256,
      `${expected.id} disk file untouched`,
    );
  }
});
