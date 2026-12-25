import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { actorsOf, backdropOf } from '../../lib/animation/backdrop';
import { pixelsOf, readyCutter, tapShape } from '../../lib/animation/cutter';
import type { StarryPuppetsEngine } from '../../lib/animation/engine';
import type { FilmCast } from '../../lib/animation/film-script.mjs';
import { withCut, withOwn } from '../../lib/animation/project';
import { followLoop, holesOf, inSteps, liftPiece, outline, traceLoop, type Loop, type Piece, type Shape } from '../../lib/animation/scissors';
import { awayFrom, fillIn, holds, leaveOut, sharedSize, sizeOf, tapOnce, type InHand, type Point, type Whose } from '../../lib/animation/snips';
import type { FilmBookSegment, FilmFaces, FilmProject, OwnActor, SegmentCut } from '../../lib/animation/types';
import { DrawSheet, type DrawSheetHandle } from './DrawSheet';
import { SnipSheet } from './SnipSheet';
import type { Studio } from './useStudio';

/** 剪纸台：有插画的书，从画里把角色剪下来；没有插画的书，自己画演员，顶替纸偶。 */
export function CutTable({ studio }: { studio: Studio }) {
  return studio.project?.book.art === 'page' ? <CutFromPage studio={studio} /> : <DrawActors studio={studio} />;
}

/* ───────────── 两种剪法都用得上的 ───────────── */

const sound = (name: string) => window.StarrySound?.sfx(name);
const isTouch = () => window.matchMedia('(pointer: coarse)').matches;
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isThing = ({ kind }: FilmCast) => kind === 'thing' || kind === 'place';
/** 学生自己起名字加进来的 */
const isGuest = ({ id }: FilmCast) => /^x\d+$/.test(id);
const listOf = (actors: readonly { name: string }[]) => actors.map((actor) => actor.name).join('、');

/** 存成图。solid：整张都有颜色，浏览器存不了 webp 时就存 jpeg，免得太大 */
function uriOf(data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number, solid = false): string {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d')?.putImageData(new ImageData(data, width, height), 0, 0);
  const uri = canvas.toDataURL('image/webp', 0.92);
  return solid && !uri.startsWith('data:image/webp') ? canvas.toDataURL('image/jpeg', 0.92) : uri;
}

