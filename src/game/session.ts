import type { SoundName } from '../core/audio';
import {
  angleDiff,
  approachAngle,
  closestPointOnSegment,
  dist,
  distToSegment,
  pointInPolygon,
  type Segment,
  type Vec,
} from '../core/geometry';
import type { MessageKey } from '../core/i18n';
import { Rng } from '../core/rng';
import { floorOf, stairLookup } from '../maze/floors';
import { bfs } from '../maze/generate';
import { CellLocator, SegmentIndex } from '../maze/spatial';
import type { LevelConfig } from './levels';
import { castRays, hasLineOfSight, lightFor, type LightState } from './lighting';
import { exitPuzzle, gatePuzzle, shrinePuzzle, type Puzzle } from './puzzles';
import { inPuddle, type PuddleDef } from './puddles';
import { buildWorld, type GateDef, type PickupDef, type TorchDef, type WorldDef } from './world';

export const PLAYER_RADIUS = 13;
const PLAYER_SPEED = 150;
const BATTERY_PICKUP = 35;
const WRONG_COST = 15;
const HINT_COST = 25;
const MAX_HEARTS = 3;
const SHRINE_ATTEMPTS = 3;
/** Step this close to a staircase's centre to take it. */
export const STAIR_RADIUS = 20;
/** Walk this far from the stairs before they will carry you again. */
const STAIR_REARM = 40;

export interface Player {
  pos: Vec;
  cell: number;
  aim: number;
  battery: number;
  hearts: number;
  lightOn: boolean;
  invulnerable: number;
  moving: boolean;
  /** Seconds since the last damage, for the red flash. */
  hurtFlash: number;
  /** Walk cycle in radians; a full turn is two steps. */
  walkPhase: number;
  /** Last direction of travel. */
  moveAngle: number;
  /** 0..1: how wet the boots are after walking through water. */
  wetness: number;
}

export interface Footprint {
  pos: Vec;
  angle: number;
  /** Session time when the print was made. */
  born: number;
  /** 0..1: wet prints shine and last longer. */
  wet: number;
}

/** How long footprints stay visible, in seconds. */
export const FOOTPRINT_LIFE = 40;
/** World units covered by one full walk cycle (two steps). */
const STRIDE = 58;

export interface GateState extends GateDef {
  open: boolean;
  /** 0 = closed, 1 = fully open (visual only). */
  openAmount: number;
  /** Puzzle solved from the back side; open for the walk back. */
  unlocked: boolean;
  seen: boolean;
  /** Seconds left to show the revealed number. */
  revealTimer: number;
}

export interface PickupState extends PickupDef {
  taken: boolean;
  attempts: number;
}

export interface Shadow {
  id: number;
  pos: Vec;
  cell: number;
  next: number;
  prev: number;
  exposure: number;
  respawn: number;
  phase: number;
  lit: boolean;
}

export type PuzzleSource = { kind: 'gate'; gateId: number } | { kind: 'exit' } | { kind: 'shrine'; pickupId: number };
export type InteractTarget = PuzzleSource | { kind: 'torch'; torchId: number } | { kind: 'stairs'; up: boolean };

/** Reach of a torch's light, world units. */
export const TORCH_RADIUS = 175;

export interface TorchState extends TorchDef {
  /** Occluded outline of the area this torch lights. */
  lightPoly: Vec[];
  /** Random offset so torches do not flicker in step. */
  seed: number;
  /** Seconds since it was lit by the player (for the flare-up). */
  litAge: number;
}

export interface ActivePuzzle {
  puzzle: Puzzle;
  source: PuzzleSource;
  hint: number | null;
}

export type SessionEvent =
  | { type: 'sound'; name: SoundName }
  | { type: 'toast'; key: MessageKey; vars?: Record<string, string | number>; tone?: 'good' | 'bad' | 'info' }
  | { type: 'puzzle'; active: ActivePuzzle }
  | { type: 'burst'; pos: Vec; hue: number; count?: number }
  | { type: 'ripple'; pos: Vec; strength: number }
  | { type: 'floor'; floor: number; up: boolean }
  | { type: 'complete' }
  | { type: 'gameover' };

export interface Stats {
  time: number;
  mistakes: number;
  hints: number;
  recalled: number;
  heartsLost: number;
}

export type AnswerResult =
  | { correct: true }
  | { correct: false; cost: 'battery' | 'heart'; closed: boolean; attemptsLeft?: number };

