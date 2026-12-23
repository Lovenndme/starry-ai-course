/**
 * 课堂（04–06）原地增量升级补丁：
 * 1. 顶栏中部 .lesson .segments 改为双板块切换：「1 知识探险」(#example, data-step="0") ↔「2 动手造梦」(#editor, data-step="2")；
 *    原 06「设置伙伴性格」(#personas, data-step="1") 隐藏胶囊槽位但 100% 保留完整功能与动效，由 #tune 齿轮触发。
 * 2. 课堂左侧新增可折叠左导航抽屉（默认收起仅露左边缘「>」展开耳标；展开滑出全站一致 4 项导航 +「«」收起键）。
 * 3. 「1 知识探险」激活时隐藏左侧 .assistant，课件区几乎铺满视口；#exampleNext 改为「进入动手造梦 →」；右下角加「问小蓝」浮标与轻浮窗。
 * 4. 「2 动手造梦」保留 04 左侧对话区（移除 maxlength 静默截断，超 240 字中文提示且保留全文），中间新增 22%–42%（默认 28%）拖拽分隔条，
 *    右侧保留 #space 并叠加「生成前蓝图引导 / 生成中 950ms 星光搭建 / 生成后 work-reveal」三态平滑过渡与 4 大主题交互场景。
 */

const fs = require('fs');
const path = require('path');

function loadRealTemplatesMap() {
  const catalogPath = path.resolve(__dirname, '..', 'src', 'data', 'inspiration', 'catalog.json');
  if (!fs.existsSync(catalogPath)) return {};
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const map = {};
  for (const t of catalog.templates || []) {
    const cleanDesc = String(t.desc || '').replace(/。+$/, '');
    const prompt = Array.from(
      `我想参考「${t.name}」（${t.archTitle}）做一个属于我的个人 AI 空间：${cleanDesc}，保留有趣互动并加入我的名字和作品展示。`,
    )
      .slice(0, 220)
      .join('');
    map[t.id] = {
      id: t.id,
      arch: t.arch,
      archTitle: t.archTitle,
      no: t.no,
      label: t.name,
      badge: `${t.no} · ${t.archTitle}`,
      title: t.name,
      caption: t.desc,
      help: t.help || '',
      cover: t.cover,
      template: t.template,
      coverColor: t.coverColor || '#2f80dd',
      runtime: t.runtime || {
        hasOriginalDownload: false,
        originalDownloadName: null,
        cpuFallback: false,
        webgl2Precheck: false,
        requiresWebGL2: false,
      },
      defaultPrompt: prompt,
      heroScaleWord: '画面',
    };
  }
  return map;
}

const REAL_TEMPLATES = loadRealTemplatesMap();

function loadPromptConfig() {
  const optionsPath = path.resolve(__dirname, '..', 'src', 'data', 'inspiration', 'options.json');
  const refsPath = path.resolve(__dirname, '..', 'src', 'data', 'inspiration', 'references.json');
  const options = fs.existsSync(optionsPath) ? JSON.parse(fs.readFileSync(optionsPath, 'utf8')) : { fields: [] };
  const refsDoc = fs.existsSync(refsPath) ? JSON.parse(fs.readFileSync(refsPath, 'utf8')) : { references: [] };
  const refMap = {};
  for (const r of refsDoc.references || []) {
    refMap[r.id] = { id: r.id, name: r.name, arch: r.arch, ref: r.ref };
  }
  const fieldByKey = {};
  for (const f of options.fields || []) {
    fieldByKey[f.key] = f;
  }
  return {
    promptVersion: options.promptVersion || '第一课个人AI空间Skill-V1.0',
    fieldByKey,
    refMap,
  };
}

const PROMPT_CONFIG = loadPromptConfig();

const THEMES = {
  'space-gallery': {
    id: 'space-gallery',
    label: '太空画廊',
    badge: '星际展馆主题',
    title: '喵喵的太空画廊',
    caption: '我是喵喵，最喜欢把想象中的世界画下来。',
    defaultPrompt: '我想做一个太空画廊，点一下月亮就能翻开我的画册',
    heroHint: '点点月亮，看看我的画',
    heroAlt: '微笑的月亮',
    heroScaleWord: '月亮',
    suggest: [
      { prompt: '加几颗流星', altPrompt: '去掉流星', kind: 'shoot' },
      { prompt: '换成粉色天空', altPrompt: '换回蓝色天空', kind: 'tone', toneValue: 'pink' },
    ],
    cards: [
      { name: '星球的呼啦圈', desc: '给土星涂上粉紫渐变，系一圈发光星环。' },
      { name: '我的小火箭', desc: '带着橘色尾焰冲出云层，去银河里兜风。' },
      { name: '彩虹桥', desc: '把七种颜色弯成小桥，通往云朵上面的画室。' },
    ],
  },
  'dream-city': {
    id: 'dream-city',
    label: '梦想之城',
    badge: '未来都市主题',
    title: '喵喵的梦想之城',
    caption: '我是喵喵，在云端建了一座会发光的奇幻城市。',
    defaultPrompt: '我想建造一座会发光的梦想之城，有悬浮列车和云端摩天轮',
    heroHint: '点点摩天轮，逛逛城市地标',
    heroAlt: '星光摩天轮',
    heroScaleWord: '摩天轮',
    suggest: [
      { prompt: '放大摩天轮', altPrompt: '还原摩天轮', kind: 'scale' },
      { prompt: '换上粉色天空', altPrompt: '换回蓝色天空', kind: 'tone', toneValue: 'pink' },
    ],
    cards: [
      { name: '云端摩天轮', desc: '每个透明座舱都会亮起暖黄色小灯，慢慢转过星海。' },
      { name: '星轨悬浮列车', desc: '顺着发光轨道飞驰穿过高楼，车窗里装着满满灵感。' },
      { name: '彩虹玻璃温室', desc: '屋顶种着会开荧光花朵的奇特植物，雨天也闪闪发亮。' },
    ],
  },
  'star-farm': {
    id: 'star-farm',
    label: '星光农场',
    badge: '星光田园主题',
    title: '喵喵的星光农场',
    caption: '我是喵喵，在星光下种出了会发光的奇幻果实。',
    defaultPrompt: '我想打造一座星光农场，种满会发光的星星水果和彩虹风车',
    heroHint: '点点星光风车，看看农场收获',
    heroAlt: '星光风车',
    heroScaleWord: '风车',
    suggest: [
      { prompt: '放大风车', altPrompt: '还原风车', kind: 'scale' },
      { prompt: '加几颗流星', altPrompt: '去掉流星', kind: 'shoot' },
    ],
    cards: [
      { name: '月亮草莓', desc: '结在星光藤蔓上的甜蜜果子，晚上会发出柔和鹅黄微光。' },
      { name: '星尘南瓜', desc: '圆滚滚的大南瓜表皮印着星座斑点，风一吹还会响铃铛。' },
      { name: '彩虹麦穗', desc: '被星风吹拂就会泛起七彩波浪，是农场最热闹的角落。' },
    ],
  },
  'fantasy-forest': {
    id: 'fantasy-forest',
    label: '奇幻森林',
    badge: '萤火秘境主题',
    title: '喵喵的奇幻森林',
    caption: '我是喵喵，在萤火虫森林里搭起了一座蘑菇小屋。',
    defaultPrompt: '我想进入一片奇幻森林，有会唱歌的蘑菇屋和萤火虫小径',
    heroHint: '点点蘑菇屋，听听森林秘密',
    heroAlt: '发光蘑菇屋',
    heroScaleWord: '蘑菇屋',
    suggest: [
      { prompt: '放大蘑菇屋', altPrompt: '还原蘑菇屋', kind: 'scale' },
      { prompt: '换成青色天空', altPrompt: '换回蓝色天空', kind: 'tone', toneValue: 'sea' },
    ],
    cards: [
      { name: '星光蘑菇屋', desc: '圆圆的蘑菇伞盖点缀着小星星，暖暖的窗户正冒出茶香。' },
      { name: '萤火虫小径', desc: '成群萤火虫提着金绿小灯笼，在软绵绵的苔藓路上领路。' },
      { name: '水晶许愿泉', desc: '清澈的泉水倒映整片银河，丢一颗小石子就会唱出清脆音符。' },
    ],
  },
};

function navDrawerSvgIcons() {
  return {
    course: `<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="cr-nv-c1" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#7FD0FF"/><stop offset="1" stop-color="#2F80DD"/></linearGradient><linearGradient id="cr-nv-c2" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#FFE07A"/><stop offset="1" stop-color="#FFAE2B"/></linearGradient></defs><rect x="5" y="5.5" width="19" height="23" rx="3.5" fill="#2468B8"/><rect x="5" y="3.5" width="19" height="23" rx="3.5" fill="url(#cr-nv-c1)"/><rect x="8.5" y="7" width="12" height="16" rx="1.8" fill="#fff"/><path d="M11 11h7M11 14.5h7M11 18h4" stroke="#8DB9E8" stroke-width="1.6" stroke-linecap="round"/><path d="M5 8h2.4M5 13h2.4M5 18h2.4M5 23h2.4" stroke="#1D5AA3" stroke-width="1.6" stroke-linecap="round"/><g transform="rotate(40 23 17)"><rect x="20.5" y="6" width="5" height="17" rx="1.4" fill="url(#cr-nv-c2)" stroke="#D98917" stroke-width=".8"/><path d="M20.5 23h5l-2.5 4.5Z" fill="#FFE4BF" stroke="#D98917" stroke-width=".8" stroke-linejoin="round"/><rect x="20.5" y="5" width="5" height="3" rx="1" fill="#FF8C9E"/></g></svg>`,
    create: `<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="cr-nv-p1" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#8FE3FF"/><stop offset="1" stop-color="#2F80DD"/></linearGradient></defs><path d="M3.5 15.2L28 4.5 22.5 27.5 15.5 20Z" fill="#1F5FAE" transform="translate(0 1.6)"/><path d="M3.5 15.2L28 4.5 22.5 27.5 15.5 20Z" fill="url(#cr-nv-p1)"/><path d="M15.5 20L28 4.5 13 18.5Z" fill="#CDEFFF"/><path d="M13 18.5l2.5 1.5-1.8 6Z" fill="#2468B8"/></svg>`,
    achievement: `<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="cr-nv-a1" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#FFE68A"/><stop offset="1" stop-color="#FFA928"/></linearGradient></defs><path d="M9 18l-3.5 9 4.2-1.2 2.3 3.6L15 20Z" fill="#FF6B7D"/><path d="M23 18l3.5 9-4.2-1.2-2.3 3.6L17 20Z" fill="#4C9BF0"/><circle cx="16" cy="13.6" r="10" fill="#E38A12"/><circle cx="16" cy="12.4" r="10" fill="url(#cr-nv-a1)"/><circle cx="16" cy="12.4" r="6.8" fill="#FFF3C4"/><path d="M16 7.6l1.5 3 3.3.5-2.4 2.3.6 3.3-3-1.6-3 1.6.6-3.3-2.4-2.3 3.3-.5Z" fill="#F7A21B"/></svg>`,
    profile: `<svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="cr-nv-r1" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#E8DCFF"/><stop offset="1" stop-color="#B79BFF"/></linearGradient></defs><rect x="3" y="8.5" width="26" height="19" rx="3.6" fill="#8A6BE0"/><rect x="3" y="6.5" width="26" height="19" rx="3.6" fill="url(#cr-nv-r1)"/><rect x="12.5" y="3.5" width="7" height="5.5" rx="1.6" fill="#7E63D8"/><circle cx="10.8" cy="14.2" r="3" fill="#FF8FA8"/><path d="M6.2 22q.6-4.6 4.6-4.6t4.6 4.6Z" fill="#FF8FA8"/><path d="M18 13.4h7.5M18 17.4h7.5M18 21.2h4.8" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/></svg>`,
  };
}

