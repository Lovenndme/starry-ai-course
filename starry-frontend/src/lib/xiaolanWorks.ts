import type { Work } from './xiaolan';
import { isFilm, isHtml, isPicture } from './xiaolanFiles.ts';

/** The works that match, those with a cover for the wall and the files that have nothing to show of themselves. */
export function sortOut(works: Work[], query: string) {
  const words = query.trim().toLowerCase(), wall: Work[] = [], rest: Work[] = [];
  for (const work of works) {
    const file = work.versions.at(-1)!;
    if (![work.name, work.title, file.title].join('\n').toLowerCase().includes(words)) continue;
    (isHtml(file) || isPicture(file) || isFilm(file) ? wall : rest).push(work);
  }
  return { wall, rest };
}
