import * as THREE from 'three';
import type { VehicleDef } from '../../data/vehicles';
import { Kit, box, cyl, sphere, cone, lathe, profileY, profileX, loftHull, boxGrid, type CamoScheme } from './kit';
import type { Articulated } from './ground';
import { DECK_Y, CAT_START, CAT_LEN, LAND_ORIGIN, LAND_ANGLE, LAND_HALF_W } from '../../sim/vehicles/naval/carrier';

const HULL_RED = 0x5a2a26;
const DECK = 0x4b5054;

function ciwsMount(k: Kit, big = false) {
  k.add(cyl(0.9, 1.1, 1.2, 12), 0xb9bec1, 0.05, [0, 0.6, 0]);
  k.add(sphere(big ? 1.2 : 1.0, 12, 10), 0xe3e6e8, 0, [0, 2.0, -0.2], undefined, [0.9, 1.15, 0.9]);
  k.add(cyl(0.22, 0.22, 2.4, 8, 'z'), 'dark', 0.6, [0, 1.4, 1.4]);
  k.add(box(1.4, 0.8, 1.2), 0xb9bec1, 0.05, [0, 1.1, -0.6]);
}

function gunTurret(k: Kit, w: number, h: number, l: number, faceted: boolean) {
  if (faceted) k.add(profileY([[0, l * 0.62], [w / 2, l * 0.15], [w / 2, -l / 2], [-w / 2, -l / 2], [-w / 2, l * 0.15]], h, 0.08), 'camo', 0.1);
  else {
    k.add(cyl(w / 2, w / 2, h * 0.6, 16), 'camo', 0.1, [0, h * 0.3, 0]);
    k.add(sphere(w / 2, 16, 8), 'camo', 0.1, [0, h * 0.6, 0], undefined, [1, 0.6, 1]);
  }
}

function arrayFace(k: Kit, size: number, x: number, y: number, z: number, yaw: number) {
  k.add(box(size, size, 0.4), 0x5c656b, 0.25, [x, y, z], [0.18, yaw, 0]);
  k.add(box(size * 0.9, size * 0.9, 0.05), 0x2c3439, 0.2, [x + Math.sin(yaw) * 0.22, y, z + Math.cos(yaw) * 0.22], [0.18, yaw, 0]);
}

const SUB_BLACK = 0x17191b;

