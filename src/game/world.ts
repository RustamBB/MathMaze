import { dist, segmentMidpoint, type Segment, type Vec } from '../core/geometry';
import { Rng } from '../core/rng';
import { isStairLink } from '../maze/floors';
import { generateMaze, inSubtree, subtreeSizes, treeChildren } from '../maze/generate';
import { pairKey, type Maze } from '../maze/types';
import type { LevelConfig } from './levels';
import { placePuddles, type PuddleDef } from './puddles';
import { drawGateNumbers } from './puzzles';

export interface GateDef {
  id: number;
  /** Cell on the start side; passing from here is free and reveals the number. */
  from: number;
  /** Cell on the far side; going back from here requires solving a puzzle. */
  to: number;
  number: number;
  onPath: boolean;
  segments: Segment[];
  center: Vec;
  /** Colour hue so the player can tell gates apart. */
  hue: number;
}

export type PickupKind = 'battery' | 'shrine';

export interface PickupDef {
  id: number;
  kind: PickupKind;
  cell: number;
  pos: Vec;
}

/** A torch fixed to a wall, lighting the cell it faces. */
export interface TorchDef {
  id: number;
  cell: number;
  /** Where the bracket meets the wall. */
  mount: Vec;
  /** Where the flame burns, a little way out from the wall. */
  pos: Vec;
  /** Direction from the wall into the cell, radians. */
  angle: number;
  /** Burning when the level starts; unlit torches can be lit by the player. */
  lit: boolean;
}

export interface WorldDef {
  config: LevelConfig;
  maze: Maze;
  gates: GateDef[];
  pickups: PickupDef[];
  torches: TorchDef[];
  puddles: PuddleDef[];
  shadowSpawns: number[];
}

/** Fraction of torches already burning when a level starts, by tier. */
export function torchLitFraction(tier: number): number {
  return tier <= 2 ? 0.6 : tier === 3 ? 0.45 : 0.3;
}

/** Picks one wall of `cell` long enough to hold a torch and returns its mounting. */
function torchMount(maze: Maze, cell: number, rng: Rng): { mount: Vec; pos: Vec; angle: number } | null {
  const center = maze.layout.cells[cell].center;
  const options = maze.cellWalls[cell]
    .map((i) => maze.walls[i])
    .filter((w) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) >= 26);
  if (options.length === 0) return null;
  const wall = rng.pick(options);
  const mount = segmentMidpoint(wall);
  const dx = wall.b.x - wall.a.x;
  const dy = wall.b.y - wall.a.y;
  const l = Math.hypot(dx, dy);
  let nx = -dy / l;
  let ny = dx / l;
  if (nx * (center.x - mount.x) + ny * (center.y - mount.y) < 0) {
    nx = -nx;
    ny = -ny;
  }
  return { mount, pos: { x: mount.x + nx * 9, y: mount.y + ny * 9 }, angle: Math.atan2(ny, nx) };
}

/**
 * Spreads torches across the maze with farthest-point sampling, starting at
 * the entrance so the first room is always lit.
 */
function placeTorches(maze: Maze, rng: Rng, tier: number): TorchDef[] {
  const cells = maze.layout.cells;
  const count = Math.max(3, Math.min(16, Math.round(cells.length / 13)));
  const candidates = rng.shuffle(cells.map((c) => c.id).filter((c) => c !== maze.exit));
  const chosen: number[] = [];
  if (candidates.includes(maze.start)) chosen.push(maze.start);
  while (chosen.length < count) {
    let best = -1;
    let bestDist = -1;
    for (const c of candidates) {
      if (chosen.includes(c)) continue;
      let d = Infinity;
      for (const o of chosen) d = Math.min(d, dist(cells[c].center, cells[o].center));
      if (d > bestDist) {
        bestDist = d;
        best = c;
      }
    }
    if (best < 0 || (chosen.length > 0 && bestDist < 2.5 * 64)) break;
    chosen.push(best);
  }

  const litFraction = torchLitFraction(tier);
  const torches: TorchDef[] = [];
  for (const cell of chosen) {
    const m = torchMount(maze, cell, rng);
    if (!m) continue;
    const lit = cell === maze.start || rng.chance(litFraction);
    torches.push({ id: torches.length, cell, ...m, lit });
  }
  return torches;
}

const GATE_HUES = [42, 190, 320, 120, 270, 0, 160, 220];

/** Cells that are leaves of the passage tree (dead ends). */
function deadEnds(maze: Maze): number[] {
  return maze.links
    .map((l, i) => (l.length === 1 && i !== maze.start && i !== maze.exit ? i : -1))
    .filter((i) => i >= 0);
}

/**
 * Picks path edges spread evenly between start and exit, away from both ends.
 * `blocked(idx)` rules out edges that cannot hold a gate (staircases); a pick
 * that lands on one moves to the nearest free edge.
 */
export function choosePathGateEdges(solution: number[], count: number, blocked: (idx: number) => boolean = () => false): number[] {
  const edges = solution.length - 1;
  if (edges < 4 || count <= 0) return [];
  const lo = 2;
  const hi = edges - 2; // keep the last edge free so the exit is not right behind a gate
  const usable = hi - lo + 1;
  const n = Math.min(count, Math.max(1, Math.floor(usable / 3)));
  const picks: number[] = [];
  for (let i = 0; i < n; i++) {
    const ideal = lo + Math.floor(((i + 0.5) * usable) / n);
    for (let off = 0; off <= usable; off++) {
      const idx = [ideal + off, ideal - off].find((k) => k >= lo && k <= hi && !blocked(k) && !picks.includes(k));
      if (idx !== undefined) {
        picks.push(idx);
        break;
      }
    }
  }
  return picks.sort((a, b) => a - b);
}

