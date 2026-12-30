import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const sheets = readdirSync(new URL('../src/styles/', import.meta.url)).filter(f => /^xiaolan.*\.css$/.test(f));
/** 聊天窗口的全部界面文件 */
const windowFiles = ['components', 'pages'].flatMap(dir => readdirSync(new URL('../src/' + dir + '/', import.meta.url))
  .filter(f => /^Xiaolan.*\.tsx$/.test(f)).map(f => dir + '/' + f));
/** 每条样式规则：[选择器, 声明] */
const rules = file => [...read('styles/' + file).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(([, selector, body]) => [selector.trim().replace(/\s+/g, ' '), body.replace(/\s+/g, ' ')]);
const bodies = selector => rules('xiaolan.css').filter(([s]) => s.split(', ').includes(selector)).map(([, body]) => body);

test('输入框支持长正文，队列已有六条时仍能补充和继续排队', async t => {
  const vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true }, esbuild: { jsx: 'automatic' },
    define: { 'location.hostname': '"localhost"' }
  });
  t.after(() => vite.close());
  const { XiaolanComposer } = await vite.ssrLoadModule('/src/components/XiaolanComposer.tsx');
  const value = { draft: '蓝'.repeat(12000) + '结尾🦊', plan: false, uploads: [] };
  const chat = { sessionId: 's', messages: [{ role: 'assistant', text: '好', media: [] }] };
  const render = (busy, more) => renderToStaticMarkup(createElement(XiaolanComposer, {
    api: { busy, chat: { ...chat, ...more }, models: [] }, value, field: { current: null }
  }));
  const queue = Array.from({ length: 6 }, (_, i) => ({ id: String(i), text: '排队' + i }));
  const ready = render(false), busy = render(true, { requestId: 'r', canSteer: true, queue });
  for (const html of [ready, busy]) {
    assert.ok(html.includes(value.draft));
    assert.doesNotMatch(html, /<textarea[^>]*maxlength|xl-limit/i);
  }
  assert.match(ready, /aria-label="发送"/);
  assert.match(busy, /aria-label="编辑第 6 条排队消息"/);
  assert.match(busy, /aria-label="加入队列"/);
  assert.match(busy, /aria-label="补充要求"/);
});

test('按钮禁用时变淡，不会让本该藏着的按钮露出来', () => {
  for (const [selector, body] of sheets.flatMap(rules)) {
    if (!/button:disabled$/.test(selector) || !/opacity:/.test(body)) continue;
    assert.fail(`「${selector}」管着所有按钮，会盖过「⋯」自己的 opacity: 0，切换对话时整列都露出来。把 opacity 放进 :where(…)`);
  }
  assert.match(bodies(':where(.xl-chat button:disabled)').join(), /opacity: \.\d+/, '禁用的按钮还是要变淡');
});

test('滚动条占掉的宽度不算进去，滚动区里外左右对齐', () => {
  assert.match(bodies('.xl-scroll').join(), /scrollbar-gutter: stable both-edges/, '两边都要给滚动条留位置，正文才和输入框同一条中线');
  for (const selector of ['.xl-content', '.xl-history section', '.xl-command-topic']) {
    const widths = bodies(selector).flatMap(body => body.match(/(?<![\w-])width: [^;]+/g) || []);
    assert.ok(widths.length, selector + ' 要写明宽度');
    for (const width of widths) assert.ok(width.includes('100cqw') && !width.includes('100%'),
      `${selector} 的「${width}」少了滚动条那一截，会和滚动区外面的内容错开。改用 100cqw`);
  }
  assert.match(bodies('.xl-sidebar').join(), /container-type: inline-size/, '侧栏里的 100cqw 要按侧栏算');
  for (const selector of ['.xl-history', '.xl-search-command-list'])
    assert.match(bodies(selector).join(), /overflow: hidden auto/, selector + ' 里的行比可见区宽一个滚动条，不关掉横向滚动会多出一条横的滚动条');
});

