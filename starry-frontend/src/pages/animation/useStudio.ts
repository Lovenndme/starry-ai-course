import { useCallback, useEffect, useRef, useState } from 'react';
import { buildFilmJob, probeFilmHealth, writeFilmSegments, type FilmWriteResult } from '../../lib/animation/agent';
import { assembleScript, bookFromDraft, linesOf, prepareBook, rehearse } from '../../lib/animation/books';
import { kindOf, readDirector, retell, tellAway, tellChange, type StudioPhase } from '../../lib/animation/director';
import { coverOf } from '../../lib/animation/exportFilm';
import { hear, type FilmScriptSegment } from '../../lib/animation/film-script.mjs';
import { newProject, planWriting, sameWords, touch, versionOf, withIdea, withLooked, withRevision, withVersion } from '../../lib/animation/project';
import { carryOver, changedIn, takeBack } from '../../lib/animation/rebook';
import { keepUnsaved, listFilmCatalog, loadFilm, loadUnsaved, saveFilm } from '../../lib/animation/storage';
import { RETAKE_NOTE, atVersion, comesAlive, hiddenIn, isMine, mineCount, moversOf, pendingOf, retake, retakeOne, takeText, unchangedOf, withNextTake, withNextTakes, withPlayers } from '../../lib/animation/takes';
import type { FilmBook, FilmBookSegment, FilmProject } from '../../lib/animation/types';
import { loadPicturebookDraft } from '../../lib/picturebook/storage';
import { useScissors, type CutReport } from './useScissors';

export interface StudioMessage {
  id: number;
  who: 'bot' | 'me';
  text: string;
  /** 说的是哪一部片子：换了一部，这句话下面的按钮就收起来 */
  film?: string;
  tone?: 'error';
  /** 点快捷按钮说的：接着点，就换成新的一句，不一条条堆着 */
  quick?: true;
  extra?:
    /** 没说是哪一段：给出每一段的按钮。draft 为真时只把话放进输入框，让学生自己再改改 */
    | { kind: 'which'; note: string; draft?: boolean }
    /** 彩排演不出这句话：可以先记下来，等小蓝写剧本时再演 */
    | { kind: 'keep'; index: number; note: string }
    /** 这一版没用上小蓝写的剧本：可以再写一次 */
    | { kind: 'rewrite' }
    /** 刚改好的一版：列出改动 */
    | { kind: 'changed'; version: number }
    /** 去剪纸台：剪角色、改名字，或者自己画演员。index 是先打开哪一段 */
    | { kind: 'desk'; label: string; index?: number };
}

/** 刚点的快捷按钮改了什么；换回去要用到这一段改之前说过的话，放映时还有改之前的那一版 */
export interface Tweaked {
  index: number;
  text: string;
  said?: string[];
  version?: number;
}

/** 从第 2 课带着绘本来，可手上还有一部没保存 */
interface Choice {
  left: FilmProject;
  book: FilmBook;
}

interface StudioOptions {
  initialFilmId?: string;
  initialDraftId?: string;
  onNotice: (message: string) => void;
  onSaved?: (project: FilmProject) => void;
}

const DIRECTOR = '喵喵';
const WELCOME = '欢迎来到片场！今天你当导演，我来写剧本。';
const PICK = '先挑一本绘本，我们把它拍成 30 秒的动画。';
const NO_SCISSORS = '角色还粘在画上，我先让整张画跟着动。想让他们自己演，就拿剪刀剪下来。';
const PUPPETS = '这本书的插画还没画齐，我请了纸偶演员来演。你也可以自己画演员，让他上场。';
const HOW_TO_CHANGE = '想改哪里，点「改一改」里的按钮，或者直接跟我说。';

/** 示范的话里用谁的名字：先挑能自己动的 */
export function leadOf(book: FilmBook, index: number): string {
  const segment = book.segments[index];
  return (moversOf(book, segment)[0] ?? segment.cast[0])?.name ?? '主角';
}

const sameCover = ({ book: a }: FilmProject, { book: b }: FilmProject) => a.title === b.title && a.author === b.author && a.cover === b.cover;

/** 绘本改过，片子接着拍：哪几段换了新的，什么还留着 */
function tellNewBook({ title, book, ideas, aside = {}, carried }: FilmProject, changed: readonly number[], was: FilmBook['art']): string {
  const all = changed.length === book.segments.length;
  const orders = (has: (segmentId: string) => unknown) => changed.filter((order) => has(book.segments[order - 1].segmentId));
  const said = orders((id) => ideas[id]);
  const put = orders((id) => !ideas[id] && aside[id]);
  return [
    `《${title}》${was !== 'page' && book.art === 'page' ? '有插画啦，这回请画里的角色来演' : `的绘本改过啦，${all ? '每一段都换成了新的' : `第 ${changed.join('、')} 段换成了新的，别的段都没动`}`}。`,
    said.length > 0 ? `${all && put.length === 0 ? '' : `第 ${said.join('、')} 段`}你说过的话还留着，不合适就重新说。` : '',
    put.length > 0 ? `${all && said.length === 0 ? '' : `第 ${put.join('、')} 段`}你以前说的话，我先收起来了，还想要就点「还这么演」。` : '',
    carried?.length ? `点「生成动画」，我只写新的这${changed.length > 1 ? '几' : '一'}段。` : '',
  ].join('');
}

