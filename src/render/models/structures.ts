import * as THREE from 'three';
import { Kit, box, cyl, sphere, cone } from './kit';

/**
 * Procedural battlefield installations. Each returns merged, vertex-coloured geometry in the same format as the
 * vehicle models (colour + heat attributes), so they share the vehicle and thermal materials.
 */

const CONCRETE = 0x8a8780, STEEL = 0x6b7177, DARK = 0x2c3034, WHITE = 0xd9dcd8, RED = 0xb03028, OLIVE = 0x4e5636;

/** Early-warning radar: a 26 m lattice mast with a cabin and radome deck. The rotating array is separate. */
export function radarTower(): { base: THREE.BufferGeometry; antenna: THREE.BufferGeometry; antennaY: number } {
  const k = new Kit();
  const H = 26, foot = 3.4, top = 1.3;
  // concrete pad and footings
  k.add(box(10, 0.5, 10), CONCRETE, 0, [0, 0.25, 0]);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) k.add(box(1.4, 0.8, 1.4), CONCRETE, 0, [sx * foot, 0.6, sz * foot]);
  // four tapering legs
  const lean = Math.atan2(foot - top, H);
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    k.add(box(0.32, H, 0.32), STEEL, 0, [sx * (foot + top) / 2, H / 2 + 0.5, sz * (foot + top) / 2], [sz * -lean * 0.7, 0, sx * lean * 0.7]);
  }
  // horizontal rings and X-bracing on every face, five bays
  for (let b = 0; b < 5; b++) {
    const y0 = 0.5 + (b * H) / 5, y1 = 0.5 + ((b + 1) * H) / 5;
    const w0 = foot - ((foot - top) * b) / 5, w1 = foot - ((foot - top) * (b + 1)) / 5;
    const bayH = y1 - y0;
    for (let f = 0; f < 4; f++) {
      const a = (f * Math.PI) / 2;
      const nx = Math.sin(a), nz = Math.cos(a);
      const wm = (w0 + w1) / 2;
      // ring member at the top of the bay
      k.add(box(w1 * 2, 0.18, 0.18), STEEL, 0, [nx * w1, y1, nz * w1], [0, a, 0]);
      // X brace
      const diag = Math.hypot(wm * 2, bayH), ang = Math.atan2(bayH, wm * 2);
      for (const s of [1, -1]) k.add(box(diag, 0.12, 0.12), STEEL, 0, [nx * wm, (y0 + y1) / 2, nz * wm], [0, a, s * ang]);
    }
  }
  // ladder up one leg
  k.add(box(0.06, H, 0.06), DARK, 0, [top + 0.6, H / 2 + 0.5, 0.25]);
  k.add(box(0.06, H, 0.06), DARK, 0, [top + 0.6, H / 2 + 0.5, -0.25]);
  // deck, railing and equipment cabin
  k.add(box(5.6, 0.3, 5.6), STEEL, 0, [0, H + 0.65, 0]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    k.add(box(0.07, 1.1, 0.07), WHITE, 0, [Math.sin(a) * 2.7, H + 1.35, Math.cos(a) * 2.7]);
  }
  k.add(cyl(2.75, 2.75, 0.06, 16), WHITE, 0, [0, H + 1.9, 0]);
  k.add(box(3.2, 2.6, 3.2), WHITE, 0.5, [0, H + 2.1, 0]);
  k.add(box(3.25, 0.3, 3.25), DARK, 0, [0, H + 3.5, 0]);
  k.add(box(0.9, 0.6, 0.1), 'glass', 0, [0, H + 2.4, 1.62]);
  // obstruction light mast and beacon
  k.add(cyl(0.06, 0.06, 2.2, 6), STEEL, 0, [1.3, H + 4.6, 1.3]);
  k.add(sphere(0.18, 8, 6), RED, 0.8, [1.3, H + 5.7, 1.3]);
  // ground equipment: generator, shelter, fuel drum, fence posts
  k.add(box(2.4, 1.6, 1.4), OLIVE, 0.9, [5.5, 1.3, -3]);
  k.add(box(0.4, 0.6, 0.4), DARK, 0.9, [5.5, 2.4, -3.4]);
  k.add(box(3.6, 2.6, 2.4), OLIVE, 0.3, [-5.6, 1.8, 2.6]);
  k.add(cyl(0.45, 0.45, 1.1, 10), RED, 0, [5.8, 1.05, -1.2]);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    k.add(box(0.1, 1.8, 0.1), STEEL, 0, [Math.sin(a) * 9, 1.4, Math.cos(a) * 9]);
  }
  const base = k.build();
  // rotating search array: a curved panel on a pedestal with its feed
  const a = new Kit();
  a.add(cyl(0.35, 0.45, 0.9, 10), STEEL, 0.4, [0, 0.45, 0]);
  a.add(box(6.4, 2.2, 0.35), WHITE, 0.2, [0, 1.9, -0.2], [-0.12, 0, 0]);
  for (let i = -3; i <= 3; i++) a.add(box(0.06, 2.3, 0.4), STEEL, 0, [i * 0.9, 1.9, -0.05], [-0.12, 0, 0]);
  a.add(box(0.2, 0.2, 1.6), STEEL, 0, [0, 1.2, 0.6]);
  a.add(cone(0.25, 0.5, 8, 'z'), DARK, 0.3, [0, 1.2, 1.5]);
  return { base, antenna: a.build(), antennaY: H + 3.65 };
}

