// Lightweight zero-dependency WebAudio synthesizer for tactile feedback.
let ctx = null;
let enabled = true;

export function setSoundEnabled(value) {
  enabled = Boolean(value);
}

function play(notes) {
  if (!enabled) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!ctx) ctx = new Ctx();
    if (ctx.state === 'suspended') ctx.resume();
    const now = ctx.currentTime;
    for (const [freq, delay, dur, gain, type = 'sine'] of notes) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);
      env.gain.setValueAtTime(0.0001, now + delay);
      env.gain.exponentialRampToValueAtTime(gain, now + delay + 0.014);
      env.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc.connect(env);
      env.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + dur + 0.02);
    }
  } catch {
    /* Optional audio silently degrades when blocked by browser autoplay rules. */
  }
}

export const sfx = {
  click: () => play([[580, 0, .06, .04, 'triangle']]),
  tick: () => play([[740, 0, .045, .042, 'triangle']]),
  pop: (pitch = 520) => play([[pitch, 0, .09, .055, 'sine'], [pitch * 1.25, .035, .08, .03, 'sine']]),
  pour: () => play([[320, 0, .08, .04, 'sine'], [410, .05, .09, .045, 'sine'], [510, .11, .09, .035, 'sine']]),
  fizz: () => play([[980, 0, .07, .025, 'triangle'], [1240, .05, .08, .028, 'triangle'], [860, .1, .09, .024, 'triangle'], [1380, .16, .08, .022, 'sine']]),
  bump: (intensity = 0.5) => {
    const g = Math.min(0.055, Math.max(0.012, intensity * 0.04));
    play([[170 + intensity * 120, 0, .06, g, 'triangle']]);
  },
  wrong: () => play([[260, 0, .1, .045, 'triangle'], [215, .07, .12, .04, 'triangle']]),
  combo: (streak = 1) => {
    const base = 440 * Math.pow(1.06, Math.min(streak, 10));
    play([[base, 0, .12, .055, 'triangle'], [base * 1.25, .07, .16, .055, 'sine']]);
  },
  win: () => play([
    [523.25, 0, .18, .065, 'triangle'],
    [659.25, .08, .2, .065, 'triangle'],
    [783.99, .16, .24, .07, 'triangle'],
    [1046.5, .25, .36, .075, 'sine']
  ])
};
