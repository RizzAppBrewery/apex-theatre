import { Vector3, Quaternion, Euler } from 'three';
import { approach, approachAngle, clamp, DEG, smooth, wrapAngle } from '../../../core/math';
import type { Unit } from '../../world/Unit';
import type { World } from '../../world/World';
import { kill } from '../../damage/DamageModel';
import { stepCatapult, stepTrap, checkTrap } from '../naval/carrier';

const _l = new Vector3(), _f = new Vector3(), _left = new Vector3(), _q = new Quaternion(), _iq = new Quaternion(), _e = new Euler();
const AX_X = new Vector3(1, 0, 0), AX_Y = new Vector3(0, 1, 0), AX_Z = new Vector3(0, 0, 1);

export const CEILING = 15000;

/** Mouse-aim style "instructor": converts a desired world direction into stick commands. */
export function instructor(u: Unit, aim: Vector3, out: { pitch: number; roll: number; yaw: number }) {
  _iq.copy(u.quat).invert();
  _l.copy(aim).applyQuaternion(_iq);
  const angle = Math.acos(clamp(_l.z, -1, 1));
  let rollErr: number;
  if (_l.y >= 0) rollErr = Math.atan2(-_l.x, _l.y + 1e-4);
  else rollErr = angle < 0.6 ? Math.atan2(_l.x, -_l.y + 1e-4) : Math.atan2(-_l.x, _l.y + 1e-4);
  const engage = clamp((angle - 0.03) / 0.12, 0, 1);
  _left.set(1, 0, 0).applyQuaternion(u.quat);
  const level = clamp(-_left.y * 2.5, -1, 1);
  out.roll = clamp(rollErr * 2.2, -1, 1) * engage + level * (1 - engage);
  const pitchErr = Math.atan2(_l.y, Math.max(_l.z, 0.05) + (_l.z < 0 ? Math.abs(_l.z) : 0));
  out.pitch = clamp(pitchErr * 4, -1, 1) * clamp(1.3 - Math.abs(rollErr) * (_l.y >= 0 ? 0.6 : 0.2), 0.25, 1);
  if (_l.z < 0 && _l.y >= 0) out.pitch = 1;
  out.yaw = clamp(-_l.x * 4, -1, 1) * 0.7;
  return out;
}

const _cmd = { pitch: 0, roll: 0, yaw: 0 };
const _aim = new Vector3();

