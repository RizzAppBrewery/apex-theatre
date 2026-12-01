import * as THREE from 'three';
import type { VehicleDef } from '../../data/vehicles';
import { Kit, box, cyl, sphere, profileX, profileY, boxGrid, type CamoScheme } from './kit';

export interface Articulated {
  hull: THREE.BufferGeometry;
  turret?: THREE.BufferGeometry;
  gun?: THREE.BufferGeometry;
  /** pivots in hull space */
  turretPivot: THREE.Vector3;
  gunPivot: THREE.Vector3; // relative to turret pivot
  rotor?: THREE.BufferGeometry;
  rotorPivot?: THREE.Vector3;
  tailRotor?: THREE.BufferGeometry;
  tailRotorPivot?: THREE.Vector3;
  /** upper rotor of a coaxial pair (counter-rotates about Y) */
  rotor2?: THREE.BufferGeometry;
  rotor2Pivot?: THREE.Vector3;
  /** propeller (spins about Z) */
  prop?: THREE.BufferGeometry;
  propPivot?: THREE.Vector3;
  radar?: THREE.BufferGeometry;
  radarPivot?: THREE.Vector3; // in turret space (ground) or hull space (naval)
  ciws?: THREE.BufferGeometry;
  ciwsPivot?: THREE.Vector3;
  barrelLength?: number;
  flames?: THREE.Vector3[]; // nozzle positions (hull space)
  flameRadius?: number;
  canopy?: THREE.BufferGeometry;
  partCount: number;
}

const OLIVE_DARK = 0x1f2420;

/** Road wheels, sprockets, idlers, tracks and skirts for one side. */
function running(k: Kit, W: number, L: number, side: 1 | -1, wheels: number, wheelR: number, skirtH: number, skirtPaint: 'camo' | 'camo2' = 'camo') {
  const x = side * (W / 2 - 0.32);
  const span = L * 0.8;
  for (let i = 0; i < wheels; i++) {
    const z = -span / 2 + (span / (wheels - 1)) * i;
    k.add(cyl(wheelR, wheelR, 0.22, 14, 'x'), 0x2c302b, 0.15, [x, wheelR + 0.05, z]);
    k.add(cyl(wheelR * 0.45, wheelR * 0.45, 0.25, 8, 'x'), 'metal', 0.15, [x + side * 0.02, wheelR + 0.05, z]);
  }
  k.add(cyl(wheelR * 0.85, wheelR * 0.85, 0.3, 10, 'x'), 'dark', 0.4, [x, wheelR + 0.25, -L / 2 + 0.25]); // drive sprocket (rear)
  k.add(cyl(wheelR * 0.8, wheelR * 0.8, 0.26, 10, 'x'), 'dark', 0.1, [x, wheelR + 0.3, L / 2 - 0.3]); // idler
  // track runs
  k.add(box(0.6, 0.09, L * 0.93), 'rubber', 0.2, [x, 0.05, 0]);
  k.add(box(0.6, 0.09, L * 0.86), 'rubber', 0.15, [x, wheelR * 2 + 0.12, 0]);
  // side skirt panels
  const panels = 5;
  for (let i = 0; i < panels; i++) {
    const pz = -L * 0.46 + (L * 0.9 / panels) * (i + 0.5);
    k.add(box(0.08, skirtH, L * 0.9 / panels - 0.04), skirtPaint, 0, [side * (W / 2 - 0.02), wheelR * 2 + 0.12 - skirtH * 0.1, pz], [0, 0, side * 0.05]);
  }
}

function smokeLaunchers(k: Kit, x: number, y: number, z: number, side: 1 | -1, n = 4) {
  for (let i = 0; i < n; i++) k.add(cyl(0.06, 0.06, 0.35, 8, 'z'), OLIVE_DARK, 0, [x + side * i * 0.13, y + (i % 2) * 0.1, z], [0.35, side * 0.5, 0]);
}

function barrel(k: Kit, len: number, r: number, opts: { sleeves?: number; extractor?: number; muzzle?: boolean } = {}) {
  // mantlet stub + tapered tube with thermal sleeve segments and fume extractor
  k.add(cyl(r * 1.05, r * 0.95, len, 14, 'z'), 'camo', 0.55, [0, 0, len / 2]);
  const s = opts.sleeves ?? 3;
  for (let i = 0; i < s; i++) k.add(cyl(r * 1.35, r * 1.35, len * 0.12, 14, 'z'), 'camo2', 0.5, [0, 0, len * (0.18 + i * 0.22)]);
  if (opts.extractor) k.add(cyl(r * 1.7, r * 1.7, 0.55, 14, 'z'), 'camo', 0.6, [0, 0, len * opts.extractor]);
  if (opts.muzzle) k.add(cyl(r * 1.25, r * 1.25, 0.25, 12, 'z'), 'dark', 0.9, [0, 0, len - 0.12]); // muzzle reference sensor collar
  k.add(cyl(r * 0.7, r * 0.7, 0.05, 10, 'z'), 0x050505, 1, [0, 0, len + 0.01]);
}