test('等宽字体都带中文字体，中文不会变成宋体', () => {
  let stacks = 0;
  for (const file of sheets) for (const [, body] of rules(file)) for (const [stack] of body.matchAll(/[^;]*\bmonospace\b/g)) {
    stacks++;
    assert.match(stack, /"Microsoft YaHei UI", monospace/, `${file} 的「${stack.trim()}」在 Windows 上会用宋体写中文。改用 var(--xl-mono)`);
  }
  assert.ok(stacks);
});

test('占满一行的按钮，内容从左边排起', () => {
  const all = sheets.flatMap(rules);
  const names = new Set(windowFiles.flatMap(file => [...read(file).matchAll(/<button\b[^<]*?className="([^"]+)"/g)]
    .flatMap(([, names]) => names.split(' '))));
  assert.ok(names.has('xlf-open'), '要查得到文件列表那一行');
  for (const name of names) {
    const own = all.filter(([s]) => s.split(', ').some(s => s.endsWith('.' + name))).map(([, body]) => body).join();
    if (!/flex: 1\b|width: 100%/.test(own)) continue;
    const filled = all.some(([s, body]) => s.startsWith(`.${name} `) && /flex: 1\b/.test(body));
    assert.ok(filled || /justify-content: flex-start|display: block/.test(own),
      `.${name} 占满一行，可按钮默认把内容放在中间，名字长短不一就左边对不齐。加上 justify-content: flex-start`);
  }
});

