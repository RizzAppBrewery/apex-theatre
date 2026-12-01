import { Vector3, Quaternion } from 'three';
import type { Unit } from '../world/Unit';
import { getLayout, rayBox, type Box } from './layout';
import { resolvePenetration, hePen, type PenKind } from '../ballistics/armor';
import type { ArmorFace } from '../../data/vehicles';
import type { Rng } from '../../core/math';

export type FaceName = 'front' | 'side' | 'rear' | 'top' | 'bottom';

export interface HitSpec {
  kind: PenKind;
  pen: number;
  dmg: number;
  explosive: number;
  tandem?: boolean;
  label: string; // ammo name for UI
}

export interface ModuleHit { idx: number; before: number; after: number }
export interface ImpactReport {
  unit: Unit;
  attacker: Unit | null;
  label: string;
  localPoint: [number, number, number];
  localDir: [number, number, number];
  face: FaceName | 'external';
  part: 'hull' | 'turret' | 'external';
  angleDeg: number;
  effThickness: number;
  effPen: number;
  result: 'pen' | 'ricochet' | 'nonpen' | 'external' | 'blast';
  eraTriggered: boolean;
  spall: [number, number, number, number, number, number][];
  damaged: ModuleHit[];
  killed: boolean;
  cause: string;
  time: number;
}

const _q = new Quaternion();
const _v = new Vector3();
const _d = new Vector3();

function faceOf(axis: number, sign: number): FaceName {
  if (axis === 2) return sign > 0 ? 'front' : 'rear';
  if (axis === 1) return sign > 0 ? 'top' : 'bottom';
  return 'side';
}

/** Local outward normal of a face including the def's front slope (glacis/turret cheek tilt). */
function faceNormal(axis: number, sign: number, face: ArmorFace, isFront: boolean): [number, number, number] {
  if (axis === 2 && isFront && face.slope) {
    const s = (face.slope * Math.PI) / 180;
    return [0, Math.sin(s), Math.cos(s)];
  }
  if (axis === 0 && face.slope) {
    const s = (face.slope * Math.PI) / 180;
    return [Math.cos(s) * sign, Math.sin(s), 0];
  }
  const n: [number, number, number] = [0, 0, 0];
  n[axis] = sign;
  return n;
}

function damageModule(u: Unit, idx: number, amount: number, out: ModuleHit[]) {
  const before = u.modHp[idx];
  if (before <= 0) return;
  const after = Math.max(0, before - amount);
  u.modHp[idx] = after;
  const ex = out.find((h) => h.idx === idx);
  if (ex) ex.after = after;
  else out.push({ idx, before, after });
}

function boxCenterDist(b: Box, p: [number, number, number]) {
  const cx = Math.max(b.min[0], Math.min(p[0], b.max[0]));
  const cy = Math.max(b.min[1], Math.min(p[1], b.max[1]));
  const cz = Math.max(b.min[2], Math.min(p[2], b.max[2]));
  return Math.hypot(cx - p[0], cy - p[1], cz - p[2]);
}

/** Internal blast — damages all non-external modules within radius. */
function internalBlast(u: Unit, p: [number, number, number], kg: number, out: ModuleHit[]) {
  if (kg <= 0) return;
  const r = 1.2 + 1.1 * Math.cbrt(kg);
  const lay = u.layout;
  for (let i = 0; i < lay.modules.length; i++) {
    const m = lay.modules[i];
    const d = boxCenterDist(m.box, p);
    if (d < r) damageModule(u, i, (60 + 50 * Math.cbrt(kg)) * (1 - d / r), out);
  }
}

/**
 * Resolves one projectile/missile hit. Returns null if the ray misses every volume.
 * `origin` and `dir` are world-space; dir must be normalized; maxDist bounds the ray.
 */
