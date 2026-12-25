/**
 * 只改一处：在上一版剧本上只动孩子点到的地方，没点到的一行都不动。
 *
 * 一句话切成几小句，每一小句先看它是哪一类要求（换掉、去掉、停顿、早晚、镜头、快慢、幅度、次数、换场、气氛），
 * 都不是才当成加动作。一句都没听懂时原样返回，调用方据此告诉孩子没听懂。
 */
import { ACTIONS, clamp, cloneJsonSafe, familyOf, goesOff, keepInSight, resolveAction, round2 } from './film-vocabulary.mjs';
import { HANGING, SENTENCE_END, addTail, castOf, hear, timeCamera } from './film-director.mjs';

const PAUSE = 0.8;
const GAP = 0.15;

const NOT = /不要|别(?!人|的)|不用|不许|不让|不想(?:要|让|看)?|不喜欢|去掉|删掉|删去|拿掉|取消/;
const FREEZE = /(?:不要|别)(?:让|叫)?[^，。]{0,8}?(?:乱)?动(?!作)/;
const TOO_MUCH = /(?:不要|别|不用|不能)[^，。]{0,6}(?:那么|这么|太)(快|慢|高|大|远|用力|低|小|轻|近)/;
const SLOWER = /慢(?:一|有)?(?:点|些)|更慢|放慢|慢下来|慢慢来|慢动作|慢镜头|(?:太|有点儿?)快/;
const FASTER = /(?<!飞)快(?:一|有)?(?:点|些)|更快|加快|快起来|(?:太|有点儿?)慢/;
const BIGGER = /(?:高|大|远|用力|夸张|厉害|明显)(?:一|有)?(?:点|些)|更(?:高|大|远|夸张)|太(?:低|小|轻|矮)/;
const SMALLER = /(?:低|矮|小|轻)(?:一|有)?(?:点|些)|更(?:低|小|轻)|太(?:高|大|夸张|用力)/;
const LATER = /晚(?:一)?(?:点|些)|推迟|过一会儿?再/;
const EARLIER = /早(?:一)?(?:点|些)|提前/;
const CAMERA = /镜头|画面|特写/;
const NOT_OURS = /声音|音乐|字幕|配音|文字/;
const FIRST = ['先', '一开始', '开头', '首先'];
const LAST = ['最后', '结尾', '结束'];
const THEN = ['再', '然后', '接着', '随后', '又'];

const endOf = (item) => item.start + item.seconds;
const byStart = (list) => list.slice().sort((a, b) => a.start - b.start);
const lastEnd = (beats) => beats.reduce((end, beat) => Math.max(end, endOf(beat)), 0);

/** 把一句话切成小句，记住每一小句前面的「先、再、最后」。「不要跳，改成转圈」合成一条。 */
function piecesOf(note) {
  const pieces = [];
  for (const part of String(note ?? '').split(SENTENCE_END)) {
    const swap = /^(.*?)(?:改成|换成|改为)(.+)$/.exec(part);
    if (swap) {
      const old = !swap[1].trim() && NOT.test(pieces.at(-1)?.text ?? '') ? pieces.pop().text : swap[1];
      pieces.push({ lead: '', old, text: swap[2] });
      continue;
    }
    let lead = '';
    for (const bit of part.split(/(一开始|首先|先|开头|然后|接着|随后|最后|结尾|结束|突然|又|再(?![见次高低大小快慢远近久长多夸用]))/)) {
      if ([...FIRST, ...LAST, ...THEN, '突然'].includes(bit)) lead = bit;
      else if (bit.trim()) {
        pieces.push({ lead, text: bit.trim() });
        lead = '';
      }
    }
  }
  return pieces;
}

/** at 之后开始的动作、效果、镜头一起晚 by 秒；从头就在的镜头和效果变长。 */
function makeRoom(draft, at, by) {
  for (const beat of draft.beats) if (beat.start >= at - 0.01) beat.start += by;
  for (const item of [...draft.camera, ...draft.effects]) {
    if (item.start >= at - 0.01 && item.start > 0.05) item.start += by;
    else if (endOf(item) > at) item.seconds += by;
  }
  draft.seconds += by;
}

/** 这个动作变长或挪动以后，同一个角色后面的动作顺延到不重叠。 */
function pushNext(draft, beat) {
  let end = endOf(beat);
  for (const next of byStart(draft.beats)) {
    if (next === beat || next.actor !== beat.actor || next.start < beat.start) continue;
    if (next.start >= end) break;
    next.start = end + 0.1;
    end = endOf(next);
  }
}

