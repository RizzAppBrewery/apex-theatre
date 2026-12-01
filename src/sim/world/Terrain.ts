import { Noise2D, clamp } from '../../core/math';
import type { MapDef } from '../../data/maps';

const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface Building { x: number; z: number; w: number; d: number; h: number; rot: number }

/**
 * Deterministic heightfield shared by sim (collision, LOS, AI pathing) and renderer.
 * Sea level is y = 0. Generated once per battle into a grid and bilinearly sampled.
 */
export class Terrain {
  readonly N = 641;
  readonly extent = 5000; // grid covers [-extent, extent]
  readonly cell: number;
  readonly heights: Float32Array;
  readonly noise: Noise2D;
  readonly buildings: Building[] = [];
  private flats: { x: number; z: number; r: number; h: number }[] = [];

  constructor(readonly map: MapDef) {
    this.noise = new Noise2D(map.seed);
    this.cell = (this.extent * 2) / (this.N - 1);
    // flatten zones around ground points and ground spawns so tanks have fair footing
    for (const p of map.points) if (p.domain === 'ground') this.flats.push({ x: p.x, z: p.z, r: p.r * 1.6, h: Math.max(6, this.raw(p.x, p.z)) });
    for (const t of [0, 1] as const) {
      const g = map.spawns[t].ground;
      if (g) this.flats.push({ x: g.x, z: g.z, r: 420, h: Math.max(8, this.raw(g.x, g.z)) });
    }
    this.heights = new Float32Array(this.N * this.N);
    for (let j = 0; j < this.N; j++) {
      const z = -this.extent + j * this.cell;
      for (let i = 0; i < this.N; i++) {
        const x = -this.extent + i * this.cell;
        this.heights[j * this.N + i] = this.shaped(x, z);
      }
    }
    if (map.kind === 'metro' || map.kind === 'littoral') this.genBuildings();
  }

  /** Base procedural height before flattening. */
  raw(x: number, z: number): number {
    const n = this.noise;
    switch (this.map.kind) {
      case 'littoral': {
        const coast = -200 + 350 * n.fbm(z / 1800, 3.1, 3);
        const d = coast - x; // >0 inland
        if (d > 0) {
          const cliff = smoothstep(0, 70, d) * 22;
          const inland = smoothstep(0, 1600, d);
          const hills = 55 * Math.max(0, n.fbm(x / 1100, z / 1100, 5)) * inland + 18 * n.ridge(x / 700, z / 700, 3) * inland;
          return 2 + cliff + hills + 4 * n.noise(x / 90, z / 90);
        }
        // continental shelf, then the deep strait basin offshore where submarines can hide
        let h = -10 - Math.min(38, -d / 25) - 120 * smoothstep(900, 2600, -d);
        for (const [ix, iz, r, top] of LITTORAL_ISLANDS) {
          const dd = Math.hypot(x - ix, z - iz);
          // each island rises from its own shoulder; away from it the shoulder falls off so the open sea keeps its depth
          h = Math.max(h, top * Math.exp(-(dd * dd) / (r * r)) - 14 + 6 * n.noise(x / 60, z / 60) - 400 * smoothstep(r * 1.4, r * 2.6, dd));
        }
        return h;
      }
      case 'fjord': {
        const warp = 300 * n.fbm(z / 1500, 7.7, 3);
        const sea = smoothstep(-350, 350, x + warp);
        const mount = 20 + 230 * Math.pow(n.ridge(x / 1500, z / 1500, 5), 2.2);
        let landH = mount;
        // carve a fjord running east-west inland
        const fj = Math.abs(z - 500 + 400 * n.fbm(x / 1200, 2.2, 2));
        if (x > -2600) landH = Math.min(landH, -20 + fj * 0.35);
        const chanD = Math.abs(x - 1000 + 220 * n.fbm(z / 1300, 9.9, 2));
        const isle = n.fbm(x / 900 + 11, z / 900 - 4, 4);
        const islandH = isle > 0.18 ? (isle - 0.18) * 520 * smoothstep(160, 520, chanD) : -400;
        // the outer sound drops off into a deep trench beyond the skerries
        const seaH = Math.max(-38 - 110 * smoothstep(500, 2000, x), islandH - 12);
        return landH * (1 - sea) + seaH * sea;
      }
      case 'metro': {
        const coast = 1200 + 300 * n.fbm(x / 2000, 5.5, 3);
        const d = coast - z;
        if (d < 0) return Math.max(-34 - 110 * smoothstep(900, 2300, -d), -6 + d / 12);
        const city = Math.abs(x) < 1700 && z > -1200 ? 1 : 0;
        const wall = smoothstep(0, 25, d) * 6;
        const inland = smoothstep(-1200, -2400, z);
        const hills = 30 + 140 * Math.max(0, n.fbm(x / 1300, z / 1300, 5)) + 30 * n.ridge(x / 600, z / 600, 3);
        const flat = 6 + wall + 3 * n.noise(x / 300, z / 300);
        if (city) return flat;
        const cityBlend = smoothstep(1700, 2200, Math.abs(x)) * (z > -1200 ? 1 : 0);
        return Math.max(flat, inland * hills + (1 - inland) * (flat + cityBlend * hills * 0.4 + 20 * Math.max(0, n.fbm(x / 800, z / 800))));
      }
      case 'alpine':
      default: {
        const river = Math.abs(z - 80 * n.fbm(x / 900, 1.5, 3));
        const valley = Math.pow(Math.abs(z) / 2600, 2.1) * 760;
        const ridges = 70 * n.ridge(x / 900, z / 900, 5) + 30 * n.fbm(x / 400, z / 400, 3);
        const terr = Math.floor((valley + ridges) / 18) * 18 * 0.35 + (valley + ridges) * 0.65;
        let h = 25 + terr;
        if (river < 30) h = -2.0 + river * 0.05;
        else if (river < 140) h = Math.min(h, -0.5 + (river - 30) * 0.25 + (h - 25) * ((river - 30) / 110));
        return h;
      }
    }
  }

