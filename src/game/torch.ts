import type { Vec } from '../core/geometry';

/** Brightness multiplier around 1 that wavers like a real flame. */
export function torchFlicker(time: number, seed: number): number {
  return (
    0.86 +
    0.07 * Math.sin(time * 8.3 + seed) +
    0.05 * Math.sin(time * 21.7 + seed * 2.3) +
    0.03 * Math.sin(time * 47.1 + seed * 5.1)
  );
}

/** Small drift of the flame (and the light centre) as it dances. */
export function flameSway(time: number, seed: number): Vec {
  return {
    x: Math.sin(time * 5.1 + seed) * 0.9 + Math.sin(time * 13.3 + seed * 1.7) * 0.4,
    y: Math.sin(time * 6.7 + seed * 2.1) * 0.9 + Math.sin(time * 17.9 + seed) * 0.4,
  };
}

interface TorchLike {
  mount: Vec;
  angle: number;
  lit: boolean;
  seed: number;
  litAge: number;
}

/**
 * Top-down wall torch: iron bracket on the wall, wooden shaft leaning out
 * into the room, pitch-soaked head and, when lit, a layered flame.
 */
export function drawTorch(ctx: CanvasRenderingContext2D, t: TorchLike, time: number): void {
  ctx.save();
  ctx.translate(t.mount.x, t.mount.y);
  ctx.rotate(t.angle);

  // Bracket plate fixed to the wall, with two rivets.
  ctx.fillStyle = '#25252b';
  ctx.fillRect(-2.5, -5.5, 4, 11);
  ctx.fillStyle = '#4b4b55';
  ctx.fillRect(-2.5, -5.5, 4, 1.4);
  ctx.fillStyle = '#6b6b78';
  for (const y of [-3.6, 3.6]) {
    ctx.beginPath();
    ctx.arc(-0.5, y, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
  // Iron arm and ring holding the shaft.
  ctx.strokeStyle = '#33333b';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(1.5, 0);
  ctx.lineTo(5.5, 0);
  ctx.stroke();

  // Wooden shaft.
  const wood = ctx.createLinearGradient(0, -1.6, 0, 1.6);
  wood.addColorStop(0, '#8a5a32');
  wood.addColorStop(0.5, '#6b4224');
  wood.addColorStop(1, '#3f2614');
  ctx.strokeStyle = wood;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(1.5, 0);
  ctx.lineTo(9.5, 0);
  ctx.stroke();
  ctx.strokeStyle = '#2a2a30';
  ctx.lineWidth = 4.4;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(5, 0);
  ctx.lineTo(6.3, 0);
  ctx.stroke();

  // Wrapped head.
  ctx.fillStyle = t.lit ? '#3b2312' : '#1c1612';
  ctx.beginPath();
  ctx.ellipse(10.2, 0, 3.4, 3.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 0.7;
  for (const x of [9.2, 11.2]) {
    ctx.beginPath();
    ctx.moveTo(x, -3);
    ctx.lineTo(x + 0.4, 3);
    ctx.stroke();
  }

  if (t.lit) drawFlame(ctx, t, time);
  ctx.restore();
}

function drawFlame(ctx: CanvasRenderingContext2D, t: TorchLike, time: number): void {
  const f = torchFlicker(time, t.seed);
  const sway = flameSway(time, t.seed);
  // Freshly lit torches flare up for a moment.
  const flare = t.litAge < 0.6 ? 1 + (1 - t.litAge / 0.6) * 0.8 : 1;
  const cx = 10.5 + sway.x * 0.6;
  const cy = sway.y * 0.6;
  const size = f * flare;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 16 * size);
  glow.addColorStop(0, 'rgba(255,170,70,0.55)');
  glow.addColorStop(0.5, 'rgba(255,110,30,0.18)');
  glow.addColorStop(1, 'rgba(255,90,20,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 16 * size, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Three tongues of flame, outer to inner, each wobbling on its own.
  const layers: [string, number, number][] = [
    ['rgba(214,64,20,0.9)', 6.2, 0],
    ['rgba(255,148,40,0.95)', 4.6, 1.3],
    ['rgba(255,226,140,1)', 2.8, 2.6],
  ];
  for (const [color, r, phase] of layers) {
    ctx.fillStyle = color;
    ctx.beginPath();
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      // Flames lean away from the wall (+x) into the room.
      const lean = Math.max(0, Math.cos(a)) * 0.55;
      const wobble = 1 + 0.16 * Math.sin(a * 3 + time * 11 + t.seed + phase) + 0.1 * Math.sin(a * 5 - time * 17 + phase);
      const rr = r * size * (1 + lean) * wobble;
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr * 0.85;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,235,0.95)';
  ctx.beginPath();
  ctx.arc(cx + 0.4, cy, 1.2 * size, 0, Math.PI * 2);
  ctx.fill();
}
