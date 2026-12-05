import { dist, type Segment, type Vec } from '../core/geometry';
import { CELL } from '../maze/shapes';
import type { ShapeKind } from '../maze/types';
import { drawFootprint, drawTraveller } from './character';
import { castRays } from './lighting';
import { FOOTPRINT_LIFE, TORCH_RADIUS, type GateState, type Session } from './session';
import { drawTorch, flameSway, torchFlicker } from './torch';
import { DustField } from './dust';
import { roomInradius } from '../maze/floors';
import { drawStairMemory, drawStairwell } from './stairs';
import type { PuddleDef } from './puddles';

interface Theme {
  bg: string;
  floor: [string, string, string];
  wall: string;
  wallShade: string;
  remembered: string;
}

const THEMES: Record<ShapeKind, Theme> = {
  square: {
    bg: '#07080c',
    floor: ['#1c2130', '#20263a', '#191d2a'],
    wall: '#9fb2d6',
    wallShade: '#0b0d14',
    remembered: 'rgba(159,178,214,0.16)',
  },
  hex: {
    bg: '#060a08',
    floor: ['#16261e', '#1a2c23', '#13211a'],
    wall: '#86d3a4',
    wallShade: '#08100c',
    remembered: 'rgba(134,211,164,0.16)',
  },
  triangle: {
    bg: '#0b0806',
    floor: ['#2a2118', '#30261b', '#251d15'],
    wall: '#e0b070',
    wallShade: '#120d08',
    remembered: 'rgba(224,176,112,0.16)',
  },
  polar: {
    bg: '#09070d',
    floor: ['#211b2f', '#261f36', '#1d1829'],
    wall: '#bea0ec',
    wallShade: '#0e0a15',
    remembered: 'rgba(190,160,236,0.16)',
  },
  cave: {
    bg: '#080807',
    floor: ['#22201c', '#272420', '#1d1b18'],
    wall: '#c2b49a',
    wallShade: '#0f0d0a',
    remembered: 'rgba(194,180,154,0.16)',
  },
  rhombille: {
    // Three faces of a cube: lit top, mid side, shadowed side.
    bg: '#07070d',
    floor: ['#363a60', '#23263f', '#121326'],
    wall: '#a9b4ff',
    wallShade: '#0a0b16',
    remembered: 'rgba(169,180,255,0.16)',
  },
  octagon: {
    // Palace halls (tone 0) and darker side chambers (tone 1).
    bg: '#060a0a',
    floor: ['#1d2a28', '#141e1d', '#192523'],
    wall: '#e0cb8c',
    wallShade: '#0d1110',
    remembered: 'rgba(224,203,140,0.16)',
  },
  pentagon: {
    bg: '#0b0707',
    floor: ['#2b1d1c', '#231817', '#271a19'],
    wall: '#e8a291',
    wallShade: '#130b0a',
    remembered: 'rgba(232,162,145,0.16)',
  },
};

interface Particle {
  pos: Vec;
  vel: Vec;
  life: number;
  maxLife: number;
  hue: number;
  size: number;
}

interface StaticGlow {
  poly: Vec[];
  center: Vec;
  radius: number;
}

