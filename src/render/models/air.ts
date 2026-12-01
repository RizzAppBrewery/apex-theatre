import * as THREE from 'three';
import type { VehicleDef } from '../../data/vehicles';
import { Kit, box, cyl, sphere, cone, profileY, profileZ, lathe, type CamoScheme } from './kit';
import type { Articulated } from './ground';

export interface AirArticulated extends Articulated {
  stab?: THREE.BufferGeometry;
  stabPivot?: THREE.Vector3;
}

const mirror = (pts: [number, number][]) => [...pts, ...pts.slice().reverse().map(([x, z]) => [-x, z] as [number, number])];

/** Thin lifting surface from a half-planform (x>=0, z) mirrored, thickness t. */
function wing(k: Kit, half: [number, number][], t: number, paint: 'camo' | 'camo2', y: number, z: number, dihedral = 0, heat = 0) {
  if (dihedral === 0) {
    k.add(profileY(mirror(half), t, Math.min(0.06, t * 0.3)), paint, heat, [0, y - t / 2, z]);
  } else {
    for (const s of [1, -1]) {
      const pts = half.map(([x, zz]) => [x * s, zz] as [number, number]);
      if (s < 0) pts.reverse();
      k.add(profileY([[0, pts[0][1]], ...pts, [0, pts[pts.length - 1][1]]], t, Math.min(0.05, t * 0.3)), paint, heat, [0, y - t / 2, z], [0, 0, s * dihedral]);
    }
  }
}

/** Canted vertical fin from side planform (z, y) at lateral offset. */
function fin(k: Kit, pts: [number, number][], t: number, x: number, y: number, z: number, cant: number, paint: 'camo' | 'camo2' = 'camo') {
  const g = profileZ(pts.map(([zz, yy]) => [zz, yy]), t, 0.02);
  // profileZ is in (x,y) extruded along z: rotate so the planform's first axis maps to Z
  g.rotateY(-Math.PI / 2);
  k.add(g, paint, 0.05, [x, y, z], [0, 0, cant]);
}

function missileRail(k: Kit, x: number, y: number, z: number, len: number, r: number) {
  k.add(cyl(r, r, len, 8, 'z'), 0xd7d9d4, 0, [x, y, z]);
  k.add(cone(r, r * 3, 8, 'z'), 0xd7d9d4, 0, [x, y, z + len / 2 + r * 1.5]);
  for (const s of [1, -1]) k.add(box(0.01, r * 3, r * 2.5), 0xbfc2bd, 0, [x + s * r, y, z - len / 2 + r * 1.5]);
  k.add(box(0.06, 0.12, len * 0.6), 'dark', 0, [x, y + r + 0.06, z]);
}

