export const DEG = Math.PI / 180;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
/** Wrap angle to [-PI, PI]. */
export const wrapAngle = (a: number) => {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};
/** Rotate `cur` toward `target` by at most `maxStep` (radians), shortest path. */
export const approachAngle = (cur: number, target: number, maxStep: number) => {
  const d = wrapAngle(target - cur);
  if (Math.abs(d) <= maxStep) return target;
  return cur + Math.sign(d) * maxStep;
};
export const approach = (cur: number, target: number, maxStep: number) => {
  const d = target - cur;
  if (Math.abs(d) <= maxStep) return target;
  return cur + Math.sign(d) * maxStep;
};

/** Small deterministic PRNG (mulberry32). */
export class Rng {
  private s: number;
  constructor(seed = 1) { this.s = seed >>> 0 || 1; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  int(a: number, b: number) { return Math.floor(this.range(a, b + 1)); }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p: number) { return this.next() < p; }
}

/** Seeded 2D value noise + fBm used by terrain (CPU, shared by sim and renderer). */
export class Noise2D {
  private perm: Uint8Array;
  constructor(seed: number) {
    const r = new Rng(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = Math.floor(r.next() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
    this.perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }
  private h(x: number, y: number) { return this.perm[(this.perm[x & 255] + y) & 511] / 255; }
  noise(x: number, y: number) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = this.h(xi, yi), b = this.h(xi + 1, yi), c = this.h(xi, yi + 1), d = this.h(xi + 1, yi + 1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
  }
  fbm(x: number, y: number, oct = 5, lac = 2, gain = 0.5) {
    let amp = 1, f = 1, s = 0, n = 0;
    for (let i = 0; i < oct; i++) { s += amp * this.noise(x * f, y * f); n += amp; amp *= gain; f *= lac; }
    return s / n;
  }
  ridge(x: number, y: number, oct = 5) {
    let amp = 1, f = 1, s = 0, n = 0;
    for (let i = 0; i < oct; i++) { s += amp * (1 - Math.abs(this.noise(x * f, y * f))); n += amp; amp *= 0.5; f *= 2; }
    return s / n;
  }
}
