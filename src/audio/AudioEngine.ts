import * as THREE from 'three';

type Shot = 'tankgun' | 'auto' | 'gau8' | 'vulcan' | 'navalgun' | 'mg' | 'missile' | 'bomb' | 'ciws';
const SPEED_OF_SOUND = 343;

/**
 * 100 % procedural Web Audio combat sound: cannon/autocannon/rotary guns, missiles, explosions with
 * distance delay, impacts, ricochets, engine synths per vehicle class (turbine, diesel, jet/afterburner,
 * rotor slap, ship turbines), RWR / seeker tones, voice alerts and an adaptive tactical music bed.
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private musicGain!: GainNode;
  private noise!: AudioBuffer;
  private brown!: AudioBuffer;
  private listener = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private engine: { kind: string; nodes: AudioNode[]; gain: GainNode; set: (throttle: number, ab: boolean, speed: number) => void } | null = null;
  private loops = new Map<number, { g: GainNode; src: AudioScheduledSourceNode[]; last: number }>();
  private tone: { osc: OscillatorNode; g: GainNode; lfo: OscillatorNode; lg: GainNode } | null = null;
  volumes = { master: 0.8, sfx: 1, music: 0.5, muted: false };
  private lastVoice = new Map<string, number>();
  private music: { nodes: AudioScheduledSourceNode[]; g: GainNode; intensity: number; timer: number } | null = null;

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.25;
    this.master = ctx.createGain();
    this.sfx = ctx.createGain();
    this.musicGain = ctx.createGain();
    this.sfx.connect(this.master);
    this.musicGain.connect(this.master);
    this.master.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, len, ctx.sampleRate);
    const n = this.noise.getChannelData(0), b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { n[i] = Math.random() * 2 - 1; last = (last + 0.02 * n[i]) / 1.02; b[i] = last * 3.5; }
    this.applyVolumes();
  }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.muted ? 0 : this.volumes.master, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
    this.musicGain.gain.setTargetAtTime(this.volumes.music * 0.35, t, 0.05);
  }

  applySettings(s: { master: number; sfx: number; music: number; muted: boolean }) {
    this.volumes = { master: s.master, sfx: s.sfx, music: s.music, muted: s.muted };
    this.applyVolumes();
  }

  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend(); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }

  setListener(pos: THREE.Vector3, cam: THREE.Camera) {
    if (!this.ctx) return;
    this.listener.copy(pos);
    cam.getWorldDirection(this.fwd);
    const L = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (L.positionX) {
      L.positionX.setValueAtTime(pos.x, t); L.positionY.setValueAtTime(pos.y, t); L.positionZ.setValueAtTime(pos.z, t);
      L.forwardX.setValueAtTime(this.fwd.x, t); L.forwardY.setValueAtTime(this.fwd.y, t); L.forwardZ.setValueAtTime(this.fwd.z, t);
      L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t);
    } else {
      (L as any).setPosition(pos.x, pos.y, pos.z);
      (L as any).setOrientation(this.fwd.x, this.fwd.y, this.fwd.z, 0, 1, 0);
    }
  }

  private spatial(pos: THREE.Vector3 | null, refDist = 30): AudioNode {
    const ctx = this.ctx!;
    if (!pos) return this.sfx;
    const p = ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = refDist;
    p.maxDistance = 20000;
    p.rolloffFactor = 1;
    p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z;
    p.connect(this.sfx);
    return p;
  }

  private noiseSrc(brown = false) {
    const s = this.ctx!.createBufferSource();
    s.buffer = brown ? this.brown : this.noise;
    s.loop = true;
    s.loopStart = Math.random();
    return s;
  }

  private delayFor(pos: THREE.Vector3 | null) {
    return pos ? Math.min(6, this.listener.distanceTo(pos) / SPEED_OF_SOUND) : 0;
  }

  /** Percussive noise burst with filter sweep and optional sub thump. */
  private burst(pos: THREE.Vector3 | null, o: { f0: number; f1: number; dur: number; gain: number; q?: number; thump?: number; thumpF?: number; crack?: number; ref?: number; type?: BiquadFilterType }) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + this.delayFor(pos);
    const out = this.spatial(pos, o.ref ?? 30);
    const src = this.noiseSrc(o.f0 < 600);
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'lowpass';
    f.Q.value = o.q ?? 0.7;
    f.frequency.setValueAtTime(o.f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, o.f1), t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f).connect(g).connect(out);
    src.start(t);
    src.stop(t + o.dur + 0.05);
    if (o.thump) {
      const os = ctx.createOscillator();
      os.type = 'sine';
      os.frequency.setValueAtTime(o.thumpF ?? 70, t);
      os.frequency.exponentialRampToValueAtTime(28, t + Math.min(0.6, o.dur));
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(o.thump, t);
      tg.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(0.7, o.dur));
      os.connect(tg).connect(out);
      os.start(t); os.stop(t + 0.8);
    }
    if (o.crack) {
      const cs = this.noiseSrc();
      const hf = ctx.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 2500;
      const cg = ctx.createGain(); cg.gain.setValueAtTime(o.crack, t); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      cs.connect(hf).connect(cg).connect(out);
      cs.start(t); cs.stop(t + 0.08);
    }
  }

  shot(kind: Shot, pos: THREE.Vector3 | null, unitId: number, caliber: number) {
    if (!this.ctx) return;
    switch (kind) {
      case 'tankgun': this.burst(pos, { f0: 2400, f1: 120, dur: 1.4, gain: 1.4, thump: 1.6, thumpF: 60, crack: 0.8, ref: 60 }); break;
      case 'navalgun': this.burst(pos, { f0: 1600, f1: 80, dur: caliber > 100 ? 2.0 : 1.0, gain: 1.3, thump: 1.4, thumpF: 45, crack: 0.5, ref: 80 }); break;
      case 'auto': this.burst(pos, { f0: 3000, f1: 400, dur: 0.18, gain: 0.7, thump: 0.5, thumpF: 110, crack: 0.3, ref: 25 }); break;
      case 'mg': this.burst(pos, { f0: 4200, f1: 900, dur: 0.07, gain: 0.35, crack: 0.2, ref: 15 }); break;
      case 'missile': this.whoosh(pos); break;
      case 'bomb': this.burst(pos, { f0: 300, f1: 100, dur: 0.3, gain: 0.3, ref: 10 }); break;
      case 'gau8': case 'vulcan': case 'ciws': this.rotary(kind, pos, unitId); break;
    }
  }

  /** Continuous rotary-cannon buzz per firing unit (GAU-8 BRRRT, Vulcan, Phalanx). */
  private rotary(kind: string, pos: THREE.Vector3 | null, id: number) {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    let l = this.loops.get(id);
    if (!l) {
      const out = this.spatial(pos, kind === 'gau8' ? 60 : 35);
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      const saw = ctx.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.value = kind === 'gau8' ? 65 : kind === 'ciws' ? 75 : 100;
      const ns = this.noiseSrc();
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = kind === 'gau8' ? 380 : 900; bp.Q.value = 0.8;
      const am = ctx.createGain(); am.gain.value = 0.6;
      saw.connect(am.gain as unknown as AudioNode);
      ns.connect(bp).connect(am).connect(g);
      const sg = ctx.createGain(); sg.gain.value = 0.25;
      saw.connect(sg).connect(g);
      g.connect(out);
      saw.start(); ns.start();
      l = { g, src: [saw, ns], last: now };
      this.loops.set(id, l);
    }
    l.g.gain.setTargetAtTime(kind === 'gau8' ? 1.3 : 0.8, now + this.delayFor(pos), 0.01);
    l.last = now;
  }

  private whoosh(pos: THREE.Vector3 | null) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + this.delayFor(pos);
    const out = this.spatial(pos, 40);
    const s = this.noiseSrc();
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(2200, t + 0.25); f.frequency.exponentialRampToValueAtTime(700, t + 1.6);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    s.connect(f).connect(g).connect(out); s.start(t); s.stop(t + 1.9);
    this.burst(pos, { f0: 900, f1: 100, dur: 0.6, gain: 0.6, thump: 0.6, ref: 40 });
  }

  explosion(pos: THREE.Vector3, kg: number, water: boolean) {
    if (!this.ctx) return;
    const s = Math.min(1, 0.25 + Math.cbrt(kg) * 0.18);
    this.burst(pos, { f0: water ? 900 : 1400, f1: 40, dur: 1.2 + s * 2.2, gain: 1.6 * s + 0.2, thump: 2 * s, thumpF: 55, crack: 0.6 * s, ref: 40 + kg * 2 });
    if (water) this.burst(pos, { f0: 3000, f1: 600, dur: 1.6, gain: 0.35, type: 'bandpass', ref: 40 });
  }

  impact(pos: THREE.Vector3, kind: string, caliber: number) {
    if (!this.ctx) return;
    if (pos.distanceTo(this.listener) > 1800) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + this.delayFor(pos);
    if (kind === 'armor' || kind === 'ricochet') {
      const out = this.spatial(pos, 20);
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(kind === 'ricochet' ? 2600 : 1400 - Math.min(800, caliber * 6), t);
      if (kind === 'ricochet') o.frequency.exponentialRampToValueAtTime(700, t + 0.35);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'ricochet' ? 0.4 : 0.25));
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.45);
      this.burst(pos, { f0: 5000, f1: 1500, dur: 0.12, gain: 0.5, ref: 20 });
    } else if (kind === 'water') this.burst(pos, { f0: 2500, f1: 500, dur: 0.5, gain: 0.3 * Math.min(2, caliber / 30), type: 'bandpass', ref: 20 });
    else this.burst(pos, { f0: 1500, f1: 200, dur: 0.3, gain: 0.25 * Math.min(2.5, caliber / 30), ref: 20 });
  }

  /**
   * Incoming artillery: the falling shell's whistle, a descending tone with a Doppler-like dive in pitch over
   * the last seconds before impact, plus air-rush noise.
   */
  whistle(pos: THREE.Vector3, eta: number) {
    if (!this.ctx) return;
    const d = pos.distanceTo(this.listener);
    if (d > 1500) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dur = Math.max(0.6, eta);
    const out = this.spatial(pos, 80);
    const o = ctx.createOscillator();
    o.type = 'sine';
    const f0 = 1500 + Math.random() * 400;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.42, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + dur * 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + dur + 0.1);
    const n = this.noiseSrc();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3;
    bp.frequency.setValueAtTime(3200, t); bp.frequency.exponentialRampToValueAtTime(900, t + dur);
    const ng = ctx.createGain(); ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.12, t + dur * 0.9); ng.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.05);
    n.connect(bp).connect(ng).connect(out);
    n.start(t); n.stop(t + dur + 0.1);
  }

  private jamNode: { src: AudioBufferSourceNode; g: GainNode } | null = null;
  /** Radio/radar static while the player is being jammed (0 = off). */
  jamStatic(level: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (!this.jamNode) {
      if (level <= 0.02) return;
      const src = this.noiseSrc();
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(hp).connect(g).connect(this.sfx);
      src.start();
      this.jamNode = { src, g };
    }
    // crackling: the gain flickers with the jamming strength
    const v = level <= 0.02 ? 0 : (0.03 + level * 0.07) * (0.5 + Math.random());
    this.jamNode.g.gain.setTargetAtTime(v, ctx.currentTime, 0.03);
  }

  private ambNode: { rain: AudioBufferSourceNode; rainG: GainNode; wind: AudioBufferSourceNode; windF: BiquadFilterNode; windG: GainNode } | null = null;
  /**
   * Weather bed: hiss of rain (bandpassed white noise) and a gusting wind (lowpassed brown noise whose cutoff and
   * level wander). rain/wind are 0..1; both 0 fades the bed out.
   */
  ambience(rain: number, wind: number, time: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (!this.ambNode) {
      if (rain < 0.02 && wind < 0.02) return;
      const r = this.noiseSrc();
      const rb = ctx.createBiquadFilter(); rb.type = 'bandpass'; rb.frequency.value = 5200; rb.Q.value = 0.4;
      const rh = ctx.createBiquadFilter(); rh.type = 'highshelf'; rh.frequency.value = 9000; rh.gain.value = -8;
      const rainG = ctx.createGain(); rainG.gain.value = 0;
      r.connect(rb).connect(rh).connect(rainG).connect(this.sfx);
      const wsrc = this.noiseSrc(true);
      const windF = ctx.createBiquadFilter(); windF.type = 'lowpass'; windF.frequency.value = 400; windF.Q.value = 3;
      const windG = ctx.createGain(); windG.gain.value = 0;
      wsrc.connect(windF).connect(windG).connect(this.sfx);
      r.start(); wsrc.start();
      this.ambNode = { rain: r, rainG, wind: wsrc, windF, windG };
    }
    const t = ctx.currentTime;
    const gust = 0.6 + 0.4 * Math.sin(time * 0.37) * Math.sin(time * 0.13 + 1.7);
    this.ambNode.rainG.gain.setTargetAtTime(rain * 0.16, t, 0.4);
    this.ambNode.windG.gain.setTargetAtTime(wind * 0.22 * gust, t, 0.3);
    this.ambNode.windF.frequency.setTargetAtTime(220 + 700 * wind * gust, t, 0.3);
  }

  /** Thunder: a sharp crack for a near strike, then a long rolling rumble; `dist` (m) delays and darkens it. */
  thunder(dist: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + Math.min(8, dist / SPEED_OF_SOUND);
    const near = dist < 1500;
    const dur = 3.5 + Math.random() * 2.5;
    const src = this.noiseSrc(true);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(near ? 1800 : 600, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + dur);
    const g = ctx.createGain();
    const peak = near ? 0.9 : 0.5;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + (near ? 0.02 : 0.4));
    // rolling: a few secondary swells as the sound arrives from different parts of the bolt
    for (let k = 1; k <= 3; k++) {
      const tk = t + dur * (0.15 + k * 0.18 + Math.random() * 0.05);
      g.gain.exponentialRampToValueAtTime(peak * (0.25 + Math.random() * 0.2), tk - 0.15);
      g.gain.exponentialRampToValueAtTime(peak * (0.6 - k * 0.12), tk);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(lp).connect(g).connect(this.sfx);
    src.start(t); src.stop(t + dur + 0.1);
    if (near) this.burst(null, { f0: 6000, f1: 900, dur: 0.35, gain: 0.5, type: 'highpass', crack: 0.6 });
  }

  /** Small UI / cockpit tones. */
  beep(freq: number, dur = 0.08, gain = 0.25, type: OscillatorType = 'square') {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfx); o.start(t); o.stop(t + dur + 0.02);
  }

  /** Persistent warning tone: 'search' | 'lock' | 'launch' | 'seeker' | null. */
  warn(kind: 'search' | 'lock' | 'launch' | 'seeker' | 'seekerLock' | null) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (!kind) { if (this.tone) this.tone.g.gain.setTargetAtTime(0, ctx.currentTime, 0.02); return; }
    if (!this.tone) {
      const osc = ctx.createOscillator(); const g = ctx.createGain(); g.gain.value = 0;
      const lfo = ctx.createOscillator(); const lg = ctx.createGain();
      lfo.connect(lg).connect(g.gain);
      osc.connect(g).connect(this.sfx);
      osc.start(); lfo.start();
      this.tone = { osc, g, lfo, lg };
    }
    const T = this.tone, t = ctx.currentTime;
    const cfg = { search: [900, 'square', 2, 0.06], lock: [1000, 'square', 0, 0.09], launch: [1250, 'square', 14, 0.12], seeker: [420, 'sine', 9, 0.07], seekerLock: [850, 'sine', 18, 0.1] }[kind] as [number, OscillatorType, number, number];
    T.osc.type = cfg[1];
    T.osc.frequency.setTargetAtTime(cfg[0], t, 0.01);
    T.lfo.frequency.setTargetAtTime(cfg[2] || 0.0001, t, 0.01);
    T.lg.gain.setTargetAtTime(cfg[2] ? cfg[3] : 0, t, 0.01);
    T.g.gain.setTargetAtTime(cfg[3], t, 0.02);
  }

  /** Cockpit voice alerts via speech synthesis (falls back to tone sequences). */
  voice(text: string, minGap = 4) {
    const now = performance.now() / 1000;
    if ((this.lastVoice.get(text) ?? -99) + minGap > now) return;
    this.lastVoice.set(text, now);
    if (this.volumes.muted) return;
    const ss = window.speechSynthesis;
    if (ss && typeof SpeechSynthesisUtterance !== 'undefined') {
      try {
        const u = new SpeechSynthesisUtterance(text);
        u.rate = 1.15; u.pitch = 0.8; u.volume = Math.min(1, this.volumes.master * this.volumes.sfx);
        ss.cancel();
        ss.speak(u);
        return;
      } catch { /* fall through */ }
    }
    this.beep(1200, 0.1); setTimeout(() => this.beep(900, 0.1), 140);
  }

  /** Engine synth for the player's vehicle. */
  setEngine(kind: 'turbine' | 'diesel' | 'jet' | 'rotor' | 'ship' | 'boat' | null) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (this.engine && this.engine.kind === kind) return;
    if (this.engine) { const e = this.engine; e.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1); setTimeout(() => e.nodes.forEach((n: any) => n.stop?.()), 500); this.engine = null; }
    if (!kind) return;
    const g = ctx.createGain(); g.gain.value = 0; g.connect(this.sfx);
    const nodes: AudioNode[] = [];
    let set: (t: number, ab: boolean, s: number) => void;
    if (kind === 'turbine' || kind === 'jet') {
      const n = this.noiseSrc(); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.6;
      const whine = ctx.createOscillator(); whine.type = 'sine'; const wg = ctx.createGain(); wg.gain.value = kind === 'turbine' ? 0.08 : 0.03;
      const rum = this.noiseSrc(true); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160; const rg = ctx.createGain(); rg.gain.value = 0.5;
      n.connect(bp).connect(g); whine.connect(wg).connect(g); rum.connect(lp).connect(rg).connect(g);
      n.start(); whine.start(); rum.start();
      nodes.push(n, whine, rum);
      set = (t, ab, s) => {
        const c = ctx.currentTime;
        bp.frequency.setTargetAtTime(kind === 'jet' ? 500 + t * 1400 : 900 + t * 1800 + s * 30, c, 0.15);
        whine.frequency.setTargetAtTime(kind === 'jet' ? 2200 + t * 1800 : 3200 + t * 1500, c, 0.2);
        rg.gain.setTargetAtTime(ab ? 1.6 : 0.4 + t * 0.4, c, 0.1);
        g.gain.setTargetAtTime(kind === 'jet' ? 0.25 + t * 0.3 + (ab ? 0.3 : 0) : 0.18 + t * 0.2, c, 0.1);
      };
    } else if (kind === 'diesel' || kind === 'boat') {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 7; const lg = ctx.createGain(); lg.gain.value = 0.25;
      const amp = ctx.createGain(); amp.gain.value = 0.6;
      lfo.connect(lg).connect(amp.gain);
      o.connect(lp).connect(amp).connect(g);
      const n = this.noiseSrc(true); const ng = ctx.createGain(); ng.gain.value = 0.35; n.connect(ng).connect(g);
      o.start(); lfo.start(); n.start();
      nodes.push(o, lfo, n);
      set = (t, _ab, s) => {
        const c = ctx.currentTime;
        o.frequency.setTargetAtTime(32 + t * 38 + s * 0.6, c, 0.2);
        lfo.frequency.setTargetAtTime(6 + t * 10, c, 0.2);
        lp.frequency.setTargetAtTime(250 + t * 500, c, 0.2);
        g.gain.setTargetAtTime(0.18 + t * 0.2, c, 0.1);
      };
    } else if (kind === 'rotor') {
      const n = this.noiseSrc(true); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
      const amp = ctx.createGain(); amp.gain.value = 0.3;
      const slap = ctx.createOscillator(); slap.type = 'square'; slap.frequency.value = 19; const sg = ctx.createGain(); sg.gain.value = 0.7;
      slap.connect(sg).connect(amp.gain);
      n.connect(lp).connect(amp).connect(g);
      const turb = ctx.createOscillator(); turb.type = 'sine'; turb.frequency.value = 2600; const tg = ctx.createGain(); tg.gain.value = 0.03; turb.connect(tg).connect(g);
      n.start(); slap.start(); turb.start();
      nodes.push(n, slap, turb);
      set = (t) => { const c = ctx.currentTime; slap.frequency.setTargetAtTime(17 + t * 4, c, 0.3); g.gain.setTargetAtTime(0.45 + t * 0.2, c, 0.1); };
    } else {
      const n = this.noiseSrc(true); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220;
      const hum = ctx.createOscillator(); hum.type = 'sine'; hum.frequency.value = 58; const hg = ctx.createGain(); hg.gain.value = 0.15;
      n.connect(lp).connect(g); hum.connect(hg).connect(g);
      n.start(); hum.start();
      nodes.push(n, hum);
      set = (t) => { const c = ctx.currentTime; lp.frequency.setTargetAtTime(180 + t * 300, c, 0.3); g.gain.setTargetAtTime(0.2 + t * 0.15, c, 0.2); };
    }
    this.engine = { kind, nodes, gain: g, set };
  }
  updateEngine(throttle: number, ab: boolean, speed: number) { this.engine?.set(Math.max(0, Math.min(1, Math.abs(throttle))), ab, speed); }

  /** Adaptive tactical music bed: drone pad + pulse whose density follows combat intensity. */
  musicUpdate(intensity: number, dt: number) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (!this.music) {
      const g = ctx.createGain(); g.gain.value = 0; g.connect(this.musicGain);
      const pad: AudioScheduledSourceNode[] = [];
      for (const f of [55, 82.4, 110, 164.8]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = (Math.random() - 0.5) * 12;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
        const og = ctx.createGain(); og.gain.value = 0.05;
        o.connect(lp).connect(og).connect(g); o.start(); pad.push(o);
      }
      this.music = { nodes: pad, g, intensity: 0, timer: 0 };
    }
    const m = this.music;
    m.intensity += (intensity - m.intensity) * Math.min(1, dt * 0.5);
    m.g.gain.setTargetAtTime(0.35 + m.intensity * 0.5, ctx.currentTime, 0.5);
    m.timer -= dt;
    if (m.timer <= 0) {
      const bpm = 84 + m.intensity * 40;
      m.timer = 60 / bpm;
      // kick + hat pulse
      const t = ctx.currentTime;
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
      const kg = ctx.createGain(); kg.gain.setValueAtTime(0.25 + m.intensity * 0.35, t); kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      o.connect(kg).connect(this.musicGain); o.start(t); o.stop(t + 0.22);
      if (m.intensity > 0.3) {
        const n = this.noiseSrc(); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000;
        const hg = ctx.createGain(); hg.gain.setValueAtTime(0.06 * m.intensity, t + m.timer / 2); hg.gain.exponentialRampToValueAtTime(0.0001, t + m.timer / 2 + 0.05);
        n.connect(hp).connect(hg).connect(this.musicGain); n.start(t + m.timer / 2); n.stop(t + m.timer / 2 + 0.06);
      }
    }
  }

  /** Per-frame upkeep: release rotary loops that stopped firing. */
  update() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const [id, l] of this.loops) {
      if (now - l.last > 0.09) {
        l.g.gain.setTargetAtTime(0, now, 0.03);
        if (now - l.last > 1.5) { l.src.forEach((s) => { try { s.stop(); } catch { /* already stopped */ } }); this.loops.delete(id); }
      }
    }
  }

  stopAll() {
    this.setEngine(null);
    this.warn(null);
    if (this.ctx) for (const l of this.loops.values()) l.src.forEach((s) => { try { s.stop(); } catch { /* */ } });
    this.loops.clear();
    if (this.music) { this.music.nodes.forEach((n) => n.stop()); this.music = null; }
    if (this.jamNode) { try { this.jamNode.src.stop(); } catch { /* already stopped */ } this.jamNode = null; }
    if (this.ambNode) { for (const n of [this.ambNode.rain, this.ambNode.wind]) { try { n.stop(); } catch { /* already stopped */ } } this.ambNode = null; }
  }
}

export const audio = new AudioEngine();
