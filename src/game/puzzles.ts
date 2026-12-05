import type { MessageKey } from '../core/i18n';
import type { Rng } from '../core/rng';

/** Difficulty tier 1..5 controls number ranges and question types. */
export type Tier = 1 | 2 | 3 | 4 | 5;

export type PuzzleKind = 'gate' | 'exit' | 'shrine';

export interface Puzzle {
  kind: PuzzleKind;
  /** Translated prompt template plus its variables... */
  prompt?: { key: MessageKey; vars?: Record<string, number> };
  /** ...or a language-neutral expression such as "7 × 8". */
  expression?: string;
  answer: number;
}

/** Range of numbers written on gates for each tier. */
export function gateNumberRange(tier: Tier): [number, number] {
  switch (tier) {
    case 1:
      return [1, 9];
    case 2:
      return [2, 20];
    case 3:
      return [2, 12];
    case 4:
      return [3, 15];
    case 5:
      return [4, 25];
  }
}

/** Draws `count` distinct gate numbers (distinct while the range allows it). */
export function drawGateNumbers(tier: Tier, count: number, rng: Rng): number[] {
  const [lo, hi] = gateNumberRange(tier);
  const pool: number[] = [];
  for (let n = lo; n <= hi; n++) pool.push(n);
  rng.shuffle(pool);
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(pool[i % pool.length]);
  return out;
}

/** The question a locked gate asks about its own number `n`. */
export function gatePuzzle(n: number, tier: Tier, rng: Rng): Puzzle {
  const types: string[] =
    tier === 1
      ? ['recall']
      : tier === 2
        ? ['recall', 'add', 'sub']
        : tier === 3
          ? ['add', 'sub', 'mul']
          : tier === 4
            ? ['mul', 'mulAdd', 'half', 'sub']
            : ['mulAdd', 'square', 'mul', 'half'];
  const type = rng.pick(types);
  switch (type) {
    case 'add': {
      const a = rng.int(2, tier <= 2 ? 9 : 19);
      return { kind: 'gate', prompt: { key: 'q.add', vars: { a } }, answer: n + a };
    }
    case 'sub': {
      if (n <= 2) {
        const a = rng.int(1, 9);
        return { kind: 'gate', prompt: { key: 'q.add', vars: { a } }, answer: n + a };
      }
      const a = rng.int(1, n - 1);
      return { kind: 'gate', prompt: { key: 'q.sub', vars: { a } }, answer: n - a };
    }
    case 'mul': {
      const a = rng.int(2, tier <= 3 ? 9 : 12);
      return { kind: 'gate', prompt: { key: 'q.mul', vars: { a } }, answer: n * a };
    }
    case 'mulAdd': {
      const a = rng.int(2, 9);
      const b = rng.int(1, 20);
      return { kind: 'gate', prompt: { key: 'q.mulAdd', vars: { a, b } }, answer: n * a + b };
    }
    case 'square': {
      const a = rng.int(1, n * n - 1);
      return { kind: 'gate', prompt: { key: 'q.square', vars: { a } }, answer: n * n - a };
    }
    case 'half': {
      const a = rng.int(1, 30);
      return { kind: 'gate', prompt: { key: 'q.half', vars: { a } }, answer: 2 * n + a };
    }
    default:
      return { kind: 'gate', prompt: { key: 'q.recall' }, answer: n };
  }
}

/** The code the exit door asks for, built from the gate numbers on the solution path. */
export function exitPuzzle(pathNumbers: readonly number[], tier: Tier, rng: Rng): Puzzle {
  if (pathNumbers.length === 0) {
    return { kind: 'exit', prompt: { key: 'q.exit.open' }, answer: 0 };
  }
  if (pathNumbers.length === 1 || tier === 1) {
    return { kind: 'exit', prompt: { key: 'q.exit.last' }, answer: pathNumbers[pathNumbers.length - 1] };
  }
  const options: string[] = ['sum'];
  if (tier >= 3) options.push('maxMin');
  if (tier >= 4) options.push('firstLast');
  const type = rng.pick(options);
  if (type === 'maxMin') {
    return {
      kind: 'exit',
      prompt: { key: 'q.exit.maxMin' },
      answer: Math.max(...pathNumbers) - Math.min(...pathNumbers),
    };
  }
  if (type === 'firstLast') {
    return {
      kind: 'exit',
      prompt: { key: 'q.exit.firstLast' },
      answer: pathNumbers[0] * pathNumbers[pathNumbers.length - 1],
    };
  }
  return {
    kind: 'exit',
    prompt: { key: 'q.exit.sum', vars: { n: pathNumbers.length } },
    answer: pathNumbers.reduce((s, v) => s + v, 0),
  };
}

/** A self-contained arithmetic problem for shrines. */
export function shrinePuzzle(tier: Tier, rng: Rng): Puzzle {
  const make = (expression: string, answer: number): Puzzle => ({
    kind: 'shrine',
    prompt: { key: 'q.shrine' },
    expression,
    answer,
  });
  switch (tier) {
    case 1: {
      const a = rng.int(1, 10);
      const b = rng.int(1, 10);
      return make(`${a} + ${b}`, a + b);
    }
    case 2: {
      if (rng.chance(0.5)) {
        const a = rng.int(10, 40);
        const b = rng.int(5, 30);
        return make(`${a} + ${b}`, a + b);
      }
      const a = rng.int(15, 50);
      const b = rng.int(2, a - 1);
      return make(`${a} − ${b}`, a - b);
    }
    case 3: {
      const a = rng.int(2, 9);
      const b = rng.int(2, 9);
      return make(`${a} × ${b}`, a * b);
    }
    case 4: {
      const a = rng.int(2, 9);
      const b = rng.int(2, 9);
      const c = rng.int(2, 30);
      return rng.chance(0.5) ? make(`${a} × ${b} + ${c}`, a * b + c) : make(`${a} × ${b} − ${Math.min(c, a * b - 1)}`, a * b - Math.min(c, a * b - 1));
    }
    case 5: {
      const b = rng.int(2, 9);
      const q = rng.int(2, 12);
      const c = rng.int(2, 9);
      return rng.chance(0.5)
        ? make(`${b * q} ÷ ${b} + ${c}`, q + c)
        : make(`(${q} + ${c}) × ${b}`, (q + c) * b);
    }
  }
}

/** Parses what the player typed; returns null for anything that is not an integer. */
export function parseAnswer(input: string): number | null {
  const trimmed = input.trim().replace('−', '-');
  if (!/^-?\d{1,6}$/.test(trimmed)) return null;
  return Number(trimmed);
}
