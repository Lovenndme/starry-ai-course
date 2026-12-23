import { useEffect, useState } from 'react';
import { FilmStage } from '../../components/FilmStage';
import { ShotPicture } from '../../components/ShotPicture';
import { bookFromDraft, filmOf, prepareBook, rehearse, SAMPLE_FILM_BOOKS, stillOf } from '../../lib/animation/books';
import type { StageFilm } from '../../lib/animation/engine';
import type { FilmBook } from '../../lib/animation/types';
import { listPicturebookCatalog, loadPicturebookDraft } from '../../lib/picturebook/storage';
import type { PicturebookCatalogEntry } from '../../lib/picturebook/types';
import type { Studio } from './useStudio';

const coverOf = (id: string) => `${import.meta.env.BASE_URL}picturebook/${id}/cover.webp`;
const canHover = () => window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches;

/** 选片墙：我的绘本和样书。鼠标停在样书上，角色会先试一段戏。 */
export function BookWall({ studio }: { studio: Studio }) {
  const [mine] = useState(listPicturebookCatalog);
  const { unsaved, busy } = studio;

  return (
    <div className="film-wall">
      {unsaved && (
        <div className="film-resume">
          <span>
            上次拍到一半的<strong>《{unsaved.title}》</strong>还在
          </span>
          <button type="button" className="pb-qa-btn-primary" disabled={Boolean(busy)} onClick={() => studio.resume(unsaved)}>
            接着拍 →
          </button>
        </div>
      )}

      <section>
        <h3>我在第 2 课做的绘本</h3>
        {mine.length === 0 ? (
          <button type="button" className="film-wall-empty" onClick={() => (window.location.hash = '#lesson2')}>
            <span>你做的绘本存好以后，会出现在这里，也能拍成动画。</span>
            <strong>去第 2 课做一本 →</strong>
          </button>
        ) : (
          <div className="film-shelf">
            {mine.map((book) => (
              <MyBook key={book.id} book={book} disabled={Boolean(busy)} onPick={() => void studio.openDraft(book.id)} />
            ))}
          </div>
        )}
      </section>

      <section>
        <h3>样书</h3>
        <div className="film-shelf">
          {SAMPLE_FILM_BOOKS.map((book) => (
            <SampleBook key={book.id} book={book} disabled={Boolean(busy)} onPick={() => void studio.openBook(book)} />
          ))}
        </div>
      </section>
    </div>
  );
}

/** 学生的书：有封面画就用封面画，没有就摆出第一段的样子。 */
function MyBook({ book, disabled, onPick }: { book: PicturebookCatalogEntry; disabled: boolean; onPick: () => void }) {
  const [cover, setCover] = useState<string | StageFilm | null>(null);
  const [art, setArt] = useState<FilmBook['art'] | null>(null);

  useEffect(() => {
    let gone = false;
    void loadPicturebookDraft(book.id)
      .then(async (draft) => {
        if (!draft) return;
        const ready = await bookFromDraft(draft);
        if (gone) return;
        setArt(ready.art);
        setCover(ready.cover ?? filmOf(ready, stillOf(rehearse(ready.segments[0]))));
      })
      .catch(() => {
        /* 没有封面也能点开 */
      });
    return () => {
      gone = true;
    };
  }, [book.id]);

  return (
    <button type="button" className="film-book is-mine" disabled={disabled} onClick={onPick}>
      <span className="film-book-cover">
        {typeof cover === 'string' && <img src={cover} alt="" />}
        {cover && typeof cover !== 'string' && <ShotPicture film={cover} at={0} label="" />}
        <strong>{book.title}</strong>
      </span>
      <span className="film-book-info">
        <b>{book.authorNickname || '我'}</b>
        {book.pageCount} 页{art && ` · ${art === 'page' ? '插画来演' : '纸偶来演'}`}
      </span>
    </button>
  );
}

function SampleBook({ book, disabled, onPick }: { book: FilmBook; disabled: boolean; onPick: () => void }) {
  const [film, setFilm] = useState<StageFilm | null>(null);
  const [awake, setAwake] = useState(false);

  const wake = () => {
    if (!canHover()) return;
    setAwake(true);
    if (!film) void prepareBook(book).then(() => setFilm(filmOf(book, rehearse(book.segments[1]))), () => undefined);
  };

  return (
    <button type="button" className="film-book" disabled={disabled} onPointerEnter={wake} onPointerLeave={() => setAwake(false)} onClick={onPick}>
      <span className="film-book-cover">
        <img src={coverOf(book.id)} alt="" />
        <strong>{book.title}</strong>
        {awake && film && <FilmStage film={film} label={`《${book.title}》的一段戏`} autoPlay loop captions={false} />}
      </span>
      <span className="film-book-info">
        <b>{book.author}</b>
        {book.pageCount} 页 · 分成 {book.segments.length} 段
      </span>
    </button>
  );
}