export interface FrameInput {
  move: Vec;
  /** World-space point the flashlight should face, or null to follow movement. */
  aimAt: Vec | null;
  interact: boolean;
  toggleLight: boolean;
}

/** All the mutable state of one attempt at a level, independent of rendering. */
export class Session {
  readonly world: WorldDef;
  readonly config: LevelConfig;
  readonly locator: CellLocator;
  readonly wallIndex: SegmentIndex;
  readonly player: Player;
  readonly gates: GateState[];
  readonly pickups: PickupState[];
  readonly shadows: Shadow[] = [];
  readonly visited: Uint8Array;
  /** Increments whenever `visited` changes, so renderers can cache. */
  visitedVersion = 0;
  /** Gate ids in the order their numbers were first seen. */
  readonly journal: number[] = [];
  readonly stats: Stats = { time: 0, mistakes: 0, hints: 0, recalled: 0, heartsLost: 0 };
  exitSeen = false;
  finished = false;
  time = 0;
  /** What pressing E would act on right now, for HUD hints. */
  interactTarget: InteractTarget | null = null;
  readonly torches: TorchState[];
  /** Cells whose centre lies in a burning torch's light; shadows will not enter them. */
  safeCells: Uint8Array;
  /** Interact pressed this frame and not yet used by anything. */
  private interactPending = false;
  readonly events: SessionEvent[] = [];
  readonly footprints: Footprint[] = [];
  readonly puddles: PuddleDef[];
  /** Seconds left in which shadows can hear the traveller (after a splash). */
  noiseTimer = 0;
  /** For every cell, the staircase in it and the room it leads to. */
  readonly stairAt: ({ to: number; up: boolean } | null)[];
  /** Storeys in this maze (1 for a single floor). */
  readonly floors: number;

  private readonly rng: Rng;
  private distField: Int32Array;
  private bumpTimer = 0;
  private puzzleCooldown = 0;
  private exitArmed = true;
  private stairArmed = true;
  private readonly shrineArmed = new Set<number>();
  private sightTimer = 0;
  private tutorialFlags = new Set<string>();
  private readonly scratch: Segment[] = [];

  constructor(config: LevelConfig, numberSeed: number) {
    this.config = config;
    this.world = buildWorld(config, numberSeed);
    this.rng = new Rng(numberSeed ^ 0xa5a5a5a5);
    const maze = this.world.maze;
    this.locator = new CellLocator(maze.layout.cells, maze.links);
    this.wallIndex = new SegmentIndex(maze.walls);
    this.visited = new Uint8Array(maze.layout.cells.length);
    this.stairAt = stairLookup(maze.layout);
    this.floors = maze.layout.floors ?? 1;

    const start = maze.layout.cells[maze.start];
    const firstStep = maze.solution[1];
    const aim =
      firstStep !== undefined
        ? Math.atan2(maze.layout.cells[firstStep].center.y - start.center.y, maze.layout.cells[firstStep].center.x - start.center.x)
        : 0;
    this.player = {
      pos: { ...start.center },
      cell: maze.start,
      aim,
      battery: 100,
      hearts: MAX_HEARTS,
      lightOn: true,
      invulnerable: 0,
      moving: false,
      hurtFlash: 99,
      walkPhase: 0,
      moveAngle: aim,
      wetness: 0,
    };
    this.markVisited(maze.start);

    this.gates = this.world.gates.map((g) => ({ ...g, open: false, openAmount: 0, unlocked: false, seen: false, revealTimer: 0 }));
    this.pickups = this.world.pickups.map((p) => ({ ...p, taken: false, attempts: SHRINE_ATTEMPTS }));
    for (const p of this.pickups) if (p.kind === 'shrine') this.shrineArmed.add(p.id);

    this.puddles = this.world.puddles;
    this.torches = this.world.torches.map((t) => ({
      ...t,
      lightPoly: castRays(t.pos, 0, Math.PI * 2, TORCH_RADIUS, 96, this.wallIndex.around(t.pos, TORCH_RADIUS + 4)),
      seed: this.rng.range(0, 100),
      litAge: 99,
    }));
    this.safeCells = new Uint8Array(maze.layout.cells.length);
    this.updateSafeCells();
    for (const t of this.torches) if (t.lit) this.revealAround(t);

    this.distField = bfs(maze.links, maze.start).dist;
    this.world.shadowSpawns.forEach((spawn, id) => {
      // Never start a shadow inside torchlight.
      const cell = this.safeCells[spawn] ? this.farCellForShadow() : spawn;
      this.shadows.push({
        id,
        pos: { ...maze.layout.cells[cell].center },
        cell,
        next: cell,
        prev: -1,
        exposure: 0,
        respawn: 0,
        phase: this.rng.range(0, Math.PI * 2),
        lit: false,
      });
    });

    if (config.number === 1) this.emit({ type: 'toast', key: 'toast.welcome', tone: 'info' });
    if (this.floors > 1) this.emit({ type: 'toast', key: 'toast.stairsHint', tone: 'info' });
  }

