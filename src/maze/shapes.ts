import type { Vec } from '../core/geometry';
import { buildLayout } from './layout';
import type { CellLayout, MaskKind, ShapeSpec } from './types';

/** Base world size of one cell, in world units. */
export const CELL = 64;

const SQRT3 = Math.sqrt(3);

interface Candidate {
  poly: Vec[];
  /** Shading group passed through to the cell. */
  tone?: number;
  /** Normalised position in [0,1]x[0,1] across the board, used for masks. */
  u: number;
  v: number;
}

function passesMask(mask: MaskKind | undefined, u: number, v: number): boolean {
  const dx = u - 0.5;
  const dy = v - 0.5;
  switch (mask) {
    case 'circle':
      return dx * dx + dy * dy <= 0.25 + 1e-9;
    case 'diamond':
      return Math.abs(dx) + Math.abs(dy) <= 0.5 + 1e-9;
    default:
      return true;
  }
}

function squarePolygons(spec: ShapeSpec): Candidate[] {
  const out: Candidate[] = [];
  for (let r = 0; r < spec.rows; r++) {
    for (let c = 0; c < spec.cols; c++) {
      const x = c * CELL;
      const y = r * CELL;
      out.push({
        poly: [
          { x, y },
          { x: x + CELL, y },
          { x: x + CELL, y: y + CELL },
          { x, y: y + CELL },
        ],
        u: (c + 0.5) / spec.cols,
        v: (r + 0.5) / spec.rows,
      });
    }
  }
  return out;
}

/** Pointy-top hexagons in "odd-r" offset layout. */
function hexPolygons(spec: ShapeSpec): Candidate[] {
  const s = CELL * 0.7;
  const w = SQRT3 * s;
  const out: Candidate[] = [];
  for (let r = 0; r < spec.rows; r++) {
    for (let c = 0; c < spec.cols; c++) {
      const cx = w * (c + 0.5 * (r & 1)) + w / 2;
      const cy = s * 1.5 * r + s;
      const poly: Vec[] = [];
      for (let i = 0; i < 6; i++) {
        const ang = (Math.PI / 180) * (60 * i - 30);
        poly.push({ x: cx + s * Math.cos(ang), y: cy + s * Math.sin(ang) });
      }
      out.push({
        poly,
        u: (c + 0.5 + 0.5 * (r & 1)) / (spec.cols + 0.5),
        v: (r + 0.5) / spec.rows,
      });
    }
  }
  return out;
}

/** Alternating up/down equilateral triangles. */
function trianglePolygons(spec: ShapeSpec): Candidate[] {
  const side = CELL * 1.3;
  const h = (side * SQRT3) / 2;
  const out: Candidate[] = [];
  for (let r = 0; r < spec.rows; r++) {
    for (let c = 0; c < spec.cols; c++) {
      const x0 = (c * side) / 2;
      const up = (c + r) % 2 === 0;
      const poly: Vec[] = up
        ? [
            { x: x0, y: (r + 1) * h },
            { x: x0 + side / 2, y: r * h },
            { x: x0 + side, y: (r + 1) * h },
          ]
        : [
            { x: x0, y: r * h },
            { x: x0 + side, y: r * h },
            { x: x0 + side / 2, y: (r + 1) * h },
          ];
      out.push({
        poly,
        u: (c + 1) / (spec.cols + 1),
        v: (r + 0.5) / spec.rows,
      });
    }
  }
  return out;
}

/** Number of cells in each ring of a polar (circular) maze. ringCounts[0] is the hub. */
export function polarRingCounts(rings: number): number[] {
  const counts = [1];
  for (let k = 1; k <= rings; k++) {
    if (k === 1) {
      counts.push(6);
      continue;
    }
    const prev = counts[k - 1];
    const arc = ((k + 0.5) * 2 * Math.PI) / prev; // in ring widths
    counts.push(arc > 2.0 ? prev * 2 : prev);
  }
  return counts;
}

/**
 * Concentric rings around a hub. Arc edges are subdivided so that the
 * vertices on each boundary circle are shared exactly between the inner
 * and outer ring, which lets the generic layout builder find adjacencies.
 */
