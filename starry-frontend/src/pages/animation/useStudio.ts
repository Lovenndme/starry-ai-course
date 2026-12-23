import { useCallback, useEffect, useRef, useState } from 'react';
import { buildFilmJob, probeFilmHealth, writeFilmSegments } from '../../lib/animation/agent';
import { assembleScript, bookFromDraft, isStudentIdea, linesOf, prepareBook, rehearse } from '../../lib/animation/books';
import { kindOf, readDirector, retell, tellChange, type StudioPhase } from '../../lib/animation/director';
import { coverOf } from '../../lib/animation/exportFilm';
import { hear, type FilmScript, type FilmScriptSegment } from '../../lib/animation/film-script.mjs';
import { newProject, planWriting, touch, versionOf, withIdea, withRevision, withVersion } from '../../lib/animation/project';
import { keepUnsaved, loadFilm, loadUnsaved, saveFilm } from '../../lib/animation/storage';
import type { FilmBook, FilmProject } from '../../lib/animation/types';
import { loadPicturebookDraft } from '../../lib/picturebook/storage';

export interface StudioMessage {
  id: number;
  who: 'bot' | 'me';
  text: string;
  tone?: 'error';
  extra?:
    /** 没说是哪一段：给出每一段的按钮。draft 为真时只把话放进输入框，让学生自己再改改 */
    | { kind: 'which'; note: string; draft?: boolean }
    /** 彩排演不出这句话：可以先记下来，等小蓝写剧本时再演 */
    | { kind: 'keep'; index: number; note: string }
    /** 这一版没用上小蓝写的剧本：可以再写一次 */
    | { kind: 'rewrite' }
    /** 刚改好的一版：列出改动 */
    | { kind: 'changed'; version: number }
    /** 去剪纸台：剪角色，或者自己画演员 */
    | { kind: 'desk' };
}

interface StudioOptions {
  initialFilmId?: string;
  onNotice: (message: string) => void;
  onSaved?: (project: FilmProject) => void;
}

const DIRECTOR = '喵喵';
const WELCOME = '欢迎来到片场！今天你当导演，我来写剧本。先挑一本绘本，我们把它拍成 30 秒的动画。';

const ART_NOTE: Record<FilmBook['art'], string> = {
  cutout: '',
  page: '角色还粘在画上，我先让整张画跟着动。想让他们自己演，就拿剪刀剪下来。',
  puppet: '这本书还没有插画，我请了纸偶演员来演。你也可以自己画演员，让他上场。',
};

