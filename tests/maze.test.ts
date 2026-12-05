import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { bfs, generateMaze, subtreeSizes } from '../src/maze/generate';
import { buildShape, polarRingCounts } from '../src/maze/shapes';
import { distToSegment } from '../src/core/geometry';
import { PLAYER_RADIUS } from '../src/game/session';
import { CellLocator } from '../src/maze/spatial';
import type { ShapeSpec } from '../src/maze/types';

const SHAPES: ShapeSpec[] = [
  { kind: 'square', cols: 8, rows: 6 },
  { kind: 'square', cols: 11, rows: 11, mask: 'circle' },
  { kind: 'square', cols: 13, rows: 13, mask: 'diamond' },
  { kind: 'hex', cols: 7, rows: 7 },
  { kind: 'hex', cols: 10, rows: 10, mask: 'diamond' },
  { kind: 'triangle', cols: 13, rows: 7 },
  { kind: 'polar', cols: 0, rows: 5 },
  { kind: 'polar', cols: 0, rows: 9 },
  { kind: 'cave', cols: 9, rows: 7 },
  { kind: 'cave', cols: 12, rows: 12, mask: 'circle' },
  { kind: 'rhombille', cols: 6, rows: 6 },
  { kind: 'rhombille', cols: 9, rows: 9, mask: 'diamond' },
  { kind: 'octagon', cols: 6, rows: 5 },
  { kind: 'octagon', cols: 9, rows: 9, mask: 'circle' },
  { kind: 'pentagon', cols: 8, rows: 6 },
  { kind: 'pentagon', cols: 7, rows: 7 },
];

describe('shape layouts', () => {
  it('square grid has the expected adjacency count', () => {
    const layout = buildShape({ kind: 'square', cols: 5, rows: 4 });
    expect(layout.cells).toHaveLength(20);
    // Horizontal (4 per row * 4 rows) + vertical (5 per gap * 3 gaps).
    expect(layout.adjacencies).toHaveLength(16 + 15);
    expect(layout.boundary).toHaveLength(2 * (5 + 4));
  });

  it('hex cells in the interior have six neighbors', () => {
    const layout = buildShape({ kind: 'hex', cols: 6, rows: 6 });
    const degree = new Array(layout.cells.length).fill(0);
    for (const a of layout.adjacencies) {
      degree[a.a]++;
      degree[a.b]++;
    }
    expect(Math.max(...degree)).toBe(6);
  });

  it('triangle cells have at most three neighbors', () => {
    const layout = buildShape({ kind: 'triangle', cols: 9, rows: 5 });
    const degree = new Array(layout.cells.length).fill(0);
    for (const a of layout.adjacencies) {
      degree[a.a]++;
      degree[a.b]++;
    }
    expect(Math.max(...degree)).toBe(3);
  });

  it('polar ring counts only ever double', () => {
    const counts = polarRingCounts(12);
    expect(counts[0]).toBe(1);
    expect(counts[1]).toBe(6);
    for (let k = 2; k < counts.length; k++) {
      expect([counts[k - 1], counts[k - 1] * 2]).toContain(counts[k]);
    }
  });

  it('polar hub touches every cell of the first ring', () => {
    const layout = buildShape({ kind: 'polar', cols: 0, rows: 4 });
    const hubNeighbors = layout.adjacencies.filter((a) => a.a === 0 || a.b === 0);
    expect(hubNeighbors).toHaveLength(6);
  });

  it('every shape leaves room for the traveller', () => {
    for (const spec of SHAPES) {
      const layout = buildShape(spec);
      // Doorways: the shared edge between two rooms must fit the traveller with room to spare.
      for (const adj of layout.adjacencies) {
        const width = adj.edges.reduce((sum, e) => sum + Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y), 0);
        expect(width, `${spec.kind} doorway`).toBeGreaterThanOrEqual(2 * PLAYER_RADIUS + 8);
      }
      // Rooms: the centre must be far enough from every wall to stand in.
      for (const c of layout.cells) {
        let inner = Infinity;
        for (let i = 0; i < c.poly.length; i++) inner = Math.min(inner, distToSegment(c.center, c.poly[i], c.poly[(i + 1) % c.poly.length]));
        expect(inner, `${spec.kind} room`).toBeGreaterThanOrEqual(PLAYER_RADIUS + 6);
      }
    }
  });

  it('rhombille cells are rhombi in three orientations', () => {
    const layout = buildShape({ kind: 'rhombille', cols: 4, rows: 4 });
    expect(layout.cells).toHaveLength(48);
    expect(new Set(layout.cells.map((c) => c.tone))).toEqual(new Set([0, 1, 2]));
    for (const c of layout.cells) expect(c.poly).toHaveLength(4);
  });

  it('octagon palace mixes eight-sided halls and four-sided chambers', () => {
    const layout = buildShape({ kind: 'octagon', cols: 4, rows: 3 });
    const sides = layout.cells.map((c) => c.poly.length).sort();
    expect(sides.filter((n) => n === 8)).toHaveLength(12);
    expect(sides.filter((n) => n === 4)).toHaveLength(6);
    // Every chamber touches four halls.
    const degree = new Array(layout.cells.length).fill(0);
    for (const a of layout.adjacencies) {
      degree[a.a]++;
      degree[a.b]++;
    }
    layout.cells.forEach((c, i) => {
      if (c.poly.length === 4) expect(degree[i]).toBe(4);
    });
  });

  it('pentagon houses are all five-sided and their rows connect', () => {
    const layout = buildShape({ kind: 'pentagon', cols: 5, rows: 6 });
    expect(layout.cells).toHaveLength(30);
    for (const c of layout.cells) expect(c.poly).toHaveLength(5);
  });

  it('cave rooms are irregular but fit together', () => {
    const layout = buildShape({ kind: 'cave', cols: 6, rows: 5 });
    expect(layout.cells).toHaveLength(30);
    expect(layout.adjacencies).toHaveLength(5 * 5 + 6 * 4);
    const widths = layout.cells.map((c) => c.bounds.maxX - c.bounds.minX);
    expect(new Set(widths.map((w) => w.toFixed(2))).size).toBeGreaterThan(10);
  });

  it('masks keep a single connected region', () => {
    for (const spec of SHAPES) {
      const layout = buildShape(spec);
      const links: number[][] = layout.cells.map(() => []);
      for (const a of layout.adjacencies) {
        links[a.a].push(a.b);
        links[a.b].push(a.a);
      }
      const { dist } = bfs(links, 0);
      expect(Array.from(dist).every((d) => d >= 0)).toBe(true);
    }
  });
});

