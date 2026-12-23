// Use in the ordered project sources when useful. Distances are in world units.
const Motion = (() => {
  const sat = (x) => Math.min(1, Math.max(0, x)),
    sm = (x) => ((x = sat(x)), x * x * (3 - 2 * x)),
    mix = (a, b, p) => a + (b - a) * p;
  const ramp = (t, a, b) => (b === a ? Number(t >= b) : sm((t - a) / (b - a)));
  const pulse = (t, center, width) => Math.exp(-(((t - center) / width) ** 2));
  const random = (id, seed = 1) => {
    const x = Math.sin(id * 12.9898 + seed * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };
  // A normalized damped response with zero initial velocity.
  function spring(t, start, rate = 16, decay = 9) {
    const u = Math.max(0, t - start);
    return (
      1 -
      Math.exp(-decay * u) *
        (Math.cos(rate * u) + (decay / rate) * Math.sin(rate * u))
    );
  }
  function bezier([a, b, c, d], u) {
    const p = sat(u),
      v = 1 - p;
    return a.map(
      (n, j) =>
        n * v ** 3 +
        3 * b[j] * p * v * v +
        3 * c[j] * p * p * v +
        d[j] * p ** 3,
    );
  }
  // Matrix is captured before camera projection, after parent rotations/scales.
  const point = (m, x, y) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f];
  function gait(progress, steps, distance) {
    if (!Number.isInteger(steps) || steps < 1)
      throw Error("steps must be positive");
    const u = steps * sat(progress),
      step = distance / steps;
    function foot(side) {
      if (u === 0 || u === steps)
        return { dx: 0, lift: 0, planted: true, beat: u };
      const off = side > 0 ? 1 : 0,
        k = Math.floor((u - off + 0.36) / 2) * 2 + off,
        p = sm((u - k - 0.36) / 1.28);
      return {
        dx: (k + 2 * p - u) * step,
        lift: Math.sin(Math.PI * p) * sm(u / 0.61) * sm((steps - u) / 0.61),
        planted: p === 0 || p === 1,
        beat: p === 1 ? k + 2 : k,
      };
    }
    return {
      travel: distance * sat(progress),
      phase: u * Math.PI,
      bob: Math.sin(u * Math.PI) ** 2,
      foot,
    };
  }
  // t and beats use the same clock. One interval per riser, then one to close.
  // marks are support centres in world space, with y increasing downward.
  function stairs(
    t,
    beats,
    marks,
    { halfStance, lift, first = -1, lane = 0 } = {},
  ) {
    const end = marks.length - 1;
    if (
      !Number.isFinite(t) ||
      end < 1 ||
      beats.length !== end + 2 ||
      !beats.every((v, i) => Number.isFinite(v) && (!i || v > beats[i - 1])) ||
      !marks.every(
        (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
      ) ||
      ![halfStance, lift, lane].every(Number.isFinite) ||
      halfStance <= 0 ||
      lift < 0 ||
      ![-1, 1].includes(first)
    )
      throw Error("Invalid stair path, stance or beat times");
    let k = 0;
    while (k <= end && t >= beats[k + 1]) k++;
    const p = k > end ? 0 : ramp(t, beats[k], beats[k + 1]);
    const foot = (side) => {
      const moving = k <= end && side === (k % 2 ? -first : first);
      const a = Math.max(0, Math.min(end, k - (moving ? 1 : 0)));
      const b = moving ? Math.min(end, k + 1) : a;
      const at = (i) =>
        marks[i][0] + side * (i === 0 || i === end ? halfStance : lane);
      const arc = moving ? Math.sin(Math.PI * p) : 0;
      return {
        x: mix(at(a), at(b), p),
        y: mix(marks[a][1], marks[b][1], p) - lift * arc,
        planted: !moving || p === 0,
        beat: a,
        arc,
      };
    };
    const left = foot(-1),
      right = foot(1);
    // Keep the root above the unlifted support plane. Add performance bob separately.
    return {
      left,
      right,
      phase: (k + p) * Math.PI,
      centre: [
        (left.x + right.x) / 2,
        (left.y + right.y + lift * (left.arc + right.arc)) / 2,
      ],
    };
  }
  return {
    stairs,
    sat,
    sm,
    mix,
    ramp,
    pulse,
    random,
    spring,
    bezier,
    point,
    gait,
  };
})();
