import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import {
  drawGateNumbers,
  exitPuzzle,
  gateNumberRange,
  gatePuzzle,
  parseAnswer,
  shrinePuzzle,
  type Tier,
} from '../src/game/puzzles';

const TIERS: Tier[] = [1, 2, 3, 4, 5];

/** Recomputes a gate puzzle's answer from its prompt, independently of the generator. */
function solveGate(n: number, key: string, vars: Record<string, number> = {}): number {
  switch (key) {
    case 'q.recall':
      return n;
    case 'q.add':
      return n + vars.a;
    case 'q.sub':
      return n - vars.a;
    case 'q.mul':
      return n * vars.a;
    case 'q.mulAdd':
      return n * vars.a + vars.b;
    case 'q.square':
      return n * n - vars.a;
    case 'q.half':
      return 2 * n + vars.a;
    default:
      throw new Error(`unknown prompt ${key}`);
  }
}

/** Evaluates the small expressions shrines show. */
function evalExpression(expr: string): number {
  const js = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  if (!/^[\d\s+\-*/()]+$/.test(js)) throw new Error(`unexpected expression ${expr}`);
  return Function(`"use strict"; return (${js});`)() as number;
}

describe('gate puzzles', () => {
  it('answers match their prompts and are never negative', () => {
    const rng = new Rng(1);
    for (const tier of TIERS) {
      const [lo, hi] = gateNumberRange(tier);
      for (let i = 0; i < 300; i++) {
        const n = rng.int(lo, hi);
        const p = gatePuzzle(n, tier, rng);
        expect(p.kind).toBe('gate');
        expect(p.answer).toBe(solveGate(n, p.prompt!.key, p.prompt!.vars));
        expect(p.answer).toBeGreaterThanOrEqual(0);
        expect(Number.isInteger(p.answer)).toBe(true);
      }
    }
  });

  it('tier 1 only asks to recall the number', () => {
    const rng = new Rng(2);
    for (let i = 0; i < 50; i++) expect(gatePuzzle(5, 1, rng).prompt!.key).toBe('q.recall');
  });

  it('gate numbers are distinct while the range allows it', () => {
    const rng = new Rng(3);
    for (const tier of TIERS) {
      const nums = drawGateNumbers(tier, 5, rng);
      expect(new Set(nums).size).toBe(5);
      const [lo, hi] = gateNumberRange(tier);
      for (const n of nums) {
        expect(n).toBeGreaterThanOrEqual(lo);
        expect(n).toBeLessThanOrEqual(hi);
      }
    }
  });
});

describe('exit puzzles', () => {
  it('uses the last number for a single gate', () => {
    expect(exitPuzzle([7], 3, new Rng(1)).answer).toBe(7);
  });

  it('computes codes from all path numbers', () => {
    const nums = [4, 9, 2, 6];
    const rng = new Rng(4);
    for (let i = 0; i < 100; i++) {
      const p = exitPuzzle(nums, 5, rng);
      const expected: Record<string, number> = {
        'q.exit.sum': 21,
        'q.exit.maxMin': 7,
        'q.exit.firstLast': 24,
      };
      expect(p.answer).toBe(expected[p.prompt!.key]);
    }
  });

  it('opens without a code when there are no path gates', () => {
    expect(exitPuzzle([], 2, new Rng(1)).prompt!.key).toBe('q.exit.open');
  });
});

describe('shrine puzzles', () => {
  it('expressions evaluate to their answers', () => {
    const rng = new Rng(5);
    for (const tier of TIERS) {
      for (let i = 0; i < 200; i++) {
        const p = shrinePuzzle(tier, rng);
        expect(evalExpression(p.expression!)).toBe(p.answer);
        expect(p.answer).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('parseAnswer', () => {
  it('accepts integers only', () => {
    expect(parseAnswer('42')).toBe(42);
    expect(parseAnswer(' 7 ')).toBe(7);
    expect(parseAnswer('−3')).toBe(-3);
    expect(parseAnswer('')).toBeNull();
    expect(parseAnswer('4.5')).toBeNull();
    expect(parseAnswer('abc')).toBeNull();
  });
});
