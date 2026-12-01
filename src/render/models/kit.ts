import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Noise2D } from '../../core/math';

export type Paint = number | 'camo' | 'camo2' | 'dark' | 'metal' | 'rubber' | 'glass' | 'keep' | ((x: number, y: number, z: number, camo: (alt: boolean) => THREE.Color) => THREE.Color);

export interface CamoScheme { name: string; colors: number[]; scale: number; kind: 'blotch' | 'digital' | 'splinter' | 'solid' }
export const CAMOS: CamoScheme[] = [
  { name: 'NATO 3-Tone', colors: [0x4a5a3a, 0x2f3527, 0x5c4a35], scale: 1.6, kind: 'blotch' },
  { name: 'Digital Desert', colors: [0xb8a17a, 0x9a8460, 0x7d6a4d], scale: 0.9, kind: 'digital' },
  { name: 'Arctic Splinter', colors: [0xd9dde0, 0x9aa3a8, 0x5c666c], scale: 2.2, kind: 'splinter' },
  { name: 'Naval Haze Gray', colors: [0x8d969c, 0x7f888e, 0x737c82], scale: 3, kind: 'solid' },
  { name: 'Stealth Charcoal', colors: [0x3b4046, 0x33373c, 0x2b2f33], scale: 2.5, kind: 'solid' },
  { name: 'Red Force Olive', colors: [0x5b6a3c, 0x46512e, 0x3a3f2a], scale: 1.4, kind: 'blotch' },
  { name: 'Air Superiority Gray', colors: [0x8e979e, 0x7d868d, 0x6f787f], scale: 4, kind: 'blotch' },
  { name: 'Splinter Blue-Gray', colors: [0x8fa0ac, 0x6d7f8c, 0x55626c], scale: 2.6, kind: 'splinter' },
];
/** camo indices valid per branch (player-selectable) */
export const BRANCH_CAMOS: Record<'ground' | 'air' | 'naval', number[]> = { ground: [0, 1, 2, 4, 5], air: [6, 7, 4, 2], naval: [3, 4, 2] };

const noise = new Noise2D(99);
const _c = new THREE.Color();

function camoColor(scheme: CamoScheme, x: number, y: number, z: number, alt: boolean) {
  const s = scheme.scale;
  let n = 0;
  switch (scheme.kind) {
    case 'blotch': n = noise.fbm(x / s + (alt ? 7 : 0), z / s + y / (s * 1.3), 2); break;
    case 'digital': n = noise.fbm(Math.floor(x / 0.35) * 0.35 / s, (Math.floor(z / 0.35) * 0.35 + Math.floor(y / 0.35) * 0.2) / s, 2); break;
    case 'splinter': n = Math.sin((x * 0.9 + z * 0.6) / s * 3 + noise.noise(x / 3, z / 3) * 2) * 0.6; break;
    case 'solid': n = noise.noise(x / 9, z / 9) * 0.15; break;
  }
  const idx = n > 0.08 ? 0 : n > -0.18 ? 1 : 2;
  return _c.setHex(scheme.colors[idx]);
}

export class Kit {
  private geos: THREE.BufferGeometry[] = [];
  constructor(public camo: CamoScheme = CAMOS[0]) {}

