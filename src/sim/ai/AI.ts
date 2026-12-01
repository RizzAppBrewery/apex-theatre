import { Vector3 } from 'three';
import { clamp, wrapAngle, Rng } from '../../core/math';
import type { Unit, WeaponState, Trackable } from '../world/Unit';
import { Missile, type World } from '../world/World';
import { Unit as UnitClass } from '../world/Unit';
import { toCarrierLocal, fromCarrierLocal, LAND_ORIGIN, LAND_ANGLE, DECK_Y } from '../vehicles/naval/carrier';
import { leadSolution } from '../ballistics/guidance';
import { SHELLS } from '../../data/weapons';

export type Skill = 'recruit' | 'veteran' | 'ace';
const SKILL = {
  recruit: { aimErr: 0.012, react: 1.6, fireCone: 0.025, cmChance: 0.35 },
  veteran: { aimErr: 0.006, react: 0.9, fireCone: 0.015, cmChance: 0.65 },
  ace: { aimErr: 0.0025, react: 0.45, fireCone: 0.01, cmChance: 0.9 },
};

export interface AIState {
  target: Trackable | null;
  retarget: number;
  waypoint: Vector3;
  wpTimer: number;
  evade: number;
  evadeDir: Vector3;
  missileTimer: number;
  ciwsHold: number;
  aimNoise: Vector3;
  orbit: number;
  stuck: number;
  lastPos: Vector3;
  reverse: number;
  role: 'cap' | 'strike' | 'assault' | 'defend';
  holdPos: Vector3 | null;
  /** already reacted to the current laser warning */
  lwrReacted: boolean;
}

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _lead = new Vector3();

export class AIController {
  rng: Rng;
  constructor(readonly world: World, public skill: Skill = 'veteran', seed = 7) {
    this.rng = new Rng(seed);
  }

  init(u: Unit) {
    const s: AIState = {
      target: null, retarget: this.rng.range(0, 1), waypoint: u.pos.clone(), wpTimer: 0, evade: 0, evadeDir: new Vector3(), lwrReacted: false,
      missileTimer: this.rng.range(2, 6), ciwsHold: 0, aimNoise: new Vector3(), orbit: this.rng.range(0, Math.PI * 2), stuck: 0,
      lastPos: u.pos.clone(), reverse: 0,
      role: u.def.cls === 'fighter' ? (u.weapons.some((w) => w.def.targets.includes('ground') && w.def.kind !== 'auto') && this.rng.chance(0.35) ? 'strike' : 'cap') : u.def.cls === 'attacker' || u.def.cls === 'heli' || u.def.cls === 'drone' || u.def.cls === 'bomber' ? 'strike' : 'assault',
      holdPos: null,
    };
    u.ai = s;
    return s;
  }

  step = (u: Unit, dt: number) => {
    const s: AIState = u.ai ?? this.init(u);
    const sk = SKILL[this.skill];
    s.retarget -= dt;
    s.missileTimer -= dt;
    s.evade -= dt;
    if (s.target && (!s.target.alive || (s.target as any).team === u.team)) s.target = null;
    if (s.retarget <= 0) {
      s.retarget = sk.react + this.rng.range(0, 0.8);
      s.target = this.pickTarget(u);
      s.aimNoise.set(this.rng.range(-1, 1), this.rng.range(-1, 1), this.rng.range(-1, 1)).multiplyScalar(sk.aimErr);
    }
    // defensive reactions
    if (u.rwr.launch > 0 && s.evade <= 0) {
      if (this.rng.chance(sk.cmChance)) u.controls.countermeasure = true;
      if (u.domain === 'ground' && u.smokeCharges > 0 && this.rng.chance(sk.cmChance * 0.6)) u.controls.smoke = true;
      s.evade = 3.5;
      s.evadeDir.set(this.rng.range(-1, 1), this.rng.chance(0.5) ? -0.4 : 0.2, this.rng.range(-1, 1)).normalize();
    }
    // laser warning receiver: a rangefinder or designator on the hull, pop thermal smoke toward it
    if (u.domain === 'ground' && u.rwr.laser > 0 && u.smokeCharges > 0 && u.smokeCooldown <= 0 && !s.lwrReacted) {
      s.lwrReacted = true;
      if (this.rng.chance(0.35 + sk.cmChance * 0.6)) u.controls.smoke = true;
    }
    if (u.rwr.laser <= 0) s.lwrReacted = false;
    if (u.domain === 'ground') this.ground(u, s, dt);
    else if (u.domain === 'air') { if (u.def.air?.heli) this.heli(u, s, dt); else this.jet(u, s, dt); }
    else this.naval(u, s, dt);
  };

