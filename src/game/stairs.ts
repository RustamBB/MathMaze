import type { Vec } from '../core/geometry';

/** Steps drawn in one flight of stairs. */
const STEPS = 6;

/**
 * Draws a staircase seen from above, centred on `center`, `half` units from
 * the centre to each side. Stairs always rise toward the top of the screen,
 * so a flight going up on one floor and its opening on the floor above line
 * up when you change floors.
 *
 * - Going up (`up`): stone treads on the floor that grow lighter and wider as
 *   they climb toward the light from the floor above.
 * - Going down: an opening in the floor with a low railing on three sides;
 *   the treads narrow and sink into a dark pit.
 */
export function drawStairwell(ctx: CanvasRenderingContext2D, center: Vec, half: number, up: boolean, time: number): void {
  const w = half * 2;
  const step = w / STEPS;
  ctx.save();
  ctx.translate(center.x, center.y);

  // The well itself.
  ctx.fillStyle = up ? 'rgba(10,10,14,0.55)' : '#020203';
  roundRect(ctx, -half, -half, w, w, 3);
  ctx.fill();

  for (let i = 0; i < STEPS; i++) {
    // i = 0 is the bottom step (lowest), drawn at the bottom of the square.
    const e = (i + 1) / STEPS;
    const y = half - (i + 1) * step;
    const narrow = up ? 0.78 + 0.2 * e : 0.45 + 0.5 * e;
    const hw = half * narrow;
    const light = up ? 20 + e * 34 : 3 + e * e * 34;
    ctx.fillStyle = `hsl(32 9% ${light}%)`;
    ctx.fillRect(-hw, y + 0.6, hw * 2, step - 0.6);
    // Riser shadow under the front edge, and a worn highlight on the nosing.
    ctx.fillStyle = `rgba(0,0,0,${up ? 0.45 : 0.6})`;
    ctx.fillRect(-hw, y + step - 1.4, hw * 2, 1.4);
    ctx.fillStyle = `hsla(40 30% ${Math.min(92, light + 22)}% / ${up ? 0.55 : 0.35 * e})`;
    ctx.fillRect(-hw, y + 0.6, hw * 2, 1);
  }

  if (up) {
    // Daylight spilling down from the floor above.
    const glow = ctx.createLinearGradient(0, -half, 0, half);
    const pulse = 0.85 + Math.sin(time * 1.3) * 0.15;
    glow.addColorStop(0, `rgba(190,215,255,${0.32 * pulse})`);
    glow.addColorStop(1, 'rgba(190,215,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(-half, -half, w, w);
    // Side walls of the flight.
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-half, half);
    ctx.lineTo(-half, -half);
    ctx.moveTo(half, half);
    ctx.lineTo(half, -half);
    ctx.stroke();
    chevron(ctx, 0, half * 0.15, half * 0.38, -1, `rgba(220,235,255,${0.35 + Math.sin(time * 3) * 0.15})`);
  } else {
    // The pit swallows the lower steps.
    const pit = ctx.createLinearGradient(0, -half, 0, half);
    pit.addColorStop(0, 'rgba(0,0,0,0)');
    pit.addColorStop(0.55, 'rgba(0,0,0,0.35)');
    pit.addColorStop(1, 'rgba(0,0,0,0.95)');
    ctx.fillStyle = pit;
    ctx.fillRect(-half, -half, w, w);
    // Railing on three sides; the open side at the top is where you step on.
    ctx.strokeStyle = '#6d5a43';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-half, -half);
    ctx.lineTo(-half, half);
    ctx.lineTo(half, half);
    ctx.lineTo(half, -half);
    ctx.stroke();
    ctx.fillStyle = '#8a7457';
    for (const [x, yy] of [
      [-half, -half],
      [-half, half],
      [half, half],
      [half, -half],
    ]) {
      ctx.beginPath();
      ctx.arc(x, yy, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    chevron(ctx, 0, -half * 0.05, half * 0.32, 1, `rgba(150,160,190,${0.22 + Math.sin(time * 3) * 0.08})`);
  }
  ctx.restore();
}

/**
 * A faint marker for a staircase the traveller has already seen, drawn over
 * the darkness like remembered walls, so stairs are easy to find again.
 */
export function drawStairMemory(ctx: CanvasRenderingContext2D, center: Vec, half: number, up: boolean): void {
  ctx.save();
  ctx.translate(center.x, center.y);
  ctx.strokeStyle = up ? 'rgba(190,215,255,0.28)' : 'rgba(150,160,190,0.22)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, -half, -half, half * 2, half * 2, 3);
  ctx.stroke();
  for (let i = 1; i < 3; i++) {
    const y = -half + (i * half * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(-half * 0.7, y);
    ctx.lineTo(half * 0.7, y);
    ctx.stroke();
  }
  ctx.restore();
}

function chevron(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, dir: -1 | 1, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - size, y - dir * size * 0.5);
  ctx.lineTo(x, y + dir * size * 0.5);
  ctx.lineTo(x + size, y - dir * size * 0.5);
  ctx.stroke();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
