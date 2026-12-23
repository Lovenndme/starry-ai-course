import { useEffect, useRef } from 'react';
import type { WorkOptions } from '../domain/freeCreateWorks';

type Mode = 'ready' | 'run' | 'over';

const PALETTE = {
  day: { sky: ['#9ED8FF', '#E3F5FF'], hill: '#9BDB8A', ground: '#F2D39B', line: '#D6AE6A', rock: '#8C7A6B', text: '#2D4A66' },
  night: { sky: ['#141E4E', '#3B4C9A'], hill: '#2E3D78', ground: '#4B4F86', line: '#6C72B4', rock: '#9AA3C8', text: '#FFFFFF' },
  volcano: { sky: ['#4A1D2E', '#E0734A'], hill: '#5B2A30', ground: '#3B2626', line: '#FF7A3C', rock: '#2A1A1A', text: '#FFF1D6' },
  strawberry: { sky: ['#FFB3CC', '#FFE6EE'], hill: '#FF8FB1', ground: '#FFD6E2', line: '#F28AA8', rock: '#C25478', text: '#6A2440' },
  mint: { sky: ['#A6EDE0', '#E6FBF6'], hill: '#5CC2A0', ground: '#D9F2D0', line: '#8CCB9A', rock: '#5B7F6E', text: '#1D5248' },
} as const;