export function resolveImpact(u: Unit, origin: Vector3, dir: Vector3, maxDist: number, hit: HitSpec, rng: Rng, attacker: Unit | null, time: number): ImpactReport | null {
  if (u.toughness !== 1) hit = { ...hit, dmg: hit.dmg * u.toughness, explosive: hit.explosive * u.toughness };
  _q.copy(u.quat).invert();
  _v.copy(origin).sub(u.pos).applyQuaternion(_q);
  _d.copy(dir).applyQuaternion(_q);
  const ox = _v.x, oy = _v.y, oz = _v.z, dx = _d.x, dy = _d.y, dz = _d.z;
  const lay = getLayout(u.def);

  let best: { t: number; axis: number; sign: number; part: number } | null = null;
  for (let i = 0; i < lay.hull.length; i++) {
    const r = rayBox(ox, oy, oz, dx, dy, dz, lay.hull[i], maxDist);
    if (r && r.axis >= 0 && (!best || r.t < best.t)) best = { t: r.t, axis: r.axis, sign: r.sign, part: i };
  }
  // external modules in front of armor
  let ext: { t: number; idx: number } | null = null;
  for (let i = 0; i < lay.modules.length; i++) {
    const m = lay.modules[i];
    if (!m.external) continue;
    const r = rayBox(ox, oy, oz, dx, dy, dz, m.box, best ? best.t : maxDist);
    if (r && (!ext || r.t < ext.t)) ext = { t: r.t, idx: i };
  }
  if (!best && !ext) return null;

  const damaged: ModuleHit[] = [];
  const spall: ImpactReport['spall'] = [];
  const report: ImpactReport = {
    unit: u, attacker, label: hit.label, localPoint: [0, 0, 0], localDir: [dx, dy, dz], face: 'external', part: 'external',
    angleDeg: 0, effThickness: 0, effPen: hit.pen, result: 'external', eraTriggered: false, spall, damaged, killed: false, cause: '', time,
  };
  const wasAlive = u.alive;

  if (ext) {
    const p: [number, number, number] = [ox + dx * ext.t, oy + dy * ext.t, oz + dz * ext.t];
    report.localPoint = p;
    damageModule(u, ext.idx, hit.dmg * (hit.kind === 'KE' ? 0.8 : 1.2), damaged);
    if (u.domain === 'air') u.hp -= hit.dmg * 0.6 + hit.explosive * 40;
    if (u.domain === 'naval') u.hp -= hit.dmg * 0.5 + hit.explosive * 15;
    if (hit.kind !== 'KE' || !best) {
      // CE/HE detonates on the external module (tracks/barrel act as spaced armor)
      if (hit.explosive > 0) {
        for (let i = 0; i < lay.modules.length; i++) {
          const m = lay.modules[i];
          if (m.external && i !== ext.idx && boxCenterDist(m.box, p) < 1.5 + Math.cbrt(hit.explosive)) damageModule(u, i, hit.dmg * 0.4, damaged);
        }
      }
      finalize(u, report, rng, attacker, wasAlive);
      return report;
    }
    hit = { ...hit, pen: hit.pen * 0.75 };
  }

  const b = best!;
  const face = faceOf(b.axis, b.sign);
  const armor = u.def.armor[face];
  const n = faceNormal(b.axis, b.sign, armor, face === 'front');
  const cos = -(dx * n[0] + dy * n[1] + dz * n[2]);
  const angle = Math.acos(Math.max(-1, Math.min(1, cos)));
  const p: [number, number, number] = [ox + dx * b.t, oy + dy * b.t, oz + dz * b.t];
  report.localPoint = p;
  report.face = face;
  report.part = b.part === 1 && u.domain === 'ground' ? 'turret' : 'hull';
  report.angleDeg = (angle * 180) / Math.PI;

  // ERA tiles: 1.5 m grid on each face, consumed on hit
  const eraKey = `${face}:${Math.round(p[0] / 1.5)}:${Math.round(p[1] / 1.5)}:${Math.round(p[2] / 1.5)}`;
  const eraIntact = !!armor.era && !(u as any)._era?.has(eraKey);
  // turret faces are ~15% stronger on MBTs than hull
  const facePlate = report.part === 'turret' && face === 'front' ? { ...armor, ke: armor.ke * 1.1, ce: armor.ce * 1.1 } : armor;
  const pr = resolvePenetration({ kind: hit.kind, pen: hit.pen, face: facePlate, angle, eraIntact, tandem: hit.tandem, roll: rng.next(), eraRoll: rng.next() });
  if (pr.eraTriggered) {
    ((u as any)._era ??= new Set<string>()).add(eraKey);
  }
  report.effThickness = pr.effThickness;
  report.effPen = pr.effPen;
  report.eraTriggered = pr.eraTriggered;
  report.result = pr.result;

  if (u.domain === 'air') {
    // thin-skinned: always structural damage, modules along the shot line
    const mul = pr.result === 'ricochet' ? 0.3 : 1;
    u.hp -= (hit.dmg + hit.explosive * 45) * mul;
    castSpall(u, p, [dx, dy, dz], 1, 0, 6, hit.dmg * mul, spall, damaged, rng);
    internalBlast(u, p, hit.explosive * 0.5, damaged);
    report.result = pr.result === 'ricochet' ? 'ricochet' : 'pen';
  } else if (u.domain === 'naval') {
    const mul = pr.result === 'pen' ? 1 : pr.result === 'nonpen' ? 0.35 : 0.1;
    const structural = (hit.dmg + 25 * Math.pow(hit.explosive, 0.9) + (hit.kind === 'CE' ? hit.pen * 0.3 : 0)) * mul;
    u.hp -= structural;
    castSpall(u, p, [dx, dy, dz], 3, 0.2, 8, structural * 0.6, spall, damaged, rng);
    internalBlast(u, p, hit.explosive, damaged);
    // below or near waterline -> flooding
    if (p[1] < 0.8) u.flooding = Math.min(1, u.flooding + (structural / u.def.hp) * (p[1] < -0.5 ? 1.4 : 0.6));
    if (hit.explosive > 1 && rng.chance(0.35)) u.fire = Math.max(u.fire, 0.01);
  } else {
    if (pr.result === 'pen') {
      const isKE = hit.kind === 'KE';
      const rays = isKE ? Math.min(14, 6 + Math.floor(pr.residual / 80)) : 5;
      const cone = isKE ? 0.32 : 0.18;
      const len = isKE ? Math.min(6, 2.5 + pr.residual / 100) : Math.min(4, 2 + pr.residual / 250);
      castSpall(u, p, [dx, dy, dz], rays, cone, len, hit.dmg * (1 + pr.residual / 600), spall, damaged, rng);
      internalBlast(u, p, hit.explosive * (isKE ? 0 : 0.6), damaged);
    } else if (hit.kind === 'HE' && hit.explosive > 0) {
      // overpressure vs thin roofs/sides
      const hp = hePen(hit.explosive);
      if (hp > pr.effThickness) internalBlast(u, p, hit.explosive * 0.5, damaged);
    }
  }
  finalize(u, report, rng, attacker, wasAlive);
  return report;
}