/** Off-road tyre with hub, for the wheeled vehicles. */
function tyre(k: Kit, x: number, y: number, z: number, r: number, w: number) {
  k.add(cyl(r, r, w, 18, 'x'), 'rubber', 0.2, [x, y, z]);
  k.add(cyl(r * 0.55, r * 0.55, w + 0.04, 10, 'x'), 'camo2', 0.15, [x, y, z]);
  k.add(cyl(r * 0.18, r * 0.18, w + 0.1, 8, 'x'), 'dark', 0.2, [x, y, z]);
}

/** M142 HIMARS: 6x6 FMTV truck, armoured cab, traversing/elevating launcher pod (one GMLRS six-pack). */
function buildHimars(def: VehicleDef, camo: CamoScheme): Articulated {
  const [W, , L] = def.dims;
  const hull = new Kit(camo), tur = new Kit(camo), pod = new Kit(camo);
  const hz = L / 2, r = 0.56, fr = 1.05;
  // chassis rails, cross-members and rear deck
  for (const s of [1, -1]) hull.add(box(0.18, 0.3, L * 0.96), 'dark', 0.1, [s * 0.45, fr, 0]);
  hull.add(boxGrid(1, 5, W * 0.6, 0.12, 0.14, L * 0.16), 'dark', 0.1, [0, fr, -0.3]);
  hull.add(box(W * 0.98, 0.14, L * 0.56), 'camo', 0.05, [0, fr + 0.22, -hz * 0.42]);
  // armoured cab (crew of 3) with windows and roof hatch
  hull.add(profileX([[hz - 2.35, fr + 0.1], [hz - 0.05, fr + 0.1], [hz, fr + 0.75], [hz - 0.45, fr + 1.85], [hz - 2.35, fr + 1.85]], W * 0.98, 0.06), 'camo', 0.1);
  hull.add(box(W * 0.84, 0.55, 0.06), 'glass', 0, [0, fr + 1.4, hz - 0.22], [-0.42, 0, 0]);
  for (const s of [1, -1]) hull.add(box(0.06, 0.5, 1.0), 'glass', 0, [s * W * 0.49, fr + 1.4, hz - 1.4]);
  hull.add(cyl(0.32, 0.32, 0.08, 12), 'camo2', 0, [0.35, fr + 1.9, hz - 1.4]);
  hull.add(box(W * 1.02, 0.28, 0.3), 'dark', 0, [0, fr + 0.05, hz + 0.08]); // bumper / winch
  for (const s of [1, -1]) {
    hull.add(box(0.2, 0.12, 0.1), 0xd8d4b0, 0, [s * W * 0.36, fr + 0.5, hz + 0.02]); // headlights
    hull.add(box(0.05, 0.4, 0.25), 'dark', 0, [s * (W / 2 + 0.25), fr + 1.5, hz - 0.6]); // mirrors
    hull.add(box(0.5, 0.5, 1.1), 'camo2', 0.05, [s * (W / 2 - 0.25), fr - 0.15, hz - 3.0]); // fuel tank / battery box
    hull.add(box(W * 0.2, 0.06, 1.3), 'camo', 0, [s * (W / 2 - 0.25), fr + 0.55, hz - 1.0]); // front mudguard
  }
  hull.add(cyl(0.08, 0.08, 1.6, 8), 'dark', 0.95, [-W * 0.42, fr + 1.6, hz - 2.45]); // exhaust stack (hot)
  hull.add(cyl(0.012, 0.012, 2.4, 4), 'dark', 0, [W * 0.4, fr + 3, hz - 2.2]); // whip antenna
  // 6x6 running gear: one front axle, tandem rear
  for (const z of [hz - 1.1, -hz * 0.2, -hz * 0.2 - 1.45]) for (const s of [1, -1]) tyre(hull, s * (W / 2 - 0.22), r, z, r, 0.42);
  hull.add(box(W * 0.9, 0.18, 0.18), 'dark', 0.2, [0, r, hz - 1.1]); // axles
  hull.add(box(W * 0.9, 0.18, 1.6), 'dark', 0.2, [0, r, -hz * 0.2 - 0.72]);
  // launcher turntable (traverses) and cradle
  tur.add(cyl(0.95, 1.05, 0.3, 18), 'camo2', 0.1);
  for (const s of [1, -1]) tur.add(profileX([[-0.6, 0.1], [0.7, 0.1], [0.3, 0.8], [-0.4, 0.8]], 0.14, 0.02), 'camo', 0.05, [s * 1.0, 0.05, 0]);
  tur.add(cyl(0.12, 0.12, 0.6, 8), 'dark', 0.1, [0, 0.5, 0.75], [0.6, 0, 0]); // elevation actuator
  // launch pod container (6 GMLRS tubes); pivots at its rear lower edge
  const pl = 4.6, pw = 2.15, ph = 0.95;
  pod.add(box(pw, ph, pl), 'camo', 0.05, [0, ph / 2, pl / 2 - 0.4]);
  pod.add(boxGrid(3, 2, 0.58, 0.36, 0.05, 0.1), 0x2a2e2a, 0, [0, ph / 2, pl - 0.37]); // frangible tube caps
  pod.add(boxGrid(1, 4, pw + 0.04, 0.08, 0.12, 1.0), 'camo2', 0, [0, ph + 0.02, pl / 2 - 0.4]); // lifting ribs
  pod.add(box(pw * 0.5, 0.25, 0.4), 'dark', 0.05, [0, ph + 0.13, -0.2]); // pod hoist boom stub
  for (const s of [1, -1]) pod.add(box(0.06, ph * 0.8, pl * 0.9), 'camo2', 0, [s * (pw / 2 + 0.03), ph / 2, pl / 2 - 0.4]);
  const parts = hull.count + tur.count + pod.count;
  return {
    hull: hull.build(), turret: tur.build(), gun: pod.build(),
    turretPivot: new THREE.Vector3(0, fr + 0.3, -hz * 0.52), gunPivot: new THREE.Vector3(0, 0.75, -1.2),
    partCount: parts, barrelLength: 4.2,
  };
}