/** MQ-9 Reaper: slender fuselage, high-aspect wing, Y-tail, satcom hump, EO/IR ball, pusher propeller. */
function buildReaper(def: VehicleDef, camo: CamoScheme): AirArticulated {
  const [S, , L] = def.dims;
  const k = new Kit(camo), prop = new Kit(camo);
  const hz = L / 2;
  k.add(lathe([[hz, 0.05], [hz - 0.4, 0.42], [hz - 1.6, 0.58], [hz - 4, 0.55], [-hz + 2.6, 0.45], [-hz + 0.9, 0.3], [-hz + 0.4, 0.18]], 14, 1, 1.05), 'camo', 0.05);
  k.add(sphere(0.62, 14, 10), 'camo', 0.02, [0, 0.28, hz - 1.4], undefined, [1, 0.85, 1.9]); // satcom antenna bulge
  // straight, slender wing with slight dihedral and winglet fences
  wing(k, [[0, 0.55], [S * 0.18, 0.5], [S / 2, 0.25], [S / 2, -0.35], [S * 0.18, -0.55], [0, -0.6]], 0.22, 'camo', 0.1, -0.2, 0.035);
  for (const s of [1, -1]) {
    k.add(box(0.05, 0.25, 0.7), 'camo2', 0, [s * S / 2, 0.38, -0.25]);
    // two weapon stations per side: Hellfire twin rails inboard, JDAM outboard
    k.add(box(0.1, 0.3, 0.9), 'camo2', 0, [s * 2.1, -0.15, -0.15]);
    missileRail(k, s * 2.1 + 0.12, -0.45, -0.1, 1.6, 0.09);
    missileRail(k, s * 2.1 - 0.12, -0.45, -0.1, 1.6, 0.09);
    k.add(box(0.1, 0.3, 0.9), 'camo2', 0, [s * 3.6, -0.12, -0.15]);
    k.add(cyl(0.18, 0.18, 2.2, 10, 'z'), 0x5d6346, 0, [s * 3.6, -0.5, -0.1]);
    k.add(cone(0.18, 0.4, 10, 'z'), 0x5d6346, 0, [s * 3.6, -0.5, 1.15]);
  }
  // Y-tail: two canted surfaces up, ventral fin down
  for (const s of [1, -1]) fin(k, [[0, 0], [1.3, 0], [0.9, 2.1], [0.2, 2.0]], 0.08, s * 0.15, 0.1, -hz + 0.6, s * -0.78);
  fin(k, [[0, 0], [1.2, 0], [0.8, -1.3], [0.2, -1.2]], 0.08, 0, -0.2, -hz + 0.6, 0);
  // stabilised EO/IR turret (MTS-B) under the nose, landing gear, engine intake/exhaust
  k.add(sphere(0.32, 12, 10), 0x3a3d40, 0.15, [0, -0.6, hz - 1.0]);
  k.add(box(0.28, 0.18, 0.06), 'glass', 0, [0, -0.62, hz - 0.72]);
  k.add(box(0.5, 0.25, 0.9), 'camo2', 0.2, [0, 0.42, -hz * 0.35]); // NACA intake
  k.add(cyl(0.12, 0.1, 0.4, 8), 'dark', 0.9, [0.35, 0.1, -hz + 1.1], [0, 0, 0.9]); // turboprop exhaust (hot)
  for (const s of [1, -1]) {
    k.add(box(0.06, 0.7, 0.06), 'dark', 0, [s * 0.9, -0.55, -0.2], [0, 0, s * 0.35]);
    k.add(cyl(0.16, 0.16, 0.1, 10, 'x'), 'rubber', 0, [s * 1.05, -0.95, -0.2]);
  }
  k.add(box(0.06, 0.7, 0.06), 'dark', 0, [0, -0.7, hz - 2.0]);
  k.add(cyl(0.13, 0.13, 0.08, 10, 'x'), 'rubber', 0, [0, -1.05, hz - 2.0]);
  // pusher propeller: hub spinner + 4 blades
  prop.add(cone(0.22, 0.5, 12, 'z'), 'dark', 0.3, [0, 0, -0.25], [Math.PI, 0, 0]);
  for (let i = 0; i < 4; i++) prop.add(box(0.16, 1.5, 0.04), 0x2a2c2e, 0.1, [Math.sin(i * Math.PI / 2) * 0.75, Math.cos(i * Math.PI / 2) * 0.75, 0], [0, 0.25, -i * Math.PI / 2]);
  const parts = k.count + prop.count;
  return {
    hull: k.build(), turretPivot: new THREE.Vector3(), gunPivot: new THREE.Vector3(),
    prop: prop.build(), propPivot: new THREE.Vector3(0, 0, -hz + 0.2),
    canopy: new THREE.BufferGeometry(), flames: [], flameRadius: 0.2, partCount: parts,
  } as AirArticulated;
}

