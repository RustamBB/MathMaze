import type { Rng } from '../core/rng';
import { distToSegment, type Vec } from '../core/geometry';
import { bfs, layoutNeighbors } from './generate';
import { buildShape } from './shapes';
import type { Adjacency, Cell, CellLayout, ShapeSpec, Stair } from './types';

/**
 * Empty space left between two storeys in world space. Floors are laid out
 * side by side, far enough apart that no light, sound or wall of one floor
 * reaches the next; the only way between them is a staircase.
 */
export const FLOOR_GAP = 1400;

/** Distance from a room's centre to its nearest wall. */
export function roomInradius(cell: Cell): number {
  let r = Infinity;
  for (let i = 0; i < cell.poly.length; i++) {
    r = Math.min(r, distToSegment(cell.center, cell.poly[i], cell.poly[(i + 1) % cell.poly.length]));
  }
  return r;
}

const shift = (p: Vec, dx: number): Vec => ({ x: p.x + dx, y: p.y });

/** Copies a single-floor layout onto storey `floor`, `dx` to the right, with ids offset by `base`. */
function placeFloor(layout: CellLayout, floor: number, dx: number, base: number): Pick<CellLayout, 'cells' | 'adjacencies' | 'boundary'> {
  const cells: Cell[] = layout.cells.map((c) => ({
    id: c.id + base,
    poly: c.poly.map((p) => shift(p, dx)),
    center: shift(c.center, dx),
    bounds: { minX: c.bounds.minX + dx, maxX: c.bounds.maxX + dx, minY: c.bounds.minY, maxY: c.bounds.maxY },
    tone: c.tone,
    floor,
  }));
  const adjacencies: Adjacency[] = layout.adjacencies.map((a) => ({
    a: a.a + base,
    b: a.b + base,
    edges: a.edges.map((e) => ({ a: shift(e.a, dx), b: shift(e.b, dx) })),
  }));
  const boundary = layout.boundary.map((e) => ({ a: shift(e.a, dx), b: shift(e.b, dx) }));
  return { cells, adjacencies, boundary };
}

/**
 * Picks the room (by local index) for each staircase. Stairs sit in roomy
 * cells, and each one is far from where the previous staircase arrives, so
 * every floor has to be crossed before you can climb again.
 */
export function chooseStairRooms(layout: CellLayout, stairCount: number, rng: Rng): number[] {
  const n = layout.cells.length;
  const radii = layout.cells.map(roomInradius);
  const sorted = [...radii].sort((a, b) => a - b);
  const median = sorted[Math.floor(n / 2)];
  const roomy = layout.cells.map((c) => c.id).filter((i) => radii[i] >= median * 0.999);
  const adj = layoutNeighbors(layout);
  const rooms: number[] = [];
  let arrival = rng.pick(roomy);
  for (let k = 0; k < stairCount; k++) {
    if (k === 0) {
      rooms.push(arrival);
      continue;
    }
    const { dist } = bfs(adj, arrival);
    const far = Math.max(...Array.from(dist));
    const options = roomy.filter((i) => i !== arrival && dist[i] >= far * 0.6);
    const next = options.length > 0 ? rng.pick(options) : roomy.find((i) => i !== arrival) ?? (arrival + 1) % n;
    rooms.push(next);
    arrival = next;
  }
  return rooms;
}

/**
 * Builds a multi-storey layout: `spec.floors` copies of the same shape, joined
 * by one staircase between each pair of consecutive floors. A staircase is an
 * adjacency with no shared edge, so it is always carved (it is the only link
 * between its floors) and never becomes a wall or a gate.
 */
export function buildFloors(spec: ShapeSpec, rng: Rng): CellLayout {
  const floors = Math.max(1, Math.floor(spec.floors ?? 1));
  const base = buildShape({ ...spec, floors: undefined });
  if (floors === 1) return base;

  const n = base.cells.length;
  const width = base.bounds.maxX - base.bounds.minX;
  const pitch = width + FLOOR_GAP;
  const cells: Cell[] = [];
  const adjacencies: Adjacency[] = [];
  const boundary: CellLayout['boundary'] = [];
  for (let f = 0; f < floors; f++) {
    const part = placeFloor(base, f, f * pitch, f * n);
    cells.push(...part.cells);
    adjacencies.push(...part.adjacencies);
    boundary.push(...part.boundary);
  }

  const stairs: Stair[] = chooseStairRooms(base, floors - 1, rng).map((room, f) => ({
    lower: f * n + room,
    upper: (f + 1) * n + room,
  }));
  for (const s of stairs) adjacencies.push({ a: s.lower, b: s.upper, edges: [] });

  return {
    cells,
    adjacencies,
    boundary,
    bounds: { ...base.bounds, maxX: base.bounds.maxX + (floors - 1) * pitch },
    floors,
    stairs,
  };
}

/** Storey of a cell (0 for single-floor mazes). */
export function floorOf(layout: CellLayout, cell: number): number {
  return layout.cells[cell]?.floor ?? 0;
}

/** For every cell, the staircase it holds and where it leads, or null. */
export function stairLookup(layout: CellLayout): ({ to: number; up: boolean } | null)[] {
  const out: ({ to: number; up: boolean } | null)[] = layout.cells.map(() => null);
  for (const s of layout.stairs ?? []) {
    out[s.lower] = { to: s.upper, up: true };
    out[s.upper] = { to: s.lower, up: false };
  }
  return out;
}

/** Is the link between `a` and `b` a staircase? */
export function isStairLink(layout: CellLayout, a: number, b: number): boolean {
  return (layout.stairs ?? []).some((s) => (s.lower === a && s.upper === b) || (s.lower === b && s.upper === a));
}
