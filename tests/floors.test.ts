import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { CAMPAIGN_LENGTH, dailyConfig, levelConfig } from '../src/game/levels';
import { Session, STAIR_RADIUS, type SessionEvent } from '../src/game/session';
import { buildWorld, choosePathGateEdges } from '../src/game/world';
import { buildFloors, FLOOR_GAP, isStairLink, stairLookup } from '../src/maze/floors';
import { bfs, generateMaze } from '../src/maze/generate';
import { buildShape } from '../src/maze/shapes';
import { SHAPE_KINDS, type ShapeSpec } from '../src/maze/types';

const idle = { move: { x: 0, y: 0 }, aimAt: null, interact: false, toggleLight: false };

const TOWERS: ShapeSpec[] = SHAPE_KINDS.map((kind) => ({ kind, cols: kind === 'polar' ? 0 : 7, rows: kind === 'polar' ? 5 : 6, floors: 3 }));

/** Campaign levels with more than one floor. */
const MULTI = Array.from({ length: CAMPAIGN_LENGTH }, (_, i) => i + 1).filter((n) => (levelConfig(n).shape.floors ?? 1) > 1);

describe('floor layout', () => {
  it('a single floor is the plain shape', () => {
    const spec: ShapeSpec = { kind: 'hex', cols: 6, rows: 6 };
    const plain = buildShape(spec);
    const one = buildFloors({ ...spec, floors: 1 }, new Rng(1));
    expect(one.cells.length).toBe(plain.cells.length);
    expect(one.stairs ?? []).toHaveLength(0);
  });

  for (const spec of TOWERS) {
    it(`${spec.kind}: copies the floor and joins each pair with one staircase`, () => {
      const base = buildShape({ ...spec, floors: undefined });
      const layout = buildFloors(spec, new Rng(5));
      const n = base.cells.length;
      expect(layout.floors).toBe(3);
      expect(layout.cells).toHaveLength(3 * n);
      expect(layout.stairs).toHaveLength(2);
      layout.stairs!.forEach((st, f) => {
        const lo = layout.cells[st.lower];
        const hi = layout.cells[st.upper];
        expect(lo.floor).toBe(f);
        expect(hi.floor).toBe(f + 1);
        // Directly above: same room, one floor pitch to the right.
        expect(hi.center.y).toBeCloseTo(lo.center.y, 6);
        expect(hi.center.x - lo.center.x).toBeGreaterThan(FLOOR_GAP);
        expect(st.upper - st.lower).toBe(n);
      });
      // Arriving on a floor and leaving it again happen in different rooms.
      expect(layout.stairs![1].lower).not.toBe(layout.stairs![0].upper);
      // Floors never overlap: every cell lies in its own floor's band.
      const width = base.bounds.maxX - base.bounds.minX;
      for (const c of layout.cells) {
        const left = base.bounds.minX + (c.floor ?? 0) * (width + FLOOR_GAP);
        expect(c.bounds.minX).toBeGreaterThanOrEqual(left - 1e-6);
        expect(c.bounds.maxX).toBeLessThanOrEqual(left + width + 1e-6);
      }
    });

    it(`${spec.kind}: carves one maze through every floor, bottom to top`, () => {
      const maze = generateMaze(spec, new Rng(9));
      const n = maze.layout.cells.length;
      expect(maze.links.reduce((s, l) => s + l.length, 0) / 2).toBe(n - 1);
      expect(Array.from(bfs(maze.links, maze.start).dist).every((d) => d >= 0)).toBe(true);
      expect(maze.layout.cells[maze.start].floor).toBe(0);
      expect(maze.layout.cells[maze.exit].floor).toBe(2);
      // The way out climbs every staircase in order.
      const stairSteps = maze.solution
        .slice(1)
        .map((c, i) => [maze.solution[i], c])
        .filter(([a, b]) => isStairLink(maze.layout, a, b));
      expect(stairSteps).toEqual(maze.layout.stairs!.map((s) => [s.lower, s.upper]));
    });
  }
});

describe('multi-floor levels', () => {
  it('the campaign has several tower levels', () => {
    expect(MULTI.length).toBeGreaterThanOrEqual(4);
    expect(MULTI.some((n) => levelConfig(n).shape.floors === 3)).toBe(true);
  });

  it('some endless and daily levels have floors too', () => {
    const endless = Array.from({ length: 12 }, (_, i) => levelConfig(CAMPAIGN_LENGTH + 1 + i));
    expect(endless.some((c) => (c.shape.floors ?? 1) > 1)).toBe(true);
    const days = Array.from({ length: 30 }, (_, i) => dailyConfig(`2026-01-${String(i + 1).padStart(2, '0')}`));
    expect(days.some((c) => (c.shape.floors ?? 1) > 1)).toBe(true);
    expect(days.some((c) => (c.shape.floors ?? 1) === 1)).toBe(true);
  });

  for (const n of MULTI) {
    it(`level ${n}: stairs stay clear of gates, puddles and pickups`, () => {
      const world = buildWorld(levelConfig(n), 4);
      const { maze } = world;
      const stairCells = new Set(maze.layout.stairs!.flatMap((s) => [s.lower, s.upper]));
      for (const g of world.gates) {
        expect(isStairLink(maze.layout, g.from, g.to)).toBe(false);
        expect(g.segments.length).toBeGreaterThan(0);
      }
      expect(world.gates.filter((g) => g.onPath).length).toBe(levelConfig(n).pathGates);
      for (const p of world.pickups) expect(stairCells.has(p.cell)).toBe(false);
      for (const p of world.puddles) expect(stairCells.has(p.cell)).toBe(false);
    });
  }

  it('path gates skip a staircase edge and keep their count', () => {
    const solution = Array.from({ length: 20 }, (_, i) => i);
    const plain = choosePathGateEdges(solution, 4);
    const blocked = new Set(plain);
    const moved = choosePathGateEdges(solution, 4, (i) => blocked.has(i));
    expect(moved).toHaveLength(4);
    for (const i of moved) expect(blocked.has(i)).toBe(false);
  });
});

