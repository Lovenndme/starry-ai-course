/**
 * 从只读原稿「设计原稿/前端示例新/源文件」构建增强版 04–06 课堂交互页到 public/legacy-01-06.html。
 * - 不修改 设计原稿/ 下任何原始文件。
 * - 01–03 已升级为纯代码 React 组件，因此不再打包 3 张 4K 底图，体积减小 ~4 MB 且启动更快。
 * - 为 04/05/06 补充面板切入、气泡弹出、太空画廊呼吸漂浮、翻卡 3D 动效与全按钮按压反馈。
 * - 打通与外层 React 壳层（01–03 / 07–09）的双向路由、伙伴性格同步、作品提交与全局重置。
 */
const fs = require('fs');
const path = require('path');
const { applyClassroomRedesignPatch } = require('./classroom-redesign-patch.cjs');

const repoRoot = path.resolve(__dirname, '..');
const srcDirCandidates = [
  path.join(repoRoot, '设计原稿', '前端示例新', '源文件'),
  path.join(repoRoot, '..', '设计原稿', '前端示例新', '源文件'),
];
const srcDir = srcDirCandidates.find((p) => fs.existsSync(p));
if (!srcDir) {
  throw new Error('未找到只读原稿目录：设计原稿/前端示例新/源文件');
}
const outFile = path.join(repoRoot, 'public', 'legacy-01-06.html');

const art = require(path.join(srcDir, 'art.cjs'));
const lessonArt = require(path.join(srcDir, 'lesson-art.cjs'));

const read = (f) => fs.readFileSync(path.join(srcDir, f), 'utf8');
const data = (f, m = 'image/png') => 'data:' + m + ';base64,' + fs.readFileSync(path.join(srcDir, f)).toString('base64');
const vector = (s) => 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64');
const css = (n) => read(path.join('template', 'styles', n + '.css'));

const core = css('studio-v2');
const theme = css('starry-showcase');
const base = [
  css('design-tokens'),
  css('starry-colors'),
  css('physical-control'),
  core.slice(core.indexOf('.v2-button,.v2-entry'), core.indexOf('@keyframes v2-spin')),
  theme.slice(0, theme.indexOf('.loading-state ')),
].join('\n');