export function stepAir(u: Unit, dt: number, w: World) {
  const a = u.def.air!;
  if (a.heli) return stepHeli(u, dt, w);
  const T = w.terrain;
  if (!u.alive) {
    // wreck: ballistic fall with spin
    u.vel.y -= 9.81 * dt;
    u.vel.multiplyScalar(1 - 0.15 * dt);
    if (u.pos.y > T.surfaceAt(u.pos.x, u.pos.z) + 1) {
      u.pos.addScaledVector(u.vel, dt);
      u.quat.multiply(_q.setFromAxisAngle(AX_Z, 2.5 * dt)).multiply(_q.setFromAxisAngle(AX_X, 0.4 * dt));
    } else {
      u.vel.set(0, 0, 0);
      if (!u.wreckSink) { u.wreckSink = 1; w.explode(u.pos, 30, null, 'Crash', T.heightAt(u.pos.x, u.pos.z) < 0); }
    }
    return;
  }
  if (a.prop) u.rotorSpin += dt * (14 + u.throttle * 32);
  if (stepCatapult(u, dt, w) || stepTrap(u, dt, w)) return;
  const c = u.controls;
  // safety overrides: terrain, bounds, ceiling
  _aim.copy(c.aim);
  const agl = u.pos.y - T.surfaceAt(u.pos.x, u.pos.z);
  _f.set(0, 0, 1).applyQuaternion(u.quat);
  const lookAhead = T.surfaceAt(u.pos.x + _f.x * u.speed * 3, u.pos.z + _f.z * u.speed * 3);
  const half = w.map.half + 1800;
  if (Math.abs(u.pos.x) > half || Math.abs(u.pos.z) > half) {
    _aim.set(-u.pos.x, 0, -u.pos.z).normalize();
    _aim.y = 0.1;
    _aim.normalize();
  }
  if ((!c.directStick || !u.playerControlled) && !u.landing) {
    if (agl < 140 || u.pos.y < lookAhead + 120) { _aim.y = Math.max(_aim.y, 0.35); _aim.normalize(); }
    if (u.pos.y > CEILING) { _aim.y = Math.min(_aim.y, -0.1); _aim.normalize(); }
  }
  let cmd = _cmd;
  if (c.directStick) { cmd.pitch = c.stick.pitch; cmd.roll = c.stick.roll; cmd.yaw = c.stick.yaw; }
  else cmd = instructor(u, _aim, _cmd);

  const v = u.speed;
  const q = clamp((v - a.stall * 0.6) / (a.stall * 1.6), 0.12, 1);
  const vec = a.vectoring === 3 ? 0.65 : a.vectoring === 2 ? 0.45 : 0;
  const auth = Math.min(1, q + vec * (1 - q));
  const tailHealth = u.kindHealth('tail');
  const gLimit = 9.5 * 9.81;
  const maxPitchRate = Math.min(a.pitchRate * (0.5 + 0.5 * tailHealth), gLimit / Math.max(v, 25) + vec * 0.5);
  const pr = cmd.pitch * maxPitchRate * auth;
  const rr = cmd.roll * a.rollRate * auth;
  const yr = cmd.yaw * a.yawRate * auth;
  u.quat.multiply(_q.setFromAxisAngle(AX_X, -pr * dt));
  u.quat.multiply(_q.setFromAxisAngle(AX_Z, rr * dt));
  u.quat.multiply(_q.setFromAxisAngle(AX_Y, -yr * dt));
  u.quat.normalize();
  u.gLoad = smooth(u.gLoad, 1 + (pr * v) / 9.81, 6, dt);

  // energy
  const eng = Math.max(0.1, u.kindHealth('engine'));
  u.throttle = clamp(u.playerControlled ? c.throttle : c.throttle || u.throttle, 0, 1);
  const thrust = (u.throttle * a.thrust + (c.afterburner ? a.abThrust - a.thrust : 0)) * eng;
  _f.set(0, 0, 1).applyQuaternion(u.quat);
  const induced = Math.abs(pr) * v * 0.11 * (1 - vec * 0.3);
  const dv = thrust - a.drag * v * v - 9.81 * _f.y - induced - (c.throttle < 0.05 && !c.afterburner ? 6 : 0);
  u.speed = clamp(v + dv * dt, 0, u.def.maxSpeed * 1.08);
  // lift deficit: sag below stall
  const sag = Math.max(0, a.stall * 1.25 - u.speed) * 0.55;
  u.stalled = u.speed < a.stall;
  if (u.stalled) u.quat.premultiply(_q.setFromAxisAngle(_left.set(1, 0, 0).applyQuaternion(u.quat), 0.6 * dt * (1 - u.speed / a.stall)));
  u.vel.copy(_f).multiplyScalar(u.speed);
  u.vel.y -= sag;
  u.pos.addScaledVector(u.vel, dt);
  // collision
  const ground = T.surfaceAt(u.pos.x, u.pos.z);
  const bTop = T.buildings.length && u.pos.y < 120 ? T.buildingTopAt(u.pos.x, u.pos.z) : -Infinity;
  if (u.pos.y < Math.max(ground, bTop) + 1.5) {
    kill(u, w.time - u.lastDamageTime < 15 ? u.lastDamagedBy : null, 'Crashed');
    u.pos.y = ground + 1.5;
  }
  checkTrap(u, w);
}