/** 话里点到的动作：点了名只找那个角色的，说了动作只找那一类的。 */
function pick(draft, who, actions) {
  const wanted = actions.flatMap(familyOf);
  return draft.beats.filter(
    (beat) => (who.length === 0 || who.includes('all') || who.includes(beat.actor)) && (wanted.length === 0 ? beat.action !== 'hold' : wanted.includes(beat.action)),
  );
}

/** 「抬头看」和「回头看」都用张望来演，但说的是两件事 */
const sameAct = (a, b) => a.action === b.action && !(a.say && b.say && a.say !== b.say);

/** 要去掉、要换掉的：说的是哪个动作就是哪个；一个都对不上，才算上同一类的（「不要跳」也管蹦） */
function pickExact(draft, who, heardBeats) {
  const actions = heardBeats.map((beat) => beat.action);
  const near = pick(draft, who, actions);
  const exact = near.filter((beat) => actions.includes(beat.action));
  const same = exact.filter((beat) => heardBeats.some((heard) => sameAct(heard, beat)));
  return [same, exact, near].find((list) => list.length > 0) ?? [];
}

function stretch(draft, beats, ratio, pace) {
  for (const beat of byStart(beats)) {
    beat.seconds *= ratio;
    if (pace) beat.pace = pace(beat.pace);
    pushNext(draft, beat);
  }
}

const STEPS = { pace: ['slow', 'normal', 'fast'], amount: ['small', 'medium', 'big'] };
const step = (kind, by) => (now) => STEPS[kind][clamp(STEPS[kind].indexOf(now) + by, 0, 2)];

/** 听到的动作 → 剧本里的一行 */
function toBeat(heard, start) {
  const { actor, action, to, from, times, amount, pace, seconds, say } = heard;
  return { actor, action, start, seconds, times, amount, pace, ...(say ? { say } : {}), ...(to ? { to } : {}), ...(from ? { from } : {}) };
}

/** 一句话里先后说的动作排成一串，同时做的排在一起。 */
function blockOf(heardBeats) {
  const groups = [];
  for (const beat of heardBeats) {
    const last = groups.at(-1);
    if (last && last[0]._group === beat._group) last.push(beat);
    else groups.push([beat]);
  }
  let time = 0;
  const beats = groups.flatMap((group) => {
    const at = time;
    time += Math.max(...group.map((beat) => beat.seconds)) + GAP;
    return group.map((beat) => toBeat(beat, at));
  });
  return { beats, seconds: time - GAP };
}

/** 加进一串动作。先说清放在哪，再决定别人要不要让位置。 */
function insert(draft, heardBeats, piece, talk) {
  const block = blockOf(heardBeats);
  const own = byStart(draft.beats.filter((beat) => beat.actor === block.beats[0].actor));
  let at;
  let room = false;
  if (talk.anchor && !(talk.anchor.gap && [...FIRST, ...LAST].includes(piece.lead))) at = talk.anchor.at;
  else if (FIRST.includes(piece.lead) && talk.cursor === null) {
    at = Math.min(0.4, ...draft.beats.map((beat) => beat.start));
    room = true;
  } else if (talk.cursor !== null) {
    at = talk.cursor + GAP;
    room = talk.room;
  } else if (LAST.includes(piece.lead) || block.beats[0].actor === 'all') at = lastEnd(draft.beats) + GAP;
  else if (own.length > 0 && goesOff(own.at(-1))) {
    at = own.at(-1).start; // 他最后走出了画面：先演完再走，不然看不见
    room = true;
  } else if (own.length > 0) at = lastEnd(own) + GAP;
  else if (THEN.includes(piece.lead)) at = lastEnd(draft.beats) + GAP;
  else at = Math.min(...draft.beats.map((beat) => beat.start), 0.4) + 0.4;
  if (room) makeRoom(draft, at, block.seconds + GAP);
  for (const beat of block.beats) {
    beat.start += at;
    draft.beats.push(beat);
    pushNext(draft, beat);
  }
  talk.cursor = at + block.seconds;
  talk.room = room;
  talk.anchor = null;
  return true;
}

