/**
 * 第 3 课《造梦片场》动画剧本的数据规则：任务和剧本的校验、只改一处的合并、
 * 给孩子看的台词、把学生自己的绘本分段。浏览器和本机代理都从这里导入。
 */
import {
  ACTIONS,
  AMOUNTS,
  CAST_KINDS,
  CHINESE_RE,
  clamp,
  cleanLine,
  cleanMultiline,
  cloneJsonSafe,
  coerceAction,
  coerceAmount,
  coerceCameraMove,
  coerceEffectType,
  coerceMood,
  coercePace,
  coerceSay,
  coerceTransition,
  fail,
  FILM_JOB_SCHEMA,
  FILM_SCRIPT_SCHEMA,
  FROM_TARGETS,
  hasOwn,
  ID_RE,
  isPlainObject,
  isReservedKey,
  familyOf,
  keepInSight,
  maskActionNoise,
  PLACES,
  PromptInputError,
  resolveAction,
  round2,
  scanActionMatches,
  TO_TARGETS,
  toInt,
  toNumber,
} from './film-vocabulary.mjs';
import { directSegment, NOT_ACTIONS } from './film-director.mjs';

export {
  ACTIONS,
  CAMERA_MOVES,
  CAST_KINDS,
  EFFECTS,
  FILM_JOB_SCHEMA,
  FILM_SCRIPT_SCHEMA,
  MOODS,
  PLACES,
  PromptInputError,
  resolveAction,
  TRANSITIONS,
} from './film-vocabulary.mjs';
export { directSegment, hear, storyActions } from './film-director.mjs';
export { keepPromise, reviseSegmentLocally } from './film-revise.mjs';

/* -------------------------------------------------------------------------- */
/* 3.1 任务校验                                                               */
/* -------------------------------------------------------------------------- */

function normalizeCast(rawCast, segmentIndex) {
  if (!Array.isArray(rawCast) || rawCast.length < 1 || rawCast.length > 8) {
    fail(`第 ${segmentIndex + 1} 段需要 1 到 8 个能动的角色或东西。`, 'cast', 'CAST_REQUIRED');
  }
  const cast = [];
  const ids = new Set();
  for (let index = 0; index < rawCast.length; index += 1) {
    const item = rawCast[index];
    if (!isPlainObject(item)) {
      fail(`第 ${segmentIndex + 1} 段里有角色信息写得不对，请检查后再试。`, 'cast');
    }
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!ID_RE.test(id) || id === 'all' || isReservedKey(id)) {
      fail(`第 ${segmentIndex + 1} 段里有角色的名字编号写得不对，请重新打开这一页。`, 'cast');
    }
    if (ids.has(id)) {
      fail(`第 ${segmentIndex + 1} 段里有两个角色用了同一个编号，请检查后再试。`, 'cast');
    }
    ids.add(id);
    const name = typeof item.name === 'string' ? cleanLine(item.name, 16) : '';
    if (!name) {
      fail(`第 ${segmentIndex + 1} 段里有一个角色还没有名字，请补上名字后再试。`, 'cast');
    }
    const kind = typeof item.kind === 'string' && hasOwn(CAST_KINDS, item.kind) ? item.kind : 'thing';
    const aliases = [];
    if (Array.isArray(item.aliases)) {
      const seen = new Set([name]);
      for (const rawAlias of item.aliases.slice(0, 64)) {
        const alias = cleanLine(rawAlias, 24);
        if (alias && !seen.has(alias) && aliases.length < 8) {
          seen.add(alias);
          aliases.push(alias);
        }
      }
    }
    cast.push({ id, name, kind, aliases, ...(item.when === 'first' || item.when === 'last' ? { when: item.when } : {}) });
  }
  return cast;
}

function normalizeOriginalBook(raw) {
  const src = isPlainObject(raw) ? raw : {};
  return {
    sourceArtifactId: cleanLine(src.sourceArtifactId, 96),
    picturebookId: cleanLine(src.picturebookId, 96),
    sourceVersion: Math.max(1, toInt(src.sourceVersion, 1)),
    title: cleanLine(src.title, 80),
    authorNickname: cleanLine(src.authorNickname, 24),
    styleLabel: cleanLine(src.styleLabel, 40),
    pageCount: Math.max(0, toInt(src.pageCount, 0)),
    synopsis: cleanMultiline(src.synopsis, 400),
  };
}

/**
 * 校验并收拾前端交给代理的任务。输入对象不会被修改。
 * @param {unknown} input
 */
