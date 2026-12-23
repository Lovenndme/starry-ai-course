import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { StarryPuppetsEngine } from '../../lib/animation/engine';
import type { FilmCast } from '../../lib/animation/film-script.mjs';
import { withCut, withOwn } from '../../lib/animation/project';
import { distanceTo, fillHole, followLoop, holesOf, inSteps, liftPiece, outline, traceLoop, type Loop, type Piece, type Shape } from '../../lib/animation/scissors';
import type { CutActor, FilmBookSegment, FilmFaces, FilmProject, OwnActor } from '../../lib/animation/types';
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

/** 把图读成像素，太大的先缩小 */
async function pixelsOf(source: string | Blob): Promise<ImageData> {
  let picture: HTMLImageElement | ImageBitmap;
  if (typeof source === 'string') {
    picture = Object.assign(new Image(), { src: source });
    await picture.decode();
  } else picture = await createImageBitmap(source);
  const [w, h] = picture instanceof HTMLImageElement ? [picture.naturalWidth, picture.naturalHeight] : [picture.width, picture.height];
  const scale = Math.min(1, 1280 / Math.max(w, h));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(w * scale), height: Math.round(h * scale) });
  const pen = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return pen.getImageData(0, 0, canvas.width, canvas.height);
}

function uriOf(data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number): string {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  canvas.getContext('2d')?.putImageData(new ImageData(data, width, height), 0, 0);
  return canvas.toDataURL('image/webp', 0.92);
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

interface DeskProps {
  tell: ReactNode;
  slots: Slot[];
  /** 书里别的角色，这一页的文字没提到，画里可能有 */
  others?: Slot[];
  at: string | null;
  onPick: (id: string) => void;
  tray: React.RefObject<HTMLElement | null>;
  more?: ReactNode;
  /** 剪了、画了新的，按钮上写什么；什么都没动就不写 */
  finish?: string;
  busy: boolean;
  onFinish: () => void;
  children: ReactNode;
}

function Desk({ tell, slots, others = [], at, onPick, tray, more, finish, busy, onFinish, children }: DeskProps) {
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
        {more}
        <button type="button" className={`${finish ? 'pb-qa-btn-primary' : 'pb-qa-btn-ghost'} cut-finish`} disabled={busy} onClick={onFinish}>
          {finish ?? '回片场'}
        </button>
      </aside>
    </div>
  );
}

const FACES: readonly (readonly [FilmFaces, string])[] = [['left', '← 朝左'], ['front', '朝前面'], ['right', '朝右 →']];

/** 问一句脸朝哪边：往另一边走的时候，要转身才不会倒着走 */
function AskFace({ name, onFace, children }: { name: string; onFace: (faces: FilmFaces) => void; children?: ReactNode }) {
  return (
    <>
      <span>
        <b>{name}</b>剪下来了！脸朝哪边？
      </span>
      {FACES.map(([faces, label]) => (
        <button key={faces} type="button" onClick={() => onFace(faces)}>
          {label}
        </button>
      ))}
      {children}
    </>
  );
}

const areaOf = (loop: Loop) => Math.abs(loop.reduce((sum, [x, y], i) => sum + x * loop[(i + 1) % loop.length][1] - loop[(i + 1) % loop.length][0] * y, 0)) / 2;

type SnipState = 'aim' | 'cutting' | 'small' | 'empty';

/** 沿着刚画的一圈剪：剪好一片就交出去；剪得不像，还能改成照画的线剪 */
function useSnip(picture: ImageData | null, rimOf: (loop: Loop) => number, onPiece: (piece: Piece, shape: Shape, loop: Loop) => void) {
  const [state, setState] = useState<SnipState>('aim');
  const [loop, setLoop] = useState<Loop | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const snip = async (drawn: Loop, exact: boolean, others: readonly Piece[]) => {
    if (!picture) return;
    const { width, height } = picture;
    if (drawn.length < 6 || areaOf(drawn) < width * height * 0.0012) {
      setState('small');
      return;
    }
    setLoop(drawn);
    setState('cutting');
    const gone = holesOf(others, width, height);
    const shape = exact ? followLoop(drawn) : await inSteps(traceLoop(picture, drawn, gone));
    if (!live.current) return;
    const piece = liftPiece(picture, shape, rimOf(drawn), gone);
    if (!piece || piece.cover.reduce((sum, v) => sum + v, 0) < areaOf(drawn) * 0.05) {
      setState('empty');
      return;
    }
    setState('aim');
    onPiece(piece, shape, drawn);
  };
  return { state, loop, snip, reset: () => setState('aim') };
}