export function buildWorld(config: LevelConfig, numberSeed: number): WorldDef {
  const layoutRng = new Rng(config.seed);
  const maze = generateMaze(config.shape, layoutRng);
  const rng = new Rng(numberSeed);

  const adjacencyEdges = new Map<string, Segment[]>();
  for (const a of maze.layout.adjacencies) adjacencyEdges.set(pairKey(a.a, a.b), a.edges);
  const onSolution = new Set(maze.solution);
  const sizes = subtreeSizes(maze);
  const children = treeChildren(maze);

  // --- Gates -------------------------------------------------------------
  const gateEdges: { from: number; to: number; onPath: boolean }[] = [];
  const stairCells = new Set((maze.layout.stairs ?? []).flatMap((s) => [s.lower, s.upper]));
  const onStair = (idx: number) => isStairLink(maze.layout, maze.solution[idx], maze.solution[idx + 1]);
  for (const idx of choosePathGateEdges(maze.solution, config.pathGates, onStair)) {
    gateEdges.push({ from: maze.solution[idx], to: maze.solution[idx + 1], onPath: true });
  }

  const branchRoots: { from: number; to: number; size: number }[] = [];
  for (const cell of maze.solution) {
    for (const ch of children[cell]) {
      if (!onSolution.has(ch) && sizes[ch] >= 3) branchRoots.push({ from: cell, to: ch, size: sizes[ch] });
    }
  }
  branchRoots.sort((a, b) => b.size - a.size);
  for (const b of branchRoots.slice(0, config.sideGates)) gateEdges.push({ ...b, onPath: false });

  const numbers = drawGateNumbers(config.tier, gateEdges.length, rng);
  const gates: GateDef[] = gateEdges.map((e, id) => {
    const segments = adjacencyEdges.get(pairKey(e.from, e.to)) ?? [];
    const mids = segments.map(segmentMidpoint);
    const center = mids.reduce((acc, m) => ({ x: acc.x + m.x / mids.length, y: acc.y + m.y / mids.length }), { x: 0, y: 0 });
    return {
      id,
      from: e.from,
      to: e.to,
      number: numbers[id],
      onPath: e.onPath,
      segments,
      center,
      hue: GATE_HUES[id % GATE_HUES.length],
    };
  });
  // Path gates in walking order make "first"/"last" exit codes meaningful.
  const pathOrder = new Map(maze.solution.map((c, i) => [c, i]));
  gates.sort((a, b) => {
    if (a.onPath !== b.onPath) return a.onPath ? -1 : 1;
    if (a.onPath) return (pathOrder.get(a.from) ?? 0) - (pathOrder.get(b.from) ?? 0);
    return a.id - b.id;
  });
  gates.forEach((g, i) => {
    g.id = i;
    g.hue = GATE_HUES[i % GATE_HUES.length];
  });

  // --- Water ---------------------------------------------------------------
  // Placed from the layout seed, so puddles stay put between attempts.
  const puddles = placePuddles(maze, new Rng(config.seed ^ 0x2c1b3c6d), stairCells);
  const wetCells = new Set(puddles.map((p) => p.cell));

  // --- Pickups -----------------------------------------------------------
  // Rewards go first into dead ends behind side gates, then any other dead end,
  // deepest first, so exploring a gated branch is usually worth it.
  const sideRoots = gates.filter((g) => !g.onPath).map((g) => g.to);
  const ends = deadEnds(maze);
  const gatedEnds = ends.filter((c) => sideRoots.some((r) => inSubtree(maze, c, r)));
  const otherEnds = ends.filter((c) => !gatedEnds.includes(c));
  rng.shuffle(gatedEnds);
  rng.shuffle(otherEnds);
  otherEnds.sort((a, b) => maze.depth[b] - maze.depth[a]);

  const pool = [...gatedEnds, ...otherEnds];
  const used = new Set<number>([maze.start, maze.exit, ...stairCells]);
  const pickups: PickupDef[] = [];
  const take = (kind: PickupKind, count: number) => {
    for (let i = 0; i < count; i++) {
      // Shrines stand on dry ground; batteries may lie in water.
      const ok = (c: number) => !used.has(c) && (kind !== 'shrine' || !wetCells.has(c));
      let cell = pool.find(ok);
      if (cell === undefined) {
        // Not enough dead ends: fall back to any free cell off the solution path.
        const free = maze.layout.cells.map((c) => c.id).filter((c) => ok(c) && !onSolution.has(c));
        if (free.length === 0) return;
        cell = rng.pick(free);
      }
      used.add(cell);
      pickups.push({ id: pickups.length, kind, cell, pos: { ...maze.layout.cells[cell].center } });
    }
  };
  take('shrine', config.shrines);
  take('battery', config.batteries);

  // --- Shadows -----------------------------------------------------------
  const maxDepth = Math.max(...maze.depth);
  const far = maze.layout.cells
    .map((c) => c.id)
    .filter((c) => maze.depth[c] > Math.max(6, maxDepth * 0.35) && c !== maze.exit);
  rng.shuffle(far);
  const shadowSpawns = far.slice(0, config.shadows);

  const torches = placeTorches(maze, new Rng(config.seed ^ 0x7f4a7c15), config.tier);

  return { config, maze, gates, pickups, torches, puddles, shadowSpawns };
}
