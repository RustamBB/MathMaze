import { pointInPolygon, type Rect, type Segment, type Vec } from '../core/geometry';
import type { Cell } from './types';

/** Uniform grid hash used to find items near a point quickly. */
class GridHash {
  private readonly buckets = new Map<number, number[]>();

  constructor(private readonly size: number) {}

  private key(bx: number, by: number): number {
    // Pack two signed 16-bit bucket coordinates into one number.
    return ((bx + 32768) << 16) | (by + 32768);
  }

  insert(id: number, r: Rect): void {
    const x0 = Math.floor(r.minX / this.size);
    const x1 = Math.floor(r.maxX / this.size);
    const y0 = Math.floor(r.minY / this.size);
    const y1 = Math.floor(r.maxY / this.size);
    for (let bx = x0; bx <= x1; bx++) {
      for (let by = y0; by <= y1; by++) {
        const k = this.key(bx, by);
        const list = this.buckets.get(k);
        if (list) list.push(id);
        else this.buckets.set(k, [id]);
      }
    }
  }

  /** Calls `visit` for every id whose bucket overlaps `r` (may repeat ids). */
  forEach(r: Rect, visit: (id: number) => void): void {
    const x0 = Math.floor(r.minX / this.size);
    const x1 = Math.floor(r.maxX / this.size);
    const y0 = Math.floor(r.minY / this.size);
    const y1 = Math.floor(r.maxY / this.size);
    for (let bx = x0; bx <= x1; bx++) {
      for (let by = y0; by <= y1; by++) {
        const list = this.buckets.get(this.key(bx, by));
        if (list) for (const id of list) visit(id);
      }
    }
  }
}

/** Fast lookup of wall segments near a region, without duplicates. */
export class SegmentIndex {
  private readonly hash: GridHash;
  private readonly stamp: Uint32Array;
  private query = 0;

  constructor(readonly segments: readonly Segment[], bucketSize = 128) {
    this.hash = new GridHash(bucketSize);
    this.stamp = new Uint32Array(segments.length);
    segments.forEach((s, i) => {
      this.hash.insert(i, {
        minX: Math.min(s.a.x, s.b.x),
        minY: Math.min(s.a.y, s.b.y),
        maxX: Math.max(s.a.x, s.b.x),
        maxY: Math.max(s.a.y, s.b.y),
      });
    });
  }

  /** Appends segments overlapping `r` into `out` and returns it. */
  near(r: Rect, out: Segment[] = []): Segment[] {
    this.query = (this.query + 1) >>> 0;
    if (this.query === 0) {
      this.stamp.fill(0);
      this.query = 1;
    }
    const q = this.query;
    this.hash.forEach(r, (id) => {
      if (this.stamp[id] !== q) {
        this.stamp[id] = q;
        out.push(this.segments[id]);
      }
    });
    return out;
  }

  around(p: Vec, radius: number, out: Segment[] = []): Segment[] {
    return this.near({ minX: p.x - radius, minY: p.y - radius, maxX: p.x + radius, maxY: p.y + radius }, out);
  }
}

/** Finds which maze cell contains a point. */
export class CellLocator {
  private readonly hash = new GridHash(96);

  constructor(private readonly cells: readonly Cell[], private readonly links: readonly number[][]) {
    cells.forEach((c) => this.hash.insert(c.id, c.bounds));
  }

  /** Looks at `hint` and its neighbors first, then falls back to the hash. */
  locate(p: Vec, hint = -1): number {
    if (hint >= 0) {
      if (this.contains(hint, p)) return hint;
      for (const n of this.links[hint]) if (this.contains(n, p)) return n;
    }
    let found = -1;
    this.hash.forEach({ minX: p.x, minY: p.y, maxX: p.x, maxY: p.y }, (id) => {
      if (found === -1 && this.contains(id, p)) found = id;
    });
    return found;
  }

  private contains(id: number, p: Vec): boolean {
    const c = this.cells[id];
    const b = c.bounds;
    if (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY) return false;
    return pointInPolygon(p, c.poly);
  }
}
