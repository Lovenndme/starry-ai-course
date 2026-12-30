import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToReadableStream } from 'react-dom/server';
import { createServer } from 'vite';

let vite, XiaolanReply;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
    server: { middlewareMode: true, ws: false, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' },
    define: { 'location.hostname': '"localhost"' },
  });
  ({ XiaolanReply } = await vite.ssrLoadModule('/src/components/XiaolanReply.tsx'));
});
after(() => vite?.close());

async function render(text) {
  const stream = await renderToReadableStream(createElement(XiaolanReply, { text, files: [], open() {} }));
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll('<!-- -->', '');
}
const formulas = html => Array.from(html.matchAll(/<annotation encoding="application\/x-tex">([^<]*)<\/annotation>/g), match => match[1]);
const attention = String.raw`\text{Attention}(Q,K,V)=\text{softmax}\left(\frac{QK^T}{\sqrt{d_k}}\right)V`;

test('小蓝历史回复里的单行双美元公式完整排版，保留分数、根号和上下标', async () => {
  const html = await render('归一化：\n\n$$' + attention + '$$\n\n下一段');
  assert.deepEqual(formulas(html), [attention]);
  assert.match(html, /class="katex-display"/);
  for (const element of ['mfrac', 'msqrt', 'msup', 'msub']) assert.ok(html.includes('<' + element));
  assert.ok(html.includes('data-tex="$$' + attention + '$$"'));
  assert.doesNotMatch(html.replace(/<[^>]*>/g, ''), /\$\$/);
  assert.match(html, /<p>下一段<\/p>/);
});

test('行内公式可以紧邻中文、加粗、列表和表格，反斜杠在 Markdown 转义前识别', async () => {
  const html = await render('求$x_i$和 **\\(y^2\\)**。\n\n- $a*b*c$ 和 $x + y$\n\n|值|\n|---|\n|$\\frac12$|');
  assert.deepEqual(formulas(html), ['x_i', 'y^2', 'a*b*c', 'x + y', '\\frac12']);
  assert.doesNotMatch(html, /katex-display/);
  for (const element of ['strong', 'li', 'td']) assert.ok(html.includes('<' + element + '>'));
});

test('独立多行公式和紧邻正文的公式不被 Markdown 换行、分隔线或转义拆开', async () => {
  const aligned = String.raw`\begin{aligned}
x &= 1 \\
y &= x^2
\end{aligned}`;
  const html = await render('前文\n\\[\n' + aligned + '\n\\]\n后文\n$$\na+b\n$$\n结论');
  assert.deepEqual(formulas(html), [aligned.replaceAll('&', '&amp;'), 'a+b']);
  assert.equal(html.match(/class="katex-display"/g)?.length, 2);
  assert.match(html, /<p>后文<\/p>/);
  assert.match(html, /<p>结论<\/p>/);
});

test('行内代码、代码块、转义的美元符号和价格都保留原意', async () => {
  const html = await render('`$x$` 和 `\\(y\\)`\n\n~~~tex\n$$a^2$$\n~~~\n\n\\$8，$5 到 $10，另付 $3.50。再看 $z$。');
  assert.deepEqual(formulas(html), ['z']);
  assert.match(html, /<code>\$x\$<\/code>/);
  assert.match(html, /<code>\\\(y\\\)<\/code>/);
  assert.match(html, /<code>\$\$a\^2\$\$<\/code>/);
  assert.match(html, /\$8，\$5 到 \$10，另付 \$3\.50。再看/);
  assert.deepEqual(formulas(await render('单价$5，数量$x$，成本$5x$。')), ['x', '5x']);
  assert.deepEqual(formulas(await render('展开 $x^2+2xy+y^2$，中间项是$2xy$。')), ['x^2+2xy+y^2', '2xy']);
});

test('流式分片要等两侧符号完整，单条无效公式只回退自身', async () => {
  const prefix = '**已知** $x$。\n\n$$' + attention;
  for (const end of ['', '$']) assert.deepEqual(formulas(await render(prefix + end)), ['x']);
  const html = await render(prefix + '$$\n\n$\\frac{$ 之后 $z$');
  assert.deepEqual(formulas(html), ['x', attention, 'z']);
  assert.match(html, /<strong>已知<\/strong>/);
  assert.match(html, /\$\\frac\{\$/);
  assert.doesNotMatch(html, /katex-error/);
});

test('公式不会引入任意链接、图片或 HTML，宏只在当前公式有效', async () => {
  const html = await render(String.raw`$\href{https://example.org}{a}$ $\includegraphics{x.png}$ $\text{<img src=x>}$ $\gdef\foo{1}\foo$ $\foo$ $z$`);
  assert.doesNotMatch(html, /<a\b|<img\b/);
  assert.match(html, /\$\\foo\$/);
  assert.equal(formulas(html).at(-1), 'z');
});