function polarPolygons(spec: ShapeSpec): Candidate[] {
  const rings = Math.max(1, spec.rows);
  const W = CELL;
  const counts = polarRingCounts(rings);
  const outerR = (rings + 1) * W;

  // Points on boundary circle k (radius k * W), for k = 1..rings+1.
  const resolution: number[] = [];
  for (let k = 1; k <= rings + 1; k++) {
    const inner = counts[k - 1];
    const outer = k <= rings ? counts[k] : counts[rings];
    const base = Math.max(inner, outer);
    const subdiv = Math.max(1, Math.ceil((2 * Math.PI * k * W) / base / (W * 0.45)));
    resolution[k] = base * subdiv;
  }
  const point = (k: number, i: number): Vec => {
    const n = resolution[k];
    const idx = ((i % n) + n) % n;
    const ang = (idx / n) * Math.PI * 2 - Math.PI / 2;
    return { x: outerR + k * W * Math.cos(ang), y: outerR + k * W * Math.sin(ang) };
  };

  const out: Candidate[] = [];
  // Hub.
  const hub: Vec[] = [];
  for (let i = 0; i < resolution[1]; i++) hub.push(point(1, i));
  out.push({ poly: hub, u: 0.5, v: 0.5 });

  for (let k = 1; k <= rings; k++) {
    const n = counts[k];
    const sIn = resolution[k] / n;
    const sOut = resolution[k + 1] / n;
    for (let j = 0; j < n; j++) {
      const poly: Vec[] = [];
      for (let i = j * sIn; i <= (j + 1) * sIn; i++) poly.push(point(k, i));
      for (let i = (j + 1) * sOut; i >= j * sOut; i--) poly.push(point(k + 1, i));
      out.push({ poly, u: 0.5, v: 0.5 });
    }
  }
  return out;
}