/** B-21 Raider: blended flying wing with a sawtooth trailing edge, buried dorsal intakes and slot exhausts. */
function buildRaider(def: VehicleDef, camo: CamoScheme): AirArticulated {
  const [S, , L] = def.dims;
  const k = new Kit(camo), canopy = new Kit(camo);
  const hz = L / 2, hs = S / 2;
  // planform: swept leading edge, double-W trailing edge
  const plan: [number, number][] = [[0, hz], [hs, -hz * 0.55], [hs * 0.92, -hz * 0.75], [hs * 0.62, -hz * 0.34], [hs * 0.36, -hz * 0.78], [hs * 0.14, -hz * 0.5], [0, -hz * 0.7]];
  k.add(profileY(mirror(plan), 0.55, 0.12), 'camo', 0.05, [0, -0.3, 0]);
  // blended centre body and cockpit hump
  k.add(lathe([[hz, 0.05], [hz - 1.5, 1.2], [hz - 4.5, 2.2], [-hz * 0.2, 2.4], [-hz * 0.55, 1.4], [-hz * 0.7, 0.3]], 16, 2.6, 0.55), 'camo', 0.05, [0, 0.05, 0]);
  canopy.add(box(2.2, 0.35, 1.3), 'glass', 0, [0, 1.05, hz - 3.4], [-0.5, 0, 0]);
  for (const s of [1, -1]) canopy.add(box(0.8, 0.3, 0.9), 'glass', 0, [s * 1.25, 0.95, hz - 3.6], [-0.45, s * 0.5, 0]);
  // buried engine intakes on the upper surface with serrated lips, slot exhausts aft (hot)
  for (const s of [1, -1]) {
    k.add(profileY([[0, 1.0], [s * 1.6, 0.3], [s * 1.6, -2.2], [0, -2.6]], 0.55, 0.06), 'camo2', 0.15, [s * 2.2, 0.25, hz * 0.05]);
    k.add(box(1.4, 0.32, 0.06), 0x0b0c0d, 0, [s * 2.9, 0.62, hz * 0.05 + 0.8], [-0.4, 0, 0]);
    k.add(box(2.4, 0.18, 1.6), 'dark', 0.95, [s * 2.6, 0.08, -hz * 0.55], [0.1, 0, 0]);
    k.add(box(2.2, 0.05, 0.9), 0x2a1408, 1, [s * 2.6, 0.18, -hz * 0.62]);
    // control surface lines (elevons) along the trailing edge
    k.add(box(hs * 0.3, 0.06, 0.9), 'camo2', 0, [s * hs * 0.72, -0.05, -hz * 0.56], [0, s * -0.55, 0]);
    k.add(box(hs * 0.18, 0.06, 0.8), 'camo2', 0, [s * hs * 0.26, -0.05, -hz * 0.62], [0, s * 0.55, 0]);
    // landing gear doors and weapon bay doors on the belly
    k.add(box(1.0, 0.05, 2.6), 'camo2', 0, [s * 3.4, -0.6, 0.5]);
    k.add(box(1.4, 0.05, 4.8), 'camo2', 0, [s * 0.8, -0.62, -0.6]);
  }
  k.add(box(0.8, 0.05, 1.6), 'camo2', 0, [0, -0.6, hz - 4.2]); // nose gear door
  k.add(box(0.6, 0.08, 0.6), 0x34383c, 0.1, [0, 1.25, hz * 0.05]); // satcom aperture
  k.add(box(0.7, 0.1, 0.25), 0x34383c, 0.1, [0, -0.62, hz - 2.2]); // low-probability-of-intercept radar window
  const parts = k.count + canopy.count;
  return {
    hull: k.build(), turretPivot: new THREE.Vector3(), gunPivot: new THREE.Vector3(),
    canopy: canopy.build(), flames: [new THREE.Vector3(2.6, 0.1, -hz * 0.66), new THREE.Vector3(-2.6, 0.1, -hz * 0.66)], flameRadius: 0.5,
    partCount: parts,
  } as AirArticulated;
}