const bind = read(path.join('template', 'js', 'physical-control.js')).replace(/export /g, '') + '\nbindPressFeedback();';
const logo = data('assets/vis-source-2.png');
const fox = read('blue.svg');
const student = vector(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 52">
<circle cx="26" cy="26" r="26" fill="#e1f3ff"/>
<path d="M11 47 Q25 23 41 47Q26 57 11 47" fill="#588aea"/>
<circle cx="26" cy="25" r="16.5" fill="#ffdaaf"/>
<g fill="#263c69"><path d="M10 27C4 2 44 -4 43 26L36 17L31 20L32 15Q25 23 15 22L15 19Z"/>
<ellipse cx="20" cy="27" rx="1.6" ry="2.1"/><ellipse cx="33" cy="27" rx="1.6" ry="2.1"/></g>
<path d="M23 33Q26 36 29 33" fill="none" stroke="#aa5b4b" stroke-linecap="round" stroke-width="1.6"/>
<g fill="#ffae91"><ellipse cx="16" cy="31" rx="3" ry="2"/><ellipse cx="37" cy="31" rx="3" ry="2"/></g>
</svg>`);

const paths = {
  ...lessonArt.icons,
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a2.94 2.8 0 1 1 4.54 2.35c-1.3.72-1.64 1.18-1.64 2.15"/><circle cx="12" cy="17" r="1.2" fill="currentColor" stroke="none"/>',
  left: '<path d="M4 12h16M11 5l-7 7 7 7"/>',
  tick: '<path d="M5 12l4.5 4.5L19 7"/>',
  plane: '<path d="M21 3L3 10l8 3 3 8 7-18zM11 13L21 3"/>',
  tune: '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>',
  up: '<path d="M12 21V4M4.5 11.5L12 4l7.5 7.5"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  shoot: '<path d="M15 2l2 4 4.5.7-3.3 3.2.8 4.5-4-2.1-4 2.1.8-4.5L8.5 7 13 6Z" fill="#ffda73" stroke-width="1.5"/><path d="M7 11l-4 4m6 0l-6 6m10-4l-3 3"/>',
  paint: '<path d="M21 11.5a9 9 0 1 0-11 9.2c4.4.9 5-1.6 4-3.5-1-1.8.9-2.2 3.4-2.2q3.6 0 3.6-3.5Z"/><path d="M7 12h.2M10 7.9h.2m4.3.4h.1" stroke-width="3"/>',
  desktop: '<rect x="2" y="4" width="20" height="14" rx="2.5"/><path d="M12 18v3m-4 0h8"/>',
  phone: '<rect x="5.5" y="2" width="13" height="20" rx="2.6"/><path d="M11 18.5h2"/>',
  undo: '<path d="M4 10h10a6 6 0 0 1 0 12h-3M9 4l-6 6 6 6" transform="translate(0 -1.5)"/>',
  expand: '<path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"/>',
  collapse: '<path d="M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3"/>',
  close: '<path d="M5 5l14 14M19 5L5 19"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  hand: '<path d="M8 14V5a1.6 1.6 0 0 1 3.2 0v6.2-1.6a1.6 1.6 0 0 1 3.2 0V11a1.6 1.6 0 0 1 3.2 0v1.6a1.6 1.6 0 0 1 3.2 0V16q0 6-6 6h-1q-4 0-6-3l-4-5q-1-3 2-2Z"/><path d="M4 6H2m3-3L4 2m10 1 1-1"/>',
};

const icons = Object.fromEntries(
  Object.entries(paths).map(([k, p]) => {
    const s = { tick: 16, shoot: 17, paint: 17, up: 21, expand: 19, collapse: 19, plane: 19, help: 15, close: 21, hand: 20 }[k] || 18;
    return [
      k,
      '<svg aria-hidden="true" width="' +
        s +
        '" height="' +
        s +
        '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
        p +
        '</svg>',
    ];
  }),
);

const assets = {
  ...icons,
  speech: vector(lessonArt.speech),
  planet: vector(art.planet),
  rocket: vector(art.rocket),
  student,
  logo,
  fox: vector(fox),
  face: vector(fox.replace('0 0 166 154', '12 1 115 109')),
  sky: vector(art.sky),
  moon: vector(art.moon),
};

const fonts =
  ['Regular', 'Medium', 'Semibold', 'Bold']
    .map((name, i) => '@font-face{font-family:Mi;src:local("MiSans-' + name + '"),local("MiSans ' + name + '");font-weight:' + (400 + i * 100) + '}')
    .join('') + '@font-face{font-family:Art;src:local("ChillReunion_Round"),local("BWCKKT-Bold");font-weight:700}';

const workStyles = read('work.css');
const initial = art.cards.map((x, i) => ({
  src: vector(x),
  name: ['星球的呼啦圈', '我的小火箭', '彩虹桥'][i],
}));

const opts = {
  example: data(path.join('assets', '喵喵的个人AI空间-小卡片-1920x1080.png')),
  fonts,
  initial,
  icons: { expand: icons.expand, collapse: icons.collapse, tick: icons.tick, speaker: icons.speaker },
  boards: ['', '', ''],
  workStyles,
};

const learning = read('lesson.html').replace('@@cards@@', () => lessonArt.drawCards(vector));

// 注意：所有 replace 第二个参数一律用函数 () => ...，避免 JS 字符串替换把 $$ 折叠为 $。
let lessonJs = read('lesson.js');
lessonJs = lessonJs.replace(
  '  stepTo(2,true)\n  line(audition(partner,0))\n}',
  () => `  stepTo(2,true)
  line(audition(partner,0))
  notice('伙伴「'+partner.name+'」性格已生效！')
  try{
    const applied={name:partner.name,personality:partner.trait,speakingStyle:partner.style}
    try{window.localStorage.setItem('starry_partner_applied',JSON.stringify(applied))}catch{}
    if(window.parent!==window){window.parent.postMessage({type:'starry:partner-saved',partner:applied},'*')}
  }catch{}
}`,
);

let appJs = read('app.js').replace('/*LESSONS*/', () => lessonJs);

appJs =
  `let __bridgeView = 4;\n` +
  `const __isSrcdoc = location.protocol === 'about:' || location.href === 'about:srcdoc';\n` +
  `function __syncParentHash(view, title){ if(window.parent!==window){ window.parent.postMessage({type:'starry:hash-sync', hash:'#'+view, title:title||document.title}, '*'); } }\n` +
  `function __setHashSafe(h){ if(!__isSrcdoc){ try{ history.replaceState(null,'',h) }catch{} } }\n` +
  appJs;

appJs = appJs.replace(
  `  const view=[5,6,4][index]
  if(view!==Number(location.hash.slice(1)||document.body.dataset.start||4)){
    history.replaceState(null,'','#'+view)
  }
  document.title=['认识个人空间','设置伙伴性格','第 1 课 · 灵感启航'][index]+' | Starry 星启'`,
  () => `  const view=[5,6,4][index]
  __bridgeView=view
  if(view!==Number(location.hash.slice(1)||document.body.dataset.start||4)){
    __setHashSafe('#'+view)
  }
  document.title=['认识个人空间','设置伙伴性格','第 1 课 · 灵感启航'][index]+' | Starry 星启'
  __syncParentHash(view, document.title)`,
);

appJs = appJs.replace(
  `    finished.add(current())
    paint()
    saved()`,
  () => `    finished.add(current())
    paint()
    saved()
    try{
      if(window.parent!==window){
        window.parent.postMessage({type:'starry:lesson1-saved', title:current().title, version:version+1}, '*')
      }
    }catch{}`,
);

appJs = appJs.replace(
  `const gotoPage=n=>{location.hash=String(n)}
