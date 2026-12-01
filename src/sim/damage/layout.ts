import type { VehicleDef } from '../../data/vehicles';

export type ModuleKind =
  | 'crew' | 'breech' | 'barrel' | 'autoloader' | 'fcs' | 'power' | 'driverCtrl' | 'engine' | 'transmission' | 'ammo' | 'track' | 'aps'
  | 'pilot' | 'wing' | 'tail' | 'fuel' | 'avionics' | 'rotor'
  | 'compartment' | 'magazine' | 'vls' | 'cic' | 'mainGun' | 'radar' | 'ciws' | 'engineRoom' | 'rudder';

export interface Box { min: [number, number, number]; max: [number, number, number] }
export interface ModuleDef {
  name: string;
  kind: ModuleKind;
  box: Box;
  hp: number;
  /** outside the armored hull — hit before armor is checked */
  external: boolean;
}
export interface Layout {
  hull: Box[]; // armored hit volumes in local space
  modules: ModuleDef[];
}

const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): Box => ({
  min: [cx - sx / 2, cy - sy / 2, cz - sz / 2],
  max: [cx + sx / 2, cy + sy / 2, cz + sz / 2],
});

const cache = new Map<string, Layout>();

/**
 * Builds hit volumes + internal modules in vehicle-local meters.
 * Origins: ground = hull bottom center, air = center of mass, naval = waterline center.
 * Local +Z is forward, +Y up, +X is the vehicle's left.
 */
