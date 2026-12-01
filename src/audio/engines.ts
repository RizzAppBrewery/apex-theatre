/**
 * Propulsion synths, one per class of drive. Each builds a small Web Audio graph into `out` and returns a setter
 * driven every frame by throttle (0..1), afterburner and speed (m/s). Used for the player's own vehicle (dry, close)
 * and for the nearest AI vehicles (through a panner, so they pass by in stereo).
 */
export type EngineKind = 'turbine' | 'diesel' | 'jet' | 'rotor' | 'ship' | 'boat' | 'sub' | 'prop' | 'carrier' | 'waterjet' | 'fpv';

export interface EngineSynth {
  kind: EngineKind;
  nodes: AudioScheduledSourceNode[];
  gain: GainNode;
  set: (throttle: number, ab: boolean, speed: number) => void;
}

export interface NoiseBank { white: AudioBuffer; brown: AudioBuffer }

export function buildEngine(ctx: AudioContext, kind: EngineKind, out: AudioNode, bank: NoiseBank): EngineSynth {
  const g = ctx.createGain();
  g.gain.value = 0;
  g.connect(out);
  const nodes: AudioScheduledSourceNode[] = [];
  const noise = (brown = false) => { const s = ctx.createBufferSource(); s.buffer = brown ? bank.brown : bank.white; s.loop = true; nodes.push(s); return s; };
  const osc = (type: OscillatorType, f: number) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; nodes.push(o); return o; };
  const gainN = (v: number) => { const n = ctx.createGain(); n.gain.value = v; return n; };
  const filt = (type: BiquadFilterType, f: number, q = 0.7) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const T = (p: AudioParam, v: number, tc: number) => p.setTargetAtTime(v, ctx.currentTime, tc);
  let set: EngineSynth['set'];

  switch (kind) {
    case 'turbine': case 'jet': {
      // gas turbine: broadband roar through a moving band, compressor whine, low rumble that swells with reheat
      const bp = filt('bandpass', 800, 0.6);
      const whine = osc('sine', 3000); const wg = gainN(kind === 'turbine' ? 0.08 : 0.03);
      const lp = filt('lowpass', 160); const rg = gainN(0.5);
      noise().connect(bp).connect(g); whine.connect(wg).connect(g); noise(true).connect(lp).connect(rg).connect(g);
      set = (t, ab, s) => {
        T(bp.frequency, kind === 'jet' ? 500 + t * 1400 : 900 + t * 1800 + s * 30, 0.15);
        T(whine.frequency, kind === 'jet' ? 2200 + t * 1800 : 3200 + t * 1500, 0.2);
        T(rg.gain, ab ? 1.6 : 0.4 + t * 0.4, 0.1);
        T(g.gain, kind === 'jet' ? 0.25 + t * 0.3 + (ab ? 0.3 : 0) : 0.18 + t * 0.2, 0.1);
      };
      break;
    }
    case 'diesel': case 'boat': {
      // piston diesel: a low sawtooth chopped at firing rate, with exhaust noise
      const o = osc('sawtooth', 40); const lp = filt('lowpass', 320);
      const lfo = osc('sine', 7); const lg = gainN(0.25); const amp = gainN(0.6);
      lfo.connect(lg).connect(amp.gain); o.connect(lp).connect(amp).connect(g);
      noise(true).connect(gainN(0.35)).connect(g);
      set = (t, _ab, s) => {
        T(o.frequency, 32 + t * 38 + s * 0.6, 0.2);
        T(lfo.frequency, 6 + t * 10, 0.2);
        T(lp.frequency, 250 + t * 500, 0.2);
        T(g.gain, 0.18 + t * 0.2, 0.1);
      };
      break;
    }
    case 'waterjet': {
      // fast assault craft: twin diesels plus the hiss and whine of the waterjets and the hull slapping the chop
      const o = osc('sawtooth', 45); const lp = filt('lowpass', 400); const dg = gainN(0.4);
      o.connect(lp).connect(dg).connect(g);
      const jet = filt('bandpass', 1800, 1.2); const jg = gainN(0.2); noise().connect(jet).connect(jg).connect(g);
      const slap = filt('lowpass', 260); const sa = gainN(0); const slfo = osc('square', 2.2); const sl = gainN(0.3);
      slfo.connect(sl).connect(sa.gain); noise(true).connect(slap).connect(sa).connect(g);
      set = (t, _ab, s) => {
        T(o.frequency, 40 + t * 60, 0.2);
        T(jet.frequency, 1200 + t * 1600, 0.2);
        T(jg.gain, 0.08 + t * 0.3, 0.2);
        T(slfo.frequency, 1 + Math.min(4, s * 0.15), 0.3);
        T(g.gain, 0.2 + t * 0.22, 0.1);
      };
      break;
    }
    case 'ship': {
      // warship: gas turbines whine over a deep machinery rumble, bow wave grows with speed
      const lp = filt('lowpass', 220); noise(true).connect(lp).connect(g);
      const hum = osc('sine', 58); hum.connect(gainN(0.15)).connect(g);
      const gt = osc('triangle', 1800); const gtg = gainN(0.02); gt.connect(gtg).connect(g);
      const wave = filt('bandpass', 600, 0.5); const wg = gainN(0); noise().connect(wave).connect(wg).connect(g);
      set = (t, _ab, s) => {
        T(lp.frequency, 180 + t * 300, 0.3);
        T(gt.frequency, 1500 + t * 900, 0.4);
        T(gtg.gain, 0.01 + t * 0.03, 0.4);
        T(wg.gain, Math.min(0.25, s * 0.012), 0.5);
        T(g.gain, 0.2 + t * 0.15, 0.2);
      };
      break;
    }
    case 'carrier': {
      // supercarrier: reactor-steam turbines are a felt rumble; ventilation roar and a slow 4-shaft beat
      const lp = filt('lowpass', 120); noise(true).connect(lp).connect(gainN(1.2)).connect(g);
      const vent = filt('bandpass', 900, 0.4); noise().connect(vent).connect(gainN(0.05)).connect(g);
      const shaft = osc('sine', 31); const amp = gainN(0.2); const beat = osc('sine', 1.6); const bg = gainN(0.12);
      beat.connect(bg).connect(amp.gain); shaft.connect(amp).connect(g);
      const wave = filt('bandpass', 450, 0.5); const wg = gainN(0); noise().connect(wave).connect(wg).connect(g);
      set = (t, _ab, s) => {
        T(lp.frequency, 90 + t * 120, 0.6);
        T(shaft.frequency, 26 + t * 14, 0.8);
        T(beat.frequency, 1 + t * 1.5, 0.8);
        T(wg.gain, Math.min(0.3, s * 0.014), 0.6);
        T(g.gain, 0.25 + t * 0.12, 0.3);
      };
      break;
    }
    case 'sub': {
      // submarine: electric drive, nearly silent; flow noise over the hull, a faint motor tone and cavitation at speed
      const flow = filt('lowpass', 300); const fg = gainN(0.2); noise(true).connect(flow).connect(fg).connect(g);
      const motor = osc('sine', 120); const mg = gainN(0.02); motor.connect(mg).connect(g);
      const cav = filt('highpass', 2500); const cg = gainN(0); const crackle = osc('square', 13); const cr = gainN(0);
      crackle.connect(cr).connect(cg.gain); noise().connect(cav).connect(cg).connect(g);
      set = (t, _ab, s) => {
        T(flow.frequency, 150 + s * 25, 0.4);
        T(fg.gain, 0.08 + Math.min(0.4, s * 0.03), 0.4);
        T(motor.frequency, 90 + t * 160, 0.4);
        // past ~14 kn the screw starts to cavitate: crackling, and a tell for anyone listening
        const cavOn = Math.max(0, (s - 7) / 6);
        T(cr.gain, Math.min(0.12, cavOn * 0.08), 0.3);
        T(crackle.frequency, 9 + s, 0.3);
        T(g.gain, 0.14 + t * 0.08, 0.2);
      };
      break;
    }
    case 'prop': {
      // turboprop drone: blade-pass buzz with harmonics over a soft turbine
      const p = osc('sawtooth', 90); const lp = filt('lowpass', 900); const pg = gainN(0.18);
      p.connect(lp).connect(pg).connect(g);
      const t2 = filt('bandpass', 1600, 0.8); noise().connect(t2).connect(gainN(0.12)).connect(g);
      set = (t) => {
        T(p.frequency, 70 + t * 50, 0.3);
        T(lp.frequency, 600 + t * 900, 0.3);
        T(g.gain, 0.15 + t * 0.15, 0.2);
      };
      break;
    }
    case 'fpv': {
      // loitering munition: a small electric prop screaming at high rpm, with a thin wind rush
      const p = osc('sawtooth', 180); const bp = filt('bandpass', 1400, 1.5); p.connect(bp).connect(gainN(0.35)).connect(g);
      const p2 = osc('square', 361); p2.connect(filt('lowpass', 2000)).connect(gainN(0.04)).connect(g);
      const wind = filt('highpass', 1200); const wg = gainN(0.05); noise().connect(wind).connect(wg).connect(g);
      set = (t, _ab, s) => {
        T(p.frequency, 150 + t * 120 + s * 0.4, 0.1);
        T(p2.frequency, 302 + t * 240 + s * 0.8, 0.1);
        T(bp.frequency, 1100 + t * 900, 0.1);
        T(wg.gain, 0.03 + Math.min(0.25, s * 0.004), 0.2);
        T(g.gain, 0.22 + t * 0.12, 0.1);
      };
      break;
    }
    case 'rotor':
    default: {
      // helicopter: blade slap amplitude-modulating low noise, tail-rotor and turbine whine
      const lp = filt('lowpass', 500); const amp = gainN(0.3);
      const slap = osc('square', 19); slap.connect(gainN(0.7)).connect(amp.gain);
      noise(true).connect(lp).connect(amp).connect(g);
      osc('sine', 2600).connect(gainN(0.03)).connect(g);
      set = (t) => { T(slap.frequency, 17 + t * 4, 0.3); T(g.gain, 0.45 + t * 0.2, 0.1); };
    }
  }
  for (const n of nodes) n.start();
  return { kind, nodes, gain: g, set };
}

/** Stop a synth with a short fade (no click). */
export function stopEngine(ctx: AudioContext, e: EngineSynth, fade = 0.1) {
  e.gain.gain.setTargetAtTime(0, ctx.currentTime, fade);
  const t = ctx.currentTime + fade * 5;
  for (const n of e.nodes) { try { n.stop(t); } catch { /* already stopped */ } }
  setTimeout(() => e.gain.disconnect(), fade * 5000 + 100);
}
