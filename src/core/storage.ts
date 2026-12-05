import type { Lang } from './i18n';

export type MemoryMode = 'easy' | 'hard';

export interface Settings {
  lang: Lang;
  memory: MemoryMode;
  sound: boolean;
  music: boolean;
}

export interface Progress {
  /** Highest level number the player may start (1-based). */
  unlocked: number;
  /** Best star rating per level number. */
  stars: Record<number, number>;
  /** Best daily-challenge time in seconds, keyed by date (YYYY-MM-DD). */
  daily: Record<string, number>;
}

const SETTINGS_KEY = 'mathmaze.settings.v1';
const PROGRESS_KEY = 'mathmaze.progress.v1';

function safeRead<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Partial<T>) : null;
  } catch {
    return null;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode, quota); the game still works.
  }
}

export function defaultSettings(): Settings {
  const browserLang = typeof navigator !== 'undefined' ? navigator.language : '';
  return { lang: browserLang.startsWith('en') ? 'en' : 'uz', memory: 'easy', sound: true, music: true };
}

export function loadSettings(): Settings {
  const stored = safeRead<Settings>(SETTINGS_KEY);
  const base = defaultSettings();
  return {
    lang: stored?.lang === 'en' || stored?.lang === 'uz' ? stored.lang : base.lang,
    memory: stored?.memory === 'hard' ? 'hard' : 'easy',
    sound: typeof stored?.sound === 'boolean' ? stored.sound : base.sound,
    music: typeof stored?.music === 'boolean' ? stored.music : base.music,
  };
}

export function saveSettings(s: Settings): void {
  safeWrite(SETTINGS_KEY, s);
}

export function loadProgress(): Progress {
  const stored = safeRead<Progress>(PROGRESS_KEY);
  const unlocked = typeof stored?.unlocked === 'number' && stored.unlocked >= 1 ? Math.floor(stored.unlocked) : 1;
  const stars: Record<number, number> = {};
  if (stored?.stars && typeof stored.stars === 'object') {
    for (const [k, v] of Object.entries(stored.stars)) {
      const n = Number(k);
      if (Number.isFinite(n) && typeof v === 'number') stars[n] = Math.max(0, Math.min(3, v));
    }
  }
  const daily: Record<string, number> = {};
  if (stored?.daily && typeof stored.daily === 'object') {
    for (const [k, v] of Object.entries(stored.daily)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && v > 0) daily[k] = v;
    }
  }
  return { unlocked, stars, daily };
}

export function saveProgress(p: Progress): void {
  safeWrite(PROGRESS_KEY, p);
}

export function recordCompletion(p: Progress, level: number, stars: number): Progress {
  return {
    ...p,
    unlocked: Math.max(p.unlocked, level + 1),
    stars: { ...p.stars, [level]: Math.max(p.stars[level] ?? 0, stars) },
  };
}

/** Records a daily-challenge time; returns the new progress and whether it is a new best. */
export function recordDaily(p: Progress, date: string, seconds: number): { progress: Progress; best: boolean } {
  const prev = p.daily[date];
  const best = prev === undefined || seconds < prev;
  return { progress: best ? { ...p, daily: { ...p.daily, [date]: seconds } } : p, best };
}

export function emptyProgress(): Progress {
  return { unlocked: 1, stars: {}, daily: {} };
}