describe('maze generation', () => {
  for (const spec of SHAPES) {
    const name = `${spec.kind}${spec.mask ? `/${spec.mask}` : ''} ${spec.cols}x${spec.rows}`;

    it(`${name}: is a perfect maze (spanning tree)`, () => {
      const maze = generateMaze(spec, new Rng(42));
      const n = maze.layout.cells.length;
      const edges = maze.links.reduce((s, l) => s + l.length, 0) / 2;
      expect(edges).toBe(n - 1);
      const { dist } = bfs(maze.links, maze.start);
      expect(Array.from(dist).every((d) => d >= 0)).toBe(true);
    });

    it(`${name}: solution path runs from start to exit through passages`, () => {
      const maze = generateMaze(spec, new Rng(7));
      expect(maze.solution[0]).toBe(maze.start);
      expect(maze.solution[maze.solution.length - 1]).toBe(maze.exit);
      for (let i = 1; i < maze.solution.length; i++) {
        expect(maze.links[maze.solution[i - 1]]).toContain(maze.solution[i]);
      }
      expect(maze.depth[maze.exit]).toBe(maze.solution.length - 1);
    });

    it(`${name}: every cell center is located in its own cell`, () => {
      const maze = generateMaze(spec, new Rng(3));
      const locator = new CellLocator(maze.layout.cells, maze.links);
      for (const c of maze.layout.cells) expect(locator.locate(c.center)).toBe(c.id);
    });
  }

  it('is deterministic for a seed', () => {
    const a = generateMaze({ kind: 'hex', cols: 8, rows: 8 }, new Rng(99));
    const b = generateMaze({ kind: 'hex', cols: 8, rows: 8 }, new Rng(99));
    expect(a.links).toEqual(b.links);
    expect(a.start).toBe(b.start);
    expect(a.exit).toBe(b.exit);
  });

  it('walls never coincide with open passages', () => {
    const maze = generateMaze({ kind: 'square', cols: 6, rows: 6 }, new Rng(5));
    const key = (s: { a: { x: number; y: number }; b: { x: number; y: number } }) =>
      [`${s.a.x},${s.a.y}`, `${s.b.x},${s.b.y}`].sort().join('|');
    const wallKeys = new Set(maze.walls.map(key));
    for (const adj of maze.layout.adjacencies) {
      const open = maze.links[adj.a].includes(adj.b);
      for (const e of adj.edges) expect(wallKeys.has(key(e))).toBe(!open);
    }
  });

  it('subtree sizes add up to the whole maze at the root', () => {
    const maze = generateMaze({ kind: 'triangle', cols: 11, rows: 6 }, new Rng(11));
    expect(subtreeSizes(maze)[maze.start]).toBe(maze.layout.cells.length);
  });
});