export function normalizeFilmJob(input) {
  if (!isPlainObject(input)) {
    fail('还没有收到动画剧本任务，请重新打开这一页再试。', 'job', 'JOB_REQUIRED');
  }
  if (input.schema !== FILM_JOB_SCHEMA) {
    fail('这份动画任务不是本课认识的格式，请重新打开页面后再试。', 'schema', 'SCHEMA_MISMATCH');
  }
  const rawSegments = input.segments;
  if (!Array.isArray(rawSegments) || rawSegments.length < 1 || rawSegments.length > 8) {
    fail('动画任务要分成 1 到 8 段，请检查后再试。', 'segments', 'SEGMENTS_COUNT');
  }
  const segments = [];
  const segmentIds = new Set();
  for (let index = 0; index < rawSegments.length; index += 1) {
    const raw = rawSegments[index];
    if (!isPlainObject(raw)) {
      fail(`第 ${index + 1} 段的任务写得不对，请检查后再试。`, 'segments');
    }
    const segmentId = typeof raw.segmentId === 'string' ? raw.segmentId.trim() : '';
    if (!ID_RE.test(segmentId) || isReservedKey(segmentId)) {
      fail(`第 ${index + 1} 段缺少正确的小编号，请重新打开这一页再试。`, 'segments');
    }
    if (segmentIds.has(segmentId)) {
      fail('动画任务里有两段用了同一个编号，请重新分一下段。', 'segments');
    }
    segmentIds.add(segmentId);
    const rawApprox = toNumber(raw.approxSec);
    const approxSec = round2(clamp(Number.isFinite(rawApprox) ? rawApprox : 5, 3, 10));
    const pageNumbers = [];
    if (Array.isArray(raw.pageNumbers)) {
      for (const page of raw.pageNumbers.slice(0, 100)) {
        const number = toNumber(page);
        if (Number.isInteger(number) && number >= 1 && !pageNumbers.includes(number)) {
          pageNumbers.push(number);
        }
      }
    }
    const studentIdea = cleanMultiline(raw.studentIdea, 300);
    const readyIdea = cleanMultiline(raw.readyIdea, 300);
    segments.push({
      order: Math.max(toInt(raw.order, 0), (segments.at(-1)?.order ?? 0) + 1),
      segmentId,
      title: cleanLine(raw.title, 40),
      pageNumbers,
      approxSec,
      source: raw.source === 'default' ? 'default' : 'student',
      studentIdea,
      ...(readyIdea && studentIdea.startsWith(readyIdea) ? { readyIdea } : {}), // 想法的开头是准备好的演法，后面才是孩子说的
      sourceText: cleanMultiline(raw.sourceText, 600),
      cast: normalizeCast(raw.cast, index),
    });
  }

  const targetTotal = toNumber(input.targetTotalSeconds);
  const task = {
    schema: FILM_JOB_SCHEMA,
    requestId: cleanLine(input.requestId, 96),
    sessionId: cleanLine(input.sessionId, 96),
    targetVersion: Math.max(1, toInt(input.targetVersion, 1)),
    baseJobId: input.baseJobId === null || input.baseJobId === undefined ? null : cleanLine(input.baseJobId, 96),
    voluntaryChangeNote:
      input.voluntaryChangeNote === null || input.voluntaryChangeNote === undefined
        ? null
        : cleanLine(input.voluntaryChangeNote, 200),
    targetTotalSeconds: clamp(Number.isFinite(targetTotal) && targetTotal > 0 ? targetTotal : 30, 3, 600),
    originalBook: normalizeOriginalBook(input.originalBook),
    segments,
  };

  if (input.change !== undefined && input.change !== null) {
    if (!isPlainObject(input.change)) {
      fail('这次想改的地方写得不太清楚，请重新打开这一页再试。', 'change');
    }
    const rawBase = input.baseScript;
    if (!isPlainObject(rawBase)) {
      fail('改一处的时候，需要带上上一版剧本，请重新打开这一页再试。', 'baseScript');
    }
    const baseScript = cloneJsonSafe(rawBase);
    if (
      !isPlainObject(baseScript) ||
      baseScript.schema !== FILM_SCRIPT_SCHEMA ||
      !Array.isArray(baseScript.segments) ||
      baseScript.segments.length === 0
    ) {
      fail('上一版剧本还不完整，暂时不能只改一处，请重新生成后再试。', 'baseScript');
    }
    const changeSegmentId = typeof input.change.segmentId === 'string' ? input.change.segmentId.trim() : '';
    if (!segmentIds.has(changeSegmentId)) {
      fail('想改的那一段不在这次的动画里，请重新选一下要改哪一段。', 'change');
    }
    if (!baseScript.segments.some((item) => isPlainObject(item) && item.segmentId === changeSegmentId)) {
      fail('上一版剧本里找不到想改的那一段，请重新打开这一页再试。', 'baseScript');
    }
    const noteText = typeof input.change.note === 'string' ? cleanLine(input.change.note, Infinity) : '';
    if (noteText.length < 1 || noteText.length > 200) {
      fail('请用一两句话告诉我们这一段想怎么改，最多 200 个字。', 'change');
    }
    task.change = { segmentId: changeSegmentId, note: noteText };
    task.baseScript = baseScript;
  }
  return task;
}

/* -------------------------------------------------------------------------- */
/* 3.5 剧本校验                                                               */
/* -------------------------------------------------------------------------- */

/** 导演小提示：写得不对就留空，不硬凑一句。 */
function sanitizeNote(raw) {
  const text = cleanLine(raw, Infinity);
  const safeText = text.slice(0, 40);
  const valid =
    text.length > 0 &&
    CHINESE_RE.test(safeText) &&
    !/[A-Za-z<>{}]/.test(text) &&
    !/https?:\/\/|www\.|https?:/i.test(text);
  return valid ? safeText : '';
}

/** 整理动作时间：排序、解决同一角色换地方动作的重叠、限制数量。 */
function enforceBeatOrderAndLimits(list, seconds, maxBeats = 10, castIds = []) {
  const everyone = Array.from(new Set(castIds));
  const sorted = list
    .map((beat, index) => ({ beat, order: Number.isFinite(beat._order) ? beat._order : index }))
    .sort((a, b) => a.beat.start - b.beat.start || a.order - b.order);
  const travelIntervals = new Map();
  const placed = [];
  for (const { beat, order } of sorted) {
    const info = ACTIONS[beat.action];
    if (!info) continue;
    let cleanBeat = beat;
    if (info.group === 'travel') {
      // “all”是场上每个角色的合集，它换地方时不能和任何具名角色的走位叠在一起。
      const movers = beat.actor === 'all' ? everyone : [beat.actor];
      const occupied = [];
      for (const actor of movers) {
        for (const interval of travelIntervals.get(actor) || []) occupied.push(interval);
      }
      let start = round2(beat.start);
      let guard = 0;
      while (guard < 30) {
        const hit = occupied.find(
          (interval) => start < round2(interval.end - 0.0001) && round2(start + beat.seconds) > round2(interval.start + 0.0001),
        );
        if (!hit) break;
        start = round2(hit.end);
        guard += 1;
      }
      if (start >= seconds - 0.0001) continue;
      const available = round2(seconds - start);
      if (available < 0.3) continue;
      const duration = round2(Math.min(beat.seconds, available));
      if (duration < 0.3) continue;
      cleanBeat = { ...beat, start, seconds: duration, _order: order };
      const interval = { start, end: round2(start + duration) };
      for (const actor of movers) {
        travelIntervals.set(actor, (travelIntervals.get(actor) || []).concat(interval));
      }
    } else {
      cleanBeat = { ...beat, start: round2(beat.start), seconds: round2(beat.seconds), _order: order };
    }
    placed.push(cleanBeat);
  }
  placed.sort((a, b) => a.start - b.start || a._order - b._order);
  return placed
    .slice(0, Math.max(0, maxBeats))
    .sort((a, b) => a.start - b.start || a._order - b._order)
    .map(({ _order, ...beat }) => beat);
}