/** Stryker M-SHORAD: 8x8 hull, RIwP turret with XM914 30 mm, Stinger pod and Hellfire rails, RPS-42 radar panels. */
function buildStryker(def: VehicleDef, camo: CamoScheme): Articulated {
  const [W, , L] = def.dims;
  const hull = new Kit(camo), tur = new Kit(camo), gun = new Kit(camo);
  const hz = L / 2, r = 0.55, clr = 0.5, hh = 1.6;
  // monocoque hull: V-belly, sloped glacis, vertical sides, rear ramp
  hull.add(profileX([[-hz, clr + 0.25], [hz - 0.9, clr], [hz, clr + 0.7], [hz - 1.3, clr + hh], [-hz + 0.1, clr + hh], [-hz, clr + hh * 0.85]], W - 0.5, 0.05), 'camo', 0.1);
  hull.add(profileX([[-hz * 0.95, clr - 0.15], [hz * 0.9, clr - 0.15], [hz * 0.7, clr + 0.25], [-hz * 0.8, clr + 0.25]], W * 0.55, 0.03), 'camo2', 0.05); // V-hull belly
  // add-on ceramic armour panels on both flanks
  for (const s of [1, -1]) hull.add(boxGrid(1, 6, 0.1, hh * 0.55, L * 0.13, 0.05), 'camo2', 0, [s * (W / 2 - 0.2), clr + hh * 0.62, -0.1]);
  // driver hatch + vision blocks, commander cupola, engine grille (front right), exhaust
  hull.add(cyl(0.3, 0.3, 0.08, 12), 'camo2', 0, [0.55, clr + hh + 0.04, hz - 1.45]);
  hull.add(box(0.6, 0.12, 0.08), 'glass', 0, [0.55, clr + hh + 0.06, hz - 1.15]);
  hull.add(boxGrid(3, 3, 0.25, 0.05, 0.25, 0.05), 0x262a25, 0.8, [-0.6, clr + hh + 0.02, hz - 1.3]);
  hull.add(box(0.45, 0.2, 0.15), 'dark', 1, [-(W / 2 - 0.15), clr + hh * 0.7, hz - 1.8]);
  hull.add(box(W * 0.6, hh * 0.7, 0.1), 'camo2', 0.05, [0, clr + hh * 0.45, -hz - 0.03]); // ramp
  hull.add(box(0.5, 0.35, 0.3), 'dark', 0, [W * 0.3, clr + hh + 0.18, -hz + 0.5]); // stowage bin
  for (const s of [1, -1]) {
    hull.add(box(0.2, 0.12, 0.08), 0xd8d4b0, 0, [s * W * 0.36, clr + 0.6, hz - 0.02]);
    hull.add(box(0.06, 0.06, 0.5), 'dark', 0, [s * 0.5, clr + 0.3, hz + 0.1]); // tow eyes
  }
  // RPS-42 hemispherical radar panels on the four hull corners
  for (const [x, z, yaw] of [[1, 1, 0.78], [-1, 1, -0.78], [1, -1, 2.36], [-1, -1, -2.36]] as const) {
    hull.add(box(0.5, 0.45, 0.08), 0x2f3538, 0.25, [x * (W / 2 - 0.15), clr + hh + 0.3, z * (hz - 0.35)], [0.2, yaw, 0]);
  }
  // 8x8 tyres in two pairs of axles
  for (const z of [hz - 1.05, hz - 2.25, -hz + 2.3, -hz + 1.1]) for (const s of [1, -1]) tyre(hull, s * (W / 2 - 0.15), r, z, r, 0.4);
  hull.add(cyl(0.012, 0.012, 2.6, 4), 'dark', 0, [-W * 0.4, clr + hh + 1.3, -hz + 0.4]);
  hull.add(cyl(0.012, 0.012, 2.0, 4), 'dark', 0, [W * 0.4, clr + hh + 1.0, -hz + 0.4]);
  // RIwP turret
  const tw = 1.7, tl = 1.9, th = 0.75;
  tur.add(profileY([[tw * 0.32, tl * 0.5], [tw / 2, tl * 0.2], [tw / 2, -tl / 2], [-tw / 2, -tl / 2], [-tw / 2, tl * 0.2], [-tw * 0.32, tl * 0.5]], th, 0.05), 'camo', 0.1);
  tur.add(box(0.5, 0.55, 0.55), 'dark', 0.1, [-0.35, th + 0.28, 0.1]); // EO/IR sight
  tur.add(box(0.36, 0.2, 0.02), 'glass', 0, [-0.35, th + 0.3, 0.38]);
  tur.add(cyl(0.18, 0.18, 0.15, 10), 'camo2', 0, [0.35, th + 0.07, -0.4]);
  // Stinger pod (port) and Hellfire rails (starboard) ride the gun elevation
  gun.add(box(0.5, 0.5, 1.2), 'camo2', 0.2, [0, 0, 0.3]); // cradle
  gun.add(cyl(0.07, 0.07, 2.4, 10, 'z'), 'dark', 0.6, [0, 0.05, 2.0]);
  gun.add(cyl(0.1, 0.08, 0.3, 10, 'z'), 'dark', 0.8, [0, 0.05, 3.2]);
  gun.add(box(0.62, 0.62, 1.6), 'camo', 0.05, [tw / 2 + 0.38, 0.1, 0.25]);
  gun.add(boxGrid(2, 1, 0.24, 0.24, 0.04, 0.05), 0xd7d9d4, 0, [tw / 2 + 0.38, 0.1, 1.06]);
  gun.add(boxGrid(2, 1, 0.24, 0.24, 0.04, 0.05), 0xd7d9d4, 0, [tw / 2 + 0.38, -0.18, 1.06]);
  gun.add(box(0.12, 0.5, 1.5), 'camo2', 0.05, [-(tw / 2 + 0.2), 0.05, 0.25]);
  for (const y of [0.2, -0.12]) gun.add(cyl(0.09, 0.09, 1.6, 8, 'z'), 0x5a5c4c, 0, [-(tw / 2 + 0.38), y, 0.3]);
  const parts = hull.count + tur.count + gun.count;
  return {
    hull: hull.build(), turret: tur.build(), gun: gun.build(),
    turretPivot: new THREE.Vector3(0, clr + hh, -L * 0.05), gunPivot: new THREE.Vector3(0, th * 0.55, 0.4),
    partCount: parts, barrelLength: 3.3,
  };
}