function pause(draft, piece, talk, who) {
  const { text, lead } = piece;
  if (talk.anchor?.before || /中间/.test(text)) {
    const at = talk.anchor?.before ? talk.anchor.at : byStart(draft.beats).reduce((a, b) => (Math.abs(b.start - draft.seconds / 2) < Math.abs(a.start - draft.seconds / 2) ? b : a)).start;
    makeRoom(draft, at, PAUSE);
    draft.beats.push(holdBeat(who[0] ?? 'all', at, PAUSE - 0.1));
    talk.anchor = null;
    return true;
  }
  if (LAST.includes(lead) || /最后|结尾|结束|收尾/.test(text) || (!FIRST.includes(lead) && /多停|停.{0,2}(?:久|长)/.test(text))) {
    const end = lastEnd(draft.beats);
    const last = draft.beats.find((beat) => beat.action === 'hold' && endOf(beat) > end - 0.05);
    draft.seconds += 1.2;
    if (last) last.seconds = draft.seconds - 0.05 - last.start;
    else draft.beats.push(holdBeat('all', end + 0.1, draft.seconds - end - 0.15));
    return true;
  }
  const first = byStart(draft.beats)[0];
  const own = who.length > 0 && !who.includes('all') && !who.includes(first.actor) ? byStart(draft.beats).filter((beat) => who.includes(beat.actor)) : null;
  if (own) {
    const at = own[0]?.start ?? 0.2;
    for (const beat of own) beat.start += PAUSE;
    draft.beats.push(holdBeat(who[0], at, PAUSE - 0.1));
    talk.cursor = null;
  } else {
    makeRoom(draft, 0, PAUSE);
    draft.beats.push(holdBeat(who[0] ?? 'all', 0.2, PAUSE - 0.1));
  }
  return true;
}

/** 「跳到最高的时候停一下」：那一跳变长，中间套一个停住；还没有跳就先加一跳 */
function hang(draft, piece, talk, cast) {
  const heard = hear(piece.text, cast, talk.subject);
  if (heard.named.length > 0) talk.who = heard.named;
  talk.subject = heard.subject ?? talk.subject;
  const find = () => byStart(pick(draft, talk.who, ['jump'])).filter((beat) => beat.action === 'jump').at(-1);
  const jumps = heard.beats.filter((beat) => beat.action === 'jump');
  if (!find() && jumps.length > 0) insert(draft, jumps, piece, talk);
  const jump = find();
  if (!jump) return false;
  const top = jump.start + (jump.seconds * (jump.times - 0.5)) / jump.times;
  makeRoom(draft, top, PAUSE);
  jump.seconds += PAUSE;
  draft.beats.push({ ...holdBeat(jump.actor, top, PAUSE), say: HANGING });
  return true;
}

function holdBeat(actor, start, seconds) {
  return { actor, action: 'hold', start, seconds, times: 1, amount: 'medium', pace: 'normal' };
}

function setCamera(draft, cues, talk, lead) {
  const before = JSON.stringify(draft.camera);
  const [old] = draft.camera;
  if (old && talk.cues.length === 0 && (LAST.includes(lead) || lead === '一开始')) {
    // 「最后镜头拉远」：前面的镜头留着，只在最后换；「一开始」反过来
    const turn = draft.seconds * (LAST.includes(lead) ? 0.6 : 0.35);
    const { move, target } = cues[0];
    const fresh = { move, ...(target ? { target } : {}), amount: 'medium' };
    if (LAST.includes(lead)) draft.camera = [{ ...old, seconds: Math.min(old.seconds, turn - old.start - 0.1) }, { ...fresh, start: turn, seconds: draft.seconds - turn }];
    else draft.camera = [{ ...fresh, start: 0, seconds: turn - 0.1 }, { ...draft.camera.at(-1), start: turn, seconds: draft.seconds - turn }];
    return true;
  }
  talk.cues = [...talk.cues, ...cues].slice(-2);
  draft.camera = timeCamera(talk.cues, draft.seconds).map(({ pace, ...cue }, index) => (index === 0 && talk.cues.length === 1 ? { ...cue, start: 0, seconds: draft.seconds } : cue));
  const [now] = draft.camera;
  // 本来就是这个镜头：那就是嫌不够，再近（远）一点。
  if (old && draft.camera.length === 1 && old.move === now.move && old.target === now.target) now.amount = step('amount', 1)(old.amount);
  return JSON.stringify(draft.camera) !== before;
}