function buildRedesignCss() {
  return `
/* ===== 课堂原地增量重构样式（双板块 / 可折叠左导航 / 问小蓝 / 拖拽分隔条 / 4主题三态过渡） ===== */
body[data-stage="explore"]{background:#f5f8fc}

/* 1) 顶栏双板块步骤胶囊：「1 知识探险」↔「2 动手造梦」 */
.lesson nav.segments{--count:2;width:min(336px,100%);grid-template-columns:repeat(2,minmax(0,1fr))}
.lesson nav.segments button[data-step="1"]{display:none!important}
.lesson nav.segments button[data-step="0"]{grid-column:1}
.lesson nav.segments button[data-step="2"]{grid-column:2}
.lesson nav.segments button[data-step="0"] b{background:var(--starry-mint,#43cdb1)}
.lesson nav.segments button[data-step="2"] b{background:var(--starry-brand,#2F80DD)}
.lesson nav.segments.is-tuning .thumb{opacity:.42}
.lesson nav.segments button:focus:not(:focus-visible){outline:none;box-shadow:none}
@media(min-width:1001px){
  header{grid-template-columns:minmax(max-content,1fr) minmax(300px,340px) minmax(max-content,1fr)}
  main{padding-left:max(34px,var(--side))}
}

/* 2) 课堂左侧可折叠左导航抽屉 */
#classroomNavToggle{
  position:fixed;left:0;top:50%;transform:translateY(-50%);z-index:26;
  width:22px;height:58px;padding:0;
  border-radius:0 13px 13px 0;
  background:linear-gradient(180deg,#ffffff,#f2f8fe);
  border:1.5px solid #cfe1ef;border-left:0;
  color:#2b6ca8;
  box-shadow:0 3px 0 #d5e5f2,3px 6px 16px #183d6b1c;
  transition:transform .18s ease,width .18s ease,background-color .16s ease,box-shadow .18s ease;
}
#classroomNavToggle:hover{width:26px;background:#eaf6ff;color:#1867a4}
#classroomNavToggle:active{transform:translateY(calc(-50% + 2px));box-shadow:0 1px 0 #d5e5f2}
#classroomNavToggle svg{width:15px;height:15px;stroke-width:2.5}
body.is-canvas-expanded #classroomNavToggle,
body.is-nav-open #classroomNavToggle{opacity:0;pointer-events:none;transform:translate(-8px,-50%)}

#classroomNavBackdrop{
  position:fixed;inset:69px 0 0 0;z-index:29;
  background:rgba(20,41,66,.16);backdrop-filter:blur(1.5px);
  opacity:0;pointer-events:none;transition:opacity .2s ease;
}
body.is-nav-open #classroomNavBackdrop{opacity:1;pointer-events:auto}

#classroomNavDrawer{
  position:fixed;top:69px;left:0;bottom:0;width:min(220px,78vw);z-index:30;
  background:#ffffff;border-right:1px solid #e7eaed;
  box-shadow:12px 0 36px #132e541c;
  padding:16px 14px 20px;
  display:flex;flex-direction:column;gap:14px;
  transform:translateX(-104%);pointer-events:none;
  transition:transform .22s cubic-bezier(.22,.8,.28,1);
}
body.is-nav-open #classroomNavDrawer{transform:translateX(0);pointer-events:auto}
.cr-drawer-head{
  display:flex;align-items:center;justify-content:space-between;
  padding:2px 4px 8px;border-bottom:1px solid #eef3f7;
}
.cr-drawer-head span{font-size:13px;font-weight:700;color:#627890;letter-spacing:.03em}
#classroomNavClose{
  width:32px;height:32px;border-radius:10px;
  background:#f4f8fc;border:1px solid #dce7f1;color:#3d5d7c;
}
#classroomNavClose:hover{background:#e7f4fe;color:#1967a4}
#classroomNavDrawer ul{list-style:none;padding:0;margin:0;display:grid;gap:10px}
.cr-nav-item{
  width:100%;height:48px;justify-content:flex-start;gap:11px;padding:0 12px;
  border-radius:13px;border:2px solid transparent;color:#34475c;font-size:16px;font-weight:600;
  transition:background-color .14s ease,border-color .14s ease,transform .12s ease;
}
.cr-nav-item:hover{background:#f5f9fc;color:#177ab9}
.cr-nav-item[aria-current="page"]{background:#f0faff;border-color:#bfe4f6;color:#1967a4;font-weight:700}
.cr-nav-ic{display:grid;place-items:center;width:30px;height:30px;flex:none;transition:transform .24s cubic-bezier(.3,1.5,.5,1)}
.cr-nav-item:hover .cr-nav-ic{transform:translateY(-2px) rotate(-5deg) scale(1.06)}

/* 3) 板块一「1 知识探险」(#example) 全幅模式（原生 9 页交互式 PPT）与可拖拽悬浮「问小蓝」+ 轻浮窗 */
body[data-stage="explore"] main{
  max-width:none;
  --side:0px;
  --bottom:0px;
  padding:0;
}
body[data-stage="explore"] main:before{display:none}
body[data-stage="explore"] .studio{
  grid-template-columns:minmax(0,1fr)!important;
  grid-template-rows:minmax(0,1fr)!important;
  grid-template-areas:"workspace"!important;
  column-gap:0!important;
  padding-top:0;
  height:calc(100dvh - 69px);
}
body[data-stage="explore"] .assistant,
body[data-stage="explore"] #splitResizer{
  display:none!important;
}
body[data-stage="explore"] #example{
  padding:0;
  gap:0;
  border:0;
  border-radius:0;
  background:#f5f8fc;
  box-shadow:none;
  display:flex;
  flex-direction:column;
  overflow:hidden;
}
body[data-stage="explore"] #example .deck,
body[data-stage="explore"] #example .pager{
  display:none!important;
}
.ppt-host{
  flex:1 1 auto;
  min-height:0;
  width:100%;
  background:#f5f8fc;
  position:relative;
}
#lesson1PptFrame{
  width:100%;
  height:100%;
  border:0;
  display:block;
  background:#f5f8fc;
}
body[data-stage="explore"] #example .study-footer{
  flex:0 0 auto;
  display:flex;
  align-items:center;
  justify-content:flex-end;
  padding:4px 20px 10px;
  background:#f5f8fc;
  min-height:56px;
}
body[data-stage="explore"] #exampleNext{
  min-height:44px;
  font-size:16px;
}
#exampleNext.is-ppt-complete{
  animation:cr-next-ready 1.9s ease-in-out infinite;
}
@keyframes cr-next-ready{
  0%,100%{filter:brightness(1);transform:translateY(0)}
  50%{filter:brightness(1.06);transform:translateY(-2px)}
}
#askBlueFab{
  position:fixed;left:0;top:0;z-index:36;
  width:78px;padding:2px;
  display:flex;flex-direction:column;align-items:center;gap:2px;
  background:transparent;border-radius:18px;
  cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;
  transition:filter .16s ease;
}
#askBlueFab:hover{filter:brightness(1.04)}
#askBlueFab.is-dragging{cursor:grabbing}
.ask-pet-bob{
  display:grid;place-items:center;
  animation:cr-pet-float 3.2s ease-in-out infinite;
  pointer-events:none;
}
#askBlueFab.is-dragging .ask-pet-bob{animation:none;transform:scale(1.07) rotate(-2deg)}
#askBlueFab img{
  width:66px;height:62px;object-fit:contain;pointer-events:none;
  filter:drop-shadow(0 6px 12px #265ea330);
}
.ask-pet-tag{
  font-size:12px;font-weight:700;line-height:1.2;
  padding:3px 10px;border-radius:999px;
  background:linear-gradient(135deg,#ffffff,#eaf6ff);
  border:1.5px solid #a6d7fa;color:#175d98;
  box-shadow:0 2px 0 #cce6fa,0 4px 10px #2b7bd620;
  pointer-events:none;white-space:nowrap;
}
@keyframes cr-pet-float{
  0%,100%{transform:translateY(0) rotate(0deg)}
  50%{transform:translateY(-5px) rotate(-2deg)}
}

#askBluePopover{
  position:fixed;left:24px;top:90px;z-index:38;
  width:min(360px,calc(100vw - 20px));
  max-height:min(430px,calc(100dvh - 96px));
  background:#ffffff;border:1.5px solid #cfe3f4;border-radius:22px;
  box-shadow:0 20px 54px #14335e2e,0 2px 10px #2f80dd14;
  display:flex;flex-direction:column;overflow:hidden;
  animation:cr-popover-in .2s cubic-bezier(.22,.85,.32,1) both;
}
@keyframes cr-popover-in{from{opacity:0;transform:translateY(10px) scale(.97)}}
.ask-head{
  display:flex;align-items:center;gap:10px;padding:12px 14px;
  background:linear-gradient(112deg,#e8f6ff,#eef0ff);border-bottom:1px solid #dfebf5;
}
.ask-head img{width:36px;height:36px;border-radius:50%;background:#fff;padding:2px;object-fit:contain;flex:none}
.ask-head-meta{min-width:0;flex:1}
.ask-head-meta strong{display:block;font-size:15px;color:#233e5c;line-height:1.25}
.ask-head-meta span{display:block;font-size:12px;color:#5a7590;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#askBlueClose{width:30px;height:30px;border-radius:9px;color:#5a7794;background:#ffffffb8}
#askBlueClose:hover{background:#fff;color:#1b68a6}
.ask-log{
  flex:1;min-height:130px;max-height:240px;overflow:auto;padding:12px 14px;
  display:flex;flex-direction:column;gap:10px;
  scrollbar-width:thin;scrollbar-color:#d4e2ee transparent;
}
.ask-msg{display:flex;gap:8px;align-items:flex-start;animation:st-msg-pop .22s ease both}
.ask-msg.me{justify-content:flex-end}
.ask-msg img{width:28px;height:28px;border-radius:50%;background:#e9f5ff;padding:2px;object-fit:contain;flex:none}
.ask-msg .ask-b{
  padding:9px 12px;border-radius:14px;font-size:14px;line-height:1.52;font-weight:400;
  max-width:85%;overflow-wrap:anywhere;
}
.ask-msg.bot .ask-b{background:#f3f7fb;color:#243e59;border-top-left-radius:4px}
.ask-msg.me .ask-b{background:#e5f4ff;color:#1d4e75;border-top-right-radius:4px}
.ask-chips{display:flex;flex-wrap:wrap;gap:6px;padding:0 14px 8px}
.ask-chips button{
  font-size:12px;padding:5px 10px;border-radius:999px;
  background:#f5f9fd;border:1px solid #d4e4f2;color:#32618e;font-weight:500;
}
.ask-chips button:hover{background:#e8f5ff;border-color:#84c9f6;color:#165c96}
#askBlueForm{
  display:flex;align-items:center;gap:8px;padding:10px 12px 12px;
  border-top:1px solid #ecf2f7;background:#fafcfe;
}
#askBlueInput{
  flex:1;min-width:0;height:38px;border:1.5px solid #dbe5ee;border-radius:11px;
  padding:0 11px;background:#fff;font-size:14px;color:#34475c;outline:none;
}
#askBlueInput:focus{border-color:#62BEEB}
#askBlueSend{
  flex:none;height:38px;padding:0 14px;border-radius:11px;
  background:#2F80DD;color:#fff;font-size:13px;font-weight:700;
  box-shadow:0 3px 0 #2163b0;
}
#askBlueSend:hover{background:#2574cf;color:#fff}
#askBlueSend:active{transform:translateY(2px);box-shadow:0 1px 0 #2163b0}
.ask-limit-note{padding:0 14px 8px;font-size:12px;color:#a85515;font-weight:500}

/* 4) 板块二「2 动手造梦」：可拖拽分隔条 + 240字不截断提示 + 三态画板 + 多主题场景 */
@media(min-width:1001px){
  body:not([data-stage="explore"]) .studio{
    --split-left:28%;
    grid-template-columns:var(--split-left,28%) 14px minmax(0,1fr);
    grid-template-areas:"chat splitter workspace";
    column-gap:3px;
  }
}
body.is-resizing,body.is-resizing *{cursor:col-resize!important;user-select:none!important}
#splitResizer{
  grid-area:splitter;align-self:stretch;display:flex;align-items:center;justify-content:center;
  cursor:col-resize;border-radius:9px;touch-action:none;position:relative;z-index:4;
}
#splitResizer::before{
  content:"";width:4px;height:46px;border-radius:99px;background:#d3e0ec;
  transition:background-color .16s ease,height .16s ease,width .16s ease;
}
#splitResizer:hover::before,#splitResizer.is-dragging::before{
  background:#62BEEB;height:68px;width:5px;
}
#splitResizer:focus-visible{outline:2px solid #62BEEB;outline-offset:1px}

#chatLimitHint{
  margin:8px 2px 0;padding:7px 11px;border-radius:10px;
  background:#fff6e2;border:1px solid #f4d38a;color:#845214;
  font-size:12.5px;line-height:1.45;font-weight:500;
}
#chatText.is-over-limit{border-color:#e59d2c!important;background:#fffdf6}

.surface{position:relative}

/* 去除右侧画板冗余栏：隐藏电脑/手机切换胶囊与浏览器红黄绿地址栏，画板直接铺满圆角容器 */
#editor .toolbar{display:flex!important;align-items:center;justify-content:space-between;gap:12px}
#editor .toolbar .devices{display:none!important}
#editor .browser-frame .window-bar{display:none!important}
#editor .artboard{--bar:0px}
#editor .browser-frame{border-radius:16px;border:1px solid #dbe6ea}
#editor .surface{border-radius:15px;overflow:hidden}

/* 三态① 生成前：清透星光蓝图待生成引导态 */
#blueprintOverlay{
  position:absolute;inset:0;z-index:6;
  display:flex;align-items:flex-start;justify-content:center;
  overflow-y:auto;overscroll-behavior:contain;
  padding:clamp(12px,2.6cqw,32px);
  background:
    linear-gradient(rgba(98,190,235,.08) 1px,transparent 1px) 0 0/26px 26px,
    linear-gradient(90deg,rgba(98,190,235,.08) 1px,transparent 1px) 0 0/26px 26px,
    radial-gradient(circle at 20% 18%,rgba(120,217,241,.28),transparent 46%),
    radial-gradient(circle at 82% 84%,rgba(166,138,245,.22),transparent 48%),
    rgba(244,250,255,.90);
  backdrop-filter:blur(7px);
  border-radius:inherit;
  animation:st-panel-in .24s ease both;
}
.bp-card{
  position:relative;max-width:460px;width:100%;margin:auto;
  background:rgba(255,255,255,.92);border:1.5px dashed #82c8f2;border-radius:22px;
  padding:clamp(18px,3cqw,28px) clamp(16px,2.8cqw,26px);text-align:center;
  box-shadow:0 16px 40px #1f5ca31a;
}
.bp-corner{position:absolute;width:14px;height:14px;border-color:#4aa1e4;border-style:solid;pointer-events:none}
.bp-corner.tl{top:10px;left:10px;border-width:2px 0 0 2px;border-radius:4px 0 0 0}
.bp-corner.tr{top:10px;right:10px;border-width:2px 2px 0 0;border-radius:0 4px 0 0}
.bp-corner.bl{bottom:10px;left:10px;border-width:0 0 2px 2px;border-radius:0 0 0 4px}
.bp-corner.br{bottom:10px;right:10px;border-width:0 2px 2px 0;border-radius:0 0 4px 0}
.bp-chip{
  display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;
  background:#eaf6ff;border:1px solid #bee1fa;color:#1b67a4;font-size:12.5px;font-weight:700;
}
.bp-icon{
  width:72px;height:72px;margin:14px auto 12px;border-radius:20px;
  background:linear-gradient(145deg,#eaf6ff,#f3eeff);border:1px solid #d4e8fa;
  display:grid;place-items:center;animation:cr-blueprint-pulse 3s ease-in-out infinite;
}
@keyframes cr-blueprint-pulse{50%{transform:translateY(-3px);box-shadow:0 10px 22px #2f80dd1f}}
.bp-card h3{font-size:clamp(19px,2.6cqw,24px);color:#233d5a;font-weight:700;margin-bottom:8px}
.bp-card p{font-size:clamp(13.5px,1.7cqw,15px);color:#4f6882;line-height:1.6;font-weight:400}
.bp-prompt-preview{
  margin-top:14px;padding:10px 14px;border-radius:13px;
  background:#f4f9fe;border:1px solid #dbeaf6;color:#27527c;
  font-size:13.5px;line-height:1.5;text-align:left;
}
.bp-prompt-preview strong{display:block;font-size:12px;color:#5c7a99;margin-bottom:3px}
.bp-tip{
  margin-top:12px;display:inline-flex;align-items:center;gap:6px;
  font-size:13px;color:#216fb2;font-weight:600;
}

/* 三态② 生成中：星启蓝白星光搭建过渡动画 (~950ms) */
#buildingOverlay{
  position:absolute;inset:0;z-index:7;
  display:flex;align-items:center;justify-content:center;padding:24px;
  background:
    radial-gradient(circle at 50% 42%,rgba(120,217,241,.28),transparent 55%),
    linear-gradient(145deg,#f3faff 0%,#e7f4ff 52%,#f1eeff 100%);
  border-radius:inherit;overflow:hidden;
}
.bld-stars{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.bld-stars i{
  position:absolute;width:8px;height:8px;border-radius:50%;
  background:radial-gradient(circle,#ffffff 20%,#78d9f1 70%,transparent 100%);
  animation:cr-star-float 1.1s ease-in-out infinite;
}
@keyframes cr-star-float{
  0%{opacity:.2;transform:translateY(10px) scale(.6)}
  50%{opacity:1;transform:translateY(-10px) scale(1.15)}
  100%{opacity:.2;transform:translateY(-22px) scale(.7)}
}
.bld-core{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;text-align:center;max-width:340px;width:100%}
.bld-rings{position:relative;width:118px;height:118px;display:grid;place-items:center;margin-bottom:16px}
.bld-ring{
  position:absolute;inset:0;border-radius:50%;
  border:3px solid transparent;border-top-color:#2F80DD;border-right-color:#78D9F1;
  animation:cr-orbit-spin .95s linear infinite;
}
.bld-ring.inner{
  inset:14px;border-width:2.5px;border-style:dashed;
  border-top-color:#A68AF5;border-left-color:#62BEEB;border-right-color:transparent;
  animation:cr-orbit-spin-rev 1.3s linear infinite;
}
@keyframes cr-orbit-spin{to{transform:rotate(360deg)}}
@keyframes cr-orbit-spin-rev{to{transform:rotate(-360deg)}}
.bld-badge{
  width:62px;height:62px;border-radius:50%;background:#ffffff;
  border:2px solid #c5e6fc;box-shadow:0 8px 24px #2f80dd26;
  display:grid;place-items:center;
}
.bld-badge img{width:44px;height:44px;object-fit:contain}
.bld-step-text{font-size:17px;font-weight:700;color:#214368;margin-bottom:10px}
.bld-bar{width:min(260px,100%);height:9px;border-radius:999px;background:#dcecf9;overflow:hidden;border:1px solid #c6e0f5}
.bld-bar-fill{width:0%;height:100%;border-radius:inherit;background:linear-gradient(90deg,#2F80DD 0%,#62BEEB 38%,#a6ecff 52%,#62BEEB 66%,#2F80DD 100%);background-size:200% 100%;animation:cr-bar-shimmer 1.5s linear infinite;transition:width .24s ease}
@keyframes cr-bar-shimmer{0%{background-position:100% 0}100%{background-position:-100% 0}}
.bld-sub{margin-top:8px;font-size:13px;color:#557291;font-weight:500}
#buildingOverlay{
  transition:opacity .32s cubic-bezier(.22,.8,.28,1),transform .32s cubic-bezier(.22,.8,.28,1);
  will-change:opacity,transform;
}
#buildingOverlay.is-exiting{opacity:0;transform:scale(1.02);pointer-events:none}

/* 三态③ 生成后：柔焦平滑揭晓 work-reveal */
.work-reveal{animation:work-reveal .38s cubic-bezier(.22,.8,.28,1) both}
@keyframes work-reveal{
  from{opacity:0;transform:scale(.982) translateY(7px);filter:blur(4px)}
  to{opacity:1;transform:scale(1) translateY(0);filter:blur(0)}
}

/* 画板首屏 100% 铺满 .surface 高度，消除底部露边 */
#space .night,#themeStage .night{height:max(100%,56cqw);min-height:100%}

/* 多主题交互舞台 (#themeStage) */
#themeStage{background:#1d2c60}
#themeStage .theme-sky{position:absolute;inset:0;width:100%;height:100%;z-index:-2;pointer-events:none}
#themeStage .theme-sky-layer{transition:filter .35s ease}
#themeStage.pink .theme-sky-layer{filter:hue-rotate(52deg) saturate(.92) brightness(1.18)}
#themeStage.sea .theme-sky-layer{filter:hue-rotate(-36deg) saturate(.96) brightness(1.06)}
#themeStage .theme-svg{width:100%;height:100%;display:block}
#themeStage .theme-hero-btn{
  position:absolute;left:50%;transform:translateX(-50%);top:27.5%;
  display:inline-flex;flex-direction:column;align-items:center;gap:1.6cqw;
  color:#fff;white-space:nowrap;z-index:2;
}
#themeStage .theme-hero-visual{width:21cqw;height:21cqw;display:grid;place-items:center;transition:transform .24s ease,filter .24s ease;filter:drop-shadow(0 0 1.4cqw #ffe28566)}
#themeStage .theme-hero-btn:hover .theme-hero-visual{transform:scale(1.05) rotate(-3deg)}
#themeStage.large .theme-hero-visual{transform:scale(1.14)}
#themeStage.small .theme-hero-visual{transform:scale(.78)}
#themeStage .theme-hero-btn.is-hero-burst .theme-hero-visual{transform:scale(1.12);filter:drop-shadow(0 0 2.4cqw #ffe89e)}
#themeStage .theme-hero-btn.is-hero-burst .theme-wheel-rot{animation-duration:1.1s}
#themeStage .theme-hero-btn.is-hero-burst .theme-mill-rot{animation-duration:.8s}
#themeStage .theme-hero-btn.is-hero-burst .theme-mushroom-lights{animation:cr-mushroom-glow .25s ease-in-out 2}
@keyframes cr-mushroom-glow{0%,100%{filter:brightness(1)}50%{filter:brightness(1.45) drop-shadow(0 0 8px #ffe484)}}
#themeStage .theme-hero-btn span{
  display:flex;align-items:center;gap:.7cqw;font-size:1.75cqw;
  background:#1f3264b5;border:1px solid #cce0ff6e;border-radius:4cqw;
  padding:.85cqw 1.7cqw;color:#fff8e4;backdrop-filter:blur(3px);
}
#themeStage .theme-hero-btn:hover span{background:#233978e6}
#themeStage .theme-hero-btn span svg{width:2cqw;height:2cqw}
#themeStage .theme-wheel-rot{transform-box:fill-box;transform-origin:center;animation:cr-wheel-spin 18s linear infinite}
@keyframes cr-wheel-spin{to{transform:rotate(360deg)}}
#themeStage .theme-mill-rot{transform-box:fill-box;transform-origin:center;animation:cr-windmill-spin 9s linear infinite}
@keyframes cr-windmill-spin{to{transform:rotate(360deg)}}
#themeStage .theme-train{animation:cr-train-glide 7.5s ease-in-out infinite alternate}
@keyframes cr-train-glide{0%{transform:translateX(-18px)}100%{transform:translateX(28px)}}
#themeStage .theme-balloon{animation:cr-balloon-float 5.2s ease-in-out infinite alternate}
@keyframes cr-balloon-float{0%{transform:translateY(0)}100%{transform:translateY(-9px)}}
#themeStage .theme-lantern{transform-box:fill-box;transform-origin:50% 0%;animation:cr-lantern-sway 4s ease-in-out infinite alternate}
@keyframes cr-lantern-sway{0%{transform:rotate(-4deg)}100%{transform:rotate(4deg)}}
#themeStage .theme-firefly{animation:cr-firefly-float 3.6s ease-in-out infinite alternate}
@keyframes cr-firefly-float{0%{transform:translate(0,0);opacity:.45}100%{transform:translate(6px,-10px);opacity:1}}
#themeStage .theme-intro{position:absolute;top:8.5%;left:0;width:100%;padding:0 6%;pointer-events:none;z-index:2}
#themeStage .theme-intro h2{color:#fffaf0;font:700 5cqw/1.32 Art,Mi,"PingFang SC",sans-serif;letter-spacing:.18cqw;text-shadow:0 .35cqw #16244f66}
#themeStage .theme-intro h2.long{font-size:4.1cqw}
#themeStage .theme-intro p{color:#e6f1ff;font-size:1.85cqw;margin-top:1.1cqw;font-weight:400;text-shadow:0 .2cqw #13224866}
#themeStage .theme-down{
  position:absolute;z-index:2;bottom:.8cqw;left:50%;transform:translateX(-50%);
  color:#e8f4ff;width:6cqw;height:4.2cqw;
}
#themeStage .theme-down svg{width:3.4cqw;height:3.4cqw}
#themeStage .theme-collection{
  display:flex;flex-direction:column;align-items:center;justify-content:center;
  min-height:calc(100cqh - 8cqw);padding:3cqw 6cqw 4.5cqw;
  background:radial-gradient(ellipse 85% 100% at 50% 104%,#31437d,#1a2959);
}
#themeStage .theme-collection h2{color:#fffaf0;font:700 3.5cqw/1.35 Art,Mi,"PingFang SC",sans-serif}
#themeStage .theme-shelf{width:100%;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2.6cqw;margin:2.8cqw 0}
#themeStage .theme-shelf button{
  display:flex;flex-direction:column;min-width:0;gap:1cqw;padding:1cqw 1cqw 1.25cqw;
  border-radius:1.8cqw;background:#fffdf7;box-shadow:0 .55cqw 0 #a9bbeb,0 1.1cqw 2cqw #0f1d493d;
  font:700 2cqw/1.38 Art,Mi,"PingFang SC",sans-serif;color:#283b70;
}
#themeStage .theme-shelf button:hover{transform:translateY(-.5cqw)}
#themeStage .theme-shelf-art{width:100%;aspect-ratio:10/7;border-radius:1cqw;overflow:hidden;background:#eaf2fd;display:grid;place-items:center}
#themeStage .theme-shelf-art svg{width:100%;height:100%}
#themeStage .theme-top-btn{gap:.42em;padding:.45em .9em;font-size:1.6cqw;border-radius:2em;color:#dce8ff}
#themeStage .theme-top-btn:hover{background:#ffffff1a}
#themeStage .theme-gallery{
  border-radius:inherit;position:absolute;inset:0;z-index:4;
  background:#0e1747c7;backdrop-filter:blur(8px);
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2.4cqw;
  animation:st-gal-in .22s ease-out both;
}
#themeStage .theme-gallery h2{color:#fffaf0;font:700 min(3.4cqw,7.6cqh)/1.3 Art,Mi,"PingFang SC",sans-serif}
#themeStage .theme-gal-line{width:100%;display:flex;align-items:center;justify-content:center;gap:3.6cqw}
#themeStage .theme-gallery button{color:#fff;background:#ffffff26;border-radius:50%;width:5cqw;height:5cqw}
#themeStage .theme-gallery button:hover{background:#ffffff5c}
#themeStage .theme-gallery button svg{width:54%;height:54%}
#themeStage .theme-gal-close{position:absolute;right:2.5cqw;top:2.5cqw}
#themeStage .theme-gal-card{background:#fff;padding:1.2cqw;border-radius:2cqw;color:#233764;width:min(49cqw,96cqh);overflow:hidden;text-align:center}
#themeStage .theme-gal-pic{width:100%;aspect-ratio:10/7;border-radius:1.3cqw;overflow:hidden;background:#eef4fb}
#themeStage .theme-gal-pic svg{width:100%;height:100%}
#themeStage .theme-gal-cap{font-size:1.8cqw;font-weight:700;margin-top:.9cqw;color:#233764}
#themeStage .theme-gal-desc{font-size:1.45cqw;font-weight:400;margin-top:.35cqw;color:#556f8c}

/* 真实 16 模板隔离运行舞台 */
.bp-cover-wrap{width:136px;height:78px;margin:10px auto 8px;border-radius:12px;overflow:hidden;border:2px solid #cbe6f7;box-shadow:0 6px 16px #2f80dd1a;background:#eef6fc}
.bp-cover-img{width:100%;height:100%;object-fit:cover;display:block}
#themeStage.is-real-template{display:flex;flex-direction:column;background:#0f1d3a}
#themeStage .real-tpl-bar{flex:none;height:40px;padding:0 12px;display:flex;align-items:center;justify-content:space-between;gap:8px;background:#ffffffeb;backdrop-filter:blur(8px);border-bottom:1px solid #d7e7f5;color:#213750;z-index:4}
#themeStage .real-tpl-meta{display:inline-flex;align-items:center;gap:8px;min-width:0}
#themeStage .real-tpl-title{font-size:13.5px;font-weight:800;color:#1f3854;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px}
#themeStage .real-tpl-arch{font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;background:#eaf6fe;color:#1c66a4;border:1px solid #bfe3f7;white-space:nowrap}
#themeStage .real-tpl-actions{display:inline-flex;align-items:center;gap:6px;flex:none}
#themeStage .real-tpl-btn{height:27px;padding:0 10px;border-radius:999px;background:#f2f8fe;border:1px solid #c7e2f5;color:#1d64a4;font-size:12px;font-weight:700;white-space:nowrap}
#themeStage .real-tpl-btn:hover{background:#2f80dd;border-color:#2f80dd;color:#ffffff}
#themeStage .real-tpl-btn.is-primary{background:#267ee1;border-color:#1d6bc6;color:#ffffff}
#themeStage .real-tpl-btn.is-primary:hover{background:#348ceb}
#themeStage .real-tpl-viewport{position:relative;flex:1;min-height:0;width:100%;background:#101c34;overflow:hidden}
#themeStage .real-tpl-frame{width:100%;height:100%;border:0;display:block;background:#ffffff}
#themeStage.pink .real-tpl-frame{filter:hue-rotate(28deg) saturate(1.06)}
#themeStage.sea .real-tpl-frame{filter:hue-rotate(-24deg) saturate(1.04)}
#themeStage .real-tpl-state{position:absolute;inset:0;display:grid;place-items:center;padding:20px;background:linear-gradient(160deg,#eef7fe,#f8fbff);color:#243952;text-align:center;z-index:3}
#themeStage .real-tpl-card{max-width:380px;padding:20px 22px;border-radius:16px;background:#ffffff;border:1.5px solid #d5e8f7;box-shadow:0 12px 30px #2157941a}
#themeStage .real-tpl-card h4{font-size:16px;font-weight:800;margin-bottom:8px;color:#1f3854}
#themeStage .real-tpl-card p{font-size:13px;line-height:1.55;color:#516a82;margin-bottom:14px}
#themeStage .real-tpl-card-btns{display:flex;justify-content:center;gap:8px;flex-wrap:wrap}
#themeStage .real-tpl-streaks{position:absolute;inset:0;pointer-events:none;z-index:2;overflow:hidden}

@container (max-aspect-ratio: 1/1){
  #themeStage .night{height:clamp(163cqw,100cqh,225cqw)}
  #themeStage .theme-intro{top:15%;padding:0 6%}
  #themeStage .theme-intro h2{font-size:9.2cqw}
  #themeStage .theme-intro h2.long{font-size:7.6cqw}
  #themeStage .theme-intro p{margin:2.8cqw auto;font-size:4.3cqw;max-width:86%}
  #themeStage .theme-hero-btn{top:41%;gap:7cqw}
  #themeStage .theme-hero-visual{width:50cqw;height:50cqw}
  #themeStage .theme-hero-btn span{font-size:4.3cqw;gap:2cqw;padding:2.4cqw 4.8cqw;border-radius:10cqw}
  #themeStage .theme-hero-btn span svg{width:5.2cqw;height:5.2cqw}
  #themeStage .theme-down{bottom:3cqw;width:16cqw;height:11cqw}
  #themeStage .theme-down svg{width:9cqw;height:9cqw}
  #themeStage .theme-collection{padding:5cqw 10cqw 8cqw}
  #themeStage .theme-collection h2{font-size:7.6cqw}
  #themeStage .theme-shelf{grid-template-columns:minmax(0,1fr);gap:8cqw;margin:7cqw 0}
  #themeStage .theme-shelf button{gap:3cqw;padding:3cqw 3cqw 3.5cqw;border-radius:5cqw;font-size:5.5cqw}
  #themeStage .theme-top-btn{font-size:4cqw}
  #themeStage .theme-gallery h2{font-size:7.6cqw}
  #themeStage .theme-gallery button{width:10cqw;height:10cqw}
  #themeStage .theme-gal-card{width:74cqw;padding:2.8cqw}
  #themeStage .theme-gal-cap{font-size:4.2cqw}
  #themeStage .theme-gal-desc{font-size:3.4cqw}
}

/* 5) 三视口适配：1440x900 / 1280x720 / 390x844 */
@media(max-height:790px) and (min-width:1001px){
  body[data-stage="explore"] main{padding:0}
  body[data-stage="explore"] .studio{height:calc(100dvh - 69px)}
  body[data-stage="explore"] #example{padding:0;gap:0}
  body[data-stage="explore"] #example .study-footer{padding:3px 20px 8px;min-height:52px}
  body[data-stage="explore"] .study-footer .v2-button-large{min-height:42px;font-size:15.5px}
}
@media(max-width:1000px){
  #splitResizer{display:none!important}
  body[data-stage="explore"] main{padding:0}
  body[data-stage="explore"] .studio{height:calc(100dvh - var(--explore-header-h, 108px));min-height:460px}
  #classroomNavToggle{top:56%;height:48px;width:20px}
}
@media(max-width:720px){
  #blueprintOverlay{padding:8px 10px}
  .bp-card{padding:11px 14px;border-radius:16px}
  .bp-corner{width:10px;height:10px}
  .bp-corner.tl{top:7px;left:7px}.bp-corner.tr{top:7px;right:7px}
  .bp-corner.bl{bottom:7px;left:7px}.bp-corner.br{bottom:7px;right:7px}
  .bp-chip{padding:3px 9px;font-size:11px;gap:4px}
  .bp-chip svg{width:12px;height:12px}
  .bp-icon{width:38px;height:38px;margin:6px auto 5px;border-radius:11px}
  .bp-icon img,.bp-icon svg{width:28px!important;height:28px!important}
  .bp-card h3{font-size:16px;margin-bottom:3px;line-height:1.25}
  .bp-card p{font-size:12px;line-height:1.4}
  .bp-prompt-preview{margin-top:6px;padding:7px 10px;border-radius:10px;font-size:12px;line-height:1.38}
  .bp-prompt-preview strong{font-size:11px;margin-bottom:2px}
  .bp-tip{margin-top:6px;font-size:11.5px}
}
@media(max-width:570px){
  body[data-stage="explore"] #example .study-footer{
    flex-direction:row;align-items:center;justify-content:flex-start;
    padding:18px 82px 12px 12px;gap:8px;min-height:80px;
  }
  body[data-stage="explore"] #exampleNext{width:100%;min-height:44px;font-size:15px}
  #askBlueFab{width:62px}
  #askBlueFab img{width:46px;height:42px}
  .ask-pet-tag{font-size:10.5px;padding:2px 7px}
}
/* 6) 左侧 5 轮对话式提示词填空与清晰创作清单 */
#qaProgressBar{
  display:flex;align-items:center;justify-content:space-between;gap:6px;
  margin:0 12px 6px;padding:6px 10px;border-radius:12px;
  background:linear-gradient(180deg,#f2f8ff,#e8f3ff);
  border:1px solid #cde2f7;font-size:12px;color:#27588c;
  flex:0 0 auto;flex-wrap:wrap;
}
.qa-prog-left{display:flex;align-items:center;gap:6px;min-width:0;flex:1 1 auto}
.qa-prog-text{font-weight:700;white-space:nowrap}
.qa-prog-dots{display:inline-flex;align-items:center;gap:3px;flex:0 0 auto}
.qa-prog-dots i{width:6px;height:6px;border-radius:999px;background:#c5ddf5;transition:background-color .18s ease,width .18s ease}
.qa-prog-dots i.is-done{background:#43cdb1}
.qa-prog-dots i.is-now{width:14px;background:#2f80dd}
.qa-skip-all{
  border:1px solid #c9dff5;background:#ffffffcc;color:#35699e;font-size:11px;font-weight:700;
  padding:2px 8px;border-radius:999px;white-space:nowrap;cursor:pointer;flex:0 0 auto;
}
.qa-skip-all:hover{background:#ffffff;color:#1d5ca0;border-color:#8fc0f0}

.qa-card-wrap{
  margin:4px 0 8px 0;padding:11px 12px;border-radius:16px;
  background:#ffffff;border:1.5px solid #d5e6f7;
  box-shadow:0 4px 14px #1d4e8910;
  display:flex;flex-direction:column;gap:9px;
  animation:st-msg-pop .24s cubic-bezier(.24,1.25,.5,1) both;
}
.qa-card-wrap.is-settled{display:none}
.qa-sec-title{font-size:12px;font-weight:700;color:#2f5c8a;display:flex;align-items:center;justify-content:space-between;gap:6px}
.qa-sec-sub{font-size:11px;font-weight:500;color:#6c88a6}
.qa-chips{display:flex;flex-wrap:wrap;gap:6px}
.qa-chip{
  display:inline-flex;align-items:center;gap:5px;
  padding:5px 10px;border-radius:999px;
  background:#f4f9ff;border:1.5px solid #cfe2f5;
  color:#25496e;font-size:12px;font-weight:600;line-height:1.25;
  cursor:pointer;transition:background-color .14s ease,border-color .14s ease,color .14s ease,transform .12s ease;
}
.qa-chip:hover{background:#e7f3ff;border-color:#93c2f0}
.qa-chip.is-on{
  background:#2f80dd;border-color:#236bbf;color:#ffffff;
  box-shadow:0 2px 0 #1f5fa9;
}
.qa-color-dot{
  width:10px;height:10px;border-radius:999px;border:1px solid #00000024;flex:0 0 auto;
}
.qa-chip.is-on .qa-color-dot{border-color:#ffffffaa}

.qa-mini-fields{display:flex;flex-direction:column;gap:7px}
.qa-mini-field{display:flex;flex-direction:column;gap:3px}
.qa-mini-field label{font-size:11.5px;font-weight:600;color:#4a6b8c}
.qa-mini-field input,.qa-mini-field textarea{
  width:100%;padding:7px 10px;border-radius:10px;
  border:1.5px solid #d4e4f4;background:#f9fcff;
  color:#1f3854;font:inherit;font-size:12.5px;line-height:1.4;
  outline:none;transition:border-color .15s ease,background-color .15s ease;
}
.qa-mini-field input:focus,.qa-mini-field textarea:focus{border-color:#2f80dd;background:#ffffff}
.qa-mini-field textarea{resize:vertical;min-height:54px}
.qa-hint{font-size:11.5px;line-height:1.45;color:#5e7c9b;margin:0}

.qa-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding-top:2px}
.qa-btn-primary{
  flex:1 1 auto;min-height:36px;padding:7px 13px;border-radius:12px;border:0;
  background:linear-gradient(180deg,#479bf2,#2f80dd);color:#fff;
  font-size:13px;font-weight:700;box-shadow:0 3px 0 #1f62b0;cursor:pointer;
}
.qa-btn-primary:hover{filter:brightness(1.04)}
.qa-btn-primary:active{transform:translateY(1px);box-shadow:0 1px 0 #1f62b0}
.qa-btn-ghost{
  min-height:36px;padding:7px 11px;border-radius:12px;
  background:#f1f7fd;border:1.5px solid #cfe2f5;color:#335d88;
  font-size:12.5px;font-weight:600;cursor:pointer;
}
.qa-btn-ghost:hover{background:#e4f1fd}

/* 第 5 轮：我的创作清单（清晰可读 + 单项改这里） */
.qa-summary-list{display:flex;flex-direction:column;gap:7px}
.qa-sum-block{
  padding:8px 10px;border-radius:12px;background:#f7fbff;border:1px solid #d8e8f8;
  display:flex;flex-direction:column;gap:4px;
}
.qa-sum-head{display:flex;align-items:center;justify-content:space-between;gap:6px}
.qa-sum-head strong{font-size:12px;color:#235180}
.qa-edit-btn{
  border:1px solid #bdd9f5;background:#ffffff;color:#2a6db8;
  font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;cursor:pointer;
}
.qa-edit-btn:hover{background:#e9f4ff;border-color:#7bb5ec}
.qa-sum-rows{display:flex;flex-direction:column;gap:2px;font-size:12px;line-height:1.45;color:#2b4764}
.qa-sum-row span{color:#6683a2}
.qa-sum-empty{color:#8aa2bc;font-style:normal}

.bp-tags{display:flex;flex-wrap:wrap;justify-content:center;gap:5px;margin-top:8px}
.bp-tag{
  display:inline-flex;align-items:center;padding:3px 9px;border-radius:999px;
  background:#edf6ff;border:1px solid #c9e1f8;color:#265b91;font-size:11.5px;font-weight:600;
}

@media(max-width:570px){
  .qa-card-wrap{margin-left:0}
}
@media(prefers-reduced-motion:reduce){
  .ask-pet-bob,.bld-bar-fill,.bp-icon,.bld-stars i,.bld-ring,#buildingOverlay,#themeStage .theme-sky-layer,#themeStage .theme-wheel-rot,#themeStage .theme-mill-rot,#themeStage .theme-train,#themeStage .theme-balloon,#themeStage .theme-lantern,#themeStage .theme-firefly,#themeStage .theme-mushroom-lights,.work-reveal,.qa-card-wrap{
    animation:none!important;transition:none!important;
  }
}
`;
}