/** 恐龙大冒险：点击或空格起跳躲开石头，可选星星金币、加速、主题背景。 */
export function DinoWork({ options, title }: { options: WorkOptions; title: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const optsRef = useRef(options);
  optsRef.current = options;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = 0;
    let h = 0;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = Math.max(1, r.width);
      h = Math.max(1, r.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let mode: Mode = 'ready';
    let score = 0;
    let best = 0;
    let coins = 0;
    let t = 0;
    let dinoY = 0;
    let vy = 0;
    let obstacles: { x: number; w: number; h: number }[] = [];
    let pickups: { x: number; y: number; got: boolean }[] = [];
    let spawn = 60;
    let spawnCoin = 90;
    let shake = 0;
    const meteors: { x: number; y: number; v: number }[] = [];

    const groundY = () => h * 0.78;
    const scale = () => Math.min(1.25, Math.max(0.6, h / 380));

    const reset = () => {
      score = 0;
      coins = 0;
      obstacles = [];
      pickups = [];
      spawn = 50;
      spawnCoin = 80;
      dinoY = 0;
      vy = 0;
    };

    const jump = () => {
      if (mode !== 'run') {
        reset();
        mode = 'run';
        return;
      }
      if (dinoY === 0) vy = 13.5 * scale();
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        if (document.activeElement && (document.activeElement as HTMLElement).tagName === 'INPUT') return;
        e.preventDefault();
        jump();
      }
    };
    canvas.addEventListener('pointerdown', jump);
    window.addEventListener('keydown', onKey);

    const drawDino = (x: number, y: number, s: number) => {
      const run = mode === 'run' && dinoY === 0 ? Math.sin(t * 0.45) : 0;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(s, s);
      // 尾巴
      ctx.fillStyle = '#58C26A';
      ctx.beginPath();
      ctx.moveTo(-22, -30);
      ctx.quadraticCurveTo(-52, -26, -58, -44);
      ctx.quadraticCurveTo(-40, -36, -18, -44);
      ctx.fill();
      // 腿
      ctx.fillStyle = '#3E9C52';
      ctx.fillRect(-12, -14 + run * 3, 9, 16 - run * 3);
      ctx.fillRect(6, -14 - run * 3, 9, 16 + run * 3);
      // 身体
      ctx.fillStyle = '#58C26A';
      ctx.beginPath();
      ctx.ellipse(0, -32, 26, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#D9F5C8';
      ctx.beginPath();
      ctx.ellipse(6, -26, 14, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      // 背刺
      ctx.fillStyle = '#FFB23C';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-18 + i * 10, -50 + Math.abs(i - 1.5) * 2);
        ctx.lineTo(-13 + i * 10, -60 + Math.abs(i - 1.5) * 3);
        ctx.lineTo(-8 + i * 10, -50 + Math.abs(i - 1.5) * 2);
        ctx.fill();
      }
      // 头
      ctx.fillStyle = '#58C26A';
      ctx.beginPath();
      ctx.ellipse(26, -58, 20, 16, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1F3467';
      ctx.beginPath();
      ctx.ellipse(32, -62, 3.6, mode === 'over' ? 1 : 4.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(33, -64, 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFADB5';
      ctx.beginPath();
      ctx.ellipse(36, -52, 4.5, 2.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1F3467';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(40, -55, 4, 0.2, 1.6);
      ctx.stroke();
      ctx.restore();
    };

    const star = (x: number, y: number, r: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? r * 0.45 : r;
        ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
    };

    let raf = 0;
    const loop = () => {
      t++;
      const o = optsRef.current;
      const p = PALETTE[(o.theme in PALETTE ? o.theme : 'day') as keyof typeof PALETTE] ?? PALETTE.day;
      const s = scale();
      const gy = groundY();
      const speed = (o.fast ? 8.2 : 5.6) * s * (1 + Math.min(score, 1500) / 3000);

      if (mode === 'run') {
        score += 1;
        vy -= 0.75 * s;
        dinoY = Math.max(0, dinoY + vy);
        if (dinoY === 0) vy = 0;
        spawn -= 1;
        if (spawn <= 0) {
          const bh = (26 + Math.random() * 26) * s;
          obstacles.push({ x: w + 20, w: (22 + Math.random() * 18) * s, h: bh });
          spawn = Math.round((70 + Math.random() * 60) / (o.fast ? 1.3 : 1));
        }
        if (o.extra) {
          spawnCoin -= 1;
          if (spawnCoin <= 0) {
            pickups.push({ x: w + 20, y: gy - (60 + Math.random() * 80) * s, got: false });
            spawnCoin = 70 + Math.round(Math.random() * 60);
          }
        }
        obstacles.forEach((ob) => (ob.x -= speed));
        pickups.forEach((pk) => (pk.x -= speed));
        obstacles = obstacles.filter((ob) => ob.x + ob.w > -20);
        pickups = pickups.filter((pk) => pk.x > -20 && !pk.got);
        const dx = w * 0.18;
        const dyTop = gy - dinoY - 70 * s;
        for (const ob of obstacles) {
          if (ob.x < dx + 26 * s && ob.x + ob.w > dx - 18 * s && gy - dinoY > gy - ob.h + 6 * s) {
            mode = 'over';
            best = Math.max(best, Math.floor(score / 10));
            shake = 12;
          }
        }
        for (const pk of pickups) {
          if (Math.abs(pk.x - (dx + 10 * s)) < 30 * s && pk.y > dyTop - 10 && pk.y < gy - dinoY + 10) {
            pk.got = true;
            coins++;
            score += 100;
          }
        }
      }

      ctx.save();
      if (shake > 0) {
        ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
        shake *= 0.85;
        if (shake < 0.5) shake = 0;
      }
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, p.sky[0]);
      g.addColorStop(1, p.sky[1]);
      ctx.fillStyle = g;
      ctx.fillRect(-20, -20, w + 40, h + 40);

      if (o.theme === 'night' || o.stars) {
        for (let i = 0; i < 40; i++) {
          const x = ((i * 97 - t * 0.2) % (w + 20) + w + 20) % (w + 20);
          const y = (i * 53) % (gy * 0.7);
          ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(t * 0.03 + i));
          ctx.fillStyle = '#fff';
          ctx.fillRect(x, y, 2, 2);
        }
        ctx.globalAlpha = 1;
      }
      if (o.theme === 'day' || o.theme === 'mint' || o.theme === 'strawberry') {
        ctx.fillStyle = '#ffffffcc';
        for (let i = 0; i < 4; i++) {
          const x = ((i * 260 - t * 0.6) % (w + 200) + w + 200) % (w + 200) - 100;
          const y = 40 + (i % 2) * 40;
          ctx.beginPath();
          ctx.ellipse(x, y, 46, 16, 0, 0, Math.PI * 2);
          ctx.ellipse(x + 30, y - 10, 30, 16, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = o.theme === 'strawberry' ? '#FFF3B0' : '#FFE27A';
        ctx.beginPath();
        ctx.arc(w * 0.86, h * 0.18, 26 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      if (o.theme === 'volcano') {
        ctx.fillStyle = '#3B1820';
        ctx.beginPath();
        ctx.moveTo(w * 0.55, gy);
        ctx.lineTo(w * 0.72, gy * 0.42);
        ctx.lineTo(w * 0.8, gy * 0.42);
        ctx.lineTo(w * 0.98, gy);
        ctx.fill();
        ctx.fillStyle = '#FF7A3C';
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 0.08);
        ctx.beginPath();
        ctx.ellipse(w * 0.76, gy * 0.42, w * 0.04, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (o.stars && t % 50 === 0) meteors.push({ x: w * (0.4 + Math.random() * 0.6), y: -10, v: 5 + Math.random() * 3 });
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.x -= m.v * 1.3;
        m.y += m.v;
        const lg = ctx.createLinearGradient(m.x, m.y, m.x + 50, m.y - 38);
        lg.addColorStop(0, '#FFFFFF');
        lg.addColorStop(1, '#FFFFFF00');
        ctx.strokeStyle = lg;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.lineTo(m.x + 50, m.y - 38);
        ctx.stroke();
        if (m.y > gy) meteors.splice(i, 1);
      }

      // 远山视差
      ctx.fillStyle = p.hill;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      for (let x = 0; x <= w + 10; x += 10) {
        ctx.lineTo(x, gy - 40 * s - Math.sin((x + t * 1.2) / 90) * 22 * s);
      }
      ctx.lineTo(w, gy);
      ctx.fill();

      ctx.fillStyle = p.ground;
      ctx.fillRect(0, gy, w, h - gy);
      ctx.strokeStyle = p.line;
      ctx.lineWidth = 3;
      ctx.setLineDash([18, 14]);
      ctx.lineDashOffset = mode === 'run' ? t * speed * 0.18 : 0;
      ctx.beginPath();
      ctx.moveTo(0, gy + 14);
      ctx.lineTo(w, gy + 14);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const ob of obstacles) {
        ctx.fillStyle = p.rock;
        ctx.beginPath();
        ctx.moveTo(ob.x, gy);
        ctx.quadraticCurveTo(ob.x - 4, gy - ob.h, ob.x + ob.w * 0.5, gy - ob.h);
        ctx.quadraticCurveTo(ob.x + ob.w + 4, gy - ob.h, ob.x + ob.w, gy);
        ctx.fill();
        ctx.fillStyle = '#ffffff33';
        ctx.beginPath();
        ctx.ellipse(ob.x + ob.w * 0.35, gy - ob.h * 0.7, ob.w * 0.12, ob.h * 0.12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const pk of pickups) {
        star(pk.x, pk.y + Math.sin(t * 0.1 + pk.x) * 4, 12 * s, '#FFD35A');
      }

      drawDino(w * 0.18, gy - dinoY, s);

      ctx.fillStyle = p.text;
      ctx.font = `700 ${Math.round(20 * s)}px Mi, "MiSans", "PingFang SC", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(title, 18, 34 * s);
      ctx.textAlign = 'right';
      ctx.font = `600 ${Math.round(16 * s)}px Mi, "MiSans", "PingFang SC", sans-serif`;
      ctx.fillText(`得分 ${Math.floor(score / 10)}${o.extra ? `  ★ ${coins}` : ''}`, w - 18, 34 * s);

      if (mode !== 'run') {
        ctx.fillStyle = '#00000040';
        ctx.fillRect(0, 0, w, h);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.round(28 * s)}px Mi, "MiSans", "PingFang SC", sans-serif`;
        ctx.fillText(mode === 'ready' ? '点一下，开始冒险！' : '哎呀，撞到石头啦', w / 2, h * 0.42);
        ctx.font = `500 ${Math.round(16 * s)}px Mi, "MiSans", "PingFang SC", sans-serif`;
        ctx.fillText(mode === 'ready' ? '点击画面或按空格起跳' : `本次 ${Math.floor(score / 10)} 分 · 最高 ${best} 分 · 点一下再来`, w / 2, h * 0.42 + 34 * s);
      }
      ctx.restore();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', jump);
      window.removeEventListener('keydown', onKey);
    };
  }, [title]);

  return <canvas ref={canvasRef} className="dino-canvas" aria-label={`${title}小游戏，点击画面起跳`} />;
}
