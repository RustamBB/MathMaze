import { polygonBounds, polygonCentroid, unionRect, type Segment, type Vec } from '../core/geometry';
import type { Adjacency, Cell, CellLayout } from './types';

/**
 * Deduplicates vertices that should be identical but were computed from
 * different cell centers (and so differ by floating point noise).
 */
export class VertexRegistry {
  private readonly buckets = new Map<string, number[]>();
  readonly points: Vec[] = [];

  constructor(private readonly tolerance = 0.05) {}

  private bucketKey(bx: number, by: number): string {
    return `${bx},${by}`;
  }

  /** Returns the id of an existing vertex near `p`, registering it if new. */
  id(p: Vec): number {
    const bx = Math.floor(p.x);
    const by = Math.floor(p.y);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = this.buckets.get(this.bucketKey(bx + dx, by + dy));
        if (!list) continue;
        for (const id of list) {
          const q = this.points[id];
          if (Math.abs(q.x - p.x) <= this.tolerance && Math.abs(q.y - p.y) <= this.tolerance) {
            return id;
          }
        }
      }
    }
    const id = this.points.length;
    this.points.push({ x: p.x, y: p.y });
    const key = this.bucketKey(bx, by);
    const list = this.buckets.get(key);
    if (list) list.push(id);
    else this.buckets.set(key, [id]);
    return id;
  }
}

/**
 * Turns a list of cell polygons into a layout: shared polygon edges become
 * adjacencies, unshared edges become the outer boundary.
 */
export function buildLayout(polygons: Vec[][], tones?: readonly (number | undefined)[]): CellLayout {
  const registry = new VertexRegistry();
  const cells: Cell[] = [];
  const edgeOwners = new Map<string, { cells: number[]; v1: number; v2: number }>();

  polygons.forEach((rawPoly, cellId) => {
    const ids = rawPoly.map((p) => registry.id(p));
    // Drop consecutive duplicates produced by snapping.
    const cleanIds: number[] = [];
    for (const id of ids) {
      if (cleanIds.length === 0 || cleanIds[cleanIds.length - 1] !== id) cleanIds.push(id);
    }
    if (cleanIds.length > 1 && cleanIds[0] === cleanIds[cleanIds.length - 1]) cleanIds.pop();

    const poly = cleanIds.map((id) => registry.points[id]);
    cells.push({
      tone: tones?.[cellId],
      id: cellId,
      poly,
      center: polygonCentroid(poly),
      bounds: polygonBounds(poly),
    });

    for (let i = 0; i < cleanIds.length; i++) {
      const v1 = cleanIds[i];
      const v2 = cleanIds[(i + 1) % cleanIds.length];
      const key = v1 < v2 ? `${v1}-${v2}` : `${v2}-${v1}`;
      const owner = edgeOwners.get(key);
      if (owner) {
        if (!owner.cells.includes(cellId)) owner.cells.push(cellId);
      } else {
        edgeOwners.set(key, { cells: [cellId], v1, v2 });
      }
    }
  });

  const adjacencyMap = new Map<string, Adjacency>();
  const boundary: Segment[] = [];
  for (const { cells: owners, v1, v2 } of edgeOwners.values()) {
    const seg: Segment = { a: registry.points[v1], b: registry.points[v2] };
    if (owners.length === 1) {
      boundary.push(seg);
      continue;
    }
    const [a, b] = owners[0] < owners[1] ? [owners[0], owners[1]] : [owners[1], owners[0]];
    const key = `${a}:${b}`;
    const existing = adjacencyMap.get(key);
    if (existing) existing.edges.push(seg);
    else adjacencyMap.set(key, { a, b, edges: [seg] });
  }

  let bounds = cells[0]?.bounds ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  for (const c of cells) bounds = unionRect(bounds, c.bounds);

  return { cells, adjacencies: [...adjacencyMap.values()], boundary, bounds };
}