describe('taking the stairs', () => {
  const n = MULTI[0];

  function standOn(s: Session, cell: number, offset = 0): void {
    const c = s.maze.layout.cells[cell].center;
    s.player.pos = { x: c.x + offset, y: c.y };
    s.player.cell = cell;
  }

  it('walking onto the stairs climbs to the room above', () => {
    const s = new Session({ ...levelConfig(n), shadows: 0 }, 2);
    const st = s.maze.layout.stairs![0];
    expect(s.floor).toBe(0);
    standOn(s, st.lower, STAIR_RADIUS + 10);
    s.update(1 / 60, idle);
    expect(s.player.cell).toBe(st.lower);
    expect(s.interactTarget).toEqual({ kind: 'stairs', up: true });
    s.takeEvents();
    standOn(s, st.lower, 2);
    s.update(1 / 60, idle);
    expect(s.player.cell).toBe(st.upper);
    expect(s.floor).toBe(1);
    expect(s.visited[st.upper]).toBe(1);
    const events = s.takeEvents();
    expect(events).toContainEqual({ type: 'floor', floor: 1, up: true });
    expect(events.some((e: SessionEvent) => e.type === 'sound' && e.name === 'stairs')).toBe(true);
  });

  it('arriving on the stairs does not carry you straight back', () => {
    const s = new Session({ ...levelConfig(n), shadows: 0 }, 2);
    const st = s.maze.layout.stairs![0];
    standOn(s, st.lower, 1);
    s.update(1 / 60, idle);
    expect(s.player.cell).toBe(st.upper);
    for (let i = 0; i < 30; i++) s.update(1 / 60, idle);
    expect(s.player.cell).toBe(st.upper);
    // Step off and back on: now the stairs take you down.
    standOn(s, st.upper, 45);
    s.update(1 / 60, idle);
    standOn(s, st.upper, 1);
    s.update(1 / 60, idle);
    expect(s.player.cell).toBe(st.lower);
    expect(s.floor).toBe(0);
  });

  it('E on the stairs takes them even without stepping off first', () => {
    const s = new Session({ ...levelConfig(n), shadows: 0 }, 2);
    const st = s.maze.layout.stairs![0];
    standOn(s, st.lower, 1);
    s.update(1 / 60, idle);
    expect(s.player.cell).toBe(st.upper);
    s.update(1 / 60, { ...idle, interact: true });
    expect(s.player.cell).toBe(st.lower);
  });

  it('every staircase in the lookup leads to its partner and back', () => {
    const maze = buildWorld(levelConfig(MULTI[MULTI.length - 1]), 1).maze;
    const lookup = stairLookup(maze.layout);
    lookup.forEach((st, cell) => {
      if (!st) return;
      expect(lookup[st.to]?.to).toBe(cell);
      expect(lookup[st.to]?.up).toBe(!st.up);
    });
  });

  it('shadows follow up the stairs without ever crossing the gap', () => {
    const s = new Session({ ...levelConfig(n), shadows: 3 }, 6);
    const st = s.maze.layout.stairs![0];
    const cells = s.maze.layout.cells;
    // Stand just past the top of the stairs, in the dark, and wait.
    standOn(s, st.upper, 30);
    s.player.lightOn = false;
    s.player.invulnerable = 1e9;
    for (const sh of s.shadows) {
      sh.cell = st.lower;
      sh.next = st.lower;
      sh.prev = -1;
      sh.pos = { ...cells[st.lower].center };
    }
    let climbed = false;
    for (let i = 0; i < 60 * 8; i++) {
      s.update(1 / 60, idle);
      for (const sh of s.shadows) {
        if (sh.respawn > 0) continue;
        // Always inside (or right at the edge of) a room, never in the void between floors.
        const home = cells[sh.cell];
        expect(home.bounds.minX - 30).toBeLessThanOrEqual(sh.pos.x);
        expect(sh.pos.x).toBeLessThanOrEqual(home.bounds.maxX + 30);
        if (home.floor === 1) climbed = true;
      }
    }
    expect(climbed).toBe(true);
  });
});