/** Virginia-class SSN: anechoic-tiled pressure hull, faired sail with photonics masts, X-stern, pump-jet. */
function buildSubmarine(def: VehicleDef, camo: CamoScheme): Articulated {
  const [B, , L] = def.dims;
  const k = new Kit(camo), radar = new Kit(camo);
  const hz = L / 2, R = B / 2, cy = -2.0;
  k.add(lathe([[hz, 0.3], [hz - 3, R * 0.62], [hz - 9, R * 0.95], [hz - 16, R], [-hz + 30, R], [-hz + 14, R * 0.72], [-hz + 4, R * 0.32], [-hz + 1, R * 0.2]], 20), SUB_BLACK, 0.05, [0, cy, 0]);
  k.add(box(B * 0.42, 0.25, L * 0.62), 0x1f2224, 0, [0, cy + R - 0.05, hz * 0.05]); // flat walking deck
  // sail (bridge fin) with rounded leading edge and fillet
  k.add(profileY([[0, 4.2], [0.9, 3.2], [1.0, -3.6], [0.4, -4.6], [-0.4, -4.6], [-1.0, -3.6], [-0.9, 3.2]], 7.0, 0.2), SUB_BLACK, 0.05, [0, cy + R - 0.2, hz * 0.4]);
  k.add(box(2.6, 0.8, 9), SUB_BLACK, 0.05, [0, cy + R + 0.2, hz * 0.4 - 0.4]);
  // photonics masts, ESM mast, snorkel exhaust (hot when running at periscope depth)
  for (const [x, h] of [[0.3, 2.4], [-0.3, 2.0], [0, 1.4]] as const) k.add(cyl(0.18, 0.22, h, 8), 0x2a2d30, 0.05, [x, cy + R + 6.8 + h / 2, hz * 0.4 + 1.2 - x * 4]);
  k.add(box(0.5, 0.5, 0.5), 'dark', 0.9, [0, cy + R + 6.9, hz * 0.4 - 3]);
  // retractable bow planes, X-configured stern control surfaces with end-plates, pump-jet shroud
  for (const s of [1, -1]) k.add(profileY([[0, 1.4], [s * 3.4, 0.6], [s * 3.4, -0.8], [0, -1.4]], 0.25, 0.05), SUB_BLACK, 0, [s * R * 0.7, cy + R * 0.5, hz - 14]);
  for (const a of [0.78, 2.36, -0.78, -2.36]) {
    const g = profileY([[0, 2.2], [3.8, 0.4], [3.8, -1.6], [0, -2.4]], 0.3, 0.05);
    g.rotateZ(a);
    k.add(g, SUB_BLACK, 0, [Math.cos(a) * 1.2, cy + Math.sin(a) * 1.2, -hz + 9]);
    k.add(box(0.2, 1.6, 2.4), SUB_BLACK, 0, [Math.cos(a) * 5.2, cy + Math.sin(a) * 5.2, -hz + 8.6], [0, 0, a]);
  }
  k.add(cyl(2.1, 1.9, 4.2, 18, 'z'), 0x202325, 0.6, [0, cy, -hz + 2.6]); // pump-jet shroud
  k.add(cone(1.1, 2.4, 12, 'z'), 0x2a2d30, 0.6, [0, cy, -hz + 0.2], [Math.PI, 0, 0]);
  // Virginia Payload Module hatches (Tomahawk), four bow torpedo-tube shutters, towed-array fairing
  k.add(boxGrid(2, 1, 2.4, 0.15, 2.4, 0.4), 0x2a2d30, 0, [0, cy + R + 0.1, hz - 12]);
  for (const [x, y] of [[1.4, -0.6], [-1.4, -0.6], [1.4, -2.4], [-1.4, -2.4]] as const) k.add(box(0.9, 0.7, 0.1), 'dark', 0, [x * R * 0.55, cy + y, hz - 6], [0, x > 0 ? 0.5 : -0.5, 0]);
  k.add(cyl(0.2, 0.2, L * 0.55, 6, 'z'), 0x222426, 0, [-R * 0.95, cy - 1.2, -hz * 0.1]);
  radar.add(box(0.9, 0.3, 0.2), 0x2a2d30, 0.05); // rotating ESM head on the sail
  const parts = k.count + radar.count;
  return {
    hull: k.build(), turret: new THREE.BufferGeometry(), gun: new THREE.BufferGeometry(), turretPivot: new THREE.Vector3(), gunPivot: new THREE.Vector3(),
    radar: radar.build(), radarPivot: new THREE.Vector3(0, cy + R + 9.6, hz * 0.4 + 1.5), barrelLength: 0, partCount: parts,
  };
}