  /** Add geometry with transform, paint and heat (0 = ambient, 1 = engine-hot). */
  add(geo: THREE.BufferGeometry, paint: Paint, heat = 0, pos?: [number, number, number], rot?: [number, number, number], scale?: [number, number, number]) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    g.deleteAttribute('uv');
    if (g.getAttribute('uv1')) g.deleteAttribute('uv1');
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(pos ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot ?? [0, 0, 0]), 'YXZ')),
      new THREE.Vector3(...(scale ?? [1, 1, 1])),
    );
    g.applyMatrix4(m);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position');
    const prev = paint === 'keep' ? (g.getAttribute('color') as THREE.BufferAttribute | undefined) : undefined;
    const prevHeat = g.getAttribute('heat') as THREE.BufferAttribute | undefined;
    const col = new Float32Array(p.count * 3);
    const ht = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      let c: THREE.Color;
      if (typeof paint === 'function') c = paint(x, y, z, (alt) => camoColor(this.camo, x, y, z, alt));
      else if (paint === 'keep') c = prev ? _c.setRGB(prev.getX(i), prev.getY(i), prev.getZ(i)) : _c.setHex(0x808080);
      else if (paint === 'camo' || paint === 'camo2') c = camoColor(this.camo, x, y, z, paint === 'camo2');
      else if (paint === 'dark') c = _c.setHex(0x1d2023);
      else if (paint === 'metal') c = _c.setHex(0x5d6266);
      else if (paint === 'rubber') c = _c.setHex(0x161718);
      else if (paint === 'glass') c = _c.setHex(0x2a3a44);
      else c = _c.setHex(paint);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      ht[i] = paint === 'keep' && prevHeat ? prevHeat.getX(i) : heat;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('heat', new THREE.BufferAttribute(ht, 1));
    this.geos.push(g);
    return this;
  }

  get count() { return this.geos.length; }

  build(): THREE.BufferGeometry {
    if (!this.geos.length) return new THREE.BufferGeometry();
    const g = mergeGeometries(this.geos, false)!;
    this.geos.forEach((x) => x.dispose());
    this.geos = [];
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------- shape helpers
/** Box centred on origin. */
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
/** Cylinder along Z (barrels) when axis='z', along Y otherwise. */
export const cyl = (r0: number, r1: number, len: number, seg = 12, axis: 'x' | 'y' | 'z' = 'y') => {
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  if (axis === 'x') g.rotateZ(Math.PI / 2);
  return g;
};
export const sphere = (r: number, ws = 12, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
export const cone = (r: number, len: number, seg = 12, axis: 'y' | 'z' = 'y') => {
  const g = new THREE.ConeGeometry(r, len, seg);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  return g;
};

/** Extrude a side profile given as (z, y) points across width along X (centred). */
export function profileX(pts: [number, number][], width: number, bevel = 0.04) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 });
  // shape XY -> (z,y); extrusion along +Z -> X
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

/** Extrude a top-view polygon (x, z) upward by height (base at y=0). */
export function profileY(pts: [number, number][], height: number, bevel = 0.05) {
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, height - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel, 0);
  return g;
}

/** Extrude a profile in (x, y) along Z by depth (centred) — for canted fins etc. */
export function profileZ(pts: [number, number][], depth: number, bevel = 0.02) {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.01, depth - bevel * 2), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  return g;
}

/** Lathe around Z axis: profile as (z, r) pairs; flatten scales X/Y for oval/faceted fuselages. */
export function lathe(pts: [number, number][], seg = 12, sx = 1, sy = 1) {
  const g = new THREE.LatheGeometry(pts.map(([z, r]) => new THREE.Vector2(Math.max(r, 0.001), z)), seg);
  g.rotateX(Math.PI / 2);
  g.scale(sx, sy, 1);
  return g;
}

/**
 * Loft a ship hull from cross-sections along Z. Each section: [z, halfBeam, deckY, keelY, flare(0..1)].
 * Produces a closed V/round-bilge hull with deck cap.
 */
export function loftHull(sections: [number, number, number, number, number][], ring = 10) {
  const pos: number[] = [];
  const rings: THREE.Vector3[][] = [];
  for (const [z, hb, deck, keel, flare] of sections) {
    const r: THREE.Vector3[] = [];
    for (let i = 0; i <= ring; i++) {
      const t = i / ring; // 0 = starboard deck edge, 0.5 = keel, 1 = port deck edge
      const a = t * Math.PI;
      const side = Math.cos(a); // 1 .. -1
      const down = Math.sin(a); // 0 .. 1 .. 0
      const x = -side * hb * (1 - (1 - flare) * down * down * 0.6);
      const y = deck - down * (deck - keel) * (0.4 + 0.6 * down);
      r.push(new THREE.Vector3(x, y, z));
    }
    rings.push(r);
  }
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  for (let s = 0; s < rings.length - 1; s++) {
    const A = rings[s], B = rings[s + 1];
    for (let i = 0; i < ring; i++) {
      tri(A[i], B[i], A[i + 1]);
      tri(A[i + 1], B[i], B[i + 1]);
    }
  }
  // deck cap
  for (let s = 0; s < rings.length - 1; s++) {
    const A = rings[s], B = rings[s + 1];
    tri(A[0], A[ring], B[0]);
    tri(B[0], A[ring], B[ring]);
  }
  // transom (stern) cap
  const S = rings[0];
  for (let i = 1; i < ring - 1; i++) tri(S[0], S[i + 1], S[i]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Grid of identical boxes (VLS cells, ERA bricks, vents) merged into one geometry. */
export function boxGrid(nx: number, nz: number, w: number, h: number, d: number, gap: number) {
  const gs: THREE.BufferGeometry[] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.translate((i - (nx - 1) / 2) * (w + gap), 0, (j - (nz - 1) / 2) * (d + gap));
    g.deleteAttribute('uv');
    gs.push(g);
  }
  return mergeGeometries(gs)!;
}
