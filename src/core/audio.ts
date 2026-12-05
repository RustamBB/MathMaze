/** Tiny WebAudio synthesizer: every sound is generated, no asset files. */
export type SoundName =
  | 'step'
  | 'gateOpen'
  | 'gateClose'
  | 'reveal'
  | 'correct'
  | 'wrong'
  | 'pickup'
  | 'hurt'
  | 'win'
  | 'click'
  | 'toggle'
  | 'shadow';

interface Tone {
  freq: number;
  to?: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
  delay?: number;
}

const SOUNDS: Record<SoundName, Tone[]> = {
  step: [{ freq: 90, to: 60, dur: 0.05, type: 'triangle', gain: 0.08 }],
  gateOpen: [
    { freq: 140, to: 220, dur: 0.25, type: 'sawtooth', gain: 0.05 },
    { freq: 330, dur: 0.15, type: 'sine', gain: 0.06, delay: 0.18 },
  ],
  gateClose: [{ freq: 220, to: 110, dur: 0.22, type: 'sawtooth', gain: 0.05 }],
  reveal: [
    { freq: 523, dur: 0.18, type: 'sine', gain: 0.12 },
    { freq: 659, dur: 0.18, type: 'sine', gain: 0.12, delay: 0.12 },
    { freq: 784, dur: 0.35, type: 'sine', gain: 0.12, delay: 0.24 },
  ],
  correct: [
    { freq: 660, dur: 0.12, type: 'triangle', gain: 0.12 },
    { freq: 990, dur: 0.25, type: 'triangle', gain: 0.12, delay: 0.1 },
  ],
  wrong: [
    { freq: 200, to: 120, dur: 0.3, type: 'square', gain: 0.06 },
    { freq: 150, to: 90, dur: 0.3, type: 'square', gain: 0.06, delay: 0.15 },
  ],
  pickup: [
    { freq: 880, to: 1320, dur: 0.15, type: 'sine', gain: 0.1 },
  ],
  hurt: [{ freq: 300, to: 60, dur: 0.4, type: 'sawtooth', gain: 0.1 }],
  win: [
    { freq: 523, dur: 0.15, type: 'triangle', gain: 0.12 },
    { freq: 659, dur: 0.15, type: 'triangle', gain: 0.12, delay: 0.13 },
    { freq: 784, dur: 0.15, type: 'triangle', gain: 0.12, delay: 0.26 },
    { freq: 1046, dur: 0.5, type: 'triangle', gain: 0.12, delay: 0.39 },
  ],
  click: [{ freq: 600, dur: 0.04, type: 'square', gain: 0.04 }],
  toggle: [{ freq: 1200, to: 900, dur: 0.05, type: 'square', gain: 0.04 }],
  shadow: [{ freq: 70, to: 50, dur: 0.6, type: 'sine', gain: 0.12 }],
};

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  enabled = true;

  /** Must be called from a user gesture before sounds can play. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(this.ctx.destination);
  }

  play(name: SoundName): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    for (const tone of SOUNDS[name]) this.tone(tone, now);
  }

  private tone(t: Tone, now: number): void {
    const ctx = this.ctx!;
    const start = now + (t.delay ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = t.type ?? 'sine';
    osc.frequency.setValueAtTime(t.freq, start);
    if (t.to) osc.frequency.exponentialRampToValueAtTime(t.to, start + t.dur);
    const peak = t.gain ?? 0.1;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + Math.min(0.02, t.dur / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + t.dur);
    osc.connect(gain);
    gain.connect(this.master!);
    osc.start(start);
    osc.stop(start + t.dur + 0.05);
  }
}