/** 剪好的一片从画上飞进演员盘 */
async function fly(uri: string, piece: Piece, sheet: HTMLElement | null, side: number, slot: HTMLElement | null | undefined): Promise<void> {
  if (!sheet || !slot || calm()) return;
  const [from, to] = [sheet.getBoundingClientRect(), slot.getBoundingClientRect()];
  const k = from.width / side;
  const [w, h] = [piece.width * k, piece.height * k];
  const [x, y] = [from.left + piece.x * k, from.top + piece.y * k];
  const sticker = Object.assign(new Image(), { src: uri, alt: '', className: 'cut-fly' });
  Object.assign(sticker.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  document.body.append(sticker);
  const land = `translate(${to.left + to.width / 2 - x - w / 2}px,${to.top + to.height / 2 - y - h / 2}px) scale(${Math.min(to.width / w, to.height / h)})`;
  const trip = sticker.animate([{ transform: 'none' }, { transform: 'translateY(-14px) scale(1.07) rotate(-2.5deg)', offset: 0.4, easing: 'cubic-bezier(.6,0,.3,1)' }, { transform: land }], { duration: 820, easing: 'ease-out' });
  await trip.finished.catch(() => undefined);
  sticker.remove();
}

interface Slot {
  actor: FilmCast;
  picture?: string;
  /** 剪好了、画好了 */
  done: boolean;
  note: string;
}

/** 不常用的小动作：写什么、点了做什么 */
type Act = readonly [string, () => void];

interface DeskProps {
  tell: ReactNode;
  slots: Slot[];
  /** 书里别的角色，这一页的文字没提到，画里可能有 */
  others?: Slot[];
  at: string | null;
  onPick: (id: string) => void;
  tray: React.RefObject<HTMLElement | null>;
  /** 撤回、贴回去这些。放在演员盘里，不和小蓝的话挤在一起：那边多一行少一行，画就跟着跳 */
  acts: readonly Act[];
  more?: ReactNode;
  /** 剪了、画了新的，按钮上写什么；什么都没动就不写 */
  finish?: string;
  busy: boolean;
  onFinish: () => void;
  children: ReactNode;
}

function Desk({ tell, slots, others = [], at, onPick, tray, acts, more, finish, busy, onFinish, children }: DeskProps) {
  const row = ({ actor, picture, done, note }: Slot) => (
    <li key={actor.id}>
      <button type="button" data-slot={actor.id} aria-pressed={at === actor.id} disabled={busy} data-done={done || undefined} onClick={() => onPick(actor.id)}>
        <i>{picture && <img src={picture} alt="" />}</i>
        <span>
          <strong>{actor.name}</strong>
          <small>{note}</small>
        </span>
      </button>
    </li>
  );
  return (
    <div className="cut-desk">
      <header className="cut-head">
        <h3>剪纸台</h3>
        <div className="cut-tell" role="status">
          {tell}
        </div>
      </header>
      <div className="cut-sheet">{children}</div>
      <aside className="cut-tray" aria-label="演员盘" ref={tray}>
        <ul>
          {slots.map(row)}
          {others.length > 0 && <li className="cut-others">书里还有</li>}
          {others.map(row)}
        </ul>
        {acts.length > 0 && (
          <div className="cut-acts">
            {acts.map(([label, act]) => (
              <button key={label} type="button" disabled={busy} onClick={act}>
                {label}
              </button>
            ))}
          </div>
        )}
        {more}
        <button type="button" className={`${finish ? 'pb-qa-btn-primary' : 'pb-qa-btn-ghost'} cut-finish`} disabled={busy} onClick={onFinish}>
          {finish ?? '回片场'}
        </button>
      </aside>
    </div>
  );
}

const slotIn = (tray: HTMLElement | null, id: string) => tray?.querySelector<HTMLElement>(`[data-slot="${id}"] i`);

const FACES: readonly (readonly [FilmFaces, string])[] = [['left', '← 朝左'], ['front', '朝前面'], ['right', '朝右 →']];

/** 脸朝哪边：往另一边走的时候，要转身才不会倒着走。now 是已经答过的 */
function FaceButtons({ now, busy, onFace }: { now?: FilmFaces; busy: boolean; onFace: (faces: FilmFaces) => void }) {
  return (
    <span className="cut-faces" role="group" aria-label="脸朝哪边">
      {FACES.map(([faces, label]) => (
        <button key={faces} type="button" disabled={busy} aria-pressed={now === undefined ? undefined : now === faces} onClick={() => onFace(faces)}>
          {label}
        </button>
      ))}
    </span>
  );
}

const middleOf = (loop: Loop): Point => [loop.reduce((sum, [x]) => sum + x, 0) / loop.length, loop.reduce((sum, [, y]) => sum + y, 0) / loop.length];
const areaOf = (loop: Loop) => Math.abs(loop.reduce((sum, [x, y], i) => sum + x * loop[(i + 1) % loop.length][1] - loop[(i + 1) % loop.length][0] * y, 0)) / 2;

/** 剪下来的一片，和它是怎么剪的 */
interface Snipped {
  shape: Shape;
  piece: Piece;
  /** 点出来的：点过哪些地方。画圈剪的、小蓝剪的是空的 */
  taps: readonly Point[];
  /** 没有白纸边 */
  bare?: boolean;
  /** 画圈剪的：画的那一圈，剪得不像还能照着线剪 */
  loop?: Loop;
  /** 最近一次补上的那一块，单独拿出来是什么样，多半是谁的：补错了人，就让它自己去当另一个角色 */
  alone?: Shape;
  whose?: Whose;
  /** 像是背景：再点一下就重新剪，不往上补 */
  vague?: boolean;
}

type SnipState = 'aim' | 'cutting' | 'small' | 'empty' | 'miss' | 'same' | 'more' | 'less' | 'vague' | 'stray';

/**
 * 剪刀。tap：点哪里剪哪里，手里已经有一片，就在这一片上补一块、去一块；snip：沿着刚画的一圈剪。
 * 剪好就交回那一片；没剪成就交回 null，为什么没剪成记在 state 里。
 * rimOf：外面留多宽的白纸边；bare 是说点出来的、本来就没有白边。onPaper：照片拍的是画在纸上的画，线圈住的都算他身上的。
 */
function useSnip(picture: ImageData | null, rimOf: (size: number, bare: boolean) => number, onPaper = false) {
  const [state, setState] = useState<SnipState>('aim');
  /** 点一下就能剪吗：null 是剪刀还在磨 */
  const [sharp, setSharp] = useState<boolean | null>(null);
  /** 点在手里这一片的一块上，那一块又是剪得开的：想去掉它，就剩这些 */
  const [less, setLess] = useState<{ hand: InHand; gone: Uint8Array; bare: boolean } | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  /* 剪刀有好几兆：有画可剪了，才去拿 */
  const wanted = picture !== null;
  useEffect(() => {
    if (wanted) void readyCutter().then((ok) => live.current && setSharp(ok));
  }, [wanted]);

  const stop = (why: SnipState): null => {
    if (live.current) setState(why);
    return null;
  };
  const begin = () => {
    setState('cutting');
    setLess(null);
  };
  /** 照着形状从画上拿下来 */
  const lift = (paper: ImageData, hand: InHand, gone: Uint8Array, bare: boolean): Snipped | null => {
    const shape = leaveOut(hand.shape, gone, paper.width);
    const piece = liftPiece(paper, shape, rimOf(Math.max(shape.w, shape.h) / shape.scale, bare), gone);
    return piece && { ...hand, shape, piece };
  };

  const tap = async (point: Point, hand: Snipped | undefined, others: readonly Piece[]): Promise<Snipped | null> => {
    if (!picture) return null;
    const { width, height } = picture;
    begin();
    if (!(await readyCutter())) {
      if (live.current) setSharp(false);
      return stop('aim');
    }
    const gone = holesOf(others, width, height);
    const bare = hand?.bare ?? true;
    const got = await tapOnce((taps) => tapShape(picture, taps, gone), hand ?? null, point, picture, onPaper ? (shape) => fillIn(shape, gone, width) : undefined);
    if (!live.current) return null;
    if (got.did === 'miss') return stop('miss');
    if (got.did === 'same') {
      if (got.less) setLess({ hand: got.less, gone, bare });
      return stop('same');
    }
    const done = lift(picture, got, gone, bare);
    if (!done) return stop('miss');
    setState(got.did === 'add' ? 'more' : got.did === 'drop' ? 'less' : got.vague ? 'vague' : 'aim');
    return done;
  };
  /** 去掉刚才点到的那一块 */
  const trim = (): Snipped | null => {
    const done = picture && less && lift(picture, less.hand, less.gone, less.bare);
    setLess(null);
    return done ? (setState('less'), done) : null;
  };

  const snip = async (drawn: Loop, exact: boolean, others: readonly Piece[]): Promise<Snipped | null> => {
    if (!picture) return null;
    const { width, height } = picture;
    if (drawn.length < 6 || areaOf(drawn) < width * height * 0.0012) return stop('small');
    begin();
    const gone = holesOf(others, width, height);
    const found = exact ? followLoop(drawn) : await inSteps(traceLoop(picture, drawn, gone));
    if (!live.current) return null;
    const shape = leaveOut(onPaper ? fillIn(found, gone, width) : found, gone, width);
    const [w, h] = [0, 1].map((q) => Math.max(...drawn.map((p) => p[q])) - Math.min(...drawn.map((p) => p[q])));
    const piece = liftPiece(picture, shape, rimOf(Math.max(w, h), false), gone);
    if (!piece || piece.cover.reduce((sum, v) => sum + v, 0) < areaOf(drawn) * 0.05) return stop('empty');
    setState('aim');
    return { shape, piece, taps: [], ...(exact ? {} : { loop: drawn }) };
  };
  const reset = (to: SnipState = 'aim') => {
    setState(to);
    setLess(null);
  };
  return { state, sharp, tap, snip, trim: less && trim, reset };
}

const snipping = (sharp: boolean | null) => (sharp === null ? '剪刀正在磨快，马上就好……' : '咔嚓，咔嚓……沿着边剪');

/** 手里拿着一片时说什么：他的名字、刚才那一下怎么样了。lead：没有别的要说，先说这一句；asking：还要问脸朝哪边 */
function handTell(state: SnipState, sharp: boolean | null, name: string, lead: string, asking: boolean): ReactNode {
  if (state === 'cutting') return snipping(sharp);
  if (state === 'vague') return <>这一片像是背景。剪错了，就再点一下<b>{name}</b>。</>;
  if (state === 'stray') return <>这一块不像是<b>{name}</b>{sharp === false ? '。真是他，就再圈一遍' : '漏掉的。真是他的，就再点一下'}；想让它自己动，就在演员盘里写上它的名字。</>;
  const ask = asking && '脸朝哪边？';
  if (state === 'miss') return <>那里没剪到东西，换个地方点一下。{ask}</>;
  if (state === 'same') return <>这里已经剪下来了。漏掉的地方，才要点一下。{ask}</>;
  if (state === 'more') return <>补上啦！点错了，就再点它一下。{ask}</>;
  if (state === 'less') return <>多出来的那一块，去掉了。{ask}</>;
  return (
    <>
      <b>{name}</b>
      {lead}
      {sharp === false ? '不满意，再画一圈就行。' : '漏了哪里，就点哪里。'}
      {ask}
    </>
  );
}

/** 还没剪到手的时候，教他怎么剪；没剪成，就说说怎么办 */
function SnipTell({ state, sharp, name, onExact }: { state: SnipState; sharp: boolean | null; name: string; onExact?: () => void }) {
  if (state === 'cutting') return <span>{snipping(sharp)}</span>;
  if (state === 'small') return <span>圈太小啦，把<b>{name}</b>整个圈进来{sharp !== false && '，或者在身上点一下'}。</span>;
  if (state === 'miss') return <span>这里没剪到<b>{name}</b>。点在身子中间试试，或者按住，沿着外面画一圈。</span>;
  if (state === 'empty') {
    return (
      <>
        <span>没找到<b>{name}</b>的边，圈大一点再试试。</span>
        {onExact && (
          <button type="button" onClick={onExact}>
            照我画的线剪
          </button>
        )}
      </>
    );
  }
  if (sharp === false) return <span>按住{isTouch() ? '手指' : '鼠标'}，沿着<b>{name}</b>的外面画一整圈。</span>;
  return <span>点一下<b>{name}</b>，就剪下来了。也可以按住，沿着外面画一圈。</span>;
}

/* ───────────── 从插画里剪 ───────────── */

/** 已经剪下来的一个角色 */
interface Held extends Snipped {
  actor: FilmCast;
  uri: string;
  faces: FilmFaces;
  /** 没有白纸边 */
  bare: boolean;
  /** 脸朝哪边问过了 */
  asked: boolean;
  /** 小蓝剪的，学生还没动过 */
  auto?: true;
  /** 刚剪下来，还拿在手里，没放进演员盘 */
  fresh?: boolean;
}

/** 画圈剪的，外面留多宽的白纸边 */
const rim = (width: number) => Math.max(3, width * 0.006);

function CutFromPage({ studio }: { studio: Studio }) {
  const { book } = studio.project as FilmProject;
  const segment = book.segments[studio.active] as FilmBookSegment & { image: { uri: string; ratio: number } };
  /* 剪纸台开着的时候小蓝正好剪完这一段，也摆出来 */
  const cut = segment.cut ?? (segment.whole ? undefined : studio.readyCut(segment.segmentId));
  const [picture, setPicture] = useState<ImageData | null>(null);
  /** 画摊开时，台上摆的是哪一份 */
  const [laid, setLaid] = useState<SegmentCut | undefined>(undefined);
  const [held, setHeld] = useState<Held[]>([]);
  /** 动过的每一下：谁、之前是什么样。撤回时从后往前找 */
  const [past, setPast] = useState<{ id: string; was?: Held }[]>([]);
  const [guests, setGuests] = useState<FilmCast[]>([]);
  /** 学生说过，这一页的画里没有他 */
  const [absent, setAbsent] = useState<string[]>([]);
  const [at, setAt] = useState<string | null>(null);
  /** 正在问：这一片到底是谁 */
  const [renaming, setRenaming] = useState(false);
  const [landing, setLanding] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);
  const [filled, setFilled] = useState<ImageData | null>(null);
  const [touched, setTouched] = useState(false);
  const paper = useRef<HTMLDivElement | null>(null);
  const tray = useRef<HTMLElement | null>(null);

  /** 书里别的角色，这一段的文字没提到 */
  const strangers = useMemo(() => {
    const puppets = window.StarryPuppets as StarryPuppetsEngine;
    return (book.characters ?? [])
      .map(({ name }) => puppets.castOf(book, name).find((actor) => actor.name === name))
      .filter((actor): actor is FilmCast => Boolean(actor) && !segment.cast.some((item) => item.id === actor?.id));
  }, [book, segment]);
  /** 主角讲自己的故事时只写「我」，名字没提到，画里也多半有他 */
  const lead = strangers.filter((actor) => actor.name === book.characters?.[0].name);
  const others = strangers.filter((actor) => !lead.includes(actor));
  /** 学生以前起的名字也记在演员表上，剪下来的才摆出来（在 guests 里）：改了名、贴回去的，不再问 */
  const cast = segment.cast.filter((actor) => !isGuest(actor));
  const everyone = [...cast.filter((actor) => actor.kind !== 'place'), ...lead, ...guests, ...others];

  /** 谁还在画上 */
  const missingOf = (list: readonly Held[], skip = absent) => [...cast.filter((actor) => !isThing(actor)), ...lead, ...guests].find(({ id }) => !skip.includes(id) && !list.some((item) => item.actor.id === id));
  /** 轮到谁：先是剪好了、还没问过脸朝哪边的，再是还在画上的。小蓝没找到的那个，画里可能本来就没有 */
  const nextOf = (list: readonly Held[], skip = absent) => list.find((item) => !item.asked && !isThing(item.actor))?.actor ?? missingOf(list, skip);

  const { state, sharp, tap, snip, trim, reset } = useSnip(picture, (_size, bare) => (bare ? 0 : rim(picture?.width ?? 1000)));
  const cutting = state === 'cutting';

  useEffect(() => {
    if (touched || cutting || (picture && laid === cut)) return undefined; // 已经动手剪了，就不再换成小蓝刚剪好的
    let gone = false;
    pixelsOf(segment.image.uri).then(
      (image) => {
        if (gone) return;
        const before: Held[] = []; // 上次剪好的、小蓝剪好的，照原样摆出来
        for (const { id, bare = cut?.auto, shape, img, faces } of cut?.actors ?? []) {
          const piece = liftPiece(image, shape, bare ? 0 : rim(image.width), holesOf(before.map((item) => item.piece), image.width, image.height));
          const actor = [...segment.cast, ...strangers].find((item) => item.id === id);
          if (piece && actor) before.push({ actor, shape, piece, taps: [], uri: img, faces, bare: Boolean(bare), asked: !cut?.auto, auto: cut?.auto });
        }
        const invited = before.map((item) => item.actor).filter(isGuest);
        setGuests((list) => [...list.filter(({ id }) => !invited.some((actor) => actor.id === id)), ...invited]);
        setLaid(cut);
        setHeld(before);
        setPicture(image);
        setAt(nextOf(before)?.id ?? null);
      },
      () => !gone && studio.closeDesk(undefined, '这一页的画没有打开，先让整张画一起动吧。'),
    );
    return () => {
      gone = true;
    };
    // 剪纸台开着的时候不会换段
  }, [cut, cutting, touched]);

  const now = everyone.find((actor) => actor.id === at);
  const mine = held.find((item) => item.actor.id === at);
  const waiting = missingOf(held);
  /** 手里这一个，最近动的那一下 */
  const step = past.filter(({ id }) => id === at).at(-1);

  /** 手里刚剪下来的那一片，飞进演员盘。收下了，就不再当它是背景 */
  const store = (all: Held[]): Held[] => {
    const list = all.map((one) => (one.vague ? { ...one, vague: undefined } : one));
    const item = list.find((one) => one.fresh);
    if (!item || !picture) return list;
    const { id } = item.actor;
    setLanding(id);
    sound('page');
    void fly(item.uri, item.piece, paper.current, picture.width, slotIn(tray.current, id)).then(() => {
      setLanding(null);
      sound('pop');
    });
    return list.map((one) => (one === item ? { ...one, fresh: undefined } : one));
  };

  /** 换成新剪的样子，拿在手里 */
  const take = (list: Held[], who: FilmCast, got: Snipped, bare: boolean) => {
    if (!picture) return;
    const was = list.find((item) => item.actor.id === who.id);
    const { piece } = got;
    const actor: FilmCast = who.id.startsWith('x') && !segment.cast.includes(who) ? { ...who, kind: piece.foot[1] < picture.height / 2 ? 'flyer' : 'character' } : who;
    setHeld([
      ...list.filter((item) => item.actor.id !== actor.id),
      { ...got, actor, uri: uriOf(piece.data, piece.width, piece.height), faces: was?.faces ?? 'front', bare, asked: was?.asked ?? false, fresh: was ? was.fresh : true },
    ]);
    setPast((steps) => [...steps.slice(-11), { id: actor.id, was }]);
    setAbsent((list) => list.filter((id) => id !== actor.id));
    setAt(actor.id);
    setTouched(true);
    if (!was) sound('pop');
  };

  /** 单独的一块：别人占着的不要，剪成另一个角色 */
  const takeAlone = (list: Held[], who: FilmCast, alone: Shape, point: Point) => {
    if (!picture) return;
    const gone = holesOf(list.map((item) => item.piece), picture.width, picture.height);
    const shape = leaveOut(alone, gone, picture.width);
    const piece = liftPiece(picture, shape, 0, gone);
    if (piece) take(list, who, { shape, piece, taps: [point] }, true);
  };

  /** 剪给谁：正拿在手里的，或者正要剪的。都剪好了、手里空着，多半是离得最近的那一个漏了一块，先把他拿起来 */
  const handAt = (point: Point): { who?: FilmCast; hand?: Held } => {
    if (now) return { who: now, hand: mine };
    const [near] = held.map((item) => ({ item, far: awayFrom(item.shape, point) })).sort((a, b) => a.far - b.far);
    if (near) setAt(near.item.actor.id);
    return { who: near?.item.actor, hand: near?.item };
  };

  const onTap = async (point: Point) => {
    const other = held.find((item) => item.actor.id !== at && holds(item.shape, point));
    if (other) {
      pick(other.actor.id); // 点到了剪走的地方：拿起那一片
      return;
    }
    const { who, hand } = handAt(point);
    if (!who) return;
    const got = await tap(point, hand, held.filter((item) => item !== hand).map((item) => item.piece));
    if (!got) return;
    if (got.whose === 'other' && got.alone && hand?.fresh && waiting) {
      reset(); // 隔着一段呢：点的是下一个角色，不是他漏掉的
      takeAlone(store(held), waiting, got.alone, point);
      return;
    }
    if (!now && got.whose !== 'his') {
      reset('stray'); // 手里本来空着，这一块又不像谁漏掉的：先说一声，再点一下才补
      return;
    }
    take(held, who, got, hand?.bare ?? true);
  };

  const onLoop = async (drawn: Loop, exact = false) => {
    const { who, hand } = handAt(middleOf(drawn));
    if (!who) return;
    const got = await snip(drawn, exact, held.filter((item) => item !== hand).map((item) => item.piece));
    if (!got) return;
    if (!now && hand && sharedSize(got.shape, hand.shape) < sizeOf(got.shape) / 2) {
      reset('stray'); // 手里本来空着，圈的又不是他：别把剪好的换掉
      return;
    }
    take(held, who, got, false);
  };
  /** 刚画的一圈：没找到边，还能就照着它剪 */
  const [drawn, setDrawn] = useState<Loop | null>(null);

  const pick = (id: string) => {
    setHeld(store(held));
    setAt(id);
    setRenaming(false);
    reset();
  };

  /** 这一个好了，换下一个 */
  const settle = (list: Held[]) => {
    const next = store(list);
    setHeld(next);
    setAt(nextOf(next)?.id ?? null);
    reset();
  };

  const face = (faces: FilmFaces) => {
    if (!mine) return;
    const next = held.map((item) => (item === mine ? { ...item, faces, asked: true, vague: undefined } : item));
    setTouched(true);
    if (mine.fresh || !mine.asked) settle(next);
    else setHeld(next);
  };

  /** 重新拿回来的一片：贴回去以后有一块被别人剪走了，就让给人家 */
  const giveWay = (item: Held, list: readonly Held[]): Held | null => {
    if (!picture) return item;
    const { width, height } = picture;
    const gone = holesOf(list.map((other) => other.piece), width, height);
    const shape = leaveOut(item.shape, gone, width);
    if (shape === item.shape) return item;
    const piece = liftPiece(picture, shape, item.bare ? 0 : rim(width), gone);
    return piece && { ...item, shape, piece, uri: uriOf(piece.data, piece.width, piece.height) };
  };

  const undo = () => {
    if (!step) return;
    const rest = held.filter((item) => item !== mine);
    const was = step.was && giveWay(step.was, rest);
    setHeld(was ? [...rest, was] : rest);
    setPast(past.filter((item) => item !== step));
    reset();
    sound('page');
  };

  const putBack = () => {
    if (!mine) return;
    setHeld(held.filter((item) => item !== mine));
    setPast([...past, { id: mine.actor.id, was: mine }]);
    setTouched(true);
    reset();
    sound('page');
  };

  /** 刚补上的那一块是别人：还给他，自己去当另一个角色 */
  const splitOff = () => {
    if (!mine?.alone || !step?.was || !waiting) return;
    setPast(past.filter((item) => item !== step));
    reset();
    takeAlone(store([...held.filter((item) => item !== mine), step.was]), waiting, mine.alone, mine.taps[mine.taps.length - 1]);
  };

  /** 小蓝认错了人：这一片换个名字。那个人手里要是有一片，就两边对换 */
  const rename = (actor: FilmCast) => {
    if (!mine || !now) return;
    setHeld(held.map((item) => (item === mine ? { ...item, actor } : item.actor.id === actor.id ? { ...item, actor: now } : item)));
    if (!held.some((item) => item.actor.id === actor.id)) setGuests((list) => list.filter((guest) => guest !== now)); // 刚起的名字又不要了，就别留在演员盘里
    setPast([]);
    setAbsent(absent.filter((id) => id !== actor.id));
    setAt(actor.id);
    setRenaming(false);
    setTouched(true);
    sound('pop');
  };

  const notHere = () => {
    if (!now) return;
    const skip = [...absent, now.id];
    setAbsent(skip);
    setAt(nextOf(held, skip)?.id ?? null);
    reset();
  };

  /** 摊开时台上是空的，试着剪了一下又全撤回了：和没动过一样 */
  const changed = touched && (held.length > 0 || past.length > 0 || laid !== undefined);

  const finish = async () => {
    if (!picture || !changed) {
      studio.closeDesk();
      return;
    }
    if (held.length === 0) {
      studio.closeDesk((film) => withCut(film, segment.segmentId), '都贴回去了，还是整张画一起动。');
      return;
    }
    const { width, height } = picture;
    const actors = actorsOf(held, width, height).map((actor, i) => (held[i].bare ? { ...actor, bare: true as const } : actor));
    if (laid?.wide && held.length === laid.actors.length && held.every((item) => laid.actors.some((actor) => actor.shape === item.shape))) {
      studio.closeDesk((film) => withCut(film, segment.segmentId, { bg: laid.bg, wide: true, actors }), '好，都记下了，就照你说的演。'); // 只改了名字、脸朝哪边：洞还是那些洞
      return;
    }
    setHeld(held.map((item) => ({ ...item, fresh: undefined })));
    setRenaming(false);
    setAt(null);
    setFilling(true);
    const back = await inSteps(backdropOf(picture, held.map((item) => item.piece)));
    // 布景两边接宽了，剪纸台上还是摆原画那么大的一张
    const side = (back.width - width) / 2;
    const middle = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) middle.set(back.data.subarray((y * back.width + side) * 4, (y * back.width + side + width) * 4), y * width * 4);
    setFilled(new ImageData(middle, width, height));
    sound('magic');
    const bg = uriOf(back.data, back.width, back.height, true);
    window.setTimeout(
      () => studio.closeDesk((film) => withCut(film, segment.segmentId, { bg, ...(back.wide ? { wide: true } : {}), actors }), `剪好啦！${listOf(actors)}现在能自己演了。画上的洞，我照着旁边的画补好了。`),
      calm() ? 0 : 900,
    );
  };

  const [guest, setGuest] = useState('');
  const invite = () => {
    const name = guest.trim();
    if (!name) return;
    const invited = [...segment.cast, ...guests].filter(isGuest);
    const known = [...everyone, ...invited].find((actor) => actor.name === name);
    const number = 1 + Math.max(0, ...invited.map(({ id }) => Number(id.slice(1))));
    const actor: FilmCast = known ?? { id: `x${number}`, name, kind: 'character', aliases: [] };
    if (!everyone.includes(actor)) setGuests([...guests, actor]);
    setGuest('');
    if (renaming) rename(actor);
    else pick(actor.id);
  };

  const slotOf = (actor: FilmCast): Slot => {
    const item = held.find((other) => other.actor.id === actor.id);
    const away = landing === actor.id || item?.fresh;
    const note = item ? (item.fresh ? '在你手里' : item.auto && !item.asked ? '小蓝剪的' : '剪好了') : at === actor.id ? '正要剪' : absent.includes(actor.id) ? '画里没有' : others.includes(actor) ? '画里有就剪' : '还在画上';
    return { actor, picture: away ? undefined : item?.uri, done: Boolean(item), note };
  };
  const pieces = useMemo(() => held.map((item) => item.piece), [held]);

  const swaps = everyone.filter((actor) => actor.id !== at);
  /** 刚补上的那一块，也可能是还没剪的那一个 */
  const maybe = mine?.alone && step?.was && waiting;
  const thing = mine && isThing(mine.actor);

  const tell = filling ? (
    <span>{filled ? '补好了，一点都看不出来！' : '小蓝正用旁边的画，把洞补上……'}</span>
  ) : renaming && mine ? (
    <>
      <span>这一片是谁？</span>
      {swaps.map((actor) => (
        <button key={actor.id} type="button" onClick={() => rename(actor)}>
          {actor.name}
        </button>
      ))}
      <button type="button" className="is-quiet" onClick={() => setRenaming(false)}>
        没认错
      </button>
    </>
  ) : mine && maybe && state === 'more' && mine.whose !== 'his' ? (
    <>
      <span>刚点的这一块是谁？</span>
      <button type="button" onClick={() => reset()}>
        还是{mine.actor.name}
      </button>
      <button type="button" onClick={splitOff}>
        {maybe.name}
      </button>
    </>
  ) : mine && state !== 'small' && state !== 'empty' ? (
    <>
      <span>{handTell(state, sharp, mine.actor.name, mine.fresh ? '剪下来了！' : mine.auto && !mine.asked ? '是小蓝剪的。' : '剪好了。', !mine.asked && !thing)}</span>
      {!thing && <FaceButtons now={mine.asked ? mine.faces : undefined} busy={cutting} onFace={face} />}
      {thing && mine.fresh && (
        <button type="button" disabled={cutting} onClick={() => settle(held)}>
          就这样
        </button>
      )}
    </>
  ) : now ? (
    <SnipTell state={state} sharp={sharp} name={now.name} onExact={() => drawn && void onLoop(drawn, true)} />
  ) : (
    <span>{held.length === 0 ? '先在右边点一个名字，再到画上点他。' : sharp === false ? '都剪好了！想重剪谁，就沿着他外面画一圈；不用改，就放回片场。' : '都剪好了！漏了哪里，就点哪里；没有漏，就放回片场。'}</span>
  );

  const acts: Act[] = [];
  if (mine && now && trim) {
    acts.push([
      '去掉这一块',
      () => {
        const got = trim();
        if (got) take(held, now, got, mine.bare);
      },
    ]);
  }
  if (step) acts.push(['撤回这一下', undo]);
  if (mine?.loop) acts.push(['不像？照我画的线剪', () => void onLoop(mine.loop as Loop, true)]);
  if (mine && maybe && mine.whose === 'his') acts.push([`这一块是${maybe.name}`, splitOff]);
  if (mine && swaps.length > 0) acts.push(['认错人了', () => setRenaming(true)]);
  if (mine && !mine.fresh) acts.push(['贴回画上', putBack]);
  if (now && !mine && !step && !isThing(now)) acts.push([`画里没有${now.name}`, notHere]);

  return (
    <Desk
      tell={tell}
      acts={filling || renaming ? [] : acts}
      slots={everyone.filter((actor) => !others.includes(actor)).map(slotOf)}
      others={others.map(slotOf)}
      at={at}
      onPick={pick}
      tray={tray}
      busy={filling || cutting}
      finish={changed ? '放回片场' : undefined}
      onFinish={() => void finish()}
      more={
        <form
          className="cut-guest"
          onSubmit={(event) => {
            event.preventDefault();
            invite();
          }}
        >
          <input type="text" maxLength={8} placeholder={renaming ? '是别的？写名字' : '画里还有别的？'} aria-label="画里别的东西，叫什么名字" value={guest} disabled={filling || cutting} onChange={(event) => setGuest(event.target.value)} />
          <button type="submit" disabled={!guest.trim() || filling || cutting} aria-label="加进演员盘">
            ＋
          </button>
        </form>
      }
    >
      {picture ? (
        <SnipSheet
          sheet={paper}
          picture={filled ?? picture}
          gone={filled ? [] : pieces}
          hand={filling ? undefined : mine?.piece}
          busy={cutting}
          locked={(!now && held.length === 0) || renaming || filling}
          label={`第 ${segment.order} 段的插画`}
          onTap={(point) => void onTap(point)}
          onLoop={(loop) => {
            setDrawn(loop);
            void onLoop(loop);
          }}
          onUndo={step ? undo : undefined}
        />
      ) : (
        <p className="cut-wait">正在复印这一页……</p>
      )}
    </Desk>
  );
}