$('#logo').onclick=()=>gotoPage(1)
$$('[data-page]').forEach(btn=>btn.onclick=()=>gotoPage(btn.dataset.page))
function route(){
  const n=Number(location.hash.slice(1)||document.body.dataset.start||4)`,
  () => `const gotoPage=target=>{
  const str=String(target)
  const hash=str.startsWith('#')?str:'#'+str
  const num=Number(hash.slice(1))
  // 01–03 及 07–09 均由外层纯代码 React 壳层接管，直接通知父窗口无缝切换
  if(!(num>=4&&num<=6)){
    if(window.parent!==window){ window.parent.postMessage({type:'starry:navigate', hash}, '*'); return }
    location.hash=hash; return
  }
  __bridgeView=num
  if(__isSrcdoc){ route(); return }
  if(location.hash===hash){ route(); return }
  location.hash=String(num)
}
$('#logo').onclick=()=>gotoPage(1)
$$('[data-page]').forEach(btn=>btn.onclick=()=>gotoPage(btn.dataset.page))
const __studentEl=$('#student')
if(__studentEl){
  __studentEl.style.cursor='pointer'
  __studentEl.title='个人中心'
  __studentEl.setAttribute('role','button')
  __studentEl.tabIndex=0
  __studentEl.onclick=()=>gotoPage('#profile')
  __studentEl.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();gotoPage('#profile')}}
}
function route(){
  const hashNum=Number(location.hash.slice(1))
  const n=(__bridgeView>=4&&__bridgeView<=6)?__bridgeView:(hashNum>=4&&hashNum<=6?hashNum:4)
  __bridgeView=n`,
);

appJs = appJs.replace(
  `  if(n===1)hit(17.2,49.63,31.7,28.7,2,'进入学生端')
  if(n===2)hit(20.2,40,12,29,3,'打开第一课 · 灵感启航')
  if(n===3){
    hit(92,14,3,5,2,'关闭课程')
    hit(78.1,87.5,13.5,7.8,4,'再学一次，进入小蓝的课堂')
    hit(1,13.3,11,7.5,2,'打开课程列表')
  }
}`,
  () => `  __syncParentHash(n, document.title)
}
function __applyPartnerExternal(p){
  try{
    const {name,personality,speakingStyle}=p
    if(!name||!personality||!speakingStyle)return
    const map={name,trait:personality,style:speakingStyle}
    fields.forEach(block=>{
      const k=block.dataset.field
      const inp=block.querySelector('input')
      if(inp&&map[k]){inp.value=map[k];inp.dispatchEvent(new Event('input'))}
    })
    partner={...map}
    const title=$('.identity h1')
    title.textContent=name
    title.classList.toggle('long-name',Array.from(name).length>4)
    $('.bigfox').alt=name
    $('.assistant').setAttribute('aria-label',name+'对话区')
    for(const avatar of $$('.bot img'))avatar.alt=name
    $('#tagline').textContent=personality.length<=4?personality+'的 AI 创作伙伴':'你的 AI 创作伙伴'
    input.placeholder='想改哪里？告诉'+name+'吧'
    $('#listenCopy').textContent='听课时间，'+name+'会安静地陪着你。'
    $('#setupCopy').textContent='先给'+name+'定个性吧'
  }catch{}
}
window.addEventListener('message', e=>{
  const d=e.data
  if(!d||typeof d!=='object')return
  if(d.type==='starry:set-hash'&&typeof d.hash==='string'){
    const num=Number(d.hash.replace('#',''))
    if(num>=4&&num<=6){
      __bridgeView=num
      __setHashSafe('#'+num)
      route()
    }
  }
  if(d.type==='starry:hydrate-partner'&&d.partner){
    __applyPartnerExternal(d.partner)
  }
  if(d.type==='starry:reset-legacy'){
    __applyPartnerExternal({name:'小蓝',personality:'好奇',speakingStyle:'爱说短句'})
  }
})
window.addEventListener('hashchange',()=>{
  const num=Number(location.hash.slice(1))
  if(num>=4&&num<=6){__bridgeView=num;route()}
})
try{
  const savedRaw=window.localStorage.getItem('starry_partner_applied')
  if(savedRaw){__applyPartnerExternal(JSON.parse(savedRaw))}
}catch{}
if(window.parent!==window){window.parent.postMessage({type:'starry:legacy-ready'},'*')}`,
);

appJs = appJs.replace(`window.addEventListener('hashchange',route)\nroute()`, () => `route()`);

// 04/05/06 动效与全按钮反馈增强（尊重 prefers-reduced-motion）
const motionEnhancementCss = `
/* ===== 04/05/06 交互动效与按钮反馈补充 ===== */
button:not(:disabled){transition:transform .14s ease,background-color .16s ease,border-color .16s ease,color .16s ease,box-shadow .18s ease}
button:not(:disabled):not(.physical-control):active{transform:translateY(1px) scale(.97)}
#student{border-radius:10px;padding:3px 6px;transition:background-color .16s ease,transform .14s ease}
#student:hover{background:#EEF6FC}
#student:active{transform:scale(.96)}

