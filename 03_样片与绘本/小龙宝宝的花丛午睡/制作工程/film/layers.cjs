// Load only the image files explicitly selected by the animator, under the project root.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { loadImage, createCanvas } = require("@napi-rs/canvas");
function bounds(image, threshold) {
  const { width: w, height: h } = image;
  if (threshold == null) return { x: 0, y: 0, w, h };
  if (!Number.isInteger(threshold) || threshold < 0 || threshold > 254)
    throw Error("Expected alpha threshold 0..254");
  const ctx = createCanvas(w, h).getContext("2d");
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  let x = w,
    y = h,
    right = -1,
    bottom = -1;
  for (let k = 3; k < pixels.length; k += 4)
    if (pixels[k] > threshold) {
      const i = (k - 3) / 4,
        px = i % w,
        py = Math.floor(i / w);
      x = Math.min(x, px);
      y = Math.min(y, py);
      right = Math.max(right, px);
      bottom = Math.max(bottom, py);
    }
  if (right < 0) throw Error("Layer has no visible pixels at this threshold");
  return { x, y, w: right + 1 - x, h: bottom + 1 - y };
}
module.exports = async function loadLayers(map = {}, web = false) {
  if (!map || Array.isArray(map) || typeof map !== "object")
    throw Error("layers must map ids to files");
  const images = Object.create(null),
    atlas = Object.create(null),
    data = Object.create(null);
  const digest = crypto.createHash("sha256").update(JSON.stringify(map));
  const base = fs.realpathSync(".");
  for (const [id, entry] of Object.entries(map)) {
    const file = typeof entry === "string" ? entry : entry.path;
    if (
      !file ||
      path.isAbsolute(file) ||
      ["__proto__", "constructor", "prototype"].includes(id)
    )
      throw Error("Invalid layer " + id);
    const filename = fs.realpathSync(file);
    if (
      !filename.startsWith(base + path.sep) ||
      !fs.statSync(filename).isFile()
    )
      throw Error("Layer outside project " + id);
    const bytes = fs.readFileSync(filename);
    const mime =
      bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        ? "png"
        : bytes[0] === 255 && bytes[1] === 216
          ? "jpeg"
          : bytes.toString("ascii", 0, 4) === "RIFF" &&
              bytes.toString("ascii", 8, 12) === "WEBP"
            ? "webp"
            : null;
    if (!mime) throw Error("Use a still PNG, JPEG or WebP for " + id);
    const image = await loadImage(bytes);
    images[id] = image;
    atlas[id] = bounds(image, typeof entry === "string" ? null : entry.trim);
    digest.update(crypto.createHash("sha256").update(bytes).digest());
    if (web)
      data[id] = "data:image/" + mime + ";base64," + bytes.toString("base64");
  }
  digest.update(JSON.stringify(atlas));
  return { images, atlas, data, stamp: digest.digest("hex") };
};
