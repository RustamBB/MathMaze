import type { ShapeKind, ShapeSpec } from '../maze/types';
import type { Tier } from './puzzles';

export interface LevelConfig {
  number: number;
  shape: ShapeSpec;
  tier: Tier;
  /** Gates on the start→exit path; their numbers build the exit code. */
  pathGates: number;
  /** Gates guarding side branches (usually with a reward inside). */
  sideGates: number;
  batteries: number;
  shrines: number;
  shadows: number;
  /** Battery percent drained per second while the flashlight is on. */
  drain: number;
  /** Seed for the maze layout, so a level keeps its shape between attempts. */
  seed: number;
  /** Set for the daily challenge: the date (YYYY-MM-DD) it belongs to. */
  daily?: string;
}

type Base = Omit<LevelConfig, 'number' | 'seed'>;

const CAMPAIGN: Base[] = [
  { shape: { kind: 'square', cols: 6, rows: 6 }, tier: 1, pathGates: 1, sideGates: 1, batteries: 1, shrines: 0, shadows: 0, drain: 0.45 },
  { shape: { kind: 'square', cols: 8, rows: 7 }, tier: 1, pathGates: 2, sideGates: 1, batteries: 2, shrines: 1, shadows: 0, drain: 0.55 },
  { shape: { kind: 'hex', cols: 7, rows: 7 }, tier: 1, pathGates: 2, sideGates: 2, batteries: 2, shrines: 1, shadows: 0, drain: 0.6 },
  { shape: { kind: 'triangle', cols: 13, rows: 7 }, tier: 2, pathGates: 2, sideGates: 2, batteries: 2, shrines: 1, shadows: 0, drain: 0.65 },
  { shape: { kind: 'polar', cols: 0, rows: 5 }, tier: 2, pathGates: 3, sideGates: 2, batteries: 2, shrines: 1, shadows: 0, drain: 0.7 },
  { shape: { kind: 'square', cols: 11, rows: 11, mask: 'circle' }, tier: 2, pathGates: 3, sideGates: 2, batteries: 3, shrines: 1, shadows: 1, drain: 0.7 },
  { shape: { kind: 'hex', cols: 10, rows: 10, mask: 'diamond' }, tier: 3, pathGates: 3, sideGates: 2, batteries: 3, shrines: 1, shadows: 1, drain: 0.75 },
  { shape: { kind: 'triangle', cols: 17, rows: 9 }, tier: 3, pathGates: 3, sideGates: 3, batteries: 3, shrines: 2, shadows: 2, drain: 0.8 },
  { shape: { kind: 'polar', cols: 0, rows: 7 }, tier: 3, pathGates: 4, sideGates: 3, batteries: 3, shrines: 2, shadows: 2, drain: 0.8 },
  { shape: { kind: 'square', cols: 13, rows: 13 }, tier: 3, pathGates: 4, sideGates: 3, batteries: 4, shrines: 2, shadows: 2, drain: 0.85 },
  { shape: { kind: 'hex', cols: 12, rows: 12, mask: 'circle' }, tier: 4, pathGates: 4, sideGates: 3, batteries: 4, shrines: 2, shadows: 3, drain: 0.85 },
  { shape: { kind: 'triangle', cols: 21, rows: 11 }, tier: 4, pathGates: 4, sideGates: 4, batteries: 4, shrines: 2, shadows: 3, drain: 0.9 },
  { shape: { kind: 'polar', cols: 0, rows: 9 }, tier: 4, pathGates: 5, sideGates: 4, batteries: 5, shrines: 3, shadows: 3, drain: 0.9 },
  { shape: { kind: 'square', cols: 17, rows: 17, mask: 'diamond' }, tier: 5, pathGates: 5, sideGates: 4, batteries: 5, shrines: 3, shadows: 4, drain: 0.95 },
  { shape: { kind: 'hex', cols: 14, rows: 14 }, tier: 5, pathGates: 5, sideGates: 5, batteries: 5, shrines: 3, shadows: 4, drain: 1.0 },
];

export const CAMPAIGN_LENGTH = CAMPAIGN.length;

const ENDLESS_SHAPES: ShapeKind[] = ['square', 'hex', 'triangle', 'polar'];

function levelSeed(n: number): number {
  return (Math.imul(n, 2654435761) ^ 0x5bd1e995) >>> 0;
}

/** Level `n` (1-based). Levels past the campaign are generated endlessly. */
export function levelConfig(n: number): LevelConfig {
  const number = Math.max(1, Math.floor(n));
  if (number <= CAMPAIGN.length) {
    return { ...CAMPAIGN[number - 1], number, seed: levelSeed(number) };
  }
  const extra = number - CAMPAIGN.length;
  const kind = ENDLESS_SHAPES[extra % ENDLESS_SHAPES.length];
  const grow = Math.min(10, Math.floor(extra / 2));
  const shape: ShapeSpec =
    kind === 'polar'
      ? { kind, cols: 0, rows: Math.min(14, 9 + Math.floor(grow / 2)) }
      : kind === 'triangle'
        ? { kind, cols: 21 + grow * 2, rows: 11 + grow }
        : { kind, cols: 14 + grow, rows: 14 + grow, mask: extra % 3 === 0 ? 'circle' : undefined };
  return {
    number,
    shape,
    tier: 5,
    pathGates: Math.min(8, 5 + Math.floor(extra / 3)),
    sideGates: Math.min(8, 5 + Math.floor(extra / 4)),
    batteries: 5 + Math.floor(grow / 2),
    shrines: 3,
    shadows: Math.min(8, 4 + Math.floor(extra / 3)),
    drain: Math.min(1.3, 1.0 + extra * 0.02),
    seed: levelSeed(number),
  };
}

/** Local calendar date as YYYY-MM-DD. */
export function dateKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** FNV-1a hash of a string, used to turn a date into a seed. */
export function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * The daily challenge: the same maze and the same gate numbers for everyone
 * on a given date. Shape and size rotate through the week.
 */
export function dailyConfig(date: string): LevelConfig {
  const seed = hashString(`mathmaze-daily-${date}`);
  const kind = ENDLESS_SHAPES[seed % ENDLESS_SHAPES.length];
  const size = 11 + (seed >>> 8) % 4;
  const shape: ShapeSpec =
    kind === 'polar'
      ? { kind, cols: 0, rows: 7 + (size % 3) }
      : kind === 'triangle'
        ? { kind, cols: size * 2 - 3, rows: size - 2 }
        : { kind, cols: size, rows: size, mask: (seed >>> 4) % 2 === 0 ? 'circle' : undefined };
  return {
    number: 0,
    shape,
    tier: 4,
    pathGates: 4,
    sideGates: 3,
    batteries: 4,
    shrines: 2,
    shadows: 3,
    drain: 0.85,
    seed,
    daily: date,
  };
}
