import { LANGS, t, tList, type MessageKey } from '../core/i18n';
import type { Progress, Settings } from '../core/storage';
import { CAMPAIGN_LENGTH, dateKey, levelConfig, type LevelConfig } from '../game/levels';
import { parseAnswer } from '../game/puzzles';
import type { ActivePuzzle, AnswerResult, Session, Stats } from '../game/session';
import type { Action } from '../game/input';

export interface UiHandlers {
  play(level: number): void;
  daily(): void;
  resume(): void;
  restart(): void;
  toMenu(): void;
  next(): void;
  settingsChanged(s: Settings): void;
  resetProgress(): void;
  submit(value: number): AnswerResult | null;
  cancelPuzzle(): void;
  hint(): number | null;
  action(a: Action): void;
  uiSound(): void;
}

type ScreenName = 'menu' | 'levels' | 'settings' | 'howto' | 'pause' | 'complete' | 'gameover' | 'puzzle' | null;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function starsHtml(n: number): string {
  let out = '';
  for (let i = 0; i < 3; i++) out += `<span class="star ${i < n ? 'on' : ''}">★</span>`;
  return out;
}

/** All DOM overlays: menus, HUD, puzzle dialog and toasts. */
export class Ui {
  private readonly screen: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly toasts: HTMLElement;
  private current: ScreenName = null;
  private puzzleInput = '';
  private puzzleBusy = false;
  private hudCache = '';
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(
    root: HTMLElement,
    private readonly handlers: UiHandlers,
  ) {
    root.innerHTML = `
      <div class="hud hidden" id="hud"></div>
      <div class="toasts" id="toasts"></div>
      <div class="screen hidden" id="screen"></div>`;
    this.hud = root.querySelector('#hud')!;
    this.toasts = root.querySelector('#toasts')!;
    this.screen = root.querySelector('#screen')!;
    this.screen.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (el) {
        this.handlers.uiSound();
        this.onAction(el.dataset.act!, el.dataset.arg);
      }
    });
    this.hud.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-hud]') as HTMLElement | null;
      if (!el) return;
      const act = el.dataset.hud as Action;
      this.handlers.action(act);
    });
  }

  get screenName(): ScreenName {
    return this.current;
  }

  // --- generic screen plumbing ----------------------------------------

  private show(name: ScreenName, html: string, modal = false): void {
    this.current = name;
    this.screen.className = `screen ${modal ? 'modal' : ''} screen-${name}`;
    this.screen.innerHTML = `<div class="panel">${html}</div>`;
    this.setKeyHandler(null);
  }

  hideScreen(): void {
    this.current = null;
    this.screen.className = 'screen hidden';
    this.screen.innerHTML = '';
    this.setKeyHandler(null);
  }

  private setKeyHandler(fn: ((e: KeyboardEvent) => void) | null): void {
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler, true);
    this.keyHandler = fn;
    if (fn) window.addEventListener('keydown', fn, true);
  }

  private onAction(act: string, arg?: string): void {
    switch (act) {
      case 'play':
        this.handlers.play(Number(arg));
        break;
      case 'daily':
        this.handlers.daily();
        break;
      case 'levels':
        this.emitNav('levels');
        break;
      case 'settings':
        this.emitNav('settings');
        break;
      case 'howto':
        this.showHowto();
        break;
      case 'menu':
        this.handlers.toMenu();
        break;
      case 'resume':
        this.handlers.resume();
        break;
      case 'restart':
        this.handlers.restart();
        break;
      case 'next':
        this.handlers.next();
        break;
      case 'key':
        this.pressKey(arg ?? '');
        break;
      case 'submit':
        this.submitPuzzle();
        break;
      case 'cancel':
        this.closePuzzle(true);
        break;
      case 'hint': {
        const n = this.handlers.hint();
        const box = this.screen.querySelector('.hint-box');
        if (n !== null && box) {
          box.textContent = t('puzzle.hintShown', { n });
          box.classList.remove('hidden');
          this.screen.querySelector('[data-act="hint"]')?.setAttribute('disabled', '');
        }
        break;
      }
      case 'setting':
        this.changeSetting(arg ?? '');
        break;
      case 'reset':
        if (window.confirm(t('settings.resetConfirm'))) this.handlers.resetProgress();
        break;
    }
  }

  /** Navigation targets that need fresh data are routed through the game. */
  private navListener: ((to: 'levels' | 'settings') => void) | null = null;
  onNavigate(fn: (to: 'levels' | 'settings') => void): void {
    this.navListener = fn;
  }
  private emitNav(to: 'levels' | 'settings'): void {
    this.navListener?.(to);
  }

  // --- menus ------------------------------------------------------------

  showMenu(progress: Progress): void {
    const cont = progress.unlocked > 1;
    const todayBest = progress.daily[dateKey(new Date())];
    this.hud.classList.add('hidden');
    this.show(
      'menu',
      `<h1 class="logo">Math<span>Maze</span></h1>
       <p class="tagline">${esc(t('app.tagline'))}</p>
       <div class="buttons">
         <button class="btn primary" data-act="play" data-arg="${cont ? progress.unlocked : 1}">
           ${esc(cont ? t('menu.continue', { n: progress.unlocked }) : t('menu.play'))}</button>
         <button class="btn daily" data-act="daily">
           <span>${esc(t('menu.daily'))}</span>
           <small>${esc(todayBest !== undefined ? t('daily.best', { t: fmtTime(todayBest) }) : t('daily.new'))}</small></button>
         <button class="btn" data-act="levels">${esc(t('menu.levels'))}</button>
         <button class="btn" data-act="howto">${esc(t('menu.howto'))}</button>
         <button class="btn" data-act="settings">${esc(t('menu.settings'))}</button>
       </div>`,
    );
  }

  showLevels(progress: Progress): void {
    const total = Math.max(CAMPAIGN_LENGTH, progress.unlocked);
    let tiles = '';
    for (let n = 1; n <= total; n++) {
      const cfg = levelConfig(n);
      const locked = n > progress.unlocked;
      const stars = progress.stars[n] ?? 0;
      tiles += `<button class="level-tile ${locked ? 'locked' : ''}" ${locked ? 'disabled' : ''} data-act="play" data-arg="${n}">
        <span class="num">${n}</span>
        <span class="shape shape-${cfg.shape.kind}" title="${esc(t(`shape.${cfg.shape.kind}` as MessageKey))}"></span>
        <span class="stars">${locked ? '🔒' : starsHtml(stars)}</span>
        ${(cfg.shape.floors ?? 1) > 1 ? `<span class="floors" title="${esc(t('level.floors', { n: cfg.shape.floors ?? 1 }))}">${'▤'.repeat(cfg.shape.floors ?? 1)}</span>` : ''}
        ${n > CAMPAIGN_LENGTH ? `<span class="tag">${esc(t('levels.endless'))}</span>` : ''}
      </button>`;
    }
    this.show(
      'levels',
      `<h2>${esc(t('levels.title'))}</h2>
       <div class="level-grid">${tiles}</div>
       <div class="buttons row"><button class="btn" data-act="menu">${esc(t('menu.back'))}</button></div>`,
    );
  }

  private settings: Settings | null = null;

  showSettings(settings: Settings): void {
    this.settings = { ...settings };
    const s = this.settings;
    const langs = LANGS.map(
      (l) => `<button class="chip ${s.lang === l.id ? 'on' : ''}" data-act="setting" data-arg="lang:${l.id}">${esc(l.name)}</button>`,
    ).join('');
    this.show(
      'settings',
      `<h2>${esc(t('settings.title'))}</h2>
       <div class="setting"><label>${esc(t('settings.lang'))}</label><div class="chips">${langs}</div></div>
       <div class="setting"><label>${esc(t('settings.memory'))}</label>
         <div class="chips col">
           <button class="chip ${s.memory === 'easy' ? 'on' : ''}" data-act="setting" data-arg="memory:easy">${esc(t('settings.memory.easy'))}</button>
           <button class="chip ${s.memory === 'hard' ? 'on' : ''}" data-act="setting" data-arg="memory:hard">${esc(t('settings.memory.hard'))}</button>
         </div></div>
       <div class="setting"><label>${esc(t('settings.sound'))}</label>
         <div class="chips">
           <button class="chip ${s.sound ? 'on' : ''}" data-act="setting" data-arg="sound:on">${esc(t('settings.on'))}</button>
           <button class="chip ${!s.sound ? 'on' : ''}" data-act="setting" data-arg="sound:off">${esc(t('settings.off'))}</button>
         </div></div>
       <div class="setting"><label>${esc(t('settings.music'))}</label>
         <div class="chips">
           <button class="chip ${s.music ? 'on' : ''}" data-act="setting" data-arg="music:on">${esc(t('settings.on'))}</button>
           <button class="chip ${!s.music ? 'on' : ''}" data-act="setting" data-arg="music:off">${esc(t('settings.off'))}</button>
         </div></div>
       <div class="buttons row">
         <button class="btn danger" data-act="reset">${esc(t('settings.reset'))}</button>
         <button class="btn" data-act="menu">${esc(t('menu.back'))}</button>
       </div>`,
    );
  }

  private changeSetting(arg: string): void {
    if (!this.settings) return;
    const [key, value] = arg.split(':');
    if (key === 'lang' && (value === 'uz' || value === 'en')) this.settings.lang = value;
    if (key === 'memory' && (value === 'easy' || value === 'hard')) this.settings.memory = value;
    if (key === 'sound') this.settings.sound = value === 'on';
    if (key === 'music') this.settings.music = value === 'on';
    this.handlers.settingsChanged(this.settings);
    this.showSettings(this.settings);
  }

  showHowto(): void {
    const items = tList('howto.body')
      .map((line) => `<li>${line}</li>`)
      .join('');
    this.show(
      'howto',
      `<h2>${esc(t('howto.title'))}</h2>
       <ul class="howto">${items}</ul>
       <div class="buttons row"><button class="btn primary" data-act="menu">${esc(t('menu.back'))}</button></div>`,
    );
  }

  showPause(): void {
    this.show(
      'pause',
      `<h2>${esc(t('hud.paused'))}</h2>
       <div class="buttons">
         <button class="btn primary" data-act="resume">${esc(t('pause.resume'))}</button>
         <button class="btn" data-act="restart">${esc(t('pause.restart'))}</button>
         <button class="btn" data-act="menu">${esc(t('pause.menu'))}</button>
       </div>`,
      true,
    );
    this.setKeyHandler((e) => {
      if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
        e.stopPropagation();
        e.preventDefault();
        this.handlers.resume();
      }
    });
  }

  showComplete(config: LevelConfig, stats: Stats, stars: number, daily?: { best: number; isNew: boolean }): void {
    const title = config.daily ? t('hud.daily', { d: config.daily }) : t('hud.level', { n: config.number });
    const dailyLine = daily
      ? `<li class="${daily.isNew ? 'record' : ''}">${esc(daily.isNew ? t('complete.newBest') : t('complete.best', { t: fmtTime(daily.best) }))}</li>`
      : '';
    this.show(
      'complete',
      `<h2>${esc(t('complete.title'))}</h2>
       <div class="big-stars">${starsHtml(stars)}</div>
       <ul class="stats">
         <li>${esc(title)}</li>
         <li>${esc(t('complete.time', { t: fmtTime(stats.time) }))}</li>
         ${dailyLine}
         <li>${esc(t('complete.recalled', { n: stats.recalled }))}</li>
         <li>${esc(t('complete.mistakes', { n: stats.mistakes + stats.hints }))}</li>
       </ul>
       <div class="buttons">
         ${config.daily ? '' : `<button class="btn primary" data-act="next">${esc(t('complete.next'))}</button>`}
         <button class="btn ${config.daily ? 'primary' : ''}" data-act="restart">${esc(t('complete.retry'))}</button>
         <button class="btn" data-act="menu">${esc(t('complete.menu'))}</button>
       </div>`,
      true,
    );
    this.setKeyHandler((e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (config.daily) this.handlers.restart();
        else this.handlers.next();
      }
    });
  }

  showGameOver(): void {
    this.show(
      'gameover',
      `<h2>${esc(t('gameover.title'))}</h2>
       <p>${esc(t('gameover.body'))}</p>
       <div class="buttons">
         <button class="btn primary" data-act="restart">${esc(t('complete.retry'))}</button>
         <button class="btn" data-act="menu">${esc(t('complete.menu'))}</button>
       </div>`,
      true,
    );
    this.setKeyHandler((e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        this.handlers.restart();
      }
    });
  }

  // --- puzzle dialog ----------------------------------------------------

  showPuzzle(active: ActivePuzzle): void {
    this.puzzleInput = '';
    this.puzzleBusy = false;
    const title: MessageKey =
      active.source.kind === 'gate' ? 'puzzle.gate.title' : active.source.kind === 'exit' ? 'puzzle.exit.title' : 'puzzle.shrine.title';
    const prompt = active.puzzle.prompt ? t(active.puzzle.prompt.key, active.puzzle.prompt.vars) : '';
    const expr = active.puzzle.expression ? `<div class="expression">${esc(active.puzzle.expression)} = ?</div>` : '';
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok']
      .map((k) => {
        if (k === 'del') return `<button class="key fn" data-act="key" data-arg="del" aria-label="delete">⌫</button>`;
        if (k === 'ok') return `<button class="key ok" data-act="submit" aria-label="ok">✓</button>`;
        return `<button class="key" data-act="key" data-arg="${k}">${k}</button>`;
      })
      .join('');
    const hint =
      active.source.kind === 'gate'
        ? `<button class="btn small ghost" data-act="hint" ${active.hint !== null ? 'disabled' : ''}>${esc(t('puzzle.hint'))}</button>`
        : '';
    this.show(
      'puzzle',
      `<div class="puzzle puzzle-${active.source.kind}">
         <h3>${esc(t(title))}</h3>
         <p class="prompt">${esc(prompt)}</p>
         ${expr}
         <div class="hint-box ${active.hint === null ? 'hidden' : ''}">${active.hint !== null ? esc(t('puzzle.hintShown', { n: active.hint })) : ''}</div>
         <div class="answer" aria-live="polite"><span class="value"></span><span class="caret"></span></div>
         <div class="feedback"></div>
         <div class="keypad">${keys}</div>
         <div class="buttons row">
           ${hint}
           <button class="btn small" data-act="cancel">${esc(t('puzzle.cancel'))}</button>
         </div>
       </div>`,
      true,
    );
    this.renderAnswer();
    this.setKeyHandler((e) => {
      if (/^[0-9]$/.test(e.key)) this.pressKey(e.key);
      else if (e.key === 'Backspace') this.pressKey('del');
      else if (e.key === 'Enter') this.submitPuzzle();
      else if (e.key === 'Escape') this.closePuzzle(true);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
  }

  private pressKey(k: string): void {
    if (this.puzzleBusy) return;
    if (k === 'del') this.puzzleInput = this.puzzleInput.slice(0, -1);
    else if (/^[0-9]$/.test(k) && this.puzzleInput.length < 5) this.puzzleInput += k;
    this.renderAnswer();
  }

  private renderAnswer(): void {
    const v = this.screen.querySelector('.answer .value');
    if (v) v.textContent = this.puzzleInput;
  }

  private submitPuzzle(): void {
    if (this.puzzleBusy) return;
    const value = parseAnswer(this.puzzleInput);
    if (value === null) return;
    const result = this.handlers.submit(value);
    if (!result) return;
    const fb = this.screen.querySelector('.feedback') as HTMLElement | null;
    const panel = this.screen.querySelector('.panel') as HTMLElement | null;
    if (result.correct) {
      this.puzzleBusy = true;
      panel?.classList.add('correct');
      if (fb) fb.textContent = '✓';
      window.setTimeout(() => this.closePuzzle(false), 450);
      return;
    }
    const cost = result.cost === 'heart' ? t('puzzle.wrong.heart') : t('puzzle.wrong.battery');
    if (fb) {
      fb.textContent =
        result.attemptsLeft !== undefined ? `${t('puzzle.wrong', { cost: '' })} ${t('puzzle.attempts', { n: result.attemptsLeft })}` : t('puzzle.wrong', { cost });
      fb.className = 'feedback bad';
    }
    panel?.classList.remove('shake');
    void panel?.offsetWidth;
    panel?.classList.add('shake');
    this.puzzleInput = '';
    this.renderAnswer();
    if (result.closed) {
      this.puzzleBusy = true;
      window.setTimeout(() => this.closePuzzle(true), 900);
    }
  }

  private closePuzzle(cancelled: boolean): void {
    if (this.current !== 'puzzle') return;
    this.hideScreen();
    if (cancelled) this.handlers.cancelPuzzle();
    else this.handlers.resume();
  }

  // --- HUD --------------------------------------------------------------

  showHud(touch: boolean): void {
    this.hudCache = '';
    this.hud.classList.remove('hidden');
    this.hud.innerHTML = `
      <div class="hud-top">
        <div class="hud-level"></div>
        <div class="hud-hearts"></div>
        <div class="hud-battery"><div class="bar"><div class="fill"></div></div><span class="pct"></span></div>
        <button class="hud-btn" data-hud="pause" aria-label="pause">⏸</button>
      </div>
      <div class="hud-journal"></div>
      <div class="hud-interact hidden">${esc(t('hud.interact'))}</div>
      ${
        touch
          ? `<div class="touch-buttons">
               <button class="touch-btn" data-hud="toggleLight">🔦</button>
               <button class="touch-btn act" data-hud="interact">${esc(t('touch.act'))}</button>
             </div>`
          : ''
      }`;
  }

  hideHud(): void {
    this.hud.classList.add('hidden');
  }

  updateHud(s: Session, showJournal: boolean): void {
    const p = s.player;
    const battery = Math.ceil(p.battery);
    const journal = showJournal ? s.journal.map((id) => `${id}:${s.gates[id].number}`).join(',') : '';
    const it = s.interactTarget;
    const key = [s.config.number, p.hearts, battery, p.lightOn, journal, it?.kind ?? '', it?.kind === 'stairs' ? it.up : '', s.floor].join('|');
    if (key === this.hudCache) return;
    this.hudCache = key;

    const shape = t(`shape.${s.maze.shape.kind}` as MessageKey);
    const label = s.config.daily ? t('hud.daily', { d: s.config.daily }) : t('hud.level', { n: s.config.number });
    const floor = s.floors > 1 ? ` <span class="floor-badge">${esc(t('hud.floor', { n: s.floor + 1, total: s.floors }))}</span>` : '';
    this.hud.querySelector('.hud-level')!.innerHTML = `<b>${esc(label)}</b> <span>${esc(shape)}</span>${floor}`;
    let hearts = '';
    for (let i = 0; i < 3; i++) hearts += `<span class="heart ${i < p.hearts ? 'on' : ''}">♥</span>`;
    this.hud.querySelector('.hud-hearts')!.innerHTML = hearts;
    const fill = this.hud.querySelector('.hud-battery .fill') as HTMLElement;
    fill.style.width = `${battery}%`;
    fill.className = `fill ${battery < 20 ? 'low' : battery < 50 ? 'mid' : ''} ${p.lightOn ? '' : 'off'}`;
    this.hud.querySelector('.hud-battery .pct')!.textContent = `${battery}%`;

    const j = this.hud.querySelector('.hud-journal') as HTMLElement;
    if (showJournal && s.journal.length) {
      j.innerHTML =
        `<span class="label">${esc(t('hud.memory'))}</span>` +
        s.journal
          .map((id) => {
            const g = s.gates[id];
            return `<span class="memo" style="--hue:${g.hue}">${g.number}</span>`;
          })
          .join('');
      j.classList.remove('hidden');
    } else {
      j.innerHTML = '';
      j.classList.add('hidden');
    }
    const interact = this.hud.querySelector('.hud-interact')!;
    interact.classList.toggle('hidden', !it);
    interact.textContent = t(it?.kind === 'torch' ? 'hud.torch' : it?.kind === 'stairs' ? (it.up ? 'hud.up' : 'hud.down') : 'hud.interact');
  }

  toast(text: string, tone: 'good' | 'bad' | 'info' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast ${tone}`;
    el.textContent = text;
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 3) this.toasts.firstElementChild?.remove();
    window.setTimeout(() => el.classList.add('out'), 2600);
    window.setTimeout(() => el.remove(), 3100);
  }

  clearToasts(): void {
    this.toasts.innerHTML = '';
  }
}