function SnipTell({ state, name, onExact }: { state: SnipState; name: string; onExact: () => void }) {
  if (state === 'cutting') return <span>咔嚓，咔嚓……沿着边剪</span>;
  if (state === 'small') return <span>圈太小啦，把<b>{name}</b>整个圈进来。</span>;
  if (state === 'empty') {
    return (
      <>
        <span>没找到<b>{name}</b>的边，圈大一点再试试。</span>
        <button type="button" onClick={onExact}>
          照我画的线剪
        </button>
      </>
    );
  }
  return <span>按住{isTouch() ? '手指' : '鼠标'}，沿着<b>{name}</b>的外面画一整圈。</span>;
}

/* ───────────── 从插画里剪 ───────────── */

interface Held {
  actor: FilmCast;
  shape: Shape;
  piece: Piece;
  uri: string;
  faces: FilmFaces;
}

function CutFromPage({ studio }: { studio: Studio }) {
  const { book } = studio.project as FilmProject;
  const segment = book.segments[studio.active] as FilmBookSegment & { image: { uri: string; ratio: number } };
  const [picture, setPicture] = useState<ImageData | null>(null);
  const [held, setHeld] = useState<Held[]>([]);
  const [guests, setGuests] = useState<FilmCast[]>([]);
  const [at, setAt] = useState<string | null>(segment.cast.find((actor) => !isThing(actor))?.id ?? null);
  const [ask, setAsk] = useState(false);
  const [landing, setLanding] = useState<string | null>(null);
  const [filling, setFilling] = useState(false);
  const [filled, setFilled] = useState<ImageData | null>(null);
  const [touched, setTouched] = useState(false);
  const paper = useRef<HTMLDivElement | null>(null);
  const tray = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let gone = false;
    pixelsOf(segment.image.uri).then(
      (image) => {
        if (gone) return;
        const before: Held[] = []; // 上次剪好的，照原样摆出来
        for (const actor of segment.cut?.actors ?? []) {
          const piece = liftPiece(image, actor.shape, rim(image.width), holesOf(before.map((item) => item.piece), image.width, image.height));
          const cast = segment.cast.find((item) => item.id === actor.id);
          if (piece && cast) before.push({ actor: cast, shape: actor.shape, piece, uri: actor.img, faces: actor.faces });
        }
        setHeld(before);
        setPicture(image);
        setAt(segment.cast.find((actor) => !isThing(actor) && !before.some((item) => item.actor.id === actor.id))?.id ?? null);
      },
      () => !gone && studio.closeDesk(undefined, '这一页的画没有打开，先让整张画一起动吧。'),
    );
    return () => {
      gone = true;
    };
    // 剪纸台开着的时候不会换段
  }, []);

  const others = useMemo(() => {
    const puppets = window.StarryPuppets as StarryPuppetsEngine;
    return (book.characters ?? [])
      .map(({ name }) => puppets.castOf(book, name).find((actor) => actor.name === name))
      .filter((actor): actor is FilmCast => Boolean(actor) && !segment.cast.some((item) => item.id === actor?.id));
  }, [book, segment]);
  const everyone = [...segment.cast.filter((actor) => actor.kind !== 'place'), ...guests, ...others];
  const now = everyone.find((actor) => actor.id === at);
  const mine = held.find((item) => item.actor.id === at);

  const forward = (list: Held[]) => setAt([...segment.cast.filter((actor) => !isThing(actor)), ...guests].find((actor) => !list.some((item) => item.actor.id === actor.id))?.id ?? null);

  const { state, loop, snip, reset } = useSnip(picture, () => rim(picture?.width ?? 1000), (piece, shape) => {
    if (!now || !picture) return;
    const actor: FilmCast = now.id.startsWith('x') && !segment.cast.includes(now) ? { ...now, kind: piece.foot[1] < picture.height / 2 ? 'flyer' : 'character' } : now;
    const uri = uriOf(piece.data, piece.width, piece.height);
    const next = [...held.filter((item) => item.actor.id !== actor.id), { actor, shape, piece, uri, faces: mine?.faces ?? 'front' }];
    setHeld(next);
    setTouched(true);
    setLanding(actor.id);
    sound('page');
    if (isThing(actor)) forward(next);
    else setAsk(true);
    void fly(uri, piece, paper.current, picture.width, tray.current?.querySelector<HTMLElement>(`[data-slot="${actor.id}"] i`)).then(() => {
      setLanding(null);
      sound('pop');
    });
  });
  const cut = (drawn: Loop, exact = false) => void snip(drawn, exact, held.filter((item) => item.actor.id !== at).map((item) => item.piece));

  const face = (faces: FilmFaces) => {
    const next = held.map((item) => (item.actor.id === at ? { ...item, faces } : item));
    setHeld(next);
    setAsk(false);
    forward(next);
  };

  const putBack = () => {
    setHeld(held.filter((item) => item.actor.id !== at));
    setTouched(true);
  };

  const finish = async () => {
    if (!picture || !touched) {
      studio.closeDesk();
      return;
    }
    if (held.length === 0) {
      studio.closeDesk((film) => withCut(film, segment.segmentId), '都贴回去了，还是整张画一起动。');
      return;
    }
    setAsk(false);
    setAt(null);
    setFilling(true);
    const { width, height } = picture;
    const holes = holesOf(held.map((item) => item.piece), width, height);
    const wide = Uint8Array.from(distanceTo(holes.map((v) => 1 - v), width, height), (d) => (d < width * 0.01 ? 1 : 0));
    const data = await inSteps(fillHole(picture, wide));
    setFilled(new ImageData(data, width, height));
    sound('magic');
    const k = 1000 / width;
    const actors = held.map(({ actor, shape, piece, uri, faces }): CutActor => {
      const foot = piece.foot[1] * k;
      const kind = isThing(actor) ? 'prop' : (actor.kind as 'character' | 'vehicle' | 'flyer');
      const standing = held.filter((other) => other.piece.foot[1] < piece.foot[1]).length; // 站得越靠下，离我们越近
      return {
        id: actor.id, name: actor.name, kind, aliases: actor.aliases ?? [], hang: kind === 'flyer' || (kind === 'prop' && piece.foot[1] < height * 0.55), z: 10 + standing, faces, flat: true,
        box: [piece.x * k, piece.y * k, piece.width * k, piece.height * k], foot: [piece.foot[0] * k, foot], img: uri, shape,
      };
    });
    const bg = uriOf(data, width, height);
    window.setTimeout(() => studio.closeDesk((film) => withCut(film, segment.segmentId, { bg, actors }), `剪好啦！${listOf(actors)}现在能自己演了。画上的洞，我照着旁边的画补好了。`), calm() ? 0 : 900);
  };

  const [guest, setGuest] = useState('');
  const invite = () => {
    const name = guest.trim();
    if (!name) return;
    const known = everyone.find((actor) => actor.name === name);
    const number = 1 + Math.max(0, ...[...segment.cast, ...guests].map(({ id }) => (/^x\d+$/.test(id) ? Number(id.slice(1)) : 0)));
    const actor: FilmCast = known ?? { id: `x${number}`, name, kind: 'character', aliases: [] };
    if (!known) setGuests([...guests, actor]);
    setAt(actor.id);
    setGuest('');
    setAsk(false);
    reset();
  };

  const slotOf = (actor: FilmCast): Slot => {
    const item = held.find((other) => other.actor.id === actor.id);
    return { actor, picture: landing === actor.id ? undefined : item?.uri, done: Boolean(item), note: item ? '剪好了' : at === actor.id ? '正要剪' : '还在画上' };
  };
  const redo = loop && (
    <button type="button" className="is-quiet" onClick={() => cut(loop, true)}>
      不像？照我画的线剪
    </button>
  );
  const tell = filling ? (
    <span>{filled ? '补好了，一点都看不出来！' : '小蓝正用旁边的画，把洞补上……'}</span>
  ) : ask && now ? (
    <AskFace name={now.name} onFace={face}>
      {redo}
    </AskFace>
  ) : mine && state === 'aim' ? (
    <>
      <span>
        <b>{mine.actor.name}</b>剪好了。不满意，再画一圈就行。
      </span>
      <button type="button" onClick={putBack}>
        贴回画上
      </button>
    </>
  ) : now ? (
    <SnipTell state={state} name={now.name} onExact={() => loop && cut(loop, true)} />
  ) : (
    <span>{held.length > 0 ? '都剪好了，放回片场，让他们动起来。' : '先在右边点一个名字，再去画上剪。'}</span>
  );

  return (
    <Desk
      tell={tell}
      slots={[...segment.cast.filter((actor) => actor.kind !== 'place'), ...guests].map(slotOf)}
      others={others.map(slotOf)}
      at={at}
      onPick={(id) => {
        setAt(id);
        setAsk(false);
        reset();
      }}
      tray={tray}
      busy={filling || state === 'cutting'}
      finish={touched ? '放回片场' : undefined}
      onFinish={() => void finish()}
      more={
        <form
          className="cut-guest"
          onSubmit={(event) => {
            event.preventDefault();
            invite();
          }}
        >
          <input type="text" maxLength={8} placeholder="画里还有别的？" aria-label="画里别的东西，叫什么名字" value={guest} disabled={filling} onChange={(event) => setGuest(event.target.value)} />
          <button type="submit" disabled={!guest.trim() || filling} aria-label="加进演员盘">
            ＋
          </button>
        </form>
      }
    >
      {picture ? (
        <SnipSheet sheet={paper} picture={filled ?? picture} gone={filled ? [] : held.map((item) => item.piece)} busy={state === 'cutting'} locked={!now || ask || filling} label={`第 ${segment.order} 段的插画`} onLoop={cut} />
      ) : (
        <p className="cut-wait">正在复印这一页……</p>
      )}
    </Desk>
  );
}