test('主应用共用一个聊天入口，切换课程不重复挂载，点开才加载聊天窗口', () => {
  const app = read('App.tsx');
  const launcher = read('components/FloatingXiaolan.tsx');
  assert.equal(app.match(/<FloatingXiaolan\b/g)?.length, 1);
  assert.doesNotMatch(read('pages/CourseRoutePage.tsx'), /FloatingXiaolan|XiaolanHomeChat|xl-launch/);
  assert.match(launcher, /import\(['"]\.\.\/pages\/XiaolanHomeChat['"]\)/);
  assert.doesNotMatch(app + launcher, /^import (?!type )[^\n]*\/XiaolanHomeChat['"]/m);
});

test('悬浮球只有带期限的提问才画倒计时，按本次请求总时长计算', () => {
  assert.match(read('components/FloatingXiaolan.tsx'), /item\?\.until && item\.timeoutMs && <TimeRing/);
  assert.match(read('components/XiaolanNews.tsx'), /useTimeLeft\(until\) \/ timeoutMs/);
});

test('自由对话窗可从两侧调整宽度，并保留可恢复和窄屏边界', () => {
  const resize = read('components/XiaolanResize.tsx');
  const css = read('styles/xiaolan.css');
  assert.match(resize, /role="separator"/, '两侧拖边要能被键盘和辅助技术找到');
  assert.match(resize, /setPointerCapture\(event\.pointerId\)/, '拖动途中离开边缘仍要保持指针捕获');
  assert.match(resize, /onLostPointerCapture/, '系统中断拖动时要清理临时宽度');
  assert.match(resize, /onDoubleClick=\{\(\) => commit\(null\)\}/, '双击边缘要恢复默认宽度');
  assert.match(resize, /case 'Enter': commit\(null\)/, '键盘 Enter 要恢复默认宽度');
  assert.match(resize, /localStorage\.setItem\(storageKey/, '用户主动调整的宽度要在重开对话窗后保留');
  assert.match(resize, /event\.key === 'Escape'/, 'Escape 要取消尚未完成的拖动');
  assert.match(css, /@media \(width > 960px\) and \(height > 600px\)/, '窄屏和矮窗口不应显示拖边');
  assert.match(css, /\.xl-chat\.is-expanded[^\{]*\{[^}]*--xl-column: 812px/, '全屏布局应保持自己的内容宽度');
  assert.match(css, /\.xl-chat:not\(\.is-expanded\) \.xl-resize \{ display: contents; \}/, '非全屏桌面才显示两侧拖边');
});

test('面板的代码和聊天窗口一起到', () => {
  for (const file of windowFiles) assert.doesNotMatch(read(file), /\b(?:lazy|import)\(/,
    file + ' 点开时才去取代码：慢了会先顶出占位再跳一次，一直取不到整个网页会变白。改成写在文件开头的 import');
  // 两份样式里有优先级一样的规则，靠先后决定谁说了算
  assert.match(read('pages/XiaolanHomeChat.tsx'), /styles\/xiaolan\.css';\nimport '\.\.\/styles\/xiaolan-files\.css'/,
    '文件面板的样式要紧跟在 xiaolan.css 后面，不然会被窗口的通用按钮样式盖掉');
  for (const file of windowFiles) if (file.startsWith('components/'))
    assert.doesNotMatch(read(file), /xiaolan-files\.css/, file + ' 自己引入面板样式，会排到 xiaolan.css 前面。只在 XiaolanHomeChat.tsx 里引入');
});

test('聊天里的网页小窗都隔离，封面不碰键盘，几个一起来也画得出', () => {
  const frames = windowFiles.flatMap(file => [...read(file).matchAll(/<iframe\b[^]*?\/>/g)].map(([frame]) => [file, frame]));
  assert.ok(frames.length >= 2, '要查得到预览和封面');
  for (const [file, frame] of frames) {
    assert.match(frame, /sandbox="allow-scripts"/, file + ' 的小窗放宽了隔离，作品里的脚本能碰到聊天页');
    assert.doesNotMatch(frame, /srcDoc/, file + ' 只能打开网关给的地址，不能把文件内容直接塞进来');
  }
  const cover = read('components/XiaolanCover.tsx');
  assert.match(cover, /<span className=[^>]*\binert>/, '封面不响应点击和 Tab，点它等于点整张卡片');
  assert.match(/<iframe\b[^]*?\/>/.exec(cover)[0], /loading="lazy"/, '几个小窗同时装上时，作品的脚本先跑、窗口尺寸后到，按窗口大小建的画布是 0，会一直空着');
});

test('正在做的作品换新的一张时不闪，做完还是同一张卡片', () => {
  for (const file of ['components/XiaolanCover.tsx', 'components/XiaolanLivePage.tsx'])
    assert.match(read(file), /layers\.map\((\w+) => <iframe key=\{\1\}/, file + ' 要把新旧两张叠着放，新的画好才换上来。只改同一个小窗的地址，会先白一下');
  assert.match(read('pages/XiaolanHomeChat.tsx'), /<Artwork file=\{file\} version=[^\n]* key=\{file\.name\} /, '网关让做好的作品沿用正在做时的名字。key 里再加别的，做完那一刻整张卡片会重来');
  assert.match(read('styles/xiaolan.css'), /@starting-style \{ \.xl-scroll\[data-open\] \.xl-file\.is-live \{/, '打开对话时本来就在的卡片，不用再长一遍');
});

test('点下去当场有反应，不等网关', () => {
  const hook = read('lib/useXiaolan.ts');
  const part = (from, to) => hook.slice(hook.indexOf(from), hook.indexOf(to, hook.indexOf(from)));
  const select = part('const select = useCallback', 'useEffect(');
  assert.ok(select.indexOf('setChat(') > 0 && select.indexOf('setChat(') < select.indexOf('await '),
    '打开和切换对话要先用 standIn 换上标题和内容，再去问网关。不然点完没反应，过一会儿整页跳一下');
  const send = part('function send(', 'function resumeQueue(');
  assert.ok(send.includes('setChat(c => addSent('), '发出去的话要马上出现在对话里');
  assert.match(read('pages/XiaolanHomeChat.tsx'), /sent: \{ id, draft: text, uploads, plan, quote \}/, '网关没确认之前要留底，没送到才能退回输入框');
});

test('一眨眼就过去的等待和失焦，不闪', () => {
  assert.match(bodies('.xl-chat button:disabled').join(), /transition-delay: \.3s/, '网关多半 0.3 秒内就回来，按钮先别急着变淡，不然每点一次整排闪一下');
  assert.match(bodies('.xl-form').join(), /transition: border-color \.16s \.15s/, '点别的按钮会借走焦点，深色的边线等一等再褪');
  assert.match(bodies('.xl-form:focus-within').join(), /transition: none/, '换对话会换一个新的输入框，深色的边线要当场就在');
  assert.match(read('styles/xiaolan.css'), /@starting-style \{\s*\.xl-controls button:disabled[^}]*opacity: 1; \}\s*\.xl-controls button:disabled[^}]*color: var\(--xl-dim\)/, '换对话时下面那排按钮先照能点的颜色出现，不然会黑一下');
});

test('鼠标放到「批准」上，字还看得见', () => {
  const body = bodies('.xl-chat .xl-approval button.is-accept').join();
  assert.match(body, /color: var\(--xl-bg\); background: var\(--xl-ink\)/, '选择器写短了会输给 .xl-chat button:not(:disabled):hover，鼠标一放上去，字就和底色一样黑');
});

test('工作过程保留计时和操作，模型配置与上下文用量只在输入栏显示', () => {
  const controls = read('components/XiaolanControls.tsx');
  const details = controls.slice(controls.indexOf('export function ExecutionDetails'), controls.indexOf('export function FileResult'));
  assert.doesNotMatch(details, /完全访问权限|runtime\??\.(?:effort|sandbox|reviewer)|usage\??\.(?:used|window)|上下文/);
  assert.match(details, /<XiaolanTimeline\b/);
  assert.match(details, /本轮用时 <Timer\b/);
  assert.doesNotMatch(details, /<XiaolanTask\b|className="xl-steps\b/, '工作过程里不再重复整张清单');
  assert.match(details, /<ExecutionButton history/, '展开早先的一轮仍能重看执行步骤');
  assert.match(read('components/XiaolanExecution.tsx'), /<ol [^>]*aria-label=\{title\}/);
  assert.match(read('pages/XiaolanHomeChat.tsx'), /<XiaolanExecution [^>]*reply=\{planPanel\}/);
  const composer = read('components/XiaolanComposer.tsx');
  assert.match(composer, /上下文已用/);
  assert.match(composer, /<ProfileMenu\b/);
  assert.match(composer, /<PermissionMenu\b/);
});

test('原生提问直接显示题干，MCP 仍保留来源，等待状态不会被工具标题盖住', () => {
  const controls = read('components/XiaolanControls.tsx');
  assert.match(controls, /<legend>\{q\.label\}/);
  assert.match(controls, /item\.kind !== 'item\/tool\/requestUserInput' && item\.detail && <p>/);
  assert.match(controls, /specificStatus = [^\n]*等待你回答\|等待你确认/);
  assert.match(controls, /toolRunning && !speaking && !specificStatus/);
});

test('提问站在输入框的位置上，写了一半的话还在，也不打断打字', () => {
  const composer = read('components/XiaolanComposer.tsx');
  assert.match(composer, /<form className="xl-form" hidden=\{!!asked\}/, '输入框只能藏起来。卸掉再装回来，光标的位置和能撤销的几步都没了');
  assert.match(composer, /const asked = typing \? undefined : approval;/, '正在打字时先别换成提问，剩下的字会打到别的地方去');
  assert.match(composer, /if \(e\.detail > 1\) return;/, '答完换回输入框，停止钮正好落在「↑」原来的位置上，双击的第二下会把小蓝停掉');
});

test('提问的框变高变矮时，对话不跳，也不离开最后一句', () => {
  const morph = read('components/XiaolanTransitions.tsx');
  assert.match(morph, /getSnapshotBeforeUpdate[^}]*?footer\.style\.minHeight = footer\.offsetHeight \+ 'px'/, '换内容之前就要按住底栏的高度。晚一步，对话会先看到收回后的高度，正文掉下去再弹回来');
  assert.match(read('pages/XiaolanHomeChat.tsx'), /bottom\.current && node\.scrollTop >= lastTop\.current/, '往上翻才算离开最后一句。只看离底多远，电脑慢一点就会把框变高当成往上翻');
  const grow = +morph.match(/duration: (\d+)/)[1];
  const unbarred = +bodies('.xl-approval-main').join().match(/xl-unbarred \.(\d+)s/)[1] * 100;
  assert.ok(unbarred > grow, `框要 ${grow} 毫秒才长高，滚动条只藏了 ${unbarred} 毫秒，会闪一下`);
});

test('阻塞和异步选项一行一个，一次只问一题，太长时只滚动问题，操作一直在下方', () => {
  const controls = read('components/XiaolanControls.tsx');
  assert.match(bodies('.xl-question').join(), /display: grid; grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(bodies('.xl-approval').join(), /grid-template: minmax\(0, auto\) auto \/ minmax\(0, 1fr\); max-height: /);
  assert.match(bodies('.xl-approval-main').join(), /overflow: auto/);
  assert.match(bodies('.xl-question-option:has(input:focus-visible:not(:checked))').join(), /outline:/);
  assert.match(bodies('.xl-question textarea').join(), /min-width: 0/, '自填框不能挤出窄屏');
  assert.match(controls, /questions\.length > 1 && <small>\{step \+ 1\} \/ \{questions\.length\}<\/small>/);
  for (const source of [controls, read('pages/XiaolanHomeChat.tsx')]) assert.match(source, /className="xl-question-option"/, '两处的选项要长得一样');
  assert.match(bodies('.xl-chat[data-keyboard] .xl-approval').join(), /max-height: calc\(var\(--xl-keyboard-height\) - \d+px\)/, '手机弹出键盘后只剩半屏，提交钮会被压在键盘底下');
});

test('同题用原生单选，选项不写进自填框，跳过不发送草稿', () => {
  const controls = read('components/XiaolanControls.tsx');
  assert.match(controls, /at !== document\.body && !el\.closest\('\.xl-footer'\)!\.contains\(at\)\) return;/, '用户在搜对话时，卡片出现不能抢焦点');
  assert.match(controls, /type="radio" name=\{titleId\}[^>]*checked=\{response === i\}/);
  assert.match(controls, /value=\{typeof response === 'string' \? response : ''\}/);
  assert.match(controls, /!!q\?\.required && !answers\[step\]\.trim\(\)/);
  assert.match(controls, /decision === 'accept' \? answers : undefined/);
  assert.match(controls, /disabled=\{sending \|\| incomplete\}[^]*?提交回答/);
});

test('圆角、字号、字重、影子都从一套规格里挑', () => {
  // 规格写在 xiaolan.css 开头。外面那颗悬浮按钮不归它管
  const scale = [
    ['border-radius', /^(?:var\(--xl-r[1-4]\)|50%|99px|0|[12]px)$/, '写 var(--xl-r1) 到 var(--xl-r4)，全圆写 50%'],
    ['font-size', /^(?:12|13|14|15|17|20)px$|^clamp\(24px, 3\.2cqw, 28px\)$/, '从 12、13、14、15、17、20 里挑'],
    ['font-weight', /^(?:400|700)$/, '只用 400 和 700。微软雅黑中间没有别的粗细，500、600 只会让英文变粗、中文不变'],
    ['box-shadow', /^(?:none|var\(--xl-(?:shadow|window)\)|inset 0 0 0 1px var\(--xl-\w+\))$/, '平放的用 1px 细线，浮起来的用 var(--xl-shadow)，窗口和弹窗用 var(--xl-window)'],
  ];
  for (const file of sheets) if (file !== 'xiaolan-entry.css') for (const [selector, body] of rules(file)) {
    const own = body.replace(/(?<![\w-])font: (?:(\d+) )?([\d.]+\w+)[^;]*/g, (_, weight, size) => `font-weight: ${weight || 400}; font-size: ${size}`);
    for (const [name, allowed, fix] of scale) for (const [, value] of own.matchAll(new RegExp(`(?<![\\w-])${name}: ?([^;]+)`, 'g'))) {
      // 手机上小于 16px 的输入框，一点整页就会放大
      if (name === 'font-size' && value.trim() === '16px' && /(?:input|textarea)$/.test(selector)) continue;
      assert.match(value.trim(), allowed, `${file} 的「${selector}」${name}: ${value.trim()} 不在规格里。${fix}`);
    }
  }
});

test('蓝色只留给链接、键盘焦点、拖动和等着学生的地方', () => {
  const allowed = /:focus-visible|\.xl-markdown (?:a|button\.xl-file-link)\b|\[data-wanted=true\]|> small$|\.xl-spinner\.is-done$|\.xl-orbit span$|\.xl-drop$|\.xl-resize\b|\.xlf-handle\b/;
  for (const file of sheets) if (file !== 'xiaolan-entry.css') for (const [selector, body] of rules(file)) if (body.includes('var(--xl-blue)'))
    assert.match(selector, allowed, `${file} 的「${selector}」用了蓝色。进度、打勾、选中和正在做都用 var(--xl-ink) 这一套黑白灰，规格在 xiaolan.css 开头`);
});

test('图标一样大、线一样粗', () => {
  for (const file of windowFiles) for (const [tag] of read(file).matchAll(/<(?:ChatIcon|Icon)\b[^\n]*?\/>/g))
    assert.doesNotMatch(tag, /\b(?:size|strokeWidth)=/, `${file} 的 ${tag} 自己定了大小或粗细，会和旁边的图标不一样。去掉它，大小都写在 xiaolan.css 的图标那几行`);
  assert.match(bodies('.xl-chat :where(svg[stroke=currentColor]:not([data-sonner-toaster] *) *)').join(), /vector-effect: non-scaling-stroke/, '少了它，大图标的线会跟着变粗');
});

test('悬停提示只有一种样子', () => {
  for (const file of windowFiles) for (const { index } of read(file).matchAll(/(?<![\w-])title=/g)) {
    const [, tag, before] = read(file).slice(0, index).match(/.*<([A-Za-z][\w.]*)(.*)$/s);
    // 网页预览的 title 是念给读屏软件的名字。调宽度的把手又细又长，提示要跟着鼠标走。大写开头的是自己组件的参数
    if (tag === 'iframe' || /role="separator"/.test(before) || /^[A-Z]\w*$/.test(tag)) continue;
    assert.fail(`${file} 的 <${tag}> 用了浏览器自带的 title，和别处的黑色提示不一样。改成 data-xl-tip`);
  }
});

test('侧栏、文件面板和执行计划滑着进出，半路能折回', () => {
  const move = +bodies('.xl-chat').join().match(/--xl-move: \.(\d+)s/)[1] * 10;
  const kept = +read('components/XiaolanTransitions.tsx').match(/still\(\) \? 0 : (\d+)/)[1];
  assert.ok(kept >= move && kept < move + 60, `收起的面板留了 ${kept} 毫秒，滑动要 ${move} 毫秒：少了会滑到一半消失，多了会挡着`);
  for (const [selector, body] of sheets.flatMap(rules)) if (/\.(xl-sidebar|xl-scrim|xlf-pane|xlp-panel)$/.test(selector))
    assert.doesNotMatch(body, /(?<![\w-])animation:/, `「${selector}」用了关键帧动画，连按两次会从头再播。改用 transition 加 @starting-style`);
  const page = read('pages/XiaolanHomeChat.tsx');
  assert.match(page, /<Linger>\{planPanel && <XiaolanExecution [^]*?<\/Linger>\s*<Linger>\{work && <XiaolanInspector /, '计划和作品各用一个 Linger。合在一起，打开作品时计划的卡片会当场消失');
  assert.doesNotMatch(page, /<XiaolanExecution key=/, '换到另一段对话时卡片应该留在原地换内容。加了 key，它会没掉再滑进来');
});
