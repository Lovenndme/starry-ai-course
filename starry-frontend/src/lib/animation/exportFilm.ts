/**
 * 把一部动画带走：
 * - 网页：一个文件，断网双击也能放，每次打开都照剧本现场演；
 * - 录像：把这一场从头录成视频；
 * - 拍摄单：分镜和台词的文字稿，老师可以拿去做精修版。
 */
import { creditsOf, filmOf, ideaText, linesOf, prepareBook } from './books.ts';
import { loadStage, stillAt, type PuppetBook, type PuppetText, type RecordOptions, type StageFilm, type StarryModule, type StarryStageEngine } from './engine.ts';
import type { FilmScript } from './film-script.mjs';
import { versionOf } from './project.ts';
import { isMine } from './takes.ts';
import type { FilmProject, OwnActor } from './types.ts';

function scriptOf(project: FilmProject): FilmScript {
  const version = versionOf(project);
  if (!version) throw new Error('先生成动画，才能带走哦');
  return version.script;
}

export function wholeFilm(project: FilmProject): StageFilm {
  return filmOf(project.book, scriptOf(project), creditsOf(project.book, project.director));
}

export function fileNameOf(project: FilmProject, ext: string): string {
  return `${`${project.title}_${project.director || '小导演'}`.replace(/[\\/:*?"<>|\s]+/g, '')}.${ext}`;
}

export async function recordFilm(project: FilmProject, options: RecordOptions): Promise<{ blob: Blob; ext: string }> {
  await prepareBook(project.book);
  return (await loadStage()).record(wholeFilm(project), options);
}

/** 存进目录的小图：倒数第二段是故事最热闹的地方，取它演到一多半的样子。画不出来就不带图。 */
export async function coverOf(project: FilmProject): Promise<string | undefined> {
  try {
    await prepareBook(project.book);
    const engine = await loadStage();
    const shot = wholeFilm(project).shots.at(-2);
    if (!shot) return undefined;
    const scene = await engine.loadScene(shot.sceneData ?? shot.scene ?? '');
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 225 });
    engine.paintShot(canvas, engine.compileShot(shot, scene), stillAt(shot, 0.62));
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return undefined;
  }
}

const time = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

export function shootingList(project: FilmProject): string {
  const { book } = project;
  const script = scriptOf(project);
  const ideas = versionOf(project)?.ideas ?? {};
  let at = 0;
  const shots = script.segments.map((shot) => {
    const segment = book.segments.find((item) => item.segmentId === shot.segmentId);
    const from = at;
    at += shot.seconds;
    return [
      `第 ${shot.order} 镜　${segment?.title ?? ''}　${time(from)}–${time(at)}（${shot.seconds} 秒）　原书第 ${segment?.pageNumbers.join('、') ?? ''} 页`,
      `　原文：${segment?.sourceText.replace(/\s+/g, '') ?? ''}`,
      segment ? `　${isMine(segment, ideas[segment.segmentId]) ? '小导演说' : '小蓝准备的演法'}：${ideaText(ideas, segment)}` : '',
      '　剧本：',
      ...linesOf(book, shot).map((line) => `　　${line.start.toFixed(1)}–${line.end.toFixed(1)} 秒　${line.text}`),
    ].join('\r\n');
  });
  return [
    `《${project.title}》拍摄单`,
    `原作：${book.author || '小作者'}　导演：${project.director}　画风：${book.styleLabel}　片长：约 ${Math.round(script.totalSeconds)} 秒　第 ${script.version} 版`,
    `故事：${book.synopsis}`,
    '',
    shots.join('\r\n\r\n'),
    '',
    '精修时请保留：角色的样子、每一镜的先后因果、小导演说的动作和快慢。',
    '检查办法：关掉字幕再看一遍，看得出谁先动、为什么变、结尾停够了吗。',
  ].join('\r\n');
}

/* ---------- 单个网页 ---------- */

/** 放映引擎读进来以后会在画面数据上挂图片对象，都以下划线开头，不带走。 */
const plain = (key: string, value: unknown) => (key.startsWith('_') ? undefined : value);
const safeJson = (value: unknown) => JSON.stringify(value, plain).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '');
/** 注释的开头写成 {2}：源码里真的出现它，打进离线单文件后整页会白屏 */
const safeCode = (code: string) => code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!-{2}/g, '<\\!--');
const safeText = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export async function filmPage(project: FilmProject): Promise<string> {
  await prepareBook(project.book);
  return buildFilmPage(project, await loadStage(), window.StarryModules ?? []);
}