function castSpall(u: Unit, p: [number, number, number], d: [number, number, number], rays: number, cone: number, len: number, dmg: number,
  spall: ImpactReport['spall'], damaged: ModuleHit[], rng: Rng) {
  const lay = u.layout;
  // build orthonormal basis around d
  const ax = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let ux = d[1] * ax[2] - d[2] * ax[1], uy = d[2] * ax[0] - d[0] * ax[2], uz = d[0] * ax[1] - d[1] * ax[0];
  const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const vx = d[1] * uz - d[2] * uy, vy = d[2] * ux - d[0] * uz, vz = d[0] * uy - d[1] * ux;
  for (let r = 0; r < rays; r++) {
    const main = r === 0;
    const a = main ? 0 : rng.next() * cone, phi = rng.next() * Math.PI * 2;
    const sa = Math.sin(a), ca = Math.cos(a);
    const rx = d[0] * ca + (ux * Math.cos(phi) + vx * Math.sin(phi)) * sa;
    const ry = d[1] * ca + (uy * Math.cos(phi) + vy * Math.sin(phi)) * sa;
    const rz = d[2] * ca + (uz * Math.cos(phi) + vz * Math.sin(phi)) * sa;
    const L = main ? len * 1.3 : len * (0.6 + 0.4 * rng.next());
    spall.push([p[0], p[1], p[2], p[0] + rx * L, p[1] + ry * L, p[2] + rz * L]);
    const per = main ? dmg : dmg * 0.35;
    for (let i = 0; i < lay.modules.length; i++) {
      const m = lay.modules[i];
      if (m.external) continue;
      const hit = rayBox(p[0], p[1], p[2], rx, ry, rz, m.box, L);
      if (hit) damageModule(u, i, per, damaged);
    }
  }
}

