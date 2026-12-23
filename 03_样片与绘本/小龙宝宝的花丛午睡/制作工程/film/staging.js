// Coordinates are in the parent's logical space. Compose point() up the joint chain if needed.
const Staging = (() => {
  function pose(
    x,
    y,
    w,
    h,
    { ax = 0.5, ay = 0.5, angle = 0, sx = 1, sy = 1 } = {},
  ) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    function point(u, v) {
      const dx = (u - ax) * w * sx,
        dy = (v - ay) * h * sy;
      return [x + c * dx - s * dy, y + s * dx + c * dy];
    }
    function paint(ctx, local) {
      ctx.save();
      try {
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.scale(sx, sy);
        ctx.translate(-ax * w, -ay * h);
        local(ctx, w, h);
      } finally {
        ctx.restore();
      }
    }
    return { point, paint };
  }
  function layer(ctx, id, x, y, w, opts) {
    const a = film.atlas[id];
    if (!a) throw Error("Unknown layer " + id);
    const p = pose(x, y, w, (w * a.h) / a.w, opts);
    p.paint(ctx, (g, width, height) =>
      g.drawImage(film.images[id], a.x, a.y, a.w, a.h, 0, 0, width, height),
    );
    return p;
  }
  // Evaluate both attachment points at this frame. Remain locked outside the interval.
  function transfer(frame, start, end, from, to, lift = 0) {
    if (!(end > start)) throw Error("Invalid handoff interval");
    if (frame <= start) return from.slice();
    if (frame >= end) return to.slice();
    const p = (frame - start) / (end - start),
      u = p * p * (3 - 2 * p);
    return [
      from[0] + (to[0] - from[0]) * u,
      from[1] + (to[1] - from[1]) * u - 4 * lift * p * (1 - p),
    ];
  }
  // Both scene callbacks paint complete backgrounds. Record diagnostics only for the dominant shot.
  function wipe(
    ctx,
    p,
    before,
    after,
    edge,
    { reverse = false, angle = 0, margin = 320 } = {},
  ) {
    const { width: w, height: h } = film;
    if (p <= 0) return before();
    if (p >= 1) return after();
    const pad = margin + (Math.abs(Math.tan(angle)) * h) / 2;
    const x = -pad + (reverse ? 1 - p : p) * (w + 2 * pad),
      span = 4 * (w + h + pad);
    function local(fn) {
      ctx.save();
      try {
        ctx.translate(x, h / 2);
        ctx.rotate(angle);
        return fn();
      } finally {
        ctx.restore();
      }
    }
    ctx.save();
    let left;
    try {
      left = before();
    } finally {
      ctx.restore();
    }
    const right = local(() => {
      ctx.beginPath();
      ctx.rect(reverse ? 0 : -span, -span, span, 2 * span);
      ctx.clip();
      ctx.rotate(-angle);
      ctx.translate(-x, -h / 2);
      return after();
    });
    local(() => edge(ctx, p));
    return p < 0.5 ? left : right;
  }
  return { pose, layer, transfer, wipe };
})();