/** 说的那个角色，这一段的画上没剪出来：告诉学生为什么看不到他动、怎么办 */
function tellHidden(segment: FilmBookSegment, script: FilmScriptSegment, text: string): string {
  const names = hiddenIn(segment, script).filter(({ name, aliases = [] }) => [name, ...aliases].some((word) => text.includes(word))).map(({ name }) => name);
  return names.length > 0 ? `第 ${segment.order} 段的画上还没剪出${names.join('、')}，所以看不到${names.join('、')}动。剪下来就能演，也可以换一个角色来演。` : '';
}

/** 学生动过手的片子：说过话、生成过、自己剪过或者画过 */
const hasWork = ({ ideas, aside, versions, book }: FilmProject) =>
  versions.length > 0 || Object.keys({ ...ideas, ...aside }).length > 0 || Boolean(book.own) || book.segments.some(({ cut, whole }) => whole || (cut && !cut.auto));

/** 这本绘本以前拍过的那一部：先看没保存的，再看个人中心里最近存的 */
async function lastFilmOf(bookId: string, left: FilmProject | null): Promise<FilmProject | null> {
  if (left?.book.id === bookId) return left;
  const entry = listFilmCatalog().find((film) => film.bookId === bookId);
  return entry ? loadFilm(entry.id) : null;
}

/** 没保存的那部存进个人中心；还没生成过，就按彩排的剧本存一版 */
async function storeAway(film: FilmProject): Promise<FilmProject> {
  await prepareBook(film.book);
  const done = versionOf(film) ? film : withVersion(film, assembleScript(film.book, film.ideas));
  await saveFilm(done, await coverOf(done));
  return done;
}

