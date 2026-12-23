/**
 * 从资源包的 1080p 原片生成第 3 课用的素材，写到 public/courseware/lesson3/films/。
 * 用法：node scripts/lesson3-art/films.mjs <资源包里的「案例视频」文件夹>   （需要 ffmpeg）
 *
 *   <id>.mp4        720p 影片
 *   <id>.webp       封面
 *   <id>-1/2/3.webp 这一招的三张定格画
 *   <id>-flip.webp  课件手翻书用的 40 张连续画（横 5 竖 8）
 */
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const SOURCES = {
  race: '终点线逃跑啦_1080p.mp4',
  dino: '恐龙的冰淇淋店_甜品修正版.mp4',
  color: '偷吃颜色的小怪兽_动作精修版.mp4',
  sun: '太阳今天不上班_V2_1080p.mp4',
  wind: '风从图书馆逃跑了_1080p.mp4',
  idiom: '成语成真啦_精修版.mp4',
  court: '我被猫告上法庭了！_法庭喜剧版.mp4',
  alien: '全宇宙最失败的外星间谍_绘本版_1080p.mp4',
};

const [folder, ...only] = process.argv.slice(2);
if (!folder) throw new Error('请写上「案例视频」文件夹的路径');
const root = fileURLToPath(new URL('../../', import.meta.url));
const out = join(root, 'public/courseware/lesson3/films');
const films = JSON.parse(readFileSync(join(root, 'src/data/animation/films.json'), 'utf8'));
mkdirSync(out, { recursive: true });

const run = (args) => promisify(execFile)('ffmpeg', ['-v', 'error', '-y', ...args]);
const size = (w, h) => `scale=${w}:${h}:flags=lanczos`;
const webp = (quality) => ['-c:v', 'libwebp', '-quality', String(quality)];

for (const film of films.filter(({ id }) => !only.length || only.includes(id))) {
  const from = join(folder, SOURCES[film.id]);
  const to = (name) => join(out, `${film.id}${name}`);
  const still = (at, name, w, h, quality) => run(['-ss', String(at), '-i', from, '-frames:v', '1', '-vf', size(w, h), ...webp(quality), to(name)]);
  await Promise.all([
    run(['-i', from, '-vf', `${size(1280, 720)},format=yuv420p`, '-c:v', 'libx264', '-preset', 'slower', '-tune', 'animation', '-crf', film.seconds > 60 ? '28' : '27', '-g', '60',
      '-profile:v', 'high', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', to('.mp4')]),
    still(film.poster, '.webp', 640, 360, 82),
    ...film.say.map((part, index) => still(part.still, `-${index + 1}.webp`, 384, 216, 80)),
    run(['-ss', String(film.flip.from), '-t', '2', '-i', from, '-frames:v', '1', '-vf', `fps=24,${size(560, 315)},tile=5x8`, ...webp(74), to('-flip.webp')]),
  ]);
  console.log(`${film.title} 好了`);
}
