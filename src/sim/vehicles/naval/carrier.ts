import { Vector3, Quaternion, Euler } from 'three';
import { approach, clamp } from '../../../core/math';
import type { Unit } from '../../world/Unit';
import type { World } from '../../world/World';
import { kill } from '../../damage/DamageModel';

/**
 * Carrier aviation: EMALS catapult launches and arrested landings on a friendly carrier.
 * All deck geometry is in carrier-local metres (+Z bow, +X port, Y up from the waterline) and is
 * shared with the procedural carrier model so jets sit exactly on the painted deck.
 */
export const DECK_Y = 19.5;
/** bow catapult track: starts near midships, ends at the bow */
export const CAT_START = new Vector3(-9, DECK_Y, 18);
export const CAT_LEN = 140;
/** angled landing area (canted 9° to port), wires near the stern */
export const LAND_ANGLE = 0.157;
export const LAND_ORIGIN = new Vector3(4, DECK_Y, -125);
export const LAND_LEN = 210;
export const LAND_HALF_W = 18;

const _q = new Quaternion(), _iq = new Quaternion(), _v = new Vector3(), _f = new Vector3(), _e = new Euler();

export function toCarrierLocal(c: Unit, p: Vector3, out: Vector3) {
  return out.copy(p).sub(c.pos).applyQuaternion(_iq.copy(c.quat).invert());
}
export function fromCarrierLocal(c: Unit, l: Vector3, out: Vector3) {
  return out.copy(l).applyQuaternion(c.quat).add(c.pos);
}

/** Put a carrier-capable jet on the catapult of its carrier. */
export function launchFromCarrier(u: Unit, carrier: Unit) {
  u.carrier = carrier;
  u.cat = 0;
  u.catDist = 0;
  u.trap = -1;
  u.speed = 0;
  u.throttle = 1;
  u.landing = false;
  placeOnDeck(u, carrier, CAT_START.x, CAT_START.z, 0);
  u.prevPos.copy(u.pos);
  u.prevQuat.copy(u.quat);
}

function placeOnDeck(u: Unit, c: Unit, lx: number, lz: number, yawOff: number) {
  _v.set(lx, DECK_Y + u.def.dims[1] * 0.42, lz);
  fromCarrierLocal(c, _v, u.pos);
  u.quat.copy(c.quat).multiply(_q.setFromEuler(_e.set(0, yawOff, 0)));
  u.heading = c.heading + yawOff;
}

/** Catapult stroke: 0 → launch speed over the track, riding the moving deck. Returns true while active. */
export function stepCatapult(u: Unit, dt: number, w: World): boolean {
  if (u.cat < 0) return false;
  const c = u.carrier;
  if (!c || !c.alive) { u.cat = -1; return false; }
  const a = u.def.air!;
  const vLaunch = a.stall * 1.55;
  const accel = (vLaunch * vLaunch) / (2 * CAT_LEN);
  u.cat += dt;
  // short hold for the shuttle to tension, then full stroke
  if (u.cat > 1.2) u.speed = Math.min(vLaunch, u.speed + accel * dt);
  u.catDist += u.speed * dt;
  placeOnDeck(u, c, CAT_START.x, CAT_START.z + u.catDist, 0);
  _f.set(0, 0, 1).applyQuaternion(c.quat);
  u.vel.copy(_f).multiplyScalar(u.speed).add(c.vel);
  u.controls.aim.copy(_f).add(_v.set(0, 0.14, 0)).normalize();
  if (u.catDist >= CAT_LEN) {
    // end of stroke: airborne, slight rotation
    u.cat = -1;
    u.speed = vLaunch + c.speed;
    u.quat.multiply(_q.setFromEuler(_e.set(-0.12, 0, 0)));
    if (u.isPlayer) w.radio('Catapult launch: airborne', u.team, 'good');
  }
  return true;
}

/** Trapped on deck: decelerate on the wire, rearm and refuel, then taxi to the catapult. Returns true while active. */
export function stepTrap(u: Unit, dt: number, w: World): boolean {
  if (u.trap < 0) return false;
  const c = u.carrier;
  if (!c || !c.alive) { u.trap = -1; return false; }
  u.trap += dt;
  u.speed = approach(u.speed, 0, 32 * dt);
  u.catDist += u.speed * dt; // distance rolled out along the landing area
  const lx = LAND_ORIGIN.x + Math.sin(LAND_ANGLE) * u.catDist, lz = LAND_ORIGIN.z + Math.cos(LAND_ANGLE) * u.catDist;
  placeOnDeck(u, c, lx, lz, LAND_ANGLE);
  u.vel.copy(c.vel);
  if (u.speed <= 0 && u.trap > 2.5 && !(u as any)._rearmed) {
    (u as any)._rearmed = true;
    for (const ws of u.weapons) { ws.ammo = ws.mount.ammo; ws.cooldown = 0; }
    u.cm = u.def.countermeasures;
    u.hp = u.def.hp;
    for (let i = 0; i < u.modHp.length; i++) u.modHp[i] = u.modMax[i];
    u.fire = 0;
    if (u.isPlayer) w.radio('Rearmed and refuelled: taxi to catapult', u.team, 'good');
  }
  if (u.trap > 7) {
    (u as any)._rearmed = false;
    u.trap = -1;
    launchFromCarrier(u, c);
  }
  return true;
}

/**
 * Arrested-landing check after a flight step. Catches the wire when the jet is over the landing area,
 * low, slow and lined up; crashes it into the deck when it hits the ship any other way.
 */
export function checkTrap(u: Unit, w: World) {
  if (!u.def.air?.carrier || u.cat >= 0 || u.trap >= 0) return;
  const c = w.carrierFor(u.team);
  u.landing = false;
  if (!c) return;
  const l = toCarrierLocal(c, u.pos, _v);
  if (Math.abs(l.z) > 900 || Math.abs(l.x) > 300) return;
  // approach corridor: astern and below 700 m, flying roughly the deck heading
  _f.set(0, 0, 1).applyQuaternion(u.quat).applyQuaternion(_iq.copy(c.quat).invert());
  const aligned = _f.z > Math.cos(0.5);
  if (aligned && l.z < 120 && l.y < 700 && u.speed < u.def.air.stall * 2.6) u.landing = true;
  const half = c.def.dims[2] / 2, beam = c.def.dims[0] / 2;
  if (Math.abs(l.z) > half || Math.abs(l.x) > beam || l.y > DECK_Y + 6) return;
  // inside the ship's footprint at deck height: wire or wreck
  const ax = l.x - LAND_ORIGIN.x, az = l.z - LAND_ORIGIN.z;
  const along = ax * Math.sin(LAND_ANGLE) + az * Math.cos(LAND_ANGLE);
  const across = ax * Math.cos(LAND_ANGLE) - az * Math.sin(LAND_ANGLE);
  const onLandingArea = along > -10 && along < LAND_LEN * 0.45 && Math.abs(across) < LAND_HALF_W;
  const sink = u.vel.y - c.vel.y;
  if (onLandingArea && aligned && u.speed < u.def.air.stall * 2.6 && sink > -14) {
    u.trap = 0;
    u.catDist = clamp(along, 0, LAND_LEN * 0.45);
    u.carrier = c;
    u.landing = false;
    if (u.isPlayer) w.radio('Trap! Caught the 3-wire', u.team, 'good');
    return;
  }
  if (l.y < DECK_Y + 1.5) kill(u, u.lastDamagedBy, 'Crashed on the carrier deck');
}
