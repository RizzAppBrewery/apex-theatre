import { Vector3, Matrix4, Quaternion } from 'three';
import { approach, approachAngle, clamp, DEG } from '../../../core/math';
import type { Unit } from '../../world/Unit';
import type { World } from '../../world/World';

const _n = { x: 0, y: 1, z: 0 };
const _up = new Vector3(), _f = new Vector3(), _x = new Vector3(), _m = new Matrix4(), _q = new Quaternion(), _l = new Vector3();

/** Tracked/wheeled ground vehicle: terrain-following kinematics, neutral steer, turret slew to aim. */
export function stepGround(u: Unit, dt: number, w: World) {
  const def = u.def;
  const c = u.controls;
  const T = w.terrain;
  if (!u.alive) {
    u.speed = approach(u.speed, 0, 6 * dt);
  } else {
    const mob = u.mobility();
    const tgt = c.throttle >= 0 ? c.throttle * def.maxSpeed * mob : c.throttle * def.reverseSpeed * mob;
    const braking = Math.sign(tgt) !== Math.sign(u.speed) || Math.abs(tgt) < Math.abs(u.speed);
    u.speed = approach(u.speed, tgt, def.accel * dt * (braking ? 2.2 : 1));
    const tr = def.turnRate * Math.max(mob, 0) * (1 - 0.35 * Math.abs(u.speed) / def.maxSpeed);
    u.heading -= c.steer * tr * dt * (u.speed < -0.5 ? -1 : 1);
  }
  // slope resistance
  T.normalAt(u.pos.x, u.pos.z, _n);
  _f.set(Math.sin(u.heading), 0, Math.cos(u.heading));
  const slopeAlong = -(_n.x * _f.x + _n.z * _f.z) * Math.sign(u.speed || 1); // >0 uphill
  if (slopeAlong > 0.45) u.speed *= 1 - clamp((slopeAlong - 0.45) * 4, 0, 0.9) * dt * 6;

  const nx = u.pos.x + _f.x * u.speed * dt;
  const nz = u.pos.z + _f.z * u.speed * dt;
  const h = T.heightAt(nx, nz);
  const half = w.map.half + 600;
  const blocked = h < -1.6 || Math.abs(nx) > half || Math.abs(nz) > half || T.buildingTopAt(nx, nz) > h + 1;
  if (blocked) u.speed = 0;
  else { u.pos.x = nx; u.pos.z = nz; }
  // collide with other ground units (simple push-apart)
  if (u.alive) for (const o of w.grid.query(u.pos.x, u.pos.z, 12)) {
    if (o === u || o.domain !== 'ground') continue;
    const dx = u.pos.x - o.pos.x, dz = u.pos.z - o.pos.z;
    const d = Math.hypot(dx, dz), min = (u.def.dims[2] + o.def.dims[2]) * 0.3;
    if (d > 0.01 && d < min) { u.pos.x += (dx / d) * (min - d) * 0.5; u.pos.z += (dz / d) * (min - d) * 0.5; u.speed *= 0.9; }
  }
  // installations: drive round fuel tanks and radar masts
  if (u.alive) for (const st of w.structures.list) {
    const dx = u.pos.x - st.pos.x, dz = u.pos.z - st.pos.z;
    const d = Math.hypot(dx, dz), min = st.r + u.def.dims[0] * 0.5 + (st.kind === 'radar' ? -1.5 : 0.5);
    if (d > 0.01 && d < min) { u.pos.x += (dx / d) * (min - d); u.pos.z += (dz / d) * (min - d); u.speed *= 0.85; }
  }
  // settled wrecks are solid obstacles too
  if (u.alive) for (const wk of w.wrecks.list) {
    if (!wk.solid) continue;
    const dx = u.pos.x - wk.pos.x, dz = u.pos.z - wk.pos.z;
    const d = Math.hypot(dx, dz), min = (u.def.dims[2] * 0.3 + wk.hz * 0.6);
    if (d > 0.01 && d < min) { u.pos.x += (dx / d) * (min - d); u.pos.z += (dz / d) * (min - d); u.speed *= 0.85; }
  }
  u.pos.y = Math.max(T.heightAt(u.pos.x, u.pos.z), -1.4);

  // orientation from terrain normal (averaged over hull footprint)
  const L = def.dims[2] * 0.4, W = def.dims[0] * 0.4;
  const hf = T.heightAt(u.pos.x + _f.x * L, u.pos.z + _f.z * L), hb = T.heightAt(u.pos.x - _f.x * L, u.pos.z - _f.z * L);
  const hl = T.heightAt(u.pos.x + _f.z * W, u.pos.z - _f.x * W), hr = T.heightAt(u.pos.x - _f.z * W, u.pos.z + _f.x * W);
  const pitch = Math.atan2(hf - hb, 2 * L);
  const roll = Math.atan2(hl - hr, 2 * W);
  _f.set(Math.sin(u.heading) * Math.cos(pitch), Math.sin(pitch), Math.cos(u.heading) * Math.cos(pitch));
  _x.set(Math.cos(u.heading), 0, -Math.sin(u.heading)); // local +X (left) before roll
  _x.applyAxisAngle(_f, roll).normalize();
  _up.crossVectors(_f, _x).normalize();
  _x.crossVectors(_up, _f).normalize();
  _m.makeBasis(_x, _up, _f);
  _q.setFromRotationMatrix(_m);
  u.quat.slerp(_q, Math.min(1, dt * 10));
  u.vel.subVectors(u.pos, u.prevPos).divideScalar(dt);

  // turret slew to aim
  if (u.alive && def.turret) {
    _l.copy(c.aim).applyQuaternion(_q.copy(u.quat).invert());
    const wantYaw = Math.atan2(_l.x, _l.z);
    const wantPitch = clamp(Math.asin(clamp(_l.y, -1, 1)), def.turret.minPitch * DEG, def.turret.maxPitch * DEG);
    const mul = u.turretSpeedMul();
    u.turretYaw = approachAngle(u.turretYaw, wantYaw, def.turret.yawRate * mul * dt);
    u.gunPitch = approach(u.gunPitch, wantPitch, def.turret.pitchRate * mul * dt);
  }
}
