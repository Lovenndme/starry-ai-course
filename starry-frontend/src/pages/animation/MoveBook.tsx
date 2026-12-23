import { useState } from 'react';
import { DemoFilmVideo, posterOf } from '../../components/DemoFilmVideo';
import { ModalDialog } from '../../components/ModalDialog';
import { DEMO_FILMS, readPickedFilm } from '../../lib/animation/films';

/** 招数本：八部动画里的八招，挑一招放进输入框，换成自己的角色再说。 */
export function MoveBook({ open, onClose, onUse }: { open: boolean; onClose: () => void; onUse: (text: string) => void }) {
  const [film, setFilm] = useState(readPickedFilm);
  const [round, setRound] = useState(0);

  return (
    <ModalDialog open={open} title="招数本" actionLabel="用这一招" onClose={onClose} onAction={() => onUse(film.tryIt)}>
      <div className="move-book">
        <div className="move-book-show">
          <div className="move-book-screen">{open && <DemoFilmVideo key={`${film.id}-${round}`} film={film} clip muted autoPlay onEnd={() => setRound(round + 1)} />}</div>
          <div>
            <h3>{film.move}</h3>
            <p>{film.tip}</p>
            <p className="move-book-try">可以这样说：{film.tryIt}</p>
          </div>
        </div>
        <ul>
          {DEMO_FILMS.map((item) => (
            <li key={item.id}>
              <button type="button" aria-pressed={item.id === film.id} onClick={() => setFilm(item)}>
                <img src={posterOf(item)} alt="" />
                <strong>{item.move}</strong>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </ModalDialog>
  );
}