function normalizeRawBeats(rawBeats, jobSegment, seconds, dropped = null) {
  if (!Array.isArray(rawBeats)) return [];
  const castById = new Map(jobSegment.cast.map((item) => [item.id, item]));
  const candidates = [];
  const limit = Math.min(rawBeats.length, 200);
  const countDropped = () => {
    if (dropped) dropped.count += 1;
  };
  for (let index = 0; index < limit; index += 1) {
    const raw = rawBeats[index];
    if (!isPlainObject(raw)) {
      countDropped();
      continue;
    }
    const actor = typeof raw.actor === 'string' ? raw.actor.trim() : '';
    if (actor !== 'all' && !castById.has(actor)) {
      countDropped();
      continue;
    }
    let action = coerceAction(raw.action);
    if (!action) {
      countDropped();
      continue;
    }
    // 一段里有活的角色时，「大家」就是他们；只有东西和地方时，按它们能做的来
    if (actor !== 'all' || !jobSegment.cast.some((item) => item.kind !== 'thing' && item.kind !== 'place')) {
      const kindInfo = castById.get(actor) ?? jobSegment.cast[0];
      action = resolveAction(kindInfo?.kind, action);
      if (!action) {
        countDropped();
        continue;
      }
    }
    const info = ACTIONS[action];
    let start = toNumber(raw.start);
    if (!Number.isFinite(start) || start < 0) start = 0;
    start = round2(start);
    if (start >= seconds - 0.0001) {
      countDropped();
      continue;
    }
    const available = round2(seconds - start);
    if (available < 0.3) {
      countDropped();
      continue;
    }
    let duration = toNumber(raw.seconds);
    if (!Number.isFinite(duration) || duration <= 0) duration = info.seconds;
    duration = round2(Math.min(duration, available));
    if (duration < 0.3) {
      countDropped();
      continue;
    }
    const beat = {
      actor,
      action,
      start,
      seconds: duration,
      times: clamp(toInt(raw.times, 1), 1, 6),
      amount: coerceAmount(raw.amount),
      pace: coercePace(raw.pace),
    };
    const say = coerceSay(raw.say);
    if (say) beat.say = say;
    if (info.group === 'travel' && typeof raw.to === 'string') {
      const to = raw.to.trim();
      if (TO_TARGETS.has(to) || castById.has(to)) beat.to = to;
    }
    if (action === 'enter' && typeof raw.from === 'string' && FROM_TARGETS.has(raw.from.trim())) {
      beat.from = raw.from.trim();
    }
    beat._order = index;
    candidates.push(beat);
  }
  return keepInSight(enforceBeatOrderAndLimits(candidates, seconds, 10, jobSegment.cast.map((item) => item.id)), jobSegment.cast);
}

function normalizeRawCamera(rawCamera, jobSegment, seconds, dropped = null) {
  if (!Array.isArray(rawCamera)) return [];
  const castIds = new Set(jobSegment.cast.map((item) => item.id));
  const list = [];
  const limit = Math.min(rawCamera.length, 60);
  const countDropped = () => {
    if (dropped) dropped.count += 1;
  };
  for (let index = 0; index < limit; index += 1) {
    const raw = rawCamera[index];
    if (!isPlainObject(raw)) {
      countDropped();
      continue;
    }
    const move = coerceCameraMove(raw.move);
    if (!move) {
      countDropped();
      continue;
    }
    let start = toNumber(raw.start);
    if (!Number.isFinite(start) || start < 0) start = 0;
    start = round2(start);
    if (start >= seconds - 0.0001) {
      countDropped();
      continue;
    }
    const available = round2(seconds - start);
    if (available < 0.3) {
      countDropped();
      continue;
    }
    let duration = toNumber(raw.seconds);
    if (!Number.isFinite(duration) || duration <= 0) duration = available;
    duration = round2(Math.min(duration, available));
    if (duration < 0.3) {
      countDropped();
      continue;
    }
    const cue = { move };
    if (typeof raw.target === 'string' && (raw.target === 'all' || castIds.has(raw.target.trim()))) {
      cue.target = raw.target.trim();
    }
    cue.start = start;
    cue.seconds = duration;
    cue.amount = typeof raw.amount === 'string' && AMOUNTS.has(raw.amount) ? raw.amount : 'medium';
    cue._order = index;
    list.push(cue);
  }
  return list
    .sort((a, b) => a.start - b.start || a._order - b._order)
    .slice(0, 2)
    .map(({ _order, ...cue }) => cue);
}

function normalizeRawEffects(rawEffects, jobSegment, seconds, dropped = null) {
  if (!Array.isArray(rawEffects)) return [];
  const castIds = new Set(jobSegment.cast.map((item) => item.id));
  const list = [];
  const limit = Math.min(rawEffects.length, 80);
  const countDropped = () => {
    if (dropped) dropped.count += 1;
  };
  for (let index = 0; index < limit; index += 1) {
    const raw = rawEffects[index];
    if (!isPlainObject(raw)) {
      countDropped();
      continue;
    }
    const type = coerceEffectType(raw.type);
    if (!type) {
      countDropped();
      continue;
    }
    let start = toNumber(raw.start);
    if (!Number.isFinite(start) || start < 0) start = 0;
    start = round2(start);
    if (start >= seconds - 0.0001) {
      countDropped();
      continue;
    }
    const available = round2(seconds - start);
    if (available < 0.3) {
      countDropped();
      continue;
    }
    let duration = toNumber(raw.seconds);
    if (!Number.isFinite(duration) || duration <= 0) duration = 1.5;
    duration = round2(Math.min(duration, available));
    if (duration < 0.3) {
      countDropped();
      continue;
    }
    const effect = { type, start, seconds: duration };
    if (typeof raw.at === 'string' && (raw.at === 'all' || castIds.has(raw.at.trim()))) {
      effect.at = raw.at.trim();
    }
    effect._order = index;
    list.push(effect);
  }
  return list
    .sort((a, b) => a.start - b.start || a._order - b._order)
    .slice(0, 3)
    .map(({ _order, ...effect }) => effect);
}

/** 「推着轮椅往前冲」「踩着滑板」是滑过去，不是在地上打滚；故事里、孩子的话里真说了滚、翻，才翻 */
const WHEELED = /轮椅|滑板|轮滑|旱冰|[滑溜]冰|滑雪|滑梯|骑/;
const TUMBLES = /滚|翻|[跟筋斤][头斗]/;
function keepUpright(beats, { sourceText, studentIdea, cast }, note) {
  const words = [sourceText, studentIdea, note].map((text) => text ?? '').join('\n');
  if (!WHEELED.test(words) || TUMBLES.test(words)) return;
  const living = new Set(cast.filter((item) => item.kind === 'character').map((item) => item.id));
  for (const beat of beats) if (beat.action === 'roll' && (beat.actor === 'all' || living.has(beat.actor))) beat.action = 'slide';
}

