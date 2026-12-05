import type { Rng } from '../core/rng';
import type { Segment } from '../core/geometry';
import { buildFloors } from './floors';
import { pairKey, type CellLayout, type Maze, type ShapeSpec } from './types';

/** Neighbor lists over the full layout (ignoring walls). */
export function layoutNeighbors(layout: CellLayout): number[][] {
  const adj: number[][] = layout.cells.map(() => []);
  for (const a of layout.adjacencies) {
    adj[a.a].push(a.b);
    adj[a.b].push(a.a);
  }
  return adj;
}

/**
 * Carves a perfect maze (a spanning tree) with the randomized depth-first
 * "recursive backtracker" algorithm. Returns the set of open passages.
 */
export function carvePassages(layout: CellLayout, rng: Rng): Set<string> {
  const n = layout.cells.length;
  const adj = layoutNeighbors(layout);
  const passages = new Set<string>();
  if (n === 0) return passages;
  const visited = new Uint8Array(n);
  const startCell = rng.int(0, n - 1);
  const stack = [startCell];
  visited[startCell] = 1;
  while (stack.length) {
    const current = stack[stack.length - 1];
    const options = adj[current].filter((c) => !visited[c]);
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const next = rng.pick(options);
    visited[next] = 1;
    passages.add(pairKey(current, next));
    stack.push(next);
  }
  return passages;
}

/** Breadth-first distances over a neighbor list; -1 for unreachable cells. */
export function bfs(links: number[][], from: number): { dist: Int32Array; parent: Int32Array } {
  const dist = new Int32Array(links.length).fill(-1);
  const parent = new Int32Array(links.length).fill(-1);
  dist[from] = 0;
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const c = queue[head];
    for (const n of links[c]) {
      if (dist[n] === -1) {
        dist[n] = dist[c] + 1;
        parent[n] = c;
        queue.push(n);
      }
    }
  }
  return { dist, parent };
}

function farthest(dist: Int32Array): number {
  let best = 0;
  for (let i = 1; i < dist.length; i++) if (dist[i] > dist[best]) best = i;
  return best;
}

/** Assembles a maze from a layout and an explicit set of passages. */
export function mazeFromPassages(shape: ShapeSpec, layout: CellLayout, passages: Set<string>, rng: Rng): Maze {
  const n = layout.cells.length;
  const links: number[][] = layout.cells.map(() => []);
  const walls: Segment[] = [];
  const cellWalls: number[][] = layout.cells.map(() => []);

  for (const seg of layout.boundary) walls.push(seg);
  // Assign boundary walls to the cells they border: a boundary edge belongs to
  // exactly one cell, so look it up by polygon membership.
  const boundaryOwner = new Map<string, number>();
  for (const cell of layout.cells) {
    for (let i = 0; i < cell.poly.length; i++) {
      const a = cell.poly[i];
      const b = cell.poly[(i + 1) % cell.poly.length];
      boundaryOwner.set(edgeId(a, b), cell.id);
    }
  }
  layout.boundary.forEach((seg, i) => {
    const owner = boundaryOwner.get(edgeId(seg.a, seg.b));
    if (owner !== undefined) cellWalls[owner].push(i);
  });

  for (const adj of layout.adjacencies) {
    if (passages.has(pairKey(adj.a, adj.b))) {
      links[adj.a].push(adj.b);
      links[adj.b].push(adj.a);
    } else {
      for (const seg of adj.edges) {
        const idx = walls.length;
        walls.push(seg);
        cellWalls[adj.a].push(idx);
        cellWalls[adj.b].push(idx);
      }
    }
  }

  let start: number;
  let exit: number;
  const stairs = layout.stairs ?? [];
  if (stairs.length > 0) {
    // Several floors: enter on the ground floor as far as possible from the
    // first staircase, and leave from the top floor as far as possible from
    // where the last staircase arrives.
    const top = stairs.length;
    start = farthestOnFloor(layout, bfs(links, stairs[0].lower).dist, 0);
    exit = farthestOnFloor(layout, bfs(links, stairs[top - 1].upper).dist, top);
  } else {
    // Start and exit: approximate the tree's diameter (double BFS).
    const probe = n > 0 ? rng.int(0, n - 1) : 0;
    start = farthest(bfs(links, probe).dist);
    exit = farthest(bfs(links, start).dist);
  }
  const fromStart = bfs(links, start);

  const solution: number[] = [];
  for (let c = exit; c !== -1; c = fromStart.parent[c]) solution.push(c);
  solution.reverse();

  return {
    shape,
    layout,
    links,
    walls,
    cellWalls,
    start,
    exit,
    parent: Array.from(fromStart.parent),
    depth: Array.from(fromStart.dist),
    solution,
  };
}

function farthestOnFloor(layout: CellLayout, dist: Int32Array, floor: number): number {
  let best = -1;
  for (let i = 0; i < dist.length; i++) {
    if ((layout.cells[i].floor ?? 0) !== floor) continue;
    if (best < 0 || dist[i] > dist[best]) best = i;
  }
  return Math.max(0, best);
}

function edgeId(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const k1 = `${a.x.toFixed(3)},${a.y.toFixed(3)}`;
  const k2 = `${b.x.toFixed(3)},${b.y.toFixed(3)}`;
  return k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
}

export function generateMaze(shape: ShapeSpec, rng: Rng): Maze {
  const layout = buildFloors(shape, rng);
  const passages = carvePassages(layout, rng);
  return mazeFromPassages(shape, layout, passages, rng);
}

/** Children of each cell in the spanning tree rooted at the maze start. */
export function treeChildren(maze: Maze): number[][] {
  const children: number[][] = maze.layout.cells.map(() => []);
  maze.parent.forEach((p, c) => {
    if (p >= 0) children[p].push(c);
  });
  return children;
}

/** Size of the subtree hanging below each cell (cell itself included). */
export function subtreeSizes(maze: Maze): number[] {
  const children = treeChildren(maze);
  const order = maze.layout.cells.map((c) => c.id).sort((a, b) => maze.depth[b] - maze.depth[a]);
  const size = new Array<number>(maze.layout.cells.length).fill(1);
  for (const c of order) {
    for (const ch of children[c]) size[c] += size[ch];
  }
  return size;
}

/** Is `cell` inside the subtree rooted at `root`? */
export function inSubtree(maze: Maze, cell: number, root: number): boolean {
  for (let c = cell; c !== -1; c = maze.parent[c]) {
    if (c === root) return true;
  }
  return false;
}