function buildRedesignJs(assets) {
  const serializedThemes = JSON.stringify(THEMES).replace(/<\/script>/gi, '<\\/script>');
  const serializedRealTemplates = JSON.stringify(REAL_TEMPLATES).replace(/<\/script>/gi, '<\\/script>');
  const serializedPromptConfig = JSON.stringify(PROMPT_CONFIG).replace(/<\/script>/gi, '<\\/script>');
  const serializedFace = JSON.stringify(assets.face);
  const serializedHand = JSON.stringify(assets.hand);
  const serializedDown = JSON.stringify(assets.down);
  const serializedUp = JSON.stringify(assets.up);
  const serializedClose = JSON.stringify(assets.close);
  const serializedPrev = JSON.stringify(assets.prev);
  const serializedNext = JSON.stringify(assets.next);
  const serializedSpark = JSON.stringify(assets.spark || '');

  return `
/* ===== 课堂原地增量重构逻辑 ===== */
;(function(){
  const THEME_MAP = ${serializedThemes};
  const REAL_TEMPLATE_MAP = ${serializedRealTemplates};
  const PROMPT_CFG = ${serializedPromptConfig};
  const PROMPT_FIELDS = PROMPT_CFG.fieldByKey || {};
  const PROMPT_REFS = PROMPT_CFG.refMap || {};
  const ARCH_TITLES = {
    A01: '创意个人网页',
    A02: '3D 沉浸式空间',
    A03: '载具地图探索',
    A04: '2D 像素探索',
  };
  const TRACE_STORAGE_KEY = 'starry_prompt_traces_v1';
  const QA_DRAFT_STORAGE_KEY = 'starry_prompt_qa_draft_v1';
  const LEGACY_TO_REAL = {
    'space-gallery': 'galaxy',
    'dream-city': 'city',
    'star-farm': 'farm',
    'fantasy-forest': 'magic',
  };
  const REAL_STORAGE_SHIM = '<script>(function(){function mem(){let s=Object.create(null);return {getItem:k=>Object.prototype.hasOwnProperty.call(s,k)?s[k]:null,setItem:(k,v)=>{s[k]=String(v)},removeItem:k=>{delete s[k]},clear:()=>{s=Object.create(null)},key:i=>Object.keys(s)[i]??null,get length(){return Object.keys(s).length}}}for(const k of [\\'localStorage\\',\\'sessionStorage\\']){try{Object.defineProperty(window,k,{value:mem(),configurable:true})}catch(e){}}})();<\\/script>';
  const REAL_CSP_META = '<meta http-equiv="Content-Security-Policy" content="default-src \\'none\\';script-src \\'unsafe-inline\\' \\'unsafe-eval\\' blob:;style-src \\'unsafe-inline\\';img-src data: blob:;font-src data:;media-src data: blob:;connect-src \\'none\\';worker-src blob:;base-uri \\'none\\';form-action \\'none\\'">';
  function isolateRealTemplateHtml(html){
    const stripped = String(html || '').replace(/<link\\b[^>]*(?:href\\s*=\\s*["']https?:\\/\\/)[^>]*>/gi, '');
    const tag = REAL_CSP_META + REAL_STORAGE_SHIM;
    if(/<head\\b[^>]*>/i.test(stripped)) return stripped.replace(/<head\\b[^>]*>/i, (m) => m + tag);
    return stripped.replace(/<!doctype[^>]*>/i, (m) => m + '<head>' + tag + '</head>');
  }
  function hasWebGL2Support(){
    try{
      const c = document.createElement('canvas');
      return Boolean(c && c.getContext && c.getContext('webgl2'));
    }catch{
      return false;
    }
  }
  const realHtmlCache = new Map();
  let mountedRealTplId = '';
  let realLoadSeq = 0;
  let realWebglBypassed = new Set();
  let agentLiveWorks = [];
  let activeAgentWorkIdx = -1;
  let mountedAgentWorkKey = '';
  let agentReqSeq = 0;
  const pendingAgentReqs = new Map();
  const FACE_SRC = ${serializedFace};
  const HAND_SVG = ${serializedHand};
  const DOWN_SVG = ${serializedDown};
  const UP_SVG = ${serializedUp};
  const CLOSE_SVG = ${serializedClose};
  const PREV_SVG = ${serializedPrev};
  const NEXT_SVG = ${serializedNext};
  const SPARK_SVG = ${serializedSpark};
  const THEME_STORAGE_KEY = 'starry_selected_theme_v1';
  const REDUCED_MOTION = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const navEl = $('.lesson nav.segments');
  const studioEl = $('.studio');
  const surfaceEl = $('#editor .surface');
  const blueprintEl = $('#blueprintOverlay');
  const buildingEl = $('#buildingOverlay');
  const themeStageEl = $('#themeStage');
  const chatLimitHintEl = $('#chatLimitHint');
  const navToggleBtn = $('#classroomNavToggle');
  const navDrawerEl = $('#classroomNavDrawer');
  const navBackdropEl = $('#classroomNavBackdrop');
  const navCloseBtn = $('#classroomNavClose');
  const askFabEl = $('#askBlueFab');
  const askPopEl = $('#askBluePopover');
  const askLogEl = $('#askBlueLog');
  const askInputEl = $('#askBlueInput');
  const askFormEl = $('#askBlueForm');
  const askCloseEl = $('#askBlueClose');
  const askLimitEl = $('#askBlueLimit');
  const splitResizerEl = $('#splitResizer');

  let activeThemeId = 'space-gallery';
  let activeRealId = null;
  let pendingBlueprint = false;
  let pendingReveal = false;
  let isBuilding = false;
  let buildTimerIds = [];
  let lastHydratedToken = '';
  let currentAskIdx = 0;

  function getActiveThemeMeta(){
    if(activeRealId && REAL_TEMPLATE_MAP[activeRealId]) return REAL_TEMPLATE_MAP[activeRealId];
    return THEME_MAP[activeThemeId] || THEME_MAP['space-gallery'];
  }

  /* ---------- 1. 工具：主题识别（优先 16 真模板，兼容旧 4 主题/字符串/对象） ---------- */
  function resolveThemeId(raw){
    if(!raw) return null;
    let val = raw;
    if(typeof raw === 'string'){
      const t = raw.trim();
      if(!t) return null;
      if(t.startsWith('{')){
        try{ val = JSON.parse(t); }catch{ val = t; }
      }else{
        val = t;
      }
    }
    const candidate = typeof val === 'object' && val !== null
      ? (val.themeId || val.id || val.theme || val.key || val.slug || val.name || val.label || '')
      : String(val);
    const exact = String(candidate).trim();
    const s = exact.toLowerCase();
    if(REAL_TEMPLATE_MAP[exact]) return exact;
    if(REAL_TEMPLATE_MAP[s]) return s;
    if(LEGACY_TO_REAL[s] && REAL_TEMPLATE_MAP[LEGACY_TO_REAL[s]]) return LEGACY_TO_REAL[s];
    for(const tpl of Object.values(REAL_TEMPLATE_MAP)){
      if(tpl.label === exact) return tpl.id;
    }
    if(s === 'space-gallery' || s.includes('space') || s.includes('太空')) return REAL_TEMPLATE_MAP['galaxy'] ? 'galaxy' : 'space-gallery';
    if(s === 'dream-city' || s.includes('city') || s.includes('梦想') || s.includes('造梦') || s.includes('城市') || s.includes('都市')) return REAL_TEMPLATE_MAP['city'] ? 'city' : 'dream-city';
    if(s === 'star-farm' || s.includes('farm') || s.includes('农场') || s.includes('牧场')) return REAL_TEMPLATE_MAP['farm'] ? 'farm' : 'star-farm';
    if(s === 'fantasy-forest' || s.includes('forest') || s.includes('森林') || s.includes('蘑菇')) return REAL_TEMPLATE_MAP['magic'] ? 'magic' : 'fantasy-forest';
    return null;
  }

  function extractCustomPrompt(raw){
    if(!raw) return '';
    let val = raw;
    if(typeof raw === 'string' && raw.trim().startsWith('{')){
      try{ val = JSON.parse(raw); }catch{ return ''; }
    }
    if(val && typeof val === 'object'){
      const p = val.prompt || val.defaultPrompt || val.starterPrompt || '';
      return typeof p === 'string' ? p.trim() : '';
    }
    return '';
  }

  function extractThemeToken(raw){
    if(!raw) return '';
    if(typeof raw === 'string') return raw.trim();
    try{ return JSON.stringify(raw); }catch{ return String(raw); }
  }

  /* ---------- 2. 主题 SVG 艺术场景生成（所有梯度/滤镜/裁剪 ID 均带全局递增后缀，运行时绝不重名） ---------- */
  let svgUid = 0;
  function svgTwinkle(x, y, s, fill, op){
    return '<path transform="translate(' + x + ' ' + y + ') scale(' + s + ')" fill="' + fill + '" opacity="' + (op ?? 0.9) + '" d="M0-1Q.13-.12 .78 0Q.13 .12 0 1Q-.13 .12-.78 0Q-.13-.12 0-1"/>';
  }
  function themeBackdropSvg(themeId){
    const uid = ++svgUid;
    if(themeId === 'dream-city'){
      const idSky = 'cr-city-sky-' + uid;
      const idGlow = 'cr-city-glow-' + uid;
      const idTowerGlow = 'cr-city-tglow-' + uid;
      const idTower = 'cr-city-tower-' + uid;
      const idRail = 'cr-city-rail-' + uid;
      const idTrain = 'cr-city-train-' + uid;
      const idBal = 'cr-city-bal-' + uid;
      const idDome = 'cr-city-dome-' + uid;
      return '<svg class="theme-sky theme-svg" viewBox="0 0 960 540" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
        '<defs>' +
          '<linearGradient id="' + idSky + '" x1="0" y1="0" x2=".2" y2="1"><stop stop-color="#152354"/><stop offset=".55" stop-color="#29438f"/><stop offset="1" stop-color="#6273c7"/></linearGradient>' +
          '<radialGradient id="' + idGlow + '" cx=".5" cy=".55" r=".5"><stop stop-color="#8be0ff" stop-opacity=".34"/><stop offset="1" stop-color="#6273c7" stop-opacity="0"/></radialGradient>' +
          '<radialGradient id="' + idTowerGlow + '" cx=".5" cy=".5" r=".5"><stop stop-color="#9fe8ff" stop-opacity=".46"/><stop offset="1" stop-color="#6273c7" stop-opacity="0"/></radialGradient>' +
          '<linearGradient id="' + idTower + '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#9ce8ff"/><stop offset=".5" stop-color="#5d8fe8"/><stop offset="1" stop-color="#314998"/></linearGradient>' +
          '<linearGradient id="' + idRail + '" x1="0" y1="0" x2="1" y2="0"><stop stop-color="#57b6f2" stop-opacity=".38"/><stop offset=".5" stop-color="#90e6ff" stop-opacity=".82"/><stop offset="1" stop-color="#57b6f2" stop-opacity=".38"/></linearGradient>' +
          '<linearGradient id="' + idTrain + '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#eef8ff"/><stop offset="1" stop-color="#a8d5ff"/></linearGradient>' +
          '<linearGradient id="' + idBal + '" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ff9cbb"/><stop offset=".5" stop-color="#ffd97e"/><stop offset="1" stop-color="#8de2ff"/></linearGradient>' +
          '<linearGradient id="' + idDome + '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#8ef2df" stop-opacity=".78"/><stop offset="1" stop-color="#4e89db" stop-opacity=".55"/></linearGradient>' +
        '</defs>' +
        '<g class="theme-sky-layer">' +
          '<rect width="960" height="540" fill="url(#' + idSky + ')"/>' +
          '<ellipse cx="480" cy="316" rx="430" ry="250" fill="url(#' + idGlow + ')"/>' +
          '<circle cx="804" cy="198" r="118" fill="url(#' + idTowerGlow + ')"/>' +
          '<g fill="#fff6cf" opacity=".84">' +
            '<circle cx="98" cy="72" r="2.2"/><circle cx="212" cy="108" r="1.6"/><circle cx="330" cy="48" r="2"/><circle cx="642" cy="54" r="2.2"/><circle cx="748" cy="86" r="1.8"/><circle cx="888" cy="58" r="2.3"/><circle cx="702" cy="142" r="1.6"/><circle cx="52" cy="194" r="1.8"/>' +
          '</g>' +
          svgTwinkle(86, 126, 7, '#ffe694', 0.9) +
          svgTwinkle(254, 72, 6, '#aee2ff', 0.85) +
          svgTwinkle(714, 76, 8, '#ffe694', 0.9) +
          svgTwinkle(892, 134, 6, '#aee2ff', 0.85) +
          '<path d="M0 338 Q120 302 250 334 T510 326 T765 316 T960 332 V420 H0Z" fill="#7080d0" opacity=".32"/>' +
          '<path d="M0 364 Q165 330 330 362 T660 352 T960 342 V440 H0Z" fill="#4f63b6" opacity=".38"/>' +
        '</g>' +
        '<g class="theme-fg-layer">' +
          '<g transform="translate(106 132) scale(.56)">' +
            '<g class="theme-balloon">' +
              '<path d="M0-40 C26-40 34-12 20 14 L10 24 H-10 L-20 14 C-34-12 -26-40 0-40Z" fill="#8ee5cf"/>' +
              '<path d="M0-40 C12-40 16-12 10 14 L5 24 H-5 L-10 14 C-16-12 -12-40 0-40Z" fill="#c7b6ff"/>' +
              '<path d="M-8 24 L-6 36 M8 24 L6 36" stroke="#dbeeff" stroke-width="2"/>' +
              '<rect x="-10" y="36" width="20" height="13" rx="4" fill="#ffd98c"/>' +
            '</g>' +
          '</g>' +
          '<g transform="translate(194 188)">' +
            '<g class="theme-balloon">' +
              '<ellipse cx="0" cy="-10" rx="42" ry="44" fill="#ffe794" opacity=".18"/>' +
              '<path d="M0-44 C30-44 38-14 22 15 L12 26 H-12 L-22 15 C-38-14 -30-44 0-44Z" fill="url(#' + idBal + ')"/>' +
              '<path d="M-14-41 C-8-20 -7 2 -6 26 M14-41 C8-20 7 2 6 26" fill="none" stroke="#fff7e2" stroke-width="2" opacity=".75"/>' +
              '<path d="M-9 26 L-7 39 M9 26 L7 39" stroke="#e4efff" stroke-width="1.8"/>' +
              '<rect x="-12" y="39" width="24" height="15" rx="4" fill="#f7c873" stroke="#d89238" stroke-width="1.5"/>' +
              '<rect x="-6" y="42" width="12" height="7" rx="2" fill="#fff7c9"/>' +
            '</g>' +
          '</g>' +
          '<g opacity=".96">' +
            '<rect x="28" y="302" width="72" height="238" rx="10" fill="#2b4086"/>' +
            '<rect x="112" y="252" width="84" height="288" rx="12" fill="#3751a4"/>' +
            '<path d="M126 252 L154 226 L182 252Z" fill="#5982db"/>' +
            '<path d="M210 382 Q248 334 286 382 V540 H210Z" fill="url(#' + idDome + ')" stroke="#aeefff" stroke-width="2"/>' +
            '<path d="M222 382 Q248 348 274 382" fill="none" stroke="#ffd885" stroke-width="2.5" opacity=".85"/>' +
            '<circle cx="236" cy="404" r="6" fill="#ff9ac4"/><circle cx="256" cy="400" r="7" fill="#ffe47a"/><circle cx="248" cy="414" r="5" fill="#82f2c8"/>' +
          '</g>' +
          '<g>' +
            '<rect x="658" y="318" width="72" height="222" rx="10" fill="#293d80"/>' +
            '<rect x="854" y="286" width="78" height="254" rx="10" fill="#2d438a"/>' +
            '<path d="M776 340 L792 152 H816 L832 340Z" fill="url(#' + idTower + ')"/>' +
            '<rect x="758" y="330" width="92" height="210" rx="12" fill="#3650a3"/>' +
            '<ellipse cx="804" cy="216" rx="34" ry="12" fill="#9ee8ff" stroke="#ffffff" stroke-width="2"/>' +
            '<rect x="786" y="204" width="36" height="12" rx="6" fill="#fff3b5"/>' +
            '<path d="M804 152 V124" stroke="#bff0ff" stroke-width="3" stroke-linecap="round"/>' +
            svgTwinkle(804, 118, 12, '#ffe98a', 1) +
            '<g fill="#d9eeff" opacity=".92">' +
              '<circle cx="752" cy="342" r="20"/><circle cx="780" cy="336" r="24"/><circle cx="814" cy="338" r="22"/><circle cx="844" cy="344" r="18"/>' +
            '</g>' +
          '</g>' +
          '<g fill="#ffe48f" opacity=".9">' +
            '<rect x="44" y="328" width="12" height="16" rx="3"/><rect x="68" y="328" width="12" height="16" rx="3"/><rect x="44" y="358" width="12" height="16" rx="3"/><rect x="68" y="358" width="12" height="16" rx="3"/>' +
            '<rect x="130" y="278" width="15" height="20" rx="4"/><rect x="160" y="278" width="15" height="20" rx="4"/><rect x="130" y="314" width="15" height="20" rx="4"/><rect x="160" y="314" width="15" height="20" rx="4"/>' +
            '<rect x="676" y="344" width="12" height="16" rx="3"/><rect x="700" y="344" width="12" height="16" rx="3"/>' +
            '<rect x="776" y="366" width="15" height="20" rx="4"/><rect x="812" y="366" width="15" height="20" rx="4"/>' +
            '<rect x="872" y="314" width="14" height="18" rx="3"/><rect x="898" y="314" width="14" height="18" rx="3"/><rect x="872" y="348" width="14" height="18" rx="3"/><rect x="898" y="348" width="14" height="18" rx="3"/>' +
          '</g>' +
          '<path d="M0 482 Q240 468 480 478 T960 472 V540 H0Z" fill="#213372"/>' +
          '<g fill="#182759" opacity=".88">' +
            '<path d="M40 540 V504 A26 22 0 0 1 92 504 V540Z"/><path d="M160 540 V500 A26 22 0 0 1 212 500 V540Z"/>' +
            '<path d="M300 540 V502 A26 22 0 0 1 352 502 V540Z"/><path d="M454 540 V502 A26 22 0 0 1 506 502 V540Z"/>' +
            '<path d="M608 540 V502 A26 22 0 0 1 660 502 V540Z"/><path d="M760 540 V498 A26 22 0 0 1 812 498 V540Z"/>' +
          '</g>' +
          '<path d="M0 476 Q240 462 480 472 T960 466" fill="none" stroke="url(#' + idRail + ')" stroke-width="5" stroke-linecap="round"/>' +
          '<g class="theme-train">' +
            '<rect x="378" y="451" width="194" height="22" rx="11" fill="url(#' + idTrain + ')" stroke="#62bff2" stroke-width="2.2"/>' +
            '<rect x="398" y="456" width="24" height="10" rx="4" fill="#4aa4ea"/><rect x="432" y="456" width="24" height="10" rx="4" fill="#4aa4ea"/><rect x="466" y="456" width="24" height="10" rx="4" fill="#4aa4ea"/><rect x="500" y="456" width="24" height="10" rx="4" fill="#4aa4ea"/>' +
            '<circle cx="554" cy="462" r="4.5" fill="#ffe17d"/>' +
          '</g>' +
          '<path d="M0 510 Q260 492 520 510 T960 502 V540 H0Z" fill="#182756"/>' +
        '</g>' +
      '</svg>';
    }
    if(themeId === 'star-farm'){
      const idSky = 'cr-farm-sky-' + uid;
      const idHill1 = 'cr-farm-hill1-' + uid;
      const idHill2 = 'cr-farm-hill2-' + uid;
      const idTree = 'cr-farm-tree-' + uid;
      return '<svg class="theme-sky theme-svg" viewBox="0 0 960 540" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
        '<defs>' +
          '<linearGradient id="' + idSky + '" x1="0" y1="0" x2=".15" y2="1"><stop stop-color="#17285b"/><stop offset=".58" stop-color="#2c4b8d"/><stop offset="1" stop-color="#5d85be"/></linearGradient>' +
          '<linearGradient id="' + idHill1 + '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#48b89f"/><stop offset="1" stop-color="#277a70"/></linearGradient>' +
          '<linearGradient id="' + idHill2 + '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#61cfa9"/><stop offset="1" stop-color="#2e8b7a"/></linearGradient>' +
          '<radialGradient id="' + idTree + '" cx=".5" cy=".5" r=".5"><stop stop-color="#ffe88e" stop-opacity=".35"/><stop offset="1" stop-color="#46ba8e" stop-opacity="0"/></radialGradient>' +
        '</defs>' +
        '<g class="theme-sky-layer">' +
          '<rect width="960" height="540" fill="url(#' + idSky + ')"/>' +
          '<g fill="#fff5ca" opacity=".88"><circle cx="88" cy="74" r="2.2"/><circle cx="212" cy="56" r="1.8"/><circle cx="314" cy="108" r="2"/><circle cx="662" cy="68" r="2.3"/><circle cx="766" cy="104" r="1.7"/><circle cx="854" cy="62" r="2.4"/><circle cx="118" cy="182" r="1.8"/><circle cx="818" cy="168" r="2"/></g>' +
          svgTwinkle(246, 86, 7, '#ffe794', 0.9) +
          svgTwinkle(726, 84, 8, '#ffe794', 0.9) +
          svgTwinkle(868, 128, 6, '#b7e6ff', 0.85) +
          '<circle cx="148" cy="116" r="32" fill="#ffe794" opacity=".94"/><circle cx="139" cy="109" r="26" fill="#fff7cd" opacity=".72"/>' +
          '<path d="M0 326 Q180 288 380 318 T760 304 T960 320 V385 H0Z" fill="#6b90cb" opacity=".28"/>' +
        '</g>' +
        '<g class="theme-fg-layer">' +
          '<path d="M0 364 Q220 302 490 352 T960 328 V540 H0Z" fill="url(#' + idHill1 + ')"/>' +
          '<path d="M0 412 Q290 356 590 414 T960 388 V540 H0Z" fill="url(#' + idHill2 + ')"/>' +
          '<path d="M0 488 Q270 462 540 488 T960 478 V540 H0Z" fill="#216e66"/>' +
          '<g transform="translate(104 218)">' +
            '<circle cx="78" cy="64" r="76" fill="url(#' + idTree + ')"/>' +
            '<path d="M68 158 Q72 114 70 84 H86 Q84 114 92 158Z" fill="#7d5947"/>' +
            '<path d="M74 108 L46 84 M82 104 L112 82" stroke="#7d5947" stroke-width="7" stroke-linecap="round"/>' +
            '<circle cx="78" cy="60" r="46" fill="#3aae85"/>' +
            '<circle cx="42" cy="76" r="30" fill="#4cc294"/>' +
            '<circle cx="114" cy="76" r="30" fill="#4cc294"/>' +
            '<circle cx="78" cy="40" r="30" fill="#5ed3a2"/>' +
            '<path d="M54 48 A10 10 0 1 0 65 60 A8 8 0 1 1 54 48Z" fill="#ffe67a"/>' +
            svgTwinkle(98, 46, 10, '#ffe875', 1) +
            svgTwinkle(44, 78, 8, '#ffe875', 1) +
            svgTwinkle(112, 74, 9, '#ffd27d', 1) +
            '<circle cx="76" cy="72" r="6" fill="#ff9ca6"/>' +
          '</g>' +
          '<g stroke="#f6e3b6" stroke-width="4" stroke-linecap="round" opacity=".9">' +
            '<path d="M96 388 V414 M126 384 V410 M156 386 V412 M84 396 H168 M84 405 H168"/>' +
          '</g>' +
          '<g transform="translate(724 268)">' +
            '<rect x="8" y="38" width="116" height="82" rx="10" fill="#ff8274"/>' +
            '<path d="M-4 42 L66 -8 L136 42Z" fill="#ffd25a" stroke="#e4a42c" stroke-width="3" stroke-linejoin="round"/>' +
            '<rect x="46" y="70" width="40" height="50" rx="6" fill="#fff7e2"/>' +
            '<path d="M46 70 L86 120 M86 70 L46 120" stroke="#f0c888" stroke-width="2.5"/>' +
            '<circle cx="66" cy="24" r="11" fill="#fff4c4"/>' +
            svgTwinkle(66, 24, 7, '#f7a531', 1) +
          '</g>' +
          '<g stroke="#f6e3b6" stroke-width="4" stroke-linecap="round" opacity=".9">' +
            '<path d="M666 364 V392 M694 362 V390 M722 364 V392 M656 372 H728 M656 382 H728"/>' +
          '</g>' +
          '<g>' +
            '<g transform="translate(262 436)">' +
              '<rect x="-12" y="8" width="4" height="12" rx="2" fill="#4f465c"/><rect x="8" y="8" width="4" height="12" rx="2" fill="#4f465c"/>' +
              '<circle cx="-8" cy="-2" r="12" fill="#fff8e8"/><circle cx="6" cy="-4" r="13" fill="#fff8e8"/><circle cx="16" cy="1" r="10" fill="#fff8e8"/><circle cx="-16" cy="2" r="10" fill="#fff8e8"/>' +
              '<ellipse cx="22" cy="-3" rx="9" ry="7.5" fill="#4f465c"/><circle cx="24" cy="-4" r="1.6" fill="#fff"/>' +
            '</g>' +
            '<g transform="translate(686 420)">' +
              '<rect x="-10" y="8" width="4" height="12" rx="2" fill="#4f465c"/><rect x="8" y="8" width="4" height="12" rx="2" fill="#4f465c"/>' +
              '<circle cx="-8" cy="-2" r="11" fill="#fff8e8"/><circle cx="6" cy="-4" r="12" fill="#fff8e8"/><circle cx="15" cy="1" r="9" fill="#fff8e8"/>' +
              '<ellipse cx="-19" cy="-3" rx="8.5" ry="7" fill="#4f465c"/><circle cx="-21" cy="-4" r="1.5" fill="#fff"/>' +
            '</g>' +
            '<g transform="translate(838 432) scale(.86)">' +
              '<rect x="-10" y="8" width="4" height="12" rx="2" fill="#4f465c"/><rect x="8" y="8" width="4" height="12" rx="2" fill="#4f465c"/>' +
              '<circle cx="-8" cy="-2" r="11" fill="#fff8e8"/><circle cx="6" cy="-4" r="12" fill="#fff8e8"/><circle cx="15" cy="1" r="9" fill="#fff8e8"/>' +
              '<ellipse cx="-19" cy="-3" rx="8.5" ry="7" fill="#4f465c"/><circle cx="-21" cy="-4" r="1.5" fill="#fff"/>' +
            '</g>' +
          '</g>' +
          '<g fill="#ffe98f" opacity=".82"><circle cx="182" cy="456" r="3"/><circle cx="204" cy="466" r="2.5"/><circle cx="764" cy="464" r="3"/><circle cx="790" cy="452" r="2.5"/></g>' +
        '</g>' +
      '</svg>';
    }
    const idSky = 'cr-forest-sky-' + uid;
    const idGlow = 'cr-forest-glow-' + uid;
    const idHill = 'cr-forest-hill-' + uid;
    const idStream = 'cr-forest-stream-' + uid;
    const idLantern = 'cr-forest-lnt-' + uid;
    return '<svg class="theme-sky theme-svg" viewBox="0 0 960 540" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      '<defs>' +
        '<linearGradient id="' + idSky + '" x1="0" y1="0" x2=".15" y2="1"><stop stop-color="#12204a"/><stop offset=".55" stop-color="#20436b"/><stop offset="1" stop-color="#377880"/></linearGradient>' +
        '<radialGradient id="' + idGlow + '" cx=".5" cy=".54" r=".5"><stop stop-color="#7ef2dc" stop-opacity=".24"/><stop offset="1" stop-color="#377880" stop-opacity="0"/></radialGradient>' +
        '<linearGradient id="' + idHill + '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#327b73"/><stop offset="1" stop-color="#1b484e"/></linearGradient>' +
        '<linearGradient id="' + idStream + '" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#90f0ff" stop-opacity=".88"/><stop offset="1" stop-color="#45a6de" stop-opacity=".78"/></linearGradient>' +
        '<radialGradient id="' + idLantern + '" cx=".5" cy=".5" r=".5"><stop stop-color="#ffe785" stop-opacity=".68"/><stop offset="1" stop-color="#ffe785" stop-opacity="0"/></radialGradient>' +
      '</defs>' +
      '<g class="theme-sky-layer">' +
        '<rect width="960" height="540" fill="url(#' + idSky + ')"/>' +
        '<ellipse cx="480" cy="300" rx="400" ry="220" fill="url(#' + idGlow + ')"/>' +
        '<g fill="#e4f9ff" opacity=".84"><circle cx="104" cy="68" r="2.1"/><circle cx="238" cy="94" r="1.7"/><circle cx="696" cy="72" r="2.3"/><circle cx="852" cy="88" r="2"/><circle cx="770" cy="144" r="1.6"/><circle cx="152" cy="152" r="1.8"/></g>' +
        '<path d="M798 86 A22 22 0 1 0 822 110 A17 17 0 1 1 798 86Z" fill="#fff3be" opacity=".9"/>' +
        svgTwinkle(168, 86, 7, '#a8f0ff', 0.9) +
        svgTwinkle(744, 102, 7, '#ffe896', 0.9) +
      '</g>' +
      '<g class="theme-fg-layer">' +
        '<g fill="#1f4e5a">' +
          '<path d="M24 388 L76 232 L128 388Z"/><path d="M126 392 L182 204 L238 392Z"/>' +
          '<path d="M722 392 L778 206 L834 392Z"/><path d="M826 388 L882 232 L938 388Z"/>' +
        '</g>' +
        '<g>' +
          '<rect x="92" y="250" width="38" height="145" rx="10" fill="#524656"/>' +
          '<path d="M126 286 Q180 252 232 258" fill="none" stroke="#524656" stroke-width="10" stroke-linecap="round"/>' +
          '<circle cx="112" cy="222" r="56" fill="#2a726d"/><circle cx="158" cy="242" r="40" fill="#34847a"/><circle cx="72" cy="246" r="34" fill="#246360"/>' +
          '<circle cx="111" cy="316" r="14" fill="#ffe380" stroke="#453949" stroke-width="3"/>' +
          '<g transform="translate(226 258)">' +
            '<g class="theme-lantern">' +
              '<circle cx="0" cy="22" r="28" fill="url(#' + idLantern + ')"/>' +
              '<path d="M0 0 V12" stroke="#dcefff" stroke-width="2"/>' +
              '<rect x="-8" y="12" width="16" height="20" rx="6" fill="#ffe47a" stroke="#d48924" stroke-width="2"/>' +
            '</g>' +
          '</g>' +
        '</g>' +
        '<g>' +
          '<rect x="830" y="250" width="38" height="145" rx="10" fill="#524656"/>' +
          '<path d="M834 286 Q780 252 728 258" fill="none" stroke="#524656" stroke-width="10" stroke-linecap="round"/>' +
          '<circle cx="848" cy="222" r="56" fill="#2a726d"/><circle cx="802" cy="242" r="40" fill="#34847a"/><circle cx="888" cy="246" r="34" fill="#246360"/>' +
          '<rect x="837" y="302" width="24" height="28" rx="12" fill="#ffe380" stroke="#453949" stroke-width="3"/>' +
          '<g transform="translate(734 258)">' +
            '<g class="theme-lantern">' +
              '<circle cx="0" cy="22" r="28" fill="url(#' + idLantern + ')"/>' +
              '<path d="M0 0 V12" stroke="#dcefff" stroke-width="2"/>' +
              '<rect x="-8" y="12" width="16" height="20" rx="6" fill="#ffe47a" stroke="#d48924" stroke-width="2"/>' +
            '</g>' +
          '</g>' +
        '</g>' +
        '<path d="M0 374 Q230 330 480 376 T960 354 V540 H0Z" fill="url(#' + idHill + ')"/>' +
        '<path d="M0 448 Q260 402 520 448 T960 426 V540 H0Z" fill="#173d44"/>' +
        '<path d="M350 540 Q430 470 500 440 T645 388 Q595 452 515 540Z" fill="url(#' + idStream + ')"/>' +
        '<path d="M446 492 Q486 472 524 456" fill="none" stroke="#e4fbff" stroke-width="2.5" stroke-linecap="round" opacity=".75"/>' +
        '<g transform="translate(132 426)">' +
          '<rect x="-6" y="8" width="12" height="16" rx="5" fill="#fff5df"/><path d="M-18 10 Q0 -12 18 10Z" fill="#ff8fab"/>' +
          '<circle cx="-5" cy="3" r="2.2" fill="#fff3c4"/><circle cx="6" cy="4" r="2" fill="#fff3c4"/>' +
        '</g>' +
        '<g transform="translate(822 434)">' +
          '<rect x="-6" y="8" width="12" height="16" rx="5" fill="#fff5df"/><path d="M-18 10 Q0 -12 18 10Z" fill="#82e5d4"/>' +
          '<circle cx="-4" cy="3" r="2.2" fill="#fff3c4"/><circle cx="6" cy="4" r="2" fill="#fff3c4"/>' +
        '</g>' +
        '<g class="theme-firefly" fill="#ffe87a">' +
          '<circle cx="212" cy="312" r="4.5"/><circle cx="272" cy="244" r="3.5"/><circle cx="694" cy="282" r="4.8"/><circle cx="752" cy="336" r="3.6"/><circle cx="316" cy="368" r="3.4"/><circle cx="628" cy="238" r="4"/>' +
        '</g>' +
      '</g>' +
    '</svg>';
  }

  function themeHeroSvg(themeId){
    const uid = ++svgUid;
    if(themeId === 'dream-city'){
      const idWheel = 'cr-city-wheel-' + uid;
      return '<svg viewBox="0 0 180 180" aria-hidden="true">' +
        '<defs><linearGradient id="' + idWheel + '" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#87e2ff"/><stop offset="1" stop-color="#5d9cff"/></linearGradient></defs>' +
        '<path d="M54 164 L90 88 L126 164" fill="none" stroke="#dbeeff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<g class="theme-wheel-rot">' +
          '<circle cx="90" cy="82" r="56" fill="none" stroke="url(#' + idWheel + ')" stroke-width="6"/>' +
          '<circle cx="90" cy="82" r="40" fill="none" stroke="#cfe9ff" stroke-width="2" stroke-dasharray="6 6"/>' +
          '<path d="M90 26V138M34 82H146M50 42L130 122M130 42L50 122" stroke="#dceeff" stroke-width="2.5"/>' +
          '<circle cx="90" cy="24" r="9" fill="#ffd86b"/><circle cx="148" cy="82" r="9" fill="#ff9bc4"/><circle cx="90" cy="140" r="9" fill="#7ce8ff"/><circle cx="32" cy="82" r="9" fill="#c2a7ff"/>' +
          '<circle cx="131" cy="41" r="8" fill="#8ef0c9"/><circle cx="131" cy="123" r="8" fill="#ffd86b"/><circle cx="49" cy="123" r="8" fill="#ff9bc4"/><circle cx="49" cy="41" r="8" fill="#7ce8ff"/>' +
        '</g>' +
        '<circle cx="90" cy="82" r="11" fill="#ffffff" stroke="#4594eb" stroke-width="4"/>' +
      '</svg>';
    }
    if(themeId === 'star-farm'){
      const idMill = 'cr-farm-mill-' + uid;
      return '<svg viewBox="0 0 180 180" aria-hidden="true">' +
        '<defs><linearGradient id="' + idMill + '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff8e8"/><stop offset="1" stop-color="#dcecff"/></linearGradient></defs>' +
        '<path d="M62 162 L74 72 H106 L118 162Z" fill="url(#' + idMill + ')" stroke="#4c74b8" stroke-width="4" stroke-linejoin="round"/>' +
        '<path d="M68 74 L90 42 L112 74Z" fill="#ff8478" stroke="#4c74b8" stroke-width="4" stroke-linejoin="round"/>' +
        '<rect x="81" y="126" width="18" height="36" rx="8" fill="#719df0"/>' +
        '<g class="theme-mill-rot">' +
          '<rect x="84" y="16" width="12" height="54" rx="6" fill="#ffd769" stroke="#d48c19" stroke-width="2.5"/>' +
          '<rect x="84" y="84" width="12" height="54" rx="6" fill="#ffd769" stroke="#d48c19" stroke-width="2.5"/>' +
          '<rect x="29" y="71" width="54" height="12" rx="6" fill="#89ddff" stroke="#2f80dd" stroke-width="2.5"/>' +
          '<rect x="97" y="71" width="54" height="12" rx="6" fill="#89ddff" stroke="#2f80dd" stroke-width="2.5"/>' +
        '</g>' +
        '<circle cx="90" cy="77" r="10" fill="#ffffff" stroke="#d48c19" stroke-width="3"/>' +
      '</svg>';
    }
    const idCap = 'cr-forest-cap-' + uid;
    return '<svg viewBox="0 0 180 180" aria-hidden="true">' +
      '<defs><linearGradient id="' + idCap + '" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ff90aa"/><stop offset="1" stop-color="#d85b8a"/></linearGradient></defs>' +
      '<path d="M56 156 Q56 96 90 96 Q124 96 124 156Z" fill="#fff7e6" stroke="#53497d" stroke-width="4"/>' +
      '<path d="M24 102 Q32 34 90 34 Q148 34 156 102 Q90 116 24 102Z" fill="url(#' + idCap + ')" stroke="#53497d" stroke-width="4"/>' +
      '<circle cx="56" cy="74" r="9" fill="#fff3c9"/><circle cx="94" cy="54" r="11" fill="#fff3c9"/><circle cx="126" cy="78" r="8" fill="#fff3c9"/>' +
      '<g class="theme-mushroom-lights">' +
        '<rect x="76" y="118" width="28" height="38" rx="14" fill="#ffe27a" stroke="#53497d" stroke-width="3.5"/>' +
        '<circle cx="96" cy="138" r="2.8" fill="#53497d"/>' +
      '</g>' +
    '</svg>';
  }

  function themeCardArtSvg(themeId, idx){
    const palettes = {
      'dream-city': ['#6cc7ff', '#9c8bff', '#62d7be'],
      'star-farm': ['#ff9f7f', '#ffd25a', '#6ad7b1'],
      'fantasy-forest': ['#f78bb0', '#70d8ff', '#7be39f'],
    }[themeId] || ['#70b8ff', '#9a84f0', '#ffd166'];
    const bg = palettes[idx % 3];
    return '<svg viewBox="0 0 300 210" aria-hidden="true">' +
      '<rect width="300" height="210" fill="' + bg + '" opacity=".24"/>' +
      '<circle cx="242" cy="46" r="22" fill="#ffe17d"/>' +
      '<path d="M0 164 Q85 126 170 156 T300 144 V210 H0Z" fill="' + bg + '" opacity=".55"/>' +
      '<g transform="translate(82 32) scale(.76)">' + themeHeroSvg(themeId) + '</g>' +
      '<path transform="translate(46 58) scale(9)" fill="#fff8d6" d="M0-1Q.13-.12 .78 0Q.13 .12 0 1Q-.13 .12-.78 0Q-.13-.12 0-1"/>' +
    '</svg>';
  }

  /* ---------- 3. 顶栏双板块切换与步骤控制 ---------- */
  navEl.style.setProperty('--count', '2');
  const step0Btn = $('button[data-step="0"]');
  const step2Btn = $('button[data-step="2"]');
  if(step0Btn){
    step0Btn.setAttribute('aria-label', '1 知识探险');
    step0Btn.innerHTML = '<b><span>1</span></b><span>知识探险</span>';
  }
  if(step2Btn){
    step2Btn.setAttribute('aria-label', '2 动手造梦');
    step2Btn.innerHTML = '<b><span>2</span></b><span>动手造梦</span>';
  }
  steps.forEach((btn, i) => {
    if(i === 1) return;
    btn.onkeydown = (e) => {
      if(e.key === 'ArrowRight' || e.key === 'ArrowLeft'){
        e.preventDefault();
        stepTo(i === 0 ? 2 : 0, true);
      }else if(e.key === 'Home'){
        e.preventDefault();
        stepTo(0, true);
      }else if(e.key === 'End'){
        e.preventDefault();
        stepTo(2, true);
      }
    };
  });

  function syncStageVisuals(index){
    const stageName = index === 0 ? 'explore' : index === 1 ? 'personas' : 'create';
    document.body.dataset.stage = stageName;
    navEl.style.setProperty('--position', index === 0 ? 0 : 1);
    navEl.classList.toggle('is-tuning', index === 1);
    if(askFabEl){
      askFabEl.hidden = index !== 0;
      if(index === 0) requestAnimationFrame(ensurePetPlacement);
    }
    if(index !== 0) closeAskPopover();
  }

  const origStepTo = stepTo;
  stepTo = function(index, focus){
    origStepTo(index, false);
    syncStageVisuals(index);
    if(focus){
      if(index === 1){
        const pet = $('#petName');
        if(pet) pet.focus({ preventScroll: true });
      }else if(steps[index]){
        steps[index].focus({ preventScroll: true });
      }
      if(innerWidth <= 1000) $('.lesson').scrollIntoView({ block: 'start' });
    }
  };

  /* #exampleNext 改为「进入动手造梦 →」并直跳「2 动手造梦」；原 5 页键盘监听交还 PPT iframe */
  const exampleEl = $('#example');
  if(exampleEl){
    exampleEl.onkeydown = null;
  }
  function syncExploreHeaderHeight(){
    const h = $('header');
    if(h){
      const px = Math.ceil(h.getBoundingClientRect().height);
      if(px > 0) document.documentElement.style.setProperty('--explore-header-h', px + 'px');
    }
  }
  syncExploreHeaderHeight();
  window.addEventListener('resize', () => {
    syncExploreHeaderHeight();
    if(document.body.dataset.stage === 'explore') requestAnimationFrame(ensurePetPlacement);
  });

  const exampleNextBtn = $('#exampleNext');
  if(exampleNextBtn){
    const face = exampleNextBtn.querySelector('.physical-face');
    if(face){
      const svgEl = face.querySelector('svg');
      const svgMarkup = svgEl ? svgEl.outerHTML : '';
      face.innerHTML = '<span>进入动手造梦</span>' + svgMarkup;
    }
    exampleNextBtn.onclick = (e) => stepTo(2, Boolean(e && e.detail === 0));
  }

  /* 06 性格设置完成后回到「2 动手造梦」 */
  $('#tune').onclick = () => stepTo(1, true);
  $('#useVoice').onclick = savePartner;

  /* ---------- 4. 左侧可折叠导航抽屉 ---------- */
  function setNavOpen(open){
    document.body.classList.toggle('is-nav-open', open);
    navToggleBtn.setAttribute('aria-expanded', String(open));
    navDrawerEl.setAttribute('aria-hidden', String(!open));
    if(open){
      const firstItem = navDrawerEl.querySelector('.cr-nav-item');
      if(firstItem) firstItem.focus({ preventScroll: true });
    }else if(document.activeElement && navDrawerEl.contains(document.activeElement)){
      navToggleBtn.focus({ preventScroll: true });
    }
  }
  navToggleBtn.onclick = () => setNavOpen(true);
  navCloseBtn.onclick = () => setNavOpen(false);
  navBackdropEl.onclick = () => setNavOpen(false);
  $$('[data-nav-hash]').forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.navHash;
      setNavOpen(false);
      gotoPage(target);
    };
  });

  /* 全屏时隐藏抽屉耳标 */
  const origFull = full;
  full = function(on){
    origFull(on);
    document.body.classList.toggle('is-canvas-expanded', Boolean(on));
    if(on) setNavOpen(false);
  };

  /* ---------- 5. 可拖拽悬浮「问小蓝」（@@fox@@ 全身形象）与自适应定位轻浮窗 ---------- */
  let petPos = null;
  let petDraggedByUser = false;
  let suppressPetClick = false;

  function getHeaderSafeTop(){
    const h = $('header');
    return h ? Math.max(72, Math.round(h.getBoundingClientRect().bottom) + 6) : 76;
  }

  function clampPetPosition(left, top){
    const fw = askFabEl.offsetWidth || 78;
    const fh = askFabEl.offsetHeight || 86;
    const minLeft = 8;
    const maxLeft = Math.max(minLeft, window.innerWidth - fw - 8);
    const minTop = getHeaderSafeTop();
    const maxTop = Math.max(minTop, window.innerHeight - fh - 8);
    return {
      left: Math.round(Math.min(maxLeft, Math.max(minLeft, left))),
      top: Math.round(Math.min(maxTop, Math.max(minTop, top))),
    };
  }

  function applyPetPosition(left, top){
    petPos = clampPetPosition(left, top);
    askFabEl.style.left = petPos.left + 'px';
    askFabEl.style.top = petPos.top + 'px';
    if(askPopEl && !askPopEl.hidden) positionAskPopover();
  }

  function ensurePetPlacement(){
    if(!askFabEl || askFabEl.hidden) return;
    if(petDraggedByUser && petPos){
      applyPetPosition(petPos.left, petPos.top);
      return;
    }
    const fw = askFabEl.offsetWidth || (window.innerWidth <= 570 ? 62 : 78);
    const fh = askFabEl.offsetHeight || (window.innerWidth <= 570 ? 68 : 86);
    const nextBtn = $('#exampleNext');
    const nr = nextBtn ? nextBtn.getBoundingClientRect() : null;
    if(window.innerWidth <= 570){
      const mobileLeft = window.innerWidth - fw - 10;
      const mobileTop = nr && nr.height > 0
        ? Math.round(nr.top + nr.height / 2 - fh / 2)
        : window.innerHeight - fh - 6;
      applyPetPosition(mobileLeft, mobileTop);
      return;
    }
    const defaultLeft = window.innerWidth - fw - 16;
    const defaultTop = nr && nr.top > 120 ? nr.top - fh - 12 : window.innerHeight - fh - 96;
    applyPetPosition(defaultLeft, defaultTop);
  }

  function positionAskPopover(){
    if(!askPopEl || askPopEl.hidden || !askFabEl) return;
    const fr = askFabEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const safeTop = getHeaderSafeTop();
    const margin = 10;
    const popW = Math.min(360, vw - margin * 2);
    askPopEl.style.width = popW + 'px';
    const maxAvailH = Math.max(220, vh - safeTop - margin);
    const popH = Math.min(430, maxAvailH, askPopEl.offsetHeight || 390);
    askPopEl.style.maxHeight = Math.min(430, maxAvailH) + 'px';

    const spaceLeft = fr.left - margin * 2;
    const spaceRight = vw - fr.right - margin * 2;
    let left;
    let sidePlaced = false;
    if(spaceLeft >= popW || (spaceLeft >= spaceRight && spaceLeft >= 240 && vw >= 620)){
      left = fr.left - popW - 12;
      sidePlaced = left >= margin;
    }else if(spaceRight >= popW || (spaceRight >= 240 && vw >= 620)){
      left = fr.right + 12;
      sidePlaced = left + popW <= vw - margin;
    }
    if(left === undefined){
      left = fr.left + fr.width / 2 - popW / 2;
    }
    left = Math.round(Math.min(vw - popW - margin, Math.max(margin, left)));

    let top;
    const spaceAbove = fr.top - safeTop - margin;
    const spaceBelow = vh - fr.bottom - margin;
    if(sidePlaced){
      const alignBottom = fr.bottom - popH;
      const alignTop = fr.top;
      top = alignBottom >= safeTop ? alignBottom : alignTop;
    }else if(spaceAbove >= popH || spaceAbove >= spaceBelow){
      top = fr.top - popH - 10;
    }else{
      top = fr.bottom + 10;
    }
    top = Math.round(Math.min(vh - popH - margin, Math.max(safeTop, top)));
    askPopEl.style.left = left + 'px';
    askPopEl.style.top = top + 'px';
  }

  let petDragState = null;
  askFabEl.addEventListener('pointerdown', (e) => {
    if(e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    const rect = askFabEl.getBoundingClientRect();
    petDragState = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: rect.left,
      origTop: rect.top,
      moved: false,
    };
    suppressPetClick = false;
    try{ askFabEl.setPointerCapture(e.pointerId); }catch{}
  });
  askFabEl.addEventListener('pointermove', (e) => {
    if(!petDragState || e.pointerId !== petDragState.id) return;
    const dx = e.clientX - petDragState.startX;
    const dy = e.clientY - petDragState.startY;
    if(!petDragState.moved && Math.hypot(dx, dy) > 6){
      petDragState.moved = true;
      petDraggedByUser = true;
      suppressPetClick = true;
      askFabEl.classList.add('is-dragging');
    }
    if(petDragState.moved){
      applyPetPosition(petDragState.origLeft + dx, petDragState.origTop + dy);
    }
  });
  const endPetDrag = (e) => {
    if(!petDragState || e.pointerId !== petDragState.id) return;
    try{ askFabEl.releasePointerCapture(e.pointerId); }catch{}
    askFabEl.classList.remove('is-dragging');
    if(petDragState.moved){
      setTimeout(() => { suppressPetClick = false; }, 40);
    }
    petDragState = null;
  };
  askFabEl.addEventListener('pointerup', endPetDrag);
  askFabEl.addEventListener('pointercancel', endPetDrag);
  askFabEl.addEventListener('keydown', (e) => {
    if(!petPos) ensurePetPlacement();
    const step = e.shiftKey ? 24 : 12;
    if(e.key === 'ArrowLeft'){ e.preventDefault(); petDraggedByUser = true; applyPetPosition(petPos.left - step, petPos.top); }
    else if(e.key === 'ArrowRight'){ e.preventDefault(); petDraggedByUser = true; applyPetPosition(petPos.left + step, petPos.top); }
    else if(e.key === 'ArrowUp'){ e.preventDefault(); petDraggedByUser = true; applyPetPosition(petPos.left, petPos.top - step); }
    else if(e.key === 'ArrowDown'){ e.preventDefault(); petDraggedByUser = true; applyPetPosition(petPos.left, petPos.top + step); }
  });

  window.addEventListener('resize', () => {
    if(askFabEl && !askFabEl.hidden) ensurePetPlacement();
    if(askPopEl && !askPopEl.hidden) positionAskPopover();
  });

  function openAskPopover(){
    askPopEl.hidden = false;
    askFabEl.setAttribute('aria-expanded', 'true');
    const titleEl = askPopEl.querySelector('.ask-head-meta strong');
    if(titleEl) titleEl.textContent = '问问' + (partner && partner.name ? partner.name : '小蓝');
    if(askLogEl.children.length === 0){
      appendAskLine('你好呀！我是' + (partner ? partner.name : '小蓝') + '。看课件时有什么想问的，点下面问题或直接打字问我，还能把我拖到喜欢的角落哦！', false);
    }
    requestAnimationFrame(() => {
      positionAskPopover();
      setTimeout(() => askInputEl && askInputEl.focus({ preventScroll: true }), 40);
    });
  }
  function closeAskPopover(){
    if(!askPopEl || askPopEl.hidden) return;
    askPopEl.hidden = true;
    askFabEl.setAttribute('aria-expanded', 'false');
  }
  function appendAskLine(text, me){
    const row = document.createElement('div');
    row.className = 'ask-msg ' + (me ? 'me' : 'bot');
    if(!me){
      const av = document.createElement('img');
      av.src = FACE_SRC;
      av.alt = partner ? partner.name : '小蓝';
      row.append(av);
    }
    const b = document.createElement('div');
    b.className = 'ask-b';
    b.textContent = text;
    row.append(b);
    askLogEl.append(row);
    askLogEl.scrollTop = askLogEl.scrollHeight;
  }
  function answerExploreQuestion(q){
    let core = '';
    if(/个人空间|三样|卡片|介绍|要素/.test(q)){
      core = '一个有趣的个人空间，只需要说清三件事：我是谁、我喜欢什么，还有留一个可以点着玩的小惊喜！';
    }else if(/月亮|画册|点/.test(q)){
      core = '月亮就是画廊的「小机关」！朋友看到提示点一下月亮，就能直接翻开你的画册啦。';
    }else if(/小屋|喵喵|小岛|贝壳/.test(q)){
      core = '喵喵的小岛有三间小屋：左边写着「关于我」，中间藏着「我的画册」，右边是她海边捡的「贝壳收藏」。';
    }else if(/怎么做|造梦|下一步|第\s*1\s*课|画/.test(q)){
      core = '看完这一页，点右下角「进入动手造梦 →」，在对话框告诉我你想做什么主题，我们就能一起搭出来！';
    }else if(/性格|名字|小蓝|伙伴/.test(q)){
      core = '等会儿进入「动手造梦」，点我头像右上角的小齿轮，就能随时改我的名字、性格和说话方式哦！';
    }else{
      const slideHints = [
        '这一页我们正在猜个人空间的三样宝贝，点一点三张黑色卡片翻面看看吧！',
        '这一页可以点开海边小岛上的三间小屋，看看喵喵把作品放哪儿了。',
        '选一句能让朋友一眼看懂你爱好的句子，越具体越好想象哦！',
        '提示语要告诉朋友「点哪里」和「能看到什么」，试试点下面选项看提示。',
        '把想说的话连成一两句，就是很棒的 AI 创作指令啦！准备好就点「进入动手造梦 →」。',
      ];
      core = slideHints[page] || slideHints[0];
    }
    return styleLine(core, partner);
  }
  function submitAsk(raw){
    const text = String(raw || '').trim();
    if(!text){ askInputEl.focus(); return; }
    if(Array.from(text).length > 240){
      askLimitEl.hidden = false;
      askLimitEl.textContent = '问题超过 240 字啦（当前 ' + Array.from(text).length + ' 字），精简一点就能发出去哦，内容已为你保留。';
      return;
    }
    askLimitEl.hidden = true;
    askInputEl.value = '';
    appendAskLine(text, true);
    const replyText = answerExploreQuestion(text);
    setTimeout(() => {
      appendAskLine(replyText, false);
      positionAskPopover();
    }, 140);
  }
  askFabEl.onclick = (e) => {
    if(suppressPetClick){ e.preventDefault(); return; }
    if(askPopEl.hidden) openAskPopover();
    else closeAskPopover();
  };
  askCloseEl.onclick = closeAskPopover;
  askInputEl.addEventListener('input', () => {
    const len = Array.from(askInputEl.value).length;
    if(len > 240){
      askLimitEl.hidden = false;
      askLimitEl.textContent = '当前已有 ' + len + ' 字，超过 240 字限制，请稍微精简再发送（全文已保留）。';
    }else{
      askLimitEl.hidden = true;
    }
  });
  askFormEl.onsubmit = (e) => {
    e.preventDefault();
    submitAsk(askInputEl.value);
  };
  $$('[data-ask-q]').forEach((btn) => {
    btn.onclick = () => submitAsk(btn.dataset.askQ);
  });

  /* ---------- 6. 左右可拖拽分隔条（22%–42%，默认 28%） ---------- */
  let splitPct = 28;
  function applySplit(pct){
    splitPct = Math.min(42, Math.max(22, Math.round(pct * 10) / 10));
    studioEl.style.setProperty('--split-left', splitPct + '%');
    splitResizerEl.setAttribute('aria-valuenow', String(Math.round(splitPct)));
  }
  applySplit(28);

  splitResizerEl.addEventListener('pointerdown', (e) => {
    if(innerWidth <= 1000) return;
    e.preventDefault();
    splitResizerEl.classList.add('is-dragging');
    document.body.classList.add('is-resizing');
    try{ splitResizerEl.setPointerCapture(e.pointerId); }catch{}
    const move = (ev) => {
      const rect = studioEl.getBoundingClientRect();
      if(rect.width <= 0) return;
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      applySplit(pct);
    };
    const up = () => {
      splitResizerEl.classList.remove('is-dragging');
      document.body.classList.remove('is-resizing');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
  splitResizerEl.addEventListener('keydown', (e) => {
    if(e.key === 'ArrowLeft'){ e.preventDefault(); applySplit(splitPct - 2); }
    else if(e.key === 'ArrowRight'){ e.preventDefault(); applySplit(splitPct + 2); }
    else if(e.key === 'Home'){ e.preventDefault(); applySplit(22); }
    else if(e.key === 'End'){ e.preventDefault(); applySplit(42); }
  });

  /* ---------- 7. 移除 #chatText maxlength 静默截断，改为超 240 字中文提示且保留全文 ---------- */
  input.removeAttribute('maxlength');
  function checkMainInputLimit(){
    const len = Array.from(input.value).length;
    const over = len > 240;
    input.classList.toggle('is-over-limit', over);
    chatLimitHintEl.hidden = !over;
    if(over){
      chatLimitHintEl.textContent = '这句话已有 ' + len + ' 个字（超过 240 字），请精简到 240 字以内再发给' + (partner ? partner.name : '小蓝') + '哦（你的全文已完整保留）。';
    }
    return over;
  }
  input.addEventListener('input', checkMainInputLimit);

  /* ---------- 8. 多主题与 16 真模板画板渲染（兼容离线单文件内联与开发态 fetch） ---------- */
  let themeGalleryIndex = 0;
  const inlineCoverCache = new Map();
  let templateReqSeq = 0;
  const pendingTemplateReqs = new Map();

  function decodeB64Utf8(b64){
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for(let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }
  function readInlineTemplateDirect(tplId){
    try{
      const map = window.__STARRY_TEMPLATES_INLINE__ || (window.parent && window.parent !== window && window.parent.__STARRY_TEMPLATES_INLINE__);
      if(map && map[tplId]) return map[tplId];
    }catch{}
    return null;
  }
  function requestTemplateFromParent(tplId){
    if(window.parent === window) return Promise.resolve(null);
    return new Promise((resolve) => {
      const requestId = 'tpl_' + (++templateReqSeq) + '_' + Date.now();
      const timer = setTimeout(() => {
        pendingTemplateReqs.delete(requestId);
        resolve(null);
      }, 1200);
      pendingTemplateReqs.set(requestId, (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
      try{
        window.parent.postMessage({ type: 'starry:request-template', requestId, templateId: tplId }, '*');
      }catch{
        clearTimeout(timer);
        pendingTemplateReqs.delete(requestId);
        resolve(null);
      }
    });
  }
  function resolveTemplateCoverUrl(tpl){
    if(!tpl) return '';
    if(inlineCoverCache.has(tpl.id)) return inlineCoverCache.get(tpl.id);
    const direct = readInlineTemplateDirect(tpl.id);
    if(direct && direct.coverDataUri){
      inlineCoverCache.set(tpl.id, direct.coverDataUri);
      return direct.coverDataUri;
    }
    return './' + tpl.cover;
  }
  function hydrateCoverFromParentAsync(tpl, imgEl){
    if(!tpl || !imgEl || inlineCoverCache.has(tpl.id)) return;
    const direct = readInlineTemplateDirect(tpl.id);
    if(direct && direct.coverDataUri){
      inlineCoverCache.set(tpl.id, direct.coverDataUri);
      imgEl.src = direct.coverDataUri;
      return;
    }
    requestTemplateFromParent(tpl.id).then((payload) => {
      if(payload && payload.coverDataUri){
        inlineCoverCache.set(tpl.id, payload.coverDataUri);
        if(imgEl.isConnected) imgEl.src = payload.coverDataUri;
      }
    });
  }
  function fetchRealTemplateHtml(tpl){
    if(realHtmlCache.has(tpl.id)) return Promise.resolve(realHtmlCache.get(tpl.id));
    const direct = readInlineTemplateDirect(tpl.id);
    if(direct && direct.htmlB64){
      try{
        const raw = decodeB64Utf8(direct.htmlB64);
        const entry = { raw, isolated: isolateRealTemplateHtml(raw) };
        realHtmlCache.set(tpl.id, entry);
        return Promise.resolve(entry);
      }catch{}
    }
    return requestTemplateFromParent(tpl.id).then((payload) => {
      if(payload && typeof payload.html === 'string' && payload.html.length > 0){
        if(payload.coverDataUri) inlineCoverCache.set(tpl.id, payload.coverDataUri);
        const entry = { raw: payload.html, isolated: isolateRealTemplateHtml(payload.html) };
        realHtmlCache.set(tpl.id, entry);
        return entry;
      }
      return fetch('./' + tpl.template).then((res) => {
        if(!res.ok) throw new Error('HTTP ' + res.status);
        return res.text();
      }).then((raw) => {
        const entry = { raw, isolated: isolateRealTemplateHtml(raw) };
        realHtmlCache.set(tpl.id, entry);
        return entry;
      });
    });
  }
  function openRealTemplateInNewTab(tpl){
    fetchRealTemplateHtml(tpl).then(({ isolated }) => {
      const blobUrl = URL.createObjectURL(new Blob([isolated], { type: 'text/html;charset=utf-8' }));
      const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
      if(!win){
        notice('浏览器拦截了新标签页，请允许弹出窗口后再试一次。');
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    }).catch(() => {
      notice('暂时没有打开成功，请稍后再试一次吧。');
    });
  }
  function triggerRawTemplateDownload(tpl, fallbackTitle){
    fetchRealTemplateHtml(tpl).then(({ raw }) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([raw], { type: 'text/html;charset=utf-8' }));
      const baseName = (tpl.runtime && tpl.runtime.originalDownloadName)
        ? tpl.runtime.originalDownloadName
        : (String(fallbackTitle || tpl.label).replace(/[^\\p{L}\\p{N}_-]/gu, '') || tpl.id) + '.html';
      a.download = baseName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }).catch(() => {
      notice('下载没有成功，请再试一次吧。');
    });
  }
  function renderRealTemplateStage(){
    const s = current();
    const tpl = REAL_TEMPLATE_MAP[activeRealId];
    if(!tpl) return;
    space.hidden = true;
    themeStageEl.hidden = false;
    themeStageEl.className = ['work', 'is-real-template', s.tone || '', pendingReveal ? 'work-reveal' : ''].filter(Boolean).join(' ');

    if(mountedRealTplId === tpl.id && themeStageEl.querySelector('.real-tpl-viewport')){
      const titleEl = themeStageEl.querySelector('.real-tpl-title');
      if(titleEl) titleEl.textContent = s.title || tpl.label;
      const streaksEl = themeStageEl.querySelector('.real-tpl-streaks');
      if(streaksEl) streaksEl.hidden = !s.shoot;
      return;
    }

    mountedRealTplId = tpl.id;
    const seq = ++realLoadSeq;
    const dlBtn = tpl.runtime && tpl.runtime.hasOriginalDownload
      ? '<button type="button" class="real-tpl-btn" data-real-action="download">下载原版</button>'
      : '';
    themeStageEl.innerHTML =
      '<div class="real-tpl-bar">' +
        '<div class="real-tpl-meta">' +
          '<strong class="real-tpl-title">' + escapeHtml(s.title || tpl.label) + '</strong>' +
          '<span class="real-tpl-arch">' + escapeHtml(tpl.no + ' · ' + tpl.archTitle) + '</span>' +
        '</div>' +
        '<div class="real-tpl-actions">' +
          dlBtn +
          '<button type="button" class="real-tpl-btn is-primary" data-real-action="newtab">新页打开 ↗</button>' +
        '</div>' +
      '</div>' +
      '<div class="real-tpl-viewport">' +
        '<div class="real-tpl-streaks streaks"' + (s.shoot ? '' : ' hidden') + '><i></i><i></i><i></i></div>' +
        '<div class="real-tpl-state" data-real-state="loading">' +
          '<div class="real-tpl-card"><h4>正在打开「' + escapeHtml(tpl.label) + '」…</h4><p>请稍等一秒，马上进入真实互动案例。</p></div>' +
        '</div>' +
      '</div>';

    const newTabBtn = themeStageEl.querySelector('[data-real-action="newtab"]');
    if(newTabBtn) newTabBtn.onclick = () => openRealTemplateInNewTab(tpl);
    const origDlBtn = themeStageEl.querySelector('[data-real-action="download"]');
    if(origDlBtn) origDlBtn.onclick = () => triggerRawTemplateDownload(tpl, s.title);

    const viewport = themeStageEl.querySelector('.real-tpl-viewport');
    const mountIframe = () => {
      const stateEl = viewport.querySelector('.real-tpl-state');
      if(stateEl){
        stateEl.innerHTML = '<div class="real-tpl-card"><h4>正在加载「' + escapeHtml(tpl.label) + '」…</h4><p>马上就能动手体验啦。</p></div>';
        stateEl.hidden = false;
      }
      fetchRealTemplateHtml(tpl).then(({ isolated }) => {
        if(seq !== realLoadSeq || activeRealId !== tpl.id) return;
        let frame = viewport.querySelector('iframe.real-tpl-frame');
        if(!frame){
          frame = document.createElement('iframe');
          frame.className = 'real-tpl-frame';
          frame.title = tpl.label + '互动预览';
          frame.setAttribute('sandbox', 'allow-scripts allow-downloads');
          frame.setAttribute('referrerpolicy', 'no-referrer');
          viewport.appendChild(frame);
        }
        frame.srcdoc = isolated;
        if(stateEl) stateEl.hidden = true;
      }).catch(() => {
        if(seq !== realLoadSeq || activeRealId !== tpl.id) return;
        if(stateEl){
          stateEl.hidden = false;
          stateEl.innerHTML =
            '<div class="real-tpl-card">' +
              '<h4>案例加载遇到一点小卡顿</h4>' +
              '<p>请点一下重试，或者直接在新页面里打开看看。</p>' +
              '<div class="real-tpl-card-btns">' +
                '<button type="button" class="real-tpl-btn is-primary" data-real-retry>重新加载</button>' +
                '<button type="button" class="real-tpl-btn" data-real-open>新页打开</button>' +
              '</div>' +
            '</div>';
          const retryBtn = stateEl.querySelector('[data-real-retry]');
          if(retryBtn) retryBtn.onclick = mountIframe;
          const openBtn = stateEl.querySelector('[data-real-open]');
          if(openBtn) openBtn.onclick = () => openRealTemplateInNewTab(tpl);
        }
      });
    };

    if(tpl.runtime && tpl.runtime.webgl2Precheck && !realWebglBypassed.has(tpl.id) && !hasWebGL2Support()){
      const stateEl = viewport.querySelector('.real-tpl-state');
      if(stateEl){
        stateEl.innerHTML =
          '<div class="real-tpl-card">' +
            '<h4>这个 3D 空间需要 WebGL2 画面支持</h4>' +
            '<p>当前设备暂未开启 3D 加速，你可以下载原版在支持的浏览器打开，或尝试直接载入。</p>' +
            '<div class="real-tpl-card-btns">' +
              '<button type="button" class="real-tpl-btn is-primary" data-real-force>仍尝试打开</button>' +
              '<button type="button" class="real-tpl-btn" data-real-dl-fallback>下载原版</button>' +
            '</div>' +
          '</div>';
        const forceBtn = stateEl.querySelector('[data-real-force]');
        if(forceBtn) forceBtn.onclick = () => { realWebglBypassed.add(tpl.id); mountIframe(); };
        const dlFb = stateEl.querySelector('[data-real-dl-fallback]');
        if(dlFb) dlFb.onclick = () => triggerRawTemplateDownload(tpl, s.title);
      }
      return;
    }
    mountIframe();
  }
  function requestParentAgent(action, trace, instruction){
    if(window.parent === window){
      return Promise.resolve({ ok: true, mode: 'mock', result: null });
    }
    return new Promise((resolve) => {
      const requestId = 'ag_' + (++agentReqSeq) + '_' + Date.now();
      const timer = setTimeout(() => {
        pendingAgentReqs.delete(requestId);
        resolve({ ok: false, mode: 'live', error: '作品内容比较丰富，等待超时啦，点一下重试就好！' });
      }, 190000);
      pendingAgentReqs.set(requestId, (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
      try{
        window.parent.postMessage({
          type: 'starry:agent-request',
          requestId,
          action,
          trace,
          instruction: instruction || '',
        }, '*');
      }catch{
        clearTimeout(timer);
        pendingAgentReqs.delete(requestId);
        resolve({ ok: true, mode: 'mock', result: null });
      }
    });
  }

  function openRawHtmlInNewTab(isolatedHtml){
    const blobUrl = URL.createObjectURL(new Blob([isolatedHtml], { type: 'text/html;charset=utf-8' }));
    const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
    if(!win) notice('浏览器拦截了新标签页，请允许弹出窗口后再试一次。');
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  }

  function downloadRawHtmlFile(rawHtml, titleText){
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rawHtml], { type: 'text/html;charset=utf-8' }));
    const safeName = (String(titleText || '我的AI空间').replace(/[^\\p{L}\\p{N}_-]/gu, '') || '我的AI空间') + '.html';
    a.download = safeName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  function syncAgentUndoUi(){
    const undoBtn = $('#undo');
    if(!undoBtn) return;
    if(activeAgentWorkIdx >= 0 && agentLiveWorks.length > 0){
      undoBtn.disabled = activeAgentWorkIdx <= 0;
    }
  }

  function renderAgentLiveStage(){
    const work = agentLiveWorks[activeAgentWorkIdx];
    if(!work) return;
    space.hidden = true;
    themeStageEl.hidden = false;
    themeStageEl.className = ['work', 'is-real-template', pendingReveal ? 'work-reveal' : ''].filter(Boolean).join(' ');

    const workKey = 'agent_' + activeAgentWorkIdx + '_' + work.version + '_' + work.html.length;
    if(mountedAgentWorkKey === workKey && themeStageEl.querySelector('iframe.real-tpl-frame')){
      syncAgentUndoUi();
      return;
    }
    mountedAgentWorkKey = workKey;
    mountedRealTplId = '';
    themeStageEl.innerHTML =
      '<div class="real-tpl-bar">' +
        '<div class="real-tpl-meta">' +
          '<strong class="real-tpl-title">' + escapeHtml(work.title || '我的专属 AI 空间') + '</strong>' +
          '<span class="real-tpl-arch">AI 实时生成 · 第 ' + escapeHtml(String(work.version || (activeAgentWorkIdx + 1))) + ' 版</span>' +
        '</div>' +
        '<div class="real-tpl-actions">' +
          '<button type="button" class="real-tpl-btn" data-agent-action="download">下载作品</button>' +
          '<button type="button" class="real-tpl-btn is-primary" data-agent-action="newtab">新页打开 ↗</button>' +
        '</div>' +
      '</div>' +
      '<div class="real-tpl-viewport"></div>';

    const dlBtn = themeStageEl.querySelector('[data-agent-action="download"]');
    if(dlBtn) dlBtn.onclick = () => downloadRawHtmlFile(work.html, work.title);
    const openBtn = themeStageEl.querySelector('[data-agent-action="newtab"]');
    if(openBtn) openBtn.onclick = () => openRawHtmlInNewTab(work.isolated);

    const viewport = themeStageEl.querySelector('.real-tpl-viewport');
    const frame = document.createElement('iframe');
    frame.className = 'real-tpl-frame';
    frame.title = (work.title || '我的专属 AI 空间') + '预览';
    frame.setAttribute('sandbox', 'allow-scripts allow-downloads');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.srcdoc = work.isolated;
    viewport.appendChild(frame);
    syncAgentUndoUi();
  }

  function renderThemeStage(){
    if(activeAgentWorkIdx >= 0 && agentLiveWorks[activeAgentWorkIdx]){
      renderAgentLiveStage();
      return;
    }
    mountedAgentWorkKey = '';
    if(activeRealId && REAL_TEMPLATE_MAP[activeRealId]){
      renderRealTemplateStage();
      return;
    }
    mountedRealTplId = '';
    const s = current();
    const theme = THEME_MAP[activeThemeId] || THEME_MAP['space-gallery'];
    const isSpace = theme.id === 'space-gallery';
    space.hidden = !isSpace;
    themeStageEl.hidden = isSpace;
    if(isSpace) return;

    themeStageEl.className = ['work', s.tone || '', s.moon || '', pendingReveal ? 'work-reveal' : ''].filter(Boolean).join(' ');
    const titleLong = Array.from(s.title).length > 8;
    const cardHtml = theme.cards.map((c, idx) =>
      '<button type="button" data-theme-card="' + idx + '">' +
        '<div class="theme-shelf-art">' + themeCardArtSvg(theme.id, idx) + '</div>' +
        '<span>' + c.name + '</span>' +
      '</button>'
    ).join('');

    themeStageEl.innerHTML =
      '<div class="site-scroll" tabindex="0" role="region" aria-label="作品网页，可上下滚动">' +
        '<div class="night">' +
          themeBackdropSvg(theme.id) +
          '<div class="streaks"' + (s.shoot ? '' : ' hidden') + '><i></i><i></i><i></i></div>' +
          '<div class="theme-intro">' +
            '<h2 class="' + (titleLong ? 'long' : '') + '">' + escapeHtml(s.title) + '</h2>' +
            '<p>' + escapeHtml(s.text) + '</p>' +
          '</div>' +
          '<button type="button" class="theme-hero-btn" aria-label="' + escapeHtml(theme.heroHint) + '">' +
            '<div class="theme-hero-visual">' + themeHeroSvg(theme.id) + '</div>' +
            '<span>' + HAND_SVG + escapeHtml(theme.heroHint) + '</span>' +
          '</button>' +
          '<button type="button" class="theme-down" aria-label="向下浏览">' + DOWN_SVG + '</button>' +
        '</div>' +
        '<section class="theme-collection" aria-label="主题亮点">' +
          '<h2>我的创意图鉴</h2>' +
          '<div class="theme-shelf">' + cardHtml + '</div>' +
          '<button type="button" class="theme-top-btn">' + UP_SVG + '回到顶部</button>' +
        '</section>' +
      '</div>' +
      '<div class="theme-gallery" hidden>' +
        '<button type="button" class="theme-gal-close" aria-label="关闭图鉴">' + CLOSE_SVG + '</button>' +
        '<h2>我的创意图鉴</h2>' +
        '<div class="theme-gal-line">' +
          '<button type="button" class="theme-gal-prev" aria-label="上一张">' + PREV_SVG + '</button>' +
          '<figure class="theme-gal-card">' +
            '<div class="theme-gal-pic"></div>' +
            '<figcaption class="theme-gal-cap"></figcaption>' +
            '<p class="theme-gal-desc"></p>' +
          '</figure>' +
          '<button type="button" class="theme-gal-next" aria-label="下一张">' + NEXT_SVG + '</button>' +
        '</div>' +
      '</div>';

    const scroller = themeStageEl.querySelector('.site-scroll');
    const galEl = themeStageEl.querySelector('.theme-gallery');
    const showCard = (idx) => {
      themeGalleryIndex = (idx + theme.cards.length) % theme.cards.length;
      const card = theme.cards[themeGalleryIndex];
      galEl.querySelector('.theme-gal-pic').innerHTML = themeCardArtSvg(theme.id, themeGalleryIndex);
      galEl.querySelector('.theme-gal-cap').textContent = card.name + '   ·   ' + (themeGalleryIndex + 1) + ' / ' + theme.cards.length;
      galEl.querySelector('.theme-gal-desc').textContent = card.desc;
      galEl.hidden = false;
      scroller.inert = true;
    };
    const closeCard = () => {
      galEl.hidden = true;
      scroller.inert = false;
    };
    const heroBtn = themeStageEl.querySelector('.theme-hero-btn');
    let heroBurstTimer = null;
    heroBtn.onclick = () => {
      if(REDUCED_MOTION()){
        showCard(0);
        return;
      }
      if(heroBurstTimer) clearTimeout(heroBurstTimer);
      heroBtn.classList.remove('is-hero-burst');
      void heroBtn.offsetWidth;
      heroBtn.classList.add('is-hero-burst');
      heroBurstTimer = setTimeout(() => {
        heroBurstTimer = null;
        heroBtn.classList.remove('is-hero-burst');
        showCard(0);
      }, 240);
    };
    themeStageEl.querySelectorAll('[data-theme-card]').forEach((b) => {
      b.onclick = () => showCard(Number(b.dataset.themeCard));
    });
    themeStageEl.querySelector('.theme-gal-close').onclick = closeCard;
    themeStageEl.querySelector('.theme-gal-prev').onclick = () => showCard(themeGalleryIndex - 1);
    themeStageEl.querySelector('.theme-gal-next').onclick = () => showCard(themeGalleryIndex + 1);
    themeStageEl.querySelector('.theme-down').onclick = () => {
      scroller.scrollTo({ top: themeStageEl.querySelector('.night').offsetHeight, behavior: REDUCED_MOTION() ? 'instant' : 'smooth' });
    };
    themeStageEl.querySelector('.theme-top-btn').onclick = () => {
      scroller.scrollTo({ top: 0, behavior: REDUCED_MOTION() ? 'instant' : 'smooth' });
    };
  }

  function escapeHtml(str){
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  /* 包装 paint() 以同步主题标题、快捷建议词与多主题舞台 */
  function syncSuggestButtons(){
    const theme = THEME_MAP[activeThemeId] || THEME_MAP['space-gallery'];
    const s = current();
    const btns = $$('.suggest button');
    const list = Array.isArray(theme.suggest) ? theme.suggest : [];
    btns.forEach((btn, idx) => {
      const item = list[idx];
      if(!item) return;
      let useAlt = false;
      if(item.kind === 'shoot') useAlt = Boolean(s.shoot);
      else if(item.kind === 'tone') useAlt = s.tone === (item.toneValue || 'pink');
      else if(item.kind === 'scale') useAlt = s.moon === 'large';
      const text = useAlt && item.altPrompt ? item.altPrompt : item.prompt;
      btn.dataset.prompt = text;
      if(btn.lastChild) btn.lastChild.textContent = text;
    });
  }
  const origPaint = paint;
  paint = function(){
    origPaint();
    syncSuggestButtons();
    renderThemeStage();
  };

  /* 包装 downloadWork() 与 #undo，让真 Agent 生成作品、16 模板与非 space-gallery 主题都支持下载与撤销 */
  const origUndoClick = $('#undo') ? $('#undo').onclick : null;
  if($('#undo')){
    $('#undo').onclick = () => {
      if(activeAgentWorkIdx > 0 && agentLiveWorks.length > 1){
        activeAgentWorkIdx -= 1;
        const prevWork = agentLiveWorks[activeAgentWorkIdx];
        if(prevWork && states[version]){
          states[version] = { ...states[version], title: prevWork.title };
        }
        paint();
        notice('已撤销回到第 ' + (prevWork ? prevWork.version : activeAgentWorkIdx + 1) + ' 版作品！');
        return;
      }
      if(origUndoClick) origUndoClick();
    };
  }
  const origDownloadWork = downloadWork;
  downloadWork = function(){
    if(activeAgentWorkIdx >= 0 && agentLiveWorks[activeAgentWorkIdx]){
      const w = agentLiveWorks[activeAgentWorkIdx];
      downloadRawHtmlFile(w.html, w.title);
      return;
    }
    if(activeRealId && REAL_TEMPLATE_MAP[activeRealId]){
      triggerRawTemplateDownload(REAL_TEMPLATE_MAP[activeRealId], current().title);
      return;
    }
    if(activeThemeId === 'space-gallery'){
      origDownloadWork();
      return;
    }
    const s = current();
    const clone = themeStageEl.cloneNode(true);
    const gal = clone.querySelector('.theme-gallery');
    if(gal) gal.hidden = true;
    const scr = clone.querySelector('.site-scroll');
    if(scr) scr.removeAttribute('inert');
    const style = '*{margin:0;box-sizing:border-box}body{background:#131f48;font:500 16px Mi,"PingFang SC",sans-serif;display:grid;place-items:center;min-height:100dvh;overflow:hidden}button{border:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0;background:none;color:white;font:inherit}[hidden]{display:none!important}.page{width:100%;height:100dvh;container-type:size}' +
      '#themeStage{width:100%;height:100%;position:relative;overflow:hidden;text-align:center;color:white}' +
      '#themeStage .site-scroll{width:100%;height:100%;overflow-y:auto;overflow-x:hidden;background:#1d2c60}' +
      '#themeStage .night{position:relative;overflow:hidden;width:100%;height:max(100%,56cqw);min-height:100%}' +
      '#themeStage .theme-sky{position:absolute;inset:0;width:100%;height:100%;z-index:-2}' +
      '#themeStage.pink .theme-sky-layer{filter:hue-rotate(52deg) saturate(.92) brightness(1.18)}' +
      '#themeStage.sea .theme-sky-layer{filter:hue-rotate(-36deg) saturate(.96) brightness(1.06)}' +
      '#themeStage .theme-intro{position:absolute;top:8.5%;width:100%;padding:0 6%}' +
      '#themeStage .theme-intro h2{font-size:5cqw;color:#fffaf0}#themeStage .theme-intro p{font-size:1.85cqw;color:#e6f1ff;margin-top:1.1cqw}' +
      '#themeStage .theme-hero-btn{position:absolute;left:50%;transform:translateX(-50%);top:31%;display:flex;flex-direction:column;align-items:center;gap:1.8cqw}' +
      '#themeStage .theme-hero-visual{width:21cqw;height:21cqw}' +
      '#themeStage .theme-hero-btn span{font-size:1.75cqw;background:#1f3264b5;border:1px solid #cce0ff6e;border-radius:4cqw;padding:.85cqw 1.7cqw}' +
      '#themeStage .theme-collection{padding:3cqw 6cqw 4.5cqw;background:#1a2959}#themeStage .theme-shelf{display:grid;grid-template-columns:repeat(3,1fr);gap:2.6cqw;margin:2.8cqw 0}' +
      '#themeStage .theme-shelf button{display:flex;flex-direction:column;gap:1cqw;padding:1cqw;border-radius:1.8cqw;background:#fffdf7;color:#283b70;font-weight:700}' +
      '#themeStage .theme-shelf-art{width:100%;aspect-ratio:10/7}';
    const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escapeHtml(s.title) + '</title><style>' + style + '</style><body><div class="page">' + clone.outerHTML + '</div></body></html>';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    a.download = s.title.replace(/[^\p{L}\p{N}_-]/gu, '') + '.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };

  /* ---------- 9. 通用异步生成过渡控制器 window.StarryBuildTransition 与三态工作流 ---------- */
  let creepTimerId = null;
  let cycleTimerId = null;
  let finishTimerId = null;
  let failTimerId = null;
  let transitionState = {
    active: false,
    pct: 0,
    manualStageAt: 0,
    cycleIdx: 0,
    draftText: '',
    hadBlueprint: false,
    onFinish: null,
    onFail: null,
  };
  const CYCLING_STEPS = [
    { label: '正在读懂你的创意想法…', sub: '星光搭建中 · 梳理画面灵感' },
    { label: '正在调配星光色彩与天空…', sub: '星光搭建中 · 铺开绚丽背景' },
    { label: '正在摆放好看的主题景物…', sub: '星光搭建中 · 组装细节元素' },
    { label: '正在给互动机关加上小魔法…', sub: '星光搭建中 · 点亮点击彩蛋' },
    { label: '马上就好啦，正在做最后修饰…', sub: '星光搭建中 · 保持鲜活请稍候' },
  ];

  function clearBuildTimers(){
    while(buildTimerIds.length) clearTimeout(buildTimerIds.pop());
    if(creepTimerId){ clearInterval(creepTimerId); creepTimerId = null; }
    if(cycleTimerId){ clearInterval(cycleTimerId); cycleTimerId = null; }
    if(finishTimerId){ clearTimeout(finishTimerId); finishTimerId = null; }
    if(failTimerId){ clearTimeout(failTimerId); failTimerId = null; }
  }

  function renderBuildingUi(label, pct, subText){
    const stepTextEl = buildingEl.querySelector('.bld-step-text');
    const fillEl = buildingEl.querySelector('.bld-bar-fill');
    const subEl = buildingEl.querySelector('.bld-sub');
    if(stepTextEl && label) stepTextEl.textContent = label;
    if(fillEl && typeof pct === 'number' && !Number.isNaN(pct)){
      transitionState.pct = Math.max(0, Math.min(100, pct));
      fillEl.style.width = transitionState.pct.toFixed(1) + '%';
    }
    if(subEl && subText) subEl.textContent = subText;
  }

  const StarryBuildTransition = {
    start(meta = {}){
      clearBuildTimers();
      isBuilding = true;
      transitionState = {
        active: true,
        pct: 12,
        manualStageAt: 0,
        cycleIdx: 0,
        draftText: typeof meta.draftText === 'string' ? meta.draftText : (typeof meta.prompt === 'string' ? meta.prompt : ''),
        hadBlueprint: typeof meta.hadBlueprint === 'boolean' ? meta.hadBlueprint : pendingBlueprint,
        onFinish: typeof meta.onFinish === 'function' ? meta.onFinish : null,
        onFail: typeof meta.onFail === 'function' ? meta.onFail : null,
      };
      blueprintEl.hidden = true;
      buildingEl.classList.remove('is-exiting');
      buildingEl.hidden = false;
      const firstLabel = (typeof meta.label === 'string' && meta.label.trim()) ? meta.label.trim() : CYCLING_STEPS[0].label;
      renderBuildingUi(firstLabel, 12, CYCLING_STEPS[0].sub);

      /* 等待真实后端 Agent 时渐进推进至约 92%，不卡死也不提前满格 */
      creepTimerId = setInterval(() => {
        if(!transitionState.active) return;
        if(transitionState.pct < 92){
          const nextPct = Math.min(92, transitionState.pct + Math.max(0.45, (92 - transitionState.pct) * 0.06));
          renderBuildingUi(null, nextPct, null);
        }
      }, 180);

      /* 周期循环展示儿童可读中文鼓励文案（严禁英文思考链或代码流） */
      cycleTimerId = setInterval(() => {
        if(!transitionState.active) return;
        if(Date.now() - transitionState.manualStageAt < 1100) return;
        transitionState.cycleIdx = (transitionState.cycleIdx + 1) % CYCLING_STEPS.length;
        const item = CYCLING_STEPS[transitionState.cycleIdx];
        renderBuildingUi(item.label, null, item.sub);
      }, 1350);

      return this;
    },

    setStage(label, pct){
      if(!transitionState.active) return this;
      transitionState.manualStageAt = Date.now();
      const safePct = typeof pct === 'number' && !Number.isNaN(pct) ? Math.min(96, Math.max(transitionState.pct, pct)) : transitionState.pct;
      const safeLabel = typeof label === 'string' && label.trim() ? label.trim() : null;
      const sub = safePct >= 80 ? '星光搭建中 · 马上就好啦' : '星光搭建中 · 正在认真绘制';
      renderBuildingUi(safeLabel, safePct, sub);
      return this;
    },

    finish(cb){
      if(!transitionState.active){
        if(typeof cb === 'function') cb();
        return this;
      }
      clearBuildTimers();
      const doneCb = typeof cb === 'function' ? cb : transitionState.onFinish;
      transitionState.active = false;
      renderBuildingUi('搭建完成啦，正在揭晓作品！', 100, '准备就绪 · 欢迎来到新世界');
      const settleMs = REDUCED_MOTION() ? 40 : 120;
      const fadeMs = REDUCED_MOTION() ? 40 : 320;
      finishTimerId = setTimeout(() => {
        pendingReveal = true;
        try{
          if(doneCb) doneCb();
        }finally{
          const targetWork = (!activeRealId && activeThemeId === 'space-gallery') ? space : themeStageEl;
          targetWork.classList.remove('work-reveal');
          void targetWork.offsetWidth;
          targetWork.classList.add('work-reveal');
          pendingReveal = false;
        }
        buildingEl.classList.remove('is-exiting');
        void buildingEl.offsetWidth;
        buildingEl.classList.add('is-exiting');
        finishTimerId = setTimeout(() => {
          buildingEl.hidden = true;
          buildingEl.classList.remove('is-exiting');
          isBuilding = false;
        }, fadeMs);
      }, settleMs);
      return this;
    },

    fail(msg){
      if(!transitionState.active) return this;
      clearBuildTimers();
      const { draftText, hadBlueprint, onFail } = transitionState;
      transitionState.active = false;
      buildingEl.classList.add('is-exiting');
      const exitMs = REDUCED_MOTION() ? 40 : 220;
      failTimerId = setTimeout(() => {
        buildingEl.hidden = true;
        buildingEl.classList.remove('is-exiting');
        isBuilding = false;
        /* 保旧版：若原本处于蓝图引导态则恢复蓝图，否则维持当前已生成版本 */
        if(hadBlueprint){
          pendingBlueprint = true;
          renderBlueprintOverlay();
        }else{
          paint();
        }
        /* 回填原句到输入框，方便孩子修改或重发 */
        if(draftText){
          input.value = draftText;
          checkMainInputLimit();
        }
        const friendlyMsg = (typeof msg === 'string' && msg.trim())
          ? msg.trim()
          : '刚刚星光信号闪了一下，原来的作品和你说的话都保留好啦，再试一次吧！';
        notice(friendlyMsg);
        if(onFail) onFail(friendlyMsg);
      }, exitMs);
      return this;
    },

    isActive(){
      return Boolean(isBuilding || transitionState.active);
    },
  };
  window.StarryBuildTransition = StarryBuildTransition;

  /* ---------- 9B. 左侧 5 轮静态对话式提示词填空 + 完整留痕（100% 映射原版 14 字段） ---------- */
  const qaBarEl = $('#qaProgressBar');
  const suggestEl = $('.suggest');
  const qaSessionId = 'qa_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  const DEFAULT_CHAT_PLACEHOLDER = '想改哪里？告诉' + (partner ? partner.name : '小蓝') + '吧';
  let memoryTraceStore = [];

  function safeLinePrompt(v, max){
    return String(v || '').trim().slice(0, max);
  }
  function combinePrompt(selected, extra, max){
    const arr = Array.isArray(selected) ? selected.map((x) => String(x)).filter(Boolean) : [];
    const ex = safeLinePrompt(extra, max);
    if(ex) arr.push(ex);
    return arr.join('、');
  }
  /** 与 prompt-builder.origin.mjs 逐字对齐的原版提示词组装函数 */
  function buildOriginPrompt(inputObj, reference){
    const src = inputObj || {};
    const name = safeLinePrompt(src.nickname, 24) || '小小创作者';
    const grade = src.grade || '';
    const world = safeLinePrompt(src.world, 45);
    const idea = safeLinePrompt(src.idea, 900);
    const hobbies = combinePrompt(src.hobbies, src.hobbiesExtra, 160);
    const colors = combinePrompt(src.colors, src.colorsExtra, 160);
    const dream = safeLinePrompt(src.dream, 300);
    const pet = safeLinePrompt(src.pet, 120);
    const extra = safeLinePrompt(src.extra, 500);
    const arch = (!src.architecture || src.architecture === 'auto') ? 'auto' : String(src.architecture);
    const style = src.style || '';
    const plays = Array.isArray(src.plays) ? src.plays.filter((x) => typeof x === 'string' && x.trim() !== '') : [];
    const d = (reference && reference.name && reference.arch && reference.ref) ? reference : null;

    const parts = [
      '# ' + (world || name + '的个人 AI 空间'),
      '请使用已安装的「星启-第一课个人AI空间Skill-V1.0」（内部标识 starry-creator-studio，RC5），根据以下学生创意原创开发一个可探索、可互动、可持续修改的个人 AI 空间。若 Skill 不可用，请如实说明，不要假装调用。',
      '## 一、我的信息',
      '- 昵称：' + name,
      grade && ('- 年级：' + grade),
      hobbies && ('- 兴趣：' + hobbies),
      dream && ('- 梦想：' + dream),
      pet && ('- 伙伴：' + pet),
      '',
      '## 二、我的世界与灵感',
      world && ('- 世界名称：' + world),
      d
        ? ('- 参考案例：' + d.name + '（' + d.arch + '）。参考它的体验方向：' + d.ref + '。案例仅作为灵感，不复制原有角色、完整地图、个人信息或专属美术；如果没有案例源码，就以文字描述作为参考。')
        : '- 不选固定案例，根据我的想象进行自由原创。',
      arch === 'auto'
        ? '- 创作架构：根据实际需求自主选择 A01/A02/A03/A04。'
        : ('- 创作架构偏好：' + arch + ' ' + (ARCH_TITLES[arch] || '') + '。'),
      style && ('- 美术偏好：' + style),
      colors && ('- 喜欢的颜色：' + colors),
      idea && ('- 我想象的世界：\\n' + idea),
      plays.length > 0 && ('- 我想体验的玩法：' + plays.join('、')),
      extra && ('- 其他创意与修改：\\n' + extra),
      '',
      '## 三、创作和交付要求',
      '1. 以孩子的明确创意为主，AI 自主补充合理的世界观、独特主视觉、角色和互动。优先复用 Skill 的成熟美术与运行组件，不套固定模板；缺失能力原创开发。',
      '2. 包含个人介绍、可达的作品馆及至少一个真正可操作的互动。作品馆预留个人IP、原创绘本、原创代码动画、原创小游戏和其他创意作品，不虚构已完成作品。',
      '3. 适合小学生，保持清晰文字、协调配色、精致美术、电脑与手机适配；不索取或展示真实姓名、地址、学校、联系方式等敏感信息。',
      '4. 优先课堂快速创作路径，建议总预算约5分钟并预留验收时间，不静默删除明确需求。如需真实3D，先检查 WebGL2，失败时如实说明并征得同意再选替代方案。',
      '5. 输出可离线运行的单文件 HTML；使用真实浏览器检查画面、核心互动和保存反馈，避免空白画布。简要说明实际生成耗时、测试结果与未验证项，不假称上线。',
    ];
    return parts.filter((v) => typeof v === 'string' && v !== '').join('\\n');
  }

  function createEmptyQaDraft(themeMeta){
    const isReal = Boolean(activeRealId && REAL_TEMPLATE_MAP[activeRealId]);
    return {
      nickname: '',
      grade: '',
      hobbies: [],
      hobbiesExtra: '',
      dream: '',
      pet: '',
      referenceId: isReal ? activeRealId : '',
      architecture: isReal && themeMeta && themeMeta.arch ? themeMeta.arch : 'auto',
      style: '',
      colors: [],
      colorsExtra: '',
      world: '',
      idea: '',
      plays: [],
      extra: '',
    };
  }

  let qaState = {
    mode: 'idle',        // 'idle' | 'qa' | 'generated'
    step: 0,             // 0..3 问答轮，4 为清晰清单确认
    editingStep: null,   // 从清单点「改这里」跳转回来时的目标轮次
    draft: createEmptyQaDraft(null),
    qaTurns: [],
    activeTrace: null,
  };

  function persistTraceRecord(trace, action){
    const cloned = JSON.parse(JSON.stringify(trace));
    memoryTraceStore = memoryTraceStore.filter((t) => t.traceId !== cloned.traceId);
    memoryTraceStore.push(cloned);
    if(memoryTraceStore.length > 30) memoryTraceStore = memoryTraceStore.slice(-30);
    window.__STARRY_PROMPT_TRACE__ = {
      latest: cloned,
      history: memoryTraceStore.slice(),
    };
    if(window.parent !== window){
      try{
        window.parent.postMessage({ type: 'starry:prompt-trace', action: action || 'initial', trace: cloned }, '*');
      }catch{}
    }else{
      try{
        const raw = window.localStorage.getItem(TRACE_STORAGE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        const arr = Array.isArray(list) ? list.filter((t) => t && t.traceId !== cloned.traceId) : [];
        arr.push(cloned);
        window.localStorage.setItem(TRACE_STORAGE_KEY, JSON.stringify(arr.slice(-30)));
      }catch{}
    }
    return cloned;
  }

  function saveQaDraftLocal(){
    try{
      window.localStorage.setItem(QA_DRAFT_STORAGE_KEY, JSON.stringify({
        draft: qaState.draft,
        step: qaState.step,
      }));
    }catch{}
  }

  function recordQaTurn(stepIdx, stepTitle, botPrompt, selectedChips, userText){
    const entry = {
      step: stepIdx + 1,
      stepTitle,
      botPrompt,
      selectedChips: Array.isArray(selectedChips) ? selectedChips.slice() : [],
      userText: String(userText || '').trim(),
      answeredAt: new Date().toISOString(),
    };
    const idx = qaState.qaTurns.findIndex((t) => t.step === entry.step);
    if(idx >= 0) qaState.qaTurns[idx] = entry;
    else qaState.qaTurns.push(entry);
    qaState.qaTurns.sort((a, b) => a.step - b.step);
  }

  function getActiveReferenceObj(){
    if(!qaState.draft.referenceId) return null;
    return PROMPT_REFS[qaState.draft.referenceId] || null;
  }

  function buildTraceFromQa(stage){
    const d = qaState.draft;
    const structuredInput = {
      nickname: safeLinePrompt(d.nickname, 24) || '小小创作者',
      grade: d.grade || '',
      hobbies: d.hobbies.slice(),
      hobbiesExtra: safeLinePrompt(d.hobbiesExtra, 160),
      dream: safeLinePrompt(d.dream, 300),
      pet: safeLinePrompt(d.pet, 120),
      world: safeLinePrompt(d.world, 45),
      idea: safeLinePrompt(d.idea, 900),
      architecture: d.architecture || 'auto',
      style: d.style || '',
      colors: d.colors.slice(),
      colorsExtra: safeLinePrompt(d.colorsExtra, 160),
      plays: d.plays.slice(),
      extra: safeLinePrompt(d.extra, 500),
    };
    const refObj = getActiveReferenceObj();
    const assembledPrompt = buildOriginPrompt(structuredInput, refObj);
    return {
      traceId: 'trace_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      sessionId: qaSessionId,
      createdAt: new Date().toISOString(),
      stage: stage || 'initial_qa',
      promptVersion: PROMPT_CFG.promptVersion || '第一课个人AI空间Skill-V1.0',
      qaTurns: qaState.qaTurns.slice(),
      structuredInput,
      reference: refObj ? { id: refObj.id, name: refObj.name, arch: refObj.arch, ref: refObj.ref } : null,
      assembledPrompt,
      refinements: [],
    };
  }

  function updateQaChrome(){
    const inQa = qaState.mode === 'qa';
    if(qaBarEl){
      qaBarEl.hidden = !inQa;
      if(inQa){
        const curStep = qaState.editingStep !== null ? qaState.editingStep : qaState.step;
        const dots = [0, 1, 2, 3, 4].map((i) => {
          const cls = i < curStep ? 'is-done' : (i === curStep ? 'is-now' : '');
          return '<i class="' + cls + '"></i>';
        }).join('');
        const label = qaState.editingStep !== null
          ? '修改第 ' + (qaState.editingStep + 1) + ' 步'
          : '第 ' + (qaState.step + 1) + ' / 5 步';
        qaBarEl.innerHTML =
          '<div class="qa-prog-left">' +
            '<span class="qa-prog-text">' + label + '</span>' +
            '<span class="qa-prog-dots" aria-hidden="true">' + dots + '</span>' +
          '</div>' +
          '<button type="button" class="qa-skip-all" id="qaSkipAllBtn">跳过直接搭建</button>';
        const skipBtn = $('#qaSkipAllBtn');
        if(skipBtn){
          skipBtn.onclick = () => triggerInitialGenerateFromQa(true);
        }
      }
    }
    if(suggestEl){
      suggestEl.hidden = inQa;
    }
    const pName = partner ? partner.name : '小蓝';
    if(!inQa){
      input.placeholder = '想改哪里？告诉' + pName + '吧（如改标题、换天空、加功能想法）';
      return;
    }
    const activeStep = qaState.editingStep !== null ? qaState.editingStep : qaState.step;
    const placeholders = [
      '输入你的昵称（必填），例如：小星、糖糖队长',
      '还喜欢什么？例如观察星星、研究恐龙（选填）',
      '还有其他喜欢的颜色吗？（选填）',
      '描述你想要的世界画面，例如云朵上的城堡（选填）',
      '核对上方清单，点「确认，开始生成初版」或点「改这里」修改',
    ];
    input.placeholder = placeholders[activeStep] || DEFAULT_CHAT_PLACEHOLDER;
  }

  function appendQaBubble(text, isUser){
    const row = document.createElement('div');
    row.className = 'line ' + (isUser ? 'user' : 'bot');
    row.dataset.qaLine = '1';
    if(!isUser){
      const img = document.createElement('img');
      img.src = FACE_SRC;
      img.alt = partner ? partner.name : '小蓝';
      row.append(img);
    }
    const b = document.createElement('div');
    b.className = 'bubble';
    b.textContent = text;
    row.append(b);
    chat.append(row);
    chat.scrollTop = chat.scrollHeight;
    return row;
  }

  function settleActiveQaCard(){
    $$('.qa-card-wrap:not(.is-settled)').forEach((el) => el.classList.add('is-settled'));
  }

  function renderQaStepCard(stepIdx){
    settleActiveQaCard();
    qaState.step = qaState.editingStep !== null ? qaState.step : stepIdx;
    const activeStep = qaState.editingStep !== null ? qaState.editingStep : stepIdx;
    const isEditing = qaState.editingStep !== null;
    const d = qaState.draft;
    const theme = getActiveThemeMeta();
    const pName = partner ? partner.name : '小蓝';

    updateQaChrome();
    renderBlueprintOverlay();

    const card = document.createElement('div');
    card.className = 'qa-card-wrap';
    card.dataset.qaStep = String(activeStep);

    if(activeStep === 0){
      const botMsg = isEditing
        ? '来修改「小小创作者」信息吧～填好昵称和年级后点保存即可回到清单。'
        : '嗨！我是' + pName + '，我们先用几句对话把你的专属灵感定下来吧～你希望大家怎么称呼你（填个昵称就好），现在几年级啦？';
      appendQaBubble(botMsg, false);

      const gradeField = PROMPT_FIELDS.grade || { options: [] };
      const grades = (gradeField.options || []).filter((o) => o.value).map((o) => o.label);
      const chipsHtml = grades.map((g) =>
        '<button type="button" class="qa-chip' + (d.grade === g ? ' is-on' : '') + '" data-qa-grade="' + escapeHtml(g) + '">' + escapeHtml(g) + '</button>'
      ).join('') +
        '<button type="button" class="qa-chip' + (!d.grade ? ' is-on' : '') + '" data-qa-grade="">先不说</button>';

      card.innerHTML =
        '<div class="qa-sec-title"><span>我的年级</span><span class="qa-sec-sub">选填 · 点一下就好</span></div>' +
        '<div class="qa-chips">' + chipsHtml + '</div>' +
        '<p class="qa-hint">在底部输入框打上你的昵称（必填），按回车或点下面按钮继续。</p>' +
        '<div class="qa-actions">' +
          '<button type="button" class="qa-btn-primary" data-qa-next>' + (isEditing ? '保存并返回清单' : '填好了，下一步 →') + '</button>' +
        '</div>';
      chat.append(card);
      input.value = d.nickname || '';
      checkMainInputLimit();

      card.querySelectorAll('[data-qa-grade]').forEach((btn) => {
        btn.onclick = () => {
          d.grade = btn.dataset.qaGrade || '';
          card.querySelectorAll('[data-qa-grade]').forEach((b) => b.classList.toggle('is-on', (b.dataset.qaGrade || '') === d.grade));
          saveQaDraftLocal();
          renderBlueprintOverlay();
        };
      });
      card.querySelector('[data-qa-next]').onclick = () => submitCurrentQaStep(input.value, false);
    }else if(activeStep === 1){
      const botMsg = isEditing
        ? '来调整你的爱好、梦想或好伙伴吧～改完点保存回到清单。'
        : '太好了，' + (d.nickname || '小小创作者') + '！你平时喜欢做什么？有梦想或好伙伴也可以告诉我哦～';
      appendQaBubble(botMsg, false);

      const hobbies = (PROMPT_FIELDS.hobbies && PROMPT_FIELDS.hobbies.chips) || [];
      const chipsHtml = hobbies.map((h) =>
        '<button type="button" class="qa-chip' + (d.hobbies.includes(h) ? ' is-on' : '') + '" data-qa-hobby="' + escapeHtml(h) + '">' + escapeHtml(h) + '</button>'
      ).join('');

      card.innerHTML =
        '<div class="qa-sec-title"><span>我喜欢做什么？</span><span class="qa-sec-sub">可多选</span></div>' +
        '<div class="qa-chips">' + chipsHtml + '</div>' +
        '<div class="qa-mini-fields">' +
          '<div class="qa-mini-field">' +
            '<label for="qaDreamInput">我的梦想（选填）</label>' +
            '<input id="qaDreamInput" type="text" maxlength="300" placeholder="例如：我想成为宇宙探险家，发现新的星球。" value="' + escapeHtml(d.dream) + '">' +
          '</div>' +
          '<div class="qa-mini-field">' +
            '<label for="qaPetInput">我的好伙伴（选填）</label>' +
            '<input id="qaPetInput" type="text" maxlength="120" placeholder="例如：一只叫布丁的橙色小兔子" value="' + escapeHtml(d.pet) + '">' +
          '</div>' +
        '</div>' +
        '<p class="qa-hint">还喜欢其他活动？可以直接填在底部输入框，或者直接点下一步。</p>' +
        '<div class="qa-actions">' +
          '<button type="button" class="qa-btn-primary" data-qa-next>' + (isEditing ? '保存并返回清单' : '下一步 →') + '</button>' +
          (isEditing ? '' : '<button type="button" class="qa-btn-ghost" data-qa-skip>跳过这步</button>') +
        '</div>';
      chat.append(card);
      input.value = d.hobbiesExtra || '';
      checkMainInputLimit();

      card.querySelectorAll('[data-qa-hobby]').forEach((btn) => {
        btn.onclick = () => {
          const val = btn.dataset.qaHobby;
          const idx = d.hobbies.indexOf(val);
          if(idx >= 0) d.hobbies.splice(idx, 1);
          else d.hobbies.push(val);
          btn.classList.toggle('is-on', d.hobbies.includes(val));
          saveQaDraftLocal();
          renderBlueprintOverlay();
        };
      });
      const dreamInp = card.querySelector('#qaDreamInput');
      const petInp = card.querySelector('#qaPetInput');
      if(dreamInp) dreamInp.oninput = () => { d.dream = dreamInp.value; saveQaDraftLocal(); };
      if(petInp) petInp.oninput = () => { d.pet = petInp.value; saveQaDraftLocal(); };
      card.querySelector('[data-qa-next]').onclick = () => submitCurrentQaStep(input.value, false);
      const skipBtn = card.querySelector('[data-qa-skip]');
      if(skipBtn) skipBtn.onclick = () => submitCurrentQaStep('', true);
    }else if(activeStep === 2){
      const tplLabel = activeRealId && REAL_TEMPLATE_MAP[activeRealId] ? REAL_TEMPLATE_MAP[activeRealId].label : theme.label;
      const botMsg = isEditing
        ? '来修改你的参考灵感、画风或喜欢的颜色吧～'
        : '接下来定世界的样子！默认带上你选的「' + tplLabel + '」灵感，挑挑喜欢的画风和颜色吧～';
      appendQaBubble(botMsg, false);

      const styleOpts = (PROMPT_FIELDS.style && PROMPT_FIELDS.style.options) || [];
      const colorChips = (PROMPT_FIELDS.colors && PROMPT_FIELDS.colors.chips) || [];
      const archOpts = (PROMPT_FIELDS.architecture && PROMPT_FIELDS.architecture.options) || [];
      const canUseRef = Boolean(activeRealId && PROMPT_REFS[activeRealId]);
      const useRefNow = Boolean(d.referenceId && PROMPT_REFS[d.referenceId]);

      const refHtml = canUseRef
        ? '<div class="qa-sec-title"><span>参考灵感</span><span class="qa-sec-sub">单选</span></div>' +
          '<div class="qa-chips">' +
            '<button type="button" class="qa-chip' + (useRefNow ? ' is-on' : '') + '" data-qa-ref="' + escapeHtml(activeRealId) + '">参考「' + escapeHtml(tplLabel) + '」</button>' +
            '<button type="button" class="qa-chip' + (!useRefNow ? ' is-on' : '') + '" data-qa-ref="">自由原创</button>' +
          '</div>'
        : '';

      const archHtml =
        '<div class="qa-sec-title"><span>创意空间形式</span><span class="qa-sec-sub">单选</span></div>' +
        '<div class="qa-chips">' +
          archOpts.map((o) => {
            const shortLabel = o.value === 'auto' ? 'AI 自动选' : (ARCH_TITLES[o.value] || o.label);
            return '<button type="button" class="qa-chip' + ((d.architecture || 'auto') === o.value ? ' is-on' : '') + '" data-qa-arch="' + escapeHtml(o.value) + '">' + escapeHtml(shortLabel) + '</button>';
          }).join('') +
        '</div>';

      const styleHtml =
        '<div class="qa-sec-title"><span>我喜欢的画风</span><span class="qa-sec-sub">单选</span></div>' +
        '<div class="qa-chips">' +
          styleOpts.map((o) =>
            '<button type="button" class="qa-chip' + ((d.style || '') === o.value ? ' is-on' : '') + '" data-qa-style="' + escapeHtml(o.value) + '">' + escapeHtml(o.label) + '</button>'
          ).join('') +
        '</div>';

      const colorsHtml =
        '<div class="qa-sec-title"><span>我喜欢的颜色</span><span class="qa-sec-sub">可多选</span></div>' +
        '<div class="qa-chips">' +
          colorChips.map((c) =>
            '<button type="button" class="qa-chip' + (d.colors.includes(c.value) ? ' is-on' : '') + '" data-qa-color="' + escapeHtml(c.value) + '">' +
              '<i class="qa-color-dot" style="background:' + escapeHtml(c.hex) + '"></i>' + escapeHtml(c.label) +
            '</button>'
          ).join('') +
        '</div>';

      card.innerHTML =
        refHtml + archHtml + styleHtml + colorsHtml +
        '<p class="qa-hint">还想补充其他颜色，可以直接填在底部输入框。</p>' +
        '<div class="qa-actions">' +
          '<button type="button" class="qa-btn-primary" data-qa-next>' + (isEditing ? '保存并返回清单' : '下一步 →') + '</button>' +
          (isEditing ? '' : '<button type="button" class="qa-btn-ghost" data-qa-skip>AI 帮我搭配</button>') +
        '</div>';
      chat.append(card);
      input.value = d.colorsExtra || '';
      checkMainInputLimit();

      card.querySelectorAll('[data-qa-ref]').forEach((btn) => {
        btn.onclick = () => {
          d.referenceId = btn.dataset.qaRef || '';
          if(d.referenceId && REAL_TEMPLATE_MAP[d.referenceId]){
            d.architecture = REAL_TEMPLATE_MAP[d.referenceId].arch || 'auto';
            card.querySelectorAll('[data-qa-arch]').forEach((b) => b.classList.toggle('is-on', b.dataset.qaArch === d.architecture));
          }
          card.querySelectorAll('[data-qa-ref]').forEach((b) => b.classList.toggle('is-on', (b.dataset.qaRef || '') === d.referenceId));
          saveQaDraftLocal();
          renderBlueprintOverlay();
        };
      });
      card.querySelectorAll('[data-qa-arch]').forEach((btn) => {
        btn.onclick = () => {
          d.architecture = btn.dataset.qaArch || 'auto';
          card.querySelectorAll('[data-qa-arch]').forEach((b) => b.classList.toggle('is-on', b.dataset.qaArch === d.architecture));
          saveQaDraftLocal();
          renderBlueprintOverlay();
        };
      });
      card.querySelectorAll('[data-qa-style]').forEach((btn) => {
        btn.onclick = () => {
          d.style = btn.dataset.qaStyle || '';
          card.querySelectorAll('[data-qa-style]').forEach((b) => b.classList.toggle('is-on', (b.dataset.qaStyle || '') === d.style));
          saveQaDraftLocal();
          renderBlueprintOverlay();
        };
      });
      card.querySelectorAll('[data-qa-color]').forEach((btn) => {
        btn.onclick = () => {
          const val = btn.dataset.qaColor;
          const idx = d.colors.indexOf(val);
          if(idx >= 0) d.colors.splice(idx, 1);
          else d.colors.push(val);
          btn.classList.toggle('is-on', d.colors.includes(val));
          saveQaDraftLocal();
          renderBlueprintOverlay();
        };
      });
      card.querySelector('[data-qa-next]').onclick = () => submitCurrentQaStep(input.value, false);
      const skipBtn = card.querySelector('[data-qa-skip]');
      if(skipBtn) skipBtn.onclick = () => submitCurrentQaStep('', true);
    }else if(activeStep === 3){
      const botMsg = isEditing
        ? '来修改世界名字、玩法或画面描述吧～改好点保存回到清单。'
        : '最后一步啦！给你的世界起个名字，挑几个最想在里面玩的互动，也可以写下你的脑洞画面～';
      appendQaBubble(botMsg, false);

      const plays = (PROMPT_FIELDS.plays && PROMPT_FIELDS.plays.chips) || [];
      const playsHtml = plays.map((p) =>
        '<button type="button" class="qa-chip' + (d.plays.includes(p) ? ' is-on' : '') + '" data-qa-play="' + escapeHtml(p) + '">' + escapeHtml(p) + '</button>'
      ).join('');

      card.innerHTML =
        '<div class="qa-sec-title"><span>我想在世界里做什么？</span><span class="qa-sec-sub">可多选</span></div>' +
        '<div class="qa-chips">' + playsHtml + '</div>' +
        '<div class="qa-mini-fields">' +
          '<div class="qa-mini-field">' +
            '<label for="qaWorldInput">世界叫什么名字？（选填，留空由 AI 帮你取名）</label>' +
            '<input id="qaWorldInput" type="text" maxlength="45" placeholder="例如：小星的银河探索基地" value="' + escapeHtml(d.world) + '">' +
          '</div>' +
          '<div class="qa-mini-field">' +
            '<label for="qaExtraInput">其他玩法或想对案例做的改变（选填）</label>' +
            '<input id="qaExtraInput" type="text" maxlength="500" placeholder="还想要什么有趣的功能？或者想对案例做哪些改变？" value="' + escapeHtml(d.extra) + '">' +
          '</div>' +
        '</div>' +
        '<p class="qa-hint">可以在底部输入框描述「我想要的世界」画面，或直接点下面整理清单。</p>' +
        '<div class="qa-actions">' +
          '<button type="button" class="qa-btn-primary" data-qa-next>' + (isEditing ? '保存并返回清单' : '整理我的创作清单 →') + '</button>' +
          (isEditing ? '' : '<button type="button" class="qa-btn-ghost" data-qa-skip>先用默认想法</button>') +
        '</div>';
      chat.append(card);
      input.value = d.idea || '';
      checkMainInputLimit();

      card.querySelectorAll('[data-qa-play]').forEach((btn) => {
        btn.onclick = () => {
          const val = btn.dataset.qaPlay;
          const idx = d.plays.indexOf(val);
          if(idx >= 0) d.plays.splice(idx, 1);
          else d.plays.push(val);
          btn.classList.toggle('is-on', d.plays.includes(val));
          saveQaDraftLocal();
          renderBlueprintOverlay();
        };
      });
      const worldInp = card.querySelector('#qaWorldInput');
      const extraInp = card.querySelector('#qaExtraInput');
      if(worldInp) worldInp.oninput = () => { d.world = worldInp.value; saveQaDraftLocal(); renderBlueprintOverlay(); };
      if(extraInp) extraInp.oninput = () => { d.extra = extraInp.value; saveQaDraftLocal(); };
      card.querySelector('[data-qa-next]').onclick = () => submitCurrentQaStep(input.value, false);
      const skipBtn = card.querySelector('[data-qa-skip]');
      if(skipBtn) skipBtn.onclick = () => submitCurrentQaStep('', true);
    }else{
      /* 第 5 轮：清晰分项呈现「我的创作清单」（无复制提示词按钮，仅做核对 + 单项「改这里」 + 确认生成） */
      const botMsg = '我都整理好啦！先核对一下你的创作清单，哪里还想改就点旁边的「改这里」；确认没问题咱们就生成初版，之后还能继续跟我聊着优化～';
      appendQaBubble(botMsg, false);

      const refObj = getActiveReferenceObj();
      const hobbiesText = combinePrompt(d.hobbies, d.hobbiesExtra, 160);
      const colorsText = combinePrompt(d.colors, d.colorsExtra, 160);
      const playsText = d.plays.join('、');
      const archText = d.architecture === 'auto' ? '由 AI 根据创意选择' : (ARCH_TITLES[d.architecture] || d.architecture);
      const row = (k, v, fallback) =>
        '<div class="qa-sum-row"><span>' + k + '：</span>' + (v ? escapeHtml(v) : '<em class="qa-sum-empty">' + escapeHtml(fallback) + '</em>') + '</div>';

      card.innerHTML =
        '<div class="qa-sec-title"><span>我的创作清单</span><span class="qa-sec-sub">确认后即可生成初版</span></div>' +
        '<div class="qa-summary-list">' +
          '<div class="qa-sum-block">' +
            '<div class="qa-sum-head"><strong>1. 小小创作者</strong><button type="button" class="qa-edit-btn" data-qa-edit="0">改这里</button></div>' +
            '<div class="qa-sum-rows">' +
              row('昵称', d.nickname, '未填写') +
              row('年级', d.grade, '先不说') +
            '</div>' +
          '</div>' +
          '<div class="qa-sum-block">' +
            '<div class="qa-sum-head"><strong>2. 爱好与梦想</strong><button type="button" class="qa-edit-btn" data-qa-edit="1">改这里</button></div>' +
            '<div class="qa-sum-rows">' +
              row('喜欢的活动', hobbiesText, '未选择') +
              row('我的梦想', d.dream, '暂未补充') +
              row('我的好伙伴', d.pet, '暂未补充') +
            '</div>' +
          '</div>' +
          '<div class="qa-sum-block">' +
            '<div class="qa-sum-head"><strong>3. 灵感与画风</strong><button type="button" class="qa-edit-btn" data-qa-edit="2">改这里</button></div>' +
            '<div class="qa-sum-rows">' +
              row('参考灵感', refObj ? '参考「' + refObj.name + '」' : '自由原创', '自由原创') +
              row('空间形式', archText, '由 AI 选择') +
              row('喜欢画风', d.style, '让 AI 帮我设计') +
              row('喜欢配色', colorsText, '让 AI 帮我搭配') +
            '</div>' +
          '</div>' +
          '<div class="qa-sum-block">' +
            '<div class="qa-sum-head"><strong>4. 世界与玩法</strong><button type="button" class="qa-edit-btn" data-qa-edit="3">改这里</button></div>' +
            '<div class="qa-sum-rows">' +
              row('世界名字', d.world, '由 AI 帮我取名') +
              row('想玩的互动', playsText, '由 AI 自由设计') +
              row('脑洞画面', d.idea, '暂未补充') +
              row('其他修改', d.extra, '暂无') +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="qa-actions">' +
          '<button type="button" class="qa-btn-primary" data-qa-confirm>确认，开始生成初版 ✨</button>' +
          '<button type="button" class="qa-btn-ghost" data-qa-restart>重新问一遍</button>' +
        '</div>';
      chat.append(card);
      input.value = '';
      checkMainInputLimit();

      card.querySelectorAll('[data-qa-edit]').forEach((btn) => {
        btn.onclick = () => {
          qaState.editingStep = Number(btn.dataset.qaEdit);
          renderQaStepCard(qaState.editingStep);
        };
      });
      card.querySelector('[data-qa-confirm]').onclick = () => triggerInitialGenerateFromQa(false);
      card.querySelector('[data-qa-restart]').onclick = () => {
        qaState.editingStep = null;
        qaState.qaTurns = [];
        startQaConversation(false);
      };
    }

    chat.scrollTop = chat.scrollHeight;
  }

  function submitCurrentQaStep(rawInputText, isSkip){
    const activeStep = qaState.editingStep !== null ? qaState.editingStep : qaState.step;
    const isEditing = qaState.editingStep !== null;
    const text = String(rawInputText || '').trim();
    const d = qaState.draft;

    if(activeStep === 0){
      const nick = safeLinePrompt(text || d.nickname, 24);
      if(!nick){
        notice('先给自己取一个昵称吧！');
        appendQaBubble('先在下面输入框给自己取个可爱的昵称（不用真实姓名），再发给我哦！', false);
        input.focus();
        return;
      }
      d.nickname = nick;
      input.value = '';
      checkMainInputLimit();
      const reply = '我叫「' + d.nickname + '」' + (d.grade ? '，' + d.grade : '') + '！';
      appendQaBubble(reply, true);
      recordQaTurn(0, '认识小小创作者', '请填写你的昵称和年级', d.grade ? [d.grade] : [], d.nickname);
    }else if(activeStep === 1){
      if(!isSkip){
        d.hobbiesExtra = safeLinePrompt(text, 160);
      }else{
        d.hobbies = [];
        d.hobbiesExtra = '';
        d.dream = '';
        d.pet = '';
      }
      input.value = '';
      checkMainInputLimit();
      const summaryParts = [];
      const hb = combinePrompt(d.hobbies, d.hobbiesExtra, 160);
      if(hb) summaryParts.push('喜欢' + hb);
      if(d.dream) summaryParts.push('梦想是「' + d.dream + '」');
      if(d.pet) summaryParts.push('好伙伴是「' + d.pet + '」');
      const reply = summaryParts.length ? summaryParts.join('，') : '这一步先跳过，交给小蓝自由发挥！';
      appendQaBubble(reply, true);
      recordQaTurn(1, '爱好与梦想', '平时喜欢做什么？有梦想或好伙伴吗？', d.hobbies, [d.hobbiesExtra, d.dream, d.pet].filter(Boolean).join(' / '));
    }else if(activeStep === 2){
      if(!isSkip){
        d.colorsExtra = safeLinePrompt(text, 160);
      }else{
        d.style = '';
        d.colors = [];
        d.colorsExtra = '';
      }
      input.value = '';
      checkMainInputLimit();
      const refObj = getActiveReferenceObj();
      const cols = combinePrompt(d.colors, d.colorsExtra, 160);
      const parts = [refObj ? '参考「' + refObj.name + '」' : '自由原创'];
      if(d.style) parts.push(d.style + '画风');
      if(cols) parts.push('配色：' + cols);
      const reply = isSkip ? '画风和颜色交给小蓝来搭配！' : parts.join('，');
      appendQaBubble(reply, true);
      recordQaTurn(2, '灵感与画风配色', '选择参考灵感、画风和喜欢的颜色', [d.style, ...d.colors].filter(Boolean), d.colorsExtra);
    }else if(activeStep === 3){
      if(!isSkip){
        d.idea = safeLinePrompt(text, 900);
      }else{
        d.world = '';
        d.idea = '';
        d.plays = [];
        d.extra = '';
      }
      input.value = '';
      checkMainInputLimit();
      const parts = [];
      if(d.world) parts.push('世界叫「' + d.world + '」');
      if(d.plays.length) parts.push('想玩：' + d.plays.join('、'));
      if(d.idea) parts.push(d.idea);
      if(d.extra) parts.push('补充：' + d.extra);
      const reply = parts.length ? parts.join('；') : '先按默认想法来，帮我整理清单吧！';
      appendQaBubble(reply, true);
      recordQaTurn(3, '世界名字与玩法', '给世界取名并选择想玩的互动', d.plays, [d.world, d.idea, d.extra].filter(Boolean).join(' / '));
    }

    saveQaDraftLocal();
    if(isEditing){
      qaState.editingStep = null;
      qaState.step = 4;
      renderQaStepCard(4);
    }else{
      const nextStep = Math.min(4, activeStep + 1);
      qaState.step = nextStep;
      renderQaStepCard(nextStep);
    }
  }

  function startQaConversation(keepDraft){
    const theme = getActiveThemeMeta();
    qaState.mode = 'qa';
    qaState.step = 0;
    qaState.editingStep = null;
    if(!keepDraft){
      qaState.draft = createEmptyQaDraft(theme);
      qaState.qaTurns = [];
    }else{
      if(activeRealId && REAL_TEMPLATE_MAP[activeRealId]){
        qaState.draft.referenceId = activeRealId;
        qaState.draft.architecture = REAL_TEMPLATE_MAP[activeRealId].arch || 'auto';
      }
    }
    $$('.chat > .line, .chat > .qa-card-wrap').forEach((el) => {
      if(el.dataset.qaLine || el.classList.contains('qa-card-wrap') || el.dataset.themeWelcome){
        el.remove();
      }else{
        el.dataset.seedChat = '1';
        el.hidden = true;
      }
    });
    renderQaStepCard(0);
  }

  function inferToneFromColors(colors){
    const joined = (colors || []).join(',');
    if(/粉/.test(joined)) return 'pink';
    if(/海洋蓝|森林绿/.test(joined)) return 'sea';
    return '';
  }

  function triggerInitialGenerateFromQa(isQuickSkip){
    if(isBuilding){
      notice('小蓝正在搭建画板，稍等一下就好啦！');
      return;
    }
    const theme = getActiveThemeMeta();
    if(isQuickSkip && !safeLinePrompt(qaState.draft.nickname, 24)){
      qaState.draft.nickname = '小小创作者';
    }
    settleActiveQaCard();
    if(isQuickSkip){
      appendQaBubble('直接按当前灵感帮我搭建初版吧！', true);
      recordQaTurn(0, '快捷直通搭建', '跳过问答，使用默认灵感搭建', [], qaState.draft.nickname);
    }else{
      appendQaBubble('创作清单确认没问题，开始生成初版吧！', true);
    }

    const trace = buildTraceFromQa(isQuickSkip ? 'quick_skip' : 'initial_qa');
    qaState.activeTrace = trace;
    qaState.mode = 'generated';
    updateQaChrome();

    const change = {};
    const customTitle = safeLinePrompt(qaState.draft.world, 14);
    if(customTitle) change.title = customTitle;
    else if(qaState.draft.nickname && qaState.draft.nickname !== '小小创作者'){
      const autoTitle = safeLinePrompt(qaState.draft.nickname + '的' + theme.label, 14);
      if(autoTitle) change.title = autoTitle;
    }
    const inferredTone = inferToneFromColors(qaState.draft.colors);
    if(inferredTone) change.tone = inferredTone;

    stepTo(2);
    StarryBuildTransition.start({
      draftText: '',
      hadBlueprint: true,
      label: '正在读懂你的创意想法…',
    });

    requestParentAgent('initial', trace, '').then((resp) => {
      if(resp && resp.ok && resp.mode === 'live' && resp.result && typeof resp.result.html === 'string' && resp.result.html.trim()){
        const r = resp.result;
        const workObj = {
          html: r.html,
          isolated: isolateRealTemplateHtml(r.html),
          title: r.title || change.title || theme.label,
          version: Number(r.version) || 1,
          summary: r.summary || ('「' + (r.title || theme.label) + '」初版已经搭好啦！'),
          instruction: null,
        };
        agentLiveWorks = [workObj];
        activeAgentWorkIdx = 0;
        mountedAgentWorkKey = '';
        StarryBuildTransition.finish(() => {
          pendingBlueprint = false;
          states[0] = { ...states[0], ...change, title: workObj.title };
          version = 0;
          paint();
          line(workObj.summary + ' 右边可以直接点着玩，还想改哪里都可以继续跟我说哦～');
        });
        return;
      }

      if(resp && resp.ok === false){
        qaState.mode = 'qa';
        qaState.step = 4;
        qaState.editingStep = null;
        updateQaChrome();
        StarryBuildTransition.fail(resp.error || '创作助手暂时有点忙，清单都保留好啦，再点一次试试吧！');
        renderQaStepCard(4);
        return;
      }

      /* 静态离线 Mock 模式：保持原有流畅星光搭建过渡 */
      if(window.parent === window){
        persistTraceRecord(trace, 'initial');
      }
      const demoDelay = REDUCED_MOTION() ? 180 : 950;
      buildTimerIds.push(setTimeout(() => {
        StarryBuildTransition.setStage('正在点亮互动机关与小细节…', 84);
      }, Math.round(demoDelay * 0.5)));
      buildTimerIds.push(setTimeout(() => {
        StarryBuildTransition.finish(() => {
          pendingBlueprint = false;
          states[0] = { ...states[0], ...change };
          version = 0;
          paint();
          const scroller = (!activeRealId && activeThemeId === 'space-gallery' ? space : themeStageEl).querySelector('.site-scroll');
          if(scroller) scroller.scrollTop = 0;
          const doneMsg = '「' + (states[0].title || theme.label) + '」初版已经按你的创作清单搭好啦！现在可以点右边体验，或者直接在下面告诉我还想优化哪里（比如改标题、换天空、加新玩法想法）～';
          line(inCharacter(doneMsg, change));
        });
      }, demoDelay));
    });
  }

  function recordRefinementOnTrace(instruction, appliedLocally, notes){
    if(!qaState.activeTrace){
      qaState.activeTrace = buildTraceFromQa('direct_chat');
    }
    const item = {
      id: 'ref_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      instruction: String(instruction || '').trim(),
      createdAt: new Date().toISOString(),
      appliedLocally: Boolean(appliedLocally),
      notes: Array.isArray(notes) ? notes.slice() : [],
    };
    qaState.activeTrace = {
      ...qaState.activeTrace,
      stage: 'agent_refine',
      refinements: [...(qaState.activeTrace.refinements || []), item],
    };
    qaState.activeTrace = persistTraceRecord(qaState.activeTrace, 'refine');
  }

  function renderBlueprintOverlay(){
    const theme = getActiveThemeMeta();
    const d = qaState.draft;
    const coverSrc = activeRealId && theme.cover ? resolveTemplateCoverUrl(theme) : '';
    const visualHtml = (activeRealId && theme.cover)
      ? '<div class="bp-cover-wrap"><img class="bp-cover-img" src="' + escapeHtml(coverSrc) + '" alt="' + escapeHtml(theme.label) + '"></div>'
      : '<div class="bp-icon" aria-hidden="true">' + (
          theme.id === 'space-gallery'
            ? '<img src="' + space.querySelector('.moon').src + '" alt="" style="width:46px;height:46px">'
            : themeHeroSvg(theme.id).replace('<svg ', '<svg style="width:48px;height:48px" ')
        ) + '</div>';

    const titleText = d.world
      ? '「' + d.world + '」创作蓝图'
      : (d.nickname ? d.nickname + '的「' + theme.label + '」蓝图' : '「' + theme.label + '」星光蓝图已就位');

    const tags = [];
    if(d.nickname) tags.push('创作者：' + d.nickname);
    if(d.style) tags.push('画风：' + d.style);
    if(d.colors.length) tags.push('配色：' + d.colors.slice(0, 3).join('、'));
    if(d.plays.length) tags.push('玩法：' + d.plays.slice(0, 3).join('、'));
    const tagsHtml = tags.length
      ? '<div class="bp-tags">' + tags.map((t) => '<span class="bp-tag">' + escapeHtml(t) + '</span>').join('') + '</div>'
      : '';

    blueprintEl.innerHTML =
      '<div class="bp-card">' +
        '<span class="bp-corner tl"></span><span class="bp-corner tr"></span>' +
        '<span class="bp-corner bl"></span><span class="bp-corner br"></span>' +
        '<span class="bp-chip">' + SPARK_SVG + escapeHtml(theme.badge) + ' · 待生成</span>' +
        visualHtml +
        '<h3>' + escapeHtml(titleText) + '</h3>' +
        '<p>在左侧跟着' + escapeHtml(partner ? partner.name : '小蓝') + '一步步聊天填好灵感，确认清单后就能点亮你的专属世界。</p>' +
        tagsHtml +
        '<div class="bp-tip">↙ 左侧完成问答或点「跳过问答，直接搭建」</div>' +
      '</div>';
    blueprintEl.hidden = false;
    buildingEl.hidden = true;
    if(activeRealId && theme.cover){
      const imgEl = blueprintEl.querySelector('.bp-cover-img');
      if(imgEl) hydrateCoverFromParentAsync(theme, imgEl);
    }
  }

  function hydrateThemeFrom03(rawPayload){
    const themeId = resolveThemeId(rawPayload);
    if(!themeId) return;
    const token = extractThemeToken(rawPayload);
    if(token && token === lastHydratedToken && pendingBlueprint) return;
    lastHydratedToken = token || themeId;

    if(REAL_TEMPLATE_MAP[themeId]){
      activeRealId = themeId;
      activeThemeId = 'space-gallery';
      mountedRealTplId = '';
    }else{
      activeRealId = null;
      activeThemeId = themeId;
      mountedRealTplId = '';
    }
    const theme = getActiveThemeMeta();

    /* 重置为该主题的初始版本并进入左侧 5 轮问答模式（绝不自动生成） */
    clearBuildTimers();
    transitionState.active = false;
    isBuilding = false;
    pendingBlueprint = true;
    agentLiveWorks = [];
    activeAgentWorkIdx = -1;
    mountedAgentWorkKey = '';
    states.length = 0;
    states.push({
      title: theme.title,
      text: theme.caption,
      tone: '',
      moon: '',
      shoot: false,
      images: config.initial,
      note: theme.label,
    });
    version = 0;

    paint();
    startQaConversation(false);
  }

  function playLocalDemoTransition(draftText, hadBlueprint, onComplete){
    const demoDuration = REDUCED_MOTION() ? 220 : 1380;
    StarryBuildTransition.start({
      draftText,
      hadBlueprint,
      label: '正在读懂你的创意想法…',
      onFinish: onComplete,
    });
    buildTimerIds.push(setTimeout(() => {
      StarryBuildTransition.setStage('正在布置星光场景与色彩…', 46);
    }, Math.round(demoDuration * 0.34)));
    buildTimerIds.push(setTimeout(() => {
      StarryBuildTransition.setStage('正在点亮互动机关与小细节…', 84);
    }, Math.round(demoDuration * 0.70)));
    buildTimerIds.push(setTimeout(() => {
      StarryBuildTransition.finish();
    }, demoDuration));
  }

  /* 解析用户输入并支持 16 真模板 / 4 主题首生成 + 增量微调（含欢迎语与未加引号感叹号保留） */
  function stripOuterQuotes(str){
    const s = String(str || '').trim();
    if((s.startsWith('“') && s.endsWith('”')) || (s.startsWith('「') && s.endsWith('」')) || (s.startsWith('"') && s.endsWith('"'))){
      return s.slice(1, -1).trim();
    }
    return s.replace(/[。，]$/, '').trim();
  }
  function computeDraftChange(text){
    const theme = getActiveThemeMeta();
    const change = {}, notes = [];
    function set(k, v, label){ change[k] = v; notes.push(label); }

    const rename = text.match(/(名称|名字|副标题|标题|介绍|简介|欢迎语)(?:改[为成]|换[为成]|叫|写成|是|[:：])\s*(.+)$/);
    if(rename){
      const cleanVal = stripOuterQuotes(rename[2]);
      const isTitle = /^(标题|名称|名字)$/.test(rename[1]);
      const limit = isTitle ? 14 : 32;
      if(!cleanVal){
        return { error: '还没有写下新的内容哦，告诉我你想改成什么吧！' };
      }
      if(Array.from(cleanVal).length > limit){
        return { error: '这行有些长，试试缩到 ' + limit + ' 个字以内。' };
      }
      set(isTitle ? 'title' : 'text', cleanVal, isTitle ? '新标题' : (rename[1] === '欢迎语' ? '新欢迎语' : '新介绍'));
    }else if(/恢复原[样版]|从头来|恢复最初/.test(text)){
      change.tone = ''; change.moon = ''; change.shoot = false;
      change.title = states[0].title; change.text = states[0].text;
      notes.push('原来的样式');
    }else{
      if(/(?:天空|背景|夜空|画面).{0,4}(?:粉|桃花|樱花)|(?:粉(?:色)?|桃花|樱花)(?:的)?(?:天空|背景|夜空)/.test(text)) set('tone', 'pink', '粉色天空');
      else if(/(?:天空|背景|夜空|画面).{0,4}(?:青|绿|海洋|极光|薄荷)|(?:青(?:色|蓝)?|海洋|极光|薄荷)(?:的)?(?:天空|背景|夜空|风)/.test(text)) set('tone', 'sea', '青色天空');
      else if(/(?:天空|背景|夜空|画面).{0,4}(?:蓝|原样|原来)|(?:蓝(?:色)?|深蓝|原来)(?:的)?(?:天空|背景|夜空)/.test(text)) set('tone', '', '蓝色天空');

      if(/流星/.test(text)){
        const add = !/去掉|删|取消|不要|拿掉|移除|去除|关掉/.test(text);
        set('shoot', add, add ? '加上流星' : '去掉流星');
      }
      if(new RegExp('月亮|月球|摩天轮|风车|蘑菇屋|' + theme.heroScaleWord).test(text)){
        if(/(放大|变大|大一点|大一些)/.test(text)) set('moon', 'large', '放大' + theme.heroScaleWord);
        else if(/(缩小|变小|小一点|小一些)/.test(text)) set('moon', 'small', '缩小' + theme.heroScaleWord);
        else if(/(还原|恢复|原来|正常)/.test(text)) set('moon', '', '还原' + theme.heroScaleWord);
      }
    }
    return { change, notes };
  }

  function handleDreamSubmit(raw, isQuick){
    if(qaState.mode === 'qa' && !isQuick){
      const activeStep = qaState.editingStep !== null ? qaState.editingStep : qaState.step;
      if(activeStep === 4){
        const textCheck = String(raw || '').trim();
        if(!textCheck){
          triggerInitialGenerateFromQa(false);
          return;
        }
        /* 清单页如孩子直接输入了额外想法，自动记进 extra 并刷新清单 */
        qaState.draft.extra = [qaState.draft.extra, safeLinePrompt(textCheck, 500)].filter(Boolean).join('；').slice(0, 500);
        input.value = '';
        checkMainInputLimit();
        appendQaBubble('再补充一句：' + textCheck, true);
        renderQaStepCard(4);
        return;
      }
      submitCurrentQaStep(raw, false);
      return;
    }

    const text = String(raw || '').trim();
    if(!text){ input.focus(); return; }
    if(!isQuick && Array.from(text).length > 240){
      checkMainInputLimit();
      notice('这句话超过 240 字啦，精简到 240 字以内再发送吧（全文已为你保留）');
      input.focus();
      return;
    }
    if(isBuilding){
      notice('小蓝正在搭建画板，稍等一下就好啦！');
      return;
    }

    const wasBlueprint = pendingBlueprint;
    if(!isQuick){
      input.value = '';
      checkMainInputLimit();
    }
    line(text, true);

    /* 若当前处于真 Agent 实时生成模式，全部优化指令都交由真 Agent 增量升级并推入新版本 */
    if(!wasBlueprint && activeAgentWorkIdx >= 0 && agentLiveWorks.length > 0 && window.parent !== window){
      if(!qaState.activeTrace) qaState.activeTrace = buildTraceFromQa('direct_chat');
      const refItem = {
        id: 'ref_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        instruction: text,
        createdAt: new Date().toISOString(),
        appliedLocally: false,
        notes: ['真Agent实时优化'],
      };
      qaState.activeTrace = {
        ...qaState.activeTrace,
        stage: 'agent_refine',
        refinements: [...(qaState.activeTrace.refinements || []), refItem],
      };
      stepTo(2);
      StarryBuildTransition.start({
        draftText: isQuick ? '' : text,
        hadBlueprint: false,
        label: '正在按你的想法升级作品…',
      });
      requestParentAgent('refine', qaState.activeTrace, text).then((resp) => {
        if(resp && resp.ok && resp.mode === 'live' && resp.result && typeof resp.result.html === 'string' && resp.result.html.trim()){
          const r = resp.result;
          const prevTitle = agentLiveWorks[activeAgentWorkIdx] ? agentLiveWorks[activeAgentWorkIdx].title : getActiveThemeMeta().label;
          const nextWork = {
            html: r.html,
            isolated: isolateRealTemplateHtml(r.html),
            title: r.title || prevTitle,
            version: Number(r.version) || (agentLiveWorks.length + 1),
            summary: r.summary || ('已按你的想法更新为第 ' + (agentLiveWorks.length + 1) + ' 版！'),
            instruction: text,
          };
          agentLiveWorks = agentLiveWorks.slice(0, activeAgentWorkIdx + 1).concat([nextWork]);
          activeAgentWorkIdx = agentLiveWorks.length - 1;
          mountedAgentWorkKey = '';
          StarryBuildTransition.finish(() => {
            if(states[version]) states[version] = { ...states[version], title: nextWork.title };
            paint();
            line(nextWork.summary + '（如果不喜欢也可以点右上角「撤销」回到上一版哦～）');
          });
          return;
        }
        StarryBuildTransition.fail((resp && resp.error) || '刚刚优化遇到一点小波动，原来的作品已经好好留着，再试一次吧！');
      });
      return;
    }

    const parsed = computeDraftChange(text);
    if(parsed.error && !wasBlueprint){
      recordRefinementOnTrace(text, false, []);
      line(parsed.error);
      return;
    }

    const theme = getActiveThemeMeta();
    const { change = {}, notes = [] } = parsed;

    /* 若初版已生成但指令超出本地静态规则，记录到 refinements 供后续真 Agent 持续优化 */
    if(!wasBlueprint && !notes.length){
      recordRefinementOnTrace(text, false, ['待Agent优化']);
      line('这条优化想法我记进创作记录啦！当前为静态演示版，先为你保留现有画面；接入智能创作引擎后就能直接按这句升级作品（现在也可以试试改标题、换天空颜色或加流星哦）～');
      return;
    }

    /* 若非首次生成且状态完全没变化 */
    const previous = current();
    if(!wasBlueprint && Object.keys(change).every((k) => previous[k] === change[k])){
      recordRefinementOnTrace(text, false, ['无状态变化']);
      line('已经是这个样子啦！试试说「换成粉色天空」或者「加几颗流星」，也可以写下想让 AI 帮你加的新功能。');
      return;
    }

    if(!wasBlueprint){
      recordRefinementOnTrace(text, true, notes);
    }

    /* 所有有效指令均复用 StarryBuildTransition 播放约 1.6s 完整过渡动画，再淡入作品 */
    stepTo(2);
    playLocalDemoTransition(isQuick ? '' : text, wasBlueprint, () => {
      if(wasBlueprint){
        pendingBlueprint = false;
        states[0] = { ...states[0], ...change };
        version = 0;
        paint();
        const scroller = (!activeRealId && activeThemeId === 'space-gallery' ? space : themeStageEl).querySelector('.site-scroll');
        if(scroller) scroller.scrollTop = 0;
        const formattedNotes = notes.map((n) => (n.endsWith('天空') || n === '新标题' || n === '新介绍' || n === '新欢迎语' || n === '原来的样式') ? '换上' + n : n);
        const firstMsg = notes.length
          ? '你的「' + theme.label + '」搭好啦，还顺手' + formattedNotes.join('、') + '！点点画面中间试试看。'
          : '「' + theme.label + '」搭好啦！点一点画面试试互动，也可以点右上角「新页打开」全屏体验哦。';
        line(inCharacter(firstMsg, change));
        return;
      }

      const message = change.title ? '作品现在叫「' + change.title + '」啦！'
        : change.text ? (notes.includes('新欢迎语') ? '欢迎语已经更新为「' + change.text + '」啦！' : '介绍语写好啦！')
        : notes.length > 1 ? '都改好啦！'
        : 'shoot' in change ? (change.shoot ? '三颗流星划过天空啦！' : '流星都飞走啦。')
        : 'tone' in change ? '换成' + notes[0] + '啦！'
        : 'moon' in change ? theme.heroScaleWord + '的大小调好啦。' : '改好啦！';
      update(change, notes.join('、'), message);
    });
  }

  $('#chatform').onsubmit = (e) => {
    e.preventDefault();
    handleDreamSubmit(input.value, false);
  };
  $$('[data-prompt]').forEach((btn) => {
    btn.onclick = () => handleDreamSubmit(btn.dataset.prompt, true);
  });

  /* ---------- 10. 同步提交作品到 08/09（并兼容无父窗口直接写本地档案） ---------- */
  const origSubmitClick = $('#submit').onclick;
  $('#submit').onclick = () => {
    origSubmitClick();
    const confirmBtn = $('.modalFoot .v2-primary');
    if(confirmBtn){
      const prevClick = confirmBtn.onclick;
      confirmBtn.onclick = () => {
        prevClick?.();
        try{
          if(window.parent === window){
            const raw = localStorage.getItem('starry_lesson_archive');
            const list = raw ? JSON.parse(raw) : [];
            if(Array.isArray(list)){
              const idx = list.findIndex((e) => e && e.lesson === 1 && e.status === 'saved');
              const entry = {
                lesson: 1, status: 'saved', title: current().title, version: version + 1,
                form: getActiveThemeMeta().label,
                kind: 'generic', options: { theme: current().tone || 'default', stars: Boolean(current().shoot), extra: false },
                prompt: current().title, savedAt: Date.now(),
              };
              if(idx >= 0) list[idx] = { ...list[idx], ...entry };
              else list.push(entry);
              localStorage.setItem('starry_lesson_archive', JSON.stringify(list));
            }
          } else {
            window.parent.postMessage({
              type: 'starry:lesson1-saved',
              title: current().title,
              version: version + 1,
              form: getActiveThemeMeta().label,
            }, '*');
          }
        }catch{}
      };
    }
  };

  /* ---------- 11. 父窗口消息与本地选定主题读取 ---------- */
  function readStoredTheme(){
    try{
      const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
      if(raw) hydrateThemeFrom03(raw);
    }catch{}
  }

  window.addEventListener('message', (e) => {
    const d = e.data;
    if(!d || typeof d !== 'object') return;
    if(d.type === 'starry-ppt-complete' && Number(d.lesson) === 1){
      const btn = $('#exampleNext');
      if(btn) btn.classList.add('is-ppt-complete');
      return;
    }
    if(d.type === 'starry:template-payload' && d.requestId && pendingTemplateReqs.has(d.requestId)){
      const resolver = pendingTemplateReqs.get(d.requestId);
      pendingTemplateReqs.delete(d.requestId);
      resolver(d);
      return;
    }
    if(d.type === 'starry:agent-response' && d.requestId && pendingAgentReqs.has(d.requestId)){
      const resolver = pendingAgentReqs.get(d.requestId);
      pendingAgentReqs.delete(d.requestId);
      resolver(d);
      return;
    }
    if(d.type === 'starry:hydrate-theme'){
      hydrateThemeFrom03(d.theme ?? d);
      return;
    }
    if(d.type === 'starry:set-hash' && typeof d.hash === 'string'){
      const num = Number(d.hash.replace('#', ''));
      if(num === 4){
        /* 仅当 storage 出现了新的未消费选定主题时才切换蓝图 */
        try{
          const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
          if(raw && raw.trim() !== lastHydratedToken) hydrateThemeFrom03(raw);
        }catch{}
      }
    }
    if(d.type === 'starry:reset-legacy'){
      clearBuildTimers();
      transitionState.active = false;
      isBuilding = false;
      petDraggedByUser = false;
      petPos = null;
      lastHydratedToken = '';
      pendingBlueprint = false;
      pendingReveal = false;
      activeRealId = null;
      mountedRealTplId = '';
      agentLiveWorks = [];
      activeAgentWorkIdx = -1;
      mountedAgentWorkKey = '';
      realWebglBypassed.clear();
      activeThemeId = 'space-gallery';
      const baseTheme = THEME_MAP['space-gallery'];
      states.length = 0;
      states.push({
        title: baseTheme.title,
        text: baseTheme.caption,
        tone: '',
        moon: '',
        shoot: false,
        images: config.initial,
        note: baseTheme.label,
      });
      version = 0;
      finished.clear();
      $$('.chat > .line, .chat > .qa-card-wrap').forEach((el) => {
        if(el.dataset.themeWelcome || el.dataset.qaLine || el.classList.contains('qa-card-wrap')) el.remove();
        else el.hidden = false;
      });
      qaState = {
        mode: 'idle',
        step: 0,
        editingStep: null,
        draft: createEmptyQaDraft(baseTheme),
        qaTurns: [],
        activeTrace: null,
      };
      try{
        window.localStorage.removeItem(QA_DRAFT_STORAGE_KEY);
        window.localStorage.removeItem(TRACE_STORAGE_KEY);
      }catch{}
      memoryTraceStore = [];
      updateQaChrome();
      input.value = '';
      checkMainInputLimit();
      blueprintEl.hidden = true;
      buildingEl.hidden = true;
      applySplit(28);
      setNavOpen(false);
      closeAskPopover();
      paint();
    }
  });

  document.addEventListener('keydown', (e) => {
    if(e.key === 'Escape'){
      if(document.body.classList.contains('is-nav-open')){ e.stopPropagation(); setNavOpen(false); return; }
      if(askPopEl && !askPopEl.hidden){ e.stopPropagation(); closeAskPopover(); return; }
      const tGal = themeStageEl.querySelector('.theme-gallery');
      if(tGal && !tGal.hidden){
        e.stopPropagation();
        tGal.hidden = true;
        const scr = themeStageEl.querySelector('.site-scroll');
        if(scr) scr.inert = false;
      }
    }
  }, true);

  /* 初始同步当前步骤视觉状态 + 读取 03 选定主题（无本地选定主题时也默认以 hand 进入 5 轮对话） */
  const initStep = __bridgeView === 5 ? 0 : __bridgeView === 6 ? 1 : 2;
  syncStageVisuals(initStep);
  syncSuggestButtons();
  readStoredTheme();
  if(qaState.mode === 'idle'){
    hydrateThemeFrom03(REAL_TEMPLATE_MAP['hand'] ? 'hand' : 'space-gallery');
  }
})();
`;
}

