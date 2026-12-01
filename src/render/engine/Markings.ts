import * as THREE from 'three';
import type { VehicleDef } from '../../data/vehicles';

/**
 * Painted hull and tail numbers. Each marking is one mesh holding a pair of mirrored quads, one per side of the
 * hull (armour skirts, ship bow, aircraft fin), placed by ray-casting the vehicle's own hull geometry so the paint
 * sits on the real surface whatever the model's shape. Placement is solved once per vehicle type; textures and
 * materials are shared per number.
 */
interface Spot { x: [number, number]; y: number; z: number; size: number }
const spots = new Map<string, Spot | null>();
const mats = new Map<string, THREE.MeshStandardMaterial>();
const ray = new THREE.Raycaster();
const _o = new THREE.Vector3(), _d = new THREE.Vector3();

/** Where on the hull a number goes, as (height, along-hull) fractions of the vehicle's dims, plus letter height. */
function anchor(def: VehicleDef): { fy: number; fz: number; size: number } {
  const [, h, l] = def.dims;
  if (def.branch === 'air') return { fy: def.air?.heli ? 0.5 : 0.62, fz: def.air?.heli ? -0.05 : -0.4, size: Math.min(0.75, h * 0.16) };
  if (def.branch === 'naval') return { fy: 0, fz: 0.3, size: Math.min(7, Math.max(0.7, l * 0.045)) };
  return { fy: 0.32, fz: -0.06, size: 0.62 };
}

function solve(def: VehicleDef, hull: THREE.BufferGeometry): Spot | null {
  const w = def.dims[0];
  const a = anchor(def);
  const mesh = new THREE.Mesh(hull, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  if (!hull.boundingBox) hull.computeBoundingBox();
  const bb = hull.boundingBox!;
  const z = (bb.min.z + bb.max.z) / 2 + (bb.max.z - bb.min.z) * a.fz;
  let y = bb.min.y + (bb.max.y - bb.min.y) * a.fy;
  if (def.branch === 'naval') {
    // ships: find the foredeck from above and paint just below it, clear of the waterline
    ray.set(_o.set(0, bb.max.y + 5, z), _d.set(0, -1, 0));
    ray.far = bb.max.y - bb.min.y + 10;
    const deck = ray.intersectObject(mesh, false)[0];
    if (!deck) return null;
    y = Math.max(a.size * 0.6 + 0.3, deck.point.y - a.size * 0.75);
  }
  const xs: number[] = [];
  for (const s of [1, -1]) {
    _o.set(s * (w + 4), y, z);
    _d.set(-s, 0, 0);
    ray.set(_o, _d);
    ray.far = w + 4;
    const hit = ray.intersectObject(mesh, false)[0];
    if (!hit) return null;
    xs.push(hit.point.x + s * 0.03);
  }
  (mesh.material as THREE.Material).dispose();
  return { x: [xs[0], xs[1]], y, z, size: a.size };
}

function material(text: string): THREE.MeshStandardMaterial {
  let m = mats.get(text);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d')!;
  g.font = 'bold 104px "Arial Narrow", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // stencilled white with a thin dark keyline, slightly worn
  g.lineWidth = 8;
  g.strokeStyle = 'rgba(20,22,24,0.55)';
  g.strokeText(text, 128, 68);
  g.fillStyle = '#e8e6df';
  g.fillText(text, 128, 68);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 90; i++) g.fillRect(Math.random() * 256, Math.random() * 128, 2 + Math.random() * 4, 1 + Math.random() * 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.35, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
  mats.set(text, m);
  return m;
}

/** A two-sided number marking for this vehicle, or null if its hull has nowhere to paint one. */
export function makeMarking(def: VehicleDef, hull: THREE.BufferGeometry, text: string): THREE.Mesh | null {
  if (!text) return null;
  let spot = spots.get(def.id);
  if (spot === undefined) { spot = solve(def, hull); spots.set(def.id, spot); }
  if (!spot) return null;
  const geo = new THREE.BufferGeometry();
  const pos: number[] = [], uv: number[] = [], nrm: number[] = [];
  const width = spot.size * 2 * Math.min(1, 0.45 + text.length * 0.2);
  for (const [i, s] of [[0, 1], [1, -1]] as const) {
    // vehicle +X is its left: the left-side number reads front-to-back toward -Z, the right side mirrored
    const x = spot.x[i], hw = width / 2, hh = spot.size / 2;
    const z0 = spot.z + s * hw, z1 = spot.z - s * hw;
    pos.push(x, spot.y - hh, z0, x, spot.y - hh, z1, x, spot.y + hh, z1, x, spot.y - hh, z0, x, spot.y + hh, z1, x, spot.y + hh, z0);
    uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    for (let k = 0; k < 6; k++) nrm.push(s, 0, 0);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  const m = new THREE.Mesh(geo, material(text));
  m.renderOrder = 1;
  m.userData.marking = true;
  return m;
}