const rim = (width: number) => Math.max(3, width * 0.006);
const listOf = (actors: readonly { name: string }[]) => actors.map((actor) => actor.name).join('、');

/* ───────────── 自己画演员 ───────────── */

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
  const [taken, setTaken] = useState<Record<string, Piece>>({});
  const draw = useRef<DrawSheetHandle | null>(null);
  const paper = useRef<HTMLDivElement | null>(null);
  const tray = useRef<HTMLElement | null>(null);
  const now = cast.find((actor) => actor.id === at) as FilmCast;
  const fresh = Object.keys(own).filter((id) => own[id] !== book.own?.[id]);

  const hold = (id: string, piece: Piece, side: number, drawing?: string) => {
    const uri = uriOf(piece.data, piece.width, piece.height);
    setLanding(id);
    sound('page');
    void fly(uri, piece, paper.current, side, tray.current?.querySelector<HTMLElement>(`[data-slot="${id}"] i`)).then(() => {
      setLanding(null);
      sound('pop');
    });
    return { uri, ratio: piece.height / piece.width, faces: own[id]?.faces ?? 'front', ...(drawing ? { paper: drawing } : {}) } satisfies OwnActor;
  };

  /** 把画纸上还没剪的剪下来；没画过东西就原样返回 */
  const collect = (): Record<string, OwnActor> => {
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
    return piece ? { ...own, [at]: hold(at, piece, width, drawing.paper) } : own;
  };

  const { state, loop, snip, reset } = useSnip(photo, (drawn) => Math.max(3, Math.max(...[0, 1].map((q) => Math.max(...drawn.map((p) => p[q])) - Math.min(...drawn.map((p) => p[q])))) * 0.018), (piece) => {
    if (!photo) return;
    setTaken({ ...taken, [at]: piece });
    setOwn({ ...own, [at]: hold(at, piece, photo.width) });
    setAsk(true);
  });
  const cut = (drawn: Loop, exact = false) => void snip(drawn, exact, Object.entries(taken).filter(([id]) => id !== at).map(([, piece]) => piece));

  const pick = (id: string) => {
    setOwn(collect());
    setAt(id);
    setAsk(false);
    setNote('');
    reset();
  };
  const face = (faces: FilmFaces) => {
    setOwn({ ...own, [at]: { ...own[at], faces } });
    setAsk(false);
    const next = cast.find((actor) => !own[actor.id]);
    if (next) setAt(next.id);
  };

  const usePhoto = async (file: File | undefined) => {
    if (!file) return;
    setNote('');
    try {
      const image = await pixelsOf(file);
      setOwn(collect());
      setTaken({});
      setPhoto(image);
    } catch {
      setNote('这张照片打不开，换一张试试。');
    }
  };

  const finish = () => {
    const last = collect();
    const names = cast.filter(({ id }) => last[id] && last[id] !== book.own?.[id]);
    const back = cast.filter(({ id }) => book.own?.[id] && !last[id]);
    if (names.length === 0 && back.length === 0) {
      if (last !== own || fresh.length > 0) studio.closeDesk((film) => withOwn(film, last));
      else studio.closeDesk();
      return;
    }
    studio.closeDesk((film) => withOwn(film, last), names.length > 0 ? `${listOf(names)}上场啦！五段里都换成了你画的样子。` : `${listOf(back)}换回纸偶了。`);
  };

  const tell = ask ? (
    <AskFace name={now.name} onFace={face}>
      {photo && loop && (
        <button type="button" className="is-quiet" onClick={() => cut(loop, true)}>
          不像？照我画的线剪
        </button>
      )}
    </AskFace>
  ) : photo ? (
    <>
      <SnipTell state={state} name={now.name} onExact={() => loop && cut(loop, true)} />
      <button type="button" className="is-quiet" onClick={() => setPhoto(null)}>
        不用照片，自己画
      </button>
    </>
  ) : (
    <>
      <span>{note || (own[at] ? <>接着改<b>{now.name}</b>，或者点下一个角色。</> : <>画出你心里的<b>{now.name}</b>，画好了点「剪下来」。底下的淡影子可以照着描。</>)}</span>
      <label className="cut-photo">
        <input type="file" accept="image/*" onChange={(event) => void usePhoto(event.target.files?.[0])} />
        画在纸上了，用照片
      </label>
    </>
  );

  return (
    <Desk
      tell={tell}
      slots={cast.map((actor) => ({ actor, picture: landing === actor.id ? undefined : (own[actor.id]?.uri ?? portraits.get(actor.id)), done: Boolean(own[actor.id]), note: own[actor.id] ? '你画的' : '纸偶' }))}
      at={at}
      onPick={pick}
      tray={tray}
      busy={state === 'cutting'}
      finish={fresh.length > 0 ? '让他们上场' : undefined}
      onFinish={finish}
      more={
        own[at] && !ask ? (
          <button
            type="button"
            className="cut-back"
            onClick={() => {
              const { [at]: _gone, ...rest } = own;
              setOwn(rest);
              setTaken(Object.fromEntries(Object.entries(taken).filter(([id]) => id !== at)));
            }}
          >
            {now.name}换回纸偶
          </button>
        ) : undefined
      }
    >
      {photo ? (
        <SnipSheet sheet={paper} picture={photo} gone={Object.values(taken)} busy={state === 'cutting'} locked={ask} label="照片" onLoop={cut} />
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
