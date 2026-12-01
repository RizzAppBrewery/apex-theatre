import { describe, it, expect } from 'vitest';
import { WaveField, SEA_STATES } from '../src/sim/vehicles/naval/waves';

describe('Gerstner buoyancy field', () => {
  it('height lies within summed amplitude and varies over time', () => {
    const w = new WaveField(SEA_STATES.rough);
    const amp = SEA_STATES.rough.reduce((s, x) => s + x.amp, 0);
    const h0 = w.heightAt(10, 20, 0), h1 = w.heightAt(10, 20, 2.3);
    expect(Math.abs(h0)).toBeLessThanOrEqual(amp + 1e-6);
    expect(h0).not.toBeCloseTo(h1, 3);
  });
  it('inverse sampling matches forward displacement', () => {
    const w = new WaveField(SEA_STATES.calm);
    const o = { x: 0, y: 0, z: 0 };
    w.displace(100, -40, 5, o);
    const h = w.heightAt(100 + o.x, -40 + o.z, 5);
    expect(h).toBeCloseTo(o.y, 1);
  });
});
