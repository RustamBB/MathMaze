import { describe, expect, it } from 'vitest';
import { pointInPolygon } from '../src/core/geometry';
import { Rng } from '../src/core/rng';
import { CAMPAIGN_LENGTH, levelConfig } from '../src/game/levels';
import { blobPolygon, inPuddle } from '../src/game/puddles';
import { Session, type SessionEvent } from '../src/game/session';
import { buildWorld } from '../src/game/world';

describe('puddle placement', () => {
  for (let n = 1; n <= CAMPAIGN_LENGTH; n++) {
    it(`level ${n}: puddles stay inside their rooms and off key cells`, () => {
      const world = buildWorld(levelConfig(n), 1);
      const { maze, puddles, pickups } = world;
      expect(puddles.length).toBeGreaterThanOrEqual(2);
      const shrineCells = pickups.filter((p) => p.kind === 'shrine').map((p) => p.cell);
      for (const pd of puddles) {
        expect([maze.start, maze.exit, ...shrineCells]).not.toContain(pd.cell);
        for (const v of pd.poly) expect(pointInPolygon(v, maze.layout.cells[pd.cell].poly)).toBe(true);
        expect(inPuddle(pd.center, pd)).toBe(true);
      }
      expect(new Set(puddles.map((p) => p.cell)).size).toBe(puddles.length);
    });
  }

  it('is the same on every attempt', () => {
    expect(buildWorld(levelConfig(4), 1).puddles).toEqual(buildWorld(levelConfig(4), 99).puddles);
  });

  it('blob outlines wobble around their radius', () => {
    const poly = blobPolygon({ x: 0, y: 0 }, 20, new Rng(3));
    for (const v of poly) {
      const r = Math.hypot(v.x, v.y);
      expect(r).toBeGreaterThan(20 * 0.7 * 0.55);
      expect(r).toBeLessThan(20 * 1.45);
    }
  });
});

/** Walks the traveller in a straight line until it has taken a few steps. */
function walkThrough(s: Session, from: { x: number; y: number }, angle: number, seconds: number): SessionEvent[] {
  s.player.pos = { ...from };
  s.player.cell = s.locator.locate(from);
  const move = { x: Math.cos(angle), y: Math.sin(angle) };
  const events: SessionEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    s.update(1 / 60, { move, aimAt: null, interact: false, toggleLight: false });
    events.push(...s.takeEvents());
  }
  return events;
}

describe('walking through water', () => {
  it('splashes, wets the boots, and lets shadows hear', () => {
    const s = new Session(levelConfig(8), 3);
    const pd = s.puddles.reduce((a, b) => (b.radius > a.radius ? b : a));
    const before = { x: pd.center.x - 4, y: pd.center.y };
    s.player.invulnerable = 1e9;
    // Jiggle back and forth inside the puddle to take several steps in the water.
    let events: SessionEvent[] = [];
    for (let k = 0; k < 4; k++) events = events.concat(walkThrough(s, before, k % 2 ? Math.PI : 0, 0.12));
    const sounds = events.filter((e) => e.type === 'sound').map((e) => (e as { name: string }).name);
    expect(sounds).toContain('splash');
    expect(events.some((e) => e.type === 'ripple' && e.strength === 1)).toBe(true);
    expect(s.player.wetness).toBe(1);
    expect(s.noiseTimer).toBeGreaterThan(0);
  });

  it('leaves wet prints that dry out step by step', () => {
    const s = new Session(levelConfig(1), 3);
    s.player.wetness = 1;
    const start = s.maze.layout.cells[s.maze.start].center;
    const next = s.maze.layout.cells[s.maze.solution[1]].center;
    walkThrough(s, start, Math.atan2(next.y - start.y, next.x - start.x), 0.6);
    const wets = s.footprints.map((f) => f.wet);
    expect(wets.length).toBeGreaterThan(1);
    expect(wets[0]).toBe(1);
    for (let i = 1; i < wets.length; i++) expect(wets[i]).toBeLessThan(wets[i - 1]);
  });

  it('the splash alert wears off', () => {
    const s = new Session(levelConfig(8), 3);
    s.noiseTimer = 3;
    for (let i = 0; i < 60 * 4; i++) s.update(1 / 60, { move: { x: 0, y: 0 }, aimAt: null, interact: false, toggleLight: false });
    expect(s.noiseTimer).toBe(0);
  });
});
