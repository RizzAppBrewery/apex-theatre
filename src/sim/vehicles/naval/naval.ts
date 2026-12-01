import { Vector3, Quaternion, Euler } from 'three';
import { approach, approachAngle, clamp, DEG, smooth } from '../../../core/math';
import type { Unit } from '../../world/Unit';
import type { World } from '../../world/World';

const _q = new Quaternion(), _iq = new Quaternion(), _e = new Euler(), _l = new Vector3();

/** Engine telegraph detents: FULL ASTERN, 1/3 ASTERN, STOP, 1/3, 2/3, FULL, FLANK */
export const TELEGRAPH = [-1, -0.4, 0, 0.33, 0.66, 0.85, 1] as const;
export const TELEGRAPH_LABELS = ['FULL ASTERN', '1/3 ASTERN', 'STOP', '1/3 AHEAD', '2/3 AHEAD', 'FULL AHEAD', 'FLANK'];

/**
 * Surface vessel: telegraph speed, rudder turning scaled with flow speed,
 * 4-point Gerstner buoyancy (heave/pitch/roll) and flooding list/sinking.
 */
export function stepNaval(u: Unit, dt: number, w: World) {
  const def = u.def;
  const nav = def.naval!;
  const c = u.controls;
  const T = w.terrain;
  const mob = u.mobility();
  const sub = def.cls === 'submarine';
  if (sub) {
    // depth control: collective drives the commanded depth (player DIVE/SURFACE), AI writes depthCmd directly
    const seabed = -T.heightAt(u.pos.x, u.pos.z);
    const maxDepth = clamp(seabed - nav.draft - 6, 0, 240);
    if (u.alive) {
      u.depthCmd = clamp(u.depthCmd + c.collective * 8 * dt, 0, maxDepth);
      u.depth = approach(u.depth, Math.min(u.depthCmd, maxDepth), (1.2 + Math.abs(u.speed) * 0.25) * dt);
    } else u.depth = Math.min(seabed, u.depth + dt * 3);
  }
  if (u.alive) {
    const tgt = c.throttle >= 0 ? c.throttle * def.maxSpeed * mob : c.throttle * def.reverseSpeed * mob;
    u.speed = approach(u.speed, tgt, def.accel * dt * (Math.abs(tgt) < Math.abs(u.speed) ? 1.5 : 1));
    const flow = clamp(Math.abs(u.speed) / (def.maxSpeed * 0.5), 0.15, 1);
    const rudder = u.kindAllDead('rudder') ? 0.15 : 1;
    u.heading -= c.steer * def.turnRate * flow * rudder * dt * Math.sign(u.speed || 1);
  } else {
    u.speed = approach(u.speed, 0, def.accel * 2 * dt);
    u.flooding = Math.min(1.2, u.flooding + dt * 0.03);
  }
  const fx = Math.sin(u.heading), fz = Math.cos(u.heading);
  const nx = u.pos.x + fx * u.speed * dt, nz = u.pos.z + fz * u.speed * dt;
  const half = def.dims[2] * 0.5;
  // grounding check at bow / hull
  const bowDepth = T.heightAt(nx + fx * half * Math.sign(u.speed || 1), nz + fz * half * Math.sign(u.speed || 1));
  const hereDepth = T.heightAt(nx, nz);
  const lim = w.map.half + 800;
  const keel = nav.draft + (sub ? u.depth : 0);
  if (bowDepth > -keel * 0.6 - (sub ? 2 : 0) || hereDepth > -keel * 0.5 || Math.abs(nx) > lim || Math.abs(nz) > lim) {
    u.speed *= 0.2;
    if (Math.abs(u.speed) < 0.3) u.speed = 0;
  } else { u.pos.x = nx; u.pos.z = nz; }
  // ship-ship separation
  for (const o of w.grid.query(u.pos.x, u.pos.z, 200)) {
    if (o === u || o.domain !== 'naval') continue;
    // a submerged boat passes beneath surface hulls
    if ((sub && u.depth > o.def.naval!.draft + 3) || (o.def.cls === 'submarine' && o.depth > def.naval!.draft + 3)) continue;
    const dx = u.pos.x - o.pos.x, dz = u.pos.z - o.pos.z;
    const d = Math.hypot(dx, dz), min = (def.dims[2] + o.def.dims[2]) * 0.3;
    if (d > 0.01 && d < min) { u.pos.x += (dx / d) * (min - d) * 0.3; u.pos.z += (dz / d) * (min - d) * 0.3; }
  }
  // 4-point buoyancy
  const t = w.time;
  const L = def.dims[2] * 0.42, W = def.dims[0] * 0.42;
  if (sub && u.depth > 2) {
    // below the waves: no buoyancy motion, trim follows the dive
    const trim = -clamp((u.depthCmd - u.depth) * 0.012, -0.14, 0.14);
    u.pos.y = smooth(u.pos.y, -u.depth, 2, dt);
    const curPitch = (u as any)._pitch ?? 0, curRoll = (u as any)._roll ?? 0;
    const np = smooth(curPitch, u.alive ? trim : -0.25, 0.8, dt), nr = smooth(curRoll, u.alive ? -c.steer * u.speed / def.maxSpeed * 0.1 : 0.4, 0.8, dt);
    (u as any)._pitch = np; (u as any)._roll = nr;
    u.quat.setFromEuler(_e.set(-np, u.heading, nr, 'YXZ'));
    u.vel.set(fx * u.speed, 0, fz * u.speed);
    return;
  }
  const lx = Math.cos(u.heading), lz = -Math.sin(u.heading);
  const hb = w.waves.heightAt(u.pos.x + fx * L, u.pos.z + fz * L, t);
  const hs = w.waves.heightAt(u.pos.x - fx * L, u.pos.z - fz * L, t);
  const hp = w.waves.heightAt(u.pos.x + lx * W, u.pos.z + lz * W, t);
  const hsb = w.waves.heightAt(u.pos.x - lx * W, u.pos.z - lz * W, t);
  const heave = (hb + hs + hp + hsb) / 4;
  const inertia = clamp(nav.displacement / 2000, 0.6, 6);
  const sink = u.flooding * (nav.draft + def.dims[1] * 0.35) * (u.alive ? 0.35 : 1);
  u.pos.y = smooth(u.pos.y, heave - sink, 4 / inertia, dt);
  const pitch = Math.atan2(hb - hs, 2 * L) - (u.alive ? 0 : u.flooding * 0.05) - u.speed / def.maxSpeed * 0.015;
  const roll = Math.atan2(hp - hsb, 2 * W);
  u.listAngle = smooth(u.listAngle, u.flooding * (u.alive ? 12 : 28) * DEG, 0.5, dt);
  const curPitch = (u as any)._pitch ?? 0, curRoll = (u as any)._roll ?? 0;
  const np = smooth(curPitch, pitch, 3 / inertia, dt), nr = smooth(curRoll, roll + u.listAngle - c.steer * u.speed / def.maxSpeed * 0.06, 3 / inertia, dt);
  (u as any)._pitch = np; (u as any)._roll = nr;
  _q.setFromEuler(_e.set(-np, u.heading, nr, 'YXZ'));
  u.quat.copy(_q);
  u.vel.set(fx * u.speed, 0, fz * u.speed);

  // main gun turret slew. Gunnery is horizon-stabilised: aim is world-space, so wave motion is compensated.
  if (u.alive && def.turret) {
    _l.copy(c.aim).applyQuaternion(_iq.copy(u.quat).invert());
    const wantYaw = clamp(Math.atan2(_l.x, _l.z), -150 * DEG, 150 * DEG);
    const wantPitch = clamp(Math.asin(clamp(_l.y, -1, 1)), def.turret.minPitch * DEG, def.turret.maxPitch * DEG);
    const gunOk = !u.kindAllDead('mainGun');
    u.turretYaw = approachAngle(u.turretYaw, wantYaw, def.turret.yawRate * dt * (gunOk ? 1 : 0));
    u.gunPitch = approach(u.gunPitch, wantPitch, def.turret.pitchRate * dt * (gunOk ? 1 : 0));
  }
}
