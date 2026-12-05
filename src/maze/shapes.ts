import type { Vec } from '../core/geometry';
import { buildLayout } from './layout';
import type { CellLayout, MaskKind, ShapeSpec } from './types';

/** Base world size of one cell, in world units. */
export const CELL = 64;

const SQRT3 = Math.sqrt(3);

interface Candidate {
  poly: Vec[];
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

function candidatesFor(spec: ShapeSpec): Candidate[] {
  switch (spec.kind) {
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
  const layout = buildLayout(candidates.map((c) => c.poly));
  const keep = largestComponent(layout);
  if (keep.size === layout.cells.length) return layout;
  return buildLayout(layout.cells.filter((c) => keep.has(c.id)).map((c) => c.poly));
}