export function buildAir(def: VehicleDef, camo: CamoScheme): AirArticulated {
  if (def.air?.heli) return buildHeli(def, camo);
  if (def.id === 'mq9') return buildReaper(def, camo);
  if (def.id === 'b21') return buildRaider(def, camo);
  const [S, , L] = def.dims;
  const k = new Kit(camo), stab = new Kit(camo), canopy = new Kit(camo);
  const id = def.id;
  const hz = L / 2;
  const flames: THREE.Vector3[] = [];
  let flameR = 0.45;
  let stabPivot = new THREE.Vector3(0, 0, -hz * 0.78);

  if (id === 'a10c') {
    // straight-wing CAS jet: round fuselage, high-mounted twin podded engines, twin-tail H stabiliser
    k.add(lathe([[hz, 0.05], [hz - 0.6, 0.45], [hz - 2.5, 0.85], [hz - 5, 0.95], [-hz + 3.5, 0.85], [-hz + 0.8, 0.4], [-hz, 0.2]], 14, 1, 1.1), 'camo', 0.05);
    wing(k, [[0, 1.4], [S / 2, 0.9], [S / 2, -0.6], [0, -1.6]], 0.42, 'camo', -0.55, 0.3, 0.06);
    for (const s of [1, -1]) {
      k.add(cyl(0.7, 0.62, 3.2, 14, 'z'), 'camo2', 0.4, [s * 1.6, 0.9, -hz * 0.42]);
      k.add(cyl(0.55, 0.55, 0.4, 14, 'z'), 'dark', 0.2, [s * 1.6, 0.9, -hz * 0.42 + 1.65]);
      k.add(cyl(0.45, 0.4, 0.5, 12, 'z'), 'dark', 1, [s * 1.6, 0.9, -hz * 0.42 - 1.75]);
      k.add(box(0.25, 0.7, 1.4), 'camo', 0.05, [s * 1.2, 0.5, -hz * 0.42]);
      fin(k, [[0, 0], [1.6, 0], [1.3, 2.5], [0.1, 2.3]], 0.12, s * 2.85, -0.1, -hz + 0.2, 0);
      // pylons & ordnance
      for (const px of [2.4, 3.4, 4.6]) {
        k.add(box(0.12, 0.35, 1.2), 'camo2', 0, [s * px, -0.95, 0.4]);
        missileRail(k, s * px, -1.35, 0.4, px > 4 ? 2.5 : 3.6, px > 4 ? 0.13 : 0.2);
      }
    }
    stab.add(box(5.6, 0.12, 1.5), 'camo', 0.02, [0, 0, 0]);
    stabPivot = new THREE.Vector3(0, 0.2, -hz + 0.9);
    k.add(cyl(0.12, 0.12, 1.4, 8, 'z'), 'dark', 0.6, [0, -0.35, hz + 0.3]); // GAU-8 muzzle
    for (let i = 0; i < 7; i++) k.add(cyl(0.025, 0.025, 1.4, 4, 'z'), 'dark', 0.6, [Math.cos(i) * 0.08, -0.35 + Math.sin(i) * 0.08, hz + 0.3]);
    canopy.add(sphere(0.55, 12, 8), 'glass', 0, [0, 0.75, hz - 3.2], undefined, [1, 0.9, 2]);
    flames.push(new THREE.Vector3(1.6, 0.9, -hz * 0.42 - 2.1), new THREE.Vector3(-1.6, 0.9, -hz * 0.42 - 2.1));
    flameR = 0.35;
  } else {
    // fast jets
    const stealth = id === 'f35a' || id === 'f22a' || id === 'su57';
    const seg = stealth ? 8 : 14;
    const fr = id === 'su57' ? 0.95 : id === 'f22a' ? 1.05 : id === 'f35a' ? 1.1 : id === 'fa18e' ? 0.95 : 0.9;
    k.add(lathe([[hz, 0.02], [hz - 1.2, fr * 0.35], [hz - 3.2, fr * 0.7], [hz - 5.5, fr], [-hz + 3, fr * 0.95], [-hz + 0.9, fr * 0.7], [-hz, fr * 0.55]], seg, 1.35, 0.75), 'camo', 0.05);
    // chines / LERX blended forward
    k.add(profileY(mirror([[0.1, hz - 2.5], [fr * 1.6, hz - 7], [fr * 1.8, -hz * 0.1], [0.1, -hz * 0.1]]), 0.22, 0.05), 'camo2', 0.05, [0, -0.15, 0]);
    // intakes
    if (id === 'typhoon') {
      k.add(box(1.4, 0.8, 3.2), 'camo2', 0.1, [0, -fr * 0.75, hz * 0.18], [0.05, 0, 0]);
      k.add(box(1.2, 0.6, 0.1), 0x0b0c0d, 0, [0, -fr * 0.75, hz * 0.18 + 1.6]);
    } else {
      for (const s of [1, -1]) {
        const ix = s * fr * (id === 'su57' ? 1.5 : 1.35);
        k.add(profileY([[0, 1.7], [0.55, 1.4], [0.55, -1.6], [0, -1.6]].map(([x, z]) => [x * s, z] as [number, number]), 0.9, 0.04), 'camo2', 0.1, [ix, id === 'su57' ? -0.8 : -0.4, hz * 0.18]);
        k.add(box(0.5, 0.75, 0.06), 0x0b0c0d, 0, [ix + s * 0.27, (id === 'su57' ? -0.8 : -0.4) + 0.45, hz * 0.18 + 1.68], [0, s * 0.25, 0]);
      }
    }
    // wings
    if (id === 'typhoon') wing(k, [[0, 2.5], [S / 2, -3.4], [S / 2, -4.4], [0, -5.2]], 0.3, 'camo', -0.1, 0);
    else if (id === 'fa18e') wing(k, [[0, 2.4], [S / 2 * 0.62, -0.4], [S / 2, -0.9], [S / 2, -2.1], [0, -3.4]], 0.32, 'camo', -0.08, 0);
    else if (id === 'f35a') wing(k, [[0, 2.2], [S / 2, -2.0], [S / 2, -3.2], [0, -3.6]], 0.3, 'camo', -0.05, 0);
    else if (id === 'f22a') wing(k, [[0, 3.0], [S / 2, -2.4], [S / 2, -3.6], [0, -4.6]], 0.32, 'camo', -0.05, 0);
    else wing(k, [[0, 3.4], [S / 2, -2.2], [S / 2, -3.5], [0, -4.4]], 0.32, 'camo', -0.05, 0);
    // tails
    if (id === 'typhoon') {
      fin(k, [[0, 0], [3.4, 0], [1.4, 3.6], [0.4, 3.6]], 0.14, 0, fr * 0.6, -hz + 0.6, 0);
      for (const s of [1, -1]) k.add(profileY([[0, 0.9], [s * 1.6, -0.4], [s * 1.6, -0.8], [0, -0.6]], 0.08, 0.02), 'camo', 0, [0, 0.1, hz - 3.6]); // canards
    } else {
      const cant = id === 'f22a' ? 0.48 : id === 'f35a' ? 0.42 : id === 'fa18e' ? 0.36 : 0.28;
      const tx = id === 'su57' ? fr * 1.5 : fr * 1.0;
      for (const s of [1, -1]) fin(k, [[0, 0], [2.6, 0], [1.2, 2.6], [0.2, 2.6]], 0.12, s * tx, fr * 0.4, -hz + (id === 'su57' ? 2.2 : 0.9), s * cant, 'camo');
      // all-moving horizontal stabilators (articulated)
      stab.add(profileY(mirror([[fr * 0.9, 1.1], [fr * 0.9 + 2.3, -0.8], [fr * 0.9 + 2.3, -1.4], [fr * 0.9, -1.3]]), 0.12, 0.03), 'camo', 0.02, [0, -0.06, 0]);
      stabPivot = new THREE.Vector3(0, 0, -hz + 1.3);
      if (id === 'su57') {
        // LEVCONs & tail sting
        for (const s of [1, -1]) k.add(profileY([[0, 0.6], [s * 1.6, -0.8], [s * 1.4, -1.2], [0, -1]], 0.1, 0.02), 'camo2', 0, [s * fr * 1.1, -0.05, hz - 6.5]);
        k.add(lathe([[0, 0.45], [-2.5, 0.25], [-3.2, 0.05]], 8), 'camo', 0.3, [0, 0.1, -hz + 0.5]);
      }
    }
    // engines / nozzles
    const twin = id !== 'f35a';
    const nx = id === 'su57' ? fr * 1.5 : fr * 0.6;
    for (const s of twin ? [1, -1] : [0]) {
      if (id === 'f22a') {
        k.add(box(1.0, 0.7, 1.4), 'dark', 0.95, [s * nx, -0.05, -hz - 0.4]); // 2D thrust-vectoring nozzles
        k.add(box(0.8, 0.5, 0.05), 0x2a1408, 1, [s * nx, -0.05, -hz - 1.1]);
      } else {
        k.add(cyl(id === 'f35a' ? 0.75 : 0.55, id === 'f35a' ? 0.65 : 0.48, 1.5, 14, 'z'), 'metal', 0.95, [s * nx, -0.05, -hz - 0.4]);
        k.add(cyl(id === 'f35a' ? 0.6 : 0.45, id === 'f35a' ? 0.6 : 0.45, 0.06, 14, 'z'), 0x2a1408, 1, [s * nx, -0.05, -hz - 1.15]);
      }
      flames.push(new THREE.Vector3(s * nx, -0.05, -hz - 1.2));
    }
    flameR = id === 'f35a' ? 0.6 : 0.45;
    // canopy, IRST / EOTS sensor, pitot, gear doors, weapons
    canopy.add(sphere(0.62, 14, 8), 'glass', 0, [0, fr * 0.65, hz - 3.6], undefined, [1, 0.8, 2.6]);
    k.add(box(0.06, 0.1, 0.8), 'dark', 0, [0, fr * 0.58, hz - 5.9]);
    if (id === 'f35a') k.add(box(0.45, 0.25, 0.7), 0x3a2e1a, 0.1, [0, -fr * 0.75, hz - 3.2]); // EOTS window
    if (id === 'fa18e') {
      // big LEX strakes, retractable refuelling probe, tailhook, wing-fold lines, centreline tank, catapult launch bar
      for (const s of [1, -1]) k.add(profileY([[0, 1.2], [s * 1.0, -1.2], [s * 1.2, -4.5], [0, -4.8]], 0.12, 0.03), 'camo', 0.02, [s * fr * 0.9, 0.05, hz - 3.6]);
      k.add(cyl(0.05, 0.05, 1.4, 6, 'z'), 'metal', 0, [0.55, fr * 0.55, hz - 2.4], [0.1, 0, 0]);
      k.add(box(0.08, 0.08, 2.0), 'dark', 0, [0, -fr * 0.7, -hz + 1.6], [0.25, 0, 0]);
      for (const s of [1, -1]) k.add(box(0.04, 0.34, 2.2), 'camo2', 0, [s * S / 2 * 0.62, -0.04, -1.2]);
      k.add(cyl(0.38, 0.38, 3.6, 12, 'z'), 'camo2', 0, [0, -fr * 1.1, 0.2]);
      k.add(box(0.08, 0.06, 0.9), 'dark', 0, [0, -fr * 1.2, hz - 4.6], [0.4, 0, 0]);
    }
    if (id === 'su57' || id === 'typhoon') k.add(sphere(0.18, 8, 6), 0x3a3220, 0.1, [0.4, fr * 0.6, hz - 2.4]);
    k.add(cyl(0.03, 0.03, 1.2, 6, 'z'), 'metal', 0, [0, 0, hz + 0.5]);
    k.add(box(0.9, 0.05, 2.8), 'camo2', 0, [0, -fr * 0.76, -hz * 0.05]); // weapon bay doors
    if (!stealth) for (const s of [1, -1]) {
      missileRail(k, s * S / 2 * 0.95, -0.1, -2.6, 2.9, 0.08); // wingtip rails
      missileRail(k, s * S / 2 * 0.55, -0.55, -1.2, 3.6, 0.1);
      k.add(box(0.1, 0.3, 1.4), 'camo2', 0, [s * S / 2 * 0.55, -0.3, -1.2]);
    }
  }
  const partCount = k.count + stab.count + canopy.count;
  return {
    hull: k.build(),
    turretPivot: new THREE.Vector3(), gunPivot: new THREE.Vector3(),
    stab: stab.count ? stab.build() : undefined, stabPivot,
    canopy: canopy.build(), flames, flameR, partCount,
  } as AirArticulated;
}

