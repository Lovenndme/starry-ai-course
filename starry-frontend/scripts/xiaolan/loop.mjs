import { spawn } from 'node:child_process';
import { once } from 'node:events';

// Parse block lengths, not the byte 0x2c inside compressed pixels. Reject static
// images, malformed streams and unbounded frame counts before invoking FFmpeg.
export function gifInfo(bytes) {
  const fail = () => { throw Error('invalid_animation'); };
  if (bytes.length < 15 || bytes.length > 24000000 || !/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) fail();
  const word = index => bytes[index] + bytes[index + 1] * 256;
  const palette = flags => flags & 128 ? 6 << (flags & 7) : 0;
  const width = word(6), height = word(8);
  if (!width || !height || width * height > 4100000 || Math.max(width, height) > 4096) fail();
  let offset = 13 + palette(bytes[10]), frames = 0, duration = 0;
  const blocks = () => {
    while (offset < bytes.length) {
      const size = bytes[offset++];
      if (size === 0) return;
      offset += size;
    }
    fail();
  };
  while (offset < bytes.length) {
    const code = bytes[offset++];
    if (code === 0x3b && frames >= 2 && duration > 0 && duration <= 3200) return { width, height, frames, seconds: duration / 100 };
    if (code === 0x21) {
      const type = bytes[offset++];
      if (type === 0xf9 && bytes[offset] === 4) duration += word(offset + 2);
      blocks();
    } else if (code === 0x2c) {
      if (++frames > 32 || word(offset + 4) > width || word(offset + 6) > height) fail();
      offset += 10 + palette(bytes[offset + 8]);
      blocks();
    } else fail();
  }
  fail();
}

// Encode the actual model-generated frames. Loop short actions to match the
// requested clip length. No shell, filter expressions or paths from the model.
export async function loopToVideo(gif, ffmpeg, seconds, signal) {
  const info = gifInfo(gif);
  const length = Math.max(2, Math.min(Number(seconds) || info.seconds, 12));
  const copies = Math.ceil(length / info.seconds);
  if (copies > 32 || !ffmpeg) throw Error('invalid_animation');
  signal.throwIfAborted();
  const child = spawn(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'pipe', '-f', 'gif', '-ignore_loop', '1',
    '-i', 'pipe:0', '-an', '-vf', 'loop=loop=' + copies + ':size=' + info.frames + ':start=0,fps=24,scale=ceil(iw/2)*2:ceil(ih/2)*2',
    '-t', String(length), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p',
    '-threads', '2', '-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-g','24', '-f','mp4','pipe:1',
  ], { windowsHide: true, stdio: ['pipe','pipe','ignore'] });
  const chunks = [];
  let total = 0;
  const abort = () => child.kill();
  signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 30000);
  try {
    child.stdout.on('data', bytes => {
      total += bytes.length;
      if (total > 24000000) abort();
      else chunks.push(bytes);
    });
    const closed = once(child, 'close').catch(() => [-1]);
    child.stdin.on('error', () => {});
    child.stdin.end(gif);
    const [code] = await closed;
    signal.throwIfAborted();
    if (code !== 0 || total < 600) throw Error('encoding');
    return { bytes: Buffer.concat(chunks), width: info.width + info.width % 2, height: info.height + info.height % 2 };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
