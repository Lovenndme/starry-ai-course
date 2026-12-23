/** 八部演示成片：开课时先看它们，挑一招带进课件和片场。 */
import seeds from '../../data/animation/films.json' with { type: 'json' };

export interface DemoFilm {
  id: string;
  title: string;
  author: string;
  seconds: number;
  poster: number;
  /** 这部片最值得学的一招，以及它在片子里的起止秒数 */
  move: string;
  from: number;
  to: number;
  /** 这一招分三拍；still 是这一拍定格画的秒数 */
  say: { text: string; at: number; still: number }[];
  tip: string;
  /** 照着这一招可以对自己的角色说的话 */
  tryIt: string;
  /** 课件第 1 页手翻书用的 40 张连续画，从哪一秒开始 */
  flip: { from: number; say: string };
}

export const DEMO_FILMS: readonly DemoFilm[] = seeds;

const KEY = 'starry_lesson3_film';

/** 只在这次打开浏览器期间记着；没挑过就是第一部。 */
export function readPickedFilm(): DemoFilm {
  let id: string | null = null;
  try {
    id = globalThis.sessionStorage.getItem(KEY);
  } catch {
    /* 读不到就用第一部 */
  }
  return DEMO_FILMS.find((film) => film.id === id) ?? DEMO_FILMS[0];
}

export function savePickedFilm(id: string): void {
  try {
    globalThis.sessionStorage.setItem(KEY, id);
  } catch {
    /* 记不住也不影响往下走 */
  }
}