/** Draws a Session onto a canvas: floor, walls, objects, darkness and light. */
export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  private readonly dark: HTMLCanvasElement;
  private readonly dctx: CanvasRenderingContext2D;
  private dpr = 1;
  width = 0;
  height = 0;
  camera: Vec = { x: 0, y: 0 };
  zoom = 1;
  private particles: Particle[] = [];

  private session: Session | null = null;
  private theme: Theme = THEMES.square;
  private floorPaths: Path2D[] = [];
  private wallPath = new Path2D();
  private rememberedPath = new Path2D();
  private rememberedVersion = -1;
  private exitGlow: StaticGlow | null = null;
  private shrineGlows = new Map<number, StaticGlow>();
  private readonly dust = new DustField();
  private puddlePaths = new Map<number, Path2D>();
  private ripples: { pos: Vec; born: number; strength: number }[] = [];
  /** Occluded flashlight polygon from the latest darkness pass. */
  private conePoly: Vec[] = [];
  /** Staircases to draw: room centre, half size, and whether they go up. */
  private stairs: { cell: number; center: Vec; half: number; up: boolean; glow: StaticGlow | null }[] = [];
  /** 1 right after changing floors, fading to 0. */
  private floorFade = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not supported');
    this.ctx = ctx;
    this.dark = document.createElement('canvas');
    const dctx = this.dark.getContext('2d');
    if (!dctx) throw new Error('Canvas 2D is not supported');
    this.dctx = dctx;
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = this.canvas.clientWidth || window.innerWidth;
    this.height = this.canvas.clientHeight || window.innerHeight;
    for (const c of [this.canvas, this.dark]) {
      c.width = Math.round(this.width * this.dpr);
      c.height = Math.round(this.height * this.dpr);
    }
    this.zoom = Math.max(0.75, Math.min(2.6, Math.min(this.width, this.height) / (CELL * 6.2)));
  }

  /** Prepares cached paths for a new session. */
  setSession(session: Session): void {
    this.session = session;
    this.particles = [];
    this.ripples = [];
    this.dust.reset(session.player.pos);
    this.puddlePaths.clear();
    for (const pd of session.puddles) this.puddlePaths.set(pd.id, smoothClosedPath(pd.poly));
    this.theme = THEMES[session.maze.shape.kind];
    const cells = session.maze.layout.cells;
    this.floorPaths = [new Path2D(), new Path2D(), new Path2D()];
    for (const c of cells) {
      const path = this.floorPaths[c.tone ?? (Math.imul(c.id + 1, 2654435761) >>> 0) % 3];
      tracePolygon(path, c.poly);
    }
    this.wallPath = new Path2D();
    for (const w of session.maze.walls) {
      this.wallPath.moveTo(w.a.x, w.a.y);
      this.wallPath.lineTo(w.b.x, w.b.y);
    }
    this.rememberedVersion = -1;
    this.camera = { ...session.player.pos };

    // Static glows are occluded by walls once, when the level loads.
    const staticGlow = (center: Vec, radius: number): StaticGlow => {
      const segs = session.wallIndex.around(center, radius + 4);
      return { center, radius, poly: castRays(center, 0, Math.PI * 2, radius, 64, segs) };
    };
    this.exitGlow = staticGlow(cells[session.maze.exit].center, 110);
    this.shrineGlows.clear();
    for (const p of session.pickups) {
      if (p.kind === 'shrine') this.shrineGlows.set(p.id, staticGlow(p.pos, 70));
    }
    this.floorFade = 0;
    this.stairs = [];
    for (const st of session.maze.layout.stairs ?? []) {
      for (const [cell, up] of [
        [st.lower, true],
        [st.upper, false],
      ] as const) {
        const c = cells[cell];
        const half = Math.min(26, roomInradius(c) * 0.68);
        // Light from the floor above falls down the stairs and can be seen from afar.
        this.stairs.push({ cell, center: c.center, half, up, glow: up ? staticGlow(c.center, 95) : null });
      }
    }
  }

  /** Called when the traveller takes the stairs: jump the camera and fade in. */
  changeFloor(): void {
    const s = this.session;
    if (!s) return;
    this.camera = { ...s.player.pos };
    this.floorFade = 1;
    this.ripples = [];
    this.particles = [];
    this.dust.reset(s.player.pos);
  }

  screenToWorld(p: Vec): Vec {
    return {
      x: (p.x - this.width / 2) / this.zoom + this.camera.x,
      y: (p.y - this.height / 2) / this.zoom + this.camera.y,
    };
  }

  burst(pos: Vec, hue: number, count = 18): void {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const speed = 30 + Math.random() * 90;
      const life = 0.5 + Math.random() * 0.7;
      this.particles.push({
        pos: { ...pos },
        vel: { x: Math.cos(ang) * speed, y: Math.sin(ang) * speed },
        life,
        maxLife: life,
        hue,
        size: 1.5 + Math.random() * 2.5,
      });
    }
  }

  private worldTransform(ctx: CanvasRenderingContext2D): void {
    const s = this.dpr * this.zoom;
    ctx.setTransform(s, 0, 0, s, this.dpr * (this.width / 2 - this.camera.x * this.zoom), this.dpr * (this.height / 2 - this.camera.y * this.zoom));
  }

  /** Moves the camera toward the player (with a little look-ahead) and ages particles. */
  step(dt: number): void {
    const s = this.session;
    if (!s) return;
    const p = s.player;
    const look = 34;
    const tx = p.pos.x + Math.cos(p.aim) * look;
    const ty = p.pos.y + Math.sin(p.aim) * look;
    const k = Math.min(1, dt * 5);
    this.camera.x += (tx - this.camera.x) * k;
    this.camera.y += (ty - this.camera.y) * k;

    this.dust.update(dt, this.camera, s.time, p.moving ? p.pos : null);
    this.ripples = this.ripples.filter((r) => s.time - r.born < 1.8);
    this.floorFade = Math.max(0, this.floorFade - dt / 0.75);

    // Embers drifting up from burning torches.
    for (const t of s.torches) {
      if (!t.lit || !this.inView(t.pos, 40) || Math.random() > dt * 4) continue;
      const ang = t.angle + (Math.random() - 0.5) * 1.6;
      const speed = 8 + Math.random() * 18;
      const life = 0.6 + Math.random() * 0.9;
      this.particles.push({
        pos: { x: t.pos.x + Math.cos(t.angle) * 2, y: t.pos.y + Math.sin(t.angle) * 2 },
        vel: { x: Math.cos(ang) * speed, y: Math.sin(ang) * speed },
        life,
        maxLife: life,
        hue: 20 + Math.random() * 25,
        size: 0.6 + Math.random() * 0.9,
      });
    }

    for (const pt of this.particles) {
      pt.life -= dt;
      pt.pos.x += pt.vel.x * dt;
      pt.pos.y += pt.vel.y * dt;
      pt.vel.x *= 1 - dt * 2.5;
      pt.vel.y *= 1 - dt * 2.5;
    }
    this.particles = this.particles.filter((pt) => pt.life > 0);
  }

  draw(joystick: { origin: Vec; knob: Vec } | null = null): void {
    const s = this.session;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.theme.bg;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    if (!s) return;

    this.worldTransform(ctx);
    this.drawFloor(ctx);
    this.drawPuddles(ctx, s);
    this.drawStairs(ctx, s);
    this.drawFootprints(ctx, s);
    this.drawExit(ctx, s, false);
    this.drawPickups(ctx, s);
    this.drawWalls(ctx);
    this.drawTorches(ctx, s, false);
    this.drawGates(ctx, s);
    this.drawShadows(ctx, s);
    // Dust is drawn under the darkness, so it only shows where light falls.
    this.dust.draw(ctx, s.time);

    this.drawDarkness(s);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.dark, 0, 0);
    this.worldTransform(ctx);
    this.drawWarmTint(ctx, s);
    this.drawTorchTint(ctx, s);

    // Things that are visible even in the dark.
    this.drawRemembered(ctx, s);
    for (const st of this.stairs) if (s.visited[st.cell] && this.inView(st.center, 40)) drawStairMemory(ctx, st.center, st.half, st.up);
    this.drawTorches(ctx, s, true);
    this.drawGateGlows(ctx, s);
    if (s.exitSeen) this.drawExit(ctx, s, true);
    this.drawShadowEyes(ctx, s);
    this.drawPlayer(ctx, s);
    this.drawParticles(ctx);
    this.drawGateNumbers(ctx, s);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawScreenEffects(ctx, s);
    if (joystick) this.drawJoystick(ctx, joystick);
  }

  // --- layers ----------------------------------------------------------

  private drawFloor(ctx: CanvasRenderingContext2D): void {
    this.floorPaths.forEach((path, i) => {
      ctx.fillStyle = this.theme.floor[i];
      ctx.fill(path);
    });
  }

  private drawWalls(ctx: CanvasRenderingContext2D): void {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = this.theme.wallShade;
    ctx.lineWidth = 11;
    ctx.stroke(this.wallPath);
    ctx.strokeStyle = this.theme.wall;
    ctx.lineWidth = 6;
    ctx.stroke(this.wallPath);
  }

  private drawGates(ctx: CanvasRenderingContext2D, s: Session): void {
    for (const g of s.gates) {
      const closed = 1 - g.openAmount;
      ctx.lineCap = 'round';
      for (const seg of g.segments) {
        // Doors slide into the posts from both ends.
        const part = closed / 2;
        const a1 = seg.a;
        const a2 = lerpVec(seg.a, seg.b, part);
        const b1 = lerpVec(seg.b, seg.a, part);
        const b2 = seg.b;
        ctx.strokeStyle = `hsl(${g.hue} 85% 60%)`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(a1.x, a1.y);
        ctx.lineTo(a2.x, a2.y);
        ctx.moveTo(b1.x, b1.y);
        ctx.lineTo(b2.x, b2.y);
        ctx.stroke();
        if (closed > 0.95) {
          ctx.strokeStyle = `hsla(${g.hue} 90% 80% / 0.7)`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(seg.a.x, seg.a.y);
          ctx.lineTo(seg.b.x, seg.b.y);
          ctx.stroke();
        }
      }
      // Posts.
      ctx.fillStyle = `hsl(${g.hue} 60% 35%)`;
      for (const seg of [g.segments[0], g.segments[g.segments.length - 1]]) {
        if (!seg) continue;
        ctx.beginPath();
        ctx.arc(seg.a.x, seg.a.y, 5, 0, Math.PI * 2);
        ctx.arc(seg.b.x, seg.b.y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawPickups(ctx: CanvasRenderingContext2D, s: Session): void {
    for (const p of s.pickups) {
      if (p.taken) {
        if (p.kind === 'shrine') this.drawShrine(ctx, p.pos, s.time, false);
        continue;
      }
      if (p.kind === 'battery') this.drawBattery(ctx, p.pos, s.time + p.id);
      else this.drawShrine(ctx, p.pos, s.time, true);
    }
  }

  private drawBattery(ctx: CanvasRenderingContext2D, pos: Vec, t: number): void {
    const bob = Math.sin(t * 3) * 2;
    ctx.save();
    ctx.translate(pos.x, pos.y + bob);
    ctx.rotate(-0.3);
    ctx.fillStyle = '#0f1a10';
    roundRect(ctx, -9, -14, 18, 28, 4);
    ctx.fill();
    ctx.strokeStyle = '#9cf09c';
    ctx.lineWidth = 2;
    roundRect(ctx, -9, -14, 18, 28, 4);
    ctx.stroke();
    ctx.fillStyle = '#9cf09c';
    ctx.fillRect(-4, -18, 8, 4);
    ctx.fillStyle = '#5fd35f';
    ctx.fillRect(-5, -2, 10, 12);
    ctx.fillStyle = '#0f1a10';
    ctx.fillRect(-1, -9, 2, 6);
    ctx.fillRect(-3, -7, 6, 2);
    ctx.restore();
  }

  private drawShrine(ctx: CanvasRenderingContext2D, pos: Vec, t: number, active: boolean): void {
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.fillStyle = active ? '#3a2c12' : '#1d1a16';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const r = 20;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = active ? `hsl(45 90% ${55 + Math.sin(t * 2) * 10}%)` : '#4a4238';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = active ? '#ffd76a' : '#4a4238';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('∑', 0, 1);
    ctx.restore();
  }

  private drawExit(ctx: CanvasRenderingContext2D, s: Session, afterDark: boolean): void {
    const c = s.maze.layout.cells[s.maze.exit].center;
    const t = s.time;
    ctx.save();
    ctx.translate(c.x, c.y);
    const alpha = afterDark ? 0.55 : 1;
    for (let i = 0; i < 3; i++) {
      const r = 10 + i * 7 + Math.sin(t * 2 + i) * 1.5;
      ctx.strokeStyle = `hsla(${48 + i * 8} 95% ${65 - i * 8}% / ${alpha * (1 - i * 0.25)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, t * (i % 2 ? -1 : 1), t * (i % 2 ? -1 : 1) + Math.PI * 1.6);
      ctx.stroke();
    }
    ctx.fillStyle = `hsla(50 100% 85% / ${alpha})`;
    ctx.beginPath();
    ctx.arc(0, 0, 4 + Math.sin(t * 4), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawShadows(ctx: CanvasRenderingContext2D, s: Session): void {
    for (const sh of s.shadows) {
      if (sh.respawn > 0) continue;
      const wobble = Math.sin(sh.phase * 5) * 2;
      const fade = 1 - Math.min(1, sh.exposure / 1.4);
      ctx.save();
      ctx.translate(sh.pos.x, sh.pos.y);
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
      grad.addColorStop(0, `rgba(10,0,20,${0.95 * fade})`);
      grad.addColorStop(0.7, `rgba(30,10,50,${0.7 * fade})`);
      grad.addColorStop(1, 'rgba(30,10,50,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const r = 18 + Math.sin(a * 3 + sh.phase * 6) * 3 + wobble;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.fill();
      ctx.restore();
    }
  }

  private drawShadowEyes(ctx: CanvasRenderingContext2D, s: Session): void {
    const p = s.player.pos;
    for (const sh of s.shadows) {
      if (sh.respawn > 0) continue;
      const d = dist(p, sh.pos);
      if (d > 420) continue;
      const blink = Math.sin(sh.phase * 1.7) > 0.96 ? 0.1 : 1;
      const a = Math.max(0, 1 - d / 420) * blink * (sh.lit ? 1 : 0.8);
      const ang = Math.atan2(p.y - sh.pos.y, p.x - sh.pos.x);
      const ox = Math.cos(ang) * 3;
      const oy = Math.sin(ang) * 3;
      ctx.fillStyle = `rgba(255,60,90,${a})`;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(sh.pos.x + ox + side * 5 * Math.cos(ang + Math.PI / 2), sh.pos.y + oy + side * 5 * Math.sin(ang + Math.PI / 2), 2.4, 1.6, ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawDarkness(s: Session): void {
    const d = this.dctx;
    const p = s.player;
    const light = s.light;
    d.setTransform(1, 0, 0, 1, 0, 0);
    d.globalCompositeOperation = 'source-over';
    d.fillStyle = 'rgb(3,3,7)';
    d.fillRect(0, 0, this.dark.width, this.dark.height);
    this.worldTransform(d);
    d.globalCompositeOperation = 'destination-out';

    const reach = Math.max(light.coneRadius, light.ambientRadius) + 10;
    const segs = s.blockersNear(p.pos, reach);

    // Ambient glow around the traveller.
    const ambient = castRays(p.pos, 0, Math.PI * 2, light.ambientRadius, 72, segs);
    fillPolygonGradient(d, ambient, p.pos, light.ambientRadius, [
      [0, 0.95 * light.intensity],
      [0.6, 0.6 * light.intensity],
      [1, 0],
    ]);

    if (light.coneRadius > 0) {
      const h = light.coneHalfAngle;
      // A slightly wider faint cone softens the hard edge of the beam.
      const soft = [p.pos, ...castRays(p.pos, p.aim - h - 0.1, p.aim + h + 0.1, light.coneRadius * 0.92, 90, segs)];
      fillPolygonGradient(d, soft, p.pos, light.coneRadius * 0.92, [
        [0, 0.45 * light.intensity],
        [1, 0],
      ]);
      const cone = [p.pos, ...castRays(p.pos, p.aim - h, p.aim + h, light.coneRadius, 120, segs)];
      this.conePoly = cone;
      fillPolygonGradient(d, cone, p.pos, light.coneRadius, [
        [0, 1 * light.intensity],
        [0.55, 0.9 * light.intensity],
        [1, 0],
      ]);
    }

    // Wall torches: occluded, flickering pools of light.
    for (const t of s.torches) {
      if (!t.lit || !this.inView(t.pos, TORCH_RADIUS)) continue;
      const f = torchFlicker(s.time, t.seed);
      const flare = t.litAge < 0.6 ? 1 + (1 - t.litAge / 0.6) * 0.35 : 1;
      const sway = flameSway(s.time, t.seed);
      const centre = { x: t.pos.x + sway.x * 1.5, y: t.pos.y + sway.y * 1.5 };
      fillPolygonGradient(d, t.lightPoly, centre, TORCH_RADIUS * (0.92 + 0.08 * f) * flare, [
        [0, Math.min(1, 0.95 * f)],
        [0.4, 0.75 * f],
        [0.75, 0.3 * f],
        [1, 0],
      ]);
    }

    // Static light sources.
    const pulse = 0.85 + Math.sin(s.time * 2) * 0.15;
    if (this.exitGlow && s.exitSeen) {
      fillPolygonGradient(d, this.exitGlow.poly, this.exitGlow.center, this.exitGlow.radius, [
        [0, 0.7 * pulse],
        [1, 0],
      ]);
    }
    for (const st of this.stairs) {
      if (!st.glow || !this.inView(st.center, st.glow.radius)) continue;
      fillPolygonGradient(d, st.glow.poly, st.glow.center, st.glow.radius, [
        [0, 0.42 * pulse],
        [0.5, 0.18 * pulse],
        [1, 0],
      ]);
    }
    for (const pk of s.pickups) {
      const glow = this.shrineGlows.get(pk.id);
      if (!glow || pk.taken || !s.visited[pk.cell]) continue;
      fillPolygonGradient(d, glow.poly, glow.center, glow.radius, [
        [0, 0.5 * pulse],
        [1, 0],
      ]);
    }
    for (const g of s.gates) {
      if (g.revealTimer <= 0) continue;
      const r = 90;
      const grad = d.createRadialGradient(g.center.x, g.center.y, 0, g.center.x, g.center.y, r);
      grad.addColorStop(0, `rgba(0,0,0,${Math.min(1, g.revealTimer) * 0.8})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      d.fillStyle = grad;
      d.beginPath();
      d.arc(g.center.x, g.center.y, r, 0, Math.PI * 2);
      d.fill();
    }
    d.globalCompositeOperation = 'source-over';
  }

  private drawWarmTint(ctx: CanvasRenderingContext2D, s: Session): void {
    const light = s.light;
    if (light.coneRadius <= 0 || this.conePoly.length < 3) return;
    const p = s.player;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(p.pos.x, p.pos.y, 0, p.pos.x, p.pos.y, light.coneRadius);
    grad.addColorStop(0, `rgba(255,190,110,${0.14 * light.intensity})`);
    grad.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    this.conePoly.forEach((v, i) => (i === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y)));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ripple(pos: Vec, strength: number): void {
    if (this.session) this.ripples.push({ pos, born: this.session.time, strength });
  }

  /**
   * Water on the floor: a dark glossy surface with a wet rim, the
   * flashlight's sheen, reflected torch flames and spreading ripples. Drawn
   * under the darkness layer, so a puddle only gleams where light reaches it.
   */
  private drawPuddles(ctx: CanvasRenderingContext2D, s: Session): void {
    const p = s.player;
    const light = s.light;
    for (const pd of s.puddles) {
      if (!this.inView(pd.center, pd.radius + 10)) continue;
      const path = this.puddlePaths.get(pd.id);
      if (!path) continue;

      // Damp rim where the floor around the water is darker.
      ctx.strokeStyle = 'rgba(0,0,0,0.12)';
      ctx.lineWidth = 9;
      ctx.lineJoin = 'round';
      ctx.stroke(path);
      const body = ctx.createRadialGradient(pd.center.x, pd.center.y, 0, pd.center.x, pd.center.y, pd.radius * 1.2);
      body.addColorStop(0, 'rgba(14,22,34,0.92)');
      body.addColorStop(1, 'rgba(26,36,52,0.75)');
      ctx.fillStyle = body;
      ctx.fill(path);

      ctx.save();
      ctx.clip(path);
      ctx.globalCompositeOperation = 'lighter';

      if (light.coneRadius > 0) {
        // Specular sheen: the beam's reflection sits on the side of the
        // puddle facing the traveller, stretched along the beam.
        const dx = pd.center.x - p.pos.x;
        const dy = pd.center.y - p.pos.y;
        const d = Math.hypot(dx, dy) || 1;
        const hx = pd.center.x - (dx / d) * pd.radius * 0.35;
        const hy = pd.center.y - (dy / d) * pd.radius * 0.35;
        const sheen = ctx.createRadialGradient(hx, hy, 0, hx, hy, pd.radius);
        sheen.addColorStop(0, `rgba(205,225,255,${0.32 * light.intensity})`);
        sheen.addColorStop(1, 'rgba(205,225,255,0)');
        ctx.fillStyle = sheen;
        ctx.fillRect(pd.bounds.minX - 5, pd.bounds.minY - 5, pd.bounds.maxX - pd.bounds.minX + 10, pd.bounds.maxY - pd.bounds.minY + 10);
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(Math.atan2(dy, dx));
        const streak = ctx.createRadialGradient(0, 0, 0, 0, 0, pd.radius * 0.8);
        streak.addColorStop(0, `rgba(255,248,225,${0.35 * light.intensity})`);
        streak.addColorStop(1, 'rgba(255,248,225,0)');
        ctx.fillStyle = streak;
        ctx.scale(1.6, 0.35);
        ctx.beginPath();
        ctx.arc(0, 0, pd.radius * 0.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Burning torches nearby show up as wavering flames in the water.
      for (const t of s.torches) {
        if (!t.lit) continue;
        const td = Math.hypot(t.pos.x - pd.center.x, t.pos.y - pd.center.y);
        if (td > TORCH_RADIUS) continue;
        const f = torchFlicker(s.time, t.seed);
        const k = Math.min(0.6, (pd.radius * 0.7) / Math.max(td, 1));
        const rx = pd.center.x + (t.pos.x - pd.center.x) * k + Math.sin(s.time * 3 + t.seed) * 1.2;
        const ry = pd.center.y + (t.pos.y - pd.center.y) * k;
        const strength = (1 - td / TORCH_RADIUS) * f;
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(Math.atan2(t.pos.y - pd.center.y, t.pos.x - pd.center.x));
        ctx.scale(1.8, 0.55);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 9);
        g.addColorStop(0, `rgba(255,210,120,${0.75 * strength})`);
        g.addColorStop(0.5, `rgba(255,120,40,${0.35 * strength})`);
        g.addColorStop(1, 'rgba(255,90,20,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Slow shimmer: short glints drifting across the surface.
      ctx.strokeStyle = 'rgba(170,200,240,0.05)';
      ctx.lineWidth = 0.8;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        const off = Math.sin(s.time * 0.6 + i * 2.1 + pd.id) * pd.radius * 0.3;
        const cx = pd.center.x + off;
        const cy = pd.center.y + (i - 1) * pd.radius * 0.35;
        const half = pd.radius * (0.18 + 0.06 * Math.sin(s.time + i));
        ctx.beginPath();
        ctx.moveTo(cx - half, cy - half * 0.25);
        ctx.quadraticCurveTo(cx, cy + half * 0.1, cx + half, cy - half * 0.25);
        ctx.stroke();
      }

      this.drawRipples(ctx, s, pd);
      ctx.restore();

      // Bright meniscus along the water's edge.
      ctx.strokeStyle = 'rgba(160,190,230,0.2)';
      ctx.lineWidth = 1;
      ctx.stroke(path);
    }
  }

  private drawRipples(ctx: CanvasRenderingContext2D, s: Session, pd: PuddleDef): void {
    const b = pd.bounds;
    for (const r of this.ripples) {
      if (r.pos.x < b.minX - 2 || r.pos.x > b.maxX + 2 || r.pos.y < b.minY - 2 || r.pos.y > b.maxY + 2) continue;
      const age = s.time - r.born;
      for (let ring = 0; ring < 3; ring++) {
        const a = age - ring * 0.18;
        if (a <= 0) continue;
        const radius = a * 34 * (0.6 + r.strength * 0.6);
        const alpha = Math.max(0, 1 - a / 1.5) * r.strength * (0.55 - ring * 0.13);
        if (alpha <= 0) continue;
        ctx.strokeStyle = `rgba(190,215,255,${alpha})`;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.ellipse(r.pos.x, r.pos.y, radius, radius * 0.9, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  /** Is a world point within `margin` of the visible screen area? */
  private inView(p: Vec, margin: number): boolean {
    const hw = this.width / 2 / this.zoom + margin;
    const hh = this.height / 2 / this.zoom + margin;
    return Math.abs(p.x - this.camera.x) < hw && Math.abs(p.y - this.camera.y) < hh;
  }

  /** Unlit torches only show up under the flashlight; burning ones are always visible. */
  private drawTorches(ctx: CanvasRenderingContext2D, s: Session, lit: boolean): void {
    for (const t of s.torches) {
      if (t.lit !== lit || !this.inView(t.pos, 30)) continue;
      drawTorch(ctx, t, s.time);
    }
  }

  /** Warm orange colour added on top of the torch light pools. */
  private drawTorchTint(ctx: CanvasRenderingContext2D, s: Session): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const t of s.torches) {
      if (!t.lit || !this.inView(t.pos, TORCH_RADIUS)) continue;
      const f = torchFlicker(s.time, t.seed);
      const grad = ctx.createRadialGradient(t.pos.x, t.pos.y, 0, t.pos.x, t.pos.y, TORCH_RADIUS);
      grad.addColorStop(0, `rgba(255,140,50,${0.24 * f})`);
      grad.addColorStop(0.5, `rgba(255,110,40,${0.09 * f})`);
      grad.addColorStop(1, 'rgba(255,100,30,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      t.lightPoly.forEach((v, i) => (i === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y)));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawRemembered(ctx: CanvasRenderingContext2D, s: Session): void {
    if (this.rememberedVersion !== s.visitedVersion) {
      this.rememberedVersion = s.visitedVersion;
      const path = new Path2D();
      const seen = new Set<number>();
      s.visited.forEach((v, cell) => {
        if (!v) return;
        for (const w of s.maze.cellWalls[cell]) {
          if (seen.has(w)) continue;
          seen.add(w);
          const seg: Segment = s.maze.walls[w];
          path.moveTo(seg.a.x, seg.a.y);
          path.lineTo(seg.b.x, seg.b.y);
        }
      });
      this.rememberedPath = path;
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = this.theme.remembered;
    ctx.lineWidth = 3;
    ctx.stroke(this.rememberedPath);
  }

  private drawGateGlows(ctx: CanvasRenderingContext2D, s: Session): void {
    for (const g of s.gates) {
      if (!s.visited[g.from] && !s.visited[g.to]) continue;
      if (g.openAmount > 0.5) continue;
      ctx.strokeStyle = `hsla(${g.hue} 90% 65% / ${0.35 + Math.sin(s.time * 3 + g.id) * 0.1})`;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const seg of g.segments) {
        ctx.moveTo(seg.a.x, seg.a.y);
        ctx.lineTo(seg.b.x, seg.b.y);
      }
      ctx.stroke();
      // A small lock rune on the locked side once the number has been seen.
      if (g.seen) this.drawLockRune(ctx, g, s);
    }
  }

  private drawLockRune(ctx: CanvasRenderingContext2D, g: GateState, s: Session): void {
    const to = s.maze.layout.cells[g.to].center;
    const dx = to.x - g.center.x;
    const dy = to.y - g.center.y;
    const d = Math.hypot(dx, dy) || 1;
    const x = g.center.x + (dx / d) * 14;
    const y = g.center.y + (dy / d) * 14;
    ctx.fillStyle = `hsla(${g.hue} 90% 70% / 0.6)`;
    ctx.font = 'bold 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x, y);
  }

  private drawGateNumbers(ctx: CanvasRenderingContext2D, s: Session): void {
    for (const g of s.gates) {
      if (g.revealTimer <= 0) continue;
      const age = 3.2 - g.revealTimer;
      const pop = age < 0.25 ? 0.6 + (age / 0.25) * 0.6 : 1.2 - Math.min(0.2, (age - 0.25) * 0.4);
      const alpha = Math.min(1, g.revealTimer / 0.8);
      ctx.save();
      ctx.translate(g.center.x, g.center.y - 26 - age * 6);
      ctx.scale(pop, pop);
      ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 6;
      ctx.strokeStyle = `rgba(0,0,0,${alpha * 0.8})`;
      ctx.strokeText(String(g.number), 0, 0);
      ctx.shadowColor = `hsl(${g.hue} 100% 60%)`;
      ctx.shadowBlur = 18;
      ctx.fillStyle = `hsla(${g.hue} 100% 75% / ${alpha})`;
      ctx.fillText(String(g.number), 0, 0);
      ctx.restore();
    }
  }

  private drawStairs(ctx: CanvasRenderingContext2D, s: Session): void {
    for (const st of this.stairs) {
      if (this.inView(st.center, 60)) drawStairwell(ctx, st.center, st.half, st.up, s.time);
    }
  }

  private drawFootprints(ctx: CanvasRenderingContext2D, s: Session): void {
    for (const f of s.footprints) {
      const age = s.time - f.born;
      const life = FOOTPRINT_LIFE * (1 + f.wet);
      if (age > life) continue;
      drawFootprint(ctx, f.pos, f.angle, 0.32 * (1 - age / life), f.wet * Math.max(0, 1 - age / 25));
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, s: Session): void {
    const p = s.player;
    if (p.invulnerable > 0 && Math.floor(p.invulnerable * 10) % 2 === 0) return;
    drawTraveller(ctx, {
      pos: p.pos,
      aim: p.aim,
      moveAngle: p.moveAngle,
      moving: p.moving,
      walkPhase: p.walkPhase,
      lightOn: p.lightOn && p.battery > 0,
      time: s.time,
    });
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const pt of this.particles) {
      const a = pt.life / pt.maxLife;
      ctx.fillStyle = `hsla(${pt.hue} 90% 70% / ${a})`;
      ctx.beginPath();
      ctx.arc(pt.pos.x, pt.pos.y, pt.size * (0.5 + a * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawScreenEffects(ctx: CanvasRenderingContext2D, s: Session): void {
    const w = this.width;
    const h = this.height;
    const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.6)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, w, h);

    if (s.player.hurtFlash < 0.6) {
      ctx.fillStyle = `rgba(180,20,40,${0.35 * (1 - s.player.hurtFlash / 0.6)})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (this.floorFade > 0) {
      // Eyes adjusting after the stairs: black that opens from the centre.
      const f = this.floorFade;
      const open = Math.max(w, h) * (1.15 - f);
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.max(0, open * 0.35), w / 2, h / 2, Math.max(1, open));
      g.addColorStop(0, `rgba(0,0,0,${f * f})`);
      g.addColorStop(1, `rgba(0,0,0,${Math.min(1, f * 1.6)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private drawJoystick(ctx: CanvasRenderingContext2D, j: { origin: Vec; knob: Vec }): void {
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(j.origin.x, j.origin.y, 60, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.arc(j.knob.x, j.knob.y, 24, 0, Math.PI * 2);
    ctx.fill();
  }
}

// --- helpers ------------------------------------------------------------

function lerpVec(a: Vec, b: Vec, t: number): Vec {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function tracePolygon(path: Path2D, poly: readonly Vec[]): void {
  poly.forEach((p, i) => (i === 0 ? path.moveTo(p.x, p.y) : path.lineTo(p.x, p.y)));
  path.closePath();
}

function fillPolygonGradient(
  ctx: CanvasRenderingContext2D,
  poly: readonly Vec[],
  center: Vec,
  radius: number,
  stops: [number, number][],
): void {
  if (poly.length < 3 || radius <= 0) return;
  const grad = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius);
  for (const [at, alpha] of stops) grad.addColorStop(at, `rgba(0,0,0,${Math.max(0, Math.min(1, alpha))})`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  poly.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fill();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Closed outline through the midpoints of a polygon's edges, for soft blobby shapes. */
function smoothClosedPath(poly: readonly Vec[]): Path2D {
  const path = new Path2D();
  const n = poly.length;
  const mid = (a: Vec, b: Vec) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const start = mid(poly[n - 1], poly[0]);
  path.moveTo(start.x, start.y);
  for (let i = 0; i < n; i++) {
    const m = mid(poly[i], poly[(i + 1) % n]);
    path.quadraticCurveTo(poly[i].x, poly[i].y, m.x, m.y);
  }
  path.closePath();
  return path;
}