  get maze() {
    return this.world.maze;
  }

  /** Storey the traveller is on, from 0. */
  get floor(): number {
    return floorOf(this.maze.layout, this.player.cell);
  }

  get light(): LightState {
    return lightFor(this.player.battery, this.player.lightOn, this.time);
  }

  /** Numbers of the gates on the start→exit path, in walking order. */
  get pathNumbers(): number[] {
    return this.gates.filter((g) => g.onPath).map((g) => g.number);
  }

  emit(e: SessionEvent): void {
    this.events.push(e);
  }

  takeEvents(): SessionEvent[] {
    return this.events.splice(0, this.events.length);
  }

  stars(): number {
    const slips = this.stats.mistakes + this.stats.hints + this.stats.heartsLost;
    if (slips === 0) return 3;
    return slips <= 3 ? 2 : 1;
  }

  // ---------------------------------------------------------------------
  // Frame update
  // ---------------------------------------------------------------------

  update(dt: number, input: FrameInput): void {
    if (this.finished) return;
    this.time += dt;
    this.stats.time += dt;
    this.puzzleCooldown = Math.max(0, this.puzzleCooldown - dt);
    const p = this.player;
    p.invulnerable = Math.max(0, p.invulnerable - dt);
    p.hurtFlash += dt;

    if (input.toggleLight) {
      p.lightOn = !p.lightOn;
      this.emit({ type: 'sound', name: 'toggle' });
    }

    this.interactPending = input.interact;
    this.movePlayer(dt, input);
    this.updateAim(dt, input);
    this.drainBattery(dt);
    this.updateCell();
    this.updateGates(dt, input);
    this.updateStairs();
    this.updateTorches(dt);
    this.updateWater(dt);
    this.updatePickups();
    this.updateExit();
    this.updateShadows(dt);
    this.updateSight(dt);
  }

  private movePlayer(dt: number, input: FrameInput): void {
    const p = this.player;
    const speed = PLAYER_SPEED * Math.min(1, Math.hypot(input.move.x, input.move.y));
    p.moving = speed > 1;
    if (!p.moving) return;
    const total = speed * dt;
    const steps = Math.max(1, Math.ceil(total / 4));
    const dir = { x: input.move.x / Math.hypot(input.move.x, input.move.y), y: input.move.y / Math.hypot(input.move.x, input.move.y) };
    const stepLen = total / steps;
    const before = { ...p.pos };
    for (let i = 0; i < steps; i++) {
      p.pos.x += dir.x * stepLen;
      p.pos.y += dir.y * stepLen;
      this.resolveCollisions();
    }
    p.moveAngle = Math.atan2(dir.y, dir.x);
    // The walk cycle advances with the distance actually covered, so sliding
    // along a wall walks slowly and pushing into one does not walk at all.
    const covered = Math.hypot(p.pos.x - before.x, p.pos.y - before.y);
    if (covered < 0.05 * total) {
      p.moving = false;
      return;
    }
    const prevPhase = p.walkPhase;
    p.walkPhase += (covered / STRIDE) * Math.PI * 2;
    // A foot lands every half cycle.
    if (Math.floor(p.walkPhase / Math.PI) !== Math.floor(prevPhase / Math.PI)) {
      const side = Math.floor(p.walkPhase / Math.PI) % 2 === 0 ? 1 : -1;
      const nx = -Math.sin(p.moveAngle);
      const ny = Math.cos(p.moveAngle);
      const foot = { x: p.pos.x + nx * side * 5 + dir.x * 6, y: p.pos.y + ny * side * 5 + dir.y * 6 };
      if (this.puddleAt(foot) || this.puddleAt(p.pos)) {
        this.splash(foot);
      } else {
        this.footprints.push({ pos: foot, angle: p.moveAngle, born: this.time, wet: p.wetness });
        if (this.footprints.length > 160) this.footprints.shift();
        p.wetness = Math.max(0, p.wetness - 0.14);
        this.emit({ type: 'sound', name: 'step' });
      }
    }
  }