function normalizeRawScriptSegment(rawSeg, jobSegment, job, issues = []) {
  if (!isPlainObject(rawSeg)) return null;
  const isChange = Boolean(job.change && job.change.segmentId === jobSegment.segmentId);
  let seconds = jobSegment.approxSec;
  if (isChange) {
    const rawSeconds = toNumber(rawSeg.seconds);
    if (Number.isFinite(rawSeconds)) seconds = round2(clamp(rawSeconds, 3, 10));
  }
  const dropped = { count: 0 };
  const beats = normalizeRawBeats(rawSeg.beats, jobSegment, seconds, dropped);
  if (beats.length === 0) return null;
  keepUpright(beats, jobSegment, isChange ? job.change.note : '');
  const camera = normalizeRawCamera(rawSeg.camera, jobSegment, seconds, dropped);
  const effects = normalizeRawEffects(rawSeg.effects, jobSegment, seconds, dropped);
  let transition = coerceTransition(rawSeg.transition);
  if (jobSegment.order === 1) transition = 'curtain';
  if (!transition) transition = 'fade';
  const mood = coerceMood(rawSeg.mood) || 'sunny';
  const segment = {
    segmentId: jobSegment.segmentId,
    order: jobSegment.order,
    seconds,
    by: 'ai',
    mood,
    transition,
    beats,
    camera,
    effects,
  };
  segment.note = sanitizeNote(rawSeg.note);
  if (dropped.count > 0) {
    issues.push(`第 ${jobSegment.order} 段有 ${dropped.count} 个动作、镜头或效果没按规则写，已经跳过。`);
  }
  return segment;
}

function scriptByValue(segments) {
  if (!Array.isArray(segments) || segments.length === 0) return 'local';
  const aiCount = segments.filter((item) => item && item.by === 'ai').length;
  if (aiCount === segments.length) return 'ai';
  if (aiCount === 0) return 'local';
  return 'mixed';
}

function scriptTotal(segments) {
  return round2((Array.isArray(segments) ? segments : []).reduce((sum, item) => sum + (Number(item && item.seconds) || 0), 0));
}

/**
 * 校验模型给（或本地生成）的剧本。
 * @param {unknown} raw 模型返回的对象
 * @param {object} job 任务（内部会先校验）
 * @param {{ fillMissing?: boolean }} [options]
 */
export function normalizeFilmScript(raw, job, options = {}) {
  const issues = [];
  let safeJob;
  try {
    safeJob = normalizeFilmJob(job);
  } catch (error) {
    const message =
      error && error.name === 'PromptInputError'
        ? error.message
        : '动画任务不完整，暂时无法整理剧本。';
    return { ok: false, script: null, issues: [message] };
  }
  const fillMissing = !(options && options.fillMissing === false);
  let rawSegments = null;
  if (isPlainObject(raw)) {
    if (Array.isArray(raw.segments)) rawSegments = raw.segments;
    else issues.push('模型没有给出剧本的段落列表。');
  } else {
    issues.push('模型没有给出剧本内容。');
  }
  const rawById = new Map();
  if (rawSegments) {
    const jobIds = new Set(safeJob.segments.map((item) => item.segmentId));
    const limit = Math.min(rawSegments.length, 500);
    for (let index = 0; index < limit; index += 1) {
      const item = rawSegments[index];
      if (!isPlainObject(item)) continue;
      const sid = typeof item.segmentId === 'string' ? item.segmentId.trim() : '';
      if (!jobIds.has(sid)) continue;
      if (!rawById.has(sid)) rawById.set(sid, item);
    }
  }
  const out = [];
  let accepted = 0;
  for (const jobSegment of safeJob.segments) {
    const { order } = jobSegment;
    const rawSeg = rawById.get(jobSegment.segmentId);
    let built = null;
    if (rawSeg) {
      built = normalizeRawScriptSegment(rawSeg, jobSegment, safeJob, issues);
      if (built) {
        accepted += 1;
        out.push(built);
        continue;
      }
      issues.push(`第 ${order} 段的内容没有整理出可用的动作，已用固定办法补上。`);
    } else if (rawSegments) {
      issues.push(`少了第 ${order} 段，已用固定办法补上。`);
    }
    if (fillMissing) {
      out.push(
        directSegment(jobSegment, {
          seconds: jobSegment.approxSec,
          order,
          transition: order === 1 ? 'curtain' : 'fade',
        }),
      );
    }
  }
  const segments = out.slice().sort((a, b) => a.order - b.order);
  const script = {
    schema: FILM_SCRIPT_SCHEMA,
    version: Math.max(1, toInt(safeJob.targetVersion, 1)),
    by: fillMissing ? scriptByValue(segments) : accepted > 0 ? 'ai' : 'local',
    totalSeconds: scriptTotal(segments),
    segments,
  };
  return { ok: Boolean(rawSegments) && accepted > 0, script, issues };
}

/* -------------------------------------------------------------------------- */
/* 3.6 只改一处                                                               */
/* -------------------------------------------------------------------------- */

/**
 * 把新的一段合回上一版剧本；其他段保持逐字相同，版本号加 1。
 * 永远返回新对象，不修改传入的 baseScript 或 segment。
 */
export function mergeRevisedSegment(baseScript, segment) {
  const clonedBase = cloneJsonSafe(baseScript);
  if (
    !isPlainObject(clonedBase) ||
    clonedBase.schema !== FILM_SCRIPT_SCHEMA ||
    !Array.isArray(clonedBase.segments)
  ) {
    return { schema: FILM_SCRIPT_SCHEMA, version: 1, by: 'local', totalSeconds: 0, segments: [] };
  }
  if (!isPlainObject(segment) || typeof segment.segmentId !== 'string') {
    return clonedBase;
  }
  const targetId = segment.segmentId;
  if (!clonedBase.segments.some((item) => isPlainObject(item) && item.segmentId === targetId)) {
    return clonedBase;
  }
  const replacement = cloneJsonSafe(segment);
  if (!isPlainObject(replacement)) return clonedBase;
  replacement.segmentId = targetId;
  const previous = clonedBase.segments.find((item) => isPlainObject(item) && item.segmentId === targetId);
  if (previous && Number.isFinite(previous.order)) replacement.order = previous.order;
  const segments = clonedBase.segments.map((item) =>
    isPlainObject(item) && item.segmentId === targetId ? replacement : item,
  );
  return {
    schema: FILM_SCRIPT_SCHEMA,
    version: Math.max(1, toInt(clonedBase.version, 1)) + 1,
    by: scriptByValue(segments),
    totalSeconds: scriptTotal(segments),
    segments,
  };
}

/**
 * 没有 AI 时把整份任务排成完整剧本，by 固定为 local。
 */
export function directLocally(job) {
  const safeJob = normalizeFilmJob(job);
  const segments = safeJob.segments.map((item, index) =>
    directSegment(item, {
      seconds: item.approxSec,
      order: index + 1,
      segmentId: item.segmentId,
      transition: index === 0 ? 'curtain' : 'fade',
    }),
  );
  return {
    schema: FILM_SCRIPT_SCHEMA,
    version: Math.max(1, toInt(safeJob.targetVersion, 1)),
    by: 'local',
    totalSeconds: scriptTotal(segments),
    segments,
  };
}

/* -------------------------------------------------------------------------- */
/* 儿童能懂的一行话                                                           */
/* -------------------------------------------------------------------------- */

