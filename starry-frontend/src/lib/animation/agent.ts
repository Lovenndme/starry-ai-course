/**
 * 请小蓝写剧本：只和本机代理 /api/animation/* 通信，不接触 Key。
 * 代理不在、超时或回来的内容不能用时，返回 ok:false，由页面改用固定办法。
 */
import { DEFAULT_PICTUREBOOK_ENDPOINT } from '../picturebook/agent.ts';
import { ideaText, isStudentIdea } from './books.ts';
import { TRANSITIONS, normalizeFilmScript, type FilmJobInput, type FilmScript, type FilmScriptSegment } from './film-script.mjs';
import type { FilmBook, FilmIdeas } from './types.ts';

const HEALTH_TIMEOUT_MS = 1500;
const REQUEST_TIMEOUT_MS = 100000;

export async function probeFilmHealth(): Promise<boolean> {
  try {
    const response = await fetch(`${DEFAULT_PICTUREBOOK_ENDPOINT}/api/animation/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    const data = (await response.json()) as { ok?: boolean; configured?: boolean };
    return response.ok && data.ok === true && data.configured === true;
  } catch {
    return false;
  }
}

export interface FilmJobOptions {
  requestId: string;
  sessionId: string;
  version: number;
  /** 只写这几段；不写就是整片 */
  only?: string[];
  change?: { segmentId: string; note: string; base: FilmScript };
}

/** 按 starry-animation-film-job/v1 打包：原书信息 + 按顺序的各段想法。 */
export function buildFilmJob(book: FilmBook, ideas: FilmIdeas, options: FilmJobOptions): FilmJobInput {
  const { change } = options;
  return {
    schema: 'starry-animation-film-job/v1',
    requestId: options.requestId,
    sessionId: options.sessionId,
    targetVersion: options.version,
    baseJobId: change ? `${options.sessionId}_v${change.base.version}` : null,
    voluntaryChangeNote: change ? change.note : null,
    targetTotalSeconds: 30,
    originalBook: {
      sourceArtifactId: book.sourceArtifactId,
      picturebookId: book.id,
      sourceVersion: book.version,
      title: book.title,
      authorNickname: book.author,
      styleLabel: book.styleLabel,
      pageCount: book.pageCount,
      synopsis: book.synopsis,
    },
    segments: book.segments
      .filter((segment) => !options.only || options.only.includes(segment.segmentId))
      .map((segment) => ({
        order: segment.order,
        segmentId: segment.segmentId,
        title: segment.title,
        pageNumbers: segment.pageNumbers,
        approxSec: segment.approxSec,
        source: isStudentIdea(ideas, segment.segmentId) ? 'student' : 'default',
        studentIdea: ideaText(ideas, segment),
        sourceText: segment.sourceText,
        cast: segment.cast,
      })),
    ...(change ? { change: { segmentId: change.segmentId, note: change.note }, baseScript: change.base } : {}),
  };
}

export type FilmWriteResult = { ok: true; segments: FilmScriptSegment[] } | { ok: false; aborted: boolean };

/** 回来的每一段再单独收拾一遍才用；秒数和转场以代理给的为准。 */
function tidySegment(raw: FilmScriptSegment, job: FilmJobInput): FilmScriptSegment | null {
  const task = (job.segments as { segmentId: string }[]).find((item) => item.segmentId === raw?.segmentId);
  if (!task) return null;
  const alone = { ...job, change: undefined, baseScript: undefined, segments: [{ ...task, approxSec: raw.seconds }] };
  const checked = normalizeFilmScript({ segments: [raw] }, alone);
  const segment = checked.ok ? checked.script?.segments[0] : undefined;
  if (!segment) return null;
  return { ...segment, by: raw.by === 'ai' ? 'ai' : 'local', transition: raw.transition in TRANSITIONS ? raw.transition : 'fade' };
}

/** 把任务交给代理。改一处时只取改的那一段，别的段它给了也不用。 */
export async function writeFilmSegments(job: FilmJobInput, signal?: AbortSignal): Promise<FilmWriteResult> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${DEFAULT_PICTUREBOOK_ENDPOINT}/api/animation/film-jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ job }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const data = (await response.json()) as { ok?: boolean; script?: { segments?: FilmScriptSegment[] } };
    if (!response.ok || data.ok !== true || !Array.isArray(data.script?.segments)) return { ok: false, aborted: false };
    const wanted = (job.change as { segmentId: string } | undefined)?.segmentId;
    const segments = data.script.segments
      .filter((segment) => !wanted || segment?.segmentId === wanted)
      .map((segment) => tidySegment(segment, job))
      .filter((segment): segment is FilmScriptSegment => segment !== null);
    return segments.some((segment) => segment.by === 'ai') ? { ok: true, segments } : { ok: false, aborted: false };
  } catch {
    return { ok: false, aborted: Boolean(signal?.aborted) };
  }
}
