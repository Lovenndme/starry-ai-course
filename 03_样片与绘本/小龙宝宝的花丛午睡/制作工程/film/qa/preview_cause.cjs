// Trusted Canvas kit projects only. Work from the project root.
// The interval includes both endpoints, matching motionChecks.
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const read = (p) => fs.readFileSync(p, "utf8");

async function main() {
  const cfg = JSON.parse(read("film.json"));
  const { title, credit = "", width, height, frames, fps, sources } = cfg;
  const args = process.argv.slice(2);
  const [first, last, w = 640] = args.map(Number);
  const h = 2 * Math.round((w * height) / width / 2);
  if (
    args.length < 2 ||
    args.length > 3 ||
    args.some((x) => !/^\d+$/.test(x)) ||
    ![first, last, w, h, width, height, frames, fps].every(
      Number.isSafeInteger,
    ) ||
    first < 0 ||
    first > last ||
    last >= frames ||
    w < 2 ||
    w % 2 ||
    h < 2 ||
    width < 2 ||
    height < 2 ||
    fps < 1
  ) {
    throw Error(
      "Usage: node qa/preview_cause.cjs FIRST LAST [EVEN_WIDTH] (zero-based, inclusive)",
    );
  }
  const local = (p) => require(require.resolve(p, { paths: [process.cwd()] }));
  const { createCanvas, Path2D } = local("@napi-rs/canvas");
  const { images, atlas } = await require(path.resolve("layers.cjs"))(
    cfg.layers,
  );
  const film = { title, credit, width, height, frames, fps, images, atlas };
  const draw = new Function(
    "Path2D",
    "createCanvas",
    "film",
    sources.map(read).join("\n;\n") + "\n;return draw",
  )(Path2D, createCanvas, film);
  const canvas = createCanvas(w, h),
    ctx = canvas.getContext("2d");
  fs.mkdirSync("out", { recursive: true });
  const dir = fs.mkdtempSync(
    path.join("out", "cause-" + first + "-" + last + "-"),
  );
  const output = path.join(dir, "silent.mp4");
  // Keep all temporary frames separate from the captioned master cache.
  const tmp = fs.mkdtempSync(path.join(dir, "frames-"));
  try {
    for (let f = first; f <= last; f++) {
      ctx.save();
      ctx.clearRect(0, 0, w, h);
      draw(canvas, f, false);
      ctx.restore();
      fs.writeFileSync(
        path.join(tmp, f - first + ".jpg"),
        canvas.toBuffer("image/jpeg", 94),
      );
    }
    cp.execFileSync(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-n",
        "-framerate",
        String(fps),
        "-start_number",
        "0",
        "-i",
        path.join(tmp, "%d.jpg"),
        "-an",
        "-frames:v",
        String(last - first + 1),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "17",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        output,
      ],
      { stdio: "inherit" },
    );
    const { streams } = JSON.parse(
      cp.execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-count_frames",
          "-show_entries",
          "stream=codec_type,width,height,avg_frame_rate,nb_read_frames",
          "-of",
          "json",
          output,
        ],
        { encoding: "utf8" },
      ),
    );
    const [v] = streams,
      [a, b] = (v?.avg_frame_rate || "").split("/").map(Number);
    if (
      streams.length !== 1 ||
      v.codec_type !== "video" ||
      v.width !== w ||
      v.height !== h ||
      a / b !== fps ||
      Number(v.nb_read_frames) !== last - first + 1
    )
      throw Error("Preview stream check failed");
    console.log(
      JSON.stringify({
        output,
        first,
        last,
        width: w,
        height: h,
        frames: last - first + 1,
        fps,
      }),
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
