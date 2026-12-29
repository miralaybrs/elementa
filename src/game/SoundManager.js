const MUTE_STORAGE_KEY = 'elementa_muted_v1';

export class SoundManager {
  constructor() {
    this.ctx = null;
    this.noiseBuffer = null;
    this.muted = this.#loadMuted();
  }

  #loadMuted() {
    try {
      return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  #saveMuted(value) {
    try {
      window.localStorage.setItem(MUTE_STORAGE_KEY, value ? '1' : '0');
    } catch {
      // Ignore storage failures
    }
  }

  isMuted() {
    return this.muted;
  }

  toggleMute() {
    this.muted = !this.muted;
    this.#saveMuted(this.muted);
    return this.muted;
  }

  #ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 0.6);
      this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return this.ctx;
  }

  playMove() {
    const ctx = this.#ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(165, now + 0.032);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  playRotate() {
    const ctx = this.#ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(540, now + 0.05);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }

  /**
   * Metallic impact sound scaled by block weight (1.0 Aluminum -> 2.6 Heavy Iron).
   */
  playMetalDrop(weight = 1.6, hard = false) {
    const ctx = this.#ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Heavy low thud
    const low = ctx.createOscillator();
    const lowGain = ctx.createGain();
    low.type = 'triangle';
    const baseFreq = weight >= 2.2 ? 95 : weight >= 1.4 ? 135 : 185;
    low.frequency.setValueAtTime(baseFreq, now);
    low.frequency.exponentialRampToValueAtTime(baseFreq * 0.42, now + (hard ? 0.14 : 0.09));
    lowGain.gain.setValueAtTime(hard ? 0.19 : 0.11, now);
    lowGain.gain.exponentialRampToValueAtTime(0.001, now + (hard ? 0.15 : 0.1));
    low.connect(lowGain).connect(ctx.destination);
    low.start(now);
    low.stop(now + 0.16);

    // Metallic ring overtone
    const ring = ctx.createOscillator();
    const ringGain = ctx.createGain();
    ring.type = 'sine';
    ring.frequency.setValueAtTime(weight >= 2.2 ? 420 : weight >= 1.4 ? 640 : 880, now);
    ringGain.gain.setValueAtTime(hard ? 0.075 : 0.04, now);
    ringGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    ring.connect(ringGain).connect(ctx.destination);
    ring.start(now);
    ring.stop(now + 0.12);
  }

  playValveVent(lineCount = 1) {
    const ctx = this.#ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Hydraulic pressurized steam hiss
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2200, now);
      filter.frequency.exponentialRampToValueAtTime(900, now + 0.34);
      filter.Q.value = 1.2;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);

      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.38);
    }

    // Valve latch chime
    const notes = lineCount >= 2 ? [1, 1.25, 1.5, 2] : [1, 1.25, 1.5];
    const base = 392 * Math.pow(1.1, Math.min(3, lineCount - 1));
    notes.forEach((ratio, idx) => {
      const start = now + idx * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(base * ratio, start);
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.22);
    });
  }

  playAlarm() {
    const ctx = this.#ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const start = now + i * 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(520, start);
      osc.frequency.linearRampToValueAtTime(680, start + 0.1);
      gain.gain.setValueAtTime(0.055, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.11);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.12);
    }
  }

  playWarningTick() {
    const ctx = this.#ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(580, now + 0.07);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playWaterRise() {
    const ctx = this.#ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(90, now);
    osc.frequency.exponentialRampToValueAtTime(195, now + 0.18);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  playPumpActivate() {
    const ctx = this.#ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [440, 659.25, 880, 1174.66];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  playLevelClear() {
    const ctx = this.#ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Heavy floor-lock hydraulic slam
    this.playMetalDrop(2.6, true);

    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      const start = now + 0.08 + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.13, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.34);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
  }

  playGameOver() {
    const ctx = this.#ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [310, 255, 190];
    freqs.forEach((freq, idx) => {
      const start = now + idx * 0.12;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.06, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.27);
    });
  }
}