/** Gerald R. Ford CVN: hull, angled flight deck, EMALS tracks, aft-set island with SPY-6 faces, parked air wing. */
function buildCarrier(def: VehicleDef, camo: CamoScheme): Articulated {
  const L = def.dims[2];
  const draft = def.naval!.draft;
  const hz = L / 2;
  const k = new Kit(camo), radar = new Kit(camo), ciws = new Kit(camo);
  const hullTop = DECK_Y - 2.2;
  k.add(loftHull([
    [-hz + 4, 19, hullTop, -draft * 0.3, 0.95],
    [-hz * 0.7, 20.5, hullTop, -draft * 0.85, 0.7],
    [0, 20.5, hullTop, -draft, 0.55],
    [hz * 0.55, 19.5, hullTop, -draft * 0.9, 0.6],
    [hz * 0.85, 12, hullTop, -draft * 0.7, 0.85],
    [hz - 4, 2, hullTop, -draft * 0.3, 1],
  ], 14), (_x, y, _z, camoAt) => (y < -0.4 ? new THREE.Color(HULL_RED) : y < 0.2 ? new THREE.Color(0x1d1f20) : camoAt(false)), 0.05);
  // flight deck with the port sponson that carries the angled deck
  const deck: [number, number][] = [[-36, -hz + 6], [-38, hz * 0.62], [-22, hz], [6, hz], [22, hz * 0.7], [39, hz * 0.32], [39, -hz * 0.4], [30, -hz + 6]];
  k.add(profileY(deck, 2.2, 0.3), DECK, 0, [0, hullTop, 0]);
  for (const sx of [-30, 32]) k.add(box(10, hullTop - 4, 120), 'camo', 0.05, [sx, (hullTop + 4) / 2 + 2, sx < 0 ? 10 : -10]); // sponsons
  // deck markings: angled-deck centreline and edges, foul lines, catapult tracks
  const paint = (x: number, z: number, w: number, l: number, yaw: number, c: number) => k.add(box(w, 0.06, l), c, 0, [x, DECK_Y + 0.02, z], [0, yaw, 0]);
  const sa = Math.sin(LAND_ANGLE), ca = Math.cos(LAND_ANGLE);
  for (const off of [0, -LAND_HALF_W, LAND_HALF_W]) {
    const len = 190;
    const cx = LAND_ORIGIN.x + sa * len / 2 + ca * off, cz = LAND_ORIGIN.z + ca * len / 2 - sa * off;
    paint(cx, cz, off === 0 ? 0.8 : 0.5, len, LAND_ANGLE, off === 0 ? 0xf0f0e8 : 0xe8c547);
  }
  for (let i = 0; i < 4; i++) paint(LAND_ORIGIN.x + sa * (14 + i * 12), LAND_ORIGIN.z + ca * (14 + i * 12), 34, 0.35, LAND_ANGLE, 0x9a9d9f); // arresting wires
  for (const x of [CAT_START.x, -CAT_START.x]) {
    paint(x, CAT_START.z + CAT_LEN / 2, 0.7, CAT_LEN, 0, 0x2b2e30);
    k.add(box(5, 1.8, 0.3), 0x6d7378, 0, [x, DECK_Y + 0.9, CAT_START.z - 6], [-0.6, 0, 0]); // jet blast deflector
  }
  // island: starboard, aft of midships, with SPY-6 (EASR) faces and mast
  const ix = -30, iz = -hz * 0.2;
  k.add(profileY([[-5, 14], [5, 14], [5.5, -14], [-5.5, -14]], 16, 0.2), 'camo', 0.1, [ix, DECK_Y, iz]);
  k.add(profileY([[-4, 9], [4, 9], [4.4, -9], [-4.4, -9]], 8, 0.15), 'camo2', 0.1, [ix, DECK_Y + 16, iz]);
  k.add(box(9, 1.6, 0.2), 'glass', 0, [ix, DECK_Y + 21, iz + 9.1], [-0.2, 0, 0]);
  arrayFace(k, 4.2, ix, DECK_Y + 13, iz + 14.3, 0);
  arrayFace(k, 4.2, ix + 5.6, DECK_Y + 13, iz - 6, Math.PI / 2);
  arrayFace(k, 4.2, ix - 5.6, DECK_Y + 13, iz - 6, -Math.PI / 2);
  k.add(cyl(0.6, 0.9, 12, 8), 'camo2', 0.05, [ix, DECK_Y + 30, iz - 2]);
  k.add(box(8, 0.3, 0.4), 'camo2', 0, [ix, DECK_Y + 33, iz - 2]);
  k.add(box(1.8, 1.2, 1.8), 'dark', 0.4, [ix, DECK_Y + 24.6, iz - 9]); // exhaust uptake (nuclear: warm, not hot)
  // deck-edge elevators, RAM/ESSM launchers on the sponsons, ship's boats
  for (const [x, z] of [[-38, -20], [-38, 40], [38, -60]] as const) k.add(box(16, 0.4, 20), 0x41464a, 0, [x + Math.sign(x) * 4, DECK_Y - 1.4, z]);
  for (const [x, z] of [[33, hz - 20], [-34, -hz + 18]] as const) {
    k.add(box(2.6, 2.2, 3.4), 0xb9bec1, 0.05, [x, DECK_Y - 3, z]);
    k.add(boxGrid(3, 3, 0.4, 0.4, 0.05, 0.08), 'dark', 0, [x, DECK_Y - 2.8, z + 1.72]);
  }
  for (const [x, z] of [[34, -hz + 30], [-35, hz - 40]] as const) k.add(boxGrid(2, 2, 1.0, 1.4, 1.0, 0.1), 0xb9bec1, 0.05, [x, DECK_Y - 3, z]);
  // parked air wing: simple jets and an E-2D along the starboard side
  for (let i = 0; i < 5; i++) {
    const z = -hz * 0.55 + i * 16, x = -24;
    k.add(box(1.4, 1.2, 13), 0x8e979e, 0, [x, DECK_Y + 1.6, z], [0, 0.7, 0]);
    k.add(box(7.8, 0.2, 3.4), 0x8e979e, 0, [x, DECK_Y + 1.5, z], [0, 0.7, 0]); // folded wings
  }
  k.add(box(1.8, 1.8, 17), 0x9ba3a9, 0, [-20, DECK_Y + 2.2, hz * 0.32], [0, 0.4, 0]);
  k.add(cyl(3.6, 3.6, 0.6, 16), 0x9ba3a9, 0, [-20, DECK_Y + 4.8, hz * 0.32]); // rotodome
  // rotating radar on the island mast, Phalanx on the aft sponson
  radar.add(box(5.2, 1.4, 0.6), 0x50585e, 0.2, [0, 0.7, 0]);
  radar.add(cyl(0.3, 0.3, 0.6, 8), 'dark', 0.05);
  ciwsMount(ciws, true);
  const parts = k.count + radar.count + ciws.count;
  return {
    hull: k.build(), turret: new THREE.BufferGeometry(), gun: new THREE.BufferGeometry(), turretPivot: new THREE.Vector3(), gunPivot: new THREE.Vector3(),
    radar: radar.build(), radarPivot: new THREE.Vector3(ix, DECK_Y + 36, iz - 2),
    ciws: ciws.build(), ciwsPivot: new THREE.Vector3(-36, DECK_Y - 2, -hz + 10), barrelLength: 0, partCount: parts,
  };
}