  /** Segments that currently block movement and light near `pos`. */
  blockersNear(pos: Vec, radius: number, out: Segment[] = []): Segment[] {
    this.wallIndex.around(pos, radius, out);
    for (const g of this.gates) {
      if (g.open) continue;
      if (Math.abs(g.center.x - pos.x) > radius + 80 || Math.abs(g.center.y - pos.y) > radius + 80) continue;
      for (const s of g.segments) out.push(s);
    }
    return out;
  }

  private resolveCollisions(): void {
    const p = this.player;
    this.scratch.length = 0;
    const segs = this.blockersNear(p.pos, PLAYER_RADIUS + 40, this.scratch);
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (const s of segs) {
        const cp = closestPointOnSegment(p.pos, s.a, s.b);
        const dx = p.pos.x - cp.x;
        const dy = p.pos.y - cp.y;
        const d = Math.hypot(dx, dy);
        if (d < PLAYER_RADIUS && d > 1e-6) {
          const push = PLAYER_RADIUS - d;
          p.pos.x += (dx / d) * push;
          p.pos.y += (dy / d) * push;
          moved = true;
        }
      }
      if (!moved) break;
    }
  }

  private updateAim(dt: number, input: FrameInput): void {
    const p = this.player;
    if (input.aimAt) {
      const target = Math.atan2(input.aimAt.y - p.pos.y, input.aimAt.x - p.pos.x);
      p.aim = approachAngle(p.aim, target, 18 * dt);
    } else if (p.moving) {
      const target = Math.atan2(input.move.y, input.move.x);
      p.aim = approachAngle(p.aim, target, 7 * dt);
    }
  }

  private drainBattery(dt: number): void {
    const p = this.player;
    if (!p.lightOn || p.battery <= 0) return;
    p.battery = Math.max(0, p.battery - this.config.drain * dt);
    if (p.battery === 0) {
      this.emit({ type: 'toast', key: 'toast.noBattery', tone: 'bad' });
      this.emit({ type: 'sound', name: 'toggle' });
    }
  }

  private markVisited(cell: number): void {
    if (cell >= 0 && !this.visited[cell]) {
      this.visited[cell] = 1;
      this.visitedVersion++;
    }
  }

  private updateCell(): void {
    const p = this.player;
    const cell = this.locator.locate(p.pos, p.cell);
    if (cell < 0 || cell === p.cell) return;
    const prev = p.cell;
    p.cell = cell;
    this.markVisited(cell);
    this.distField = bfs(this.maze.links, cell).dist;

    for (const g of this.gates) {
      if (g.from === prev && g.to === cell) this.revealGate(g);
      else if (g.from === cell && g.to === prev) g.unlocked = false;
    }
    if (cell === this.maze.exit) this.exitArmed = true;
  }

  // ---------------------------------------------------------------------
  // Stairs
  // ---------------------------------------------------------------------

  private updateStairs(): void {
    const p = this.player;
    const stair = this.stairAt[p.cell];
    if (!stair) {
      this.stairArmed = true;
      return;
    }
    const d = dist(p.pos, this.maze.layout.cells[p.cell].center);
    if (d > STAIR_REARM) this.stairArmed = true;
    if (d > STAIR_RADIUS + 14) return;
    if (!this.interactTarget) this.interactTarget = { kind: 'stairs', up: stair.up };
    if ((this.stairArmed && d < STAIR_RADIUS) || (this.interactPending && this.interactTarget.kind === 'stairs')) {
      this.interactPending = false;
      this.takeStairs(stair.to, stair.up);
    }
  }

  /** Climbs or descends to `to`, arriving on the matching staircase. */
  takeStairs(to: number, up: boolean): void {
    const p = this.player;
    const target = this.maze.layout.cells[to];
    p.pos = { ...target.center };
    p.cell = to;
    p.moving = false;
    // You arrive standing on the stairs: step off before they carry you back.
    this.stairArmed = false;
    this.markVisited(to);
    this.distField = bfs(this.maze.links, to).dist;
    const floor = this.floor;
    this.emit({ type: 'sound', name: 'stairs' });
    this.emit({ type: 'floor', floor, up });
    this.emit({
      type: 'toast',
      key: floor === this.floors - 1 ? 'toast.topFloor' : up ? 'toast.floorUp' : 'toast.floorDown',
      vars: { n: floor + 1, total: this.floors },
      tone: 'info',
    });
  }

  private revealGate(g: GateState): void {
    g.revealTimer = 3.2;
    if (!g.seen) {
      g.seen = true;
      this.journal.push(g.id);
    }
    this.emit({ type: 'sound', name: 'reveal' });
    this.emit({ type: 'toast', key: 'toast.reveal', vars: { n: g.number }, tone: 'info' });
    this.emit({ type: 'burst', pos: g.center, hue: g.hue, count: 26 });
    if (!this.tutorialFlags.has('firstGate') && this.config.number >= 1 && this.config.number <= 2) {
      this.tutorialFlags.add('firstGate');
      this.emit({ type: 'toast', key: 'toast.firstGate', tone: 'info' });
    }
  }

  private gateDistance(g: GateState, pos: Vec): number {
    let best = Infinity;
    for (const s of g.segments) best = Math.min(best, distToSegment(pos, s.a, s.b));
    return best;
  }

  private updateGates(dt: number, input: FrameInput): void {
    const p = this.player;
    let bumping: GateState | null = null;
    this.interactTarget = null;

    for (const g of this.gates) {
      g.revealTimer = Math.max(0, g.revealTimer - dt);
      const d = this.gateDistance(g, p.pos);
      const overlapping = d < PLAYER_RADIUS + 1;
      const want =
        (p.cell === g.from && d < 70) || (g.unlocked && d < 90) || (g.open && overlapping);
      if (want !== g.open) {
        g.open = want;
        if (d < 200) this.emit({ type: 'sound', name: want ? 'gateOpen' : 'gateClose' });
      }
      g.openAmount += ((g.open ? 1 : 0) - g.openAmount) * Math.min(1, dt * 8);

      if (!g.open && p.cell === g.to && d < PLAYER_RADIUS + 10) {
        this.interactTarget = { kind: 'gate', gateId: g.id };
        const toward = (g.center.x - p.pos.x) * input.move.x + (g.center.y - p.pos.y) * input.move.y;
        if (toward > 0) bumping = g;
        if (!this.tutorialFlags.has('backside') && this.config.number >= 1 && this.config.number <= 2) {
          this.tutorialFlags.add('backside');
          this.emit({ type: 'toast', key: 'toast.backside', tone: 'info' });
        }
      }
    }

    if (bumping) this.bumpTimer += dt;
    else this.bumpTimer = 0;

    const target = this.interactTarget;
    if (target && target.kind === 'gate' && (this.interactPending || (this.bumpTimer > 0.35 && this.puzzleCooldown <= 0))) {
      this.interactPending = false;
      this.bumpTimer = 0;
      const g = this.gates[target.gateId];
      this.openPuzzle({ puzzle: gatePuzzle(g.number, this.config.tier, this.rng), source: target, hint: null });
    }
  }

  private updatePickups(): void {
    const p = this.player;
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      const d = dist(p.pos, pk.pos);
      if (pk.kind === 'battery') {
        if (d < 28) {
          pk.taken = true;
          const before = p.battery;
          p.battery = Math.min(100, p.battery + BATTERY_PICKUP);
          this.emit({ type: 'sound', name: 'pickup' });
          this.emit({ type: 'toast', key: 'toast.battery', vars: { n: Math.round(p.battery - before) }, tone: 'good' });
          this.emit({ type: 'burst', pos: pk.pos, hue: 110, count: 16 });
        }
        continue;
      }
      // Shrine: opens its puzzle when stepped on, or on E while standing on it.
      if (d < 34) {
        if (!this.interactTarget) this.interactTarget = { kind: 'shrine', pickupId: pk.id };
        if ((this.shrineArmed.has(pk.id) && this.puzzleCooldown <= 0) || this.interactPending) {
          this.interactPending = false;
          this.shrineArmed.delete(pk.id);
          this.openPuzzle({ puzzle: shrinePuzzle(this.config.tier, this.rng), source: { kind: 'shrine', pickupId: pk.id }, hint: null });
        }
      } else if (d > 60) {
        this.shrineArmed.add(pk.id);
      }
    }
  }

  private updateExit(): void {
    const p = this.player;
    const exitCell = this.maze.layout.cells[this.maze.exit];
    if (p.cell !== this.maze.exit) return;
    const d = dist(p.pos, exitCell.center);
    if (d > 30) return;
    if (!this.interactTarget) this.interactTarget = { kind: 'exit' };
    if ((this.exitArmed && this.puzzleCooldown <= 0) || this.interactPending) {
      this.interactPending = false;
      this.exitArmed = false;
      const numbers = this.pathNumbers;
      if (numbers.length === 0) {
        this.finish();
        return;
      }
      this.openPuzzle({ puzzle: exitPuzzle(numbers, this.config.tier, this.rng), source: { kind: 'exit' }, hint: null });
    }
  }

  private openPuzzle(active: ActivePuzzle): void {
    this.emit({ type: 'sound', name: 'click' });
    this.emit({ type: 'puzzle', active });
  }

  // ---------------------------------------------------------------------
  // Water
  // ---------------------------------------------------------------------

  puddleAt(pos: Vec): PuddleDef | null {
    for (const pd of this.puddles) if (inPuddle(pos, pd)) return pd;
    return null;
  }

  private splash(pos: Vec): void {
    this.player.wetness = 1;
    this.emit({ type: 'sound', name: 'splash' });
    this.emit({ type: 'ripple', pos: { ...pos }, strength: 1 });
    if (this.shadows.length > 0) {
      this.noiseTimer = 3;
      if (!this.tutorialFlags.has('splash')) {
        this.tutorialFlags.add('splash');
        this.emit({ type: 'toast', key: 'toast.splash', tone: 'bad' });
      }
    }
  }

  /** Drops falling from the ceiling into nearby puddles. */
  private updateWater(dt: number): void {
    this.noiseTimer = Math.max(0, this.noiseTimer - dt);
    const p = this.player.pos;
    for (const pd of this.puddles) {
      const d = dist(p, pd.center);
      if (d > 340 || !this.rng.chance(dt * 0.2)) continue;
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(0, pd.radius * 0.55);
      this.emit({ type: 'ripple', pos: { x: pd.center.x + Math.cos(a) * r, y: pd.center.y + Math.sin(a) * r }, strength: 0.45 });
      if (d < 230) this.emit({ type: 'sound', name: 'drip' });
    }
  }

  // ---------------------------------------------------------------------
  // Torches
  // ---------------------------------------------------------------------

  private updateTorches(dt: number): void {
    const p = this.player;
    for (const t of this.torches) {
      t.litAge += dt;
      if (t.lit) {
        // The occasional crackle when standing near a fire.
        if (dist(p.pos, t.pos) < 150 && this.rng.chance(dt * 2.5)) this.emit({ type: 'sound', name: 'crackle' });
        continue;
      }
      if (dist(p.pos, t.pos) > 38) continue;
      if (!this.interactTarget) this.interactTarget = { kind: 'torch', torchId: t.id };
      if (this.interactPending && this.interactTarget.kind === 'torch' && this.interactTarget.torchId === t.id) {
        this.interactPending = false;
        this.lightTorch(t);
      }
    }
  }

  lightTorch(t: TorchState): void {
    if (t.lit) return;
    t.lit = true;
    t.litAge = 0;
    this.updateSafeCells();
    this.revealAround(t);
    this.emit({ type: 'sound', name: 'ignite' });
    this.emit({ type: 'burst', pos: t.pos, hue: 30, count: 24 });
    if (!this.tutorialFlags.has('torch')) {
      this.tutorialFlags.add('torch');
      this.emit({ type: 'toast', key: 'toast.torchLit', tone: 'good' });
    }
  }

  /** Is `q` inside a burning torch's light, within `reach` of its radius? */
  inTorchLight(q: Vec, reach = 1): boolean {
    for (const t of this.torches) {
      if (!t.lit) continue;
      if (dist(q, t.pos) > TORCH_RADIUS * reach) continue;
      if (pointInPolygon(q, t.lightPoly)) return true;
    }
    return false;
  }

  private updateSafeCells(): void {
    const cells = this.maze.layout.cells;
    for (let i = 0; i < cells.length; i++) this.safeCells[i] = this.inTorchLight(cells[i].center, 0.8) ? 1 : 0;
  }

  /** A burning torch lets the traveller remember the rooms it lights. */
  private revealAround(t: TorchState): void {
    for (const c of this.maze.layout.cells) {
      if (dist(c.center, t.pos) < TORCH_RADIUS * 0.85 && pointInPolygon(c.center, t.lightPoly)) this.markVisited(c.id);
    }
  }

  // ---------------------------------------------------------------------
  // Light and visibility
  // ---------------------------------------------------------------------

  /** Is world point `q` currently lit by the player's light (with occlusion)? */
  isLit(q: Vec, margin = 0): boolean {
    const p = this.player;
    const light = this.light;
    const d = dist(p.pos, q);
    let inside = d < light.ambientRadius + margin;
    if (!inside && light.coneRadius > 0 && d < light.coneRadius + margin) {
      const ang = Math.atan2(q.y - p.pos.y, q.x - p.pos.x);
      inside = Math.abs(angleDiff(ang, p.aim)) < light.coneHalfAngle + margin / Math.max(d, 1);
    }
    if (!inside) return false;
    const segs = this.blockersNear(
      { x: (p.pos.x + q.x) / 2, y: (p.pos.y + q.y) / 2 },
      d / 2 + 8,
      [],
    );
    return hasLineOfSight(p.pos, q, segs);
  }

  private updateSight(dt: number): void {
    this.sightTimer -= dt;
    if (this.sightTimer > 0) return;
    this.sightTimer = 0.2;
    if (!this.exitSeen) {
      const exit = this.maze.layout.cells[this.maze.exit].center;
      if (this.player.cell === this.maze.exit || this.isLit(exit, 10)) {
        this.exitSeen = true;
        this.emit({ type: 'toast', key: 'toast.exitSeen', tone: 'good' });
        this.emit({ type: 'sound', name: 'reveal' });
      }
    }
  }

  // ---------------------------------------------------------------------
  // Shadows
  // ---------------------------------------------------------------------

  private farCellForShadow(): number {
    const candidates: number[] = [];
    this.distField.forEach((d, i) => {
      if (d >= 9 && i !== this.maze.exit && !this.safeCells[i]) candidates.push(i);
    });
    if (candidates.length === 0) {
      let best = 0;
      this.distField.forEach((d, i) => {
        if (d > this.distField[best]) best = i;
      });
      return best;
    }
    return this.rng.pick(candidates);
  }

  private updateShadows(dt: number): void {
    const p = this.player;
    const cells = this.maze.layout.cells;
    for (const s of this.shadows) {
      s.phase += dt;
      if (s.respawn > 0) {
        s.respawn -= dt;
        if (s.respawn <= 0) {
          const c = this.farCellForShadow();
          s.cell = c;
          s.next = c;
          s.prev = -1;
          s.pos = { ...cells[c].center };
          s.exposure = 0;
        }
        continue;
      }

      s.lit = this.isLit(s.pos, 12) || this.inTorchLight(s.pos, 0.8);
      if (s.lit) {
        s.exposure += dt;
        if (s.exposure > 1.4) {
          s.respawn = 10;
          this.emit({ type: 'sound', name: 'shadow' });
          this.emit({ type: 'burst', pos: { ...s.pos }, hue: 260, count: 30 });
          continue;
        }
      } else {
        s.exposure = Math.max(0, s.exposure - dt * 0.6);
      }

      // A splash carries far: for a few seconds every shadow nearby comes running.
      const huntRange = this.noiseTimer > 0 ? 14 : 7;
      const myDist = this.distField[s.cell];
      const hunting = !s.lit && myDist >= 0 && myDist <= huntRange;
      // On a staircase a shadow walks to the stairs, then appears on the other floor.
      const climbing = s.next !== s.cell && this.stairAt[s.cell]?.to === s.next;
      const target = climbing ? cells[s.cell].center : s.next === p.cell || s.cell === p.cell ? p.pos : cells[s.next].center;
      const speed = s.lit ? 115 : hunting ? 92 : 50;
      const dx = target.x - s.pos.x;
      const dy = target.y - s.pos.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-3) {
        const step = Math.min(d, speed * dt);
        s.pos.x += (dx / d) * step;
        s.pos.y += (dy / d) * step;
      }

      if (climbing && dist(s.pos, cells[s.cell].center) < 6) {
        s.pos = { ...cells[s.next].center };
        s.prev = s.cell;
        s.cell = s.next;
        if (s.cell === p.cell || dist(s.pos, p.pos) < 400) this.emit({ type: 'sound', name: 'shadow' });
      } else if (s.next !== s.cell && dist(s.pos, cells[s.next].center) < 6) {
        s.prev = s.cell;
        s.cell = s.next;
      }
      if (s.next === s.cell && (s.cell !== p.cell || s.lit)) {
        s.next = this.chooseShadowStep(s, hunting);
      }

      if (dist(s.pos, p.pos) < PLAYER_RADIUS + 13 && p.invulnerable <= 0) {
        this.hurt();
        s.respawn = 6;
        this.emit({ type: 'burst', pos: { ...s.pos }, hue: 260, count: 20 });
      }
    }
  }

  private chooseShadowStep(s: Shadow, hunting: boolean): number {
    const links = this.maze.links[s.cell];
    if (links.length === 0) return s.cell;
    // Torch light is a wall to shadows: they never step into a lit cell.
    const dark = links.filter((n) => !this.safeCells[n]);
    if (s.lit) {
      // Flee: go to the darkest-side neighbor farthest from the player.
      const pool = dark.length > 0 ? dark : links;
      return pool.reduce((best, n) => (this.distField[n] > this.distField[best] ? n : best), pool[0]);
    }
    if (dark.length === 0) return s.prev >= 0 && !this.safeCells[s.prev] ? s.prev : s.cell;
    if (hunting) {
      return dark.reduce((best, n) => (this.distField[n] < this.distField[best] ? n : best), dark[0]);
    }
    const options = dark.length > 1 ? dark.filter((n) => n !== s.prev) : dark;
    return this.rng.pick(options);
  }

  private hurt(): void {
    const p = this.player;
    p.hearts = Math.max(0, p.hearts - 1);
    p.invulnerable = 2;
    p.hurtFlash = 0;
    this.stats.heartsLost++;
    this.emit({ type: 'sound', name: 'hurt' });
    this.emit({ type: 'toast', key: 'toast.hurt', tone: 'bad' });
    if (p.hearts === 0) {
      this.finished = true;
      this.emit({ type: 'gameover' });
    }
  }

  // ---------------------------------------------------------------------
  // Puzzle answers (called by the UI while the game is paused)
  // ---------------------------------------------------------------------

  submit(active: ActivePuzzle, value: number): AnswerResult {
    const p = this.player;
    if (value === active.puzzle.answer) {
      this.emit({ type: 'sound', name: 'correct' });
      switch (active.source.kind) {
        case 'gate': {
          const g = this.gates[active.source.gateId];
          g.unlocked = true;
          this.stats.recalled++;
          this.emit({ type: 'burst', pos: g.center, hue: g.hue, count: 20 });
          break;
        }
        case 'shrine': {
          const pk = this.pickups[active.source.pickupId];
          pk.taken = true;
          p.battery = 100;
          this.emit({ type: 'toast', key: 'toast.shrine', tone: 'good' });
          this.emit({ type: 'burst', pos: pk.pos, hue: 45, count: 30 });
          break;
        }
        case 'exit':
          this.stats.recalled += this.pathNumbers.length;
          this.finish();
          break;
      }
      this.puzzleCooldown = 0.6;
      return { correct: true };
    }

    this.stats.mistakes++;
    this.emit({ type: 'sound', name: 'wrong' });
    if (active.source.kind === 'shrine') {
      const pk = this.pickups[active.source.pickupId];
      pk.attempts--;
      const closed = pk.attempts <= 0;
      if (closed) {
        pk.taken = true;
        this.emit({ type: 'toast', key: 'toast.shrineUsed', tone: 'bad' });
      }
      // Shrines cost nothing but an attempt; they are a bonus, not a trap.
      return { correct: false, cost: 'battery', closed, attemptsLeft: pk.attempts };
    }
    const cost = this.pay(WRONG_COST);
    return { correct: false, cost, closed: this.finished };
  }

  /** Reveals the gate number at a price. Returns the number. */
  useHint(active: ActivePuzzle): number | null {
    if (active.source.kind !== 'gate' || active.hint !== null) return active.hint;
    this.stats.hints++;
    this.pay(HINT_COST);
    active.hint = this.gates[active.source.gateId].number;
    return active.hint;
  }

  /** Takes battery, or a heart when the battery cannot cover it. */
  private pay(amount: number): 'battery' | 'heart' {
    const p = this.player;
    if (p.battery >= amount) {
      p.battery -= amount;
      return 'battery';
    }
    this.hurt();
    return 'heart';
  }

  cancelPuzzle(): void {
    this.puzzleCooldown = 1.5;
    this.bumpTimer = 0;
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.emit({ type: 'sound', name: 'win' });
    this.emit({ type: 'complete' });
  }
}
