import { Howler } from 'howler';

/** setTargetAtTime that ignores NaN/Infinity (a bad speed or distance would otherwise throw every frame) */
/** a finite number or the fallback */
const fin = (v: number, d = 0) => (Number.isFinite(v) ? v : d);
function safeTarget(p: AudioParam, v: number, t: number, k: number) { if (Number.isFinite(v) && Number.isFinite(t)) p.setTargetAtTime(v, t, k); }

/*
 * City soundscape, synthesised with the Web Audio API (no audio files to download).
 *  - distant traffic rumble (filtered noise with slow swells), quieter at night
 *  - birdsong by day, crickets at night
 *  - rain hiss + drips when it rains
 *  - pigeon wing-flutter when the flock takes off, a soft thump when the cat lands
 *  - a temple bell now and then
 * Browsers only allow audio after a user gesture, so start() is called on the first key/tap.
 */

import type { TimeOfDay } from './atmos';

export class CitySound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private traffic!: GainNode;
  private rainGain!: GainNode;
  private noise!: AudioBuffer;
  private nextBird = 0;
  private nextCricket = 0;
  private nextBell = 20;
  private nextDrip = 0;
  private swellAt = 0;
  muted = false;
  private engOsc: OscillatorNode | null = null;
  private engAm: OscillatorNode | null = null;
  private engGain!: GainNode;
  private engPan: StereoPannerNode | null = null;
  private engFilter!: BiquadFilterNode;

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    // howler.js owns the AudioContext: it unlocks audio on iPhone/Android after the first touch and gives one global
    // mute. Our synthesised sounds play through Howler's master gain (autoSuspend off: we play no Howl files).
    Howler.autoSuspend = false;
    Howler.volume(Howler.volume()); // creates Howler.ctx + Howler.masterGain
    let ctx = Howler.ctx as AudioContext | null;
    let out: AudioNode | null = Howler.masterGain ?? null;
    if (!ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      ctx = new Ctx();
      out = ctx.destination;
    }
    if (ctx.state === 'suspended') void ctx.resume();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.connect(out ?? ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(comp);
    // 2 s of white noise, looped by every noise source
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // traffic: brownish low rumble
    const tSrc = this.loopNoise();
    const lp1 = ctx.createBiquadFilter(); lp1.type = 'lowpass'; lp1.frequency.value = 260;
    const lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 520;
    this.traffic = ctx.createGain(); this.traffic.gain.value = 0;
    tSrc.connect(lp1).connect(lp2).connect(this.traffic).connect(this.master);

    // rain hiss
    const rSrc = this.loopNoise();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6500;
    this.rainGain = ctx.createGain(); this.rainGain.gain.value = 0;
    rSrc.connect(hp).connect(lp).connect(this.rainGain).connect(this.master);

    // nearest engine: sawtooth through a low-pass, with a rattle (AM) for two-strokes
    this.engOsc = ctx.createOscillator(); this.engOsc.type = 'sawtooth'; this.engOsc.frequency.value = 45;
    this.engAm = ctx.createOscillator(); this.engAm.frequency.value = 0;
    const amG = ctx.createGain(); amG.gain.value = 0.35;
    const eo = ctx.createGain(); eo.gain.value = 0.65;
    this.engAm.connect(amG).connect(eo.gain);
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 700;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    this.engPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (this.engPan) this.engOsc.connect(eo).connect(this.engFilter).connect(this.engGain).connect(this.engPan).connect(this.master);
    else this.engOsc.connect(eo).connect(this.engFilter).connect(this.engGain).connect(this.master);
    this.engOsc.start(); this.engAm.start();
  }

  /** the closest vehicle: tuk-tuks buzz, scooters whine, trucks and cars rumble */
  setEngine(v: { kind: string; dist: number; speed: number; pan?: number } | null) {
    if (!this.ctx || !this.engOsc || !this.engAm) return;
    const t = this.ctx.currentTime;
    if (!v) { safeTarget(this.engGain.gain, 0, t, 0.3); return; }
    const base = v.kind === 'tuktuk' ? 52 : v.kind === 'scooter' ? 95 : v.kind === 'songthaew' ? 36 : 42;
    safeTarget(this.engOsc.frequency, base + v.speed * (v.kind === 'scooter' ? 9 : 5), t, 0.2);
    safeTarget(this.engAm.frequency, v.kind === 'tuktuk' ? 21 : v.kind === 'scooter' ? 30 : 0, t, 0.2);
    safeTarget(this.engFilter.frequency, v.kind === 'scooter' ? 1400 : 700, t, 0.2);
    const vol = 0.13 / (1 + v.dist / 5) * (0.5 + Math.min(1, v.speed / 6) * 0.5);
    safeTarget(this.engGain.gain, v.dist < 60 ? vol : 0, t, 0.25);
    if (this.engPan && v.pan !== undefined) safeTarget(this.engPan.pan, Math.max(-0.9, Math.min(0.9, v.pan)), t, 0.1);
  }

  horn(kind: string, dist: number, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const [f1, f2] = kind === 'tuktuk' || kind === 'scooter' ? [620, 740] : [410, 520];
    const g = ctx.createGain();
    const vol = 0.09 / (1 + dist / 10);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.setValueAtTime(vol, t + 0.32); g.gain.linearRampToValueAtTime(0, t + 0.4);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
    for (const fr of [f1, f2]) { const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = fin(fr, 440); o.connect(f); o.start(t); o.stop(t + 0.42); }
    const pn = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pn) { pn.pan.value = fin(Math.max(-0.9, Math.min(0.9, pan))); f.connect(g).connect(pn).connect(this.master); } else f.connect(g).connect(this.master);
  }

  /** a dog's bark: two quick rough barks, panned to where the dog is */
  bark(dist: number, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const vol = 0.16 / (1 + dist / 6);
    const pn = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const out = ctx.createGain(); out.gain.value = 1;
    if (pn) { pn.pan.value = fin(Math.max(-0.9, Math.min(0.9, pan))); out.connect(pn).connect(this.master); } else out.connect(this.master);
    for (const dt of [0, 0.22]) {
      const t = t0 + dt;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(230, t + 0.12);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 1.5;
      const nz = this.loopNoise();
      const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1500; nf.Q.value = 0.8;
      const g = ctx.createGain();
      this.env(g, t, vol, 0.008, 0.13);
      const gn = ctx.createGain();
      this.env(gn, t, vol * 0.5, 0.004, 0.09);
      o.connect(bp).connect(g).connect(out);
      nz.connect(nf).connect(gn).connect(out);
      o.start(t); o.stop(t + 0.2); nz.stop(t + 0.2);
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    Howler.mute(m);
    if (this.ctx) safeTarget(this.master.gain, m ? 0 : 0.9, this.ctx.currentTime, 0.1);
  }

  private loopNoise() {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.loopStart = Math.random();
    s.start(0, Math.random() * 1.9);
    return s;
  }

  /** short envelope helper */
  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private chirp(t: number) {
    const ctx = this.ctx!;
    const notes = 2 + Math.floor(Math.random() * 4);
    const base = 2400 + Math.random() * 1800;
    const pan = ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(this.master);
    for (let k = 0; k < notes; k++) {
      const o = ctx.createOscillator(); o.type = 'sine';
      const g = ctx.createGain();
      const t0 = t + k * (0.09 + Math.random() * 0.05);
      o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.25), t0);
      o.frequency.exponentialRampToValueAtTime(base * (1.25 + Math.random() * 0.3), t0 + 0.07);
      this.env(g, t0, 0.035, 0.01, 0.08);
      o.connect(g).connect(pan);
      o.start(t0); o.stop(t0 + 0.12);
    }
  }

  private cricket(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 4700 + Math.random() * 300;
    const am = ctx.createOscillator(); am.frequency.value = 32;
    const amG = ctx.createGain(); amG.gain.value = 0.5;
    const g = ctx.createGain(); g.gain.value = 0;
    const out = ctx.createGain();
    am.connect(amG).connect(out.gain);
    out.gain.value = 0.5;
    this.env(g, t, 0.018, 0.02, 0.35);
    const pan = ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8;
    o.connect(out).connect(g).connect(pan).connect(this.master);
    o.start(t); am.start(t); o.stop(t + 0.4); am.stop(t + 0.4);
  }

  private bell(t: number) {
    const ctx = this.ctx!;
    const f = 196;
    for (const [mul, amp] of [[1, 0.05], [2.76, 0.025], [5.4, 0.014], [8.93, 0.008]]) {
      const o = ctx.createOscillator(); o.frequency.value = fin(f * mul, 440);
      const g = ctx.createGain();
      this.env(g, t, amp, 0.005, 5 / Math.sqrt(mul));
      o.connect(g).connect(this.master);
      o.start(t); o.stop(t + 6);
    }
  }

  private drip(t: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(900 + Math.random() * 900, t);
    o.frequency.exponentialRampToValueAtTime(300, t + 0.05);
    const g = ctx.createGain();
    this.env(g, t, 0.02, 0.002, 0.06);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.08);
  }

  /** wing-flutter burst when pigeons take off */
  flutter(count: number) {
    if (!this.ctx || count <= 0) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this.loopNoise();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 1.2;
    const am = ctx.createOscillator(); am.frequency.value = 17;
    const amG = ctx.createGain(); amG.gain.value = 0.5;
    const out = ctx.createGain(); out.gain.value = 0.5;
    am.connect(amG).connect(out.gain);
    const g = ctx.createGain();
    this.env(g, t, Math.min(0.25, 0.06 + count * 0.02), 0.03, 0.9);
    src.connect(bp).connect(out).connect(g).connect(this.master);
    am.start(t); am.stop(t + 1); src.stop(t + 1);
  }

  /** soft thump when the cat lands */
  thump(strength = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(55, t + 0.12);
    const g = ctx.createGain();
    this.env(g, t, 0.12 * strength, 0.005, 0.14);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.2);
  }

  /** a big Lanna drum (กลองสะบัดชัย): deep boom + skin slap */
  drum(strength = 1, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = ctx.createStereoPanner(); out.pan.value = fin(pan); out.connect(this.master);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.35);
    const g = ctx.createGain(); this.env(g, t, 0.5 * strength, 0.004, 0.6);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.7);
    const n = ctx.createBufferSource(); const buf = ctx.createBuffer(1, ctx.sampleRate * 0.12, ctx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
    n.buffer = buf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.8;
    const g2 = ctx.createGain(); g2.gain.value = fin(0.25 * strength);
    n.connect(bp).connect(g2).connect(out); n.start(t);
  }

  /** a rattan takraw ball being kicked: short hollow knock */
  kick(strength = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.06);
    const g = ctx.createGain(); this.env(g, t, 0.16 * Math.min(1.5, strength), 0.002, 0.08);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.12);
  }

  /** market murmur: many voices far and near (filtered noise with a slow, uneven swell) */
  private murmur: GainNode | null = null;
  setCrowd(level: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (!this.murmur) {
      const src = this.loopNoise();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.9;
      const bp2 = ctx.createBiquadFilter(); bp2.type = 'peaking'; bp2.frequency.value = 1400; bp2.gain.value = 5; bp2.Q.value = 2;
      const am = ctx.createOscillator(); am.frequency.value = 3.3;
      const amG = ctx.createGain(); amG.gain.value = 0.25;
      const out = ctx.createGain(); out.gain.value = 0.75;
      am.connect(amG).connect(out.gain);
      this.murmur = ctx.createGain(); this.murmur.gain.value = 0;
      src.connect(bp).connect(bp2).connect(out).connect(this.murmur).connect(this.master);
      am.start();
    }
    safeTarget(this.murmur.gain, Math.min(1, level) * 0.2, ctx.currentTime, 0.6);
  }

  /** pedestrian-crossing beep (one short pip; call it in a rhythm while the green figure shows) */
  crossingBeep(vol: number, pan = 0) {
    if (!this.ctx || vol <= 0.001) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 2400;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 4;
    const g = ctx.createGain();
    this.env(g, t, 0.05 * vol, 0.003, 0.05);
    const pn = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pn) { pn.pan.value = fin(Math.max(-0.9, Math.min(0.9, pan))); o.connect(f).connect(g).connect(pn).connect(this.master); } else o.connect(f).connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.08);
  }

  /** breeze in the trees and between the buildings: low rushing noise with slow gusts */
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  setWind(k: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (!this.windGain) {
      const src = this.loopNoise();
      this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'lowpass'; this.windFilter.frequency.value = 500; this.windFilter.Q.value = 0.7;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
      const lfoG = ctx.createGain(); lfoG.gain.value = 260;
      lfo.connect(lfoG).connect(this.windFilter.frequency);
      this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
      src.connect(this.windFilter).connect(this.windGain).connect(this.master);
      lfo.start();
    }
    safeTarget(this.windGain.gain, Math.min(1, k) * 0.07, ctx.currentTime, 1.2);
  }

  /** coins on the counter */
  coin() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const [dt, f] of [[0, 1760], [0.07, 2350]]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = fin(f, 440);
      const g = ctx.createGain();
      this.env(g, t + dt, 0.07, 0.002, 0.25);
      o.connect(g).connect(this.master);
      o.start(t + dt); o.stop(t + dt + 0.3);
    }
  }

  /** rubber stamp on paper */
  stamp() {
    if (!this.ctx) return;
    this.thump(1.6);
    const ctx = this.ctx, t = ctx.currentTime;
    const src = this.loopNoise();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const g = ctx.createGain();
    this.env(g, t + 0.01, 0.08, 0.002, 0.08);
    src.connect(hp).connect(g).connect(this.master);
    src.stop(t + 0.15);
  }

  /** short pentatonic fanfare when the stamp card is full */
  fanfare() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [523, 587, 659, 784, 880, 1047].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = fin(f, 440);
      const g = ctx.createGain();
      this.env(g, t + i * 0.11, 0.08, 0.004, i === 5 ? 0.9 : 0.3);
      o.connect(g).connect(this.master);
      o.start(t + i * 0.11); o.stop(t + i * 0.11 + 1);
    });
  }

  update(time: TimeOfDay, rain: number) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const base = time === 'night' ? 0.05 : time === 'sunset' ? 0.13 : 0.16;
    if (t > this.swellAt) {
      // a car or songthaew passing somewhere: slow swell of the rumble
      this.swellAt = t + 2 + Math.random() * 4;
      safeTarget(this.traffic.gain, base * (0.7 + Math.random() * 0.8), t, 1.2);
    }
    safeTarget(this.rainGain.gain, rain * 0.32, t, 0.5);
    if (rain > 0.3 && t > this.nextDrip) { this.nextDrip = t + 0.05 + Math.random() * 0.25; this.drip(t); }
    if (time !== 'night' && rain < 0.3 && t > this.nextBird) {
      this.nextBird = t + (time === 'day' ? 0.8 : 2) + Math.random() * 3;
      this.chirp(t);
    }
    if (time === 'night' && t > this.nextCricket) { this.nextCricket = t + 0.5 + Math.random() * 0.6; this.cricket(t); }
    if (t > this.nextBell) { this.nextBell = t + 45 + Math.random() * 75; this.bell(t); }
  }
}
