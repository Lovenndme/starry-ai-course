/** 正在拍的这部动画。每次改动都返回新的一份；纯逻辑，不碰页面。 */
import { hintOf, inventIdea, isPolished, isStudentIdea, reviseLocally } from './books.ts';
import { keepPromise, mergeRevisedSegment, type FilmScript, type FilmScriptSegment } from './film-script.mjs';
import type { FilmBook, FilmBookSegment, FilmIdeas, FilmProject, FilmVersion, OwnActor, SegmentCut } from './types.ts';

/** 两次说的话一样不一样；没说过和空的算一样 */
export const sameWords = (a?: readonly string[], b?: readonly string[]): boolean => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

export function newProject(book: FilmBook, director: string): FilmProject {
  const now = new Date().toISOString();
  const id = `film_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { id, title: book.title, director, book, ideas: {}, versions: [], current: -1, createdAt: now, updatedAt: now };
}

export function touch(project: FilmProject, change: Partial<FilmProject>): FilmProject {
  return { ...project, ...change, updatedAt: new Date().toISOString() };
}

/** 记下这一段说过的话；传 null 就是忘掉说过的，改回默认演法。说了新的，上一部接过来的剧本就不用了 */
export function withIdea(project: FilmProject, segmentId: string, said: string[] | null): FilmProject {
  const { [segmentId]: _old, ...others } = project.ideas;
  const carried = project.carried?.filter((script) => script.segmentId !== segmentId);
  return touch(project, { ideas: said === null ? others : { ...others, [segmentId]: said }, ...(carried ? { carried } : {}) });
}

/** 剪好的角色上场：画里别的东西也能当演员，名字记进这一段的演员表 */
export function withActors(segment: FilmBookSegment, cut: SegmentCut): FilmBookSegment {
  const { cut: _old, whole: _whole, ...rest } = segment;
  const guests = cut.actors.filter(({ id }) => !segment.cast.some((actor) => actor.id === id));
  return { ...rest, cut, cast: [...segment.cast, ...guests.map(({ id, name, kind, aliases }) => ({ id, name, kind: kind === 'prop' ? ('thing' as const) : kind, aliases }))] };
}

/** 默认演法换成台上这几个角色能演的；count 是一共几段 */
export const withPlay = (segment: FilmBookSegment, count: number): FilmBookSegment => ({ ...segment, defaultIdea: inventIdea(segment, count), hint: hintOf(segment) });

/**
 * 换上这一段剪好的角色；不写 cut 就是学生把他们都贴回去了，这一段记下 whole，以后不再自动剪。
 * 学生说过的话、写好的剧本都不变。
 * 小蓝自动剪的（auto），学生这一段还没说过话、片子也还没生成过，默认演法就换成剪下来的角色能演的。
 */
export function withCut(project: FilmProject, segmentId: string, cut?: SegmentCut): FilmProject {
  const segments = project.book.segments.map((segment) => {
    if (segment.segmentId !== segmentId) return segment;
    if (!cut) {
      const { cut: _old, ...rest } = segment;
      return { ...rest, whole: true as const };
    }
    const next = withActors(segment, cut);
    const isSettled = isStudentIdea(project.ideas, segmentId) || project.versions.length > 0 || project.carried?.some((script) => script.segmentId === segmentId);
    return cut.auto && !isSettled ? withPlay(next, project.book.segments.length) : next;
  });
  return touch(project, { book: { ...project.book, segments } });
}

/** 记下小蓝看过、一个角色都没认出来的几段 */
export function withLooked(project: FilmProject, segmentIds: readonly string[]): FilmProject {
  return { ...project, looked: [...new Set([...(project.looked ?? []), ...segmentIds])] };
}

/** 换上学生自己画的演员，五段一起换；剧本不变。 */
export function withOwn(project: FilmProject, own: Record<string, OwnActor>): FilmProject {
  return touch(project, { book: { ...project.book, own: Object.keys(own).length > 0 ? own : undefined } });
}

export function versionOf(project: FilmProject): FilmVersion | undefined {
  return project.versions[project.current];
}

/** 出新的一版。ideas 是这一版照着演的话；说了、这一版还没演的，留在 project.ideas 里 */
export function withVersion(project: FilmProject, script: FilmScript, changed?: FilmVersion['changed'], ideas: FilmIdeas = project.ideas): FilmProject {
  const number = project.versions.length + 1;
  const version: FilmVersion = { script: { ...script, version: number }, ideas, createdAt: new Date().toISOString(), ...(changed ? { changed } : {}) };
  const { carried: _used, ...rest } = project;
  return touch(rest, { versions: [...project.versions, version], current: number - 1 });
}

/** 生成整片时，哪几段要请小蓝写，哪几段原样留用。样书没说过话、或只在默认演法上改了改的段，剧本是现成的。 */
export function planWriting(project: FilmProject): { write: string[]; keep: FilmScriptSegment[] } {
  const last = versionOf(project);
  const write: string[] = [];
  const keep: FilmScriptSegment[] = [];
  for (const segment of project.book.segments) {
    const { segmentId } = segment;
    if (segment.script && (!isStudentIdea(project.ideas, segmentId) || isPolished(segment, project.ideas[segmentId]))) continue;
    const old = last?.script.segments.find((item) => item.segmentId === segmentId);
    if (old?.by === 'ai' && sameWords(last?.ideas[segmentId], project.ideas[segmentId])) keep.push(old);
    else write.push(segmentId);
  }
  return { write, keep };
}

/** 只改一段，出新的一版；这句话没改动任何东西时返回 null。 */
export function withRevision(project: FilmProject, segmentId: string, note: string, written?: FilmScriptSegment): FilmProject | null {
  const base = versionOf(project);
  const segment = project.book.segments.find((item) => item.segmentId === segmentId);
  const old = base?.script.segments.find((item) => item.segmentId === segmentId);
  if (!base || !segment || !old) return null;
  const script = written ? mergeRevisedSegment(base.script, keepPromise({ ...segment, approxSec: old.seconds }, old, note, written)) : reviseLocally(project.book, base.script, segmentId, note);
  const act = ({ segments }: FilmScript) => {
    const { seconds, beats, camera, effects, mood, transition } = segments.find((item) => item.segmentId === segmentId) as FilmScriptSegment;
    return JSON.stringify([seconds, beats, camera, effects, mood, transition]);
  };
  if (act(script) === act(base.script)) return null;
  /* 照着正在看的这一版改；说过、还没生成的话都留着，这一句接在后面 */
  const told = (ideas: FilmIdeas): FilmIdeas => ({ ...ideas, [segmentId]: [...(ideas[segmentId] ?? [segment.defaultIdea]), note] });
  return withVersion({ ...project, ideas: told(project.ideas) }, script, { segmentId, note, from: project.current }, told(base.ideas));
}
