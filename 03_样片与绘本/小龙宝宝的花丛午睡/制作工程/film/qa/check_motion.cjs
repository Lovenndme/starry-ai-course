// Run in the film folder. Inclusive intervals, in zero-based frames.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const logs = read("out/trace.json"),
  film = read("film.json");
assert.equal(logs.length, film.frames);
logs.forEach((r, i) => assert.equal(r.frame, i));
const tests = film.motionChecks;
assert(Array.isArray(tests) && tests.length, "Declare film.json motionChecks");
const point = (a) =>
  Array.isArray(a) && a.length >= 2 && a.slice(0, 2).every(Number.isFinite);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
for (const {
  from,
  to,
  contact,
  feet,
  track,
  rigid,
  reference,
  span,
  bounds,
  axis,
  avoid,
  gap = 0,
  tolerance = 1,
} of tests) {
  assert(
    Number.isInteger(from) &&
      Number.isInteger(to) &&
      0 <= from &&
      from <= to &&
      to < logs.length,
  );
  assert(Number.isFinite(tolerance) && tolerance >= 0);
  assert.equal([contact, feet, track, rigid, span, avoid].filter(Boolean).length, 1);
  // Compare source landmarks with points recorded AFTER posing. No fitting or
  // rescaling: each segment must keep its length, and handedness must match.
  const cross = ([a,b,c]) =>
    (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
  if (rigid) {
    assert(Array.isArray(rigid) && rigid.length >= 3 &&
      new Set(rigid).size === rigid.length &&
      rigid.every(k => typeof k === "string" && k.length),
      "rigid needs at least three distinct trace fields");
    assert(Array.isArray(reference) && reference.length === rigid.length &&
      reference.every(point), "Expected matching rigid reference coordinates");
    assert(Math.abs(cross(reference)) > 1e-8,
      "First three rigid reference points must be non-collinear");
  }
  if (span || avoid) {
    const keys = span || avoid;
    assert(
      Array.isArray(keys) &&
        keys.length === 2 &&
        keys.every((k) => typeof k === "string" && k.length) &&
        keys[0] !== keys[1],
      "Expected two independent trace fields",
    );
    if (span) {
      assert(
        Array.isArray(bounds) &&
          bounds.length === 2 &&
          bounds.every(Number.isFinite) &&
          bounds[0] <= bounds[1],
        "Invalid bounds",
      );
      assert(
        axis === undefined || axis === "x" || axis === "y",
        "Invalid axis",
      );
    } else assert(Number.isFinite(gap) && gap >= 0, "Invalid clearance");
  }
  const rect = (r) =>
    Array.isArray(r) &&
    r.length === 4 &&
    r.every(Number.isFinite) &&
    r[2] > 0 &&
    r[3] > 0;
  const limit = span || avoid ? 0 : tolerance;
  let failures = 0,
    firstFailure = null;
  let flippedFrames = 0, firstFlip = null;
  let count = 0,
    max = 0,
    worst = from;
  function add(d, i, flipped = false) {
    if (flipped || d > limit) {
      failures++;
      firstFailure ??= i;
    }
    count++;
    if (d > max) {
      max = d;
      worst = i;
    }
  }
  for (let i = from; i <= to; i++) {
    const r = logs[i].state;
    if (rigid) {
      const points = rigid.map(k => r[k]);
      assert(points.every(point), "Missing rigid point at " + i);
      let error = 0;
      for (let a = 1; a < points.length; a++) {
        for (let b = 0; b < a; b++) {
          error = Math.max(error, Math.abs(distance(points[a], points[b]) -
            distance(reference[a], reference[b])));
        }
      }
      const flipped = cross(reference) * cross(points) <= 0;
      if (flipped) {
        flippedFrames++;
        firstFlip ??= i;
      }
      add(error, i, flipped);
    } else if (span) {
      const [a, b] = span.map((k) => r[k]);
      assert(point(a) && point(b), "Missing span point at " + i);
      const j = axis === "x" ? 0 : 1;
      const value = axis ? b[j] - a[j] : distance(a, b);
      add(Math.max(0, bounds[0] - value, value - bounds[1]), i);
    } else if (avoid) {
      const [a, b] = avoid.map((k) => r[k]);
      assert(rect(a) && rect(b), "Expected [x,y,width,height] boxes at " + i);
      const dx = Math.max(b[0] - a[0] - a[2], a[0] - b[0] - b[2]);
      const dy = Math.max(b[1] - a[1] - a[3], a[1] - b[1] - b[3]);
      add(Math.max(0, gap - Math.max(dx, dy)), i);
    } else if (track) {
      const pos = r[track];
      assert(point(pos), "Missing tracked point at " + i);
      if (i > from) add(distance(pos, logs[i - 1].state[track]), i);
    } else if (contact) {
      assert(
        Array.isArray(contact) &&
          contact.length === 2 &&
          contact[0] !== contact[1],
      );
      const [a, b] = contact.map((name) => r[name]);
      assert(point(a) && point(b), "Missing contact point at " + i);
      add(distance(a, b), i);
    } else {
      const feetNow = r[feet],
        prev = logs[i - 1]?.state[feet];
      assert(Array.isArray(feetNow) && feetNow.length, "Missing feet at " + i);
      if (i !== from) assert.equal(feetNow.length, prev.length);
      feetNow.forEach((a, k) => {
        assert(
          point(a) && typeof a[2] === "boolean" && (!a[2] || a[3] != null),
          "Invalid foot at " + i,
        );
        if (i === from || !a[2]) return;
        const b = prev[k];
        if (b[2] && a[3] === b[3]) add(distance(a, b), i);
      });
    }
  }
  assert(count > 0, "No comparable samples in " + from + ".." + to);
  console.log(
    JSON.stringify({
      from,
      to,
      contact,
      feet,
      track,
      rigid,
      firstFlip: rigid ? firstFlip : undefined,
      flippedFrames: rigid ? flippedFrames : undefined,
      span,
      bounds,
      axis,
      avoid,
      gap: avoid ? gap : undefined,
      failures,
      firstFailure,
      count,
      max,
      worst: rigid && max === 0 && firstFlip !== null ? firstFlip : worst,
      tolerance: limit,
    }),
  );
  if (failures) process.exitCode = 1;
}