function actorLabel(actor, segment) {
  if (actor === 'all' || !actor) return '大家';
  const cast = segment && Array.isArray(segment.cast) ? segment.cast : [];
  const found = cast.find((item) => item && item.id === actor);
  if (found && found.name) return cleanLine(found.name, 16);
  return '主角';
}

const TRAVEL_VERBS = {
  walk: '走到',
  run: '跑到',
  hop: '蹦到',
  drive: '开到',
  fly: '飞到',
  slide: '滑到',
  roll: '滚到',
  swim: '游到',
};
const TRAVEL_PLAIN = {
  walk: '往前走',
  run: '跑了起来',
  hop: '蹦了起来',
  drive: '开了起来',
  fly: '飞了起来',
  slide: '滑了起来',
  roll: '滚了起来',
  swim: '游来游去',
  enter: '进场了',
  exit: '离开了',
};

const ACTION_PHRASES_FOR_DESCRIBE = {
  jump: (name, beat) => (beat.times > 1 ? `${name}跳 ${beat.times} 下` : `${name}跳一下`),
  spin: (name, beat) => (beat.times > 1 ? `${name}转 ${beat.times} 圈` : `${name}转圈`),
  sway: (name) => `${name}摇晃`,
  shake: (name) => `${name}发抖`,
  nod: (name) => `${name}点头`,
  refuse: (name) => `${name}摇头`,
  wave: (name) => `${name}挥手`,
  look: (name) => `${name}张望`,
  lean: (name) => `${name}凑近`,
  bounce: (name, beat) => (beat.times > 1 ? `${name}连蹦 ${beat.times} 下` : `${name}连着蹦`),
  dance: (name) => `${name}跳舞`,
  talk: (name) => `${name}说话`,
  sit: (name) => `${name}坐下`,
  float: (name) => `${name}飘浮`,
  flap: (name) => `${name}扑扑翅膀`,
  stretch: (name) => `${name}伸懒腰`,
  eat: (name) => `${name}吃东西`,
  blow: (name) => `${name}吹气`,
  sneeze: (name) => `${name}打喷嚏`,
  laugh: (name) => `${name}哈哈笑`,
  sad: (name) => `${name}垂头丧气`,
  startle: (name) => `${name}吓了一跳`,
  cheer: (name) => `${name}欢呼`,
  sleep: (name) => `${name}睡着了`,
  hold: (name) => `${name}停住`,
  fall: (name) => `${name}摔倒了`,
  grow: (name) => `${name}变大`,
  shrink: (name) => `${name}变小`,
  appear: (name) => `${name}出现了`,
  vanish: (name) => `${name}消失了`,
  glow: (name) => `${name}发光`,
  melt: (name) => `${name}融化了`,
  gray: (name) => `${name}褪成灰色`,
  color: (name) => `${name}变回彩色`,
};

const BEAT_AMOUNT_WORDS = {
  jump: { big: '高高', small: '轻轻' },
  bounce: { big: '高高', small: '轻轻' },
  sneeze: { big: '大声', small: '小声' },
  talk: { big: '大声', small: '小声' },
  laugh: { big: '大声', small: '小声' },
  cheer: { big: '大声', small: '小声' },
  blow: { big: '用力', small: '轻轻' },
  spin: { big: '用力', small: '轻轻' },
  sway: { big: '大大地', small: '轻轻' },
  shake: { big: '使劲', small: '轻轻' },
  stretch: { big: '大大地', small: '轻轻' },
  look: { big: '仔细', small: '偷偷' },
  wave: { big: '用力', small: '轻轻' },
  eat: { big: '大口', small: '小口' },
  grow: { big: '一下子', small: '一点点' },
  shrink: { big: '一下子', small: '一点点' },
  hold: { big: '', small: '' },
};

function beatAmountWord(action, amount) {
  if (amount !== 'big' && amount !== 'small') return '';
  const words = BEAT_AMOUNT_WORDS[action] || { big: '用力', small: '轻轻' };
  return words[amount];
}

/** 说出口的话（「对不起」「等等我」），不是动作（「许愿」「肚子咕咕叫」） */
const SPOKEN = /^(?:对不起|没关系|没事|谢谢|多谢|你好|您好|大家好|再见|拜拜|早安|晚安|早上好|晚上好|加油|不客气|不要紧|别怕|别担心|别哭|不怕|救命|等等|生日快乐|新年快乐|真棒|太好了|太棒了|好的|好呀)|^[我你您咱]|[吧吗呀]$/;

/**
 * 一句话描述一个动作，像剧本台词一样带上去处、次数、幅度和快慢；有孩子的原词就照写原词。
 * 例如「橘橘慢慢开到蓝蓝身边」「嘟嘟高高跳 3 下」「大家一起欢呼」「小熊抱住小兔」。
 */
export function describeBeat(beat, segment) {
  if (!isPlainObject(beat)) return '有个小动作';
  const name = actorLabel(beat.actor, segment);
  const action = typeof beat.action === 'string' ? beat.action : '';
  const info = ACTIONS[action];
  if (!info) return `${name}动了一下`;
  const slow = beat.pace === 'slow';
  const fast = beat.pace === 'fast';
  const paceWord = action === 'hold' ? '' : slow ? '慢慢' : fast ? '飞快地' : '';
  const subject = beat.actor === 'all' ? '大家一起' : name;
  const times = Number.isInteger(beat.times) && beat.times > 1 ? beat.times : 1;
  if (action === 'talk' && SPOKEN.test(beat.say ?? '')) return `${subject}${paceWord}${beatAmountWord(action, beat.amount)}说「${beat.say}」`;
  // 说清了去哪里的，还是写「走到大树身边」，去处比原词要紧
  if (beat.say && (info.group !== 'travel' || !beat.to || ['back', 'up', 'down'].includes(beat.to) || beat.say.includes(actorLabel(beat.to, segment)))) return `${subject}${paceWord}${beat.say}${times > 1 && !/[一两二三四五六\d][下次圈声]/.test(beat.say) ? ` ${times} 次` : ''}`;
  if (info.group === 'travel') {
    const hasPlace = typeof beat.to === 'string' && Object.hasOwn(PLACES, beat.to);
    const toText = hasPlace ? PLACES[beat.to].label : null;
    const side = (place) => (typeof place === 'string' && Object.hasOwn(PLACES, place) ? `从${PLACES[place].label.replace('画面外', '')}` : ''); // 「右边画面外」只留「右边」
    const toName = typeof beat.to === 'string' && !hasPlace ? actorLabel(beat.to, segment) : null;
    let text;
    if (action === 'exit') {
      text = `${subject}${paceWord}${side(beat.to)}离开了画面`;
    } else if (action === 'enter') {
      const from = side(beat.from);
      text = `${subject}${paceWord}${from}进场${from ? '' : '了'}`;
    } else {
      const verb = TRAVEL_VERBS[action] || '走到';
      if (beat.to === 'back') text = `${subject}${paceWord}${action === 'drive' ? '往后倒' : '往后退'}`;
      else if (hasPlace && beat.to.startsWith('out-')) text = `${subject}${paceWord}${side(beat.to)}${verb.replace('到', '出')}画面`;
      else if (toText) text = `${subject}${paceWord}${verb}${toText}`;
      else if (toName && beat.to !== beat.actor) text = `${subject}${paceWord}${verb}${toName}身边`;
      else text = `${subject}${paceWord}${TRAVEL_PLAIN[action] || '动了动'}`;
    }
    return text.slice(0, 80);
  }
  const make = ACTION_PHRASES_FOR_DESCRIBE[action];
  const raw = make ? make(name, beat) : `${name}${info.label}`;
  const verbText = raw.startsWith(name) ? raw.slice(name.length) : raw;
  const repeat = times > 1 && action !== 'jump' && action !== 'spin' && action !== 'bounce' ? ` ${times} 次` : '';
  const text = `${subject}${paceWord}${beatAmountWord(action, beat.amount)}${verbText}${repeat}`;
  return text.slice(0, 80);
}