export function getLayout(def: VehicleDef): Layout {
  const c = cache.get(def.id);
  if (c) return c;
  const [W, H, L] = def.dims;
  const hull: Box[] = [];
  const m: ModuleDef[] = [];
  const add = (name: string, kind: ModuleKind, b: Box, hp: number, external = false) => m.push({ name, kind, box: b, hp, external });

  if (def.branch === 'ground') {
    const hh = H * 0.55;
    hull.push(box(0, hh / 2 + 0.35, 0, W * 0.92, hh, L * 0.95)); // hull (with ground clearance)
    const tH = H - hh - 0.35;
    const tz = def.cls === 'spaa' ? -L * 0.05 : L * 0.04;
    hull.push(box(0, hh + 0.35 + tH / 2, tz, W * 0.68, tH, L * 0.48)); // turret
    const hy = 0.35;
    const tY = hh + 0.35 + tH * 0.5;
    add('Driver', 'crew', box(-0.3, hy + 0.55, L * 0.36, 0.7, 0.9, 0.8), 40);
    add('Gunner', 'crew', box(0.45, tY - 0.2, tz + 0.3, 0.6, 0.9, 0.7), 40);
    add('Commander', 'crew', box(0.5, tY + 0.2, tz - 0.4, 0.6, 0.9, 0.7), 40);
    if (!def.autoloader) add('Loader', 'crew', box(-0.55, tY - 0.1, tz, 0.6, 0.9, 0.7), 40);
    else add('Autoloader', 'autoloader', box(0, def.faction === 'east' ? hy + 0.25 : tY, def.faction === 'east' ? 0 : tz - L * 0.18, 1.6, 0.4, 1.2), 60);
    add('Breech', 'breech', box(0, tY, tz + 0.2, 0.45, 0.45, 1.0), 70);
    add('Barrel', 'barrel', box(0, tY + 0.05, tz + L * 0.24 + 2.5, 0.3, 0.3, 4.6), 60, true);
    add('Fire Control', 'fcs', box(0.9, tY + 0.35, tz + 0.6, 0.4, 0.35, 0.4), 30);
    add('Power System', 'power', box(-0.9, hy + 0.6, -L * 0.1, 0.5, 0.5, 0.6), 40);
    add('Driver Controls', 'driverCtrl', box(0.25, hy + 0.4, L * 0.36, 0.5, 0.4, 0.4), 40);
    add('Engine', 'engine', box(0, hy + 0.65, -L * 0.3, W * 0.6, 1.0, L * 0.22), 120);
    add('Transmission', 'transmission', box(0, hy + 0.45, -L * 0.44, W * 0.6, 0.6, 0.5), 90);
    if (def.faction === 'east' && def.autoloader && def.cls === 'mbt') add('Ammo Carousel', 'ammo', box(0, hy + 0.2, 0, 1.8, 0.35, 1.6), 50);
    else add('Ammo Rack', 'ammo', box(0, tY + 0.05, tz - L * 0.22, W * 0.5, 0.5, 0.8), 50);
    if (def.cls !== 'mbt') add('Hull Ammo', 'ammo', box(-0.8, hy + 0.5, -L * 0.05, 0.5, 0.7, 0.8), 40);
    add('Left Track', 'track', box(W * 0.43, 0.45, 0, 0.6, 0.9, L * 0.95), 90, true);
    add('Right Track', 'track', box(-W * 0.43, 0.45, 0, 0.6, 0.9, L * 0.95), 90, true);
    if (def.aps > 0) add('APS Radar', 'aps', box(W * 0.3, tY + tH * 0.5 + 0.15, tz, 0.4, 0.3, 0.4), 20, true);
    if (def.radar > 0) add('Search Radar', 'radar', box(0, H + 0.6, tz - 1, 1.6, 1.0, 0.4), 25, true);
  } else if (def.branch === 'air') {
    if (def.air?.heli) {
      hull.push(box(0, 0, 0, W * 0.25, H * 0.45, L * 0.62));
      hull.push(box(0, 0.2, -L * 0.33, 0.6, 0.8, L * 0.35)); // tail boom
      add('Pilot', 'pilot', box(0, 0.5, L * 0.18, 0.7, 0.8, 0.9), 35);
      add('Gunner', 'crew', box(0, 0.2, L * 0.25, 0.7, 0.8, 0.9), 35);
      add('Left Engine', 'engine', box(0.7, 0.6, -0.3, 0.6, 0.6, 1.6), 70);
      add('Right Engine', 'engine', box(-0.7, 0.6, -0.3, 0.6, 0.6, 1.6), 70);
      if (def.air.coaxial) {
        // contra-rotating pair: losing one rotor is survivable, both is not
        add('Lower Rotor', 'rotor', box(0, H * 0.4, 0, W * 2.6, 0.25, W * 2.6), 80, true);
        add('Upper Rotor', 'rotor', box(0, H * 0.58, 0, W * 2.6, 0.25, W * 2.6), 80, true);
      } else {
        add('Main Rotor', 'rotor', box(0, H * 0.45, 0, W * 2.8, 0.3, W * 2.8), 80, true);
        add('Tail Rotor', 'tail', box(0.3, 0.8, -L * 0.48, 0.3, 2.4, 1.2), 40, true);
      }
      add('Fuel Tank', 'fuel', box(0, -0.1, 0, 1.0, 0.8, 1.6), 60);
      add('Avionics', 'avionics', box(0, 0.1, L * 0.32, 0.6, 0.5, 0.6), 30);
      add('Gun', 'breech', box(0, -H * 0.25, L * 0.25, 0.4, 0.4, 1.4), 40, true);
    } else {
      hull.push(box(0, 0, 0, W * 0.2, H * 0.4, L));
      hull.push(box(0, -0.1, -L * 0.08, W, 0.35, L * 0.32)); // wings
      hull.push(box(0, H * 0.25, -L * 0.42, W * 0.4, H * 0.5, L * 0.14)); // tails
      if (def.cls === 'drone') add('Flight Computer', 'pilot', box(0, 0.2, L * 0.3, 0.6, 0.5, 0.8), 35);
      else if (def.cls === 'bomber') { add('Pilot', 'pilot', box(0.5, 0.9, L * 0.36, 0.8, 0.9, 1.2), 40); add('Mission Commander', 'pilot', box(-0.5, 0.9, L * 0.36, 0.8, 0.9, 1.2), 40); }
      else add('Pilot', 'pilot', box(0, 0.6, L * 0.28, 0.8, 0.9, 1.2), 35);
      add('Left Engine', 'engine', box(0.55, 0, -L * 0.28, 1.0, 1.0, L * 0.3), 80);
      add('Right Engine', 'engine', box(-0.55, 0, -L * 0.28, 1.0, 1.0, L * 0.3), 80);
      add('Left Wing', 'wing', box(W * 0.3, -0.1, -L * 0.08, W * 0.38, 0.35, L * 0.28), 110, true);
      add('Right Wing', 'wing', box(-W * 0.3, -0.1, -L * 0.08, W * 0.38, 0.35, L * 0.28), 110, true);
      add('Tail', 'tail', box(0, H * 0.25, -L * 0.42, W * 0.4, H * 0.5, L * 0.14), 70, true);
      add('Fuel Tank', 'fuel', box(0, 0, 0, 1.4, 0.9, L * 0.3), 80);
      add('Avionics', 'avionics', box(0, 0.1, L * 0.38, 0.8, 0.6, 1.2), 40);
      add('Cannon', 'breech', box(0.6, 0.3, L * 0.22, 0.4, 0.4, 1.8), 40);
    }
  } else {
    // naval: hull under/above waterline + superstructure
    const draft = def.naval!.draft;
    const freeboard = H * 0.35;
    hull.push(box(0, (freeboard - draft) / 2, 0, W, freeboard + draft, L));
    if (def.cls === 'submarine') hull.push(box(0, freeboard + H * 0.15, L * 0.2, 1.8, H * 0.35, 8)); // sail
    else if (def.cls === 'carrier') hull.push(box(-W * 0.36, freeboard + H * 0.45, -L * 0.1, W * 0.12, H * 0.5, L * 0.08)); // island
    else hull.push(box(0, freeboard + H * 0.2, -L * 0.02, W * 0.7, H * 0.4, L * 0.38));
    const k = def.naval!.compartments;
    for (let i = 0; i < k; i++) {
      const z0 = -L / 2 + (L / k) * i;
      add(`Compartment ${i + 1}`, 'compartment', box(0, (freeboard - draft) / 2, z0 + L / k / 2, W * 0.95, freeboard + draft, L / k), def.hp / k * 0.9);
    }
    add('Magazine', 'magazine', box(0, -draft * 0.4, L * 0.28, W * 0.4, draft * 0.6, L * 0.08), 120);
    add('CIC', 'cic', box(0, freeboard * 0.5, L * 0.02, W * 0.4, freeboard * 0.6, L * 0.06), 120);
    add('Engine Room', 'engineRoom', box(0, -draft * 0.3, -L * 0.15, W * 0.6, draft * 0.8, L * 0.15), 200);
    add('Rudder', 'rudder', box(0, -draft * 0.6, -L * 0.49, 0.6, draft * 0.6, L * 0.03), 80, true);
    add('Main Gun', 'mainGun', box(0, freeboard + 1.2, L * 0.34, 3, 2.4, 4), 120, true);
    add('Radar', 'radar', box(0, freeboard + H * 0.55, 0, W * 0.4, H * 0.2, L * 0.05), 80, true);
    if (def.mounts.some((x) => x.slot === 'ciws')) add('CIWS', 'ciws', box(0, freeboard + H * 0.3, -L * 0.25, 2.5, 3, 2.5), 60, true);
    if (def.mounts.some((x) => x.weapon && (x.slot === 'secondary' || x.slot === 'tertiary'))) add('Missile Cells', 'vls', box(0, freeboard * 0.6, L * 0.2, W * 0.5, freeboard * 0.5, L * 0.06), 120);
  }
  const lay = { hull, modules: m };
  cache.set(def.id, lay);
  return lay;
}

/** Slab test of segment (o + d*t, t∈[0,tMax]) against an AABB; returns entry t and face axis/sign. */
export function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, b: Box, tMax: number) {
  let t0 = 0, t1 = tMax, axis = -1, sign = 0;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < b.min[a] || o[a] > b.max[a]) return null;
      continue;
    }
    const inv = 1 / d[a];
    let tn = (b.min[a] - o[a]) * inv, tf = (b.max[a] - o[a]) * inv;
    let s = -1;
    if (tn > tf) { const t = tn; tn = tf; tf = t; s = 1; }
    if (tn > t0) { t0 = tn; axis = a; sign = s; }
    if (tf < t1) t1 = tf;
    if (t0 > t1) return null;
  }
  return { t: t0, exit: t1, axis, sign };
}