/** 「把跳改成转圈」原地换；「改成……」没说原来是什么，就换掉这个角色的动作。 */
function swap(draft, piece, talk, cast) {
  const old = hear(piece.old.replace(NOT, ' '), cast, talk.subject);
  const fresh = hear(piece.text, cast, old.named[0] ?? talk.subject);
  if (fresh.cues.length > 0 && (CAMERA.test(piece.old) || fresh.beats.length === 0)) return setCamera(draft, fresh.cues, talk, '');
  if (fresh.beats.length === 0) {
    // 「不要下雨，改成下雪」：旧的拿掉，新的接在原来的时间上
    const gone = draft.effects.filter((effect) => old.effects.some((item) => item.type === effect.type));
    draft.effects = draft.effects.filter((effect) => !gone.includes(effect));
    const changed = recolor(draft, fresh, piece, talk);
    const swapped = draft.effects.find((effect) => effect.type === fresh.effects[0]?.type);
    if (gone.length > 0 && swapped) Object.assign(swapped, { start: gone[0].start, seconds: gone[0].seconds });
    return changed || gone.length > 0;
  }
  const heard = fresh.beats[0];
  const change = (beat) => {
    const next = toBeat({ ...heard, actor: fresh.named.length > 0 ? heard.actor : beat.actor }, beat.start);
    next.action = resolveAction(cast.find((item) => item.id === next.actor)?.kind, next.action) ?? next.action;
    Object.keys(beat).forEach((key) => delete beat[key]);
    Object.assign(beat, next);
    pushNext(draft, beat);
  };
  if (old.beats.length > 0) {
    const found = pickExact(draft, old.named, old.beats);
    found.forEach(change);
    return found.length > 0;
  }
  // 没说换掉谁：新说的角色原来有戏就换它的，没有就换掉最先动的那个
  const mine = byStart(pick(draft, [heard.actor], []));
  const own = mine.length > 0 || old.named.length > 0 ? mine : byStart(pick(draft, [byStart(draft.beats)[0].actor], []));
  const same = own.filter((beat) => familyOf(heard.action).includes(beat.action)).at(-1);
  if (same && heard.actor !== 'all') {
    change(same);
    return true;
  }
  const at = own[0]?.start;
  draft.beats = draft.beats.filter((beat) => !own.includes(beat));
  if (at !== undefined) talk.anchor = { at };
  return insert(draft, fresh.beats, piece, talk);
}

function remove(draft, piece, talk, cast) {
  const heard = hear(piece.text.replace(NOT, ' '), cast, talk.subject);
  const who = heard.named;
  talk.subject = heard.subject ?? talk.subject;
  if (CAMERA.test(piece.text)) {
    draft.camera = [{ move: 'still', start: 0, seconds: draft.seconds, amount: 'medium' }];
    return true;
  }
  if (FREEZE.test(piece.text)) {
    const actor = who[0] ?? talk.subject ?? cast[0]?.id ?? 'all';
    draft.beats = draft.beats.filter((beat) => beat.actor !== actor && actor !== 'all');
    draft.beats.push(holdBeat(actor, 0, draft.seconds - 0.1));
    return true;
  }
  const gone = new Set(heard.beats.length > 0 ? pickExact(draft, who, heard.beats) : []);
  const types = heard.effects.map((effect) => effect.type);
  const found = gone.size > 0 || draft.effects.some((effect) => types.includes(effect.type));
  // 「不要跳了，转个圈」：空出来的位置正好给接着说的动作
  if (gone.size > 0) talk.anchor = { at: Math.min(...[...gone].map((beat) => beat.start)), gap: true };
  draft.beats = draft.beats.filter((beat) => !gone.has(beat));
  draft.effects = draft.effects.filter((effect) => !types.includes(effect.type));
  if (draft.beats.length === 0) draft.beats.push(holdBeat(cast[0]?.id ?? 'all', 0, draft.seconds - 0.1));
  return found;
}

/** 只说了气氛、效果或换场：别的都不动。 */
function recolor(draft, heard, piece, talk) {
  let changed = false;
  if (heard.transition && draft.order !== 1 && heard.transition !== draft.transition) {
    draft.transition = heard.transition;
    changed = true;
  }
  if (heard.mood && heard.mood !== draft.mood) {
    draft.mood = heard.mood;
    changed = true;
  }
  for (const { type, at } of heard.effects) {
    const whole = ['rain', 'snow', 'wind', 'stars', 'fireflies'].includes(type);
    const start = talk.anchor?.at ?? (LAST.includes(piece.lead) ? draft.seconds - 2 : 0.3);
    const effect = { type, start: whole ? 0 : start, seconds: whole ? draft.seconds : 2, ...(at ? { at } : {}) };
    const same = draft.effects.find((item) => item.type === type);
    if (same) Object.assign(same, { start: Math.min(same.start, effect.start), seconds: Math.max(same.seconds, effect.seconds) });
    else draft.effects = [...draft.effects, effect].slice(-3);
    changed = true;
  }
  return changed;
}