  private shaped(x: number, z: number) {
    let h = this.raw(x, z);
    for (const f of this.flats) {
      const d = Math.hypot(x - f.x, z - f.z);
      if (d < f.r) {
        const t = smoothstep(f.r, f.r * 0.45, d);
        h = h * (1 - t) + f.h * t;
      }
    }
    return h;
  }

  heightAt(x: number, z: number): number {
    const fx = (x + this.extent) / this.cell, fz = (z + this.extent) / this.cell;
    const i = clamp(Math.floor(fx), 0, this.N - 2), j = clamp(Math.floor(fz), 0, this.N - 2);
    const tx = clamp(fx - i, 0, 1), tz = clamp(fz - j, 0, 1);
    const H = this.heights, N = this.N;
    const a = H[j * N + i], b = H[j * N + i + 1], c = H[(j + 1) * N + i], d = H[(j + 1) * N + i + 1];
    return a * (1 - tx) * (1 - tz) + b * tx * (1 - tz) + c * (1 - tx) * tz + d * tx * tz;
  }

  /** Ground height including building roofs (for projectiles/LOS). */
  surfaceAt(x: number, z: number) {
    return Math.max(this.heightAt(x, z), 0);
  }

  normalAt(x: number, z: number, out: { x: number; y: number; z: number }) {
    const e = this.cell;
    const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e), hu = this.heightAt(x, z + e);
    let nx = hl - hr, ny = 2 * e, nz = hd - hu;
    const l = Math.hypot(nx, ny, nz);
    out.x = nx / l; out.y = ny / l; out.z = nz / l;
    return out;
  }

  isWater(x: number, z: number, depth = 0) { return this.heightAt(x, z) < -depth; }

  /** Line-of-sight test (coarse raymarch over heightfield). */
  /** Terrain line of sight. `tol` lets ridges graze the ray by that many meters (spotting partial exposure). */
  los(ax: number, ay: number, az: number, bx: number, by: number, bz: number, tol = 1, stepLen = 60): boolean {
    const dist = Math.hypot(bx - ax, bz - az);
    const steps = Math.min(256, Math.max(4, Math.ceil(dist / stepLen)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ay + (by - ay) * t;
      if (this.heightAt(x, z) > y + tol) return false;
    }
    return true;
  }

  private genBuildings() {
    const n = this.noise;
    const isMetro = this.map.kind === 'metro';
    const cx = isMetro ? 0 : -950, cz = isMetro ? -100 : -1300;
    const rx = isMetro ? 1600 : 380, rz = isMetro ? 1200 : 380;
    const block = isMetro ? 110 : 90;
    for (let x = cx - rx; x <= cx + rx; x += block) {
      for (let z = cz - rz; z <= cz + rz; z += block) {
        for (let k = 0; k < 2; k++) {
          const bx = x + (k ? 30 : -25) + n.noise(x * 0.1, z * 0.1) * 10;
          const bz = z + (k ? -20 : 25);
          const h0 = this.heightAt(bx, bz);
          if (h0 < 2) continue;
          // keep capture point centers and the main boulevards open
          if (this.map.points.some((p) => Math.hypot(p.x - bx, p.z - bz) < p.r * 0.7)) continue;
          if (Math.abs(bx - cx) < 30 || Math.abs(bz - cz) < 30) continue;
          const dc = Math.hypot((bx - cx) / rx, (bz - cz) / rz);
          if (dc > 1) continue;
          const tall = isMetro ? 12 + (1 - dc) * 70 * (0.4 + 0.6 * Math.abs(n.noise(bx / 200, bz / 200))) : 6 + Math.random() * 10;
          this.buildings.push({ x: bx, z: bz, w: 22 + Math.abs(n.noise(bx, bz)) * 18, d: 22 + Math.abs(n.noise(bz, bx)) * 18, h: tall, rot: 0 });
        }
      }
    }
  }

  /** Simple building collision: returns top height if inside a building footprint, else -Infinity. */
  buildingTopAt(x: number, z: number) {
    for (const b of this.buildings) {
      if (Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2) return this.heightAt(b.x, b.z) + b.h;
    }
    return -Infinity;
  }
}

const LITTORAL_ISLANDS: [number, number, number, number][] = [
  [900, -1700, 260, 70],
  [2600, 900, 320, 95],
  [600, 2100, 220, 60],
  [3000, -2500, 280, 80],
];
