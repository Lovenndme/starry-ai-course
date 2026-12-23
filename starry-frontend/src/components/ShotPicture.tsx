import { useEffect, useRef } from 'react';
import { loadStage, type StageFilm } from '../lib/animation/engine';

/** 一段戏的定格小图：取这一段演到 at（0～1）时的样子。 */
export function ShotPicture({ film, at = 0.5, label }: { film: StageFilm; at?: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let gone = false;
    const [shot] = film.shots;
    void loadStage()
      .then((engine) => engine.loadScene(shot.sceneData ?? shot.scene ?? '').then((scene) => ({ engine, scene })))
      .then(({ engine, scene }) => {
        if (gone || !canvas.current) return;
        const compiled = engine.compileShot(shot, scene);
        engine.paintShot(canvas.current, compiled, compiled.seconds * at);
      })
      .catch(() => {
        /* 小图画不出来就留底色，大画面会报错 */
      });
    return () => {
      gone = true;
    };
  }, [film, at]);

  return <canvas ref={canvas} width={352} height={198} role="img" aria-label={label} />;
}