export function buildFilmPage(project: FilmProject, engine: Pick<StarryStageEngine, 'scenes'>, modules: StarryModule[]): string {
  const { book, director } = project;
  const script = scriptOf(project);
  const { shots, ...cards } = wholeFilm(project);
  const puppet = book.art === 'puppet';
  const data = {
    cards,
    shots: shots.map(({ sceneData, ...shot }) => ({ ...shot, ...(puppet ? {} : { sceneData: sceneData ?? engine.scenes[shot.scene ?? ''] }) })),
    puppets: puppet ? { characters: book.characters, own: book.own && Object.fromEntries(Object.entries(book.own).map(([id, { paper: _paper, ...actor }]) => [id, actor])), segments: book.segments.map(({ segmentId, sourceText, plot, visualText, cast }) => ({ segmentId, sourceText, plot, visualText, cast })) } : null,
    acts: script.segments.map((shot) => ({
      title: book.segments.find((segment) => segment.segmentId === shot.segmentId)?.title ?? '',
      id: shot.segmentId,
      seconds: shot.seconds,
      lines: linesOf(book, shot).map(({ start, end, text }) => ({ start, end, text })),
    })),
  };
  const code = modules
    .filter(({ name }) => puppet || name !== 'StarryPuppets')
    .map(({ name, make }) => `window.${name} = (${safeCode(make.toString())})(window);`)
    .join('\n');
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safeText(project.title)}</title>
<style>${PAGE_STYLE}</style>
</head>
<body>
<header><h1>${safeText(project.title)}</h1><p>原作 ${safeText(book.author || '小作者')}　导演 ${safeText(director)}</p></header>
<main>
<div id="room"><div id="screen"><canvas id="film" role="img" aria-label="动画《${safeText(project.title)}》"></canvas><button id="hit" type="button" aria-label="开始放"><span>▶</span></button></div>
<div id="bar"><button id="play" type="button">播放</button><input id="seek" type="range" min="0" step="0.05" value="0" aria-label="放到哪里了"><span id="clock"></span><button id="slow" type="button" aria-pressed="false">慢放</button><button id="words" type="button" aria-pressed="true">字幕</button><button id="sound" type="button" aria-pressed="true">声音</button><button id="full" type="button">全屏</button></div></div>
<section><h2>剧本 <small>点哪行，从哪行放</small></h2><ol id="acts"></ol></section>
</main>
<footer>这不是录像：每次打开，电脑都照着剧本现场演一遍。用「Starry 星启 · 造梦片场」制作</footer>
<script>
${code}
</script>
<script>
var DATA = ${safeJson(data)};
${safeCode(`(${runPage.toString()})(DATA);`)}
</script>
</body>
</html>`;
}

const PAGE_STYLE = `*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:radial-gradient(120% 80% at 50% 0,#3b3f7a,#1d2046 70%);color:#eceafb;font:16px/1.6 "PingFang SC","Microsoft YaHei",system-ui,sans-serif}button{font:inherit;color:inherit;cursor:pointer;border:0;background:none}header{padding:22px 24px 14px;text-align:center}h1{margin:0;font-size:26px;letter-spacing:.04em}header p{margin:2px 0 0;color:#b9b6e2;font-size:14px}main{flex:1;width:min(1320px,100%);margin:0 auto;padding:0 20px;display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:20px;align-items:start}#room{display:flex;flex-direction:column;gap:12px;background:#1d2046}#screen{position:relative;border-radius:16px;overflow:hidden;box-shadow:0 18px 50px #0b0d2480;background:#0f1130}canvas{display:block;width:100%;aspect-ratio:16/9}#hit{position:absolute;inset:0;width:100%;display:grid;place-items:center}#hit span{display:grid;place-items:center;width:76px;height:76px;padding-left:6px;border-radius:50%;background:#fffffff0;color:#6a46cf;font-size:30px;box-shadow:0 8px 30px #0007}#hit[data-on] span{display:none}#bar{display:flex;align-items:center;gap:10px;padding:0 4px}#bar button{padding:5px 13px;border-radius:999px;background:#ffffff1f;font-size:14px;white-space:nowrap}#bar button:hover{background:#ffffff33}#bar button[aria-pressed=false]{color:#9a97c6;background:#ffffff0f}#bar input{flex:1;min-width:60px;accent-color:#ffc23d}#clock{font-size:13px;color:#b9b6e2;white-space:nowrap}section{max-height:calc(100vh - 170px);overflow:auto;padding:14px 16px;border-radius:16px;background:#fffdf6;color:#4b4570;scrollbar-width:thin}h2{margin:0 0 6px;font-size:16px;color:#2b2750}h2 small{font-weight:400;font-size:12.5px;color:#8a85ab}ol{margin:0;padding:0;list-style:none}#acts>li{padding:8px 0;border-top:1px dashed #e4dcc8}#acts>li>button{display:flex;justify-content:space-between;width:100%;padding:0;font-weight:700;color:#2b2750;text-align:left}#acts small{font-weight:400;color:#8a85ab}#acts li li button{width:100%;padding:3px 8px;border-radius:8px;color:#6a6590;font-size:14px;text-align:left}#acts li li button:hover{background:#f4efff}#acts li li[data-on] button{background:#ffefc4;color:#4a3300;font-weight:700}footer{padding:18px;text-align:center;color:#9a97c6;font-size:13px}#room:fullscreen{justify-content:center;padding:12px}#room:fullscreen #screen{width:min(100%,calc((100vh - 80px)*16/9));margin:0 auto}@media(max-width:860px){main{grid-template-columns:1fr;padding:0 12px}section{max-height:none}#bar{flex-wrap:wrap}#bar input{order:-1;flex-basis:100%}h1{font-size:21px}}`;

interface PageData {
  cards: Omit<StageFilm, 'shots'>;
  shots: StageFilm['shots'];
  puppets: { characters?: never[]; own?: Record<string, OwnActor>; segments: (PuppetText & { segmentId: string })[] } | null;
  acts: { title: string; id: string; seconds: number; lines: { start: number; end: number; text: string }[] }[];
}

/** 这个函数会整段写进导出的网页里运行：只能用它自己的参数和 window 上的三个模块。 */
function runPage(data: PageData): void {
  const { StarryStage, StarrySound, StarryPuppets } = window;
  const find = (id: string) => document.getElementById(id) as HTMLElement;
  if (!StarryStage) return;
  if (data.puppets && StarryPuppets) {
    const { segments } = data.puppets;
    const places = StarryPuppets.places(segments);
    data.shots.forEach((shot) => {
      const index = segments.findIndex((segment) => segment.segmentId === shot.segmentId);
      shot.sceneData = StarryPuppets.scene(data.puppets as PuppetBook, segments[index], places[index]);
    });
  }
  const seek = find('seek') as HTMLInputElement;
  const rows: { from: number; to: number; row: HTMLElement }[] = [];
  const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const stage = new StarryStage.Stage(find('film') as HTMLCanvasElement, {
    sound: true,
    captions: true,
    onTime: (t, player) => {
      seek.max = String(player.duration);
      seek.value = String(t);
      find('clock').textContent = `${clock(t)} / ${clock(player.duration)}`;
      find('play').textContent = player.playing ? '暂停' : '播放';
      find('hit').toggleAttribute('data-on', player.playing);
      rows.forEach(({ from, to, row }) => row.toggleAttribute('data-on', t >= from && t < to));
    },
  });
  const toggle = () => (stage.playing ? stage.pause() : stage.play());
  const playFrom = (t: number) => {
    stage.seek(t);
    stage.play();
  };
  const make = (tag: string, text: string, inside: HTMLElement) => inside.appendChild(Object.assign(document.createElement(tag), { textContent: text }));
  let start = StarryStage.PRE;
  data.acts.forEach((act, index) => {
    const from = start;
    const item = make('li', '', find('acts'));
    const head = make('button', `${index + 1} ${act.title}`, item);
    make('small', `${act.seconds} 秒`, head);
    head.onclick = () => playFrom(from + 0.3);
    const list = make('ol', '', item);
    act.lines.forEach((line) => {
      const row = make('li', '', list);
      make('button', line.text, row).onclick = () => playFrom(from + line.start);
      rows.push({ from: from + line.start, to: from + line.end, row });
    });
    start += act.seconds;
  });
  const flip = (id: string, set: (on: boolean) => void) => {
    find(id).onclick = () => {
      const on = find(id).getAttribute('aria-pressed') !== 'true';
      find(id).setAttribute('aria-pressed', String(on));
      set(on);
      if (!stage.playing) stage.draw();
    };
  };
  find('hit').onclick = toggle;
  find('play').onclick = toggle;
  seek.oninput = () => stage.seek(Number(seek.value));
  flip('slow', (on) => (stage.opt.rate = on ? 0.5 : 1));
  flip('words', (on) => (stage.opt.captions = on));
  if (StarrySound) {
    find('sound').setAttribute('aria-pressed', String(!StarrySound.muted));
    flip('sound', (on) => (StarrySound.muted = !on));
  }
  find('full').onclick = () => void (document.fullscreenElement ? document.exitFullscreen() : find('room').requestFullscreen());
  document.onkeydown = (event) => {
    if (event.key === ' ' && (event.target as HTMLElement).tagName !== 'BUTTON') {
      event.preventDefault();
      toggle();
    }
  };
  window.onresize = () => stage.playing || stage.draw();
  void stage.load({ ...data.cards, shots: data.shots }).then(() => stage.seek(1.6));
}