/** 一句话描述一个镜头，例如「镜头慢慢推近橘橘」。 */
export function describeCamera(cue, segment) {
  if (!isPlainObject(cue)) return '镜头看过去';
  const move = typeof cue.move === 'string' ? cue.move : '';
  const who = cue.target ? actorLabel(cue.target, segment) : '';
  const total = Number(segment && (segment.seconds ?? segment.approxSec)) || 0;
  const slow = cue.pace === 'slow' || (total > 0 && Number(cue.seconds) >= total * 0.75);
  const slowWord = slow ? '慢慢' : '';
  if (move === 'push') return cue.amount === 'big' && who ? `镜头${slowWord}推到${who}跟前` : `镜头${slowWord}推近${who}`;
  if (move === 'pull') return `镜头${slowWord}拉远${who ? `，看清${who}` : ''}`;
  if (move === 'follow') return `镜头跟着${who || '大家'}`;
  if (move === 'shake') return '镜头震一下';
  if (move === 'still') return '镜头停住不动';
  if (move === 'left') return '镜头向左移';
  if (move === 'right') return '镜头向右移';
  if (move === 'up') return '镜头向上移';
  if (move === 'down') return '镜头向下移';
  return '镜头看过去';
}

const EFFECT_SENTENCES = {
  sparkle: '闪闪发光',
  stars: '星星闪呀闪',
  hearts: '冒出爱心',
  petals: '飘下花瓣',
  leaves: '飘下落叶',
  snow: '下起雪花',
  rain: '下起小雨',
  wind: '刮起大风',
  dust: '扬起灰尘',
  fire: '冒出火苗',
  rainbow: '出现一道彩虹',
  steam: '冒出热气',
  notes: '飘出音符',
  confetti: '彩纸飘起来',
  bubbles: '冒出泡泡',
  light: '亮起一片光',
  zzz: '呼呼睡着了',
  surprise: '惊喜地瞪大眼',
  drops: '滴下水珠',
  fireflies: '萤火虫飞呀飞',
  fireworks: '放起烟花',
  lightning: '划过一道闪电',
};

/** 一句话描述一个效果，例如「刮起大风」。 */
export function describeEffect(effect, segment) {
  if (!isPlainObject(effect)) return '画面热闹起来';
  const sentence = EFFECT_SENTENCES[effect.type] || '画面热闹起来';
  if (effect.at && effect.at !== 'all') return `${actorLabel(effect.at, segment)}那边${sentence}`;
  return sentence;
}

/**
 * 原文里哪几个字写着台上正演的动作：[从第几个字, 到第几个字, 哪一件事]，空白不算字。字幕装不下整段原文时，照它挑句子。
 * 「纸飞机」的「飞」、角色名字里的「跳跳」不算。
 */
export function actedSpots(text, beats, names = []) {
  const story = String(text ?? '').replace(/\s+/g, '');
  const bare = [...names, ...NOT_ACTIONS].filter(Boolean).sort((a, b) => b.length - a.length).reduce((left, word) => left.replaceAll(word, ' '.repeat(word.length)), story);
  const what = (action) => familyOf(action)[0];
  const own = beats.filter((beat) => !beat.extra);
  const acted = new Set(own.map(({ action }) => what(action)));
  return [
    ...scanActionMatches(maskActionNoise(bare)).filter(({ action }) => acted.has(what(action))).map(({ phrase, action, index }) => [index, index + phrase.length, what(action)]),
    ...own.filter(({ say }) => say && story.includes(say)).map(({ say, action }) => [story.indexOf(say), story.indexOf(say) + say.length, what(action)]),
  ];
}

/** 说到哪些字，是在说这个效果 */
const SIGNS = {
  rainbow: /彩虹/g,
  rain: /雨(?!伞|衣|鞋|靴)/g,
  snow: /雪(?!人|橇|糕|球)/g,
  wind: /风(?!筝|车|铃|扇|景)/g,
  light: /光(?!着|头|脚|滑)|亮/g,
  lightning: /闪电|雷/g,
  fireflies: /萤火虫/g,
  stars: /星星|星光|繁星|流星/g,
  fire: /篝火|烛火|蜡烛|火[堆苗把焰光]/g,
  fireworks: /烟花|烟火|焰火/g,
  petals: /花瓣/g,
  leaves: /落叶|树叶/g,
  notes: /歌|唱|曲|音乐|[钢提口竖]琴|[敲响]铃/g,
};
/** 这些字全写在后一页是 2，全写在前一页是 1，两页都有、都没有是 0 */
const pageOf = (places, from) => (places.length > 0 && places.every((at) => at >= from) ? 2 : places.length > 0 && places.every((at) => at < from) ? 1 : 0);
/** 名字里的字不算：有人就叫「小雨」「亮亮」，不是那一页下了雨、亮了灯 */
const unnamed = (story, cast) => cast.filter(({ name, kind }) => name && kind !== 'thing' && kind !== 'place').reduce((left, { name }) => left.replaceAll(name, '〇'.repeat(name.length)), story);
const effectPage = (story, type, from, cast) => (SIGNS[type] ? pageOf(Array.from(unnamed(story, cast).matchAll(SIGNS[type]), ({ index }) => index), from) : 0);

/** 小蓝给旁边的人配的小反应（轻轻地看一眼、晃一晃），电脑补的动作：不能证明他就在那儿 */
const isAside = ({ amount, extra, to, say }) => Boolean(extra) || (amount === 'small' && !to && !say);

