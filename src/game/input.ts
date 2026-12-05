import { normalize, type Vec } from '../core/geometry';

export type Action = 'interact' | 'toggleLight' | 'pause';

/**
 * Collects keyboard, mouse and touch input into a simple per-frame snapshot:
 * a movement vector, an optional aim point, and one-shot actions.
 */
export class Input {
  private readonly keys = new Set<string>();
  private readonly pending: Action[] = [];
  /** Screen-space pointer position when a mouse is aiming. */
  pointer: Vec | null = null;
  private joystickId: number | null = null;
  private joystickOrigin: Vec | null = null;
  private joystickVec: Vec = { x: 0, y: 0 };
  /** Joystick knob info for drawing; null when not active. */
  joystick: { origin: Vec; knob: Vec } | null = null;
  enabled = true;
  touchUsed = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('touchstart', this.onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', this.onTouchMove, { passive: false });
    canvas.addEventListener('touchend', this.onTouchEnd);
    canvas.addEventListener('touchcancel', this.onTouchEnd);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled) return;
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    if (e.repeat) {
      this.keys.add(k);
      return;
    }
    this.keys.add(k);
    if (k === 'e' || k === ' ' || k === 'enter') this.pending.push('interact');
    if (k === 'f') this.pending.push('toggleLight');
    if (k === 'escape' || k === 'p') this.pending.push('pause');
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key.toLowerCase());
  };

  private onMouseMove = (e: MouseEvent): void => {
    const r = this.canvas.getBoundingClientRect();
    this.pointer = { x: e.clientX - r.left, y: e.clientY - r.top };
    this.touchUsed = false;
  };

  private onTouchStart = (e: TouchEvent): void => {
    e.preventDefault();
    this.touchUsed = true;
    const r = this.canvas.getBoundingClientRect();
    for (const t of Array.from(e.changedTouches)) {
      if (this.joystickId === null) {
        this.joystickId = t.identifier;
        this.joystickOrigin = { x: t.clientX - r.left, y: t.clientY - r.top };
        this.joystickVec = { x: 0, y: 0 };
        this.joystick = { origin: this.joystickOrigin, knob: { ...this.joystickOrigin } };
      }
    }
  };

  private onTouchMove = (e: TouchEvent): void => {
    e.preventDefault();
    const r = this.canvas.getBoundingClientRect();
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier !== this.joystickId || !this.joystickOrigin) continue;
      const p = { x: t.clientX - r.left, y: t.clientY - r.top };
      const dx = p.x - this.joystickOrigin.x;
      const dy = p.y - this.joystickOrigin.y;
      const max = 60;
      const d = Math.hypot(dx, dy);
      const k = d > max ? max / d : 1;
      this.joystickVec = { x: (dx * k) / max, y: (dy * k) / max };
      this.joystick = {
        origin: this.joystickOrigin,
        knob: { x: this.joystickOrigin.x + dx * k, y: this.joystickOrigin.y + dy * k },
      };
    }
  };

  private onTouchEnd = (e: TouchEvent): void => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.joystickId) {
        this.joystickId = null;
        this.joystickOrigin = null;
        this.joystickVec = { x: 0, y: 0 };
        this.joystick = null;
      }
    }
  };

  /** Queue an action from on-screen buttons. */
  trigger(action: Action): void {
    this.pending.push(action);
  }

  /** Returns and clears the actions queued since the last call. */
  takeActions(): Action[] {
    return this.pending.splice(0, this.pending.length);
  }

  /** Movement direction with magnitude 0..1. */
  movement(): Vec {
    if (!this.enabled) return { x: 0, y: 0 };
    let x = 0;
    let y = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    if (x !== 0 || y !== 0) return normalize({ x, y });
    const j = this.joystickVec;
    const m = Math.hypot(j.x, j.y);
    if (m < 0.15) return { x: 0, y: 0 };
    return j;
  }

  /** True once a mouse is steering the flashlight (and no touch input took over). */
  mouseAiming(): boolean {
    return this.pointer !== null && !this.touchUsed;
  }

  clear(): void {
    this.keys.clear();
    this.pending.length = 0;
    this.joystickId = null;
    this.joystickOrigin = null;
    this.joystickVec = { x: 0, y: 0 };
    this.joystick = null;
  }
}