function finalize(u: Unit, report: ImpactReport, rng: Rng, attacker: Unit | null, wasAlive: boolean) {
  const lay = u.layout;
  for (const h of report.damaged) {
    const m = lay.modules[h.idx];
    if (m.kind === 'ammo' && h.after < m.hp * 0.5) {
      if (rng.chance(report.label.includes('APFSDS') ? 0.55 : 0.75)) {
        if (u.def.blowout && m.name === 'Ammo Rack') {
          report.cause = 'Ammo fire vented by blowout panels';
          for (const w of u.weapons) if (w.mount.slot === 'primary') w.ammo = Math.min(w.ammo, Math.ceil(w.ammo * 0.25));
        } else {
          kill(u, attacker, 'Ammunition detonation', report);
        }
      }
    }
    if (m.kind === 'magazine' && h.after <= 0 && rng.chance(0.5)) kill(u, attacker, 'Magazine detonation', report);
    if ((m.kind === 'engine' || m.kind === 'fuel' || m.kind === 'engineRoom') && h.after < m.hp * 0.4 && rng.chance(0.3)) u.fire = Math.max(u.fire, 0.01);
  }
  checkDeath(u, attacker, report);
  if (attacker && attacker !== u) { u.lastDamagedBy = attacker; u.lastDamageTime = report.time; }
  report.killed = wasAlive && !u.alive;
}

export function kill(u: Unit, attacker: Unit | null, cause: string, report?: { cause: string; killed: boolean }) {
  if (!u.alive) return;
  u.alive = false;
  u.killedBy = attacker ?? u.lastDamagedBy;
  if (report) { report.cause = cause; report.killed = true; }
  (u as any).deathCause = cause;
}

/** Evaluates kill conditions; called after hits and each tick for fire/flooding. */
export function checkDeath(u: Unit, attacker: Unit | null, report?: { cause: string; killed: boolean }) {
  if (!u.alive) return;
  if (u.domain === 'ground') {
    if (u.crewAlive() < 2) kill(u, attacker, 'Crew knocked out', report);
  } else if (u.domain === 'air') {
    if (u.hp <= 0) kill(u, attacker, 'Airframe destroyed', report);
    else if (u.def.air?.heli) {
      if (u.kindAllDead('rotor')) kill(u, attacker, 'Main rotor destroyed', report);
      else if (u.kindAllDead('tail')) kill(u, attacker, 'Tail rotor destroyed', report);
      else if (u.crewAlive() === 0) kill(u, attacker, 'Crew killed', report);
    } else {
      if (u.kindAnyDead('wing')) kill(u, attacker, 'Wing torn off', report);
      else if (u.kindAllDead('tail')) kill(u, attacker, 'Tail destroyed', report);
      else if (u.crewAlive() === 0) kill(u, attacker, 'Pilot killed', report);
    }
  } else {
    if (u.hp <= 0) kill(u, attacker, 'Hull destroyed', report);
    else if (u.flooding >= 0.7) kill(u, attacker, 'Sunk by flooding', report);
  }
}

/**
 * Torpedo detonation under (or against) a hull. The shock and gas bubble break the keel rather than
 * holing the side: flooding scales with charge weight against the square root of displacement, so a
 * heavyweight torpedo sinks a destroyer outright while a carrier needs two.
 */
