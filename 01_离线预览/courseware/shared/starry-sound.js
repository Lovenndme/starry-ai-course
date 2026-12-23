/* 造梦片场 · 配乐和音效
 * 全部当场合成，不带任何音频文件；跟着放映引擎的时间走，拖到哪就从哪响。
 * 配乐：整部片子一个调、一个拍子，正好在最后一段结束时落到主和弦；每一幕按气氛换乐器。
 */
(function (root) {
  'use strict';

  function StarrySoundEngine(root) {
    const { PI, sin, exp, pow, min, max, floor, round, random, abs } = Math, TAU = PI * 2;
    const AC = root.AudioContext || root.webkitAudioContext, KEY = 'starry_sound_off';
    let ctx, out, music, fx, echo, tape = null, muted = false;
    try { muted = root.localStorage.getItem(KEY) === '1'; } catch (e) { /* 隐私模式：默认有声 */ }
    const hz = (m) => 440 * pow(2, (m - 69) / 12);
    const hash = (n) => { const x = sin(n * 127.1 + 311.7) * 43758.5453; return x - floor(x); };

    /* ───────────── 1. 调音台 ───────────── */
    const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    function open(context) {
      if (ctx && !context) { if (ctx.state === 'suspended') ctx.resume(); return true; }
      if (!context && !AC) return false;
      ctx = context || new AC();
      samples = {};
      const squeeze = ctx.createDynamicsCompressor(); squeeze.threshold.value = -16; squeeze.ratio.value = 5; squeeze.attack.value = 0.004; squeeze.release.value = 0.2; squeeze.connect(ctx.destination);
      out = gain(muted ? 0 : 0.9, squeeze);
      music = gain(0.8, out); fx = gain(1, out);
      echo = ctx.createConvolver(); // 一点点房间感
      const n = floor(ctx.sampleRate * 1.3), ir = ctx.createBuffer(2, n, ctx.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let low = 0; for (let i = 0; i < n; i++) { low += ((random() * 2 - 1) - low) * 0.45; d[i] = low * pow(1 - i / n, 3.2) * (i < 500 ? i / 500 : 1); } }
      echo.buffer = ir; echo.connect(gain(0.32, out));
      if (!context && ctx.state === 'suspended') ctx.resume();
      return true;
    }

    /* ───────────── 2. 乐器 ───────────── */
    let samples = {};
    function sample(id, seconds, fill) {
      if (samples[id]) return samples[id];
      const n = floor(ctx.sampleRate * seconds), b = ctx.createBuffer(1, n, ctx.sampleRate); fill(b.getChannelData(0), ctx.sampleRate, n);
      return (samples[id] = b);
    }
    const partials = (list, attack = 0.002) => (d, sr, n) => { // 敲出来的声音：几个泛音各自衰减
      for (const [ratio, amp, decay] of list) for (let i = 0, w = (TAU * hz(72) * ratio) / sr; i < n; i++) d[i] += sin(w * i) * amp * exp(-i / (sr * decay));
      const a = sr * attack; for (let i = 0; i < a; i++) d[i] *= i / a; const e = sr * 0.02; for (let i = 0; i < e; i++) d[n - 1 - i] *= i / e;
    };
    const TUNED = {
      bell: [1.8, partials([[1, 0.6, 0.5], [2.756, 0.2, 0.26], [5.404, 0.1, 0.12]])],
      box: [2.2, partials([[1, 0.55, 0.75], [2.01, 0.16, 0.4], [4.07, 0.13, 0.16], [6.3, 0.05, 0.06]])],
      marimba: [0.9, partials([[1, 0.8, 0.22], [3.93, 0.2, 0.07], [9.4, 0.06, 0.025]], 0.003)],
      bass: [1.2, partials([[1, 0.8, 0.32], [2, 0.26, 0.2], [3, 0.08, 0.1]], 0.006)],
      keys: [2.6, partials([[1, 0.6, 0.8], [2, 0.2, 0.55], [3, 0.08, 0.3], [4.01, 0.03, 0.2]], 0.004)],
    };
    function play(buffer, t, to, g, rate = 1) { const s = ctx.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate; s.connect(gain(g, to)); s.start(max(t, ctx.currentTime)); live.push(s); return s; }
    function strike(name, midi, t, g, bus) { const [sec, fill] = TUNED[name], b = sample(name, sec, fill); play(b, t, bus, g, hz(midi) / hz(72)); }
    function string(midi, t, g, bus) { // 尤克里里：一小段噪声在弦上来回跑
      const b = sample('uke' + midi, 1.5, (d, sr, n) => {
        const p = sr / hz(midi) - 0.5, N = floor(p), f = p - N, ring = new Float32Array(N + 1); let prev = 0, seed = midi;
        for (let i = 0; i <= N; i++) { const w = hash(seed++) * 2 - 1; ring[i] = prev = prev * 0.45 + w * 0.55; }
        let k = 0, last = 0; for (let i = 0; i < n; i++) { const a = ring[k], c = ring[(k + 1) % (N + 1)], v = a * f + c * (1 - f); d[i] = v * min(1, i / 40) * min(1, (n - i) / 900); ring[k] = (v * 0.5 + last * 0.5) * 0.9935; last = v; k = (k + 1) % (N + 1); }
      });
      play(b, t, bus, g);
    }
    const noiseBuf = () => sample('noise', 2, (d, sr, n) => { for (let i = 0; i < n; i++) d[i] = random() * 2 - 1; });

    /* 会滑动的音：f、g 都是 [时间比例, 数值] 的折线 */
    function tone(t, d, f, g, { type = 'sine', bus = fx, lp = 0, vib = 0, rate = 6, wet = 0 } = {}) {
      const o = ctx.createOscillator(), a = gain(0); o.type = type; t = max(t, ctx.currentTime);
      const line = (p, pts, floorAt) => { pts = typeof pts === 'number' ? [[0, pts]] : pts; p.setValueAtTime(max(floorAt, pts[0][1]), t + pts[0][0] * d); for (const [u, v] of pts.slice(1)) p.linearRampToValueAtTime(max(floorAt, v), t + u * d); };
      line(o.frequency, f, 1); line(a.gain, typeof g === 'number' ? [[0, 0], [min(0.3, 0.01 / d), g], [1, 0]] : g, 0);
      if (vib) { const l = ctx.createOscillator(), k = gain(vib, o.frequency); l.frequency.value = rate; l.connect(k); l.start(t); l.stop(t + d + 0.05); live.push(l); }
      let tail = o; if (lp) { const q = ctx.createBiquadFilter(); q.type = 'lowpass'; q.frequency.value = lp; o.connect(q); tail = q; }
      tail.connect(a); a.connect(bus); if (wet) a.connect(gain(wet, echo));
      o.start(t); o.stop(t + d + 0.05); live.push(o); return a;
    }
    /* 会变色的噪声：风、纸、布、嚼东西都是它 */
    function hiss(t, d, f, g, { type = 'bandpass', q = 0.9, bus = fx } = {}) {
      const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), a = gain(0); t = max(t, ctx.currentTime); s.buffer = noiseBuf(); s.loop = true; b.type = type; b.Q.value = q;
      const line = (p, pts, floorAt) => { pts = typeof pts === 'number' ? [[0, pts]] : pts; p.setValueAtTime(max(floorAt, pts[0][1]), t + pts[0][0] * d); for (const [u, v] of pts.slice(1)) p.linearRampToValueAtTime(max(floorAt, v), t + u * d); };
      line(b.frequency, f, 20); line(a.gain, typeof g === 'number' ? [[0, 0], [min(0.3, 0.006 / d), g], [1, 0]] : g, 0);
      s.connect(b); b.connect(a); a.connect(bus); s.start(t, random()); s.stop(t + d + 0.05); live.push(s);
    }

    /* ───────────── 3. 音效 ───────────── */
    const run = (t, n, gap, fn) => { for (let i = 0; i < n; i++) fn(t + i * gap, i); };
    let tonic = 60;
    const SFX = {
      step: (t, d, n, k) => run(t + 0.08, n || max(2, round(d * 2.4)), d / (n || max(2, round(d * 2.4))), (s, i) => { tone(s, 0.09, [[0, i % 2 ? 190 : 165], [1, 90]], 0.2 * k); hiss(s, 0.05, 900, 0.07 * k); }),
      run: (t, d, n, k) => run(t + 0.05, max(3, round(d * 5.5)), d / max(3, round(d * 5.5)), (s, i) => { tone(s, 0.07, [[0, i % 2 ? 260 : 225], [1, 120]], 0.16 * k); hiss(s, 0.04, 1400, 0.06 * k); }),
      boing: (t, d, n, k) => run(t, n || max(1, min(5, round(d / 0.55))), d / (n || max(1, min(5, round(d / 0.55)))), (s, i) => tone(s + 0.1, 0.42, [[0, 190], [0.2, 420], [0.34, 300], [0.5, 450], [0.66, 350], [0.8, 440], [1, 390]].map(([u, v]) => [u, v * (1 + 0.06 * (i % 3))]), [[0, 0], [0.04, 0.17 * k], [0.4, 0.09 * k], [1, 0]], { type: 'triangle', lp: 1800 })),
      engine: (t, d, n, k) => { const a = tone(t, d + 0.15, [[0, 62], [0.3, 124], [0.55, 104], [0.85, 128], [1, 66]], [[0, 0], [0.08, 0.13 * k], [0.8, 0.1 * k], [1, 0]], { type: 'sawtooth', lp: 480 }); const l = ctx.createOscillator(); l.frequency.value = 19; l.connect(gain(0.05, a.gain)); l.start(max(t, ctx.currentTime)); l.stop(t + d + 0.2); live.push(l); },
      whoosh: (t, d, n, k) => hiss(t, max(0.45, d), [[0, 380], [0.45, 1700], [1, 480]], [[0, 0], [0.45, 0.2 * k], [1, 0]]),
      slide: (t, d, n, k) => { hiss(t, d, [[0, 1500], [1, 600]], [[0, 0], [0.2, 0.1 * k], [1, 0]]); tone(t, d, [[0, 760], [1, 420]], [[0, 0], [0.1, 0.05 * k], [1, 0]]); },
      spin: (t, d, n, k) => { tone(t, d, [[0, 420], [0.5, 900], [1, 460]], [[0, 0], [0.2, 0.07 * k], [0.8, 0.06 * k], [1, 0]], { type: 'triangle', vib: 60, rate: 9 }); hiss(t, d, [[0, 500], [0.5, 1500], [1, 500]], [[0, 0], [0.5, 0.1 * k], [1, 0]]); },
      rattle: (t, d, n, k) => run(t, round(d * 16), 1 / 16, (s, i) => tone(s, 0.035, 700 + hash(i) * 500, 0.08 * k, { type: 'triangle' })),
      tick: (t, d, n, k) => run(t + 0.05, n || 2, d / (n || 2), (s, i) => strike('marimba', tonic + (i % 2 ? 19 : 24), s, 0.22 * k, fx)),
      chirp: (t, d, n, k) => run(t + 0.05, 2, 0.16, (s) => tone(s, 0.12, [[0, 1250], [0.6, 2100], [1, 1700]], 0.07 * k)),
      shimmer: (t, d, n, k) => run(t, max(4, round(d * 6)), d / max(4, round(d * 6)), (s, i) => strike('box', tonic + 24 + [0, 7, 4, 12, 9, 14, 7, 16][i % 8], s, 0.085 * k, fx)),
      /* 说话：听不出说的什么，只听得出是谁在说；一个角色一个声音，句尾往下落 */
      talk: (t, d, n, k, v = 0) => { const low = [330, 410, 280, 480, 370, 250][v % 6]; run(t + 0.05, max(3, floor(d * 5.2)), 1 / 5.2, (s, i) => { const r = hash(i * 3.1 + v * 7 + floor(t * 3)); if (r < 0.18) return; const f = low * (0.86 + r * 0.42) * (i > d * 5.2 - 2 ? 0.8 : 1); tone(s, 0.15, [[0, f * 0.9], [0.3, f * 1.14], [1, f * 0.88]], [[0, 0], [0.12, 0.13 * k], [0.6, 0.09 * k], [1, 0]], { type: 'triangle', lp: 1700 }); tone(s, 0.13, [[0, f * 2.1], [0.4, f * 2.7], [1, f * 2]], [[0, 0], [0.2, 0.03 * k], [1, 0]]); }); },
      honk: (t, d, n, k) => run(t + 0.04, n > 1 ? n : 2, d / (n > 1 ? n : 2), (s, i) => [392, 494].forEach((f) => tone(s, i ? 0.3 : 0.17, f, [[0, 0], [0.08, 0.075 * k], [0.8, 0.065 * k], [1, 0]], { type: 'sawtooth', lp: 1900 }))),
      dance: (t, d, n, k) => { const m = max(4, 2 * round(d * 1.15)), gap = d / m; run(t, m, gap, (s, i) => { if (i % 2) hiss(s, 0.07, 1900, 0.2 * k, { q: 0.9 }); else tone(s, 0.12, [[0, 150], [1, 70]], 0.24 * k); strike('marimba', tonic + 12 + [0, 7, 4, 9, 7, 12, 9, 4][i % 8], s, 0.17 * k, fx); hiss(s + gap / 2, 0.04, 6200, 0.05 * k, { type: 'highpass' }); }); },
      sit: (t, d, n, k) => { tone(t + d * 0.42, 0.14, [[0, 210], [1, 95]], 0.2 * k); hiss(t + d * 0.42, 0.12, [[0, 800], [1, 350]], 0.1 * k); },
      swim: (t, d, n, k) => run(t, max(2, round(d * 1.7)), d / max(2, round(d * 1.7)), (s, i) => { hiss(s, 0.42, [[0, 420], [0.45, 1250], [1, 380]], [[0, 0], [0.4, 0.13 * k], [1, 0]], { q: 1.1 }); tone(s + 0.2, 0.09, [[0, 420 + 120 * (i % 3)], [1, 900 + 160 * (i % 2)]], 0.06 * k); }),
      blip: (t, d, n, k) => run(t + 0.1, max(3, round(d * 3)), d / max(3, round(d * 3)), (s, i) => tone(s + hash(i) * 0.1, 0.08, [[0, 380 + 220 * hash(i * 3)], [1, 980 + 420 * hash(i * 5)]], 0.075 * k)),
      rain: (t, d, n, k) => { hiss(t, d + 0.4, [[0, 2600], [0.5, 3100], [1, 2500]], [[0, 0], [min(0.3, 0.5 / d), 0.05 * k], [0.85, 0.05 * k], [1, 0]], { q: 0.35 }); run(t + 0.2, round(d * 7), 1 / 7, (s, i) => tone(s + hash(i * 1.9) * 0.12, 0.04, [[0, 1500 + 900 * hash(i)], [1, 800]], 0.022 * k)); },
      thunder: (t, d, n, k) => run(t + 0.24, max(1, floor(d / 1.3)), d / max(1, floor(d / 1.3)), (s) => { hiss(s, 0.12, [[0, 3800], [1, 900]], [[0, 0], [0.05, 0.3 * k], [1, 0]], { q: 0.5 }); hiss(s + 0.05, 1.5, [[0, 210], [0.3, 120], [1, 60]], [[0, 0], [0.05, 0.5 * k], [0.25, 0.26 * k], [0.45, 0.34 * k], [1, 0]], { type: 'lowpass', q: 0.6 }); }),
      firework: (t, d, n, k) => run(t, max(1, round(d * 1.7)), 1 / 1.7, (s, i) => { tone(s, 0.42, [[0, 700], [1, 1900]], [[0, 0], [0.3, 0.035 * k], [1, 0]]); tone(s + 0.46, 0.28, [[0, 170], [1, 55]], 0.2 * k); hiss(s + 0.46, 0.5, [[0, 2400], [1, 500]], [[0, 0], [0.04, 0.18 * k], [1, 0]], { q: 0.5 }); run(s + 0.62, 7, 0.06, (c, j) => hiss(c + hash(j + i) * 0.04, 0.03, 4200 + 1800 * hash(j), 0.09 * k, { q: 1.6 })); }),
      crackle: (t, d, n, k) => { hiss(t, d + 0.2, 480, [[0, 0], [0.2, 0.07 * k], [0.85, 0.06 * k], [1, 0]], { type: 'lowpass', q: 0.4 }); run(t + 0.1, round(d * 9), 1 / 9, (s, i) => hiss(s + hash(i * 2.3) * 0.09, 0.03, 1800 + 2600 * hash(i), 0.13 * hash(i * 7) * k, { q: 1.4 })); },
      flap: (t, d, n, k) => run(t, max(2, round(d * 6.2)), 1 / 6.2, (s) => hiss(s, 0.11, [[0, 500], [0.4, 1100], [1, 400]], [[0, 0], [0.35, 0.16 * k], [1, 0]])),
      yawn: (t, d, n, k) => tone(t, d, [[0, 300], [0.4, 520], [0.6, 500], [1, 230]], [[0, 0], [0.3, 0.1 * k], [0.7, 0.08 * k], [1, 0]], { type: 'triangle', lp: 1100, vib: 7 }),
      munch: (t, d, n, k) => run(t + 0.12, n || max(3, round(d * 3)), d / (n || max(3, round(d * 3))), (s, i) => { hiss(s, 0.09, [[0, 1900 + 300 * (i % 2)], [1, 900]], 0.24 * k, { q: 1.6 }); tone(s, 0.06, [[0, 240], [1, 150]], 0.1 * k); }),
      wind: (t, d, n, k) => hiss(t, d + 0.3, [[0, 300], [0.3, 900], [0.55, 520], [0.8, 1000], [1, 350]], [[0, 0], [0.3, 0.2 * k], [0.6, 0.13 * k], [0.8, 0.18 * k], [1, 0]], { q: 1.4 }),
      sneeze: (t, d, n, k) => { tone(t, d * 0.52, [[0, 330], [0.3, 380], [0.45, 360], [1, 640]], [[0, 0], [0.12, 0.08 * k], [0.4, 0.03 * k], [0.9, 0.11 * k], [1, 0]], { type: 'triangle', lp: 1500, vib: 8, rate: 9 }); hiss(t + d * 0.55, 0.36, [[0, 3600], [0.2, 2200], [1, 700]], [[0, 0], [0.03, 0.5 * k], [0.25, 0.2 * k], [1, 0]], { q: 0.6 }); tone(t + d * 0.55, 0.3, [[0, 760], [0.25, 520], [1, 210]], [[0, 0], [0.04, 0.2 * k], [1, 0]], { type: 'triangle', lp: 2000 }); },
      giggle: (t, d, n, k) => run(t + 0.05, max(4, round(d * 4.6)), 1 / 4.6, (s, i) => tone(s, 0.13, [[0, 560 + 90 * ((i * 2) % 3)], [0.3, 760 + 90 * ((i * 2) % 3)], [1, 520]], 0.09 * k, { type: 'triangle', lp: 2200 })),
      aww: (t, d, n, k) => { tone(t + 0.05, 0.4, [[0, hz(tonic + 9)], [1, hz(tonic + 8.6)]], [[0, 0], [0.15, 0.1 * k], [1, 0]], { type: 'triangle', lp: 900, vib: 5 }); tone(t + 0.45, 0.75, [[0, hz(tonic + 5)], [1, hz(tonic + 4)]], [[0, 0], [0.1, 0.1 * k], [1, 0]], { type: 'triangle', lp: 800, vib: 7 }); },
      gasp: (t, d, n, k) => { hiss(t, 0.22, [[0, 900], [1, 2600]], [[0, 0], [0.7, 0.16 * k], [1, 0]]); tone(t, 0.2, [[0, 480], [1, 1050]], 0.09 * k, { type: 'triangle' }); strike('marimba', tonic + 24, t + 0.02, 0.2 * k, fx); },
      cheer: (t, d, n, k) => { run(t, 4, 0.09, (s, i) => strike('bell', tonic + 12 + [0, 4, 7, 12][i], s, 0.13 * k, fx)); run(t + 0.1, round(d * 13), 1 / 13, (s, i) => hiss(s + hash(i + t) * 0.05, 0.05, 1500 + hash(i * 3) * 900, (0.05 + hash(i * 7) * 0.06) * k, { q: 1.2 })); },
      snore: (t, d, n, k) => run(t + 0.6, max(1, floor(d / 2.7)), 2.7, (s) => { hiss(s, 1.1, [[0, 260], [1, 480]], [[0, 0], [0.7, 0.13 * k], [1, 0]], { q: 2 }); tone(s + 1.3, 0.9, [[0, 340], [1, 240]], [[0, 0], [0.3, 0.035 * k], [1, 0]]); }),
      fall: (t, d, n, k) => { tone(t, 0.45, [[0, 980], [1, 260]], [[0, 0], [0.1, 0.09 * k], [1, 0]], { type: 'triangle' }); tone(t + 0.42, 0.2, [[0, 150], [1, 60]], 0.34 * k); hiss(t + 0.42, 0.12, 500, 0.2 * k); },
      grow: (t, d, n, k) => tone(t, d, [[0, 260], [0.25, 420], [0.35, 390], [0.6, 620], [0.7, 580], [1, 900]], [[0, 0], [0.1, 0.1 * k], [0.8, 0.1 * k], [1, 0]], { type: 'triangle', lp: 2200, vib: 9, rate: 11 }),
      shrink: (t, d, n, k) => tone(t, d, [[0, 900], [0.3, 600], [0.4, 640], [0.7, 380], [1, 230]], [[0, 0], [0.1, 0.1 * k], [0.8, 0.07 * k], [1, 0]], { type: 'triangle', lp: 2200, vib: 9, rate: 11 }),
      pop: (t, d, n, k) => { tone(t, 0.09, [[0, 320], [1, 980]], 0.24 * k); strike('bell', tonic + 24, t + 0.07, 0.08 * k, fx); },
      poof: (t, d, n, k) => { hiss(t, 0.4, [[0, 1400], [1, 260]], [[0, 0], [0.06, 0.26 * k], [1, 0]], { type: 'lowpass' }); tone(t, 0.25, [[0, 520], [1, 160]], 0.09 * k); },
      melt: (t, d, n, k) => { tone(t, d, [[0, 520], [1, 180]], [[0, 0], [0.2, 0.06 * k], [1, 0]], { vib: 14, rate: 5 }); run(t + 0.3, max(1, round(d * 1.6)), 0.55, (s) => tone(s, 0.08, [[0, 600], [1, 1300]], 0.09 * k)); },
      magic: (t, d, n, k) => run(t, 9, min(0.1, d / 9), (s, i) => strike('box', tonic + 12 + [0, 2, 4, 7, 9, 12, 14, 16, 19][i], s, 0.13 * k, fx)),
      page: (t, d) => { hiss(t, 0.5, [[0, 1500], [0.6, 5200], [1, 2600]], [[0, 0], [0.3, 0.12], [0.5, 0.05], [0.7, 0.13], [1, 0]], { q: 0.7 }); tone(t + 0.42, 0.07, [[0, 220], [1, 110]], 0.1); },
      curtain: (t, d) => hiss(t, max(1.1, d), [[0, 300], [0.5, 1100], [1, 420]], [[0, 0], [0.2, 0.11], [0.45, 0.07], [0.7, 0.13], [1, 0]], { q: 0.5 }),
      fanfare: (t) => { // 当——当当，当！再加一片掌声
        [[0, 0.16, 0], [0.2, 0.12, 0], [0.34, 0.12, 0], [0.5, 1.2, 1]].forEach(([s, d, hi]) => [0, 4, 7, 12].forEach((v, i) => tone(t + s, d, hz(tonic + v + (hi && i === 3 ? 4 : 0)), [[0, 0], [min(0.3, 0.03 / d), 0.055], [0.6, 0.04], [1, 0]], { type: 'sawtooth', lp: 1500, wet: 0.5 })));
        run(t + 0.5, 6, 0.07, (s, i) => strike('bell', tonic + 24 + [0, 4, 7, 12, 16, 19][i], s, 0.1, fx));
        run(t + 0.55, 46, 0.045, (s, i) => hiss(s + hash(i) * 0.04, 0.045, 1200 + hash(i * 5) * 1300, 0.1 * (1 - i / 50) * (0.4 + hash(i * 9)), { q: 1.1 }));
      },
      bells: (t) => [0, 4, 7].forEach((v, i) => strike('box', tonic + 12 + v, t + i * 0.24, 0.2, fx)), // 开场铃
      clap: (t) => { hiss(t, 0.09, 1700, 0.5, { q: 0.8 }); tone(t, 0.06, [[0, 900], [1, 300]], 0.2, { type: 'square', lp: 2500 }); }, // 场记板
      snip: (t) => { hiss(t, 0.045, 4300, 0.13, { q: 1.3 }); hiss(t + 0.05, 0.03, 6400, 0.09, { q: 1.7 }); }, // 剪刀合上一下
      snap: (t) => { hiss(t, 0.05, 2600, 0.16, { q: 0.8 }); strike('marimba', tonic + 24, t, 0.16, fx); },
    };

    /* ───────────── 4. 作曲 ───────────── */
    const LADDER = [0, 2, 4, 7, 9], CHORDS = { 1: [0, 4, 7], 2: [2, 5, 9], 3: [4, 7, 11], 4: [5, 9, 12], 5: [7, 11, 14], 6: [9, 12, 16] };
    const WAYS = { sunny: [1, 5, 6, 4], funny: [1, 4, 1, 5], warm: [1, 6, 4, 5], calm: [1, 3, 4, 5], magic: [4, 5, 3, 6], tense: [6, 4, 6, 5], sad: [6, 3, 4, 1] };
    const TUNES = [ // [拍子, 在五声音阶上走几步]：几句短旋律，重复着用才像一首歌
      [[0, 0], [1, 2], [1.5, 1], [2, 2], [3, 4]], [[0, 2], [0.5, 3], [1, 2], [2, 1], [3, 0], [3.5, 1]],
      [[0, 4], [1.5, 3], [2, 2], [3, 1]], [[0, 0], [0.5, 1], [1, 2], [1.5, 3], [2, 4], [3, 2]], [[0, 3], [1, 2], [2, 3], [2.5, 4], [3, 5]],
    ];
    const notes = (key) => { const r = []; for (let o = 0; o < 3; o++) for (const v of LADDER) r.push(key + 12 + o * 12 + v); return r; };
    /* 一部片子的乐谱：[{t, play(什么时候)}]，按时间排好 */
    function compose(film) {
      const seed = Array.from((film.film.opening || {}).title || film.shots[0].scene.id || 'a').reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7);
      const key = [60, 62, 65, 67][seed % 4], from = film.pre, len = film.end - from, bars = max(1, round(len / 2.3)), bar = len / bars, beat = bar / 4, score = [], ladder = notes(key);
      tonic = key > 64 ? key - 12 : key;
      const add = (t, fn) => score.push({ t, fn });
      const shotAt = (t) => film.shots.reduce((a, s) => (t >= s.t0 - 0.05 ? s : a), film.shots[0]), moodOf = (S) => (S.mood === 'night' ? 'calm' : S.mood);
      let root0 = 1;
      for (let b = 0; b < bars; b++) {
        const t0 = from + b * bar, S = shotAt(t0 + 0.2), mood = moodOf(S), way = WAYS[mood] || WAYS.sunny, last = b === bars - 1, deg = last ? 5 : b === 0 ? 1 : way[b % 4], chord = CHORDS[deg].map((v) => key + v), form = [0, 0, 1, 2][b % 4], tune = TUNES[(seed + form * 2 + (b > 7 ? 1 : 0)) % TUNES.length];
        root0 = chord[0] - 24 < 38 ? chord[0] - 12 : chord[0] - 24;
        const at = (q) => t0 + q * beat, r = root0, moodAt = (q) => moodOf(shotAt(at(q)));
        /* 主旋律：强拍落在和弦里的音 */
        let base = 0, best = 99; ladder.forEach((m, i) => { const d = abs(m - (key + 16)) + (chord.some((c) => (m - c) % 12 === 0) ? 0 : 3); if (d < best) { best = d; base = i; } });
        const quiet = { sad: 1, calm: 1, tense: 1 }[mood];
        tune.forEach(([q, s], i) => {
          if ((quiet && q % 1) || (mood === 'tense' && i % 2) || (last && q > 2)) return;
          let m = ladder[max(0, min(ladder.length - 1, base + s - 1))];
          if (q % 2 === 0 && !chord.some((c) => (m - c) % 12 === 0)) m = ladder.slice().sort((x, y) => abs(x - m) - abs(y - m)).find((x) => chord.some((c) => (x - c) % 12 === 0)) || m;
          const how = { sunny: 'bell', funny: 'marimba', warm: 'keys', calm: 'box', magic: 'box', tense: 'marimba', sad: 'keys' }[moodAt(q)] || 'bell', vol = { bell: 0.2, marimba: 0.36, keys: 0.3, box: 0.26 }[how];
          add(at(q), (t) => { strike(how, mood === 'tense' ? m - 12 : m, t, vol, music); strike(how, mood === 'tense' ? m - 12 : m, t, vol * 0.5, echo); });
        });
        /* 伴奏：跟着气氛换 */
        for (let e = 0; e < 8; e++) {
          const q = e / 2, md = moodAt(q), up = e % 2;
          if (md === 'sunny' || md === 'funny') {
            if ([0, 3, 4, 7, 2].includes(e) || (md === 'funny' && e === 6)) add(at(q), (t) => [chord[0] - (chord[0] > key + 7 ? 12 : 0), chord[1] - (chord[1] > key + 9 ? 12 : 0), chord[2] - (chord[2] > key + 11 ? 12 : 0), chord[0] + (chord[0] > key + 7 ? 0 : 12)].sort((x, y) => (up ? y - x : x - y)).forEach((m, i) => string(m, t + i * 0.012, (up ? 0.11 : 0.15) * (md === 'funny' ? 0.8 : 1), music)));
            if (e % 4 === 0) add(at(q), (t) => strike('bass', e ? r + 7 : r, t, 0.42, music));
            add(at(q), (t) => hiss(t, 0.05, 7000, up ? 0.035 : 0.022, { type: 'highpass', q: 0.4, bus: music }));
            if (e === 2 || e === 6) add(at(q), (t) => strike('marimba', key + 31, t, 0.1, music));
          } else if (md === 'warm' || md === 'calm' || md === 'magic') {
            const arp = [0, 1, 2, 3, 2, 1, 2, 3][e], m = arp === 3 ? chord[0] + 12 : chord[arp];
            add(at(q), (t) => (md === 'warm' ? string(m - 0, t, 0.17, music) : strike('box', m + 12, t, md === 'magic' ? 0.12 : 0.1, music)));
            if (e === 0) add(at(q), (t) => strike('bass', r, t, 0.36, music));
            if (md === 'magic' && e % 2) add(at(q), (t) => strike('box', m + 24, t + beat * 0.25, 0.035, echo));
          } else if (md === 'tense') { // 踮着脚走
            if (!up) add(at(q), (t) => { strike('bass', [r, r + 7, r + 12, r + 7][e / 2], t, 0.46, music); string([r, r + 7, r + 12, r + 7][e / 2] + 12, t, 0.13, music); });
            if (e === 3 || e === 7) add(at(q), (t) => strike('marimba', key + 26, t, 0.12, music));
          } else if (e % 4 === 0) add(at(q), (t) => { strike('keys', r + 12, t, 0.3, music); if (e) strike('keys', chord[1], t, 0.18, music); });
        }
        /* 铺底：长音 */
        if (['calm', 'magic', 'sad', 'warm', 'tense'].includes(mood)) add(t0, (t) => chord.forEach((m, i) => { for (const cents of [-0.05, 0.05]) tone(t, bar * 1.12, hz(m - 12 * (i > 0 && mood !== 'magic') + cents), [[0, 0], [0.22, mood === 'warm' ? 0.016 : 0.024], [0.75, 0.02], [1, 0]], { type: 'triangle', lp: mood === 'sad' ? 700 : 1100, bus: music, wet: 0.5 }); }));
        if (last) add(at(3), (t) => { strike('bass', r, t, 0.4, music); run(t, 3, beat / 3, (s, i) => strike('bell', chord[i] + 12, s, 0.13, music)); });
      }
      if (film.pre) add(0.35, (t) => SFX.bells(t));
      if (film.post) add(film.end + 0.02, (t) => { [key - 12, key - 5, key, key + 4, key + 7, key + 12].forEach((m, i) => string(m, t + i * 0.03, 0.2, music)); strike('bass', key - 24 < 38 ? key - 12 : key - 24, t, 0.5, music); });
      for (const c of film.cues) if (SFX[c.name]) add(c.t, (t) => SFX[c.name](t, c.d || 1, c.n || 0, min(1.25, c.k || 1), c.v || 0));
      return score.sort((a, b) => a.t - b.t);
    }

    /* ───────────── 5. 跟着放映走 ───────────── */
    let now = null, live = [];
    function pump() { // 每 60 毫秒看一眼放到哪了，把后面 0.3 秒该响的安排好
      const j = now; if (!j) return;
      const at = j.stage.time, base = ctx.currentTime;
      while (j.i < j.score.length && j.score[j.i].t < at + 0.3) { const e = j.score[j.i++]; if (e.t > at - 0.12) e.fn(base + max(0.005, e.t - at)); }
      if (live.length > 400) live = live.slice(-300);
    }
    function start(film, time, stage) {
      if (!open()) return;
      stop();
      const score = film._score || (film._score = compose(film)); let i = 0; while (i < score.length && score[i].t < time - 0.02) i++;
      out.gain.cancelScheduledValues(ctx.currentTime); out.gain.setValueAtTime(muted ? 0 : 0.9, ctx.currentTime + 0.005);
      now = { stage, score, i, timer: root.setInterval(pump, 60) }; pump();
    }
    function stop(stage) {
      if (!now || (stage && now.stage !== stage)) return;
      root.clearInterval(now.timer); now = null;
      const t = ctx.currentTime; out.gain.cancelScheduledValues(t); out.gain.setTargetAtTime(0, t, 0.03); // 很快地收住，不会“咔”一声
      const old = live; live = []; root.setTimeout(() => { for (const s of old) try { s.stop(); } catch (e) { /* 已经响完了 */ } if (!now) out.gain.setValueAtTime(muted ? 0 : 0.9, ctx.currentTime); }, 160);
    }

    return {
      start, stop, compose,
      /* 录像时把声音也接出去 */
      tap() { if (!open() || !ctx.createMediaStreamDestination) return null; tape = ctx.createMediaStreamDestination(); out.connect(tape); return tape.stream; },
      untap() { if (tape) { try { out.disconnect(tape); } catch (e) { /* 已经断开 */ } tape = null; } },
      /* 界面上的小声音 */
      sfx(name, d = 0.6) { if (muted || now || !SFX[name] || !open()) return; SFX[name](ctx.currentTime + 0.01, d, 0, 0.8); },
      get muted() { return muted; },
      set muted(v) { muted = !!v; try { root.localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) { /* 记不住也没关系 */ } if (out) out.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.04); },
      /* 不出声地把整部片子算成一段波形：检查用 */
      render(film, rate = 44100) {
        const keep = [ctx, out, music, fx, echo, samples, live], c = new root.OfflineAudioContext(2, floor(film.total * rate), rate); live = [];
        ctx = null; open(c); out.gain.value = 0.9; for (const e of compose(film)) e.fn(max(0, e.t)); const job = c.startRendering();
        [ctx, out, music, fx, echo, samples, live] = keep; return job;
      },
    };
  }

  root.StarrySound = StarrySoundEngine(root);
  root.StarryModules = (root.StarryModules || []).concat({ name: 'StarrySound', make: StarrySoundEngine });
})(typeof self !== 'undefined' ? self : this);
