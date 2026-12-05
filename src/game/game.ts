import { Audio } from '../core/audio';
import { setLang, t } from '../core/i18n';
import { freshSeed } from '../core/rng';
import {
  emptyProgress,
  loadProgress,
  loadSettings,
  recordCompletion,
  recordDaily,
  saveProgress,
  saveSettings,
  type Progress,
  type Settings,
} from '../core/storage';
import { Ui } from '../ui/ui';
import { Input } from './input';
import { dailyConfig, dateKey, hashString, levelConfig, sizedShape, type LevelConfig } from './levels';
import { Renderer } from './renderer';
import { Session, type ActivePuzzle, type SessionEvent } from './session';

type State = 'menu' | 'playing' | 'puzzle' | 'paused' | 'complete' | 'gameover';

/** Owns the main loop and moves between menus, play and dialogs. */
export class Game {
  private readonly renderer: Renderer;
  private readonly input: Input;
  private readonly audio = new Audio();
  private readonly ui: Ui;
  private settings: Settings;
  private progress: Progress;
  private state: State = 'menu';
  private session: Session | null = null;
  private backdrop: Session | null = null;
  private activePuzzle: ActivePuzzle | null = null;
  private lastTime = 0;
  private readonly isTouch: boolean;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.settings = loadSettings();
    this.progress = loadProgress();
    setLang(this.settings.lang);
    this.audio.enabled = this.settings.sound;
    this.audio.musicEnabled = this.settings.music;
    this.isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas);
    this.ui = new Ui(uiRoot, {
      play: (n) => this.startLevel(n),
      daily: () => this.startDaily(),
      resume: () => this.resume(),
      restart: () => {
        if (!this.session) return;
        if (this.session.config.daily) this.startDaily();
        else this.startLevel(this.session.config.number);
      },
      toMenu: () => this.showMenu(),
      next: () => this.session && this.startLevel(this.session.config.number + 1),
      settingsChanged: (s) => this.applySettings(s),
      resetProgress: () => {
        this.progress = emptyProgress();
        saveProgress(this.progress);
        this.showMenu();
      },
      submit: (value) => this.submitAnswer(value),
      cancelPuzzle: () => {
        this.activePuzzle = null;
        if (!this.session || this.session.finished) return;
        this.session.cancelPuzzle();
        this.setState('playing');
      },
      hint: () => {
        if (!this.session || !this.activePuzzle) return null;
        return this.session.useHint(this.activePuzzle);
      },
      action: (a) => {
        this.audio.unlock();
        if (a === 'pause') this.pause();
        else this.input.trigger(a);
      },
      uiSound: () => {
        this.audio.unlock();
        this.audio.play('click');
      },
    });
    this.ui.onNavigate((to) => {
      if (to === 'levels') this.ui.showLevels(this.progress);
      else this.ui.showSettings(this.settings);
    });

    window.addEventListener('resize', () => this.renderer.resize());
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause();
    });

    this.showMenu();
    requestAnimationFrame(this.frame);
  }

  /** The level being played, if any (used by the ?debug hook and tests). */
  get currentSession(): Session | null {
    return this.session;
  }

  get currentState(): State {
    return this.state;
  }

  private setState(state: State): void {
    this.state = state;
    this.input.enabled = state === 'playing';
    if (state !== 'playing') this.input.clear();
  }

  private applySettings(s: Settings): void {
    const langChanged = s.lang !== this.settings.lang;
    this.settings = { ...s };
    saveSettings(this.settings);
    setLang(this.settings.lang);
    this.audio.enabled = this.settings.sound;
    this.audio.setMusic(this.settings.music);
    if (langChanged) document.title = `${t('app.title')}`;
  }

  // --- flow ---------------------------------------------------------------

  private showMenu(): void {
    this.setState('menu');
    this.session = null;
    this.activePuzzle = null;
    this.ui.hideHud();
    this.ui.clearToasts();
    // A slowly turning light in a round maze behind the menu.
    if (!this.backdrop) {
      const cfg: LevelConfig = { ...levelConfig(9), shape: sizedShape('square', 11, 'circle'), shadows: 2, number: 0 };
      this.backdrop = new Session(cfg, 7);
    }
    const centre = this.backdrop.maze.layout.cells[0].center;
    this.backdrop.player.pos = { ...centre };
    this.backdrop.player.cell = 0;
    this.renderer.setSession(this.backdrop);
    this.ui.showMenu(this.progress);
  }

  private startLevel(n: number): void {
    this.startSession(levelConfig(n), freshSeed());
  }

  /** Today's challenge: same maze and same numbers for every player. */
  private startDaily(): void {
    const date = dateKey(new Date());
    this.startSession(dailyConfig(date), hashString(`numbers-${date}`));
  }

  private startSession(config: LevelConfig, numberSeed: number): void {
    this.audio.unlock();
    this.session = new Session(config, numberSeed);
    this.activePuzzle = null;
    this.renderer.setSession(this.session);
    this.ui.hideScreen();
    this.ui.clearToasts();
    this.ui.showHud(this.isTouch);
    this.setState('playing');
  }

  private pause(): void {
    if (this.state !== 'playing') return;
    this.setState('paused');
    this.ui.showPause();
  }

  private resume(): void {
    if (!this.session) return;
    if (this.session.finished) return;
    this.activePuzzle = null;
    this.ui.hideScreen();
    this.setState('playing');
  }

  private submitAnswer(value: number) {
    if (!this.session || !this.activePuzzle) return null;
    const result = this.session.submit(this.activePuzzle, value);
    this.processEvents();
    return result;
  }

  // --- events ---------------------------------------------------------------

  private processEvents(): void {
    const s = this.session;
    if (!s) return;
    for (const e of s.takeEvents()) this.handleEvent(s, e);
  }

  private handleEvent(s: Session, e: SessionEvent): void {
    switch (e.type) {
      case 'sound':
        this.audio.play(e.name);
        break;
      case 'toast':
        this.ui.toast(t(e.key, e.vars), e.tone);
        break;
      case 'burst':
        this.renderer.burst(e.pos, e.hue, e.count);
        break;
      case 'ripple':
        this.renderer.ripple(e.pos, e.strength);
        break;
      case 'floor':
        this.renderer.changeFloor();
        break;
      case 'puzzle':
        if (this.state !== 'playing') break;
        this.activePuzzle = e.active;
        this.setState('puzzle');
        this.ui.showPuzzle(e.active);
        break;
      case 'complete': {
        const stars = s.stars();
        let daily: { best: number; isNew: boolean } | undefined;
        if (s.config.daily) {
          const r = recordDaily(this.progress, s.config.daily, Math.round(s.stats.time * 10) / 10);
          this.progress = r.progress;
          daily = { best: this.progress.daily[s.config.daily], isNew: r.best };
        } else {
          this.progress = recordCompletion(this.progress, s.config.number, stars);
        }
        saveProgress(this.progress);
        this.activePuzzle = null;
        this.setState('complete');
        // Let the puzzle dialog show its tick before the summary appears.
        window.setTimeout(() => {
          if (this.session === s) this.ui.showComplete(s.config, s.stats, stars, daily);
        }, 500);
        break;
      }
      case 'gameover':
        this.activePuzzle = null;
        this.setState('gameover');
        window.setTimeout(() => {
          if (this.session === s) this.ui.showGameOver();
        }, 700);
        break;
    }
  }

  // --- loop -------------------------------------------------------------------

  private frame = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;

    if (this.state === 'menu' && this.backdrop) {
      const b = this.backdrop;
      b.time += dt;
      b.player.aim += dt * 0.35;
      this.renderer.step(dt);
      this.renderer.draw();
    } else if (this.session) {
      const s = this.session;
      if (this.state === 'playing') {
        const actions = this.input.takeActions();
        if (actions.includes('pause')) {
          this.pause();
        } else {
          const aimAt = this.input.mouseAiming() && this.input.pointer ? this.renderer.screenToWorld(this.input.pointer) : null;
          s.update(dt, {
            move: this.input.movement(),
            aimAt,
            interact: actions.includes('interact'),
            toggleLight: actions.includes('toggleLight'),
          });
          this.processEvents();
        }
      }
      this.renderer.step(dt);
      this.renderer.draw(this.state === 'playing' ? this.input.joystick : null);
      this.ui.updateHud(s, this.settings.memory === 'easy');
    }
    requestAnimationFrame(this.frame);
  };
}
