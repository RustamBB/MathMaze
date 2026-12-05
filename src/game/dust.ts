import type { Vec } from '../core/geometry';

interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  /** 0..1: how near the "camera" the mote floats; nearer ones are bigger and drift more. */
  depth: number;
}

/**
 * Dust hanging in the air around the camera. Motes are drawn before the
 * darkness layer, so they only show where light actually falls: in the
 * flashlight beam they sparkle, in the dark they vanish.
 */
export class DustField {
  private motes: Mote[] = [];
  private readonly box = 520;

  constructor(private readonly count = 260) {}

  private spawn(center: Vec): Mote {
    const depth = Math.random();
    return {
      x: center.x + (Math.random() - 0.5) * this.box * 2,
      y: center.y + (Math.random() - 0.5) * this.box * 2,
      vx: (Math.random() - 0.5) * 4,
      vy: (Math.random() - 0.5) * 4,
      size: 0.35 + depth * 0.75,
      phase: Math.random() * Math.PI * 2,
      depth,
    };
  }

  reset(center: Vec): void {
    this.motes = [];
    for (let i = 0; i < this.count; i++) this.motes.push(this.spawn(center));
  }

  /**
   * Drifts the motes on a slow swirling breeze, stirs those near a walking
   * traveller, and wraps them around the camera so the field never ends.
   */
  update(dt: number, center: Vec, time: number, walker: Vec | null): void {
    if (this.motes.length === 0) this.reset(center);
    const b = this.box;
    for (const m of this.motes) {
      // Smooth pseudo-turbulence from layered sines.
      const ax = Math.sin(m.y * 0.013 + time * 0.31 + m.phase) * 2.2 + Math.sin(time * 0.7 + m.phase * 3) * 0.8;
      const ay = Math.cos(m.x * 0.011 - time * 0.27 + m.phase) * 2.2 + Math.cos(time * 0.5 + m.phase * 2) * 0.8;
      m.vx += ax * dt * (0.5 + m.depth);
      m.vy += ay * dt * (0.5 + m.depth);
      if (walker) {
        const dx = m.x - walker.x;
        const dy = m.y - walker.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 32 * 32 && d2 > 1) {
          const d = Math.sqrt(d2);
          const push = (1 - d / 32) * 90 * dt;
          // Pushed outward and a little sideways, so the dust swirls.
          m.vx += (dx / d) * push - (dy / d) * push * 0.6;
          m.vy += (dy / d) * push + (dx / d) * push * 0.6;
        }
      }
      const drag = Math.max(0, 1 - dt * 0.9);
      m.vx *= drag;
      m.vy *= drag;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.x < center.x - b) m.x += b * 2;
      else if (m.x > center.x + b) m.x -= b * 2;
      if (m.y < center.y - b) m.y += b * 2;
      else if (m.y > center.y + b) m.y -= b * 2;
    }
  }

  draw(ctx: CanvasRenderingContext2D, time: number): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const m of this.motes) {
      const twinkle = 0.55 + 0.45 * Math.sin(time * (1.2 + m.depth * 2) + m.phase);
      ctx.fillStyle = `rgba(255,240,215,${(0.35 + m.depth * 0.5) * twinkle})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}