function apply(draft, piece, talk, cast) {
  if (piece.old !== undefined) return swap(draft, piece, talk, cast);
  const { text, lead } = piece;
  if (/(?:最高|半空|空中).*停|停.*(?:半空|空中)/.test(text) && hang(draft, piece, talk, cast)) return true;
  if (/^落(?:下来|地)/.test(text) && draft.beats.some((beat) => beat.say === HANGING && talk.who.includes(beat.actor))) return true;

  // 「嘟嘟打喷嚏的时候」「跳之前」「跳完转个圈」：先记下说的是哪一刻
  const moment = /^(.*?)(的时候|的同时|之前|以前|完(?![全成])(?:了|之后|以后|后)?|之后|以后)(.*)$/.exec(text);
  if (moment) {
    const heard = hear(moment[1], cast, talk.subject);
    const [beat] = heard.beats.length > 0 ? byStart(pick(draft, heard.named, heard.beats.map((item) => item.action))) : [];
    if (beat) talk.anchor = /[后完]/.test(moment[2]) ? { at: endOf(beat) + 0.1 } : { at: beat.start, before: /前/.test(moment[2]) };
    talk.subject = heard.named[0] ?? beat?.actor ?? heard.subject ?? talk.subject;
    return moment[3].trim() ? apply(draft, { lead, text: moment[3].trim() }, talk, cast) : false;
  }
  if (NOT_OURS.test(text)) return false;

  const tooMuch = TOO_MUCH.exec(text);
  if (!tooMuch && (FREEZE.test(text) || NOT.test(text))) return remove(draft, piece, talk, cast);

  const heard = hear(tooMuch ? text.replace(NOT, ' ') : text, cast, talk.subject);
  if (heard.named.length > 0) talk.who = heard.named;
  talk.subject = heard.subject ?? talk.subject;
  const who = talk.who;
  const acts = heard.beats.filter((beat) => beat.action !== 'hold');
  const actions = acts.map((beat) => beat.action);
  const slower = tooMuch ? tooMuch[1] === '快' : SLOWER.test(text);
  const faster = tooMuch ? tooMuch[1] === '慢' : FASTER.test(text);
  const bigger = tooMuch ? /[低小轻]/.test(tooMuch[1]) : BIGGER.test(text);
  const smaller = tooMuch ? /[高大远用]/.test(tooMuch[1]) : SMALLER.test(text);

  if (acts.length === 0 && (heard.beats.length > 0 || /停(?!在)|等一下|等一等|等一会|安静一下/.test(text))) {
    talk.steps += 1;
    return pause(draft, piece, talk, who);
  }
  if (LATER.test(text) || EARLIER.test(text)) {
    const by = LATER.test(text) ? PAUSE : -PAUSE;
    const found = who.length > 0 || actions.length > 0 ? byStart(pick(draft, who, actions)) : [];
    for (const beat of found) {
      beat.start = Math.max(0.2, beat.start + by);
      pushNext(draft, beat);
    }
    return found.length > 0;
  }
  if (slower || faster) {
    const ratio = slower ? 1.3 : 0.75;
    if (CAMERA.test(text)) {
      for (const cue of draft.camera) cue.seconds = Math.min(cue.seconds * (slower ? 1.5 : 0.6), draft.seconds - cue.start);
      return draft.camera.length > 0;
    }
    if (who.length > 0 || actions.length > 0) {
      const found = pick(draft, who, actions);
      stretch(draft, found, ratio, step('pace', slower ? -1 : 1));
      return found.length > 0;
    }
    const next = clamp(draft.seconds * ratio, 3, 10);
    const scale = next / draft.seconds;
    for (const item of [...draft.beats, ...draft.camera, ...draft.effects]) {
      item.start *= scale;
      item.seconds *= scale;
    }
    draft.seconds = next;
    return scale !== 1;
  }
  if (heard.cues.length > 0 || CAMERA.test(text) || (acts.length === 0 && /(?:近|远)(?:一)?(?:点|些)/.test(text))) {
    const cues = heard.cues.length > 0 ? heard.cues : /近|大/.test(text) ? [{ move: 'push', target: who[0] }] : /远|小/.test(text) ? [{ move: 'pull' }] : [];
    return cues.length > 0 && setCamera(draft, cues.map((cue) => (cue.move === 'push' && !cue.target ? { ...cue, target: draft.camera[0]?.target ?? cast[0]?.id } : cue)), talk, lead);
  }
  if (bigger || smaller) {
    const found = pick(draft, who, actions).filter((beat) => !['hold', 'exit', 'enter'].includes(beat.action));
    if (found.length > 0) {
      const full = found.filter((beat) => bigger && beat.amount === 'big');
      for (const beat of found) beat.amount = step('amount', bigger ? 1 : -1)(beat.amount);
      stretch(draft, full, 1.25);
      return true;
    }
    if (!bigger || acts.length === 0) return false;
    return insert(draft, acts.map((beat) => ({ ...beat, amount: 'big' })), piece, talk);
  }

  if (acts.length === 0) return recolor(draft, heard, piece, talk);

  const counted = acts.find((beat) => beat._timesExplicit && beat.times > 1);
  if (counted) {
    const [beat] = byStart(pick(draft, who, [counted.action]).filter((item) => item.action === counted.action));
    if (beat) {
      const times = Math.min(6, /多/.test(text) || lead === '再' ? beat.times + counted.times : counted.times);
      const once = beat.seconds / (1 + 0.6 * (beat.times - 1));
      Object.assign(beat, { times, seconds: once * (1 + 0.6 * (times - 1)) });
      pushNext(draft, beat);
      return true;
    }
  }
  const own = byStart(draft.beats.filter((beat) => beat.actor === acts[0].actor));
  const same = own.filter((beat) => sameAct(acts[0], beat)).at(-1);
  // 前面刚说过一步（「先停一下，再打喷嚏」）：这个动作本来就有，只当作先后，不再加一遍。
  if (same && acts.length === 1 && (talk.steps > 0 || piece.more)) {
    talk.steps += 1;
    talk.cursor = endOf(same);
    talk.room = true;
    return false;
  }
  talk.steps += 1;
  const moving = own.filter((beat) => ACTIONS[beat.action].group === 'travel').at(-1);
  if (acts.length === 1 && acts[0].to && moving && !talk.anchor && ![...THEN, ...LAST].includes(lead)) {
    moving.to = acts[0].to;
    if (acts[0].pace !== 'normal') moving.pace = acts[0].pace;
    return true;
  }
  insert(draft, acts, piece, talk);
  recolor(draft, { ...heard, mood: null }, piece, { ...talk, anchor: { at: draft.beats.at(-1).start } });
  return true;
}