/** Ka-52: side-by-side armoured cockpit, coaxial contra-rotating rotors, twin fins, side-mounted 2A42. */
function buildKa52(def: VehicleDef, camo: CamoScheme): AirArticulated {
  const [, H, L] = def.dims;
  const k = new Kit(camo), lower = new Kit(camo), upper = new Kit(camo), gun = new Kit(camo), canopy = new Kit(camo);
  const hz = L / 2;
  // wide fuselage: side-by-side cockpit makes the nose broad and rounded
  k.add(lathe([[hz * 0.95, 0.15], [hz * 0.85, 0.7], [hz * 0.55, 1.15], [hz * 0.1, 1.2], [-hz * 0.25, 1.05], [-hz * 0.45, 0.55]], 14, 1.05, 1.0), 'camo', 0.05);
  k.add(sphere(0.45, 12, 8), 'dark', 0.1, [0, 0.35, hz * 0.97], undefined, [1, 0.8, 0.7]); // radome (Arbalet radar)
  canopy.add(sphere(1.0, 14, 10), 'glass', 0, [0, 0.95, hz * 0.55], undefined, [1.0, 0.65, 1.5]);
  k.add(box(1.9, 0.08, 0.06), 'camo2', 0, [0, 1.38, hz * 0.42]); // canopy frame bow
  // tail boom, twin vertical fins on a tailplane, tail bumper
  k.add(cyl(0.3, 0.55, hz * 0.85, 10, 'z'), 'camo', 0.05, [0, 0.35, -hz * 0.62]);
  k.add(box(3.0, 0.1, 0.9), 'camo', 0, [0, 0.4, -hz + 0.8]);
  for (const s of [1, -1]) fin(k, [[0, 0], [1.2, 0], [0.8, 1.9], [0.1, 1.7]], 0.12, s * 1.5, 0.1, -hz + 0.5, s * -0.1);
  k.add(box(0.1, 0.4, 0.1), 'dark', 0, [0, -0.15, -hz + 0.6]);
  // engines with IR suppressor exhausts (hot), stub wings with three pylons a side
  for (const s of [1, -1]) {
    k.add(cyl(0.45, 0.42, 2.4, 12, 'z'), 'camo2', 0.4, [s * 0.9, 1.15, -0.4]);
    k.add(box(0.5, 0.45, 0.9), 'dark', 1, [s * 1.1, 1.1, -1.9], [0, s * 0.45, 0]);
    k.add(box(2.3, 0.14, 1.0), 'camo', 0, [s * 1.6, 0.2, 0.0]);
    k.add(box(0.15, 0.4, 0.5), 'dark', 0, [s * 2.6, 0.0, 0.0]); // wingtip EW pod
    for (const off of [1.1, 2.0]) {
      k.add(box(0.12, 0.4, 0.45), 'dark', 0, [s * off, -0.05, 0.05]);
      k.add(cyl(0.22, 0.22, 2.0, 10, 'z'), 0x55584a, 0, [s * off, -0.45, 0.15]); // Vikhr 6-round launcher
      k.add(cyl(0.2, 0.2, 0.05, 10, 'z'), 'dark', 0, [s * off, -0.45, 1.16]);
    }
    k.add(cyl(0.06, 0.06, 1.3, 8, 'z'), 0xd7d9d4, 0, [s * 2.7, -0.35, 0.2]); // Igla
    k.add(box(0.1, 0.8, 0.1), 'dark', 0, [s * 1.0, -0.75, hz * 0.3]);
    k.add(cyl(0.26, 0.26, 0.2, 10, 'x'), 'rubber', 0, [s * 1.0, -1.2, hz * 0.3]);
  }
  k.add(cyl(0.2, 0.2, 0.15, 8, 'x'), 'rubber', 0, [0, -0.3, -hz * 0.45]);
  // GOES-451 sensor ball under the nose
  k.add(sphere(0.32, 10, 8), 'dark', 0.15, [0, -0.45, hz * 0.6]);
  // rotor mast with two hubs
  k.add(cyl(0.2, 0.24, 1.6, 8), 'dark', 0.2, [0, 1.7 + 0.6, 0]);
  for (const kit of [lower, upper]) {
    kit.add(cyl(0.3, 0.3, 0.25, 10), 'dark', 0.1);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      kit.add(box(0.5, 0.06, 6.9), 0x2a2d28, 0, [Math.sin(a) * 3.55, 0, Math.cos(a) * 3.55], [0, a, 0.05]);
    }
  }
  // starboard-side semi-fixed 2A42 30 mm
  gun.add(box(0.45, 0.4, 1.4), 'camo2', 0.2, [0, 0, 0.2]);
  gun.add(cyl(0.05, 0.05, 2.2, 8, 'z'), 'dark', 0.7, [0, 0, 1.9]);
  gun.add(cyl(0.08, 0.08, 0.3, 8, 'z'), 'dark', 0.8, [0, 0, 3.0]);
  const parts = k.count + lower.count + upper.count + gun.count + canopy.count;
  return {
    hull: k.build(), gun: gun.build(), turretPivot: new THREE.Vector3(-0.95, -0.35, hz * 0.2), gunPivot: new THREE.Vector3(),
    rotor: lower.build(), rotorPivot: new THREE.Vector3(0, H * 0.5 + 0.2, 0),
    rotor2: upper.build(), rotor2Pivot: new THREE.Vector3(0, H * 0.5 + 1.25, 0),
    canopy: canopy.build(), partCount: parts, flames: [], barrelLength: 3.1,
  };
}