export function buildNaval(def: VehicleDef, camo: CamoScheme): Articulated {
  if (def.cls === 'submarine') return buildSubmarine(def, camo);
  if (def.cls === 'carrier') return buildCarrier(def, camo);
  const [B, H, L] = def.dims;
  const draft = def.naval!.draft;
  const hz = L / 2, hb = B / 2;
  const k = new Kit(camo), tur = new Kit(camo), gun = new Kit(camo), radar = new Kit(camo), ciws = new Kit(camo);
  const id = def.id;
  let turretPivot = new THREE.Vector3(0, 6, hz * 0.6);
  let gunPivot = new THREE.Vector3(0, 1.2, 1);
  let radarPivot = new THREE.Vector3(0, H, 0);
  let ciwsPivot: THREE.Vector3 | undefined;
  let barrelLength = 6;
  const fb = H * 0.35; // freeboard

  if (id === 'skjold') {
    // twin catamaran hulls joined by wet deck
    for (const s of [1, -1]) {
      const hg = loftHull([[-hz, 1.6, fb * 0.6, -draft, 0.5], [-hz * 0.4, 1.9, fb * 0.6, -draft, 0.4], [hz * 0.6, 1.6, fb * 0.75, -draft, 0.5], [hz, 0.2, fb, -0.2, 1]], 8);
      k.add(hg, 'camo', 0.05, [s * (hb - 1.9), 0, 0]);
    }
    k.add(box(B - 1, 0.6, L * 0.95), 'camo', 0.05, [0, fb * 0.65, -hz * 0.02]);
    k.add(profileY([[-hb + 0.5, hz * 0.5], [hb - 0.5, hz * 0.5], [hb - 1.2, -hz * 0.5], [-hb + 1.2, -hz * 0.5]], 2.2, 0.12), 'camo', 0.1, [0, fb * 0.95, -hz * 0.1]);
    k.add(profileY([[-hb + 2, hz * 0.3], [hb - 2, hz * 0.3], [hb - 2.5, -hz * 0.25], [-hb + 2.5, -hz * 0.25]], 1.6, 0.1), 'camo2', 0.1, [0, fb * 0.95 + 2.2, hz * 0.05]);
    k.add(box(B * 0.5, 0.5, 0.08), 'glass', 0, [0, fb * 0.95 + 3.1, hz * 0.32], [-0.35, 0, 0]);
    k.add(profileY([[-0.6, 0.6], [0.6, 0.6], [0.9, -0.9], [-0.9, -0.9]], 3.5, 0.08), 'camo2', 0.1, [0, fb * 0.95 + 3.8, -hz * 0.05]); // mast
    for (const s of [1, -1]) k.add(boxGrid(1, 4, 0.7, 0.7, 4.2, 0.06), 'camo2', 0, [s * (hb - 2.2), fb + 1.1, -hz * 0.6], [0.12, 0, 0]); // NSM canisters
    for (const s of [1, -1]) k.add(box(1.2, 1.1, 0.5), 'dark', 1, [s * (hb - 1.9), 0.4, -hz - 0.1]); // waterjets
    for (const s of [1, -1]) k.add(box(0.06, 0.8, 4.5), 'glass', 0, [s * (hb - 1.3), fb * 0.95 + 1.6, hz * 0.18]); // bridge side windows
    k.add(cyl(0.05, 0.05, 2.5, 4), 'dark', 0, [0, fb * 0.95 + 9.5, -hz * 0.05]); // whip antenna
    turretPivot = new THREE.Vector3(0, fb + 0.6, hz * 0.5);
    gunTurret(tur, 3.0, 2.0, 4.0, true);
    gun.add(cyl(0.12, 0.1, 4.6, 10, 'z'), 'camo2', 0.6, [0, 0, 2.3]);
    gunPivot = new THREE.Vector3(0, 1.1, 1.2);
    barrelLength = 4.6;
    radar.add(box(3, 0.4, 0.25), 0x3b4246, 0.1, [0, 0.2, 0]);
    radarPivot = new THREE.Vector3(0, fb * 0.95 + 7.5, -hz * 0.05);
  } else if (id === 'cb90') {
    k.add(loftHull([[-hz, hb, 1.3, -0.6, 0.6], [-hz * 0.3, hb, 1.3, -draft, 0.4], [hz * 0.5, hb * 0.85, 1.5, -draft, 0.5], [hz, 0.2, 1.9, 0.2, 1]], 8), (_x, y, _z, c) => (y < -0.1 ? new THREE.Color(0x2a2c2b) : c(false)), 0.05);
    k.add(box(B * 0.95, 0.12, L * 0.8), DECK, 0, [0, 1.35, -hz * 0.05]);
    k.add(profileY([[-hb + 0.3, hz * 0.45], [hb - 0.3, hz * 0.45], [hb - 0.25, -hz * 0.1], [-hb + 0.25, -hz * 0.1]], 1.7, 0.08), 'camo', 0.05, [0, 1.4, 0]);
    k.add(box(B * 0.8, 0.45, 0.06), 'glass', 0, [0, 2.6, hz * 0.46], [-0.4, 0, 0]);
    for (const s of [1, -1]) k.add(box(0.06, 0.4, L * 0.3), 'glass', 0, [s * (hb - 0.27), 2.5, hz * 0.18]);
    k.add(box(B * 0.9, 0.9, L * 0.35), 'camo2', 0.05, [0, 1.8, -hz * 0.45]); // troop compartment
    k.add(cyl(0.06, 0.06, 1.8, 6), 'dark', 0, [0, 4.0, 0]);
    k.add(box(1.4, 0.15, 0.2), 'dark', 0, [0, 4.6, 0]);
    for (const s of [1, -1]) k.add(cyl(0.45, 0.45, 0.6, 12, 'z'), 'dark', 1, [s * 0.9, 0.1, -hz - 0.2]); // waterjets
    k.add(box(0.8, 0.8, 2.4), 'camo2', 0, [hb - 0.6, 2.0, -hz * 0.55]); // Spike NLOS launcher
    k.add(boxGrid(2, 1, 0.3, 0.3, 0.05, 0.05), 'dark', 0, [hb - 0.6, 2.0, -hz * 0.55 + 1.22]);
    turretPivot = new THREE.Vector3(0, 3.15, hz * 0.2);
    tur.add(box(1.1, 0.7, 1.4), 'camo2', 0.15);
    tur.add(box(0.4, 0.4, 0.4), 'dark', 0.1, [0.45, 0.5, 0.2]);
    gun.add(cyl(0.06, 0.06, 2.2, 8, 'z'), 'dark', 0.6, [0, 0, 1.1]);
    gunPivot = new THREE.Vector3(0, 0.15, 0.4);
    barrelLength = 2.2;
    radar.add(box(1.2, 0.15, 0.15), 'dark', 0.05);
    radarPivot = new THREE.Vector3(0, 4.7, 0);
  } else {
    // displacement warships: DDG Flight III, Type 055, Visby
    const visby = id === 'visby';
    const bowY = fb * (visby ? 1.0 : 1.35);
    k.add(loftHull([
      [-hz, hb * 0.9, fb * 0.95, -draft * 0.35, 0.9],
      [-hz * 0.7, hb, fb, -draft * 0.7, visby ? 0.2 : 0.6],
      [-hz * 0.2, hb, fb, -draft * 0.75, visby ? 0.2 : 0.5],
      [hz * 0.3, hb * 0.95, fb * 1.08, -draft * 0.75, 0.5],
      [hz * 0.65, hb * 0.7, fb * 1.22, -draft * 0.65, 0.7],
      [hz * 0.88, hb * 0.35, bowY * 0.98, -draft * 0.5, 0.9],
      [hz, 0.3, bowY, -draft * 0.2, 1],
    ], 12), (_x, y, _z, camoAt) => (y < -0.35 ? new THREE.Color(HULL_RED) : y < 0.15 ? new THREE.Color(0x1d1f20) : camoAt(false)), 0.05);
    k.add(box(B * 0.92, 0.12, L * 0.95), DECK, 0, [0, fb + 0.04, -hz * 0.02]);
    // hull number stencil plate
    for (const s of [1, -1]) k.add(box(0.05, 1.4, 4.5), 0xf1f1f1, 0, [s * hb * 0.72, fb * 1.1, hz * 0.7]);
    if (visby) {
      // single faceted stealth superstructure, no exposed mast
      k.add(profileY([[-hb * 0.85, hz * 0.32], [hb * 0.85, hz * 0.32], [hb * 0.92, -hz * 0.45], [-hb * 0.92, -hz * 0.45]], H * 0.38, 0.15), 'camo', 0.1, [0, fb, 0]);
      k.add(profileY([[-hb * 0.6, hz * 0.18], [hb * 0.6, hz * 0.18], [hb * 0.7, -hz * 0.2], [-hb * 0.7, -hz * 0.2]], H * 0.22, 0.1), 'camo2', 0.1, [0, fb + H * 0.38, -hz * 0.02]);
      k.add(profileY([[-1.2, 2], [1.2, 2], [1.6, -2], [-1.6, -2]], H * 0.18, 0.08), 'camo', 0.1, [0, fb + H * 0.6, -hz * 0.05]);
      k.add(box(B * 0.6, 0.6, 0.1), 'glass', 0, [0, fb + H * 0.5, hz * 0.2], [-0.5, 0, 0]);
      k.add(box(B * 0.8, 0.08, hz * 0.6), 0x3e4448, 0, [0, fb + 0.1, -hz * 0.7]); // helideck
      k.add(box(B * 0.4, 0.4, 2), 'dark', 0.95, [0, fb + 0.5, -hz * 0.45]); // exhaust slit
      k.add(boxGrid(2, 2, 1.0, 0.4, 1.4, 0.15), 'camo2', 0, [0, fb + 0.25, -hz * 0.3]); // RBS15 hatch covers
      for (const s of [1, -1]) arrayFace(k, 2.2, s * hb * 0.7, fb + H * 0.5, -hz * 0.05, s * Math.PI / 2);
      turretPivot = new THREE.Vector3(0, fb + 0.2, hz * 0.5);
      gunTurret(tur, 3.4, 2.2, 4.6, true);
      gun.add(cyl(0.12, 0.1, 4.0, 10, 'z'), 'camo2', 0.6, [0, 0, 2.0]);
      gunPivot = new THREE.Vector3(0, 1.1, 1.2);
      barrelLength = 4;
      radar.add(box(2.6, 0.5, 0.3), 0x434a4f, 0.15);
      radarPivot = new THREE.Vector3(0, fb + H * 0.78 + 0.3, -hz * 0.05);
    } else {
      const big = id === 'type055';
      // forward deckhouse with four phased-array faces
      const dhL = L * 0.2, dhW = B * 0.74;
      const dhZ = hz * 0.12;
      k.add(profileY([[-dhW / 2, dhL / 2], [dhW / 2, dhL / 2], [dhW / 2 + 0.4, -dhL / 2], [-dhW / 2 - 0.4, -dhL / 2]], H * 0.3, 0.12), 'camo', 0.1, [0, fb, dhZ]);
      k.add(profileY([[-dhW * 0.36, dhL * 0.35], [dhW * 0.36, dhL * 0.35], [dhW * 0.42, -dhL * 0.45], [-dhW * 0.42, -dhL * 0.45]], H * 0.18, 0.1), 'camo2', 0.1, [0, fb + H * 0.3, dhZ]);
      k.add(box(dhW * 0.62, 1.0, 0.1), 'glass', 0, [0, fb + H * 0.4, dhZ + dhL * 0.36], [-0.25, 0, 0]);
      const arr = big ? 5.2 : 4.3, ay = fb + H * 0.32;
      arrayFace(k, arr, dhW * 0.3, ay, dhZ + dhL * 0.38, 0.5);
      arrayFace(k, arr, -dhW * 0.3, ay, dhZ + dhL * 0.38, -0.5);
      arrayFace(k, arr, dhW * 0.33, ay, dhZ - dhL * 0.42, Math.PI - 0.5);
      arrayFace(k, arr, -dhW * 0.33, ay, dhZ - dhL * 0.42, -Math.PI + 0.5);
      // mast: tripod/pole (DDG) or integrated enclosed tower (055)
      if (big) {
        k.add(profileY([[-3, 3], [3, 3], [3.6, -3], [-3.6, -3]], H * 0.35, 0.1), 'camo', 0.1, [0, fb + H * 0.48, dhZ - 2]);
        for (const [x, z, yaw] of [[3.3, dhZ + 1, 0.6], [-3.3, dhZ + 1, -0.6]] as const) arrayFace(k, 2.8, x, fb + H * 0.68, z, yaw);
        k.add(cyl(0.4, 0.6, 5, 8), 'camo2', 0.05, [0, fb + H * 0.83 + 2.5, dhZ - 2]);
      } else {
        k.add(cyl(0.6, 0.9, H * 0.45, 8), 'camo2', 0.05, [0, fb + H * 0.48 + H * 0.22, dhZ - 3]);
        k.add(box(7, 0.25, 0.3), 'camo2', 0, [0, fb + H * 0.82, dhZ - 3]);
        k.add(box(4, 0.2, 0.25), 'camo2', 0, [0, fb + H * 0.9, dhZ - 3]);
        for (const s of [1, -1]) k.add(cyl(0.12, 0.2, H * 0.48, 6), 'camo2', 0, [s * 2.2, fb + H * 0.62, dhZ - 5], [0.2, 0, s * -0.15]);
      }
      // funnels (hot exhausts)
      const fz = [-hz * 0.12, -hz * 0.35];
      for (const z of big ? [-hz * 0.18] : fz) {
        k.add(profileY([[-2.6, 3], [2.6, 3], [2.2, -3], [-2.2, -3]], H * 0.36, 0.1), 'camo', 0.3, [0, fb, z]);
        k.add(boxGrid(2, 1, 1.6, 0.3, 2.2, 0.4), 'dark', 1, [0, fb + H * 0.36, z]);
      }
      // aft deckhouse & hangar
      k.add(profileY([[-B * 0.36, hz * 0.1], [B * 0.36, hz * 0.1], [B * 0.38, -hz * 0.12], [-B * 0.38, -hz * 0.12]], H * 0.22, 0.1), 'camo', 0.05, [0, fb, -hz * 0.55]);
      k.add(box(B * 0.85, 0.08, L * 0.16), 0x3e4448, 0, [0, fb + 0.1, -hz * 0.85]); // flight deck
      k.add(box(0.3, 0.02, L * 0.12), 0xf3f3f0, 0, [0, fb + 0.15, -hz * 0.85]);
      // VLS cell grids (forward & aft)
      k.add(boxGrid(big ? 8 : 4, big ? 8 : 8, 1.1, 0.2, 1.1, 0.12), 0x3f4549, 0.05, [0, fb + 0.12, hz * 0.42]);
      k.add(boxGrid(big ? 8 : 8, big ? 6 : 8, 1.1, 0.2, 1.1, 0.12), 0x3f4549, 0.05, [0, fb + 0.12, -hz * 0.4 + (big ? 0 : 6)]);
      // Harpoon / YJ canisters midships
      if (!big) for (const s of [1, -1]) k.add(boxGrid(1, 4, 0.75, 0.75, 4.6, 0.08), 'camo2', 0, [s * 2.8, fb + 1.4, -hz * 0.24], [0.15, s * 0.55, 0]);
      // RHIBs on davits
      for (const s of [1, -1]) {
        k.add(box(2.2, 1.0, 7), 0xe56a1e, 0, [s * hb * 0.72, fb + 3.2, -hz * 0.2]);
        k.add(box(0.2, 2, 0.2), 'dark', 0, [s * hb * 0.6, fb + 2.4, -hz * 0.15]);
      }
      // bow anchor, jackstaff, breakwater
      k.add(box(B * 0.5, 0.8, 0.3), 'camo', 0, [0, fb * 1.25 + 0.4, hz * 0.62], [0, 0, 0]);
      k.add(cyl(0.05, 0.05, 3, 4), 'dark', 0, [0, bowY + 1.5, hz - 1]);
      for (const s of [1, -1]) k.add(box(0.8, 0.6, 1.2), 'dark', 0, [s * 1.2, bowY * 0.85, hz - 6]);
      // main gun
      turretPivot = new THREE.Vector3(0, fb * 1.22, hz * 0.68);
      gunTurret(tur, big ? 5 : 4.2, big ? 3.4 : 2.8, big ? 6.8 : 5.6, true);
      gun.add(cyl(0.18, 0.14, big ? 8 : 7, 12, 'z'), 'camo2', 0.6, [0, 0, big ? 4 : 3.5]);
      gun.add(cyl(0.3, 0.3, 1, 12, 'z'), 'camo', 0.3, [0, 0, 0.5]);
      gunPivot = new THREE.Vector3(0, 1.3, 1.6);
      barrelLength = big ? 8 : 7;
      // CIWS (aft, articulated) + fixed forward mount
      ciwsMount(ciws, big);
      ciwsPivot = new THREE.Vector3(0, fb + H * 0.22, -hz * 0.5);
      const fwd = new Kit(camo);
      ciwsMount(fwd, big);
      k.add(fwd.build(), 'keep', 0, [0, fb + H * 0.3 + H * 0.18, dhZ + dhL * 0.1]);
      // rotating surface search radar at mast top
      radar.add(box(big ? 4.5 : 3.6, 1.2, 0.5), 0x50585e, 0.2, [0, 0.6, 0]);
      radar.add(cyl(0.3, 0.3, 0.6, 8), 'dark', 0.05);
      radarPivot = new THREE.Vector3(0, fb + H * (big ? 0.96 : 0.93), dhZ - (big ? 2 : 3));
    }
  }
  const parts = k.count + tur.count + gun.count + radar.count + ciws.count;
  return {
    hull: k.build(), turret: tur.build(), gun: gun.build(), turretPivot, gunPivot,
    radar: radar.count ? radar.build() : undefined, radarPivot,
    ciws: ciws.count ? ciws.build() : undefined, ciwsPivot, barrelLength, partCount: parts,
  };
}
void profileX;
