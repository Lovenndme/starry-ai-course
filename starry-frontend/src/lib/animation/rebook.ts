/**
 * 绘本改过以后接着拍。纯逻辑，不碰页面。
 *
 * 旧的那部一个字不动。新的一部从它接过来：字、画、演员都没变的段，说过的话、剪好的角色、写好的剧本照搬；
 * 变了的段换成新的，要是只改了字、画没换，剪好的角色也留着。
 *
 * 故事变了的段，学生以前说的话是对着旧故事说的，照着演就看不到新写的字。所以先收在一边，学生点一下才接着用。
 */
import { newProject, withActors, withIdea, withPlay } from './project.ts';
import { preparedCount, unchangedOf } from './takes.ts';
import type { FilmBook, FilmBookSegment, FilmIdeas, FilmProject, OldWords } from './types.ts';

const namesIn = ({ characters = [] }: FilmBook) => characters.map(({ name }) => name).join('\n');

/**
 * 字和画都没变、演员也都在，就是同一段。剪纸时另外请上台的只在旧的演员表里，不算变。
 * 画面描述和角色的名字也没变的，请谁上台就不会变：演员表要是不一样，是以前拍的时候认人的规矩不同，照旧。
 */
const isSameScene = (old: FilmBookSegment | undefined, next: FilmBookSegment, isSameCrew: boolean): old is FilmBookSegment =>
  old?.sourceText === next.sourceText && old.image?.uri === next.image?.uri &&
  ((isSameCrew && old.visualText === next.visualText) || next.cast.every(({ id, name }) => old.cast.some((actor) => actor.id === id && actor.name === name)));

/** 绘本改过以后，第几段和拍的时候不一样了 */
export const changedIn = (old: FilmBook, next: FilmBook): number[] => {
  const isSameCrew = namesIn(old) === namesIn(next);
  return next.segments.filter((segment, index) => !isSameScene(old.segments[index], segment, isSameCrew)).map(({ order }) => order);
};

/** 同一个位置上换了名字的角色：旧名字 → 新名字 */
function renamed({ characters: before = [] }: FilmBook, { characters: after = [] }: FilmBook): Map<string, string> {
  const has = (list: typeof before, name: string) => list.some((one) => one.name === name);
  return new Map(before.flatMap(({ name }, index) => (after[index] && !has(after, name) && !has(before, after[index].name) ? [[name, after[index].name] as const] : [])));
}

/** 只看写了什么，不看标点和空格 */
const plain = (text = '') => text.replace(/[^\p{L}\p{N}]/gu, '');

export function carryOver(last: FilmProject, book: FilmBook, director: string): { film: FilmProject; changed: number[] } {
  const old = last.book;
  const changed = changedIn(old, book);
  const isKept = (segmentId: string) => book.segments.some((segment) => segment.segmentId === segmentId && !changed.includes(segment.order));
  const names = renamed(old, book);
  const inNewNames = (words: string) => [...names].reduce((text, [from, to]) => text.replaceAll(from, to), words);

  const isSamePicture = (index: number) => Boolean(book.segments[index]?.image) && old.segments[index]?.image?.uri === book.segments[index].image?.uri;
  const segments = book.segments.map((segment, index): FilmBookSegment => {
    const was = old.segments[index];
    if (isKept(segment.segmentId)) return { ...was, title: segment.title, pageNumbers: segment.pageNumbers, visualText: segment.visualText };
    if (!isSamePicture(index)) return segment;
    if (was.whole) return { ...segment, whole: true };
    return was.cut ? withPlay(withActors(segment, { ...was.cut, actors: was.cut.actors.map((actor) => ({ ...actor, name: names.get(actor.name) ?? actor.name })) }), book.segments.length) : segment;
  });
  const ideas: FilmIdeas = {};
  const aside: Record<string, OldWords> = {};
  for (const [index, { segmentId, defaultIdea, sourceText }] of segments.entries()) {
    const was = old.segments[index];
    const said = last.ideas[segmentId] ?? [];
    /* 小蓝准备的演法跟着书换新的，学生自己说的接在后面 */
    const ready = !was || isKept(segmentId) ? 0 : preparedCount(was, said);
    const own = said.slice(ready).map(inNewNames);
    const isNewStory = plain(inNewNames(was?.sourceText ?? '')) !== plain(sourceText);
    if (own.length > 0 && !isNewStory) ideas[segmentId] = ready > 0 ? [defaultIdea, ...own] : own;
    const before = own.length > 0 && isNewStory ? { words: own, ...(ready > 0 ? { onto: true as const } : {}) } : last.aside?.[segmentId];
    if (before) aside[segmentId] = { ...before, words: before.words.map(inNewNames) };
  }
  /* 学生画的演员按角色的位置记：还是他，或者只是改了名字，就接着用 */
  const own = Object.fromEntries(
    Object.entries(old.own ?? {}).filter(([id]) => {
      const [was, is] = [old, book].map(({ characters }) => characters?.[Number(id.slice(1)) - 1]?.name);
      return was === is || (was !== undefined && names.get(was) === is);
    }),
  );
  const scripts = unchangedOf(last).filter(({ segmentId }) => isKept(segmentId));
  const looked = last.looked?.filter((segmentId) => isKept(segmentId) || isSamePicture(book.segments.findIndex((segment) => segment.segmentId === segmentId)));
  return {
    changed,
    film: {
      ...newProject({ ...book, segments, ...(Object.keys(own).length > 0 ? { own } : {}) }, director),
      ideas,
      ...(looked?.length ? { looked } : {}),
      ...(scripts.length > 0 ? { carried: scripts } : {}),
      ...(Object.keys(aside).length > 0 ? { aside } : {}),
    },
  };
}

/** 学生还想照以前说的演：收在一边的话接着用 */
export function takeBack(film: FilmProject, segmentId: string): FilmProject {
  const before = film.aside?.[segmentId];
  const segment = film.book.segments.find((item) => item.segmentId === segmentId);
  return before && segment ? withIdea(film, segmentId, before.onto ? [segment.defaultIdea, ...before.words] : before.words) : film;
}
