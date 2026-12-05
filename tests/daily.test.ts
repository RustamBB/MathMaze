import { describe, expect, it } from 'vitest';
import { legAngle, type TravellerPose } from '../src/game/character';
import { dailyConfig, dateKey, hashString } from '../src/game/levels';
import { buildWorld } from '../src/game/world';
import { emptyProgress, recordCompletion, recordDaily } from '../src/core/storage';

describe('daily challenge', () => {
  it('formats local dates as YYYY-MM-DD', () => {
    expect(dateKey(new Date(2026, 11, 5))).toBe('2026-12-05');
    expect(dateKey(new Date(2027, 0, 9))).toBe('2027-01-09');
  });

  it('gives everyone the same maze and numbers on a date', () => {
    const a = buildWorld(dailyConfig('2026-12-05'), hashString('numbers-2026-12-05'));
    const b = buildWorld(dailyConfig('2026-12-05'), hashString('numbers-2026-12-05'));
    expect(a.maze.links).toEqual(b.maze.links);
    expect(a.gates.map((g) => g.number)).toEqual(b.gates.map((g) => g.number));
  });

  it('changes from day to day', () => {
    const days = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'].map((d) => dailyConfig(d));
    expect(new Set(days.map((d) => d.seed)).size).toBe(4);
    for (const d of days) expect(buildWorld(d, 1).gates.some((g) => g.onPath)).toBe(true);
  });

  it('keeps only the best time and does not unlock levels', () => {
    let p = emptyProgress();
    let r = recordDaily(p, '2026-12-05', 120);
    expect(r.best).toBe(true);
    p = r.progress;
    r = recordDaily(p, '2026-12-05', 150);
    expect(r.best).toBe(false);
    expect(r.progress.daily['2026-12-05']).toBe(120);
    r = recordDaily(p, '2026-12-05', 90);
    expect(r.progress.daily['2026-12-05']).toBe(90);
    expect(r.progress.unlocked).toBe(1);
  });

  it('level completion keeps daily records', () => {
    const p = recordDaily(emptyProgress(), '2026-12-05', 60).progress;
    const q = recordCompletion(p, 1, 3);
    expect(q.daily['2026-12-05']).toBe(60);
    expect(q.unlocked).toBe(2);
  });
});

describe('traveller legs', () => {
  const base: TravellerPose = { pos: { x: 0, y: 0 }, aim: 0, moveAngle: 0, moving: true, walkPhase: 0, lightOn: true, time: 0 };

  it('walk forward in the direction of travel', () => {
    expect(legAngle({ ...base, moveAngle: 0.5 })).toEqual({ angle: 0.5, reverse: false });
  });

  it('back-pedal when moving away from the aim', () => {
    const r = legAngle({ ...base, moveAngle: Math.PI });
    expect(r.reverse).toBe(true);
    expect(Math.cos(r.angle)).toBeCloseTo(1);
  });

  it('face the aim when standing still', () => {
    expect(legAngle({ ...base, moving: false, aim: 1.2 }).angle).toBe(1.2);
  });
});
