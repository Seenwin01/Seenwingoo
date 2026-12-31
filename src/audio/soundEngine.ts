// Procedural Web Audio API sound synthesizer with mobile/iOS auto-unlock & interruption recovery

class ChessSoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private listenersAttached = false;

  constructor() {
    this.attachUnlockListeners();
  }

  private getAudioCtor(): typeof AudioContext | null {
    if (typeof window === 'undefined') return null;
    return (
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
      null
    );
  }

  private attachUnlockListeners() {
    if (this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = true;

    const unlockHandler = () => {
      if (this.muted) return;
      this.unlock();
    };

    window.addEventListener('pointerdown', unlockHandler, { passive: true, capture: true });
    window.addEventListener('touchstart', unlockHandler, { passive: true, capture: true });
    window.addEventListener('keydown', unlockHandler, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !this.muted) {
        this.unlock();
      }
    });
  }

  public unlock() {
    if (this.muted) return;
    const ctx = this.getOrCreateContext();
    if (!ctx) return;
    if (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted') {
      void ctx.resume().catch(() => {
        // Ignore browser autoplay rejection until next gesture
      });
    }
  }

  private getOrCreateContext(): AudioContext | null {
    const AudioCtx = this.getAudioCtor();
    if (!AudioCtx) return null;
    try {
      if (!this.ctx || this.ctx.state === 'closed') {
        this.ctx = new AudioCtx();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private withRunningContext(fn: (ctx: AudioContext) => void) {
    if (this.muted) return;
    const ctx = this.getOrCreateContext();
    if (!ctx) return;

    const runSafe = () => {
      try {
        if (this.muted || ctx.state !== 'running') return;
        fn(ctx);
      } catch {
        // Ignore audio scheduling errors on restricted devices
      }
    };

    if (ctx.state === 'running') {
      runSafe();
      return;
    }

    if (ctx.state === 'suspended' || (ctx.state as string) === 'interrupted') {
      ctx
        .resume()
        .then(runSafe)
        .catch(() => {
          // Will unlock on the next user gesture
        });
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (!muted) {
      this.unlock();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playSelect() {
    this.withRunningContext((ctx) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.045);

      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    });
  }

  private scheduleMoveSound(ctx: AudioContext, delaySeconds = 0) {
    const now = ctx.currentTime + delaySeconds;

    // 1. Warm wooden body thud
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.085);

    oscGain.gain.setValueAtTime(0.24, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);

    // 2. Crisp wood-on-wood transient click
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * 0.03));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150, now);
    filter.Q.setValueAtTime(2.2, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.22, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
  }

  public playMove(delaySeconds = 0) {
    this.withRunningContext((ctx) => {
      this.scheduleMoveSound(ctx, delaySeconds);
    });
  }

  public playCapture() {
    this.withRunningContext((ctx) => {
      const now = ctx.currentTime;
      // Immediate crisp lift tap
      const tapOsc = ctx.createOscillator();
      const tapGain = ctx.createGain();
      tapOsc.type = 'triangle';
      tapOsc.frequency.setValueAtTime(520, now);
      tapOsc.frequency.exponentialRampToValueAtTime(280, now + 0.045);
      tapGain.gain.setValueAtTime(0.06, now);
      tapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      tapOsc.connect(tapGain);
      tapGain.connect(ctx.destination);
      tapOsc.start(now);
      tapOsc.stop(now + 0.055);

      // Heavy impact strike synced with landing (~175ms)
      const impactTime = now + 0.175;
      this.scheduleMoveSound(ctx, 0.175);

      // Sub-bass impact punch
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(145, impactTime);
      subOsc.frequency.exponentialRampToValueAtTime(42, impactTime + 0.16);
      subGain.gain.setValueAtTime(0.32, impactTime);
      subGain.gain.exponentialRampToValueAtTime(0.001, impactTime + 0.18);
      subOsc.connect(subGain);
      subGain.connect(ctx.destination);
      subOsc.start(impactTime);
      subOsc.stop(impactTime + 0.19);

      // Bright resonant shimmer for dramatic capture cue
      const chime = ctx.createOscillator();
      const chimeGain = ctx.createGain();
      chime.type = 'triangle';
      chime.frequency.setValueAtTime(660, impactTime);
      chime.frequency.exponentialRampToValueAtTime(330, impactTime + 0.22);
      chimeGain.gain.setValueAtTime(0.11, impactTime);
      chimeGain.gain.exponentialRampToValueAtTime(0.001, impactTime + 0.24);
      chime.connect(chimeGain);
      chimeGain.connect(ctx.destination);
      chime.start(impactTime);
      chime.stop(impactTime + 0.25);
    });
  }

  public playCastle() {
    this.withRunningContext((ctx) => {
      this.scheduleMoveSound(ctx, 0);
      this.scheduleMoveSound(ctx, 0.11);
    });
  }

  public playFlip() {
    this.withRunningContext((ctx) => {
      this.scheduleMoveSound(ctx, 0);
      const now = ctx.currentTime + 0.08;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(580, now + 0.12);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.16);
    });
  }

  public playCheck() {
    this.withRunningContext((ctx) => {
      const now = ctx.currentTime;
      const freqs = [587.33, 880]; // D5 + A5 crisp alert interval
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + idx * 0.04);

        gain.gain.setValueAtTime(0.001, now + idx * 0.04);
        gain.gain.linearRampToValueAtTime(0.11, now + idx * 0.04 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.04 + 0.36);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.04);
        osc.stop(now + idx * 0.04 + 0.38);
      });
    });
  }

  public playCheckmate(isVictory: boolean) {
    this.withRunningContext((ctx) => {
      const now = ctx.currentTime;
      const notes = isVictory ? [261.63, 329.63, 392.0, 523.25] : [220, 261.63, 311.13, 440];
      notes.forEach((freq, i) => {
        const t = now + i * 0.09;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.12, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.75);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.8);
      });
    });
  }

  public playIllegal() {
    this.withRunningContext((ctx) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.1);

      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    });
  }

  public playFootstep() {
    this.withRunningContext((ctx) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const pitch = 92 + Math.random() * 26;
      osc.frequency.setValueAtTime(pitch, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.055);
      gain.gain.setValueAtTime(0.028, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    });
  }
}

export const soundEngine = new ChessSoundEngine();
