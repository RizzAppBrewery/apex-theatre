import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { pnAccel, leadSolution } from '../src/sim/ballistics/guidance';

describe('missile guidance', () => {
  it('PN intercepts a crossing target', () => {
    const m = new Vector3(0, 1000, 0), mv = new Vector3(0, 0, 600);
    const t = new Vector3(3000, 1200, 6000), tv = new Vector3(-250, 0, 0);
    const a = new Vector3();
    let miss = Infinity;
    for (let i = 0; i < 60 * 30; i++) {
      const dt = 1 / 60;
      pnAccel(m, mv, t, tv, 4, 40 * 9.81, a);
      mv.addScaledVector(a, dt).setLength(800);
      m.addScaledVector(mv, dt);
      t.addScaledVector(tv, dt);
      miss = Math.min(miss, m.distanceTo(t));
      if (miss < 10) break;
    }
    expect(miss).toBeLessThan(15);
  });
  it('lead solution leads a moving target and compensates drop', () => {
    const out = new Vector3();
    const tof = leadSolution(new Vector3(0, 0, 0), new Vector3(0, 0, 2000), new Vector3(10, 0, 0), 1650, 0, true, out);
    expect(tof).toBeGreaterThan(1.1);
    expect(out.x).toBeGreaterThan(10);
    expect(out.y).toBeGreaterThan(5);
  });
});