export function buildGround(def: VehicleDef, camo: CamoScheme): Articulated {
  if (def.id === 'himars') return buildHimars(def, camo);
  if (def.id === 'mshorad') return buildStryker(def, camo);
  const [W, H, L] = def.dims;
  const hullH = H * 0.55;
  const clr = 0.35;
  const hull = new Kit(camo), tur = new Kit(camo), gun = new Kit(camo);
  const tz = def.cls === 'spaa' ? -L * 0.05 : L * 0.04;
  const turretPivot = new THREE.Vector3(0, hullH + clr, tz);
  const tH = H - hullH - clr;
  let gunPivot = new THREE.Vector3(0, tH * 0.48, L * 0.18);
  const id = def.id;
  const wheels = def.cls === 'spaa' && id === 'pantsir' ? 0 : id === 't90m' || id === 'chally3' || id === 'leclerc' ? 6 : def.cls === 'ifv' ? 6 : 7;

  // ---------- hull
  // lower hull with sloped nose & rear
  hull.add(profileX([[-L / 2, clr], [L / 2 - 0.9, clr], [L / 2, clr + hullH * 0.45], [L / 2 - 0.1, clr + hullH * 0.62], [-L / 2 + 0.05, clr + hullH * 0.72], [-L / 2, clr + hullH * 0.4]], W - 1.3), 'camo', 0.1);
  // upper hull / glacis sloped plate
  hull.add(profileX([[-L / 2 + 0.05, clr + hullH * 0.7], [L / 2 - 0.1, clr + hullH * 0.62], [L / 2 - 1.8, clr + hullH], [-L / 2 + 0.15, clr + hullH]], W - 0.35, 0.03), 'camo', 0.05);
  // fenders
  hull.add(box(0.5, 0.06, L * 0.97), 'camo', 0, [W / 2 - 0.25, clr + hullH * 0.72, 0]);
  hull.add(box(0.5, 0.06, L * 0.97), 'camo', 0, [-W / 2 + 0.25, clr + hullH * 0.72, 0]);
  // engine deck grilles & exhaust (hot)
  hull.add(boxGrid(4, 3, 0.45, 0.05, 0.45, 0.08), 0x262a25, 0.85, [0, clr + hullH + 0.02, -L * 0.33]);
  hull.add(box(W * 0.55, 0.22, 0.25), 'dark', 1, [0, clr + hullH * 0.62, -L / 2 - 0.05]);
  // headlights, tow hooks, driver hatch & periscopes
  hull.add(box(0.18, 0.12, 0.08), 0xd8d4b0, 0, [W / 2 - 0.4, clr + hullH * 0.6, L / 2 - 0.15]);
  hull.add(box(0.18, 0.12, 0.08), 0xd8d4b0, 0, [-W / 2 + 0.4, clr + hullH * 0.6, L / 2 - 0.15]);
  hull.add(cyl(0.32, 0.32, 0.08, 12), 'camo2', 0.1, [0.3, clr + hullH + 0.04, L / 2 - 1.35]);
  hull.add(box(0.5, 0.08, 0.1), 'glass', 0, [0.3, clr + hullH + 0.08, L / 2 - 1.05]);
  hull.add(box(0.3, 0.2, 0.25), 'dark', 0.1, [-W * 0.35, clr + hullH + 0.08, -L * 0.45]); // tow cable spool / box
  if (wheels) {
    running(hull, W, L, 1, wheels, def.cls === 'ifv' ? 0.33 : 0.38, hullH * 0.55);
    running(hull, W, L, -1, wheels, def.cls === 'ifv' ? 0.33 : 0.38, hullH * 0.55);
  } else {
    // 8x8 wheeled truck chassis (Pantsir on KAMAZ)
    for (let i = 0; i < 4; i++) for (const s of [1, -1]) {
      const z = -L * 0.38 + i * (i < 2 ? 1.5 : 1.7) + (i >= 2 ? L * 0.25 : 0);
      hull.add(cyl(0.62, 0.62, 0.5, 16, 'x'), 'rubber', 0.2, [s * (W / 2 - 0.3), 0.62, z]);
      hull.add(cyl(0.3, 0.3, 0.52, 8, 'x'), 'metal', 0.1, [s * (W / 2 - 0.28), 0.62, z]);
    }
    hull.add(profileX([[L / 2 - 2.6, clr + 0.6], [L / 2, clr + 0.6], [L / 2, clr + 2.1], [L / 2 - 0.5, clr + 2.6], [L / 2 - 2.6, clr + 2.6]], W - 0.2), 'camo', 0.3); // cab
    hull.add(box(W - 0.4, 0.06, 0.05), 'glass', 0, [0, clr + 2.2, L / 2 + 0.01]);
  }
  if (def.armor.front.era) {
    // hull ERA wedges on glacis
    hull.add(boxGrid(6, 2, 0.48, 0.12, 0.42, 0.04), 'camo2', 0, [0, clr + hullH * 0.78, L / 2 - 0.85], [-0.55, 0, 0]);
    // side skirt ERA modules
    for (const s of [1, -1]) hull.add(boxGrid(1, 6, 0.12, 0.45, 0.5, 0.04), 'camo2', 0, [s * (W / 2 + 0.06), clr + hullH * 0.45, L * 0.18]);
  }
  if (def.cls === 'ifv') {
    // troop compartment roof, hatches, rear ramp
    hull.add(box(W * 0.8, 0.45, L * 0.38), 'camo', 0.05, [0, clr + hullH + 0.2, -L * 0.25]);
    hull.add(box(W * 0.7, 0.05, 0.6), 'camo2', 0, [0, clr + hullH + 0.45, -L * 0.33]);
    hull.add(box(W * 0.6, hullH * 0.8, 0.12), 'camo2', 0.05, [0, clr + hullH * 0.45, -L / 2 - 0.03], [0.1, 0, 0]);
    // add-on armour plates
    for (const s of [1, -1]) hull.add(boxGrid(1, 4, 0.1, hullH * 0.6, L * 0.2, 0.06), 'camo2', 0, [s * (W / 2 + 0.03), clr + hullH * 0.62, -L * 0.05]);
  }

  // ---------- turret
  if (def.cls === 'mbt') {
    const tl = L * 0.5, tw = W * 0.72;
    let topView: [number, number][];
    if (id === 'chally3') topView = [[tw * 0.4, tl * 0.52], [tw / 2, tl * 0.38], [tw / 2, -tl * 0.42], [tw * 0.46, -tl * 0.55], [-tw * 0.46, -tl * 0.55], [-tw / 2, -tl * 0.42], [-tw / 2, tl * 0.38], [-tw * 0.4, tl * 0.52]];
    else if (id === 'leclerc') topView = [[tw * 0.2, tl * 0.5], [tw * 0.5, tl * 0.3], [tw / 2, -tl * 0.3], [tw * 0.44, -tl * 0.68], [-tw * 0.44, -tl * 0.68], [-tw / 2, -tl * 0.3], [-tw * 0.5, tl * 0.3], [-tw * 0.2, tl * 0.5]];
    else if (id === 'leo2a8') topView = [[0, tl * 0.62], [tw * 0.42, tl * 0.28], [tw / 2, -tl * 0.05], [tw / 2, -tl * 0.4], [tw * 0.42, -tl * 0.5], [-tw * 0.42, -tl * 0.5], [-tw / 2, -tl * 0.4], [-tw / 2, -tl * 0.05], [-tw * 0.42, tl * 0.28]];
    else if (id === 't90m') topView = [[tw * 0.28, tl * 0.38], [tw * 0.46, tl * 0.18], [tw / 2, -tl * 0.12], [tw * 0.4, -tl * 0.36], [-tw * 0.4, -tl * 0.36], [-tw / 2, -tl * 0.12], [-tw * 0.46, tl * 0.18], [-tw * 0.28, tl * 0.38]];
    else topView = [[tw * 0.32, tl * 0.48], [tw / 2, tl * 0.32], [tw / 2, -tl * 0.32], [tw * 0.45, -tl * 0.55], [-tw * 0.45, -tl * 0.55], [-tw / 2, -tl * 0.32], [-tw / 2, tl * 0.32], [-tw * 0.32, tl * 0.48]];
    const th = id === 't90m' ? tH * 0.78 : tH * 0.88;
    tur.add(profileY(topView, th, 0.08), 'camo', 0.05);
    // roof plate / chamfer
    tur.add(profileY(topView.map(([x, z]) => [x * 0.86, z * 0.86 - 0.05]), 0.12, 0.03), 'camo2', 0, [0, th - 0.02, 0]);
    // bustle rack
    tur.add(box(tw * 0.85, th * 0.45, 0.7), 'camo2', 0.05, [0, th * 0.4, -tl * 0.5 - 0.35]);
    tur.add(boxGrid(6, 1, 0.12, th * 0.4, 0.04, 0.12), 'dark', 0, [0, th * 0.45, -tl * 0.5 - 0.72]);
    // commander's independent viewer (CITV) & gunner primary sight
    tur.add(cyl(0.22, 0.25, 0.35, 10), 'camo2', 0.1, [-tw * 0.25, th + 0.18, -tl * 0.05]);
    tur.add(box(0.36, 0.3, 0.36), 'dark', 0.15, [-tw * 0.25, th + 0.48, -tl * 0.05]);
    tur.add(box(0.28, 0.16, 0.02), 'glass', 0, [-tw * 0.25, th + 0.5, -tl * 0.05 + 0.19]);
    tur.add(box(0.5, 0.35, 0.55), 'camo2', 0.1, [tw * 0.3, th + 0.12, tl * 0.22]);
    tur.add(box(0.36, 0.2, 0.02), 'glass', 0, [tw * 0.3, th + 0.15, tl * 0.22 + 0.28]);
    // remote weapon station with HMG
    tur.add(box(0.5, 0.35, 0.6), 'camo2', 0.1, [tw * 0.18, th + 0.25, -tl * 0.18]);
    tur.add(cyl(0.04, 0.04, 1.4, 6, 'z'), 'dark', 0.4, [tw * 0.18, th + 0.32, -tl * 0.18 + 0.9]);
    // hatches, antennas, wind sensor
    tur.add(cyl(0.3, 0.3, 0.07, 12), 'camo2', 0, [tw * 0.2, th + 0.04, -tl * 0.28]);
    tur.add(cyl(0.012, 0.012, 2.2, 4), 'dark', 0, [-tw * 0.4, th + 1.1, -tl * 0.45]);
    tur.add(cyl(0.012, 0.012, 1.8, 4), 'dark', 0, [tw * 0.4, th + 0.9, -tl * 0.45]);
    tur.add(cyl(0.03, 0.03, 0.5, 6), 'dark', 0, [0, th + 0.25, -tl * 0.4]);
    smokeLaunchers(tur, tw * 0.38, th * 0.7, tl * 0.15, 1);
    smokeLaunchers(tur, -tw * 0.38, th * 0.7, tl * 0.15, -1);
    if (def.aps > 0) {
      // APS radar panels & launchers
      for (const s of [1, -1]) {
        tur.add(box(0.12, 0.38, 0.5), 0x2e3432, 0.2, [s * (tw / 2 + 0.08), th * 0.62, tl * 0.08], [0, s * 0.35, 0]);
        tur.add(box(0.45, 0.4, 0.45), 'camo2', 0.15, [s * (tw / 2 + 0.12), th * 0.55, -tl * 0.3]);
        tur.add(cyl(0.12, 0.12, 0.3, 8), 'dark', 0.1, [s * (tw / 2 + 0.12), th * 0.85, -tl * 0.3]);
      }
    }
    if (def.armor.front.era) {
      // Relikt ERA on turret cheeks and roof
      for (const s of [1, -1]) tur.add(boxGrid(3, 3, 0.36, 0.14, 0.36, 0.03), 'camo2', 0, [s * tw * 0.3, th * 0.55, tl * 0.32], [0.9, s * 0.45, 0]);
      tur.add(boxGrid(4, 3, 0.35, 0.08, 0.35, 0.04), 'camo2', 0, [0, th + 0.04, tl * 0.02]);
      // slat cage on bustle
      tur.add(boxGrid(8, 1, 0.03, th * 0.8, 0.03, 0.14), 'dark', 0, [0, th * 0.45, -tl * 0.5 - 0.85]);
    }
    if (id === 'leo2a8') {
      // spaced wedge add-on armour
      for (const s of [1, -1]) tur.add(profileY([[0, 0.9], [s * 0.6, 0], [s * 0.05, 0]], th * 0.85, 0.02), 'camo', 0.02, [s * tw * 0.12, 0.05, tl * 0.32]);
    }
    if (id === 'chally3') {
      // Farnborough 3 appliqué blocks on the turret cheeks, Orion commander's sight, crosswind sensor
      for (const s of [1, -1]) tur.add(box(0.7, th * 0.8, 1.2), 'camo2', 0.02, [s * tw * 0.36, th * 0.42, tl * 0.42], [0, s * 0.12, 0]);
      tur.add(cyl(0.2, 0.22, 0.45, 10), 'dark', 0.15, [tw * 0.28, th + 0.25, -tl * 0.02]);
      tur.add(sphere(0.25, 10, 8), 'dark', 0.1, [tw * 0.28, th + 0.55, -tl * 0.02]);
      tur.add(box(0.4, 0.06, 0.06), 'dark', 0, [0, th + 0.45, -tl * 0.42]);
    }
    if (id === 'leclerc') {
      // HL-70 commander's panoramic sight on a tall mast, gunner's HL-60 block, bustle autoloader hatch
      tur.add(cyl(0.12, 0.14, 0.6, 8), 'dark', 0.1, [-tw * 0.22, th + 0.3, tl * 0.12]);
      tur.add(box(0.42, 0.36, 0.42), 'dark', 0.15, [-tw * 0.22, th + 0.75, tl * 0.12]);
      tur.add(box(0.3, 0.16, 0.02), 'glass', 0, [-tw * 0.22, th + 0.78, tl * 0.12 + 0.22]);
      tur.add(box(0.7, th * 0.6, 0.6), 'camo2', 0.1, [tw * 0.34, th * 0.62, tl * 0.32]);
      tur.add(box(tw * 0.6, 0.05, 1.0), 'camo2', 0, [0, th + 0.03, -tl * 0.55]);
      for (const s of [1, -1]) tur.add(boxGrid(1, 3, 0.1, th * 0.5, 0.35, 0.06), 'camo2', 0, [s * tw * 0.5, th * 0.55, -tl * 0.45]); // GALIX launchers
    }
    if (id === 'k2') {
      // MMW radar & laser warning panels on the turret front corners
      for (const s of [1, -1]) tur.add(box(0.26, 0.28, 0.06), 0x2d3436, 0.3, [s * tw * 0.42, th + 0.05, tl * 0.38]);
    }
    gunPivot = new THREE.Vector3(0, th * 0.5, tl * 0.42);
    // mantlet
    tur.add(box(1.0, th * 0.7, 0.4), 'camo', 0.1, [0, th * 0.5, tl * 0.42]);
    const bl = id === 'chally3' ? 6.6 : id === 'leclerc' ? 6.2 : id === 'leo2a8' || id === 'k2' ? 6.4 : 5.3;
    barrel(gun, bl, def.id === 't90m' ? 0.105 : 0.1, { sleeves: 3, extractor: 0.55, muzzle: true });
    if (id === 't90m') gun.add(box(0.25, 0.22, 0.4), 'dark', 0.1, [0.3, 0.25, 0.1]);
  } else if (def.cls === 'ifv') {
    const tw = W * 0.55, tl = L * 0.32, th = tH * 0.75;
    tur.add(profileY([[tw * 0.3, tl * 0.6], [tw / 2, tl * 0.2], [tw / 2, -tl * 0.45], [-tw / 2, -tl * 0.45], [-tw / 2, tl * 0.2], [-tw * 0.3, tl * 0.6]], th, 0.06), 'camo', 0.05);
    tur.add(box(tw * 0.9, th * 0.3, 0.5), 'camo2', 0, [0, th * 0.5, -tl * 0.5 - 0.25]);
    tur.add(box(0.4, 0.35, 0.4), 'dark', 0.15, [tw * 0.3, th + 0.2, -tl * 0.05]);
    tur.add(box(0.3, 0.16, 0.02), 'glass', 0, [tw * 0.3, th + 0.22, -tl * 0.05 + 0.21]);
    tur.add(box(0.36, 0.3, 0.4), 'camo2', 0.1, [-tw * 0.3, th + 0.15, tl * 0.15]);
    // twin TOW launcher box
    tur.add(box(0.55, 0.45, 1.5), 'camo2', 0.05, [-(tw / 2 + 0.32), th * 0.6, -tl * 0.1]);
    tur.add(boxGrid(2, 1, 0.18, 0.18, 0.02, 0.06), 'dark', 0, [-(tw / 2 + 0.32), th * 0.6, -tl * 0.1 + 0.76]);
    smokeLaunchers(tur, tw * 0.42, th * 0.5, tl * 0.3, 1, 3);
    tur.add(cyl(0.012, 0.012, 2, 4), 'dark', 0, [tw * 0.4, th + 1, -tl * 0.45]);
    gunPivot = new THREE.Vector3(0, th * 0.55, tl * 0.5);
    tur.add(box(0.6, th * 0.5, 0.35), 'camo', 0.1, [0, th * 0.55, tl * 0.5]);
    const r = id === 'cv9040' ? 0.06 : 0.045;
    barrel(gun, id === 'cv9040' ? 2.9 : 2.6, r, { sleeves: 1, muzzle: false });
    gun.add(cyl(r * 1.8, r * 1.5, 0.35, 10, 'z'), 'dark', 0.8, [0, 0, (id === 'cv9040' ? 2.9 : 2.6) - 0.1]);
  } else {
    // SPAA turret: Pantsir (radars + twin 30mm + 12 SAM tubes) or Skyranger (revolver + pods)
    const tw = W * 0.75, tl = L * 0.36, th = tH * 0.65;
    tur.add(profileY([[tw * 0.4, tl / 2], [tw / 2, tl * 0.3], [tw / 2, -tl / 2], [-tw / 2, -tl / 2], [-tw / 2, tl * 0.3], [-tw * 0.4, tl / 2]], th, 0.06), 'camo', 0.1);
    tur.add(box(tw * 0.8, 0.12, tl * 0.8), 'camo2', 0, [0, th + 0.05, 0]);
    // search radar mast stub (dish rotates separately)
    tur.add(cyl(0.18, 0.22, 1.0, 10), 'dark', 0.1, [0, th + 0.55, -tl * 0.35]);
    // tracking radar (phased array) face
    tur.add(box(1.4, 1.2, 0.3), 0x34393c, 0.2, [0, th + 0.7, tl * 0.32]);
    tur.add(box(1.25, 1.05, 0.04), 0x1c2a33, 0.1, [0, th + 0.7, tl * 0.32 + 0.17]);
    // EO sight
    tur.add(sphere(0.25, 10, 8), 'dark', 0.1, [tw * 0.4, th + 0.3, tl * 0.38]);
    tur.add(cyl(0.012, 0.012, 2, 4), 'dark', 0, [-tw * 0.45, th + 1, -tl * 0.45]);
    gunPivot = new THREE.Vector3(0, th * 0.55, 0);
    if (id === 'pantsir') {
      for (const s of [1, -1]) {
        // gun pod + barrels
        gun.add(box(0.45, 0.45, 1.4), 'camo2', 0.2, [s * (tw / 2 + 0.3), 0, 0.3]);
        gun.add(cyl(0.05, 0.05, 2.6, 8, 'z'), 'dark', 0.6, [s * (tw / 2 + 0.3) + 0.12, 0.08, 2.0]);
        gun.add(cyl(0.05, 0.05, 2.6, 8, 'z'), 'dark', 0.6, [s * (tw / 2 + 0.3) - 0.12, 0.08, 2.0]);
        // 6 SAM tubes per side
        gun.add(boxGrid(2, 1, 0.24, 0.24, 3.0, 0.03), 'camo', 0.05, [s * (tw / 2 + 0.62), 0.55, -0.1]);
        gun.add(boxGrid(2, 1, 0.24, 0.24, 3.0, 0.03), 'camo', 0.05, [s * (tw / 2 + 0.62), 0.82, -0.1]);
        gun.add(boxGrid(2, 1, 0.24, 0.24, 3.0, 0.03), 'camo', 0.05, [s * (tw / 2 + 0.62), 1.09, -0.1]);
      }
    } else {
      gun.add(box(0.7, 0.7, 1.4), 'camo2', 0.2, [0, 0.1, 0.4]);
      gun.add(cyl(0.07, 0.07, 3.2, 10, 'z'), 'dark', 0.6, [0, 0.12, 2.6]);
      gun.add(cyl(0.11, 0.09, 0.6, 10, 'z'), 'dark', 0.8, [0, 0.12, 4.1]);
      for (const s of [1, -1]) gun.add(boxGrid(2, 1, 0.22, 0.22, 1.6, 0.03), 'camo', 0.05, [s * (tw / 2 + 0.35), 0.4, 0.1]);
    }
  }
  const radar = new Kit(camo);
  let radarPivot: THREE.Vector3 | undefined;
  if (def.cls === 'spaa') {
    radar.add(box(2.4, 0.9, 0.18), 0x353b3e, 0.2, [0, 0.4, 0], [0.25, 0, 0]);
    radar.add(box(2.2, 0.75, 0.04), 0x232c31, 0.1, [0, 0.42, 0.11], [0.25, 0, 0]);
    radar.add(cyl(0.15, 0.15, 0.3, 8), 'dark', 0, [0, 0, 0]);
    radarPivot = new THREE.Vector3(0, tH * 0.65 + 1.1, -L * 0.36 * 0.35);
  }
  const parts = hull.count + tur.count + gun.count + radar.count;
  return {
    hull: hull.build(), turret: tur.build(), gun: gun.build(), turretPivot, gunPivot,
    radar: radar.count ? radar.build() : undefined, radarPivot, partCount: parts,
    barrelLength: def.cls === 'mbt' ? (id === 'chally3' ? 6.6 : id === 'leclerc' ? 6.2 : id === 'leo2a8' || id === 'k2' ? 6.4 : 5.3) : def.cls === 'ifv' ? 2.9 : 3.2,
  };
}