  // ---------------------------------------------------------------- targeting
  private canEngage(u: Unit, t: Unit) {
    return u.weapons.some((w) => w.ammo > 0 && this.world.canTarget(w.def, t) && u.pos.distanceTo(t.pos) < w.def.range * 1.1);
  }

  /** Units with fire-mission weapons (GPS rockets, cruise missiles) engage anything the team has tracked. */
  private firesMissions(u: Unit) {
    return u.weapons.some((w) => w.ammo > 0 && w.def.missile?.seeker === 'gps' && w.def.missile.lockCone >= 180);
  }

  pickTarget(u: Unit): Trackable | null {
    const w = this.world;
    let best: Trackable | null = null, bestScore = Infinity;
    const cls = u.def.cls;
    // air-defense units prioritise inbound missiles against friendlies
    if ((cls === 'spaa' || cls === 'destroyer' || cls === 'cruiser') && u.weapons.some((x) => x.def.missile?.seeker && x.def.targets.includes('air') && x.ammo > 0)) {
      for (let i = 0; i < w.missiles.count; i++) {
        const m = w.missiles.items[i];
        if (!m.alive || m.team === u.team || m.weapon.kind === 'bomb' || m.engaged >= (m.spec.explosive > 50 ? 2 : 1)) continue;
        const d = m.pos.distanceTo(u.pos);
        if (d < 9000 && d > 600 && m.target && (m.target as Unit).team === u.team) {
          const score = d * 0.3;
          if (score < bestScore) { bestScore = score; best = m; }
        }
      }
      if (best) return best;
    }
    const missions = this.firesMissions(u);
    for (const t of w.units) {
      if (!t.alive || t.team === u.team) continue;
      if (!this.canEngage(u, t)) continue;
      const d = u.pos.distanceTo(t.pos);
      if (!w.canSee(u, t) && !(missions && w.teamSpotted[u.team].has(t))) continue;
      let pref = 1;
      if (cls === 'spaa') pref = t.domain === 'air' ? 0.2 : 3;
      else if (cls === 'mbt') pref = t.domain === 'ground' ? (t.def.cls === 'mbt' ? 0.8 : 0.6) : t.domain === 'air' ? (t.def.air?.heli ? 1 : 3) : 1.5;
      else if (cls === 'ifv') pref = t.domain === 'air' && t.def.air?.heli ? 0.6 : t.domain === 'naval' && t.def.dims[2] < 60 ? 0.7 : 1;
      else if (u.domain === 'air' && !u.def.air?.heli) {
        const role = (u.ai as AIState)?.role;
        pref = t.domain === 'air' ? (role === 'cap' ? 0.3 : 2.5) : role === 'strike' ? (t.def.cls === 'spaa' ? 0.7 : 1) : 4;
      } else if (u.def.air?.heli) pref = t.domain === 'air' ? (t.def.air?.heli ? 1.2 : 6) : t.def.cls === 'spaa' ? 0.7 : 1;
      else if (cls === 'artillery') pref = t.domain === 'ground' ? (t.def.cls === 'spaa' || t.def.cls === 'artillery' ? 0.5 : 1) : 1.3;
      else if (cls === 'submarine') pref = t.domain === 'naval' ? (t.def.cls === 'carrier' ? 0.4 : 0.7) : 1.5;
      else if (u.domain === 'naval') pref = t.domain === 'naval' ? (t.def.cls === 'submarine' ? 0.5 : 0.7) : t.domain === 'air' ? 1 : 1.3;
      // a freshly spawned or swapped-in vehicle gets a few seconds to get its bearings
      if (t.shield > 0) pref *= 6;
      const score = d * pref;
      if (score < bestScore) { bestScore = score; best = t; }
    }
    return best;
  }