export function applyTorpedo(u: Unit, pos: Vector3, kg: number, attacker: Unit | null, time: number, label: string): ImpactReport {
  kg *= u.toughness;
  _q.copy(u.quat).invert();
  _v.copy(pos).sub(u.pos).applyQuaternion(_q);
  const p: [number, number, number] = [_v.x, _v.y, _v.z];
  const damaged: ModuleHit[] = [];
  const report: ImpactReport = {
    unit: u, attacker, label, localPoint: p, localDir: [0, 1, 0], face: 'bottom', part: 'hull', angleDeg: 90, effThickness: u.def.armor.bottom.ke,
    effPen: kg, result: 'blast', eraTriggered: false, spall: [], damaged, killed: false, cause: '', time,
  };
  const disp = u.def.naval?.displacement ?? 1000;
  u.flooding = Math.min(1.2, u.flooding + kg / (Math.sqrt(disp) * 2.2));
  u.hp -= 18 * Math.pow(kg, 0.9) * (1000 / Math.max(1000, disp)) ** 0.2;
  u.lastDamagedBy = attacker;
  u.lastDamageTime = time;
  // modules within the shock radius along the keel take heavy damage
  const r = 6 + 2.4 * Math.cbrt(kg);
  for (let i = 0; i < u.layout.modules.length; i++) {
    const m = u.layout.modules[i];
    const d = boxCenterDist(m.box, p);
    if (d < r) damageModule(u, i, 260 * Math.sqrt(kg) * (1 - d / r), damaged);
  }
  if (u.domain === 'naval' && kg > 40) u.fire = Math.max(u.fire, 0.01);
  checkDeath(u, attacker, report);
  if (!u.alive && !report.killed) { report.killed = true; report.cause = 'Keel broken by torpedo'; }
  else if (report.killed && report.cause === 'Sunk by flooding') report.cause = 'Keel broken by torpedo';
  return report;
}

/** Splash damage from an explosion at world position. Returns a report if anything was damaged. */
export function applyBlast(u: Unit, pos: Vector3, kg: number, rng: Rng, attacker: Unit | null, time: number, label: string): ImpactReport | null {
  kg *= u.toughness;
  if (kg <= 0 || !u.alive) return null;
  _q.copy(u.quat).invert();
  _v.copy(pos).sub(u.pos).applyQuaternion(_q);
  const p: [number, number, number] = [_v.x, _v.y, _v.z];
  let dist = Infinity;
  for (const b of u.layout.hull) dist = Math.min(dist, boxCenterDist(b, p));
  const r = u.domain === 'air' ? 6 + 3 * Math.cbrt(kg) : 2 + 2.2 * Math.cbrt(kg);
  if (dist > r) return null;
  const f = 1 - dist / r;
  const damaged: ModuleHit[] = [];
  const report: ImpactReport = {
    unit: u, attacker, label, localPoint: p, localDir: [0, -1, 0], face: 'top', part: 'hull', angleDeg: 0, effThickness: 0,
    effPen: hePen(kg) * f, result: 'blast', eraTriggered: false, spall: [], damaged, killed: false, cause: '', time,
  };
  const wasAlive = u.alive;
  if (u.domain === 'air') {
    u.hp -= 220 * Math.sqrt(kg) * f;
    internalBlast(u, p, kg * f * 0.3, damaged);
    for (let i = 0; i < u.layout.modules.length; i++) {
      const m = u.layout.modules[i];
      if (m.external && boxCenterDist(m.box, p) < r * 0.6) damageModule(u, i, 140 * Math.sqrt(kg) * f, damaged);
    }
  } else if (u.domain === 'naval') {
    u.hp -= 30 * Math.pow(kg, 0.85) * f;
    if (p[1] < 1 && kg > 5) u.flooding = Math.min(1, u.flooding + 0.02 * Math.sqrt(kg) * f);
    for (let i = 0; i < u.layout.modules.length; i++) {
      const m = u.layout.modules[i];
      if (m.external && boxCenterDist(m.box, p) < r) damageModule(u, i, 30 * Math.sqrt(kg) * f, damaged);
    }
  } else {
    // pick face most exposed to blast
    const faceN: FaceName = p[1] > u.def.dims[1] * 0.7 ? 'top' : Math.abs(p[2]) > Math.abs(p[0]) ? (p[2] > 0 ? 'front' : 'rear') : 'side';
    const armor = u.def.armor[faceN].ke;
    const pen = hePen(kg) * f;
    report.face = faceN;
    report.effThickness = armor;
    if (pen > armor) internalBlast(u, p, kg * f * 0.4, damaged);
    for (let i = 0; i < u.layout.modules.length; i++) {
      const m = u.layout.modules[i];
      if (m.external && boxCenterDist(m.box, p) < r * 0.8) damageModule(u, i, 25 * Math.cbrt(kg) * f * 2, damaged);
    }
  }
  if (!damaged.length && u.domain === 'ground') return null;
  finalize(u, report, rng, attacker, wasAlive);
  return report;
}