export function useStudio({ initialFilmId, initialDraftId, onNotice, onSaved }: StudioOptions) {
  const [phase, setPhase] = useState<StudioPhase>('pick');
  const [project, setProject] = useState<FilmProject | null>(null);
  const [active, setActive] = useState(0);
  const [messages, setMessages] = useState<StudioMessage[]>([{ id: 0, who: 'bot', text: initialFilmId || initialDraftId ? WELCOME : WELCOME + PICK }]);
  const [input, setInput] = useState('');
  /** 正在忙什么；有字就显示进度、先不收新的话 */
  const [busy, setBusy] = useState<string | null>(null);
  /** 生成到哪一步：先等角色剪好，再写剧本 */
  const [making, setMaking] = useState<'cut' | 'write'>('write');
  const [saved, setSaved] = useState(true);
  const [unsaved, setUnsaved] = useState<FilmProject | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  /** 带着一本书或一部片子来的，还没打开 */
  const [arriving, setArriving] = useState(Boolean(initialFilmId || initialDraftId));
  /** 小蓝能不能写新剧本 */
  const [healthy, setHealthy] = useState(true);
  /** 从哪里开始放：改完一段，先看改的那一段。paused 是停在那里，不自己放 */
  const [cue, setCue] = useState<{ segmentId: string | null; time?: number; paused?: boolean }>({ segmentId: null });
  /** 剪纸台开着：先剪完、画完，再接着说 */
  const [desk, setDesk] = useState(false);
  const [tweaked, setTweaked] = useState<Tweaked | null>(null);

  const now = useRef({ project, phase, active, desk });
  now.current = { project, phase, active, desk };
  /** 放映厅正演到哪里；片头片尾时 segmentId 是 null，last 是刚演过的那一段 */
  const onAir = useRef<{ segmentId: string | null; time: number; playing: boolean; last?: string }>({ segmentId: null, time: 0, playing: true });
  const job = useRef<AbortController | null>(null);
  const here = useRef(true);
  const count = useRef(1);
  const met = useRef(new Set<string>());
  /** 手上这一部已经记进「接着拍」的那一格；那一格里原来还有别的，就先放在 other */
  const kept = useRef(false);
  const other = useRef<FilmProject | null>(null);

  const post = useCallback((who: StudioMessage['who'], text: string, more: Partial<StudioMessage> = {}) => {
    const id = count.current++;
    const film = now.current.project?.id;
    setMessages((list) => [...list, { id, who, text, film, ...more }]);
  }, []);

  const store = useCallback(
    async (film: FilmProject) => {
      const done = await storeAway(film);
      onSaved?.(done);
      post('bot', `上次没保存的《${film.title}》，我帮你存好了，在个人中心随时能打开。`);
    },
    [onSaved, post],
  );

  const commit = useCallback(
    (next: FilmProject) => {
      now.current.project = next;
      setProject(next);
      setSaved(false);
      kept.current = true;
      void keepUnsaved(next);
      const left = other.current;
      other.current = null;
      if (!left) return;
      void store(left).catch(() => {
        void keepUnsaved(left); // 没存上：那一格还给它，下次改的时候再试
        if (now.current.project?.id === next.id) [other.current, kept.current] = [left, false];
      });
    },
    [store],
  );
  /** 小蓝自己换上、记下的，不算学生改的：只是打开存过的片子看看，就别去动「接着拍」的那一格 */
  const swap = (next: FilmProject) => {
    if (kept.current) {
      commit(next);
      return;
    }
    now.current.project = next;
    setProject(next);
  };

  /* ---------- 小蓝自动剪角色 ---------- */

  const segmentOnAir = () => Math.max(0, now.current.project?.book.segments.findIndex(({ segmentId }) => segmentId === onAir.current.last) ?? 0);

  const onPlace = (next: FilmProject, segmentIds: string[]) => {
    swap(now.current.phase === 'film' ? next : segmentIds.reduce(withPlayers, next));
    setSaved(false);
  };

  const onCutDone = ({ able, film, missing, looked }: CutReport) => {
    const { phase: at, desk: open } = now.current;
    const { segmentId, time, playing } = onAir.current;
    if (at === 'film' && !open && film !== now.current.project) setCue({ segmentId, time, paused: !playing }); // 换上以后从原来的地方接着放
    if (!open) scissors.place();
    if (looked.length > 0 && now.current.project) swap(withLooked(now.current.project, looked));

    const { book } = film;
    const names = [...new Set(book.segments.flatMap((segment) => (segment.cut ? moversOf(book, segment).map(({ name }) => name) : [])))];
    if (names.length === 0) {
      post('bot', able ? '我把整本书看了一遍，没认出角色在哪儿。你去剪纸台点一下他们，就能自己动了。' : NO_SCISSORS, { extra: { kind: 'desk', label: '拿剪刀，剪下角色' } });
      return;
    }
    const script = at === 'film' ? versionOf(film)?.script : undefined;
    const idle = book.segments.filter((segment) => segment.cut && script && !comesAlive(book, segment, script.segments[segment.order - 1])).map(({ order }) => order);
    const more = [
      missing.length > 0 ? `第 ${missing.join('、')} 段没找到角色，去剪纸台点一下就能剪。` : '叫错了名字、剪漏了一块，去剪纸台改一改就好。',
      idle.length > 0 ? `第 ${idle.join('、')} 段的剧本里还没有他们的戏，点「重新生成」就有了。` : '',
    ];
    post('bot', `剪好啦！${names.join('、')}${names.length > 1 ? '都' : ''}能自己动了。${more.join('')}`, {
      extra: { kind: 'desk', label: missing.length > 0 ? '去剪纸台剪' : '剪得不对？去剪纸台改', ...(missing.length > 0 ? { index: missing[0] - 1 } : {}) },
    });
  };

  const scissors = useScissors({
    film: () => now.current.project,
    looking: () => (now.current.phase === 'film' ? onAir.current.segmentId ?? undefined : now.current.project?.book.segments[now.current.active]?.segmentId),
    hold: () => now.current.phase === 'film' || now.current.desk,
    onPlace,
    onDone: onCutDone,
  });
  const { start: startCutting, stop: stopCutting } = scissors;

  /* ---------- 开拍前：打开一本书、接着上次的拍、打开存过的片子 ---------- */

  const enter = useCallback(
    (index: number) => {
      const segment = now.current.project?.book.segments[index];
      if (!segment) return;
      setPhase('ideas');
      setActive(index);
      if (met.current.has(segment.segmentId)) return;
      met.current.add(segment.segmentId);
      post('bot', `第 ${index + 1} 段：${segment.title}。${index === 0 ? '用一句话告诉我，谁先动？怎么动？' : segment.hint}`);
    },
    [post],
  );

  /** 「接着拍」的那一格只放得下一部：里面那部先存进个人中心。没存上就不开新的 */
  const makeRoom = useCallback(
    async (left: FilmProject | null): Promise<boolean> => {
      if (!left || !hasWork(left)) return true;
      setBusy(`正在把《${left.title}》存好…`);
      try {
        await store(left);
        await keepUnsaved(null);
        return true;
      } catch {
        onNotice(`《${left.title}》没有存上，先接着拍它吧`);
        return false;
      }
    },
    [onNotice, store],
  );

  /** last 是改书之前拍的那一部：没变的段从它接过来 */
  const open = useCallback(
    async (load: () => Promise<FilmBook | null>, last?: FilmProject) => {
      setBusy('正在搬布景，请演员就位…');
      try {
        const book = await load();
        if (!book) throw new Error('empty');
        await prepareBook(book);
        const left = await loadUnsaved();
        const isMoved = left !== null && left.id === last?.id && left.versions.length === 0; // 只说过话、还没生成过：话都接过来了，不用另存一部
        if (!isMoved && !(await makeRoom(left))) return;
        if (!here.current) return;
        met.current.clear();
        setUnsaved(null);
        setTweaked(null);
        const { film, changed } = last ? carryOver(last, book, DIRECTOR) : { film: newProject(book, DIRECTOR), changed: [] };
        commit(film);
        if (last) film.book.segments.forEach(({ segmentId, order }) => !changed.includes(order) && met.current.add(segmentId));
        const drawMyself: Partial<StudioMessage> = book.art === 'puppet' ? { extra: { kind: 'desk', label: '我来画演员' } } : {};
        if (last) post('bot', `${tellNewBook(film, changed, last.book.art)}${last.id === left?.id ? '' : '上次拍的那部还在个人中心。'}`);
        else post('bot', `《${book.title}》分成 ${book.segments.length} 段来拍，一段一段说给我听。${book.art === 'puppet' ? PUPPETS : ''}`, drawMyself);
        enter(Math.max(0, (changed[0] ?? 1) - 1));
        startCutting(film);
      } catch {
        const sorry = '这本书没有打开。再点一次试试，或者换一本。';
        post('bot', sorry, { tone: 'error' });
        onNotice(sorry);
      } finally {
        setBusy(null);
      }
    },
    [commit, enter, makeRoom, onNotice, post, startCutting],
  );

  const openBook = useCallback((book: FilmBook) => open(() => Promise.resolve(book)), [open]);
  const openDraft = useCallback(
    (id: string) =>
      open(async () => {
        const draft = await loadPicturebookDraft(id);
        return draft ? bookFromDraft(draft) : null;
      }),
    [open],
  );

  /** isSaved 是个人中心里存过的那一部，不是「接着拍」那一格里的 */
  const restore = useCallback(
    async (film: FilmProject, isSaved: boolean) => {
      await prepareBook(film.book);
      if (!here.current) return;
      now.current.project = film;
      kept.current = !isSaved;
      setProject(film);
      setSaved(isSaved);
      setUnsaved(null);
      setTweaked(null);
      setCue({ segmentId: null });
      film.book.segments.forEach((segment) => met.current.add(segment.segmentId));
      if (versionOf(film)) {
        setPhase('film');
        post('bot', `《${film.title}》接着放。${isSaved ? '' : '上次拍的还没保存，我都留着呢。'}${HOW_TO_CHANGE}`);
      } else {
        const next = film.book.segments.findIndex((segment) => !isMine(segment, film.ideas[segment.segmentId]));
        setPhase(next < 0 ? 'script' : 'ideas');
        setActive(Math.max(0, next));
        post('bot', `《${film.title}》接着拍。你说过的话我都记着呢。`);
      }
      startCutting(film);
    },
    [post, startCutting],
  );

  /** 拿第 2 课的绘本来拍。这一本以前拍过：没改就接着拍，改过就从那一部接过来 */
  const shoot = useCallback(
    async (book: FilmBook) => {
      const left = await loadUnsaved();
      const last = await lastFilmOf(book.id, left);
      if (!last || changedIn(last.book, book).length > 0) {
        await open(() => Promise.resolve(book), last && hasWork(last) ? last : undefined);
        return;
      }
      const isLeft = last.id === left?.id;
      if (!isLeft && !(await makeRoom(left).finally(() => setBusy(null)))) return;
      const { title, author, cover } = book; // 字和画都没变，只改了书名、作者名、封面：接着拍，换上新的
      const film = { ...last, title, book: { ...last.book, title, author, cover } };
      const isSaved = !isLeft && sameCover(film, last);
      if (!isLeft && !isSaved) await keepUnsaved(film);
      await restore(film, isSaved);
    },
    [makeRoom, open, restore],
  );

  useEffect(() => {
    let gone = false;
    const arrive = async () => {
      const left = await loadUnsaved();
      if (initialFilmId) {
        const film = await loadFilm(initialFilmId);
        if (gone) return;
        if (left?.id === initialFilmId && (!film || left.updatedAt > film.updatedAt)) {
          await restore(left, false); // 存过以后又改了几处，还没保存：接着改过的放
          return;
        }
        if (film) {
          other.current = left && left.id !== film.id && hasWork(left) ? left : null;
          await restore(film, true);
          return;
        }
        setUnsaved(left);
        post('bot', '这部动画没有找到。挑一本绘本，重新拍一部吧。', { tone: 'error' });
        onNotice('这部动画没有找到，挑一本绘本重新拍一部吧');
        return;
      }
      const draft = initialDraftId ? await loadPicturebookDraft(initialDraftId) : null;
      if (gone || now.current.project) return;
      if (!initialDraftId || !draft) {
        setUnsaved(left);
        if (!initialDraftId) return;
        post('bot', '没有找到你刚才那本绘本，可能还没存好。挑别的书也能拍。', { tone: 'error' });
        onNotice('没有找到你刚才那本绘本，挑别的书也能拍');
        return;
      }
      const book = await bookFromDraft(draft, (await lastFilmOf(draft.id, left))?.book);
      if (gone) return;
      if (left && hasWork(left) && left.book.id !== book.id) {
        setUnsaved(left);
        setChoice({ left, book });
      } else await shoot(book);
    };
    void arrive()
      .catch(() => {
        if (gone) return;
        post('bot', '没有打开，刷新页面再试一次。', { tone: 'error' });
        onNotice('没有打开，刷新页面再试一次');
      })
      .finally(() => {
        if (!gone) setArriving(false);
      });
    return () => {
      gone = true;
    };
    // 只在进来时打开一次；换了地址，整个片场会重新来过
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    here.current = true;
    void probeFilmHealth().then(setHealthy);
    return () => {
      here.current = false;
      job.current?.abort();
    };
  }, []);

  /** 先把没保存的那部存好，再打开带来的绘本 */
  const storeAndOpen = async () => {
    if (!choice) return;
    setChoice(null);
    await shoot(choice.book);
  };

  /* ---------- 一段一段说想法 ---------- */

  /** 说的角色不在这一段：不让别人顶替，说清这一段有谁、要找的在哪几段 */
  const isAway = (index: number, text: string): boolean => {
    const film = now.current.project;
    const told = film ? tellAway(film.book, index, text) : '';
    if (told) post('bot', told);
    return told !== '';
  };

  const addIdea = (index: number, text: string) => {
    const { project: film, phase: at } = now.current;
    const segment = film?.book.segments[index];
    if (!film || !segment || isAway(index, text)) return;
    const said = film.ideas[segment.segmentId];
    const mine = isMine(segment, said);
    const lines = (script: FilmScriptSegment) => linesOf(film.book, script);
    const before = rehearse(segment, said);
    /* 头一句就是「慢一点」「镜头推近」：在小蓝准备的演法上改；说的是谁做什么，才当成新想法 */
    const onto = mine ? said : kindOf(segment, text) === 'tweak' ? said ?? [segment.defaultIdea] : [];
    const change = onto.length > 0 ? tellChange(before, rehearse(segment, [...onto, text]), lines) : '';
    if (!change && index === 0 && hear(text, segment.cast).transition) {
      post('bot', '第 1 段是整部片子的开头，总是拉开幕布开场。从第 2 段起，可以说「用翻页开场」。');
      return;
    }
    if (!change && (mine || kindOf(segment, text) === null || !retell(lines(rehearse(segment, [text]))))) {
      unclear(index, text);
      return;
    }
    window.StarrySound?.sfx('clap');
    const words = change ? [...onto, text] : [text];
    commit(withIdea(film, segment.segmentId, words));
    setTweaked(null);
    setActive(index);
    const where = at === 'ideas' ? '' : `第 ${index + 1} 段`;
    const script = rehearse(segment, words);
    const hidden = tellHidden(segment, script, text);
    post('bot', change ? `${where || '好'}，${change}。` : `${where ? `${where}换成` : '听到啦'}：${retell(lines(script))}。${where || hidden ? '' : '看看画面，像你想的吗？'}`);
    if (hidden) post('bot', hidden, { extra: { kind: 'desk', label: '去剪纸台剪', index } });
  };

  const unclear = (index: number, note: string) => {
    const film = now.current.project;
    if (!film) return;
    const lead = leadOf(film.book, index);
    post('bot', `我还没听出谁要动、怎么动。可以说「${lead}跳一下」，或者「镜头推近${lead}」。`, healthy ? { extra: { kind: 'keep', index, note } } : {});
  };

  /** 彩排演不出的想法也收下：写剧本时小蓝再想办法 */
  const keepIdea = (index: number, note: string) => {
    const film = now.current.project;
    const segment = film?.book.segments[index];
    if (!film || !segment || film.ideas[segment.segmentId]?.includes(note)) return;
    commit(withIdea(film, segment.segmentId, [...(film.ideas[segment.segmentId] ?? []), note]));
    setTweaked(null);
    setActive(index);
    post('bot', '记下了！彩排先这样动着，等我写剧本的时候，再好好演这一句。');
  };

  const forget = () => {
    const { project: film, active: index } = now.current;
    if (!film) return;
    commit(withIdea(film, film.book.segments[index].segmentId, null));
    setTweaked(null);
    post('bot', '好，这一段重新说。谁先动？怎么动？');
  };

  /** 改书以前说的话，还照着演 */
  const sayAgain = () => {
    const { project: film, active: index } = now.current;
    if (!film) return;
    const { segmentId } = film.book.segments[index];
    if (film.aside?.[segmentId]?.words.some((words) => isAway(index, words))) return;
    commit(takeBack(film, segmentId));
    setTweaked(null);
    post('bot', '好，这一段还照你以前说的演。');
  };

  /** 哪几段是学生说的，哪几段是小蓝准备的 */
  const tellShares = ({ book, ideas }: FilmProject) => {
    const [mine, all] = [mineCount(book, ideas), book.segments.length];
    if (mine === all) return `${all} 段都照你说的演。`;
    return mine === 0 ? `${all} 段都用我准备的演法。` : `你说的 ${mine} 段照你说的演，另外 ${all - mine} 段用我准备的演法。`;
  };

  const showScript = () => {
    const { project: film, phase: at } = now.current;
    if (!film) return;
    setTweaked(null);
    setActive(at === 'film' ? segmentOnAir() : 0);
    setPhase('script');
    post('bot', `${tellShares(film)}想改哪段点「改」，都满意就点「生成动画」。`);
  };

  const backToFilm = () => {
    setTweaked(null);
    setPhase('film');
  };

  const next = () => {
    const { project: film, active: index } = now.current;
    if (!film) return;
    if (index < film.book.segments.length - 1) enter(index + 1);
    else showScript();
  };

  /* ---------- 剪纸台 ---------- */

  const openDesk = (index?: number) => {
    const { project: film, phase: at } = now.current;
    if (!film) return;
    if (film.book.art === 'cutout') {
      post('bot', '样书里的角色已经剪好了，直接说谁先动就行。');
      return;
    }
    if (index !== undefined || at === 'film') setActive(index ?? segmentOnAir());
    setDesk(true);
    const hello = film.book.art === 'page' ? '剪纸台摆好了。挡在前面的先剪。剪的是复印件，你的绘本不会变。' : '剪纸台摆好了。点一个角色，画出你心里的样子，五段里都会换成他。';
    const message: StudioMessage = { id: count.current++, who: 'bot', text: hello, film: film.id };
    setMessages((list) => (list.at(-1)?.text === hello ? list : [...list, message])); // 连着开几回，也只说一遍
  };

  /** 收起剪纸台；剪了新的、画了新的就换上。从放映厅来的，回去接着放这一段 */
  const closeDesk = (change?: (film: FilmProject) => FilmProject, text?: string) => {
    const { project: film, phase: at, active: index } = now.current;
    now.current.desk = false;
    setDesk(false);
    if (!film) return;
    const { segmentId, order } = film.book.segments[index];
    let more = '';
    if (change) {
      const changed = change(film);
      commit(at === 'film' ? changed : withPlayers(changed, segmentId));
      const segment = changed.book.segments[index];
      const script = at === 'film' && segment.cut ? versionOf(changed)?.script.segments[index] : undefined;
      if (script && !comesAlive(changed.book, segment, script)) more = `第 ${order} 段的剧本里还没有他的戏，点「换个演法」就有了。`;
    }
    if (at === 'film') setCue({ segmentId });
    scissors.place();
    if (text) post('bot', text + more);
  };

  /* ---------- 写剧本、开演 ---------- */

  /** go 头一次生成，或者改过几段以后生成；again 整片换一版；rewrite 刚才没连上小蓝，再请他写一次 */
  const generate = async (want: 'go' | 'again' | 'rewrite') => {
    const start = now.current.project;
    if (!start || job.current) return;
    setTweaked(null);
    const waiting = new AbortController();
    job.current = waiting;

    /* 角色还没剪完就先等一等：剪好了，剧本才知道谁能自己演 */
    const cuts = scissors.finished();
    if (cuts) {
      setMaking('cut');
      setPhase('making');
      now.current.phase = 'making';
      scissors.place();
      await Promise.race([cuts, new Promise((resolve) => waiting.signal.addEventListener('abort', resolve, { once: true }))]);
    }
    job.current = null;
    const film = now.current.project;
    if (!here.current || !film) return;

    const base = versionOf(film);
    /* 什么都没改过，或者每段都是小蓝认真写的：再写还是这样，就换一版 */
    const way = base && pendingOf(film).length === 0 && (want === 'go' || planWriting(film).write.length === 0) ? 'again' : want;
    const asked = way === 'again' ? withNextTakes(film) : film;
    const plan = planWriting(way === 'again' ? { ...asked, versions: [], current: -1 } : film);
    const keep = way === 'again' ? [] : unchangedOf(film).filter(({ segmentId }) => way === 'go' || !plan.write.includes(segmentId));
    const write = plan.write.filter((segmentId) => !keep.some((item) => item.segmentId === segmentId));

    let result: FilmWriteResult | null = null;
    if (write.length > 0) {
      const writing = new AbortController();
      job.current = writing;
      setMaking('write');
      setPhase('making');
      now.current.phase = 'making';
      const request = buildFilmJob(asked.book, asked.ideas, { requestId: `req_${Date.now().toString(36)}`, sessionId: film.id, version: film.versions.length + 1, only: write });
      result = await writeFilmSegments(request, writing.signal);
    }
    job.current = null;
    const latest = now.current.project;
    if (!here.current || !latest) return;
    if (result?.ok) setHealthy(true);
    setCue({ segmentId: null });
    setPhase('film');

    const offline = result && !result.ok && !result.aborted;
    if (way === 'rewrite' && result && !result.ok) {
      post('bot', offline ? '还是连不上，先看这一版吧。等一会儿再点一次试试。' : '好，先看这一版。', { extra: { kind: 'rewrite' } });
      return;
    }
    /* 等的时候又剪好了几段，演法可能换了人：照旧想法写的就不用了 */
    const final = way === 'again' ? withNextTakes(latest) : latest;
    const written = result?.ok ? result.segments.filter(({ segmentId }) => sameWords(final.ideas[segmentId], asked.ideas[segmentId])) : [];
    const done = way === 'again' ? retake(final, written) : withVersion(final, assembleScript(final.book, final.ideas, [...keep, ...written]));
    commit(done);

    const script = versionOf(done)?.script;
    const lines = script?.segments.reduce((sum, segment) => sum + linesOf(done.book, segment).length, 0);
    const again: Partial<StudioMessage> = result && !result.ok ? { extra: { kind: 'rewrite' } } : {};
    const excuse = offline ? '我这会儿连不上，这一版是按固定办法排的。' : result && !result.ok ? '这一版先用彩排的剧本，想看我认真写的，点下面这个。' : '';
    if (way === 'again') {
      const [mine, all] = [mineCount(done.book, done.ideas), done.book.segments.length];
      const pending = pendingOf(latest);
      const fresh = done.book.segments.filter((segment) => pending.includes(segment.segmentId) && isMine(segment, done.ideas[segment.segmentId])).length;
      /* 小蓝重写的，动作也可能换了写法，就不说「动作没动」 */
      const told = [
        ...(fresh > 0 ? [`你刚说的 ${fresh} 段照你说的演`] : []),
        ...(mine > fresh ? [written.length > 0 ? `你说的 ${mine - fresh} 段，我照你的话重新写了一遍` : `你说的 ${mine - fresh} 段动作没动，只换了拍法`] : []),
        ...(all > mine ? [mine > 0 ? `另外 ${all - mine} 段换了一种演法` : `${all} 段都换了一种演法`] : []),
      ].join('；');
      post('bot', `第 ${script?.version} 版拍好啦！${told}。想看原来的，点上面的「第 ${base?.script.version} 版」。${excuse}`, again);
    } else {
      const fresh = done.book.segments.filter(({ segmentId }) => write.includes(segmentId)).map(({ order }) => order);
      const told = film.carried?.length && fresh.length > 0 ? `第 ${fresh.join('、')} 段是新的，别的段和上次拍的一样。` : tellShares(done);
      post('bot', `${base ? `第 ${script?.version} 版` : ''}拍好啦！${told}${excuse || `剧本一共 ${lines} 行，电脑正一行一行照着演。`}${HOW_TO_CHANGE}`, again);
    }
  };

  const stopWaiting = () => job.current?.abort();

  /* ---------- 看完改一处 ---------- */

  const revise = async (index: number, note: string) => {
    const film = now.current.project;
    const segment = film?.book.segments[index];
    const base = film && versionOf(film);
    if (!film || !segment || !base || job.current || isAway(index, note)) return;
    const control = new AbortController();
    job.current = control;
    setTweaked(null);
    setBusy(`只改第 ${index + 1} 段，别的段不动…`);
    const request = buildFilmJob(film.book, base.ideas, {
      requestId: `req_${Date.now().toString(36)}`,
      sessionId: film.id,
      version: film.versions.length + 1,
      only: [segment.segmentId],
      change: { segmentId: segment.segmentId, note, base: base.script },
    });
    const result = await writeFilmSegments(request, control.signal);
    job.current = null;
    if (!here.current) return;
    setBusy(null);
    if (control.signal.aborted) return;
    const done = withRevision(now.current.project ?? film, segment.segmentId, note, result.ok ? result.segments[0] : undefined);
    if (!done) {
      post('bot', '这一段没有变：可能它本来就是这样，也可能是我没听懂。可以说「慢一点」「跳高一点」「镜头推近」，或者「先停一下再动」。');
      return;
    }
    const change = replayChanged(done, index);
    post('bot', `第 ${index + 1} 段改好啦${change && `：${change}`}。别的 ${film.book.segments.length - 1} 段一个字都没动。${result.ok ? '' : '我这会儿连不上，这次是按固定办法改的。'}`, {
      extra: { kind: 'changed', version: done.current },
    });
    const hidden = tellHidden(done.book.segments[index], done.versions[done.current].script.segments[index], note);
    if (hidden) post('bot', hidden, { extra: { kind: 'desk', label: '去剪纸台剪', index } });
  };

  /** 换上只改了一段的新版本，从这一段放起；说清改了什么 */
  const replayChanged = (done: FilmProject, index: number): string => {
    const { segmentId } = done.book.segments[index];
    const scriptIn = (at: number) => done.versions[at]?.script.segments.find((item) => item.segmentId === segmentId);
    const [was, is] = [scriptIn(done.versions[done.current].changed?.from ?? -1), scriptIn(done.current)];
    commit(done);
    setCue({ segmentId });
    setPhase('film');
    return was && is ? tellChange(was, is, (script) => linesOf(done.book, script)) : '';
  };

  /** 点一下快捷按钮：当场就改，不用等小蓝。放映时出新的一版，彩排时接在说过的话后面。返回改了什么；没得改就是空的 */
  const apply = (index: number, note: string): string => {
    const { project: film, phase: at } = now.current;
    const segment = film?.book.segments[index];
    if (!film || !segment || job.current) return '';
    const another = note === RETAKE_NOTE;
    const said = film.ideas[segment.segmentId];
    setActive(index);

    if (at === 'film') {
      const done = another ? retakeOne(film, segment.segmentId) : withRevision(film, segment.segmentId, note);
      if (!done) return '';
      const change = replayChanged(done, index);
      const words = versionOf(done)?.ideas[segment.segmentId];
      const text = another && !isMine(segment, words) ? `现在是：${takeText(segment, words)}` : change;
      setTweaked({ index, text, said, version: film.current });
      return text;
    }
    const done = another ? withNextTake(film, segment) : withIdea(film, segment.segmentId, [...(said ?? [segment.defaultIdea]), note]);
    if (!done) return '';
    const text = another ? `现在是：${takeText(segment, done.ideas[segment.segmentId])}` : tellChange(rehearse(segment, said), rehearse(segment, done.ideas[segment.segmentId]), (script) => linesOf(film.book, script));
    commit(done);
    setTweaked({ index, text, said });
    return text;
  };

  const tweak = (index: number, note: string) => {
    const text = apply(index, note);
    if (!text) return;
    const { project: film, phase: at } = now.current;
    const [ask, answer] = [count.current++, count.current++];
    const extra: StudioMessage['extra'] = at === 'film' && film ? { kind: 'changed', version: film.current } : undefined;
    setMessages((list) => [
      ...(list.at(-1)?.quick ? list.slice(0, -2) : list),
      { id: ask, who: 'me', text: `第 ${index + 1} 段，${note}`, quick: true },
      { id: answer, who: 'bot', text: `改好啦，${text}。${extra ? '别的段没动。' : ''}`, film: film?.id, quick: true, ...(extra ? { extra } : {}) },
    ]);
  };

  /** 刚才那一下点错了：换回去 */
  const undo = () => {
    const film = now.current.project;
    if (!film || !tweaked) return;
    const { index, said, version } = tweaked;
    const { segmentId } = film.book.segments[index];
    const back = withIdea(film, segmentId, said ?? null);
    setTweaked(null);
    if (version === undefined) {
      commit(withPlayers(back, segmentId));
      return;
    }
    commit(touch(back, { current: version }));
    setCue({ segmentId });
  };

  const showVersion = (index: number) => {
    const film = now.current.project;
    if (!film || index === film.current) return;
    commit(atVersion(film, index));
    setTweaked(null);
    setCue({ segmentId: film.versions[index].changed?.segmentId ?? null });
  };

  const goTo = (index: number) => {
    const { project: film, phase: at } = now.current;
    if (!film) return;
    if (at === 'film') setCue({ segmentId: film.book.segments[index].segmentId });
    else if (at === 'ideas') enter(index);
    else setActive(index);
  };

  /* ---------- 说一句话 ---------- */

  const say = (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;
    setInput('');
    post('me', text);
    const { project: film, phase: at, active: index } = now.current;
    if (!film) {
      post('bot', '先挑一本绘本，我们就能开拍。');
      return;
    }
    const { segments } = film.book;
    const lead = leadOf(film.book, index);
    const intent = readDirector(text, { phase: at, active: index, segments });
    switch (intent.kind) {
      case 'default':
        post('bot', '好，这一段用我准备的演法。');
        next();
        break;
      case 'next':
        next();
        break;
      case 'rest':
      case 'script':
        showScript();
        break;
      case 'stuck':
        post('bot', `不着急，照着这句说也行：「${segments[index].hint.replace(/^比如：/, '')}」。也可以点「翻招数本」挑一招。`);
        break;
      case 'wrong':
        post('bot', '哪里不像？接着说「慢一点」「换成转圈」就能改，想从头说就点「重新说」。');
        break;
      case 'forget':
        forget();
        break;
      case 'leave':
        leaveBook();
        break;
      case 'desk':
        openDesk();
        break;
      case 'compare': {
        const { changed } = film.versions[film.current];
        post('bot', changed ? '点「并排看两版」，两边会一起演。' : '并排看的是改过的那一段。先改一处，再来比一比。', changed ? { extra: { kind: 'changed', version: film.current } } : {});
        break;
      }
      case 'tools':
        post('bot', '画面下面一排有「慢放」「字幕」、声音和全屏。右上角「带走作品」能下载网页，也能录成视频。');
        break;
      case 'save':
        void save();
        break;
      case 'version': {
        const want = intent.index < 0 ? film.current - 1 : intent.index;
        if (film.versions[want]) showVersion(want);
        post('bot', film.versions[want] ? `现在放的是第 ${film.versions[want].script.version} 版。` : `没有这一版。现在一共 ${film.versions.length} 版，上面都能点开看。`);
        break;
      }
      case 'praise':
        post('bot', at === 'film' ? '是你导演得好！点「保存作品」存下来，个人中心随时能再放。' : '是你说得清楚！满意就接着往下拍。');
        break;
      case 'goto':
        goTo(intent.index);
        break;
      case 'idea':
        addIdea(intent.index, intent.text);
        break;
      case 'generate':
        void generate('go');
        break;
      case 'again':
        void generate('again');
        break;
      case 'retake': {
        const change = apply(intent.index, RETAKE_NOTE);
        post('bot', change ? `第 ${intent.index + 1} 段换好啦，${change}。` : '这一段是照你说的演的。想换，就接着说「慢一点」「镜头推近」，或者点「重新说」。', change && at === 'film' && now.current.project ? { extra: { kind: 'changed', version: now.current.project.current } } : {});
        break;
      }
      case 'replay':
        setCue({ segmentId: null });
        break;
      case 'revise':
        void revise(intent.index, intent.text);
        break;
      case 'which':
        post('bot', '这是说哪一段？', { extra: { kind: 'which', note: intent.text } });
        break;
      case 'unclear':
        if (!isAway(intent.index, intent.text)) unclear(intent.index, intent.text);
        break;
      case 'question':
        post('bot', at === 'film' ? `${HOW_TO_CHANGE}比如「把第 4 段慢一点」。想再看一遍，说「再放一遍」。` : `你只管说看到的画面：谁动、怎么动、先后快慢。比如「${lead}先停一下，再高高跳起来」。`);
        break;
      default:
        post('bot', at === 'script' ? '好，不着急。想改哪段就说「第 2 段……」，准备好了再点「生成动画」。' : '好，不着急。想改哪里，说第几段、怎么改就行。');
    }
  };

  const save = async () => {
    const film = now.current.project;
    if (!film || !versionOf(film)) return;
    try {
      await saveFilm(film, await coverOf(film));
      /* 大一点的片子要存一会儿：存的时候又改了一处，新改的还没存上 */
      if (now.current.project === film) {
        setSaved(true);
        if (kept.current) void keepUnsaved(null);
        kept.current = false;
      }
      onNotice('动画存好了，在个人中心随时能打开');
      onSaved?.(film);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : '这部动画没有存上，再试一次吧。');
    }
  };

  const leaveBook = () => {
    job.current?.abort();
    stopCutting();
    if (kept.current) setUnsaved(now.current.project);
    else void loadUnsaved().then(setUnsaved);
    now.current.project = null;
    kept.current = false;
    other.current = null;
    setTweaked(null);
    setProject(null);
    setPhase('pick');
  };

  return {
    phase, project, active, messages, input, busy, making, saved, unsaved, choice, arriving, cue, healthy, desk, tweaked, onAir,
    cutting: scissors.cutting,
    /** 这一段小蓝刚剪好、还没换上的：正开着剪纸台，就先摆到台上 */
    readyCut: scissors.ready,
    setInput, setActive, say, post, openDesk, closeDesk,
    openBook, openDraft, resume: (film: FilmProject) => void restore(film, false), leaveBook,
    storeAndOpen: () => void storeAndOpen(),
    stay: () => setChoice(null),
    enter, next, forget, sayAgain, keepIdea, showScript, stopWaiting, tweak, undo,
    generate: () => void generate('go'),
    regenerate: () => void generate('again'),
    rewrite: () => void generate('rewrite'),
    revise: (index: number, note: string) => void revise(index, note),
    showVersion,
    replay: (segmentId: string | null = null, time = 0) => setCue({ segmentId, time }),
    backToFilm,
    rename: (director: string) => now.current.project && commit(touch(now.current.project, { director })),
    save: () => void save(),
  };
}

export type Studio = ReturnType<typeof useStudio>;