  /** Nearest living enemy radar site or fuel tank in gun range with a clear line of fire, if any. */
  private structCache = new Map<number, { at: number; st: ReturnType<AIController['findStructure']> }>();
  private structureTarget(u: Unit) {
    const c = this.structCache.get(u.id);
    if (c && this.world.time - c.at < 0.5 && (!c.st || c.st.alive)) return c.st;
    const st = this.findStructure(u);
    this.structCache.set(u.id, { at: this.world.time, st });
    return st;
  }

  private findStructure(u: Unit) {
    const w = this.world;
    const gun = u.weapons.find((x) => x.mount.slot === 'primary');
    if (!gun || !gun.def.targets.includes('ground')) return null;
    let best = null as null | (typeof w.structures.list)[number], bd = Math.min(gun.def.range, 2500);
    for (const st of w.structures.list) {
      if (!st.alive || st.team === u.team) continue;
      const d = u.pos.distanceTo(st.pos);
      if (d > bd) continue;
      if (!w.terrain.los(u.pos.x, u.pos.y + 2.5, u.pos.z, st.pos.x, st.pos.y + Math.min(st.h, 6), st.pos.z)) continue;
      bd = d; best = st;
    }
    return best;
  }

  /** Aim controls at target with ballistic lead for weapon w. Returns angle error (rad) between gun and solution. */
  private aimAt(u: Unit, w: WeaponState, t: Trackable, s: AIState) {
    const world = this.world;
    world.muzzle(u, w, _a, _b);
    const shell = u.currentShell(w);
    const speed = shell ? shell.speed : 600;
    const drag = shell ? shell.drag : 0;
    const tp = _c.copy(t.pos);
    if (t instanceof Missile === false && (t as Unit).domain === 'ground') tp.y += 1.4;
    if ((t as Unit).domain === 'naval') tp.y += (t as Unit).def.dims[1] * 0.25;
    const relVel = _b.copy(t.vel).sub(u.domain === 'air' ? u.vel : _lead.set(0, 0, 0));
    leadSolution(_a, tp, relVel, speed, drag, true, _lead);
    const dir = _lead.sub(_a).normalize().add(s.aimNoise).normalize();
    u.controls.aim.copy(dir);
    // compare with actual gun direction
    const gun = world.muzzle(u, w, _a, _b);
    void gun;
    return Math.acos(clamp(_b.dot(dir), -1, 1));
  }

  private selectShellFor(u: Unit, w: WeaponState, t: Trackable) {
    const sh = w.def.shells;
    if (!sh || sh.length < 2) return;
    const isAir = (t as Unit).domain === 'air' || t instanceof Missile;
    const wantType = isAir ? ['MPAT', 'HEVT', 'HE'] : (t as Unit).domain === 'naval' ? ['HE', 'HEVT', 'MPAT', 'HEAT', 'SAP'] : ['APFSDS', 'HEAT'];
    for (let i = 0; i < sh.length; i++) if (wantType.includes(SHELLS[sh[i]].type)) { w.shellIdx = i; return; }
  }