function buildHeli(def: VehicleDef, camo: CamoScheme): AirArticulated {
  if (def.air?.coaxial) return buildKa52(def, camo);
  const [, H, L] = def.dims;
  const k = new Kit(camo), rotor = new Kit(camo), tail = new Kit(camo), gun = new Kit(camo), canopy = new Kit(camo);
  const hz = L / 2;
  // fuselage: narrow tandem-seat body via lathe flattened sideways
  k.add(lathe([[hz * 0.62, 0.15], [hz * 0.5, 0.75], [hz * 0.15, 1.05], [-hz * 0.18, 1.0], [-hz * 0.32, 0.6], [-hz * 0.4, 0.3]], 12, 0.75, 1.1), 'camo', 0.05, [0, 0, 0]);
  // tail boom & fins
  k.add(cyl(0.28, 0.48, hz * 0.62, 10, 'z'), 'camo', 0.05, [0, 0.25, -hz * 0.65]);
  fin(k, [[0, 0], [1.4, 0], [0.9, 2.4], [0.1, 2.2]], 0.14, 0, 0.3, -hz + 0.6, 0);
  k.add(box(3.2, 0.1, 0.9), 'camo', 0, [0, 0.3, -hz + 0.8]);
  // engine nacelles (hot exhaust), stub wings with Hellfire racks
  for (const s of [1, -1]) {
    k.add(cyl(0.45, 0.42, 2.2, 12, 'z'), 'camo2', 0.4, [s * 0.85, 0.95, -0.3]);
    k.add(box(0.5, 0.35, 0.5), 'dark', 1, [s * 1.0, 1.0, -1.55], [0, s * 0.6, 0]);
    k.add(box(1.9, 0.12, 0.9), 'camo', 0, [s * 1.4, 0.15, 0.1]);
    for (const off of [0.9, 1.9]) {
      k.add(box(0.12, 0.45, 0.4), 'dark', 0, [s * off, -0.15, 0.1]);
      for (let i = 0; i < 4; i++) k.add(cyl(0.09, 0.09, 1.6, 8, 'z'), 0x5a5c4c, 0, [s * off + (i % 2 ? 0.11 : -0.11), -0.4 - (i > 1 ? 0.2 : 0), 0.2]);
    }
    k.add(cyl(0.07, 0.07, 1.3, 8, 'z'), 0xd7d9d4, 0, [s * 2.4, 0.08, 0.2]); // Stinger
  }
  // landing gear
  for (const s of [1, -1]) {
    k.add(box(0.08, 0.9, 0.08), 'dark', 0, [s * 1.1, -0.95, hz * 0.18]);
    k.add(cyl(0.28, 0.28, 0.2, 10, 'x'), 'rubber', 0, [s * 1.1, -1.4, hz * 0.18]);
  }
  k.add(cyl(0.18, 0.18, 0.15, 8, 'x'), 'rubber', 0, [0, -0.2, -hz + 0.5]);
  // mast & Longbow radar dome
  k.add(cyl(0.18, 0.22, 0.9, 8), 'dark', 0.2, [0, 1.55, 0]);
  k.add(sphere(0.55, 12, 8), 0x55594d, 0.1, [0, H * 0.5 + 0.55, 0], undefined, [1, 0.55, 1]);
  // nose sensor turret (TADS/PNVS)
  k.add(sphere(0.38, 10, 8), 'dark', 0.15, [0, -0.05, hz * 0.66]);
  k.add(box(0.5, 0.25, 0.1), 'glass', 0, [0, 0, hz * 0.7]);
  canopy.add(box(0.85, 0.7, 2.6), 'glass', 0, [0, 0.85, hz * 0.32], [0.18, 0, 0]);
  // main rotor: hub + 4 blades
  rotor.add(cyl(0.32, 0.32, 0.3, 10), 'dark', 0.1);
  for (let i = 0; i < 4; i++) rotor.add(box(0.55, 0.06, 7.2), 0x2a2d28, 0, [Math.sin((i * Math.PI) / 2) * 3.7, 0, Math.cos((i * Math.PI) / 2) * 3.7], [0, (i * Math.PI) / 2, 0.06]);
  // tail rotor (X-config)
  tail.add(cyl(0.12, 0.12, 0.2, 8, 'x'), 'dark', 0.1);
  for (let i = 0; i < 4; i++) tail.add(box(0.05, 1.4, 0.2), 0x2a2d28, 0, [0.12, Math.cos((i * Math.PI) / 2) * 0.7, Math.sin((i * Math.PI) / 2) * 0.7], [(i * Math.PI) / 2, 0, 0]);
  // chin M230 chain gun
  gun.add(box(0.4, 0.35, 0.6), 'dark', 0.2, [0, 0, 0]);
  gun.add(cyl(0.05, 0.05, 1.7, 8, 'z'), 'dark', 0.7, [0, -0.05, 1.0]);
  gun.add(cyl(0.08, 0.08, 0.3, 8, 'z'), 'dark', 0.8, [0, -0.05, 1.8]);
  const parts = k.count + rotor.count + tail.count + gun.count + canopy.count;
  return {
    hull: k.build(), turret: undefined, gun: gun.build(), turretPivot: new THREE.Vector3(0, -0.6, hz * 0.55), gunPivot: new THREE.Vector3(),
    rotor: rotor.build(), rotorPivot: new THREE.Vector3(0, H * 0.5 + 0.2, 0),
    tailRotor: tail.build(), tailRotorPivot: new THREE.Vector3(0.25, 1.5, -hz + 0.4),
    canopy: canopy.build(), partCount: parts, flames: [], barrelLength: 1.9,
  };
}