function finish(draft, base, cast, before) {
  // 一段最多 10 个动作：放不下时从原来的里面让，先让配角的小反应，这次新说的一定留着
  while (draft.beats.length > 10) {
    const old = draft.beats.filter((beat) => before.has(beat));
    const spare = old.filter((beat) => beat.amount === 'small').at(-1) ?? old.at(-1) ?? draft.beats.at(-1);
    draft.beats.splice(draft.beats.indexOf(spare), 1);
  }
  const end = lastEnd(draft.beats);
  if (end > draft.seconds - 0.05) draft.seconds = end + 0.3;
  const scale = draft.seconds > 10 ? 10 / draft.seconds : 1;
  draft.seconds = clamp(Math.ceil(draft.seconds * scale * 10 - 0.01) / 10, 3, 10);
  const tidy = (item) => {
    const start = round2(Math.min(item.start * scale, draft.seconds - 0.3));
    return { ...item, start, seconds: round2(clamp(item.seconds * scale, 0.3, draft.seconds - start)) };
  };
  draft.beats = keepInSight(byStart(draft.beats.map(tidy)), cast);
  // 上一版演满了，改完空出一截，才补收尾动作
  if (lastEnd(base.beats) > base.seconds * 0.75 && draft.beats.length < 9 && draft.beats.at(-1).action !== 'hold') draft.beats = addTail(draft.beats, draft.seconds, cast);
  draft.camera = byStart(draft.camera.map(tidy));
  draft.effects = byStart(draft.effects.map(tidy));
  return { ...draft, by: 'local', note: '' };
}