/* 面板切入与气泡弹出 */
#example:not([hidden]),#personas:not([hidden]),#editor:not([hidden]){animation:st-panel-in .28s cubic-bezier(.22,.8,.28,1) both}
@keyframes st-panel-in{from{opacity:0;transform:translateY(8px)}}
.line{animation:st-msg-pop .26s cubic-bezier(.24,1.25,.5,1) both}
@keyframes st-msg-pop{from{opacity:0;transform:translateY(8px) scale(.98)}}
.bigfox{transform-origin:50% 90%;animation:st-fox-bob 4.2s ease-in-out infinite}
@keyframes st-fox-bob{50%{transform:translateX(-50%) translateY(-4px) rotate(-1.5deg)}}
.suggest button:hover{transform:translateY(-2px);box-shadow:0 4px 12px #2f80dd18}
.thumbs>button{transition:transform .2s cubic-bezier(.3,1.5,.5,1),box-shadow .2s ease}
.thumbs>button:hover{transform:translateY(-2px) scale(1.04)}

/* 04 太空画廊氛围动效与画册淡入 */
#space .moon{animation:st-moon-float 4.4s ease-in-out infinite}
@keyframes st-moon-float{50%{transform:translateY(-6px)}}
#space .extraPlanet{animation:st-planet-drift 6.2s ease-in-out infinite}
@keyframes st-planet-drift{50%{transform:translateY(-5px) rotate(-3deg)}}
#space .extraRocket{animation:st-rocket-drift 4.8s .5s ease-in-out infinite}
@keyframes st-rocket-drift{50%{transform:translate(5px,-7px)}}
#visit:hover span{transform:translateY(-2px);box-shadow:0 6px 18px #0c1f4455}
#visit span{transition:transform .2s ease,box-shadow .2s ease}
#gallery:not([hidden]){animation:st-gal-in .22s ease-out both}
@keyframes st-gal-in{from{opacity:0;transform:scale(.97)}}

/* 05 认识个人空间：翻卡微抬、进度平滑、海岛小屋悬停光晕 */
.flip{transition:transform .28s cubic-bezier(.3,1.4,.5,1),box-shadow .25s ease}
.flip:hover{transform:translateY(-5px);box-shadow:0 14px 28px #18366424}
.flip[aria-pressed="true"]{animation:st-card-flip .36s cubic-bezier(.22,1.18,.42,1)}
@keyframes st-card-flip{0%{transform:scale(.95) rotateY(22deg)}100%{transform:scale(1) rotateY(0)}}
.mini-progress i{transition:background-color .28s ease,transform .28s ease}
.mini-progress i.seen{transform:scaleY(1.15)}
[data-hut]{transition:transform .22s cubic-bezier(.3,1.5,.5,1),box-shadow .22s ease}
[data-hut]:hover{transform:translateY(-3px) scale(1.04);box-shadow:0 6px 16px #224a7838}
#example .slide:not([hidden]){animation:st-panel-in .24s ease-out both}

/* 06 试说双栏弹出动效 */
.reply-body:not([hidden]){animation:st-msg-pop .28s cubic-bezier(.22,1.2,.42,1) both}
.pick[aria-pressed="true"]{animation:st-pick-pop .24s cubic-bezier(.3,1.4,.5,1)}
@keyframes st-pick-pop{45%{transform:scale(1.04)}}

@media (prefers-reduced-motion:reduce){
  *{animation:none!important;transition:none!important}
}
`;

const doc = applyClassroomRedesignPatch(
  read('layout.html')
    .replace('<body>', '<body data-start="4">')
    .replace('<!--learning-->', () => learning)
    .replace(/@@(\w+)@@/g, (_, key) => {
      if (!assets[key]) throw new Error('Missing asset: ' + key);
      return assets[key];
    })
    .replace('/*BASE*/', () => base + fonts)
    .replace('/*PAGE*/', () => read('main.css') + workStyles + read('lesson.css') + motionEnhancementCss)
    .replace('/*PRESS*/', () => bind)
    .replace('/*APP*/', () => 'const config=' + JSON.stringify(opts) + ';\n' + appJs),
  { assets },
);

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, doc, 'utf8');
console.log(`Built ${path.relative(repoRoot, outFile)} (${(Buffer.byteLength(doc) / 1024 / 1024).toFixed(2)} MB)`);
