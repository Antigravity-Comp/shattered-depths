/**
 * 100% Procedural WebAudio Synthesizer & Retro Dungeon Soundtrack.
 * Zero external audio files = zero network 404s and instant playback.
 */

export class ProceduralAudio {
  constructor() {
    this.ctx = null;
    this.sfxEnabled = true;
    this.musicEnabled = false;
    this.musicTimer = null;
    this.stepIndex = 0;
    this.isBossIntensity = false;
  }

  ensureContext() {
    if (!this.sfxEnabled && !this.musicEnabled) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, endFreq, duration, type = 'square', gainPeak = 0.12, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freq), t0);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  noise(duration = 0.18, gainPeak = 0.14, cutoff = 900) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const sampleCount = Math.max(256, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 0x12345678;
    for (let i = 0; i < sampleCount; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, ctx.currentTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  play(sound) {
    if (!this.sfxEnabled) return;
    switch (sound) {
      case 'step':
        this.tone(110, 75, 0.045, 'triangle', 0.045);
        break;
      case 'slash':
        this.noise(0.08, 0.11, 1800);
        this.tone(280, 120, 0.09, 'sawtooth', 0.09);
        break;
      case 'crit':
        this.noise(0.12, 0.16, 2400);
        this.tone(520, 190, 0.14, 'sawtooth', 0.14);
        this.tone(780, 980, 0.11, 'square', 0.10, 0.03);
        break;
      case 'hurt':
        this.noise(0.11, 0.15, 700);
        this.tone(165, 72, 0.16, 'sawtooth', 0.14);
        break;
      case 'kill':
        this.tone(330, 520, 0.09, 'square', 0.10);
        this.tone(520, 660, 0.11, 'triangle', 0.10, 0.06);
        break;
      case 'boss_kill':
        [261.6, 329.6, 392.0, 523.2, 659.2].forEach((f, idx) => {
          this.tone(f, f * 1.02, 0.18, 'square', 0.12, idx * 0.07);
        });
        this.noise(0.35, 0.18, 950);
        break;
      case 'dash':
        this.noise(0.09, 0.09, 2800);
        this.tone(240, 620, 0.10, 'triangle', 0.09);
        break;
      case 'skill':
        this.tone(220, 580, 0.16, 'sawtooth', 0.12);
        this.tone(440, 880, 0.14, 'triangle', 0.10, 0.04);
        break;
      case 'explosion':
        this.noise(0.32, 0.24, 520);
        this.tone(120, 38, 0.28, 'sawtooth', 0.16);
        break;
      case 'coin':
        this.tone(987.7, 1318.5, 0.11, 'sine', 0.09);
        break;
      case 'key':
      case 'unlock':
        this.tone(659.2, 880, 0.09, 'triangle', 0.11);
        this.tone(880, 1174.6, 0.14, 'triangle', 0.11, 0.07);
        break;
      case 'potion':
      case 'pickup':
        this.tone(392, 587.3, 0.11, 'sine', 0.10);
        this.tone(587.3, 784, 0.12, 'sine', 0.09, 0.06);
        break;
      case 'shrine':
      case 'levelup':
        [392, 493.9, 587.3, 784].forEach((f, i) => {
          this.tone(f, f, 0.14, 'triangle', 0.11, i * 0.055);
        });
        break;
      case 'stairs':
        this.tone(440, 220, 0.22, 'triangle', 0.11);
        break;
      case 'victory':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
          this.tone(f, f, 0.22, 'square', 0.12, i * 0.09);
        });
        break;
      case 'gameover':
        [293.6, 261.6, 220.0, 146.8].forEach((f, i) => {
          this.tone(f, f * 0.96, 0.24, 'sawtooth', 0.11, i * 0.12);
        });
        break;
      default:
        break;
    }
  }

  toggleSfx() {
    this.sfxEnabled = !this.sfxEnabled;
    return this.sfxEnabled;
  }

  toggleMusic() {
    this.musicEnabled = !this.musicEnabled;
    if (this.musicEnabled) {
      this.startMusicLoop();
    } else {
      this.stopMusicLoop();
    }
    return this.musicEnabled;
  }

  setBossIntensity(active) {
    this.isBossIntensity = Boolean(active);
  }

  startMusicLoop() {
    this.stopMusicLoop();
    this.ensureContext();
    // Minor dark-synth dungeon arpeggio (D minor / Phrygian)
    const normalNotes = [146.83, 174.61, 220.0, 261.63, 220.0, 174.61, 164.81, 130.81];
    const bossNotes = [146.83, 155.56, 220.0, 207.65, 293.66, 220.0, 155.56, 130.81];

    this.musicTimer = setInterval(() => {
      if (!this.musicEnabled) return;
      const notes = this.isBossIntensity ? bossNotes : normalNotes;
      const n = notes[this.stepIndex % notes.length];
      this.tone(n, n, 0.19, this.isBossIntensity ? 'sawtooth' : 'triangle', 0.038);
      if (this.stepIndex % 4 === 0) {
        this.tone(n * 0.5, n * 0.5, 0.34, 'sine', 0.055);
      }
      this.stepIndex++;
    }, 230);
  }

  stopMusicLoop() {
    if (this.musicTimer) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}