/**
 * 两页不在一处的一段：谁只在前几页（first），谁只在后几页（last）。who：前几页、后几页的画里各有谁。
 * 一页里说「他们」、画里却不到两个人，是没画全，就谁也不算。
 * same：还在原处，只是换了时辰。两页各画了一个人的，多半是特写，两个都在；那一页的字里提到了他，也当他在。
 */
export function halvesOf(text, from, { who, same = false } = {}, cast = []) {
  const story = String(text ?? '').replace(/\s+/g, '');
  const drawn = who?.[0].length > 0 && who[1].length > 0 && !(same && !who[0].some((id) => who[1].includes(id)));
  const [early, late] = drawn ? who : [[], []];
  const partial = (half, seen) => seen.length < 2 && /[他她它咱我]们|大家|[俩仨]|两[个只]?人/.test(half);
  const told = (half, id) => same && cast.some((actor) => actor.id === id && [actor.name, ...(actor.aliases ?? [])].some((word) => word && half.includes(word)));
  const only = (seen, others, half) => (partial(half, others) ? [] : seen.filter((id) => !others.includes(id) && !told(half, id)));
  return { first: only(early, late, story.slice(from)), last: only(late, early, story.slice(0, from)) };
}

/**
 * 一段里两页在不同的地方：演到第几秒，该换成后一页的景。只有后一页才写到的动作、效果一开始，就换；听不出来，按两页的字数分。
 * from：后一页从第几个字开始，空白不算字。who：前几页、后几页的画里各有谁，只在后几页的一动，就已经是后一处了。
 * first：只在前半段的人（halvesOf），等他们演完了再换。前后两页各留够说一句话的工夫
 */
export function turnOf(text, from, { beats, effects = [], seconds }, cast = [], who = [[], []], first = []) {
  const story = String(text ?? '').replace(/\s+/g, '');
  const spots = actedSpots(story, beats, cast.map(({ name }) => name));
  const timed = [
    ...beats.filter((beat) => !beat.extra).map(({ start, action }) => ({ start, page: pageOf(spots.filter(([, , acted]) => acted === familyOf(action)[0]).map(([at]) => at), from) })),
    ...effects.map(({ start, type }) => ({ start, page: effectPage(story, type, from, cast) })),
  ];
  const room = Math.min(seconds / 2, Math.max(2, seconds * 0.35));
  const own = beats.filter((beat) => !isAside(beat) && first.includes(beat.actor)).map(({ start }) => ({ start, page: 1 })).filter(({ start }) => start + 0.6 <= seconds - room);
  const early = Math.max(0, ...[...timed, ...own].filter(({ page }) => page === 1).map(({ start }) => start + 0.6));
  const late = Math.min(...timed.filter(({ page, start }) => page === 2 && start >= early).map(({ start }) => start - 0.1));
  const share = (seconds * from) / Math.max(1, story.length);
  const latest = Math.min(...beats.filter((beat) => !isAside(beat) && who[1].includes(beat.actor) && !who[0].includes(beat.actor)).map(({ start }) => start - 0.1));
  return round2(clamp(Math.min(latest, Number.isFinite(late) ? late : Math.max(share, early)), room, seconds - room));
}

/**
 * 换景的时候，效果和人也跟着换。后一页才写到的雨、彩虹，换了景再来；只在前一页写到的，换景就停。
 * 只在前几页的没跟来（gone），只在后几页的换了景才露面（came），谁算只在一处看 halvesOf。
 * 剧本里那时候还让他演的，就是在；只是配给他的一个小反应，就挪到他在的那半段里去演，挪不下就不演了（beats）。
 * what：台上的东西，哪几样只该在换景以前、哪几样只该在换景以后（starry-puppets.js 的 scene 挑好的）。
 */
export function turnOver(text, from, turnAt, { beats, effects = [], seconds }, { who, same = false, what } = {}, cast = []) {
  const story = String(text ?? '').replace(/\s+/g, '');
  const moved = effects.flatMap((effect) => {
    const page = effectPage(story, effect.type, from, cast);
    const end = effect.start + effect.seconds;
    const start = page === 2 ? Math.max(effect.start, turnAt) : effect.start;
    const allAlong = /^(?:rain|snow|wind|leaves|petals|fireflies)$/.test(effect.type) && end >= seconds - 0.3; // 从头下到尾的雪、一直飞着的萤火虫，是有意的，不停
    const stop = Math.min(seconds, page === 1 && !allAlong ? Math.min(end, turnAt) : Math.max(end, start + 1));
    return stop - start >= 0.4 ? [{ ...effect, start: round2(start), seconds: round2(stop - start) }] : [];
  });
  const { first, last } = halvesOf(text, from, { who, same }, cast);
  const people = same ? [] : [...first, ...last]; // 还在原处的，看一眼、晃一晃也算在场：天黑了，邮筒还立在那儿
  const stray = (beat) => people.includes(beat.actor) && isAside(beat);
  const busy = (id, when) => beats.some((beat) => ((beat.actor === id && !stray(beat)) || (beat.to === id && !(beat.action in TRAVEL_PLAIN))) && when(beat.start)) || effects.some(({ at, start }) => at === id && when(start));
  const gone = [...first, ...(what?.[0] ?? [])].filter((id) => !busy(id, (start) => start >= turnAt));
  const came = [...last, ...(what?.[1] ?? [])].filter((id) => !busy(id, (start) => start < turnAt - 0.4));
  const fits = (beat, start) => start >= 0.3 && start + beat.seconds <= seconds && !beats.some((other) => other !== beat && (other.actor === beat.actor || other.actor === 'all') && other.start < start + beat.seconds && start < other.start + other.seconds);
  const staged = beats.flatMap((beat) => {
    const start = !stray(beat) ? beat.start : gone.includes(beat.actor) && beat.start >= turnAt ? round2(turnAt - beat.seconds - 0.2) : came.includes(beat.actor) && beat.start < turnAt - 0.4 ? round2(turnAt + 0.4) : beat.start;
    return start === beat.start ? [beat] : fits(beat, start) ? [{ ...beat, start }] : [];
  });
  return { effects: moved, ...(gone.length ? { gone } : {}), ...(came.length ? { came } : {}), ...(staged.length < beats.length || staged.some((beat, i) => beat !== beats[i]) ? { beats: staged } : {}) };
}

/** 原文里写着台上正演的动作的那些词，加上剧本里照原文写的说法 */
export function actedWords(text, beats) {
  const story = String(text ?? '').replace(/\s+/g, '');
  return [...new Set([...actedSpots(story, beats).map(([from, to]) => story.slice(from, to)), ...beats.flatMap(({ say }) => (say ? [say] : []))])];
}

/**
 * 按开始时间排好这一段要演的每一行：动作、镜头、效果。
 * @returns {{ start: number, end: number, kind: 'beat'|'camera'|'effect', actor: string, text: string }[]}
 */