/* ───────────── 自己画演员 ───────────── */

/** 从照片里剪的，外面留多宽的白纸边：照着他的大小留，上场以后边都一样宽 */
const paperRim = (size: number) => Math.max(3, size * 0.018);

function DrawActors({ studio }: { studio: Studio }) {
  const { book } = studio.project as FilmProject;
  const cast = useMemo(() => [...new Map(book.segments.flatMap((segment) => segment.cast).filter((actor) => !isThing(actor)).map((actor) => [actor.id, actor])).values()], [book]);
  const portraits = useMemo(() => {
    const puppets = window.StarryPuppets as StarryPuppetsEngine;
    return new Map(cast.map(({ id }) => [id, puppets.portrait(book, id).toDataURL('image/webp')]));
  }, [book, cast]);
  const [own, setOwn] = useState<Record<string, OwnActor>>(book.own ?? {});
  const [at, setAt] = useState<string>(book.segments[studio.active].cast.find((actor) => !isThing(actor))?.id ?? cast[0].id);
  const [ask, setAsk] = useState(false);
  const [note, setNote] = useState('');
  const [landing, setLanding] = useState<string | null>(null);
  /** 照片，和已经从照片里剪走的 */
  const [photo, setPhoto] = useState<ImageData | null>(null);
  const [taken, setTaken] = useState<Record<string, Snipped>>({});
  /** 从照片里剪的上一下之前，他是什么样 */
  const [undo, setUndo] = useState<{ id: string; own?: OwnActor; taken?: Snipped } | null>(null);
  const draw = useRef<DrawSheetHandle | null>(null);
  const paper = useRef<HTMLDivElement | null>(null);
  const tray = useRef<HTMLElement | null>(null);
  const now = cast.find((actor) => actor.id === at) as FilmCast;
  const fresh = Object.keys(own).filter((id) => own[id] !== book.own?.[id]);
  const mine = photo ? taken[at] : undefined;

  const ownOf = (id: string, piece: Piece, drawing?: string): OwnActor => ({ uri: uriOf(piece.data, piece.width, piece.height), ratio: piece.height / piece.width, faces: own[id]?.faces ?? 'front', ...(drawing ? { paper: drawing } : {}) });
  /** 飞进演员盘 */
  const land = (id: string, { uri }: OwnActor, piece: Piece, side: number) => {
    setLanding(id);
    sound('page');
    void fly(uri, piece, paper.current, side, slotIn(tray.current, id)).then(() => {
      setLanding(null);
      sound('pop');
    });
  };

  /** 画纸上还没剪的剪下来，照片上拿在手里的放好；什么都没有就原样返回 */
  const collect = (): Record<string, OwnActor> => {
    if (mine && ask && photo) land(at, own[at], mine.piece, photo.width);
    const drawing = draw.current?.take();
    const shape = drawing && outline(drawing.ink);
    if (!drawing || !shape) return own;
    const { width, height } = drawing.ink;
    const sheet = drawing.ink.data; // 笔画底下垫上白纸
    for (let i = 0; i < sheet.length; i += 4) {
      const a = sheet[i + 3] / 255;
      for (let q = 0; q < 3; q++) sheet[i + q] = sheet[i + q] * a + [255, 253, 248][q] * (1 - a);
    }
    const piece = liftPiece({ data: sheet, width, height }, shape, Math.max(4, Math.max(shape.w, shape.h) * 0.02));
    if (!piece) return own;
    const mineNow = ownOf(at, piece, drawing.paper);
    land(at, mineNow, piece, width);
    return { ...own, [at]: mineNow };
  };

  const { state, sharp, tap, snip, trim, reset } = useSnip(photo, paperRim, true);
  /** 从照片里剪好了一片，拿在手里 */
  const take = (id: string, got: Snipped) => {
    setUndo({ id, own: own[id], taken: taken[id] });
    setTaken((all) => ({ ...all, [id]: got }));
    setOwn((all) => ({ ...all, [id]: ownOf(id, got.piece) }));
    setAt(id);
    setAsk(true);
    sound('pop');
  };
  const besides = (id: string) => Object.entries(taken).filter(([other]) => other !== id).map(([, item]) => item.piece);
  const onTap = async (point: Point) => {
    const other = Object.keys(taken).find((id) => id !== at && holds(taken[id].shape, point));
    if (other) {
      pick(other); // 点到了剪走的地方：拿起那一片
      return;
    }
    const got = await tap(point, mine, besides(at));
    if (!got || !photo) return;
    const next = cast.find((actor) => !own[actor.id]);
    if (got.whose === 'other' && got.alone && ask && next) {
      const gone = holesOf(Object.values(taken).map((item) => item.piece), photo.width, photo.height);
      const shape = leaveOut(got.alone, gone, photo.width);
      const piece = liftPiece(photo, shape, paperRim(Math.max(shape.w, shape.h) / shape.scale), gone);
      reset(); // 隔着一段呢：点的是照片里的下一个
      collect();
      if (piece) take(next.id, { shape, piece, taps: [point] });
      return;
    }
    take(at, got);
  };
  const [drawn, setDrawn] = useState<Loop | null>(null);
  const onLoop = async (loop: Loop, exact = false) => {
    const got = await snip(loop, exact, besides(at));
    if (got) take(at, got);
  };
  const back = () => {
    if (!undo) return;
    const put = <T,>(all: Record<string, T>, was?: T) => Object.fromEntries([...Object.entries(all).filter(([id]) => id !== undo.id), ...(was ? [[undo.id, was] as const] : [])]);
    setOwn(put(own, undo.own));
    setTaken(put(taken, undo.taken));
    setAsk(ask && Boolean(undo.taken));
    setUndo(null);
    reset();
    sound('page');
  };
  const undoable = Boolean(photo) && undo?.id === at;

  const pick = (id: string) => {
    setOwn(collect());
    setAt(id);
    setAsk(false);
    setNote('');
    reset();
  };
  const face = (faces: FilmFaces) => {
    if (mine && ask && photo) land(at, own[at], mine.piece, photo.width);
    setOwn({ ...own, [at]: { ...own[at], faces } });
    setAsk(false);
    reset();
    const next = cast.find((actor) => !own[actor.id]);
    if (ask && next) setAt(next.id);
  };

  const usePhoto = async (file: File | undefined) => {
    if (!file) return;
    setNote('');
    try {
      const image = await pixelsOf(file);
      setOwn(collect());
      setTaken({});
      setUndo(null);
      setPhoto(image);
    } catch {
      setNote('这张照片打不开，换一张试试。');
    }
  };

  const finish = () => {
    const last = collect();
    const names = cast.filter(({ id }) => last[id] && last[id] !== book.own?.[id]);
    const gone = cast.filter(({ id }) => book.own?.[id] && !last[id]);
    if (names.length === 0 && gone.length === 0) {
      if (last !== own || fresh.length > 0) studio.closeDesk((film) => withOwn(film, last));
      else studio.closeDesk();
      return;
    }
    studio.closeDesk((film) => withOwn(film, last), names.length > 0 ? `${listOf(names)}上场啦！五段里都换成了你画的样子。` : `${listOf(gone)}换回纸偶了。`);
  };

  const name = <b>{now.name}</b>;
  const lead = ask ? '剪下来了！' : '剪好了。';
  const tell =
    (ask || mine) && state !== 'small' && state !== 'empty' ? (
      <>
        <span>
          {photo ? handTell(state, sharp, now.name, lead, ask) : <>{name}{lead}{ask && '脸朝哪边？'}</>}
        </span>
        <FaceButtons now={ask ? undefined : own[at]?.faces} busy={state === 'cutting'} onFace={face} />
      </>
    ) : photo ? (
      <SnipTell state={state} sharp={sharp} name={now.name} onExact={() => drawn && void onLoop(drawn, true)} />
    ) : (
      <>
        <span>{note || (own[at] ? <>接着改{name}，或者点下一个角色。</> : <>画出你心里的{name}，画好了点「剪下来」。底下的淡影子可以照着描。</>)}</span>
        <label className="cut-photo">
          <input type="file" accept="image/*" onChange={(event) => void usePhoto(event.target.files?.[0])} />
          画在纸上了，用照片
        </label>
      </>
    );

  const acts: Act[] = [];
  if (mine && trim) {
    acts.push([
      '去掉这一块',
      () => {
        const got = trim();
        if (got) take(at, got);
      },
    ]);
  }
  if (undoable) acts.push(['撤回这一下', back]);
  if (mine?.loop) acts.push(['不像？照我画的线剪', () => void onLoop(mine.loop as Loop, true)]);
  if (own[at] && !ask) {
    acts.push([
      `${now.name}换回纸偶`,
      () => {
        const { [at]: _gone, ...rest } = own;
        setOwn(rest);
        setTaken(Object.fromEntries(Object.entries(taken).filter(([id]) => id !== at)));
        setUndo(null);
      },
    ]);
  }
  if (photo) {
    acts.push([
      '不用照片，自己画',
      () => {
        setOwn(collect());
        setAsk(false);
        setPhoto(null);
      },
    ]);
  }

  return (
    <Desk
      tell={tell}
      acts={acts}
      slots={cast.map((actor) => {
        const held = photo !== null && ask && actor.id === at;
        return { actor, picture: held || landing === actor.id ? undefined : (own[actor.id]?.uri ?? portraits.get(actor.id)), done: Boolean(own[actor.id]), note: held ? '在你手里' : own[actor.id] ? '你画的' : '纸偶' };
      })}
      at={at}
      onPick={pick}
      tray={tray}
      busy={state === 'cutting'}
      finish={fresh.length > 0 ? '让他们上场' : undefined}
      onFinish={finish}
    >
      {photo ? (
        <SnipSheet
          sheet={paper}
          picture={photo}
          gone={Object.values(taken).map((item) => item.piece)}
          hand={mine?.piece}
          busy={state === 'cutting'}
          locked={false}
          label="照片"
          onTap={(point) => void onTap(point)}
          onLoop={(loop) => {
            setDrawn(loop);
            void onLoop(loop);
          }}
          onUndo={undoable ? back : undefined}
        />
      ) : (
        <DrawSheet
          key={`${at}-${own[at] ? 'mine' : 'new'}`}
          ref={draw}
          sheet={paper}
          name={now.name}
          guide={portraits.get(at)}
          start={own[at]?.paper}
          onNote={setNote}
          onDone={() => {
            const next = collect();
            if (next === own) return;
            setOwn(next);
            setAsk(true);
          }}
        />
      )}
    </Desk>
  );
}
