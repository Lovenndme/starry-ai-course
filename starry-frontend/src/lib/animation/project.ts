/** 正在拍的这部动画。每次改动都返回新的一份；纯逻辑，不碰页面。 */
import { isPolished, isStudentIdea, reviseLocally } from './books.ts';
import { mergeRevisedSegment, type FilmScript, type FilmScriptSegment } from './film-script.mjs';
import type { FilmBook, FilmBookSegment, FilmProject, FilmVersion, OwnActor } from './types.ts';

export function newProject(book: FilmBook, director: string): FilmProject {
  const now = new Date().toISOString();
  const id = `film_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { id, title: book.title, director, book, ideas: {}, versions: [], current: -1, createdAt: now, updatedAt: now };
}

export function touch(project: FilmProject, change: Partial<FilmProject>): FilmProject {
  return { ...project, ...change, updatedAt: new Date().toISOString() };
}

/** 记下这一段说过的话；传 null 就是忘掉说过的，改回默认演法。 */
export function withIdea(project: FilmProject, segmentId: string, said: string[] | null): FilmProject {
  const { [segmentId]: _old, ...others } = project.ideas;
  return touch(project, { ideas: said === null ? others : { ...others, [segmentId]: said } });
}

/** 换上这一段剪好的角色，剧本不变；一个都没剪就放回整张画。画里别的东西也能当演员，名字记进这一段的演员表。 */
export function withCut(project: FilmProject, segmentId: string, cut?: FilmBookSegment['cut']): FilmProject {
  const segments = project.book.segments.map((segment) => {
    if (segment.segmentId !== segmentId) return segment;
    const guests = (cut?.actors ?? []).filter(({ id }) => !segment.cast.some((actor) => actor.id === id));
    return { ...segment, cut, cast: [...segment.cast, ...guests.map(({ id, name, kind, aliases }) => ({ id, name, kind: kind === 'prop' ? ('thing' as const) : kind, aliases }))] };
  });
  return touch(project, { book: { ...project.book, segments } });
}

/** 换上学生自己画的演员，五段一起换；剧本不变。 */
export function withOwn(project: FilmProject, own: Record<string, OwnActor>): FilmProject {
  return touch(project, { book: { ...project.book, own: Object.keys(own).length > 0 ? own : undefined } });
}

export function versionOf(project: FilmProject): FilmVersion | undefined {
  return project.versions[project.current];
}

export function withVersion(project: FilmProject, script: FilmScript, changed?: FilmVersion['changed']): FilmProject {
  const number = project.versions.length + 1;
  const version: FilmVersion = { script: { ...script, version: number }, ideas: project.ideas, createdAt: new Date().toISOString(), ...(changed ? { changed } : {}) };
  return touch(project, { versions: [...project.versions, version], current: number - 1 });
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
    const same = JSON.stringify(last?.ideas[segmentId] ?? []) === JSON.stringify(project.ideas[segmentId] ?? []);
    if (old?.by === 'ai' && same) keep.push(old);
    else write.push(segmentId);
  }
  return { write, keep };
}

/** 只改一段，出新的一版；这句话没改动任何东西时返回 null。 */
export function withRevision(project: FilmProject, segmentId: string, note: string, written?: FilmScriptSegment): FilmProject | null {
  const base = versionOf(project);
  const segment = project.book.segments.find((item) => item.segmentId === segmentId);
  if (!base || !segment) return null;
  const script = written ? mergeRevisedSegment(base.script, written) : reviseLocally(project.book, base.script, segmentId, note);
  const act = ({ segments }: FilmScript) => {
    const { seconds, beats, camera, effects, mood, transition } = segments.find((item) => item.segmentId === segmentId) as FilmScriptSegment;
    return JSON.stringify([seconds, beats, camera, effects, mood, transition]);
  };
  if (act(script) === act(base.script)) return null;
  const said = base.ideas[segmentId] ?? [segment.defaultIdea];
  return withVersion({ ...project, ideas: { ...base.ideas, [segmentId]: [...said, note] } }, script, { segmentId, note, from: project.current });
}
