import { distToSegment, pointInPolygon, polygonBounds, type Rect, type Vec } from '../core/geometry';
import type { Rng } from '../core/rng';
import type { Maze } from '../maze/types';

export interface PuddleDef {
  id: number;
  cell: number;
  center: Vec;
  /** Irregular outline of the water surface. */
  poly: Vec[];
  bounds: Rect;
  /** Typical radius, for effects. */
  radius: number;
}

/** Distance from a cell's centre to its nearest edge: the room's "inner radius". */
export function cellInradius(maze: Maze, cell: number): number {
  const c = maze.layout.cells[cell];
  let best = Infinity;
  for (let i = 0; i < c.poly.length; i++) {
    best = Math.min(best, distToSegment(c.center, c.poly[i], c.poly[(i + 1) % c.poly.length]));
  }
  return best;
}

/**
 * A blobby closed outline: a circle whose radius is bent by a few low
 * frequency waves with random phases, so no two puddles look alike.
 */
export function blobPolygon(center: Vec, radius: number, rng: Rng, points = 18): Vec[] {
  const waves = [
    { k: 2, amp: rng.range(0.08, 0.2), phase: rng.range(0, Math.PI * 2) },
    { k: 3, amp: rng.range(0.05, 0.14), phase: rng.range(0, Math.PI * 2) },
    { k: 5, amp: rng.range(0.02, 0.06), phase: rng.range(0, Math.PI * 2) },
  ];
  const stretch = rng.range(0.7, 1);
  const tilt = rng.range(0, Math.PI);
  const out: Vec[] = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    let r = 1;
    for (const w of waves) r += w.amp * Math.sin(a * w.k + w.phase);
    const lx = Math.cos(a) * r * radius;
    const ly = Math.sin(a) * r * radius * stretch;
    out.push({
      x: center.x + lx * Math.cos(tilt) - ly * Math.sin(tilt),
      y: center.y + lx * Math.sin(tilt) + ly * Math.cos(tilt),
    });
  }
  return out;
}

/** Scatters puddles over the maze, away from the start, exit and shrines. */
export function placePuddles(maze: Maze, rng: Rng, avoid: ReadonlySet<number>): PuddleDef[] {
  const cells = maze.layout.cells;
  const count = Math.max(2, Math.round(cells.length / 9));
  const candidates = rng.shuffle(
    cells.map((c) => c.id).filter((c) => c !== maze.start && c !== maze.exit && !avoid.has(c)),
  );
  const puddles: PuddleDef[] = [];
  for (const cell of candidates) {
    if (puddles.length >= count) break;
    const inner = cellInradius(maze, cell);
    if (inner < 16) continue;
    const c = cells[cell];
    const offset = inner * 0.25;
    const center = { x: c.center.x + rng.range(-offset, offset), y: c.center.y + rng.range(-offset, offset) };
    let radius = inner * rng.range(0.55, 0.85);
    let poly = blobPolygon(center, radius, rng);
    // Shrink until the water stays inside the room (it never runs under a wall).
    for (let tries = 0; tries < 6 && !poly.every((p) => pointInPolygon(p, c.poly)); tries++) {
      radius *= 0.82;
      poly = poly.map((p) => ({ x: center.x + (p.x - center.x) * 0.82, y: center.y + (p.y - center.y) * 0.82 }));
    }
    if (!poly.every((p) => pointInPolygon(p, c.poly)) || radius < 9) continue;
    puddles.push({ id: puddles.length, cell, center, poly, bounds: polygonBounds(poly), radius });
  }
  return puddles;
}

export function inPuddle(p: Vec, puddle: PuddleDef): boolean {
  const b = puddle.bounds;
  if (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY) return false;
  return pointInPolygon(p, puddle.poly);
}