const _hv = new Vector3();
function stepHeli(u: Unit, dt: number, w: World) {
  const T = w.terrain;
  const def = u.def;
  const a = def.air!;
  const ground = T.surfaceAt(u.pos.x, u.pos.z);
  u.rotorSpin += dt * (u.alive ? 28 : 6);
  if (!u.alive) {
    u.vel.y -= 9.81 * dt;
    u.vel.x *= 1 - dt; u.vel.z *= 1 - dt;
    if (u.pos.y > ground + 1) {
      u.pos.addScaledVector(u.vel, dt);
      u.quat.multiply(_q.setFromAxisAngle(AX_Y, 3 * dt));
    } else if (!u.wreckSink) { u.wreckSink = 1; u.vel.set(0, 0, 0); w.explode(u.pos, 20, null, 'Crash', ground < 0); }
    return;
  }
  const c = u.controls;
  const eng = u.kindHealth('engine');
  // heading follows aim horizontally (instructor) plus manual yaw
  const aimYaw = Math.atan2(c.aim.x, c.aim.z);
  if (!c.directStick) u.heading = approachAngle(u.heading, aimYaw, a.yawRate * 0.8 * dt);
  u.heading -= c.steer * a.yawRate * dt;
  const fwdX = Math.sin(u.heading), fwdZ = Math.cos(u.heading);
  const leftX = Math.cos(u.heading), leftZ = -Math.sin(u.heading);
  const maxS = def.maxSpeed * (0.5 + 0.5 * eng);
  const tvx = fwdX * c.throttle * maxS - leftX * c.strafe * maxS * 0.35;
  const tvz = fwdZ * c.throttle * maxS - leftZ * c.strafe * maxS * 0.35;
  const climb = a.maxClimb! * (0.3 + 0.7 * eng);
  let tvy = c.collective * climb;
  const agl = u.pos.y - ground;
  if (agl < 6 && tvy < 0) tvy *= agl / 6;
  if (u.pos.y > 1500) tvy = Math.min(tvy, 0);
  const acc = def.accel * dt;
  const ax = clamp(tvx - u.vel.x, -acc, acc), az = clamp(tvz - u.vel.z, -acc, acc);
  u.vel.x += ax; u.vel.z += az;
  u.vel.y = approach(u.vel.y, tvy, acc * 1.2);
  u.pos.addScaledVector(u.vel, dt);
  const minY = Math.max(ground, T.buildings.length ? T.buildingTopAt(u.pos.x, u.pos.z) : -Infinity) + 1.2;
  if (u.pos.y < minY) {
    if (u.vel.y < -9) kill(u, u.lastDamagedBy, 'Crashed');
    u.pos.y = minY;
    u.vel.y = Math.max(0, u.vel.y);
  }
  const half = w.map.half + 1200;
  u.pos.x = clamp(u.pos.x, -half, half);
  u.pos.z = clamp(u.pos.z, -half, half);
  u.speed = Math.hypot(u.vel.x, u.vel.z);
  // body attitude: nose down with forward accel/speed, bank into lateral motion
  const fwdSpeed = u.vel.x * fwdX + u.vel.z * fwdZ;
  const latSpeed = u.vel.x * leftX + u.vel.z * leftZ;
  const pitch = -clamp(fwdSpeed / def.maxSpeed, -1, 1) * 0.22 - (ax * fwdX + az * fwdZ) / Math.max(acc, 1e-3) * 0.06;
  const roll = clamp(-latSpeed / def.maxSpeed, -1, 1) * 0.3;
  _q.setFromEuler(_e.set(pitch, u.heading, roll, 'YXZ'));
  u.quat.slerp(_q, Math.min(1, dt * 4));
  // chin gun turret slaved to sight
  _hv.copy(c.aim).applyQuaternion(_iq.copy(u.quat).invert());
  const t = def.turret!;
  u.turretYaw = approachAngle(u.turretYaw, clamp(Math.atan2(_hv.x, _hv.z), -110 * DEG, 110 * DEG), t.yawRate * dt);
  u.gunPitch = approach(u.gunPitch, clamp(Math.asin(clamp(_hv.y, -1, 1)), t.minPitch * DEG, t.maxPitch * DEG), t.pitchRate * dt);
  void wrapAngle;
}