function applyClassroomRedesignPatch(doc, { assets }) {
  const icons = navDrawerSvgIcons();
  const arrowRightSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  const collapseSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 17l-5-5 5-5M18 17l-5-5 5-5"/></svg>';

  // 1) 注入左侧可折叠导航抽屉（在 #classroom 内、header 之后）
  const drawerHtml = `
<button type="button" id="classroomNavToggle" aria-label="展开左侧导航" aria-controls="classroomNavDrawer" aria-expanded="false" title="展开导航栏">${arrowRightSvg}</button>
<div id="classroomNavBackdrop" aria-hidden="true"></div>
<aside id="classroomNavDrawer" aria-label="学生端快捷导航" aria-hidden="true">
  <div class="cr-drawer-head">
    <span>星启导航</span>
    <button type="button" id="classroomNavClose" aria-label="收起左侧导航" title="收起导航栏">${collapseSvg}</button>
  </div>
  <nav aria-label="全站页面跳转">
    <ul>
      <li><button type="button" class="cr-nav-item" data-nav-hash="#2" aria-current="page"><span class="cr-nav-ic">${icons.course}</span><span>课程</span></button></li>
      <li><button type="button" class="cr-nav-item" data-nav-hash="#create"><span class="cr-nav-ic">${icons.create}</span><span>自由创作</span></button></li>
      <li><button type="button" class="cr-nav-item" data-nav-hash="#8"><span class="cr-nav-ic">${icons.achievement}</span><span>学习成就</span></button></li>
      <li><button type="button" class="cr-nav-item" data-nav-hash="#9"><span class="cr-nav-ic">${icons.profile}</span><span>个人中心</span></button></li>
    </ul>
  </nav>
</aside>`;

  if (!doc.includes('</header>\n<main>')) {
    throw new Error('Classroom patch anchor missing: </header><main>');
  }
  doc = doc.replace('</header>\n<main>', () => `</header>${drawerHtml}\n<main>`);

  // 2) 在 #example 内干净嵌入原生 9 页交互式 PPT（保活 iframe，切页签不重载）；隐藏原 .deck 与 .pager 但保留 DOM；挂载可拖拽「问小蓝」
  const exampleFooterAnchor = '  <div class="study-footer">\n    <div class="pager" role="group" aria-label="认识个人空间翻页">';
  if (!doc.includes(exampleFooterAnchor)) {
    throw new Error('Classroom patch anchor missing: #example .study-footer');
  }
  doc = doc.replace(
    exampleFooterAnchor,
    () => `  <div class="ppt-host"><iframe id="lesson1PptFrame" src="./courseware/lesson1-ppt.html" title="第 1 课 · 知识探险交互式课件"></iframe></div>\n${exampleFooterAnchor}`,
  );

  const exampleBtnAnchor = '<button id="exampleNext" class="physical-control v2-button v2-primary v2-button-large"><span class="physical-face">去设置伙伴性格 ';
  if (!doc.includes(exampleBtnAnchor)) {
    throw new Error('Classroom patch anchor missing: #exampleNext');
  }
  const askBlueFabHtml =
    `\n<button type="button" id="askBlueFab" aria-expanded="false" aria-controls="askBluePopover" aria-label="问小蓝，可拖动小蓝位置" title="点我问小蓝，也可以拖动我的位置" hidden>` +
    `<span class="ask-pet-bob"><img src="${assets.fox}" alt="小蓝"></span>` +
    `<span class="ask-pet-tag">问小蓝</span>` +
    `</button>`;
  const askBluePopoverHtml = `
<section id="askBluePopover" aria-label="问问小蓝" hidden>
  <div class="ask-head">
    <img src="${assets.face}" alt="小蓝">
    <div class="ask-head-meta"><strong>问问小蓝</strong><span>这页看不懂的地方，都可以直接问我</span></div>
    <button type="button" id="askBlueClose" aria-label="关闭问答">${assets.close}</button>
  </div>
  <div class="ask-log" id="askBlueLog" aria-live="polite"></div>
  <div class="ask-chips">
    <button type="button" data-ask-q="个人空间是什么？">个人空间是什么？</button>
    <button type="button" data-ask-q="为什么要点月亮？">为什么要点月亮？</button>
    <button type="button" data-ask-q="第 1 课我要做什么？">第 1 课做什么？</button>
  </div>
  <p class="ask-limit-note" id="askBlueLimit" hidden></p>
  <form id="askBlueForm">
    <input type="text" id="askBlueInput" autocomplete="off" placeholder="想问小蓝什么？" aria-label="向小蓝提问">
    <button type="submit" id="askBlueSend">提问</button>
  </form>
</section>`;

  doc = doc.replace('</main>\n</div>', () => `</main>${askBlueFabHtml}${askBluePopoverHtml}\n</div>`);

  // 隐藏右侧画板冗余栏（.devices 切换胶囊与 .window-bar 浏览器地址栏）但保留 DOM 供原脚本引用
  doc = doc.replace('<div class="devices segments"', () => '<div class="devices segments" hidden');
  doc = doc.replace('<div class="window-bar" aria-hidden="true">', () => '<div class="window-bar" aria-hidden="true" hidden>');

  // 3) 左侧 .assistant 插入 5 轮对话进度微条 #qaProgressBar、底部增加超 240 字提醒容器，与 #editor 之间插入拖拽分隔条 #splitResizer
  const chatAnchor = '<div class="chat" role="log"';
  if (!doc.includes(chatAnchor)) {
    throw new Error('Classroom patch anchor missing: .chat');
  }
  doc = doc.replace(chatAnchor, () => `<div id="qaProgressBar" hidden></div>\n${chatAnchor}`);

  const composerAnchor = '</div>\n</form>';
  if (!doc.includes(composerAnchor)) {
    throw new Error('Classroom patch anchor missing: #chatform composer');
  }
  doc = doc.replace(
    /(<input[^>]*\bid="chatText"[^>]*?)\s+maxlength="240"/,
    '$1',
  );
  doc = doc.replace(composerAnchor, () => `</div>\n<p id="chatLimitHint" role="status" hidden></p>\n</form>`);

  const editorAnchor = '<section id="editor" class="canvas panel" aria-label="作品工作区">';
  if (!doc.includes(editorAnchor)) {
    throw new Error('Classroom patch anchor missing: #editor');
  }
  doc = doc.replace(
    editorAnchor,
    () =>
      `<div id="splitResizer" role="separator" aria-orientation="vertical" aria-label="调整对话区与画板宽度" aria-valuemin="22" aria-valuemax="42" aria-valuenow="28" tabindex="0"></div>\n` +
      editorAnchor,
  );

  // 4) 在 #editor .surface 内挂载多主题画板 #themeStage、生成前蓝图引导 #blueprintOverlay 与生成中 950ms 动画 #buildingOverlay
  const endStageAnchor = '<!--ENDSTAGE-->';
  if (!doc.includes(endStageAnchor)) {
    throw new Error('Classroom patch anchor missing: <!--ENDSTAGE-->');
  }
  const overlaysHtml = `<!--ENDSTAGE-->
<div id="themeStage" class="work" hidden></div>
<div id="blueprintOverlay" aria-live="polite" hidden></div>
<div id="buildingOverlay" aria-live="polite" hidden>
  <div class="bld-stars" aria-hidden="true">
    <i style="left:16%;top:28%;animation-delay:0s"></i>
    <i style="left:28%;top:66%;animation-delay:.18s"></i>
    <i style="left:42%;top:20%;animation-delay:.32s"></i>
    <i style="left:64%;top:26%;animation-delay:.1s"></i>
    <i style="left:78%;top:62%;animation-delay:.28s"></i>
    <i style="left:84%;top:34%;animation-delay:.45s"></i>
    <i style="left:22%;top:46%;animation-delay:.52s"></i>
    <i style="left:70%;top:76%;animation-delay:.38s"></i>
  </div>
  <div class="bld-core">
    <div class="bld-rings" aria-hidden="true">
      <span class="bld-ring"></span>
      <span class="bld-ring inner"></span>
      <div class="bld-badge"><img src="${assets.face}" alt=""></div>
    </div>
    <p class="bld-step-text">正在读懂你的创意想法…</p>
    <div class="bld-bar"><div class="bld-bar-fill"></div></div>
    <p class="bld-sub">第 1 步 / 共 3 步 · 准备星光画布</p>
  </div>
</div>`;
  doc = doc.replace(endStageAnchor, () => overlaysHtml);

  // 5) 追加重构 CSS（保留 100% 既有 motionEnhancementCss 与全部 @keyframes）
  const styleCloseAnchor = '</style>\n</head>';
  if (!doc.includes(styleCloseAnchor)) {
    throw new Error('Classroom patch anchor missing: </style></head>');
  }
  doc = doc.replace(styleCloseAnchor, () => `\n${buildRedesignCss()}\n</style>\n</head>`);

  // 6) 追加重构 JS 到主 <script> 末尾
  const scriptCloseAnchor = '</script>\n</body></html>';
  if (!doc.includes(scriptCloseAnchor)) {
    throw new Error('Classroom patch anchor missing: </script></body></html>');
  }
  doc = doc.replace(scriptCloseAnchor, () => `\n${buildRedesignJs(assets)}\n</script>\n</body></html>`);

  return doc;
}

module.exports = {
  applyClassroomRedesignPatch,
  THEMES,
};
