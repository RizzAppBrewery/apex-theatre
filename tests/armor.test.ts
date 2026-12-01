import { describe, it, expect } from 'vitest';
import { effectiveThickness, resolvePenetration, ricochetChance, penProbability } from '../src/sim/ballistics/armor';

describe('armor math', () => {
  it('effective thickness follows T/cos(theta) with 0.12 floor', () => {
    expect(effectiveThickness(100, 0)).toBeCloseTo(100);
    expect(effectiveThickness(100, Math.PI / 3)).toBeCloseTo(200);
    expect(effectiveThickness(100, Math.PI / 2)).toBeCloseTo(100 / 0.12);
  });
  it('APFSDS ricochet ramps past 72°, HEAT past 68°', () => {
    expect(ricochetChance('KE', 50)).toBe(0);
    expect(ricochetChance('KE', 75)).toBeGreaterThan(0.5);
    expect(ricochetChance('KE', 85)).toBe(1);
    expect(ricochetChance('CE', 66)).toBe(0);
    expect(ricochetChance('CE', 75)).toBeGreaterThan(0.3);
  });
  it('ERA cuts single-charge HEAT by 65-80% but tandem only 10%', () => {
    const face = { ke: 100, ce: 300, slope: 0, era: true };
    const single = resolvePenetration({ kind: 'CE', pen: 800, face, angle: 0, eraIntact: true, roll: 0.99, eraRoll: 0 });
    expect(single.effPen).toBeCloseTo(800 * 0.35);
    expect(single.result).toBe('nonpen');
    const tandem = resolvePenetration({ kind: 'CE', pen: 800, face, angle: 0, eraIntact: true, tandem: true, roll: 0.99 });
    expect(tandem.effPen).toBeCloseTo(720);
    expect(tandem.result).toBe('pen');
  });
  it('KE vs composite uses KE-equivalent; side shots pen easily', () => {
    const front = { ke: 800, ce: 1300, slope: 30 };
    const side = { ke: 120, ce: 300, slope: 0 };
    expect(resolvePenetration({ kind: 'KE', pen: 720, face: front, angle: 0, eraIntact: false, roll: 0.99 }).result).toBe('nonpen');
    expect(resolvePenetration({ kind: 'KE', pen: 720, face: side, angle: 0.3, eraIntact: false, roll: 0.99 }).result).toBe('pen');
  });
  it('pen probability reflects ricochet at grazing angles', () => {
    const p = { ke: 50, ce: 50, slope: 0 };
    expect(penProbability('KE', 700, p, 0.2, false)).toBe(1);
    expect(penProbability('KE', 700, p, (78 * Math.PI) / 180, false)).toBeLessThan(0.3);
  });
});