/** Stable pseudo-random value in [-1, 1] for an integer lattice point. */
function latticeNoise(i: number, j: number, salt: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

/**
 * Natural cave: a quad grid whose corners are nudged off the lattice, so
 * every room is a slightly different crooked shape. Shared corners use the
 * same nudge, so neighbouring rooms still fit together exactly.
 */
function cavePolygons(spec: ShapeSpec): Candidate[] {
  const S = CELL * 1.25;
  const jitter = S * 0.2;
  const corner = (i: number, j: number): Vec => ({
    x: i * S + latticeNoise(i, j, 1) * jitter,
    y: j * S + latticeNoise(i, j, 2) * jitter,
  });
  const out: Candidate[] = [];
  for (let r = 0; r < spec.rows; r++) {
    for (let c = 0; c < spec.cols; c++) {
      out.push({
        poly: [corner(c, r), corner(c + 1, r), corner(c + 1, r + 1), corner(c, r + 1)],
        u: (c + 0.5) / spec.cols,
        v: (r + 0.5) / spec.rows,
      });
    }
  }
  return out;
}

/**
 * Rhombille ("tumbling blocks"): every hexagon is split into three rhombi,
 * which shaded by orientation look like a field of cubes seen from above.
 */
function rhombillePolygons(spec: ShapeSpec): Candidate[] {
  const R = CELL * 0.9;
  const w = SQRT3 * R;
  const out: Candidate[] = [];
  for (let r = 0; r < spec.rows; r++) {
    for (let c = 0; c < spec.cols; c++) {
      const cx = w * (c + 0.5 * (r & 1)) + w / 2;
      const cy = R * 1.5 * r + R;
      const v: Vec[] = [];
      for (let i = 0; i < 6; i++) {
        const ang = (Math.PI / 180) * (60 * i - 30);
        v.push({ x: cx + R * Math.cos(ang), y: cy + R * Math.sin(ang) });
      }
      const centre = { x: cx, y: cy };
      const u = (c + 0.5 + 0.5 * (r & 1)) / (spec.cols + 0.5);
      const vv = (r + 0.5) / spec.rows;
      for (let k = 0; k < 3; k++) {
        out.push({ poly: [centre, v[2 * k], v[2 * k + 1], v[(2 * k + 2) % 6]], u, v: vv, tone: k });
      }
    }
  }
  return out;
}

/**
 * Palace (the 4.8.8 tiling): large octagonal halls on a grid with small
 * diamond-shaped chambers in the gaps between every four of them.
 */
function octagonPolygons(spec: ShapeSpec): Candidate[] {
  const side = CELL * 0.72;
  const pitch = side * (1 + Math.SQRT2);
  const ro = side / (2 * Math.sin(Math.PI / 8));
  const half = side / Math.SQRT2;
  const out: Candidate[] = [];
  const origin = ro;
  for (let r = 0; r < spec.rows; r++) {
    for (let c = 0; c < spec.cols; c++) {
      const cx = origin + c * pitch;
      const cy = origin + r * pitch;
      const poly: Vec[] = [];
      for (let k = 0; k < 8; k++) {
        const ang = Math.PI / 8 + (k * Math.PI) / 4;
        poly.push({ x: cx + ro * Math.cos(ang), y: cy + ro * Math.sin(ang) });
      }
      out.push({ poly, u: (c + 0.5) / spec.cols, v: (r + 0.5) / spec.rows, tone: 0 });
    }
  }
  for (let r = 0; r < spec.rows - 1; r++) {
    for (let c = 0; c < spec.cols - 1; c++) {
      const cx = origin + (c + 0.5) * pitch;
      const cy = origin + (r + 0.5) * pitch;
      out.push({
        poly: [
          { x: cx + half, y: cy },
          { x: cx, y: cy + half },
          { x: cx - half, y: cy },
          { x: cx, y: cy - half },
        ],
        u: (c + 1) / spec.cols,
        v: (r + 1) / spec.rows,
        tone: 1,
      });
    }
  }
  return out;
}

/**
 * Pentagonal "houses" (the prismatic pentagonal tiling): rows of squares
 * with a triangular roof, pairs of rows facing each other roof to roof.
 */
function pentagonPolygons(spec: ShapeSpec): Candidate[] {
  const s = CELL;
  const h = (s * SQRT3) / 2;
  const pairs = Math.max(1, Math.ceil(spec.rows / 2));
  const out: Candidate[] = [];
  for (let p = 0; p < pairs; p++) {
    const y0 = p * (2 * s + h);
    const y1 = y0 + s + h;
    const topOffset = (p % 2) * (s / 2);
    const bottomOffset = ((p + 1) % 2) * (s / 2);
    for (let c = 0; c < spec.cols; c++) {
      const x = topOffset + c * s;
      // Square with the roof hanging down.
      out.push({
        poly: [
          { x, y: y0 },
          { x: x + s, y: y0 },
          { x: x + s, y: y0 + s },
          { x: x + s / 2, y: y1 },
          { x, y: y0 + s },
        ],
        u: (c + 0.5) / spec.cols,
        v: (2 * p + 0.5) / (pairs * 2),
        tone: 0,
      });
    }
    if (2 * p + 1 >= spec.rows) continue;
    for (let c = 0; c < spec.cols; c++) {
      const x = bottomOffset + c * s;
      // Square with the roof pointing up.
      out.push({
        poly: [
          { x, y: y1 },
          { x: x + s / 2, y: y0 + s },
          { x: x + s, y: y1 },
          { x: x + s, y: y1 + s },
          { x, y: y1 + s },
        ],
        u: (c + 0.5) / spec.cols,
        v: (2 * p + 1.5) / (pairs * 2),
        tone: 1,
      });
    }
  }
  return out;
}

function candidatesFor(spec: ShapeSpec): Candidate[] {
  switch (spec.kind) {
    case 'cave':
      return cavePolygons(spec);
    case 'rhombille':
      return rhombillePolygons(spec);
    case 'octagon':
      return octagonPolygons(spec);
    case 'pentagon':
      return pentagonPolygons(spec);
    case 'square':
      return squarePolygons(spec);
    case 'hex':
      return hexPolygons(spec);
    case 'triangle':
      return trianglePolygons(spec);
    case 'polar':
      return polarPolygons(spec);
  }
}

/** Keeps only the largest connected group of cells, so masks never produce islands. */
function largestComponent(layout: CellLayout): Set<number> {
  const adj: number[][] = layout.cells.map(() => []);
  for (const a of layout.adjacencies) {
    adj[a.a].push(a.b);
    adj[a.b].push(a.a);
  }
  const seen = new Int32Array(layout.cells.length).fill(-1);
  let best: number[] = [];
  for (let s = 0; s < layout.cells.length; s++) {
    if (seen[s] !== -1) continue;
    const comp: number[] = [];
    const stack = [s];
    seen[s] = s;
    while (stack.length) {
      const c = stack.pop()!;
      comp.push(c);
      for (const n of adj[c]) {
        if (seen[n] === -1) {
          seen[n] = s;
          stack.push(n);
        }
      }
    }
    if (comp.length > best.length) best = comp;
  }
  return new Set(best);
}

export function buildShape(spec: ShapeSpec): CellLayout {
  const candidates = candidatesFor(spec).filter((c) => passesMask(spec.mask, c.u, c.v));
  const layout = buildLayout(
    candidates.map((c) => c.poly),
    candidates.map((c) => c.tone),
  );
  const keep = largestComponent(layout);
  if (keep.size === layout.cells.length) return layout;
  const kept = layout.cells.filter((c) => keep.has(c.id));
  return buildLayout(
    kept.map((c) => c.poly),
    kept.map((c) => c.tone),
  );
}
