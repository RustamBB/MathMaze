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
  | 'shadow'
  | 'ignite'
  | 'crackle'
  | 'splash'
  | 'drip'
  | 'stairs';

interface Tone {
  freq: number;
  to?: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
  delay?: number;
  /** Filtered white noise instead of a tone; `freq` is the band centre. */
  noise?: boolean;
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
  ignite: [
    { freq: 900, dur: 0.12, noise: true, gain: 0.25 },
    { freq: 500, dur: 0.6, noise: true, gain: 0.18, delay: 0.06 },
    { freq: 120, to: 220, dur: 0.5, type: 'triangle', gain: 0.05, delay: 0.05 },
  ],
  crackle: [{ freq: 2600, dur: 0.03, noise: true, gain: 0.07 }],
  splash: [
    { freq: 1400, dur: 0.12, noise: true, gain: 0.16 },
    { freq: 700, dur: 0.28, noise: true, gain: 0.1, delay: 0.03 },
    { freq: 420, to: 260, dur: 0.12, type: 'sine', gain: 0.05 },
  ],
  drip: [
    { freq: 1900, to: 800, dur: 0.07, type: 'sine', gain: 0.05 },
    { freq: 1500, to: 900, dur: 0.05, type: 'sine', gain: 0.015, delay: 0.32 },
  ],
  // Four quick footfalls on stone steps, then a low hollow echo.
  stairs: [
    { freq: 110, to: 70, dur: 0.06, type: 'triangle', gain: 0.1 },
    { freq: 600, dur: 0.04, noise: true, gain: 0.06 },
    { freq: 120, to: 75, dur: 0.06, type: 'triangle', gain: 0.1, delay: 0.13 },
    { freq: 650, dur: 0.04, noise: true, gain: 0.06, delay: 0.13 },
    { freq: 130, to: 80, dur: 0.06, type: 'triangle', gain: 0.1, delay: 0.26 },
    { freq: 700, dur: 0.04, noise: true, gain: 0.06, delay: 0.26 },
    { freq: 140, to: 85, dur: 0.06, type: 'triangle', gain: 0.1, delay: 0.39 },
    { freq: 55, to: 45, dur: 0.9, type: 'sine', gain: 0.08, delay: 0.42 },
  ],
};

/** A minor pentatonic, two octaves: calm but a little uneasy. */
const BELL_NOTES = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33];

interface MusicGraph {
  out: GainNode;
  sources: OscillatorNode[];
  bellBus: GainNode;
  timer: number;
}

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: MusicGraph | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  enabled = true;
  musicEnabled = true;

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
    if (this.musicEnabled) this.startMusic();
  }

  setMusic(on: boolean): void {
    this.musicEnabled = on;
    if (on) this.startMusic();
    else this.stopMusic();
  }

  /** Slow evolving drone with sparse echoing bell notes, all synthesized. */
  startMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.music || !this.musicEnabled) return;
    const now = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, now);
    out.gain.exponentialRampToValueAtTime(0.5, now + 4);
    out.connect(this.master);

    // Drone: detuned low voices through a slowly sweeping low-pass filter.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 3;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 220;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.05;
    filter.connect(droneGain);
    droneGain.connect(out);
    const sources: OscillatorNode[] = [lfo];
    for (const [freq, type] of [
      [55, 'sawtooth'],
      [55.4, 'sawtooth'],
      [82.4, 'triangle'],
      [110.2, 'triangle'],
    ] as [number, OscillatorType][]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.connect(filter);
      sources.push(osc);
    }

    // Bells go through a feedback delay for a cavernous echo.
    const bellBus = ctx.createGain();
    bellBus.gain.value = 0.6;
    const delay = ctx.createDelay(2);
    delay.delayTime.value = 0.42;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.42;
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    bellBus.connect(out);
    bellBus.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(out);

    for (const src of sources) src.start(now);
    const timer = window.setInterval(() => {
      if (Math.random() < 0.55) this.bell(BELL_NOTES[Math.floor(Math.random() * BELL_NOTES.length)]);
    }, 2300);
    this.music = { out, sources, bellBus, timer };
  }

  stopMusic(): void {
    const ctx = this.ctx;
    const m = this.music;
    if (!ctx || !m) return;
    this.music = null;
    window.clearInterval(m.timer);
    const now = ctx.currentTime;
    m.out.gain.cancelScheduledValues(now);
    m.out.gain.setValueAtTime(Math.max(0.0001, m.out.gain.value), now);
    m.out.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
    for (const src of m.sources) src.stop(now + 1.3);
    window.setTimeout(() => m.out.disconnect(), 1500);
  }

  private bell(freq: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.music) return;
    const now = ctx.currentTime;
    for (const [mult, level] of [
      [1, 0.05],
      [2.01, 0.015],
    ]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq * mult;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(level, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 3);
      osc.connect(g);
      g.connect(this.music.bellBus);
      osc.start(now);
      osc.stop(now + 3.1);
    }
  }

  play(name: SoundName): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    for (const tone of SOUNDS[name]) this.tone(tone, now);
  }

  private noiseSource(): AudioBufferSourceNode {
    const ctx = this.ctx!;
    if (!this.noiseBuffer) {
      this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    return src;
  }

  private tone(t: Tone, now: number): void {
    const ctx = this.ctx!;
    const start = now + (t.delay ?? 0);
    if (t.noise) {
      const src = this.noiseSource();
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = t.freq;
      band.Q.value = 0.8;
      const g = ctx.createGain();
      const peak = t.gain ?? 0.1;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(peak, start + Math.min(0.01, t.dur / 4));
      g.gain.exponentialRampToValueAtTime(0.0001, start + t.dur);
      src.connect(band);
      band.connect(g);
      g.connect(this.master!);
      src.start(start, Math.random() * 0.5);
      src.stop(start + t.dur + 0.05);
      return;
    }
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
