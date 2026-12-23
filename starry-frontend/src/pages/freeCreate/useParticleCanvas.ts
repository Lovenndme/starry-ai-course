import { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  kind: 'ribbon' | 'star' | 'dot';
  rot: number;
  vr: number;
}

const COLORS = ['#FFD35A', '#5DB3F5', '#A98BFF', '#FF8E86', '#7FE3F0', '#FFFFFF', '#FFB0D0'];

function reducedMotion(): boolean {
  return (
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.reducedMotion === 'true'
  );
}

/**
 * 07B 高潮帧粒子：开场一次彩带爆发 + 持续向上飘的星尘。
 * burstAt 为爆发延时（毫秒），origin 为相对画布的爆发点 [0..1]。
 */
export function useParticleCanvas(burstAt: number, origin: [number, number]) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const calm = reducedMotion();
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = r.width;
      h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const particles: Particle[] = [];
    const rand = (a: number, b: number) => a + Math.random() * (b - a);
    const pick = () => COLORS[Math.floor(Math.random() * COLORS.length)];

    const burst = () => {
      const [ox, oy] = origin;
      for (let i = 0; i < 150; i++) {
        const angle = rand(-Math.PI * 0.95, -Math.PI * 0.05);
        const speed = rand(4, 12);
        particles.push({
          x: ox * w,
          y: oy * h,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          max: rand(70, 140),
          size: rand(4, 9),
          color: pick(),
          kind: i % 3 === 0 ? 'star' : i % 3 === 1 ? 'ribbon' : 'dot',
          rot: rand(0, Math.PI * 2),
          vr: rand(-0.25, 0.25),
        });
      }
    };

    const dust = () => {
      particles.push({
        x: rand(0.2, 0.8) * w,
        y: h * rand(0.55, 0.85),
        vx: rand(-0.3, 0.3),
        vy: rand(-1.3, -0.5),
        life: 0,
        max: rand(90, 160),
        size: rand(2, 4.5),
        color: Math.random() < 0.6 ? '#FFD35A' : '#BFE6FF',
        kind: 'star',
        rot: 0,
        vr: rand(-0.05, 0.05),
      });
    };

    const drawStar = (p: Particle, alpha: number) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      const s = p.size;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.quadraticCurveTo(s * 0.14, -s * 0.14, s, 0);
      ctx.quadraticCurveTo(s * 0.14, s * 0.14, 0, s);
      ctx.quadraticCurveTo(-s * 0.14, s * 0.14, -s, 0);
      ctx.quadraticCurveTo(-s * 0.14, -s * 0.14, 0, -s);
      ctx.fill();
      ctx.restore();
    };

    let raf = 0;
    let frame = 0;
    const start = performance.now();
    let burstDone = false;

    const tick = (now: number) => {
      frame++;
      if (!burstDone && now - start >= burstAt) {
        burstDone = true;
        if (!calm) burst();
      }
      if (!calm && burstDone && frame % 5 === 0 && particles.length < 260) dust();

      ctx.clearRect(0, 0, w, h);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life++;
        if (p.kind !== 'star' || p.size > 4.5) {
          p.vy += 0.16;
          p.vx *= 0.985;
          p.vy *= 0.985;
        }
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        const alpha = Math.max(0, 1 - p.life / p.max);
        if (alpha <= 0 || p.y > h + 20) {
          particles.splice(i, 1);
          continue;
        }
        if (p.kind === 'star') drawStar(p, alpha);
        else if (p.kind === 'ribbon') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size / 2, -p.size * 0.22, p.size * Math.abs(Math.cos(p.rot * 2)) + 1.5, p.size * 0.44);
          ctx.restore();
        } else {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [burstAt, origin]);

  return ref;
}
