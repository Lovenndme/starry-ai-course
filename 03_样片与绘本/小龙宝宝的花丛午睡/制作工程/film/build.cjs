const fs = require("node:fs"),
  cp = require("node:child_process"),
  crypto = require("node:crypto");
const { createCanvas, Path2D } = require("@napi-rs/canvas");
const read = (p) => fs.readFileSync(p, "utf8"),
  cfg = JSON.parse(read("film.json"));
const {
  title,
  credit = "",
  width: W,
  height: H,
  fps,
  frames,
  sources,
  shots = [],
} = cfg;
if (
  !title ||
  ![W, H, fps, frames].every((x) => Number.isInteger(x) && x > 0) ||
  W % 2 ||
  H % 2 ||
  !sources?.length
)
  throw Error("Check film.json");
const film = { title, credit, width: W, height: H, fps, frames },
  sec = frames / fps;
const [mode = "shots", width, lo, hi, stride] = process.argv.slice(2);
async function build() {
  const { images, atlas, data, stamp } = await require("./layers.cjs")(
    cfg.layers,
    mode === "web",
  );
  if (mode === "atlas") {
    fs.mkdirSync("out", { recursive: true });
    fs.writeFileSync("out/atlas.json", JSON.stringify(atlas, null, 2));
    return;
  }
  const code = sources.map(read).join("\n;\n"),
    key = crypto
      .createHash("sha256")
      .update(
        stamp +
          JSON.stringify(film) +
          code +
          read(__filename) +
          process.version +
          process.platform +
          process.arch +
          require("@napi-rs/canvas/package.json").version,
      )
      .digest("hex")
      .slice(0, 16);
  const media = (...args) =>
    cp.execFileSync(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-y", ...args],
      { stdio: "inherit" },
    );
  fs.mkdirSync("out", { recursive: true });
  function audio() {
    if (!fs.existsSync("mix.wav"))
      throw Error("Add the final timed audio in mix.wav");
    const d = Number(
      cp.execFileSync("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "csv=p=0",
        "mix.wav",
      ]),
    );
    if (!Number.isFinite(d) || Math.abs(d - sec) > 1 / fps)
      throw Error("Audio duration must match film");
  }
  if (mode === "web") {
    const chapters = cfg.chapters ?? [];
    if (!Array.isArray(chapters)) throw Error("Expected chapters array");
    chapters.forEach((c,i)=>{
      if (!c || !Number.isInteger(c.frame) || c.frame<0 || c.frame>=frames ||
          (i===0 ? c.frame!==0 : c.frame<=chapters[i-1].frame) ||
          typeof c.title!=="string" || !c.title.trim()) throw Error("Invalid chapter "+(i+1));
    });
    audio();
    media(
      "-i",
      "mix.wav",
      "-af",
      "apad",
      "-t",
      String(sec),
      "-b:a",
      "160k",
      "out/music.mp3",
    );
    const html = (x) =>
      String(x)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    const tags = {
      CHAPTERS: JSON.stringify(chapters).replaceAll("<", "\\u003c"),
      ATLAS: JSON.stringify(atlas).replaceAll("<", "\\u003c"),
      IMAGES: JSON.stringify(data).replaceAll("<", "\\u003c"),
      TITLE: html(title),
      CREDIT: html(credit),
      W,
      H,
      SEC: sec,
      FPS: fps,
      LAST: frames - 1,
      SPEC: JSON.stringify(film).replaceAll("<", "\\u003c"),
      CODE: code.replace(/<\/script/gi, "<\\/script"),
      AUDIO: fs.readFileSync("out/music.mp3").toString("base64"),
    };
    fs.writeFileSync(
      "out/movie.html",
      read("page.html").replace(/@@([A-Z]+)@@/g, (_, x) => tags[x]),
    );
    console.log("out/movie.html");
    process.exit();
  }
  if (!["shots", "range", "video", "trace"].includes(mode))
    throw Error("Use shots, range, trace, web or video");
  const w = Number(width ?? (mode === "trace" ? 640 : W)),
    h = Math.round((w * H) / W / 2) * 2;
  if (!Number.isInteger(w) || w < 2 || w % 2 || h < 2)
    throw Error("Use a positive even width");
  film.images = images;
  film.atlas = atlas;
  const draw = new Function(
    "Path2D",
    "createCanvas",
    "film",
    code + "\n;return draw",
  )(Path2D, createCanvas, film);
  const folder = "out/cache-" + key + "-" + w,
    canvas = createCanvas(w, h),
    checks = [];
  fs.mkdirSync(folder, { recursive: true });
  const indices = (a, b, k) => {
    if (
      ![a, b, k].every(Number.isInteger) ||
      a < 0 ||
      a >= b ||
      b > frames ||
      k < 1
    )
      throw Error("Invalid frame range");
    return Array.from({ length: Math.ceil((b - a) / k) }, (_, i) => a + i * k);
  };
  const ids =
    mode === "shots"
      ? shots
      : mode === "range"
        ? indices(+(lo ?? 0), +(hi ?? frames), +(stride ?? 1))
        : indices(0, frames, 1);
  if (
    !ids.length ||
    ids.some((i) => !Number.isInteger(i) || i < 0 || i >= frames)
  )
    throw Error("Supply valid zero-based shot frames");
  if (mode === "video") audio();
  if (mode === "shots") fs.mkdirSync("out/shots-" + w, { recursive: true });
  let rendered = 0;
  for (const i of ids) {
    const file = folder + "/" + i + ".jpg";
    if (mode === "trace" || !fs.existsSync(file) || process.env.FORCE === "1") {
      const ctx = canvas.getContext("2d");
      ctx.save();
      ctx.clearRect(0, 0, w, h);
      const state = draw(canvas, i, true);
      ctx.restore();
      rendered++;
      if (mode === "trace") {
        if (!state) throw Error("Return motion data from draw for trace mode");
        checks.push({ frame: i, state });
        continue;
      }
      const tmp = file + "." + process.pid + ".tmp";
      fs.writeFileSync(tmp, canvas.toBuffer("image/jpeg", 95));
      fs.renameSync(tmp, file);
    }
    if (mode === "shots")
      fs.copyFileSync(file, "out/shots-" + w + "/" + i + ".jpg");
  }
  if (mode === "trace")
    fs.writeFileSync(
      "out/trace.json",
      JSON.stringify(checks, (_, v) => {
        if (typeof v === "number" && !Number.isFinite(v))
          throw Error("Nonfinite trace");
        return v;
      }),
    );
  if (mode === "video") {
    media(
      "-framerate",
      String(fps),
      "-start_number",
      "0",
      "-i",
      folder + "/%d.jpg",
      "-i",
      "mix.wav",
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c:v",
      "libx264",
      "-crf",
      "16",
      "-preset",
      "fast",
      "-pix_fmt",
      "yuv420p",
      "-af",
      "apad",
      "-t",
      String(sec),
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-movflags",
      "+faststart",
      "out/movie-" + w + ".mp4",
    );
  }
  console.log({ mode, folder, rendered, total: ids.length, seconds: sec });
}
build().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