export function scriptLines(scriptSegment, segment) {
  const seg = isPlainObject(scriptSegment) ? scriptSegment : {};
  const context = isPlainObject(segment) ? segment : {};
  const lines = [];
  const beats = Array.isArray(seg.beats) ? seg.beats : [];
  const camera = Array.isArray(seg.camera) ? seg.camera : [];
  const effects = Array.isArray(seg.effects) ? seg.effects : [];
  const push = (kind, index, item, text) => {
    const start = round2(Number(item && item.start) || 0);
    const duration = Math.max(0, Number(item && item.seconds) || 0);
    lines.push({
      start,
      end: round2(start + duration),
      kind,
      actor: item && typeof item.actor === 'string' ? item.actor : '',
      text,
      ...(item && item.extra ? { extra: true } : {}),
      _kindOrder: kind === 'beat' ? 0 : kind === 'camera' ? 1 : 2,
      _index: index,
    });
  };
  beats.forEach((beat, index) => {
    const item = { ...beat };
    if (typeof item.actor !== 'string') item.actor = 'all';
    push('beat', index, item, describeBeat(item, context));
  });
  camera.forEach((cue, index) => {
    const actor = typeof cue.target === 'string' ? cue.target : 'all';
    push('camera', index, { ...cue, actor }, describeCamera(cue, context));
  });
  effects.forEach((effect, index) => {
    const actor = typeof effect.at === 'string' ? effect.at : 'all';
    push('effect', index, { ...effect, actor }, describeEffect(effect, context));
  });
  lines.sort((a, b) => a.start - b.start || a._kindOrder - b._kindOrder || a._index - b._index);
  return lines.map(({ _kindOrder, _index, ...line }) => line);
}

/* -------------------------------------------------------------------------- */
/* 把学生自己的绘本分成 5 段                                                   */
/* -------------------------------------------------------------------------- */

function countActionWords(text) {
  // 先遮住“开开心心/高高兴兴”这类气氛词，别把“开心”里的“开”当成开车动作。
  return scanActionMatches(maskActionNoise(String(text ?? ''))).length;
}

function allocateFiveSeconds(weights) {
  const totalWeight = weights.reduce((sum, weight) => sum + Math.max(1, weight), 0);
  const ideal = weights.map((weight) => (30 * Math.max(1, weight)) / totalWeight);
  const seconds = [4, 4, 4, 4, 4];
  let remaining = 10;
  while (remaining > 0) {
    let bestIndex = -1;
    let bestDeficit = -Infinity;
    for (let index = 0; index < 5; index += 1) {
      if (seconds[index] >= 8) continue;
      const deficit = ideal[index] - seconds[index];
      if (deficit > bestDeficit + 1e-9) {
        bestDeficit = deficit;
        bestIndex = index;
      }
    }
    if (bestIndex === -1) break;
    seconds[bestIndex] += 1;
    remaining -= 1;
  }
  // 极端权重下仍保证各段 4～8 秒且合计 30 秒。
  let guard = 0;
  while (remaining > 0 && guard < 100) {
    guard += 1;
    const index = seconds.findIndex((value) => value < 8);
    if (index === -1) break;
    seconds[index] += 1;
    remaining -= 1;
  }
  return seconds;
}

/**
 * 把学生自己的绘本页按顺序分成 min(5, 页数) 段。不修改 pages。
 * @param {{ pageNumber?: number, sceneTitle?: string, text?: string, visualDescription?: string }[]} pages
 */
export function splitBookIntoSegments(pages, options = {}) {
  void options;
  if (!Array.isArray(pages) || pages.length < 1 || pages.length > 20) {
    fail('自己的绘本要有 1 到 20 页，请检查后再试。', 'pages');
  }
  const normalizedPages = pages.map((page, index) => {
    if (!isPlainObject(page)) {
      fail(`第 ${index + 1} 页的内容写得不对，请检查后再试。`, 'pages');
    }
    const num = toNumber(page.pageNumber);
    if (!Number.isInteger(num) || num < 1) {
      fail(`第 ${index + 1} 页的页码写得不对，请检查后再试。`, 'pages');
    }
    const pageNumber = num;
    return {
      pageNumber,
      sceneTitle: cleanLine(page.sceneTitle, 40),
      text: cleanMultiline(page.text, Infinity),
      visualDescription: cleanMultiline(page.visualDescription, Infinity),
    };
  });
  const pageNumbers = normalizedPages.map((page) => page.pageNumber);
  const sortedNumbers = pageNumbers.slice().sort((a, b) => a - b);
  for (let index = 0; index < sortedNumbers.length; index += 1) {
    if (index > 0 && sortedNumbers[index] === sortedNumbers[index - 1]) {
      fail('这本绘本里有重复的页码，请检查后再试。', 'pages');
    }
    if (sortedNumbers[index] !== index + 1) {
      fail('这本绘本的页码不连续，请检查后再试。', 'pages');
    }
  }
  normalizedPages.sort((a, b) => a.pageNumber - b.pageNumber);

  const count = normalizedPages.length;
  const segmentCount = Math.min(5, count);
  const baseSize = Math.floor(count / segmentCount);
  const extra = count % segmentCount;
  const groups = [];
  let cursor = 0;
  for (let index = 0; index < segmentCount; index += 1) {
    const size = baseSize + (index < extra ? 1 : 0);
    groups.push(normalizedPages.slice(cursor, cursor + size));
    cursor += size;
  }

  const weights = groups.map((group) =>
    Math.max(1, group.reduce((sum, page) => sum + page.text.length, 0)),
  );
  let approxList;
  if (segmentCount === 5) {
    approxList = allocateFiveSeconds(weights);
  } else {
    const maxWeight = Math.max(1, ...weights);
    approxList = weights.map((weight) =>
      clamp(5 + Math.round((3 * weight) / maxWeight), 5, 8),
    );
  }

  return groups.map((group, index) => {
    let hero = group[0];
    let heroCount = -1;
    for (const page of group) {
      const actionCount = countActionWords(page.text);
      if (actionCount > heroCount) {
        heroCount = actionCount;
        hero = page;
      }
    }
    const fallbackTitle = cleanLine(hero.text, 8);
    const title = cleanLine(hero.sceneTitle, 40) || fallbackTitle || `第${index + 1}段`;
    const sourceText = group
      .map((page) => page.text)
      .filter((text) => text.length > 0)
      .join('\n')
      .slice(0, 600);
    return {
      order: index + 1,
      segmentId: `seg${index + 1}`,
      title,
      pageNumbers: group.map((page) => page.pageNumber),
      heroPage: hero.pageNumber,
      approxSec: approxList[index],
      sourceText,
    };
  });
}