  private fireGuided(u: Unit, t: Trackable, maxRangeFrac = 0.9, filter?: (w: WeaponState) => boolean) {
    const w = this.world;
    const d = u.pos.distanceTo(t.pos);
    const dom = t instanceof Missile ? 'air' : (t as Unit).domain;
    if (!(t instanceof Missile) && w.inboundCount(t) >= ((t as Unit).maxInbound || (dom === 'naval' ? 3 : 2))) return false;
    if (t instanceof UnitClass && (t.shield > 0 || t.launchGate > 0)) return false;
    for (const ws of u.weapons) {
      const m = ws.def.missile;
      if (!m || ws.ammo <= 0 || ws.cooldown > 0) continue;
      if (!ws.def.targets.includes(dom as any)) continue;
      if (t instanceof UnitClass && !w.canTarget(ws.def, t)) continue;
      if (filter && !filter(ws)) continue;
      if (d > m.range * maxRangeFrac || d < m.minRange * 1.2) continue;
      if (t instanceof Missile && m.seeker !== 'active' && m.seeker !== 'saclos' && m.seeker !== 'ir') continue;
      if (!(t instanceof Missile) && dom === 'air' && (m.seeker === 'radar' || m.seeker === 'active')) {
        const rr = Math.max(u.def.radar, 8000) * Math.pow(Math.max((t as Unit).def.rcs, 0.0001), 0.25);
        if (d > rr) continue;
        (t as Unit).rwr.lock = 1.5;
        (t as Unit).rwr.bearing = Math.atan2(u.pos.x - t.pos.x, u.pos.z - t.pos.z);
      }
      u.lock = t;
      _a.subVectors(t.pos, u.pos).normalize();
      if (m.seeker !== 'saclos' || u.domain !== 'ground') u.controls.aim.copy(_a);
      if (u.domain === 'air' && !u.def.air?.heli && m.lockCone < 60) {
        _b.set(0, 0, 1).applyQuaternion(u.quat);
        if (_b.dot(_a) < Math.cos((m.lockCone * Math.PI) / 180)) continue;
      }
      if (w.tryFire(u, ws)) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- ground
  private ground(u: Unit, s: AIState, dt: number) {
    const w = this.world;
    const c = u.controls;
    c.fire[0] = c.fire[1] = c.fire[2] = false;
    // movement objective
    s.wpTimer -= dt;
    if (s.wpTimer <= 0) {
      s.wpTimer = 8 + this.rng.range(0, 6);
      const pts = w.points.filter((p) => p.domain === 'ground');
      let goal = pts.filter((p) => p.owner !== u.team).sort((a, b) => Math.hypot(a.x - u.pos.x, a.z - u.pos.z) - Math.hypot(b.x - u.pos.x, b.z - u.pos.z))[0];
      if (!goal) goal = pts[(u.id + Math.floor(w.time / 60)) % Math.max(1, pts.length)];
      if (goal) {
        const ang = (u.id * 2.39996) % (Math.PI * 2);
        const r = goal.r * (u.def.cls === 'spaa' ? 1.8 : 0.6) * (0.4 + ((u.id * 7) % 10) / 16);
        s.waypoint.set(goal.x + Math.cos(ang) * r, 0, goal.z + Math.sin(ang) * r);
        if (u.def.cls === 'spaa') {
          // SPAA hangs back between spawn and objective
          const sp = w.map.spawns[u.team].ground!;
          s.waypoint.lerp(_a.set(sp.x, 0, sp.z), 0.45);
        } else if (u.def.cls === 'artillery') {
          // rocket artillery sets up far behind the line and relocates after every fire mission
          const sp = w.map.spawns[u.team].ground!;
          s.waypoint.lerp(_a.set(sp.x, 0, sp.z), 0.78);
        }
      }
      // armour and IFVs take up a firing position behind a nearby burnt-out hulk, on its far side from the threat
      const threat = s.target ? { x: s.target.pos.x, z: s.target.pos.z } : goal;
      if (threat && (u.def.cls === 'mbt' || u.def.cls === 'ifv') && w.wrecks.list.length && this.rng.chance(0.6)) {
        let best = null as null | (typeof w.wrecks.list)[number], bd = 260;
        for (const wk of w.wrecks.list) {
          if (!wk.solid) continue;
          const d = Math.hypot(wk.pos.x - u.pos.x, wk.pos.z - u.pos.z);
          const toThreat = Math.hypot(threat.x - wk.pos.x, threat.z - wk.pos.z);
          if (d < bd && toThreat > 150 && toThreat < 2500) { bd = d; best = wk; }
        }
        if (best) {
          const tx = threat.x - best.pos.x, tz = threat.z - best.pos.z, tl = Math.hypot(tx, tz) || 1;
          const off = best.hz + u.def.dims[2] * 0.6 + 2;
          s.waypoint.set(best.pos.x - (tx / tl) * off, 0, best.pos.z - (tz / tl) * off);
        }
      }
    }
    const t = s.target;
    const dist = t ? u.pos.distanceTo(t.pos) : Infinity;
    if (u.def.cls === 'artillery') {
      if (t && s.missileTimer <= 0 && this.fireGuided(u, t, 0.98)) { s.missileTimer = 5 + this.rng.range(0, 4); s.wpTimer = Math.min(s.wpTimer, 2); }
      if (t) { c.aim.subVectors(t.pos, u.pos).normalize(); c.aim.y = Math.max(c.aim.y, 0.5); c.aim.normalize(); }
    }
    // movement
    const dx = s.waypoint.x - u.pos.x, dz = s.waypoint.z - u.pos.z;
    const dWp = Math.hypot(dx, dz);
    let desired = Math.atan2(dx, dz);
    // avoid water/buildings ahead
    const fx = Math.sin(u.heading), fz = Math.cos(u.heading);
    const ahead = w.terrain.heightAt(u.pos.x + fx * 35, u.pos.z + fz * 35);
    const blocked = ahead < -1.2 || w.terrain.buildingTopAt(u.pos.x + fx * 20, u.pos.z + fz * 20) > -Infinity;
    if (blocked) desired = u.heading + (u.id % 2 ? 1.2 : -1.2);
    // stuck detection
    if (u.pos.distanceTo(s.lastPos) < 0.5 * dt * 60 * 0.05 && Math.abs(c.throttle) > 0.3) s.stuck += dt; else s.stuck = 0;
    s.lastPos.copy(u.pos);
    if (s.stuck > 2.5) { s.reverse = 2.5; s.stuck = 0; }
    const err = wrapAngle(desired - u.heading);
    if (s.reverse > 0) {
      s.reverse -= dt;
      c.throttle = -0.6; c.steer = u.id % 2 ? 0.8 : -0.8;
    } else if (dWp > 25) {
      c.steer = clamp(-err * 2, -1, 1);
      const engaging = t && dist < 1800 && u.def.cls !== 'spaa';
      c.throttle = Math.abs(err) > 1.2 ? 0.25 : engaging && this.rng.chance(0.5) ? 0.35 : 0.9;
      if (engaging && dist < 1200 && u.def.cls === 'mbt' && (u as any)._halt > 0) c.throttle = 0;
    } else { c.throttle = 0; c.steer = 0; }
    // engagement
    if (!t) {
      // nothing hostile in sight: lay the gun on an enemy installation within range
      const st = this.structureTarget(u);
      const gun = u.weapons.find((x) => x.mount.slot === 'primary');
      if (st && gun && u.def.cls !== 'spaa') {
        const err = this.aimAt(u, gun, st, s);
        if (err < SKILL[this.skill].fireCone * 1.5 && gun.cooldown <= 0 && gun.ammo > 0) w.tryFire(u, gun);
        return;
      }
      c.aim.set(fx, 0, fz);
      return;
    }
    if (u.def.cls === 'artillery') return;
    const primary = u.weapons.find((x) => x.mount.slot === 'primary')!;
    const isAir = (t as Unit).domain === 'air' || t instanceof Missile;
    // guided first: ATGM vs heavy targets beyond 1.2 km, SAM vs aircraft beyond 3 km
    if (s.missileTimer <= 0) {
      const want = isAir ? dist > 2500 : dist > 1200 && ((t as Unit).def?.cls === 'mbt' || (t as Unit).domain === 'naval' || (t as Unit).def?.air?.heli);
      if (want && this.fireGuided(u, t, 0.85, (ws) => ws.mount.slot !== 'primary')) s.missileTimer = isAir ? 3.5 : 9;
    }
    if (primary && primary.def.targets.includes(isAir ? 'air' : (t as Unit).domain) && dist < primary.def.range) {
      this.selectShellFor(u, primary, t);
      const err2 = this.aimAt(u, primary, t, s);
      const cone = SKILL[this.skill].fireCone * (isAir ? 2.5 : 1) + (primary.def.kind === 'auto' ? 0.02 : 0);
      if (err2 < cone && primary.cooldown <= 0) {
        if (u.def.cls === 'mbt' && Math.abs(u.speed) > 3 && dist > 900) (u as any)._halt = 1.5;
        else {
          // the fire-control laser rangefinder lases the target just before the shot
          if (t instanceof UnitClass && primary.def.kind === 'gun') w.lase(u, t, 1.2);
          w.tryFire(u, primary);
        }
      }
    }
    if ((u as any)._halt > 0) (u as any)._halt -= dt;
  }

  // ---------------------------------------------------------------- jets
  private recovering = false;
  private jet(u: Unit, s: AIState, dt: number) {
    this.recovering = false;
    this.jetOrders(u, s, dt);
    // low-level flight needs a terrain guard; not on deck and not on the carrier glideslope
    if (u.cat < 0 && u.trap < 0 && !this.recovering && u.controls.aim.lengthSq() > 0) this.terrainGuard(u);
  }

  private jetOrders(u: Unit, s: AIState, dt: number) {
    const w = this.world;
    const c = u.controls;
    c.directStick = false;
    c.fire[0] = c.fire[1] = c.fire[2] = false;
    if (u.cat >= 0 || u.trap >= 0) return; // on deck: catapult crew and rearm in charge
    const t = s.target;
    c.throttle = 0.9;
    c.afterburner = false;
    if (s.evade > 0) {
      _a.copy(s.evadeDir);
      if (u.pos.y < 400) _a.y = Math.abs(_a.y);
      c.aim.copy(_a.normalize());
      c.afterburner = true;
      return;
    }
    // carrier jets out of ordnance recover aboard to rearm
    const carrier = u.def.air!.carrier ? w.carrierFor(u.team) : null;
    if (carrier && this.outOfOrdnance(u)) { this.recover(u, carrier); return; }
    if (!t) {
      // CAP orbit over the battle area
      s.orbit += dt * 0.08;
      const cx = (w.points[0]?.x ?? 0) * 0.5, cz = 0;
      const R = 2600;
      const ox = cx + Math.cos(s.orbit) * R, oz = cz + Math.sin(s.orbit) * R;
      // low, visible orbits: fighters fly CAP at 1,200–1,800 m, everything else 600–1,240 m above the ground
      const agl = u.def.cls === 'fighter' ? 1200 + (u.id % 4) * 200 : 600 + (u.id % 5) * 160;
      _a.set(ox, w.terrain.surfaceAt(ox, oz) + agl, oz).sub(u.pos).normalize();
      c.aim.copy(_a);
      return;
    }
    const d = u.pos.distanceTo(t.pos);
    const isAir = t instanceof Missile || (t as Unit).domain === 'air';
    if (isAir) {
      // pursuit with lead
      const gun = u.weapons.find((x) => x.mount.slot === 'primary')!;
      const err = this.aimAt(u, gun, t, s);
      c.afterburner = d > 4000 || u.speed < u.def.air!.stall * 2;
      if (d < 1100 && err < 0.06 && gun.ammo > 0) w.tryFire(u, gun);
      if (s.missileTimer <= 0 && this.fireGuided(u, t, d > 12000 ? 0.65 : 0.85)) s.missileTimer = 6 + this.rng.range(0, 5);
      if (d < 600) {
        // overshoot avoidance: extend
        _a.copy(c.aim).add(_b.set(0, 0.3, 0)).normalize();
        c.aim.copy(_a);
      }
    } else {
      // strike: approach high, dive and release
      const alt = u.pos.y - w.terrain.surfaceAt(u.pos.x, u.pos.z);
      _a.subVectors(t.pos, u.pos);
      const horiz = Math.hypot(_a.x, _a.z);
      if (u.def.cls === 'bomber') {
        // level bombing run from altitude: guided bombs glide onto the target, then extend and come round
        _a.y = t.pos.y + 1600 - u.pos.y;
        c.aim.copy(_a.normalize());
        c.throttle = 1;
        if (s.missileTimer <= 0 && horiz < 7500 && this.fireGuided(u, t, 0.95)) s.missileTimer = 1.5;
        if (horiz < 700) {
          s.target = null;
          s.retarget = 14;
          _b.set(0, 0, 1).applyQuaternion(u.quat);
          s.evadeDir.set(_b.x, 0.02, _b.z).normalize();
          s.evade = 14;
        }
        return;
      }
      if (horiz > 7000) {
        // ingress low, then pop up for the attack run
        _a.y = (u.def.cls === 'drone' ? 1200 : 900) - u.pos.y + t.pos.y;
        c.aim.copy(_a.normalize());
      } else {
        const gun = u.weapons.find((x) => x.mount.slot === 'primary')!;
        if (horiz < 2600 && u.def.cls === 'attacker') {
          const err = this.aimAt(u, gun, t, s);
          if (horiz < 1500 && err < 0.03) w.tryFire(u, gun);
        } else {
          _a.y -= 0;
          c.aim.copy(_a.normalize());
        }
        if (s.missileTimer <= 0) {
          if (this.fireGuided(u, t, 0.8)) s.missileTimer = 4 + this.rng.range(0, 3);
        }
        // press the run down to ~150 m before breaking off
        if (alt < 150 || horiz < 600) {
          // pull out and reposition
          s.target = null;
          s.retarget = 6;
          s.evadeDir.set(-_a.x, 0.6, -_a.z).normalize();
          s.evade = 4;
        }
      }
    }
  }

  /**
   * Ground-proximity guard for low flying: look 3 and 6 s ahead along the flight path and pull the aim point up
   * when the terrain there would come within 140 m.
   */
  private terrainGuard(u: Unit) {
    const w = this.world;
    const c = u.controls;
    let floor = w.terrain.surfaceAt(u.pos.x, u.pos.z);
    for (const k of [3, 6]) floor = Math.max(floor, w.terrain.surfaceAt(u.pos.x + u.vel.x * k, u.pos.z + u.vel.z * k));
    const clearance = u.pos.y - floor;
    if (clearance < 140) {
      const pull = clamp((140 - clearance) / 100, 0.15, 0.8);
      if (c.aim.y < pull) { c.aim.y = pull; c.aim.normalize(); }
    }
  }

  private outOfOrdnance(u: Unit) {
    let any = false;
    for (const ws of u.weapons) {
      if (ws.mount.slot === 'primary' && ws.def.kind !== 'missile' && ws.def.kind !== 'bomb') continue;
      any = true;
      if (ws.ammo > 0) return false;
    }
    return any;
  }

  /** Carrier recovery: fly to the marshal point astern, intercept the 3.5° glideslope, trap. */
  private recover(u: Unit, carrier: Unit) {
    this.recovering = true;
    const c = u.controls;
    const sa = Math.sin(LAND_ANGLE), ca = Math.cos(LAND_ANGLE);
    const l = toCarrierLocal(carrier, u.pos, _a);
    const ax = l.x - LAND_ORIGIN.x, az = l.z - LAND_ORIGIN.z;
    const along = ax * sa + az * ca, across = ax * ca - az * sa;
    const slope = Math.tan(3.5 * Math.PI / 180);
    let tAlong: number, tY: number;
    if (along > -700 && along < 80 && Math.abs(across) < 80) { tAlong = 40; tY = DECK_Y + 1; c.throttle = 0.3; }
    else if (along < -700 && along > -7000 && Math.abs(across) < 500) { tAlong = along + 900; tY = DECK_Y + Math.max(6, -tAlong * slope); c.throttle = 0.34; }
    else { tAlong = -5200; tY = DECK_Y + 5200 * slope + 60; c.throttle = 0.65; }
    _b.set(LAND_ORIGIN.x + sa * tAlong, tY, LAND_ORIGIN.z + ca * tAlong);
    fromCarrierLocal(carrier, _b, _c);
    c.aim.subVectors(_c, u.pos).normalize();
    c.afterburner = false;
  }

  // ---------------------------------------------------------------- helicopters
  private heli(u: Unit, s: AIState, dt: number) {
    const w = this.world;
    const c = u.controls;
    c.fire[0] = c.fire[1] = c.fire[2] = false;
    c.directStick = false;
    const ground = w.terrain.surfaceAt(u.pos.x, u.pos.z);
    const agl = u.pos.y - ground;
    const wantAgl = 45 + (u.id % 3) * 20;
    c.collective = clamp((wantAgl - agl) / 20, -1, 1);
    const t = s.target;
    const sp = w.map.spawns[u.team].ground ?? w.map.spawns[u.team].air!;
    if (!t) {
      // move toward front (between own spawn and first contested point)
      const p = w.points.find((x) => x.owner !== u.team) ?? w.points[0];
      _a.set(p.x * 0.55 + sp.x * 0.45 - u.pos.x, 0, p.z * 0.55 + sp.z * 0.45 - u.pos.z);
      const d = _a.length();
      c.aim.copy(_a.normalize());
      c.throttle = d > 300 ? 0.8 : 0;
      c.strafe = 0;
      return;
    }
    const d = u.pos.distanceTo(t.pos);
    _a.subVectors(t.pos, u.pos).normalize();
    c.aim.copy(_a);
    c.throttle = d > 5500 ? 0.6 : d < 2500 ? -0.3 : 0;
    c.strafe = Math.sin(w.time * 0.3 + u.id) * 0.5;
    if (s.evade > 0) { c.strafe = 1; c.collective = -0.5; }
    if (s.missileTimer <= 0 && d > 1200 && this.fireGuided(u, t, 0.9)) s.missileTimer = 3 + this.rng.range(0, 2);
    const gun = u.weapons.find((x) => x.mount.slot === 'primary')!;
    if (d < 1800) {
      const err = this.aimAt(u, gun, t, s);
      if (err < 0.05) w.tryFire(u, gun);
    }
  }

  // ---------------------------------------------------------------- naval
  private naval(u: Unit, s: AIState, dt: number) {
    const w = this.world;
    const c = u.controls;
    c.fire[0] = c.fire[1] = c.fire[2] = false;
    s.wpTimer -= dt;
    if (s.wpTimer <= 0) {
      s.wpTimer = 20;
      const p = w.points.find((x) => x.domain === 'naval');
      const sp = w.map.spawns[u.team].naval!;
      const ang = (u.id * 2.39996) % (Math.PI * 2);
      const big = u.def.dims[2] > 100;
      if (p) {
        const f = u.def.cls === 'carrier' ? 0.18 : big ? 0.55 : 0.95;
        s.waypoint.set(sp.x + (p.x - sp.x) * f + Math.cos(ang) * p.r * 0.7, 0, sp.z + (p.z - sp.z) * f + Math.sin(ang) * p.r * 0.7);
      }
    }
    const dx = s.waypoint.x - u.pos.x, dz = s.waypoint.z - u.pos.z;
    let desired = Math.atan2(dx, dz);
    const fx = Math.sin(u.heading), fz = Math.cos(u.heading);
    const look = u.def.dims[2] * 1.5 + 80;
    if (w.terrain.heightAt(u.pos.x + fx * look, u.pos.z + fz * look) > -u.def.naval!.draft - 1) desired = u.heading + (u.id % 2 ? 1.4 : -1.4);
    const err = wrapAngle(desired - u.heading);
    const dWp = Math.hypot(dx, dz);
    c.steer = clamp(-err * 3, -1, 1);
    c.throttle = dWp > 150 ? (Math.abs(err) > 1 ? 0.5 : 0.85) : 0.2;
    if (u.rwr.launch > 0 && u.cm > 0 && this.rng.chance(0.03)) c.countermeasure = true;
    if (u.def.cls === 'submarine') {
      // run deep; go deeper and turn away when a torpedo is inbound
      u.depthCmd = u.rwr.launch > 0 ? 160 : 70;
      if (u.rwr.launch > 0) c.steer = u.id % 2 ? 1 : -1;
    }
    const t = s.target;
    if (!t) return;
    const d = u.pos.distanceTo(t.pos);
    const isAir = t instanceof Missile || (t as Unit).domain === 'air';
    const gun = u.weapons.find((x) => x.mount.slot === 'primary' && x.def.kind !== 'missile');
    const deep = t instanceof UnitClass && t.submerged();
    if (gun && !deep && d < gun.def.range) {
      this.selectShellFor(u, gun, t);
      const e = this.aimAt(u, gun, t, s);
      if (e < 0.03 + (isAir ? 0.03 : 0)) w.tryFire(u, gun);
    }
    if (s.missileTimer <= 0) {
      const ok = isAir ? this.fireGuided(u, t, 0.9, (ws) => !!ws.def.targets.includes('air') && ws.def.kind === 'missile')
        : d > (deep ? 400 : 2500) && this.fireGuided(u, t, 0.7, (ws) => ws.def.kind === 'missile' && !ws.def.targets.every((x) => x === 'air'));
      if (ok) s.missileTimer = isAir ? 2.5 : (u.team === 1 ? 14 : 12) + this.rng.range(0, 6);
    }
  }
}
