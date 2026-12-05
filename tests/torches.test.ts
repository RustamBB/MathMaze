import { describe, expect, it } from 'vitest';
import { dist, pointInPolygon } from '../src/core/geometry';
import { CAMPAIGN_LENGTH, levelConfig } from '../src/game/levels';
import { Session, TORCH_RADIUS } from '../src/game/session';
import { buildWorld } from '../src/game/world';

const idle = { move: { x: 0, y: 0 }, aimAt: null, interact: false, toggleLight: false };

describe('torch placement', () => {
  for (let n = 1; n <= CAMPAIGN_LENGTH; n++) {
    it(`level ${n}: torches are spread out, inside their cells and on walls`, () => {
      const world = buildWorld(levelConfig(n), 1);
      const { maze, torches } = world;
      expect(torches.length).toBeGreaterThanOrEqual(3);
      const cells = torches.map((t) => t.cell);
      expect(new Set(cells).size).toBe(cells.length);
      expect(cells).not.toContain(maze.exit);
      for (const t of torches) {
        expect(pointInPolygon(t.pos, maze.layout.cells[t.cell].poly)).toBe(true);
        expect(dist(t.pos, t.mount)).toBeCloseTo(9, 5);
      }
    });
  }

  it('the entrance always has a burning torch', () => {
    for (let n = 1; n <= 10; n++) {
      const world = buildWorld(levelConfig(n), 3);
      const start = world.torches.find((t) => t.cell === world.maze.start);
      expect(start?.lit).toBe(true);
    }
  });

  it('places torches the same way on every attempt', () => {
    const a = buildWorld(levelConfig(7), 1).torches;
    const b = buildWorld(levelConfig(7), 2).torches;
    expect(a).toEqual(b);
  });
});

describe('torches in play', () => {
  it('lighting a torch makes nearby cells safe and remembered', () => {
    const s = new Session(levelConfig(8), 11);
    const t = s.torches.find((x) => !x.lit)!;
    expect(t).toBeDefined();
    expect(s.safeCells[t.cell]).toBe(0);
    expect(s.visited[t.cell]).toBe(0);
    s.player.pos = { ...t.pos };
    s.player.cell = t.cell;
    s.update(1 / 60, { ...idle, interact: true });
    expect(t.lit).toBe(true);
    expect(s.safeCells[t.cell]).toBe(1);
    expect(s.visited[t.cell]).toBe(1);
    expect(s.inTorchLight(t.pos)).toBe(true);
  });

  it('the interact prompt names the torch when standing at an unlit one', () => {
    const s = new Session(levelConfig(8), 11);
    const t = s.torches.find((x) => !x.lit)!;
    s.player.pos = { ...t.pos };
    s.player.cell = t.cell;
    s.update(1 / 60, idle);
    expect(s.interactTarget).toEqual({ kind: 'torch', torchId: t.id });
  });

  it('shadows never start inside torchlight', () => {
    for (let n = 6; n <= 15; n++) {
      const s = new Session(levelConfig(n), n);
      for (const sh of s.shadows) expect(s.safeCells[sh.cell]).toBe(0);
    }
  });

  it('shadows never step into torch-lit cells', () => {
    const s = new Session(levelConfig(12), 5);
    for (const t of s.torches) if (!t.lit) s.lightTorch(t);
    s.player.lightOn = false;
    s.player.invulnerable = 1e9;
    // Hunting or wandering shadows (not caught in light) never choose a lit cell.
    // One caught in torchlight may flee through light, and dissolves there.
    let checked = 0;
    for (let i = 0; i < 60 * 40; i++) {
      s.update(1 / 60, idle);
      for (const sh of s.shadows) {
        if (sh.respawn > 0 || sh.lit || sh.next === sh.cell) continue;
        checked++;
        expect(s.safeCells[sh.next]).toBe(0);
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('torch light reaches no further than its radius', () => {
    const s = new Session(levelConfig(3), 2);
    const t = s.torches.find((x) => x.lit)!;
    expect(s.inTorchLight({ x: t.pos.x + TORCH_RADIUS + 5, y: t.pos.y })).toBe(
      s.torches.some((o) => o !== t && o.lit && s.inTorchLight({ x: t.pos.x + TORCH_RADIUS + 5, y: t.pos.y })),
    );
  });
});