/** Fuel storage tank on a concrete ring with a bund wall, ladder, roof railing and pipework. */
export function fuelTank(): THREE.BufferGeometry {
  const k = new Kit();
  const R = 7, H = 10;
  const tankPaint = (x: number, y: number, z: number) => {
    // weathered off-white with a red band and rust streaks low down
    const c = new THREE.Color(y > H * 0.62 && y < H * 0.72 ? RED : 0xd2d0c8);
    const streak = Math.max(0, Math.sin(Math.atan2(x, z) * 23) * 0.5 + 0.5) * Math.max(0, 1 - y / 4);
    return c.lerp(new THREE.Color(0x7a5232), streak * 0.4);
  };
  k.add(cyl(R + 0.8, R + 0.8, 0.6, 24), CONCRETE, 0, [0, 0.3, 0]);
  k.add(cyl(R, R, H, 28), tankPaint, 0.15, [0, 0.6 + H / 2, 0]);
  k.add(cone(R * 1.02, 1.6, 28), 0xc8c6be, 0.1, [0, 0.6 + H + 0.8, 0]);
  // stiffening rings
  for (const y of [2.5, 5, 7.5]) k.add(cyl(R + 0.08, R + 0.08, 0.18, 28), STEEL, 0, [0, 0.6 + y, 0]);
  // roof handrail
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    k.add(box(0.06, 1, 0.06), STEEL, 0, [Math.sin(a) * (R - 0.3), H + 1.3, Math.cos(a) * (R - 0.3)]);
  }
  k.add(cyl(R - 0.3, R - 0.3, 0.05, 20), STEEL, 0, [0, H + 1.8, 0]);
  // ladder: rails and rungs up the side
  for (const s of [-0.35, 0.35]) k.add(box(0.07, H + 1, 0.07), DARK, 0, [s, 0.6 + (H + 1) / 2, R + 0.35]);
  for (let i = 0; i < 14; i++) k.add(box(0.7, 0.05, 0.05), DARK, 0, [0, 1.2 + i * 0.72, R + 0.35]);
  // vents and pipework
  k.add(cyl(0.25, 0.25, 1.4, 8), STEEL, 0, [2.5, H + 1.9, 1.5]);
  k.add(cyl(0.25, 0.25, 1.4, 8), STEEL, 0, [-2.2, H + 1.9, -2]);
  k.add(cyl(0.35, 0.35, 6, 10, 'x'), DARK, 0, [R + 2.5, 1.2, -2.5]);
  k.add(cyl(0.6, 0.6, 0.8, 10), RED, 0, [R + 5, 1.2, -2.5]);
  // bund wall around the tank
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    k.add(box(7.6, 1.2, 0.5), CONCRETE, 0, [Math.sin(a) * 9.3, 0.6, Math.cos(a) * 9.3], [0, a, 0]);
  }
  return k.build();
}
