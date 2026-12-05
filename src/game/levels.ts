import { SHAPE_KINDS, type MaskKind, type ShapeKind, type ShapeSpec } from '../maze/types';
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

/**
 * Rows and columns that give a maze of roughly `g * g` rooms for each shape
 * (cells differ in size between shapes, so a fixed count would not).
 */
export function sizedShape(kind: ShapeKind, g: number, mask?: MaskKind, floors = 1): ShapeSpec {
  const spec = sizedFloor(kind, g, mask);
  return floors > 1 ? { ...spec, floors } : spec;
}

function sizedFloor(kind: ShapeKind, g: number, mask?: MaskKind): ShapeSpec {
  const r = (k: number) => Math.max(3, Math.round(g * k));
  switch (kind) {
    case 'polar':
      return { kind, cols: 0, rows: Math.max(4, Math.min(14, Math.round(g * 0.62))) };
    case 'triangle':
      return { kind, cols: 2 * g - 2, rows: Math.max(4, g - 1), mask };
    case 'cave':
      return { kind, cols: r(0.8), rows: r(0.8), mask };
    case 'rhombille':
      return { kind, cols: r(0.6), rows: r(0.6), mask };
    case 'octagon':
      return { kind, cols: r(0.65), rows: r(0.65), mask };
    case 'pentagon':
      return { kind, cols: r(0.9), rows: r(0.9), mask };
    default:
      return { kind, cols: g, rows: g, mask };
  }
}

/**
 * Compact campaign entry: shape, size, tier, path gates, side gates,
 * batteries, shrines, shadows, drain, mask, floors. `g` is the size of one
 * floor, so a maze with several floors has that many times more rooms.
 */
function L(
  kind: ShapeKind,
  g: number,
  tier: Tier,
  pathGates: number,
  sideGates: number,
  batteries: number,
  shrines: number,
  shadows: number,
  drain: number,
  mask?: MaskKind,
  floors = 1,
): Base {
  return { shape: sizedShape(kind, g, mask, floors), tier, pathGates, sideGates, batteries, shrines, shadows, drain };
}

/** Every shape appears early and then returns bigger and harder. */
const CAMPAIGN: Base[] = [
  L('square', 6, 1, 1, 1, 1, 0, 0, 0.45),
  L('hex', 7, 1, 2, 1, 2, 1, 0, 0.5),
  L('rhombille', 7, 1, 2, 1, 2, 1, 0, 0.55),
  L('pentagon', 7, 1, 2, 2, 2, 1, 0, 0.55),
  L('triangle', 8, 2, 2, 2, 2, 1, 0, 0.6),
  L('octagon', 8, 2, 3, 2, 2, 1, 0, 0.6),
  L('cave', 9, 2, 3, 2, 3, 1, 1, 0.65),
  L('polar', 8, 2, 3, 2, 3, 1, 1, 0.7),
  L('square', 8, 2, 3, 2, 3, 1, 1, 0.7, undefined, 2),
  L('hex', 10, 3, 3, 2, 3, 1, 1, 0.75, 'diamond'),
  L('rhombille', 11, 3, 3, 3, 3, 2, 2, 0.75, 'circle'),
  L('pentagon', 11, 3, 3, 3, 3, 2, 2, 0.8),
  L('triangle', 10, 3, 4, 3, 3, 2, 2, 0.8),
  L('cave', 9, 3, 4, 3, 4, 2, 2, 0.8, undefined, 2),
  L('octagon', 12, 3, 4, 3, 4, 2, 2, 0.85, 'circle'),
  L('polar', 11, 4, 4, 3, 4, 2, 3, 0.85),
  L('square', 9, 4, 5, 3, 4, 2, 3, 0.85, 'circle', 3),
  L('hex', 12, 4, 4, 4, 4, 2, 3, 0.9, 'circle'),
  L('rhombille', 14, 4, 5, 4, 5, 3, 3, 0.9, 'diamond'),
  L('pentagon', 10, 4, 5, 4, 5, 3, 3, 0.9, undefined, 2),
  L('cave', 15, 5, 5, 4, 5, 3, 4, 0.95, 'circle'),
  L('triangle', 12, 5, 5, 4, 5, 3, 4, 0.95),
  L('octagon', 15, 5, 5, 5, 5, 3, 4, 1.0),
  L('polar', 11, 5, 6, 5, 5, 3, 5, 1.0, undefined, 3),
];

export const CAMPAIGN_LENGTH = CAMPAIGN.length;

const ENDLESS_SHAPES: readonly ShapeKind[] = SHAPE_KINDS;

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
  // Every third endless level is a tower of two or three smaller floors.
  const floors = extra % 3 === 2 ? 2 + (extra % 2) : 1;
  const size = floors > 1 ? Math.round((14 + grow) * 0.72) : 14 + grow;
  const shape = sizedShape(kind, size, extra % 3 === 0 ? 'circle' : undefined, floors);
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
  // One day in three the daily maze has two floors of a smaller size.
  const floors = (seed >>> 12) % 3 === 0 ? 2 : 1;
  const size = (floors > 1 ? 8 : 11) + ((seed >>> 8) % 4);
  const shape: ShapeSpec = sizedShape(kind, size, (seed >>> 4) % 2 === 0 ? 'circle' : undefined, floors);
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