export function useStudio({ initialFilmId, onNotice, onSaved }: StudioOptions) {
  const [phase, setPhase] = useState<StudioPhase>('pick');
  const [project, setProject] = useState<FilmProject | null>(null);
  const [active, setActive] = useState(0);
  const [messages, setMessages] = useState<StudioMessage[]>([{ id: 0, who: 'bot', text: WELCOME }]);
  const [input, setInput] = useState('');
  /** 正在忙什么；有字就显示进度、先不收新的话 */
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState(true);
  const [unsaved, setUnsaved] = useState<FilmProject | null>(null);
  /** 小蓝能不能写新剧本 */
  const [healthy, setHealthy] = useState(true);
  /** 从哪里开始放：改完一段，先看改的那一段 */
  const [cue, setCue] = useState<{ segmentId: string | null; time?: number }>({ segmentId: null });

  /** 剪纸台开着：先剪完、画完，再接着说 */
  const [desk, setDesk] = useState(false);

  const now = useRef({ project, phase, active });
  now.current = { project, phase, active };
  const job = useRef<AbortController | null>(null);
  const count = useRef(1);
  const met = useRef(new Set<string>());

  const post = useCallback((who: StudioMessage['who'], text: string, more: Partial<StudioMessage> = {}) => {
    const id = count.current++;
    setMessages((list) => [...list, { id, who, text, ...more }]);
  }, []);

  const commit = useCallback((next: FilmProject) => {
    now.current.project = next;
    setProject(next);
    setSaved(false);
    void keepUnsaved(next);
  }, []);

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

  const open = useCallback(
    async (load: () => Promise<FilmBook | null>) => {
      setBusy('正在搬布景，请演员就位…');
      try {
        const book = await load();
        if (!book) throw new Error('empty');
        await prepareBook(book);
        met.current.clear();
        setUnsaved(null);
        commit(newProject(book, DIRECTOR));
        post('bot', `《${book.title}》分成 ${book.segments.length} 段来拍，一段一段说给我听。${ART_NOTE[book.art]}`, book.art === 'cutout' ? {} : { extra: { kind: 'desk' } });
        enter(0);
      } catch {
        post('bot', '这本书没有打开。再点一次试试，或者换一本。', { tone: 'error' });
      } finally {
        setBusy(null);
      }
    },
    [commit, enter, post],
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

  const restore = useCallback(
    async (film: FilmProject, isSaved: boolean) => {
      await prepareBook(film.book);
      now.current.project = film;
      setProject(film);
      setSaved(isSaved);
      setUnsaved(null);
      setCue({ segmentId: null });
      film.book.segments.forEach((segment) => met.current.add(segment.segmentId));
      if (versionOf(film)) {
        setPhase('film');
        post('bot', `《${film.title}》接着放。想改哪里，直接说「把第 2 段慢一点」就行。`);
        return;
      }
      const next = film.book.segments.findIndex((segment) => !isStudentIdea(film.ideas, segment.segmentId));
      setPhase(next < 0 ? 'script' : 'ideas');
      setActive(Math.max(0, next));
      post('bot', `《${film.title}》接着拍。你说过的话我都记着呢。`);
    },
    [post],
  );

  useEffect(() => {
    let gone = false;
    if (!initialFilmId) {
      void loadUnsaved().then((film) => {
        if (!gone && film && !now.current.project) setUnsaved(film);
      });
      return () => {
        gone = true;
      };
    }
    setBusy('正在取出上次的片子…');
    void loadFilm(initialFilmId)
      .then((film) => {
        if (gone) return undefined;
        if (film) return restore(film, true);
        post('bot', '这部动画没有找到。挑一本绘本，重新拍一部吧。', { tone: 'error' });
        return undefined;
      })
      .catch(() => post('bot', '这部动画没有打开，刷新页面再试一次。', { tone: 'error' }))
      .finally(() => {
        if (!gone) setBusy(null);
      });
    return () => {
      gone = true;
    };
  }, [initialFilmId, post, restore]);

  useEffect(() => {
    void probeFilmHealth().then(setHealthy);
    return () => job.current?.abort();
  }, []);

  /* ---------- 一段一段说想法 ---------- */

  const addIdea = (index: number, text: string) => {
    const { project: film, phase: at } = now.current;
    const segment = film?.book.segments[index];
    if (!film || !segment) return;
    const said = film.ideas[segment.segmentId];
    const lines = (script: FilmScriptSegment) => linesOf(film.book, script);
    const before = rehearse(segment, said);
    /* 头一句就是「慢一点」「镜头推近」：在小蓝准备的演法上改；默认演法里没有这个动作，才当成新想法 */
    const onto = said ?? (kindOf(segment, text) === 'tweak' ? [segment.defaultIdea] : []);
    const change = onto.length > 0 ? tellChange(before, rehearse(segment, [...onto, text]), lines) : '';
    if (!change && index === 0 && hear(text, segment.cast).transition) {
      post('bot', '第 1 段是整部片子的开头，总是拉开幕布开场。从第 2 段起，可以说「用翻页开场」。');
      return;
    }
    if (!change && (said || kindOf(segment, text) === null || !retell(lines(rehearse(segment, [text]))))) {
      unclear(index, text);
      return;
    }
    window.StarrySound?.sfx('clap');
    const words = change ? [...onto, text] : [text];
    commit(withIdea(film, segment.segmentId, words));
    setActive(index);
    const where = at === 'ideas' ? '' : `第 ${index + 1} 段`;
    post('bot', change ? `${where || '好'}，${change}。` : `${where ? `${where}换成` : '听到啦'}：${retell(lines(rehearse(segment, words)))}。${where ? '' : '看看画面，像你想的吗？'}`);
  };

  const unclear = (index: number, note: string) => {
    const lead = now.current.project?.book.segments[index].cast[0]?.name ?? '主角';
    post('bot', `我还没听出谁要动、怎么动。可以说「${lead}跳一下」，或者「镜头推近${lead}」。`, healthy ? { extra: { kind: 'keep', index, note } } : {});
  };

  /** 彩排演不出的想法也收下：写剧本时小蓝再想办法 */
  const keepIdea = (index: number, note: string) => {
    const film = now.current.project;
    const segment = film?.book.segments[index];
    if (!film || !segment || film.ideas[segment.segmentId]?.includes(note)) return;
    commit(withIdea(film, segment.segmentId, [...(film.ideas[segment.segmentId] ?? []), note]));
    setActive(index);
    post('bot', '记下了！彩排先这样动着，等我写剧本的时候，再好好演这一句。');
  };

  const forget = () => {
    const { project: film, active: index } = now.current;
    if (!film) return;
    commit(withIdea(film, film.book.segments[index].segmentId, null));
    post('bot', '好，这一段重新说。谁先动？怎么动？');
  };

  const showScript = () => {
    const film = now.current.project;
    if (!film) return;
    setPhase('script');
    setActive(0);
    const mine = film.book.segments.filter((segment) => isStudentIdea(film.ideas, segment.segmentId)).length;
    post('bot', `${mine > 0 ? `你写了 ${mine} 段${mine < film.book.segments.length ? '，剩下的用我准备的演法' : ''}。` : '5 段都用我准备的演法。'}想改哪段点「改」，都满意就一键生成。`);
  };

  const next = () => {
    const { project: film, active: index } = now.current;
    if (!film) return;
    if (index < film.book.segments.length - 1) enter(index + 1);
    else showScript();
  };

  /* ---------- 剪纸台 ---------- */

  const openDesk = () => {
    const film = now.current.project;
    if (!film) return;
    if (film.book.art === 'cutout') {
      post('bot', '样书里的角色已经剪好了，直接说谁先动就行。');
      return;
    }
    setDesk(true);
    post('bot', film.book.art === 'page' ? '剪纸台摆好了。挡在前面的先剪。剪的是复印件，你的绘本不会变。' : '剪纸台摆好了。点一个角色，画出你心里的样子，五段里都会换成他。');
  };

  /** 收起剪纸台；剪了新的、画了新的就换上 */
  const closeDesk = (change?: (film: FilmProject) => FilmProject, text?: string) => {
    setDesk(false);
    const film = now.current.project;
    if (film && change) commit(change(film));
    if (text) post('bot', text);
  };

  /* ---------- 写剧本、开演 ---------- */

  const premiere = (film: FilmProject, script: FilmScript, how: 'ai' | 'ready' | 'skipped' | 'offline') => {
    const done = withVersion(film, script);
    commit(done);
    setCue({ segmentId: null });
    setPhase('film');
    const lines = script.segments.reduce((sum, segment) => sum + linesOf(film.book, segment).length, 0);
    if (how === 'ai') post('bot', `拍好啦！剧本一共 ${lines} 行，电脑正一行一行照着演。`);
    if (how === 'ready') post('bot', `这些段落的剧本都是现成的，一共 ${lines} 行，直接开演！`);
    if (how === 'skipped') post('bot', '先放彩排的剧本。想看我认真写的一版，点下面这个。', { extra: { kind: 'rewrite' } });
    if (how === 'offline') post('bot', '我这会儿连不上，写不了新剧本。这一版是按固定办法排的，也能放。', { extra: { kind: 'rewrite' } });
  };

  const generate = async () => {
    const film = now.current.project;
    if (!film || job.current) return;
    const { write, keep } = planWriting(film);
    const version = film.versions.length + 1;
    if (write.length === 0) {
      const script = assembleScript(film.book, film.ideas, keep, version);
      if (JSON.stringify(script.segments) === JSON.stringify(versionOf(film)?.script.segments)) {
        setPhase('film');
        post('bot', '这几段都没有改过，还是上一版。');
        return;
      }
      premiere(film, script, 'ready');
      return;
    }
    const control = new AbortController();
    job.current = control;
    setPhase('making');
    const request = buildFilmJob(film.book, film.ideas, { requestId: `req_${Date.now().toString(36)}`, sessionId: film.id, version, only: write });
    const result = await writeFilmSegments(request, control.signal);
    job.current = null;
    if (now.current.phase !== 'making') return;
    const script = assembleScript(film.book, film.ideas, [...keep, ...(result.ok ? result.segments : [])], version);
    premiere(now.current.project ?? film, script, result.ok ? 'ai' : result.aborted ? 'skipped' : 'offline');
  };

  const stopWaiting = () => job.current?.abort();

  /* ---------- 看完改一处 ---------- */

  const revise = async (index: number, note: string) => {
    const film = now.current.project;
    const segment = film?.book.segments[index];
    const base = film && versionOf(film)?.script;
    if (!film || !segment || !base || job.current) return;
    const control = new AbortController();
    job.current = control;
    setBusy(`只改第 ${index + 1} 段，别的段不动…`);
    const request = buildFilmJob(film.book, film.ideas, {
      requestId: `req_${Date.now().toString(36)}`,
      sessionId: film.id,
      version: film.versions.length + 1,
      only: [segment.segmentId],
      change: { segmentId: segment.segmentId, note, base },
    });
    const result = await writeFilmSegments(request, control.signal);
    job.current = null;
    setBusy(null);
    if (control.signal.aborted) return;
    const done = withRevision(now.current.project ?? film, segment.segmentId, note, result.ok ? result.segments[0] : undefined);
    if (!done) {
      post('bot', '我没听出要改哪里。可以说「慢一点」「跳高一点」「镜头推近」，或者「先停一下再动」。');
      return;
    }
    commit(done);
    setCue({ segmentId: segment.segmentId });
    setPhase('film');
    const [was, is] = [base, versionOf(done)?.script].map((script) => script?.segments.find((item) => item.segmentId === segment.segmentId));
    const change = was && is ? tellChange(was, is, (script) => linesOf(film.book, script)) : '';
    post('bot', `第 ${index + 1} 段改好啦${change && `：${change}`}。别的 ${film.book.segments.length - 1} 段一个字都没动。${result.ok ? '' : '我这会儿连不上，这次是按固定办法改的。'}`, {
      extra: { kind: 'changed', version: done.current },
    });
  };

  const showVersion = (index: number) => {
    const film = now.current.project;
    if (!film || index === film.current) return;
    commit(touch(film, { current: index }));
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
    const lead = segments[index].cast[0]?.name ?? '主角';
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
        if (at === 'film') setPhase('script'); // 剪完在整片脚本页，点「回放映厅」就能看
        openDesk();
        break;
      case 'compare': {
        const { changed } = film.versions[film.current];
        post('bot', changed ? '点「并排看两版」，两边会一起演。' : '这是第一版，还没有别的版可以比。先改一处试试。', changed ? { extra: { kind: 'changed', version: film.current } } : {});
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
        void generate();
        break;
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
        unclear(intent.index, intent.text);
        break;
      case 'question':
        post('bot', at === 'film' ? '想改哪里就说第几段、怎么改，比如「把第 4 段慢一点」。想再看一遍，说「再放一遍」。' : `你只管说看到的画面：谁动、怎么动、先后快慢。比如「${lead}先停一下，再高高跳起来」。`);
        break;
      default:
        post('bot', at === 'script' ? '好，不着急。想改哪段就说「第 2 段……」，准备好了再点一键生成。' : '好，不着急。想改哪里，说第几段、怎么改就行。');
    }
  };

  const save = async () => {
    const film = now.current.project;
    if (!film || !versionOf(film)) return;
    try {
      await saveFilm(film, await coverOf(film));
      setSaved(true);
      void keepUnsaved(null);
      onNotice('动画存好了，在个人中心随时能打开');
      onSaved?.(film);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : '这部动画没有存上，再试一次吧。');
    }
  };

  const leaveBook = () => {
    job.current?.abort();
    void loadUnsaved().then(setUnsaved);
    now.current.project = null;
    setProject(null);
    setPhase('pick');
  };

  return {
    phase, project, active, messages, input, busy, saved, unsaved, cue, healthy, desk,
    setInput, setActive, say, post, openDesk, closeDesk,
    openBook, openDraft, resume: (film: FilmProject) => void restore(film, false), leaveBook,
    enter, next, forget, keepIdea, showScript, generate: () => void generate(), stopWaiting,
    revise: (index: number, note: string) => void revise(index, note),
    showVersion, replay: (segmentId: string | null = null, time = 0) => setCue({ segmentId, time }),
    backToFilm: () => setPhase('film'),
    rename: (director: string) => now.current.project && commit(touch(now.current.project, { director })),
    save: () => void save(),
  };
}

export type Studio = ReturnType<typeof useStudio>;
