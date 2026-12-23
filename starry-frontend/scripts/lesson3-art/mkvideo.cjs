/**
 * 课件第 2 页左边的「录像」：用放映引擎把小猫走路一帧帧画出来，压成真的视频。
 * 改了小猫的走路动作就要重录，不然左右两边不再一模一样。
 * 用法：node scripts/lesson3-art/mkvideo.cjs [放在哪，默认 public/courseware/lesson3]   （需要 ffmpeg 和 playwright-core）
 */
const { inChrome, bytes } = require('./chrome.cjs'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const to = process.argv[2] || path.join(__dirname, '../../public/courseware/lesson3'), ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);

inChrome(async (page, dir) => {
  await page.evaluate(async () => {
    await StarryStage.loadScene('cat-walk');
    window.S = StarryStage.compileShot({ scene: 'cat-walk', seconds: 4, beats: [{ actor: 'cat', action: 'enter', from: 'left', start: 0.2, seconds: 3 }], camera: [{ move: 'still', start: 0, seconds: 4 }] });
    window.C = Object.assign(document.createElement('canvas'), { width: 960, height: 540 });
  });
  for (let i = 0; i < 120; i++) {
    const uri = await page.evaluate((t) => { StarryStage.paintShot(C, S, t); return C.toDataURL('image/png'); }, i / 30);
    fs.writeFileSync(path.join(dir, `${String(i).padStart(4, '0')}.png`), bytes(uri));
  }
  const bt709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']; // 颜色标清楚，录像和现场演才不会偏色
  ffmpeg('-framerate', '30', '-i', path.join(dir, '%04d.png'), '-vf', 'scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int', '-c:v', 'libx264', ...bt709, '-profile:v', 'main', '-pix_fmt', 'yuv420p', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', '-an', path.join(to, 'walk.mp4'));
  ffmpeg('-i', path.join(dir, '0119.png'), '-c:v', 'libwebp', '-quality', '90', path.join(to, 'walk.webp'));
});