/** 小蓝常把听到的动作写成相近的另一个：「高兴地跳」只写跳，「鞠躬」写成凑近。这样也算照做了 */
const ALSO = { cheer: ['jump', 'hop', 'bounce', 'dance', 'laugh', 'spin', 'wave'], nod: ['lean'], fly: ['float'], startle: ['shake', 'jump'], jump: ['fall'] };
const does = (asked, beat) =>
  (asked.actor === 'all' || beat.actor === 'all' || beat.actor === asked.actor) && [...familyOf(asked.action), ...(ALSO[asked.action] ?? [])].includes(beat.action);

const actOf = ({ actor, action, say }) => [actor, action, say].join('|');
const lookOf = ({ actor, action, say, to, times, amount, pace }) => [actor, action, say, to, times, amount, pace].join('|');
const showOf = ({ seconds, beats, camera, effects, mood, transition }) => JSON.stringify([seconds, beats.filter((beat) => !beat.extra), camera, effects, mood, transition]);

/** list 里比 old 多出来的；一样的有几个就抵掉几个 */
function beyond(list, old, keyOf) {
  const rest = old.map(keyOf);
  return list.filter((beat) => {
    const at = rest.indexOf(keyOf(beat));
    if (at >= 0) rest.splice(at, 1);
    return at < 0;
  });
}

/**
 * 小蓝改完了，再对一遍：孩子点了名的动作，一个都不能少。
 * 一点没改的，换成照这句话直接改的；改了，可漏了一两个动作的，补进去，别的不动。
 * @param {object} segment 任务里的一段（用到 cast）
 * @param {object} base 上一版的这一段
 * @param {string} note 孩子说的话
 * @param {object} answer 小蓝写回来的这一段
 */
export function keepPromise(segment, base, note, answer) {
  const heard = reviseSegmentLocally(segment, base, note);
  if (showOf(answer) === showOf(base)) return heard;

  const cast = castOf(segment);
  // 「还有星星飘下来」：小蓝常用效果来演，不用再叫布景里的星星动一遍
  const painted = answer.effects.some(({ type }) => !base.effects.some((effect) => effect.type === type));
  const isThing = (id) => ['thing', 'place'].includes(cast.find((item) => item.id === id)?.kind);
  const named = hear(note, cast).named.filter((id) => !painted || !isThing(id));
  const asked = beyond(heard.beats, base.beats, actOf).filter((beat) => !beat.extra && beat.action !== 'hold' && named.includes(beat.actor));

  const draft = cloneJsonSafe(answer);
  draft.beats = draft.beats.filter((beat) => !beat.extra);
  const before = new Set(draft.beats);
  const done = beyond(draft.beats, base.beats, lookOf);
  const find = (act) => act && done.find((beat) => does(act, beat));
  asked.forEach((act, index) => {
    if (find(act)) return;
    // 「先跳三下，再转个圈」漏了转圈，就接在跳的后面；漏了跳，就放在转圈前面
    const last = find(asked[index - 1]);
    const next = last ? undefined : asked.slice(index + 1).map(find).find(Boolean);
    const at = next?.start;
    if (next) makeRoom(draft, at, act.seconds + GAP);
    insert(draft, [act], { lead: '' }, { anchor: next ? { at } : null, cursor: last ? endOf(last) : null, room: true });
    done.push(draft.beats.at(-1));
  });
  return draft.beats.length === before.size ? answer : { ...finish(draft, base, cast, before), by: answer.by, note: answer.note };
}

/**
 * 不联网，按孩子的一句话改这一段。没点到的动作、镜头、效果都保持原样。
 * @param {object} segment 任务里的一段（用到 cast）
 * @param {object} base 上一版的这一段
 * @param {string} note 孩子说的话
 * @returns 新的一段；一句都没听懂时和 base 内容完全相同
 */
export function reviseSegmentLocally(segment, base, note) {
  const cast = castOf(segment);
  const draft = cloneJsonSafe(base);
  draft.beats = draft.beats.filter((beat) => !beat.extra);
  const before = new Set(draft.beats);
  const talk = { subject: null, who: [], anchor: null, cursor: null, room: false, steps: 0, cues: [] };
  const pieces = piecesOf(note);
  pieces.forEach((piece, index) => {
    piece.more = index < pieces.length - 1;
  });
  let changed = false;
  for (const piece of pieces) changed = apply(draft, piece, talk, cast) || changed;
  return changed ? finish(draft, base, cast, before) : cloneJsonSafe(base);
}
