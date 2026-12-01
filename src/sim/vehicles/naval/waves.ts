/**
 * Gerstner wave set shared by the GPU ocean shader and CPU buoyancy so hulls ride the visible swell.
 * Each wave: direction (radians), amplitude (m), wavelength (m), steepness (0..1).
 */
export interface Wave { dir: number; amp: number; len: number; steep: number }

export const SEA_STATES: Record<string, Wave[]> = {
  calm: [
    { dir: 0.3, amp: 0.45, len: 60, steep: 0.35 },
    { dir: 1.2, amp: 0.25, len: 31, steep: 0.3 },
    { dir: -0.7, amp: 0.15, len: 17, steep: 0.3 },
    { dir: 2.4, amp: 0.08, len: 9, steep: 0.25 },
  ],
  rough: [
    { dir: 0.3, amp: 1.3, len: 95, steep: 0.45 },
    { dir: 0.9, amp: 0.7, len: 48, steep: 0.4 },
    { dir: -0.5, amp: 0.4, len: 24, steep: 0.35 },
    { dir: 2.0, amp: 0.2, len: 12, steep: 0.3 },
  ],
};

const G = 9.81;

export class WaveField {
  waves: Wave[];
  private base: Wave[];
  /** current amplitude multiplier over the base swell (weather) */
  sea = 1;
  constructor(waves: Wave[]) {
    // own copies: the weather scales amplitudes in place and must not touch the shared presets
    this.base = waves.map((w) => ({ ...w }));
    this.waves = waves.map((w) => ({ ...w }));
  }

  /** Scale the swell (1 = base sea state). Wavelengths and directions stay put so the surface never jumps. */
  setSea(mul: number) {
    if (Math.abs(mul - this.sea) < 1e-3) return;
    this.sea = mul;
    for (let i = 0; i < this.waves.length; i++) {
      this.waves[i].amp = this.base[i].amp * mul;
      this.waves[i].steep = Math.min(0.6, this.base[i].steep * (0.85 + 0.15 * mul));
    }
  }

  /** Gerstner displacement at undisplaced grid point (x,z). */
  displace(x: number, z: number, t: number, out: { x: number; y: number; z: number }) {
    let dx = 0, dy = 0, dz = 0;
    for (const w of this.waves) {
      const k = (2 * Math.PI) / w.len;
      const c = Math.sqrt(G / k);
      const D0 = Math.cos(w.dir), D1 = Math.sin(w.dir);
      const f = k * (D0 * x + D1 * z - c * t);
      const q = w.steep / (k * w.amp * this.waves.length);
      dx += q * w.amp * D0 * Math.cos(f);
      dz += q * w.amp * D1 * Math.cos(f);
      dy += w.amp * Math.sin(f);
    }
    out.x = dx; out.y = dy; out.z = dz;
    return out;
  }

  /** Approximate wave surface height at world (x,z) by inverting horizontal displacement (2 iterations). */
  heightAt(x: number, z: number, t: number) {
    const o = { x: 0, y: 0, z: 0 };
    let px = x, pz = z;
    for (let i = 0; i < 2; i++) {
      this.displace(px, pz, t, o);
      px = x - o.x;
      pz = z - o.z;
    }
    this.displace(px, pz, t, o);
    return o.y;
  }
}
