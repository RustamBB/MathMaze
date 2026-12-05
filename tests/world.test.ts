import { describe, expect, it } from 'vitest';
import { inSubtree } from '../src/maze/generate';
import { CAMPAIGN_LENGTH, levelConfig } from '../src/game/levels';
import { buildWorld } from '../src/game/world';

describe('world building', () => {
  for (let n = 1; n <= CAMPAIGN_LENGTH + 4; n++) {
    it(`level ${n}: gates sit on open passages and point away from the start`, () => {
      const config = levelConfig(n);
      const world = buildWorld(config, 1234 + n);
      const { maze } = world;
      expect(world.gates.length).toBeGreaterThan(0);
      for (const g of world.gates) {
        expect(maze.links[g.from]).toContain(g.to);
        expect(maze.parent[g.to]).toBe(g.from);
        expect(g.segments.length).toBeGreaterThan(0);
      }
      // No two gates on the same edge.
      const keys = world.gates.map((g) => `${g.from}>${g.to}`);
      expect(new Set(keys).size).toBe(keys.length);
    });

    it(`level ${n}: path gates are on the solution in walking order`, () => {
      const world = buildWorld(levelConfig(n), 99 + n);
      const order = new Map(world.maze.solution.map((c, i) => [c, i]));
      const path = world.gates.filter((g) => g.onPath);
      expect(path.length).toBeGreaterThan(0);
      for (let i = 0; i < path.length; i++) {
        const idx = order.get(path[i].from)!;
        expect(world.maze.solution[idx + 1]).toBe(path[i].to);
        if (i > 0) expect(idx).toBeGreaterThan(order.get(path[i - 1].from)!);
      }
    });

    it(`level ${n}: pickups avoid start, exit and each other`, () => {
      const world = buildWorld(levelConfig(n), 7 + n);
      const cells = world.pickups.map((p) => p.cell);
      expect(new Set(cells).size).toBe(cells.length);
      expect(cells).not.toContain(world.maze.start);
      expect(cells).not.toContain(world.maze.exit);
    });
  }

  it('side gates guard the branch they lead into', () => {
    const world = buildWorld(levelConfig(8), 5);
    const solution = new Set(world.maze.solution);
    for (const g of world.gates.filter((x) => !x.onPath)) {
      expect(solution.has(g.from)).toBe(true);
      expect(solution.has(g.to)).toBe(false);
      expect(inSubtree(world.maze, g.to, g.from)).toBe(true);
    }
  });

  it('keeps the same layout across attempts but changes the numbers', () => {
    const a = buildWorld(levelConfig(6), 1);
    const b = buildWorld(levelConfig(6), 2);
    expect(a.maze.links).toEqual(b.maze.links);
    expect(a.gates.map((g) => g.number)).not.toEqual(b.gates.map((g) => g.number));
  });
});
