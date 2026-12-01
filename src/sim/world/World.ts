import { Vector3, Quaternion, Euler } from 'three';
import { EventBus } from '../../core/EventBus';
import { ObjectPool } from '../../core/ObjectPool';
import { Rng, clamp } from '../../core/math';
import type { MapDef, TimeOfDay } from '../../data/maps';
import { shellPenAt, type ShellDef, type WeaponDef, type MissileSpec, type Domain } from '../../data/weapons';
import type { VehicleDef } from '../../data/vehicles';
import { Terrain } from './Terrain';
import { Unit, type Team, type Trackable, type WeaponState } from './Unit';
import { SpatialGrid } from './SpatialGrid';
import { WreckField } from './Wrecks';
import { StructureField, RADAR_AIR_RANGE, RADAR_GROUND_RANGE, type Structure, type StructureEvent } from './Structures';
import { Weather } from './Weather';
import { WaveField, SEA_STATES } from '../vehicles/naval/waves';
import { resolveImpact, applyBlast, applyTorpedo, checkDeath, kill, type ImpactReport } from '../damage/DamageModel';
import { penKind } from '../ballistics/armor';
import { pnAccel } from '../ballistics/guidance';
import { SupportOps } from '../support/Support';
import { stepGround } from '../vehicles/ground/ground';
import { stepAir } from '../vehicles/air/air';
import { stepNaval } from '../vehicles/naval/naval';

export class Projectile {
  pos = new Vector3();
  prev = new Vector3();
  vel = new Vector3();
  shell!: ShellDef;
  weapon!: WeaponDef;
  owner!: Unit;
  life = 0;
  dist = 0;
  antiMissile = false;
  tracer = true;
  maxLife = 12;
}

export class Missile implements Trackable {
  pos = new Vector3();
  prevPos = new Vector3();
  vel = new Vector3();
  spec!: MissileSpec;
  weapon!: WeaponDef;
  owner!: Unit;
  team: Team = 0;
  target: Trackable | null = null;
  aimPoint = new Vector3();
  time = 0;
  alive = true;
  decoyed = false;
  domain = 'missile' as const;
  id = 0;
  engaged = 0;
  lost = 0;
  irSig() { return this.time < this.spec.boostTime ? 3 : 1.2; }
}

export interface Flare extends Trackable { life: number; kind: 'flare' | 'chaff' | 'decoy' }
export interface SmokeCloud { pos: Vector3; r: number; life: number }

export interface CapturePointState { id: string; name: string; x: number; z: number; r: number; domain: Domain; owner: -1 | 0 | 1; progress: number }

export interface WorldEvents extends Record<string, unknown> {
  shot: { unit: Unit; weapon: WeaponDef; pos: Vector3; dir: Vector3 };
  impact: { pos: Vector3; kind: 'ground' | 'water' | 'armor' | 'ricochet' | 'building'; caliber: number };
  explosion: { pos: Vector3; kg: number; water: boolean; air: boolean };
  missileLaunch: { m: Missile };
  intercept: { pos: Vector3; by: string; team: Team; unit: Unit | null };
  kill: { victim: Unit; killer: Unit | null; cause: string };
  report: ImpactReport;
  radio: { text: string; team: Team | -1; tone: 'info' | 'good' | 'bad' | 'warn' };
  countermeasure: { unit: Unit; kind: 'flare' | 'chaff' | 'decoy' };
  smoke: { cloud: SmokeCloud };
  aps: { unit: Unit; pos: Vector3 };
  capture: { point: CapturePointState; team: Team };
  /** an artillery round is ~2 s from impact (whistle) */
  incoming: { pos: Vector3; eta: number; team: Team };
  /** a radar site or fuel tank was destroyed */
  structure: StructureEvent;
  /** a side without a fuel depot loses a ticket (every 20 s) */
  fuelBleed: { team: Team };
}

const WEATHER_NAME: Record<string, string> = { squall: 'tropical squall', sandstorm: 'sandstorm', blizzard: 'blizzard', clear: 'clear skies' };

const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _dir = new Vector3(), _d2 = new Vector3(), _q = new Quaternion(), _e = new Euler();
export const MAX_SLICKS = 6;
const _hitT = { t: 0 }, _w1 = new Vector3(), _w2 = new Vector3();
let MISSILE_ID = 1;

export class World {
  readonly bus = new EventBus<WorldEvents>();
  readonly terrain: Terrain;
  readonly waves: WaveField;
  readonly rng: Rng;
  readonly grid = new SpatialGrid(250);
  units: Unit[] = [];
  readonly projectiles = new ObjectPool(1400, () => new Projectile());
  readonly missiles = new ObjectPool(160, () => new Missile());
  flares: Flare[] = [];
  smoke: SmokeCloud[] = [];
  points: CapturePointState[];
  time = 0;
  tick = 0;
  player: Unit | null = null;
  /** focus point for AI LOD (camera/player position) */
  focus = new Vector3();
  windX = 2; windZ = 1;
  /** dynamic live weather (visibility, sea state, wind) */
  readonly weather: Weather;
  /** enemies each team currently holds a sensor track on (1 Hz); feeds fire missions and the HUD */
  readonly teamSpotted: [Set<Unit>, Set<Unit>] = [new Set(), new Set()];
  /** AWACS full-theatre sweep active until this sim time (per team) */
  readonly awacsUntil: [number, number] = [-1, -1];
  /** tactical support call-ins (FPV, barrage, airstrike) */
  readonly support = new SupportOps(this);
  /** burnt-out armour left on the field as hard cover */
  readonly wrecks = new WreckField();
  /** radar sites and fuel depots */
  readonly structures: StructureField;
  /** fuel-oil slicks spreading from sunk ships (newest MAX_SLICKS); `burn` seconds of surface fire */
  readonly slicks: { x: number; z: number; r: number; born: number; burn: number }[] = [];

  constructor(readonly map: MapDef, readonly tod: TimeOfDay, seed = 1) {
    this.rng = new Rng(seed);
    this.terrain = new Terrain(map);
    this.waves = new WaveField(SEA_STATES[tod === 'storm' ? 'rough' : 'calm']);
    this.points = map.points.map((p) => ({ ...p, owner: -1 as const, progress: 0 }));
    // weather draws from its own stream so fronts never perturb the combat random sequence
    this.weather = new Weather(map.kind, tod, new Rng(seed * 7919 + 13));
    this.stepWeather(0);
    this.structures = new StructureField(this);
  }

  isNight() { return this.tod === 'night'; }

  spawn(def: VehicleDef, team: Team, pos: Vector3, heading: number): Unit {
    const u = new Unit(def, team);
    u.heading = heading;
    u.pos.copy(pos);
    if (u.domain === 'ground') u.pos.y = this.terrain.heightAt(pos.x, pos.z);
    if (u.domain === 'naval') u.pos.y = 0;
    if (u.domain === 'air') {
      u.speed = def.air?.heli ? 0 : def.air!.stall * 2.6;
      u.throttle = def.air?.heli ? 0.5 : 0.85;
    }
    u.quat.setFromEuler(_e.set(0, heading, 0));
    u.prevPos.copy(u.pos);
    u.prevQuat.copy(u.quat);
    u.vel.set(Math.sin(heading), 0, Math.cos(heading)).multiplyScalar(u.speed);
    u.controls.aim.set(Math.sin(heading), 0, Math.cos(heading));
    u.spawnTime = this.time;
    this.units.push(u);
    return u;
  }

  // ------------------------------------------------------------------ step
  step(dt: number, aiStep: (u: Unit, dt: number) => void) {
    this.time += dt;
    this.tick++;
    this.grid.rebuild(this.units);
    for (const u of this.units) {
      u.prevPos.copy(u.pos);
      u.prevQuat.copy(u.quat);
      u.prevTurretYaw = u.turretYaw;
      u.prevGunPitch = u.gunPitch;
    }
    // AI with tiered update rates (60 / 30 / 10 Hz)
    for (const u of this.units) {
      if (!u.alive || u.playerControlled || u.scripted) continue;
      const d = u.pos.distanceTo(this.focus);
      u.lodTier = d < 1500 ? 0 : d < 4000 ? 1 : 2;
      const period = u.lodTier === 0 ? 1 : u.lodTier === 1 ? 2 : 6;
      u.aiAcc += dt;
      if ((this.tick + u.id) % period === 0) { aiStep(u, u.aiAcc); u.aiAcc = 0; }
    }
    this.support.step(dt);
    for (const u of this.units) {
      if (u.domain === 'ground') stepGround(u, dt, this);
      else if (u.domain === 'air') stepAir(u, dt, this);
      else stepNaval(u, dt, this);
      this.stepStatus(u, dt);
      if (u.alive) this.stepWeapons(u, dt);
    }
    this.stepProjectiles(dt);
    this.stepMissiles(dt);
    this.stepDecoys(dt);
    this.stepCapture(dt);
    this.stepWeather(dt);
    this.structures.step(dt);
    if (this.tick % 60 === 1) this.updateSpotting();
    if (this.tick % 30 === 7) this.updateJamming();
    // remove long-dead wrecks (keep a while for visuals)
    if (this.tick % 60 === 0) {
      this.units = this.units.filter((u) => {
        const keep = !u.removed && (u.alive || this.time - u.deathTime < 45 || u.isPlayer);
        if (!keep && !u.removed) this.wrecks.settle(u); // the hulk stays behind as cover
        return keep;
      });
    }
  }

  /** Team sensor picture: an enemy is tracked when any friendly unit within 6 km can see it. */
  updateSpotting() {
    for (const team of [0, 1] as Team[]) {
      const set = this.teamSpotted[team];
      set.clear();
      const awacs = this.awacsActive(team);
      for (const e of this.units) {
        if (!e.alive || e.team === team) continue;
        // an AWACS sweep holds every contact in the theatre, stealth and submerged boats included
        if (awacs) { set.add(e); continue; }
        if (this.radarSees(team, e)) { set.add(e); continue; }
        for (const a of this.units) {
          if (!a.alive || a.team !== team) continue;
          if (a.pos.distanceToSquared(e.pos) > 6000 * 6000 && !(a.def.radar > 30000 && e.domain !== 'ground')) continue;
          if (this.canSee(a, e)) { set.add(e); break; }
        }
      }
    }
  }

  /** Advance the weather and push it into the sea state and the wind. */
  private stepWeather(dt: number) {
    const started = this.weather.step(dt);
    const c = this.weather.cur;
    // the storm preset already starts from the rough swell
    this.waves.setSea(c.sea / (this.tod === 'storm' ? 2.4 : 1));
    const wl = Math.hypot(this.windX, this.windZ) || 1;
    this.windX = (this.windX / wl) * c.wind;
    this.windZ = (this.windZ / wl) * c.wind;
    if (started) {
      const msg = started === 'clear' ? 'Weather: the front is passing, visibility improving' : `Weather: ${WEATHER_NAME[started]} moving in. Visual range dropping, use thermal and radar`;
      this.radio(msg, -1, started === 'clear' ? 'info' : 'warn');
    }
  }

  /** A team's surviving early-warning radar has this contact (mast-top line of sight, stealth shortens range). */
  radarSees(team: Team, e: Unit) {
    if (e.submerged()) return false;
    for (const r of this.structures.radars(team)) {
      const d = Math.hypot(e.pos.x - r.pos.x, e.pos.z - r.pos.z);
      const range = e.domain === 'ground' ? RADAR_GROUND_RANGE : RADAR_AIR_RANGE * Math.min(1, Math.pow(Math.max(e.def.rcs, 1e-4) / 5, 0.25)) * this.radarFactor(e, d);
      if (d > range) continue;
      if (this.terrain.los(r.pos.x, r.pos.y + r.h, r.pos.z, e.pos.x, e.pos.y + (e.domain === 'ground' ? 1.5 : 2), e.pos.z)) return true;
    }
    return false;
  }

  awacsActive(team: Team) { return this.time < this.awacsUntil[team]; }

  /** Take a unit off the battlefield without a kill (a support jet leaving the area). */
  remove(u: Unit) {
    u.removed = true;
    u.alive = false;
    u.deathTime = -1e9;
    this.units = this.units.filter((x) => x !== u);
    if (u.lock) u.lock = null;
    for (const x of this.units) if (x.lock === u) x.lock = null;
  }

  /**
   * Self-protection jamming picture, 2 Hz: each unit's `jammed` is the strongest enemy jammer acting on its
   * radar (strength falls off linearly to zero at 25 km). AI aircraft and ships switch their own jammers on
   * while something is locking or shooting at them.
   */
  updateJamming() {
    for (const u of this.units) {
      if (!u.alive) continue;
      if (!u.isPlayer && u.ai && (u.def.ecm ?? 0) > 0) u.ecmOn = u.rwr.lock > 0 || u.rwr.launch > 0 || (u.ecmOn && u.rwr.search > 0);
    }
    for (const u of this.units) {
      u.jammed = 0;
      if (!u.alive) continue;
      for (const e of this.units) {
        if (!e.alive || !e.ecmOn || e.team === u.team) continue;
        const d = e.pos.distanceTo(u.pos);
        if (d < 25000) u.jammed = Math.max(u.jammed, (e.def.ecm ?? 0) * (1 - d / 25000));
      }
    }
  }

  /** Effective radar return of a target: a radiating jammer denies range (burn-through inside ~4 km). */
  radarFactor(t: Unit, d: number): number {
    if (!t.ecmOn) return 1;
    const burn = clamp((d - 1500) / 2500, 0, 1);
    return 1 - 0.5 * (t.def.ecm ?? 0) * burn;
  }

  /** Whether a smoke screen lies across the line between two points. */
  smokeBlocks(a: Vector3, b: Vector3) {
    for (const c of this.smoke) if (distPointSegment(c.pos, a, b) < c.r) return true;
    return false;
  }

  /**
   * A laser rangefinder or designator is on `t`: its laser warning receiver (ground and naval units) gets the
   * bearing to the emitter.
   */
  lase(from: Unit, t: Unit, sec = 1.5) {
    if (t.domain === 'air' || !t.alive) return;
    t.rwr.laser = Math.max(t.rwr.laser, sec);
    t.rwr.laserBearing = Math.atan2(from.pos.x - t.pos.x, from.pos.z - t.pos.z);
  }

  /** Launch a missile or guided bomb that is not fired from a weapon station (support call-ins). */
  spawnMissile(owner: Unit, w: WeaponDef, pos: Vector3, vel: Vector3, target: Trackable | null, aimPoint?: Vector3): Missile | null {
    const spec = w.missile!;
    const m = this.missiles.acquire();
    if (!m) return null;
    m.id = MISSILE_ID++;
    m.pos.copy(pos);
    m.prevPos.copy(pos);
    m.vel.copy(vel);
    m.spec = spec;
    m.weapon = w;
    m.owner = owner;
    m.team = owner.team;
    m.target = target;
    m.time = 0;
    m.alive = true;
    m.decoyed = false;
    m.engaged = 0;
    m.lost = 0;
    if (aimPoint) m.aimPoint.copy(aimPoint);
    else if (target) m.aimPoint.copy(target.pos);
    else m.aimPoint.copy(pos).addScaledVector(vel, 10);
    this.bus.emit('missileLaunch', { m });
    return m;
  }

  /** First living carrier of a team (carrier aviation launches from and recovers to it). */
  carrierFor(team: Team): Unit | null {
    for (const u of this.units) if (u.alive && u.team === team && u.def.cls === 'carrier') return u;
    return null;
  }

  /** Whether a weapon can physically engage a target (deep submarines only by torpedo). */
  canTarget(w: WeaponDef, t: Trackable): boolean {
    if (t instanceof Unit) {
      if (!w.targets.includes(t.domain)) return false;
      if (t.submerged()) return !!w.missile?.torpedo;
      // anti-radiation seekers home on radars, and on any jammer that is radiating
      if (w.missile?.seeker === 'arm' && t.def.radar <= 0 && !t.ecmOn) return false;
    }
    return true;
  }

  private stepStatus(u: Unit, dt: number) {
    u.cmCooldown = Math.max(0, u.cmCooldown - dt);
    if (u.launchGate > 0) u.launchGate = Math.max(0, u.launchGate - dt);
    u.transient = Math.max(0, u.transient - dt);
    u.smokeCooldown = Math.max(0, u.smokeCooldown - dt);
    u.muzzleFlash = Math.max(0, u.muzzleFlash - dt);
    for (const k of ['search', 'lock', 'launch', 'laser'] as const) u.rwr[k] = Math.max(0, u.rwr[k] - dt);
    if (!u.alive) {
      if (!this.killedSet.has(u.id)) this.onKill(u, u.killedBy, (u as any).deathCause ?? 'Destroyed');
      return;
    }
    const c = u.controls;
    // fires
    if (u.fire > 0) {
      u.fire += dt;
      if (u.domain === 'air') u.hp -= 18 * dt;
      if (u.domain === 'naval') u.hp -= u.def.hp * 0.004 * dt;
      if (u.domain === 'ground' && u.fire > 22) kill(u, u.lastDamagedBy, 'Burned out');
      if (u.fire > (u.domain === 'naval' ? 40 : 30)) u.fire = 0;
    }
    if (u.domain === 'naval' && u.flooding > 0) {
      // damage control slowly pumps water; heavy damage outpaces it
      u.flooding = Math.max(0, u.flooding + (u.flooding > 0.35 ? 0.004 : -0.006) * dt * (c.repair ? -2 : 1));
    }
    // repair / FPE
    if (c.repair) {
      if (u.fire > 0) u.fire = 0;
      if (u.domain !== 'air' && Math.abs(u.speed) < 1) {
        u.repairTimer += dt;
        if (u.repairTimer > 10) {
          u.repairTimer = 0;
          c.repair = false;
          u.layout.modules.forEach((m, i) => {
            if (m.kind !== 'crew' && m.kind !== 'pilot' && u.modHp[i] < m.hp * 0.6) u.modHp[i] = m.hp * 0.6;
          });
          if (u.domain === 'naval') { u.hp = Math.min(u.def.hp, u.hp + u.def.hp * 0.1); u.flooding = Math.max(0, u.flooding - 0.15); }
          if (u.isPlayer) this.radio('Field repairs complete', u.team, 'good');
        }
      }
    } else u.repairTimer = 0;
    // crew transfer: fill critical seats from the loader/commander after a delay
    if (u.domain === 'ground') {
      const seats = ['Driver', 'Gunner'];
      for (const s of seats) {
        const i = u.layout.modules.findIndex((m) => m.name === s);
        if (i >= 0 && u.modHp[i] <= 0) {
          const donor = u.layout.modules.findIndex((m, j) => (m.name === 'Loader' || m.name === 'Commander') && u.modHp[j] > 0);
          if (donor >= 0 && u.crewAlive() > 2) {
            u.crewTransfer += dt;
            if (u.crewTransfer > 5) { u.modHp[i] = u.modMax[i] * 0.7; u.modHp[donor] = 0; u.crewTransfer = 0; }
          }
        }
      }
    }
    // smoke
    if (c.smoke && u.smokeCharges > 0 && u.smokeCooldown <= 0) {
      c.smoke = false;
      u.smokeCharges--;
      u.smokeCooldown = 4;
      const f = u.forward(_a);
      const cloud: SmokeCloud = { pos: u.pos.clone().addScaledVector(f, 14).setY(u.pos.y + 3), r: u.domain === 'naval' ? 60 : 20, life: 28 };
      this.smoke.push(cloud);
      this.bus.emit('smoke', { cloud });
    }
    // countermeasures
    if (c.countermeasure && u.cm > 0 && u.cmCooldown <= 0) {
      c.countermeasure = false;
      u.cm--;
      u.cmCooldown = 1.2;
      this.deployCountermeasures(u);
    }
    if (u.domain === 'ground' && u.lock && !u.lock.alive) u.lock = null;
    checkDeath(u, u.lastDamagedBy);
    if (!u.alive) this.onKill(u, u.killedBy, (u as any).deathCause ?? 'Destroyed');
  }

  private deployCountermeasures(u: Unit) {
    const kind: Flare['kind'] = u.domain === 'naval' ? 'decoy' : 'flare';
    for (let i = 0; i < (kind === 'decoy' ? 1 : 4); i++) {
      const v = u.vel.clone().multiplyScalar(0.4).add(new Vector3(this.rng.range(-25, 25), kind === 'decoy' ? 15 : this.rng.range(-30, -5), this.rng.range(-25, 25)));
      this.flares.push({ pos: u.pos.clone(), vel: v, alive: true, team: u.team, life: kind === 'decoy' ? 12 : 4, kind, domain: 'missile', irSig: () => 6 });
    }
    // chaff alongside flares for aircraft
    if (u.domain === 'air') this.flares.push({ pos: u.pos.clone(), vel: u.vel.clone().multiplyScalar(0.2), alive: true, team: u.team, life: 4, kind: 'chaff', domain: 'missile', irSig: () => 0 });
    this.bus.emit('countermeasure', { unit: u, kind });
    for (let i = 0; i < this.missiles.count; i++) {
      const m = this.missiles.items[i];
      if (m.target !== u || m.decoyed) continue;
      const ir = m.spec.seeker === 'ir';
      const p = Math.min(0.95, (kind === 'decoy' ? 0.55 : ir ? (m.spec.lockCone >= 75 ? 0.22 : 0.4) : 0.3) * u.cmMul);
      if (this.rng.chance(p)) {
        m.decoyed = true;
        m.target = this.flares[this.flares.length - 1 - (ir ? 1 : 0)] ?? null;
      }
    }
  }

  // ------------------------------------------------------------------ weapons
  /** World-space muzzle position and actual barrel direction of weapon. */
  muzzle(u: Unit, w: WeaponState, outPos: Vector3, outDir: Vector3) {
    const def = u.def;
    const turreted = !!def.turret && (w.mount.slot === 'primary' || def.branch === 'ground');
    if (u.domain === 'air' && !def.air?.heli) {
      outDir.set(0, 0, 1).applyQuaternion(u.quat);
      outPos.copy(u.pos).addScaledVector(outDir, def.dims[2] * 0.45);
      if (w.def.kind === 'missile' || w.def.kind === 'bomb') outPos.y -= 1.2;
      return;
    }
    if (turreted && w.def.kind !== 'missile') {
      this.gunDir(u, outDir);
      const t = def.turret!;
      const L = def.dims[2];
      outPos.set(0, t.height, L * 0.04).applyQuaternion(u.quat).add(u.pos);
      outPos.addScaledVector(outDir, u.domain === 'ground' ? L * 0.55 : 4);
      if (u.domain === 'naval') outPos.addScaledVector(_c.set(0, 0, 1).applyQuaternion(u.quat), L * 0.3);
      return;
    }
    // missile launchers: from roof / VLS
    outDir.copy(u.controls.aim);
    outPos.copy(u.pos);
    if (w.def.missile?.torpedo) {
      // torpedo tubes: bow tubes on a submarine, side tubes below the waterline on a surface ship
      _c.set(0, 0, 1).applyQuaternion(u.quat);
      outPos.addScaledVector(_c, def.cls === 'submarine' ? def.dims[2] * 0.46 : def.dims[2] * 0.1);
      outPos.y = def.cls === 'submarine' ? Math.min(-4, u.pos.y - 2) : -3;
      outDir.y = 0;
      if (outDir.lengthSq() < 1e-6) outDir.copy(_c).setY(0);
      outDir.normalize();
      return;
    }
    if (u.domain === 'naval') {
      outPos.addScaledVector(_c.set(0, 0, 1).applyQuaternion(u.quat), def.dims[2] * 0.18);
      outPos.y += def.dims[1] * 0.3;
      if (w.def.missile?.vls) outDir.set(0, 1, 0);
    } else if (u.domain === 'ground') {
      outPos.y += def.dims[1] + 0.3;
      if (w.def.missile?.seeker === 'saclos' && def.cls === 'mbt') this.gunDir(u, outDir);
    } else {
      outPos.y -= 1;
    }
  }

  gunDir(u: Unit, out: Vector3) {
    _q.setFromEuler(_e.set(-u.gunPitch, u.turretYaw, 0, 'YXZ'));
    return out.set(0, 0, 1).applyQuaternion(_q).applyQuaternion(u.quat);
  }

  private stepWeapons(u: Unit, dt: number) {
    const c = u.controls;
    for (const w of u.weapons) {
      w.cooldown -= dt;
      const slotIdx: number = w.mount.slot === "primary" ? 0 : w.mount.slot === "secondary" ? 1 : w.mount.slot === "tertiary" ? 2 : -1;
      if (slotIdx < 0) { this.stepCiws(u, w, dt); continue; }
      if (!c.fire[slotIdx as 0 | 1 | 2] || (u.holdFire && !u.isPlayer)) continue;
      // tertiary slot may hold several weapons: fire the selected one only
      if (w.mount.slot === 'tertiary') {
        const ter = u.weaponsInSlot('tertiary');
        const sel = ter[u.terSel % ter.length];
        if (sel !== w) continue;
      }
      this.tryFire(u, w);
    }
  }

  tryFire(u: Unit, w: WeaponState): boolean {
    if (w.cooldown > 0 || w.ammo <= 0 || (u.holdFire && !u.isPlayer)) return false;
    if (w.mount.slot === 'primary' && !u.canFirePrimary()) return false;
    const def = w.def;
    if (def.kind === 'missile' || def.kind === 'bomb') return this.fireMissile(u, w);
    this.muzzle(u, w, _a, _b);
    const shell = u.currentShell(w)!;
    this.fireShell(u, w, shell, _a, _b);
    w.ammo--;
    if (def.burst) {
      w.burstLeft--;
      if (w.burstLeft <= 0) { w.burstLeft = def.burst; w.cooldown = def.magReload ?? 2; }
      else w.cooldown = def.reload;
    } else {
      w.cooldown = def.reload * u.reloadMul();
    }
    u.muzzleFlash = 0.06;
    return true;
  }

  fireShell(u: Unit, w: WeaponState, shell: ShellDef, pos: Vector3, dir: Vector3) {
    const p = this.projectiles.acquire();
    if (!p) return;
    const spread = (w.def.spread / 1000) * (u.domain === 'ground' && Math.abs(u.speed) > 2 ? 1.6 : 1);
    _dir.copy(dir);
    _dir.x += this.rng.range(-spread, spread);
    _dir.y += this.rng.range(-spread, spread);
    _dir.z += this.rng.range(-spread, spread);
    _dir.normalize();
    p.pos.copy(pos);
    p.prev.copy(pos);
    p.vel.copy(_dir).multiplyScalar(shell.speed).add(u.domain === 'air' ? u.vel : _c.set(0, 0, 0));
    p.shell = shell;
    p.weapon = w.def;
    p.owner = u;
    p.life = 0;
    p.dist = 0;
    p.maxLife = Math.min(14, (w.def.range * 1.5) / shell.speed + 0.5);
    p.antiMissile = w.def.kind === 'ciws' || shell.type === 'HEVT' || (shell.prox > 0 && w.def.kind === 'auto');
    p.tracer = w.def.kind !== 'auto' || (w.ammo % 3 === 0) || w.def.kind === 'auto' && w.def.caliber >= 30;
    this.bus.emit('shot', { unit: u, weapon: w.def, pos, dir: _dir });
  }

  /** Acquire a target for a guided weapon in the aim cone. */
  findLockTarget(u: Unit, w: WeaponDef, aim: Vector3, coneDeg: number, includeMissiles = false): Trackable | null {
    const spec = w.missile;
    if (!spec) return null;
    let best: Trackable | null = null, bestScore = Infinity;
    const cosCone = Math.cos((coneDeg * Math.PI) / 180);
    this.muzzle(u, u.weapons.find((x) => x.def === w)!, _a, _b);
    // fire missions (GPS weapons with an all-round "cone") take any target the team holds a track on
    const fireMission = spec.seeker === 'gps' && spec.lockCone >= 180;
    const spotted = this.teamSpotted[u.team];
    const consider = (t: Trackable, dom: Domain | 'missile', sig: number) => {
      _c.subVectors(t.pos, u.pos);
      const d = _c.length();
      if (d > spec.range * 1.05 || d < spec.minRange * 0.5) return;
      const cos = _c.dot(aim) / d;
      if (cos < cosCone) return;
      if (t instanceof Unit && !this.canTarget(w, t)) return;
      if (spec.seeker === 'arm') {
        // anti-radiation: homes on the emitter, needs only a clear line to it
        if (!this.terrain.los(u.pos.x, u.pos.y + 3, u.pos.z, t.pos.x, t.pos.y + 3, t.pos.z, 2)) return;
      } else if (fireMission && dom !== 'missile') {
        if (!spotted.has(t as Unit) && !this.canSee(u, t as Unit)) return;
      } else if (dom !== 'missile' && dom !== 'air' && !this.canSee(u, t as Unit)) return;
      if (dom === 'air' && !this.terrain.los(u.pos.x, u.pos.y + 3, u.pos.z, t.pos.x, t.pos.y, t.pos.z)) return;
      // seeker range by signature
      if (spec.seeker === 'radar' || spec.seeker === 'active') {
        if (dom === 'air' || dom === 'naval') {
          const radarRange = Math.max(u.def.radar, 8000) * Math.pow(Math.max(sig, 0.0001), 0.25) * (t instanceof Unit ? this.radarFactor(t, d) : 1) * (1 - 0.35 * u.jammed);
          if (d > radarRange) return;
        }
      } else if (spec.seeker === 'ir' && dom === 'air') {
        if (d > 11000 * Math.min(1.5, sig) * this.weather.cur.thermal) return;
      }
      const score = (1 - cos) * 4000 + d * 0.05;
      if (score < bestScore) { bestScore = score; best = t; }
    };
    for (const t of this.units) {
      if (!t.alive || t.team === u.team) continue;
      if (!w.targets.includes(t.domain)) continue;
      consider(t, t.domain, spec.seeker === 'ir' ? t.irSig() : t.def.rcs);
    }
    if (includeMissiles) for (let i = 0; i < this.missiles.count; i++) {
      const m = this.missiles.items[i];
      if (m.team !== u.team && m.alive) consider(m, 'missile', 1);
    }
    return best;
  }

  /** Visual/thermal/radar detection used by AI and HUD markers. */
  canSee(u: Unit, t: Unit): boolean {
    const d = u.pos.distanceTo(t.pos);
    // submarines: deep boats are found only by sonar (or the transient of a launch); a deep boat sees only by sonar
    if (t.submerged()) {
      const sonar = u.def.cls === 'submarine' ? 16000 : u.def.cls === 'destroyer' || u.def.cls === 'cruiser' ? 6500 : u.def.cls === 'carrier' ? 3000 : 0;
      return d < sonar || (t.transient > 0 && d < 9000);
    }
    if (u.submerged()) return t.domain === 'naval' && d < 16000 + (t.def.cls === 'carrier' ? 6000 : 0);
    const night = this.isNight(); // storms are handled by the weather below
    let range = t.domain === 'air' ? 9000 : t.domain === 'naval' ? 12000 : 3500;
    if (night && !u.hasThermal()) range *= 0.35;
    // weather: rain, sand and snow cut optical range hard; thermal sights see further through them
    range *= u.hasThermal() ? this.weather.cur.thermal : this.weather.cur.optics;
    if (u.def.radar > 0 && (t.domain === 'air' || t.domain === 'naval')) range = Math.max(range, u.def.radar * Math.pow(t.def.rcs, 0.25) * this.radarFactor(t, d) * (1 - 0.35 * u.jammed));
    if (d > range) return false;
    // wrecks are hard cover between anything near the ground
    if (this.wrecks.list.length && (u.domain !== 'air' || t.domain !== 'air') && this.wrecks.intersect(_w1.copy(u.pos).setY(u.pos.y + (u.domain === 'ground' ? 2.5 : 1)), _w2.copy(t.pos).setY(t.pos.y + (t.domain === 'ground' ? 1.8 : 1)), false)) return false;
    // fuel tanks and the radar cabin are solid too
    if (this.structures.list.length && this.structures.intersect(_w1.copy(u.pos).setY(u.pos.y + 2.5), _w2.copy(t.pos).setY(t.pos.y + 1.8), _hitT)) return false;
    // smoke blocks
    for (const s of this.smoke) {
      if (distPointSegment(s.pos, u.pos, t.pos) < s.r) return false;
    }
    const uh = u.domain === 'ground' ? 2.5 : u.domain === 'naval' ? u.def.dims[1] * 0.6 : 0;
    const th = t.domain === 'ground' ? 1.8 : t.domain === 'naval' ? t.def.dims[1] * 0.5 : 0;
    return this.terrain.los(u.pos.x, u.pos.y + uh, u.pos.z, t.pos.x, t.pos.y + th, t.pos.z);
  }

  private fireMissile(u: Unit, w: WeaponState): boolean {
    const spec = w.def.missile!;
    let target: Trackable | null = u.lock;
    if (target && (!target.alive || (target instanceof Unit && !w.def.targets.includes(target.domain)))) target = null;
    if (!target && spec.seeker !== 'saclos') {
      target = this.findLockTarget(u, w.def, u.controls.aim, spec.lockCone, spec.seeker === 'active' && u.domain !== 'air');
      if (!target && spec.seeker !== 'gps') return false;
    }
    const m = this.missiles.acquire();
    if (!m) return false;
    this.muzzle(u, w, _a, _b);
    m.id = MISSILE_ID++;
    m.pos.copy(_a);
    m.prevPos.copy(_a);
    m.spec = spec;
    m.weapon = w.def;
    m.owner = u;
    m.team = u.team;
    m.target = target;
    m.time = 0;
    m.alive = true;
    m.decoyed = false;
    m.engaged = 0;
    m.lost = 0;
    if (target instanceof Missile) target.engaged++;
    if (spec.seeker === 'gps') {
      // bombs: target point is locked target or the ground where we aim
      if (target) m.aimPoint.copy(target.pos);
      else this.groundPointAlong(u.pos, u.controls.aim, m.aimPoint);
    }
    if (spec.speed === 0) m.vel.copy(u.vel); // unpowered glide bombs fall away at the launching aircraft's speed
    else {
      const launchSpeed = spec.torpedo ? 12 : u.domain === 'air' ? u.speed + 30 : spec.vls ? 40 : 60;
      m.vel.copy(_b).multiplyScalar(launchSpeed);
      if (u.domain === 'air') m.vel.add(_c.set(0, -8, 0));
    }
    w.ammo--;
    w.cooldown = w.def.reload;
    w.salvoCount++;
    if (u.def.cls === 'submarine') u.transient = spec.torpedo ? 10 : 25; // launch noise gives the boat away
    if (target instanceof Unit) {
      if (spec.seeker === 'radar' || spec.seeker === 'active' || spec.seeker === 'saclos') target.rwr.launch = 4;
      else target.rwr.launch = 2.5;
      target.rwr.bearing = Math.atan2(u.pos.x - target.pos.x, u.pos.z - target.pos.z);
    }
    this.bus.emit('missileLaunch', { m });
    return true;
  }

  groundPointAlong(from: Vector3, dir: Vector3, out: Vector3) {
    for (let t = 50; t < 12000; t += 40) {
      out.copy(from).addScaledVector(dir, t);
      if (out.y < this.terrain.surfaceAt(out.x, out.z)) return out;
    }
    out.copy(from).addScaledVector(dir, 3000);
    out.y = this.terrain.surfaceAt(out.x, out.z);
    return out;
  }

  private stepCiws(u: Unit, w: WeaponState, dt: number) {
    if (w.ammo <= 0 || w.cooldown > 0 || u.kindAllDead('ciws') || (u.holdFire && !u.isPlayer)) return;
    // pick nearest inbound enemy missile, else low aircraft
    let best: Trackable | null = null, bd = w.def.range;
    for (let i = 0; i < this.missiles.count; i++) {
      const m = this.missiles.items[i];
      if (!m.alive || m.team === u.team) continue;
      const d = m.pos.distanceTo(u.pos);
      if (d < bd && d > 60) { bd = d; best = m; }
    }
    if (!best) {
      for (const t of this.grid.query(u.pos.x, u.pos.z, w.def.range)) {
        if (!t.alive || t.team === u.team || t.domain !== 'air') continue;
        const d = t.pos.distanceTo(u.pos);
        if (d < bd) { bd = d; best = t; }
      }
    }
    if (!best) return;
    const shell = u.currentShell(w)!;
    const tof = bd / shell.speed;
    _b.copy(best.pos).addScaledVector(best.vel, tof).sub(u.pos);
    _a.copy(u.pos).addScaledVector(_c.set(0, 0, -1).applyQuaternion(u.quat), u.def.dims[2] * 0.25);
    _a.y += u.def.dims[1] * 0.45;
    _b.normalize();
    this.fireShell(u, w, shell, _a, _b);
    w.ammo--;
    w.burstLeft--;
    if (w.burstLeft <= 0) { w.burstLeft = w.def.burst ?? 100; w.cooldown = w.def.magReload ?? 2; }
    else w.cooldown = w.def.reload;
    void dt;
  }

  // ------------------------------------------------------------------ projectiles
  private stepProjectiles(dt: number) {
    const pool = this.projectiles;
    for (let i = pool.count - 1; i >= 0; i--) {
      const p = pool.items[i];
      p.prev.copy(p.pos);
      const sp = p.vel.length();
      // drag + gravity
      p.vel.multiplyScalar(1 - p.shell.drag * sp * dt);
      p.vel.y -= 9.81 * dt;
      p.pos.addScaledVector(p.vel, dt);
      let segLen = p.pos.distanceTo(p.prev);
      p.dist += segLen;
      p.life += dt;
      let done = false;
      _dir.subVectors(p.pos, p.prev).divideScalar(segLen || 1);
      // anti-missile flak
      if (p.antiMissile) {
        for (let j = 0; j < this.missiles.count; j++) {
          const m = this.missiles.items[j];
          if (!m.alive || m.team === p.owner.team) continue;
          const d = distPointSegment(m.pos, p.prev, p.pos);
          const r = Math.max(2.5, p.shell.prox);
          if (d < r) {
            if (this.rng.chance(p.weapon.kind === 'ciws' ? 0.12 : 0.25)) {
              m.alive = false;
              this.bus.emit('intercept', { pos: m.pos.clone(), by: p.weapon.name, team: p.owner ? p.owner.team : (1 - m.team) as Team, unit: p.owner ?? null });
              if (m.target instanceof Unit && m.target.isPlayer) this.radio(`${p.weapon.name} splashed inbound ${m.weapon.name}`, p.owner.team, 'good');
            }
            if (p.shell.prox > 0) { this.explode(p.pos, p.shell.explosive, p.owner, p.shell.name, false); done = true; }
            break;
          }
        }
      }
      // a wreck on this step's path shortens it to the point of impact
      let wreckHit = false;
      if (!done && this.wrecks.list.length && this.wrecks.intersect(p.prev, p.pos, true, _hitT)) {
        p.pos.lerpVectors(p.prev, p.pos, _hitT.t);
        segLen = p.pos.distanceTo(p.prev);
        wreckHit = true;
      }
      let structHit: Structure | null = null;
      if (!done) {
        const st = this.structures.intersect(p.prev, p.pos, _hitT);
        if (st) { p.pos.lerpVectors(p.prev, p.pos, _hitT.t); segLen = p.pos.distanceTo(p.prev); structHit = st; wreckHit = false; }
      }
      // units
      if (!done) {
        const mid = _a.addVectors(p.prev, p.pos).multiplyScalar(0.5);
        const cand = this.grid.query(mid.x, mid.z, segLen * 0.5 + 100);
        let bestT = Infinity, bestU: Unit | null = null;
        for (const u of cand) {
          if (u === p.owner || (!u.alive && u.domain === 'air')) continue;
          const R = Math.max(u.def.dims[0], u.def.dims[2]) * 0.6 + 2;
          const center = _b.copy(u.pos);
          if (u.domain === 'ground') center.y += u.def.dims[1] * 0.5;
          const d = distPointSegment(center, p.prev, p.pos);
          // proximity fuse vs aircraft (and helicopters)
          if (p.shell.prox > 0 && u.domain === 'air' && u.alive && u.team !== p.owner.team && d < p.shell.prox) {
            bestU = u; bestT = -1; break;
          }
          if (d > R) continue;
          const t = projT(center, p.prev, _dir);
          if (t < bestT) { bestT = t; bestU = u; }
        }
        if (bestU) {
          if (bestT === -1) {
            // airburst
            this.explode(p.pos, p.shell.explosive, p.owner, p.shell.name, false, bestU);
            done = true;
          } else {
            const shell = p.shell;
            const kind = penKind(shell.type);
            const rep = resolveImpact(bestU, p.prev, _dir, segLen + 1, {
              kind, pen: kind === 'KE' ? shellPenAt(shell, p.dist) : shell.pen, dmg: shell.dmg, explosive: shell.explosive, label: shell.name,
            }, this.rng, p.owner, this.time);
            if (rep) {
              done = true;
              const hp = _c.set(rep.localPoint[0], rep.localPoint[1], rep.localPoint[2]).applyQuaternion(bestU.quat).add(bestU.pos);
              this.onReport(rep);
              this.bus.emit('impact', { pos: hp.clone(), kind: rep.result === 'ricochet' ? 'ricochet' : 'armor', caliber: shell.caliber });
              if (shell.explosive > 0.2) this.explode(hp, shell.explosive * 0.5, p.owner, shell.name, false, bestU);
              if (rep.result === 'ricochet' && kind === 'KE') {
                // deflect
                done = false;
                p.pos.copy(hp);
                p.vel.reflect(_c.set(0, 1, 0)).multiplyScalar(0.4);
                p.vel.y = Math.abs(p.vel.y) + 20;
                p.shell = { ...shell, pen: shell.pen * 0.2, dmg: shell.dmg * 0.1 };
              }
            }
          }
        }
      }
      // installations: steel tanks and the radar mast take the round
      if (!done && structHit) {
        this.bus.emit('impact', { pos: p.pos.clone(), kind: structHit.alive ? 'armor' : 'building', caliber: p.shell.caliber });
        if (structHit.alive) this.structures.hit(structHit, p.shell.dmg * (penKind(p.shell.type) === 'KE' ? 0.35 : 0.6), p.owner);
        if (p.shell.explosive > 0.02) this.explode(p.pos, p.shell.explosive, p.owner, p.shell.name, false);
        done = true;
      }
      // hard cover: a burnt-out hulk stops the round; nothing beyond it on this step can be hit
      if (!done && wreckHit) {
        this.bus.emit('impact', { pos: p.pos.clone(), kind: 'armor', caliber: p.shell.caliber });
        if (p.shell.explosive > 0.02) this.explode(p.pos, p.shell.explosive, p.owner, p.shell.name, false);
        done = true;
      }
      // terrain / water / buildings
      if (!done) {
        const ground = this.terrain.heightAt(p.pos.x, p.pos.z);
        const surf = Math.max(ground, 0);
        if (p.pos.y <= surf) {
          const water = ground < 0;
          p.pos.y = surf;
          this.bus.emit('impact', { pos: p.pos.clone(), kind: water ? 'water' : 'ground', caliber: p.shell.caliber });
          if (p.shell.explosive > 0.02) this.explode(p.pos, p.shell.explosive, p.owner, p.shell.name, water);
          done = true;
        } else if (this.terrain.buildings.length && p.pos.y < 120) {
          const top = this.terrain.buildingTopAt(p.pos.x, p.pos.z);
          if (p.pos.y < top) {
            this.bus.emit('impact', { pos: p.pos.clone(), kind: 'building', caliber: p.shell.caliber });
            if (p.shell.explosive > 0.02) this.explode(p.pos, p.shell.explosive, p.owner, p.shell.name, false);
            done = true;
          }
        }
      }
      if (done || p.life > p.maxLife || p.pos.y < -50) pool.releaseAt(i);
    }
  }

  explode(pos: Vector3, kg: number, owner: Unit | null, label: string, water: boolean, direct?: Unit) {
    if (kg <= 0) return;
    const air = pos.y > this.terrain.surfaceAt(pos.x, pos.z) + 8;
    this.bus.emit('explosion', { pos: pos.clone(), kg, water, air });
    this.structures.blast(pos, kg, owner);
    const r = 20 + 6 * Math.cbrt(kg);
    for (const u of this.grid.query(pos.x, pos.z, r + 30)) {
      // a direct hit was already resolved as a penetration (ships take their warhead damage there); against armour a
      // heavy bomb's blast still wrecks the vehicle it struck
      if (u === direct && (u.domain === 'naval' || (u.domain === 'ground' && kg < 20))) continue;
      if (!u.alive) continue;
      if (Math.abs(u.pos.y - pos.y) > r + 30) continue;
      const rep = applyBlast(u, pos, kg, this.rng, owner, this.time, label);
      if (rep) this.onReport(rep);
    }
  }

  onReport(rep: ImpactReport) {
    if (rep.unit.isPlayer || rep.attacker?.isPlayer) this.bus.emit('report', rep);
    if (rep.killed) this.onKill(rep.unit, rep.attacker, rep.cause);
  }

  private killedSet = new Set<number>();
  onKill(victim: Unit, killer: Unit | null, cause: string) {
    if (this.killedSet.has(victim.id)) return;
    this.killedSet.add(victim.id);
    victim.deathTime = this.time;
    if (victim.domain === 'ground') this.wrecks.add(victim);
    if (victim.domain === 'naval') {
      // bunker fuel spreads from the hull; bigger ships leave bigger slicks, and they burn for a while
      this.slicks.push({ x: victim.pos.x, z: victim.pos.z, r: 30 + victim.def.dims[2] * 0.9, born: this.time, burn: 45 + victim.def.dims[2] * 0.2 });
      if (this.slicks.length > MAX_SLICKS) this.slicks.shift();
    }
    const k = killer ?? victim.killedBy ?? victim.lastDamagedBy;
    if (k && k.team !== victim.team) k.kills++;
    // assist credit
    if (victim.lastDamagedBy && victim.lastDamagedBy !== k && victim.lastDamagedBy.team !== victim.team) victim.lastDamagedBy.assists++;
    this.bus.emit('kill', { victim, killer: k, cause });
  }

  // ------------------------------------------------------------------ missiles
  private stepMissiles(dt: number) {
    const pool = this.missiles;
    for (let i = pool.count - 1; i >= 0; i--) {
      const m = pool.items[i];
      if (!m.alive) { pool.releaseAt(i); continue; }
      m.prevPos.copy(m.pos);
      m.time += dt;
      const s = m.spec;
      const isBomb = m.weapon.kind === 'bomb';
      // target point
      const tgt = m.target;
      if (tgt && !tgt.alive && !(tgt as Flare).kind) {
        // interceptor lost its missile target: self-destruct
        if (tgt instanceof Missile) { m.alive = false; this.bus.emit('explosion', { pos: m.pos.clone(), kg: 1, water: false, air: true }); continue; }
        m.target = null;
      }
      // a radiating jammer can break a radar seeker's track (less likely inside burn-through range)
      if (tgt instanceof Unit && tgt.ecmOn && (s.seeker === 'radar' || s.seeker === 'active') && !m.decoyed && (this.tick + m.id) % 30 === 0) {
        const burn = clamp((m.pos.distanceTo(tgt.pos) - 1500) / 2500, 0, 1);
        if (this.rng.chance((tgt.def.ecm ?? 0) * 0.035 * burn)) {
          m.decoyed = true;
          m.target = null;
          m.aimPoint.add(_c.set(this.rng.range(-120, 120), this.rng.range(-40, 40), this.rng.range(-120, 120)));
        }
      }
      if (s.seeker === 'saclos') {
        // follow shooter's line of sight
        const o = m.owner;
        if (o.alive) {
          const dist = m.pos.distanceTo(o.pos) + 60;
          m.aimPoint.copy(o.pos).addScaledVector(o.controls.aim, dist);
          if (o.domain === 'ground') m.aimPoint.y += 2;
          // a smoke screen across the gunner's line of sight: the beam wanders off the hidden target
          if (m.target instanceof Unit && this.tick % 6 === 0 && this.smokeBlocks(o.pos, m.target.pos)) m.lost += 0.1;
          if (m.lost > 0) m.aimPoint.add(_c.set(Math.sin(m.time * 3.1 + m.id) * 30, Math.sin(m.time * 2.3) * 12, Math.cos(m.time * 2.7 + m.id) * 30));
          if (m.target instanceof Unit && m.target.domain !== 'air') this.lase(o, m.target, 0.5);
        }
      } else if (m.target) {
        m.aimPoint.copy(m.target.pos);
        if (m.target instanceof Unit && m.target.domain === 'ground') m.aimPoint.y += 1.2;
      }
      _a.copy(m.aimPoint);
      const dist = m.pos.distanceTo(_a);
      const groundTarget = m.target instanceof Unit ? m.target.domain !== 'air' : s.seeker === 'gps' || (s.seeker === 'saclos' && false);
      // top attack loft / sea skim profiles
      if (s.topAttack && groundTarget && dist > 250) _a.y += Math.min(180, dist * 0.25);
      // rocket artillery: chase a point that sits above the target by 0.8x the remaining ground range. The
      // rocket climbs at ~39°, tops out near 0.29x the launch range, then the point slides down and the
      // dive steepens toward vertical (h = 0.8·x·ln(D/x) - a lofted arc with a near-vertical terminal plunge).
      const hd = Math.hypot(_a.x - m.pos.x, _a.z - m.pos.z);
      const lofting = s.loft && hd > 150;
      if (lofting) _a.y += Math.min(9000, hd * 0.8);
      if (s.seaSkim && dist > 900 && !s.torpedo) {
        // altitude-hold: steer toward a point 350 m ahead at skimming height (terrain-following over land)
        const hx = _a.x - m.pos.x, hz = _a.z - m.pos.z, hl = Math.hypot(hx, hz) || 1;
        const look = Math.min(350, hl);
        const ax = m.pos.x + (hx / hl) * look, az = m.pos.z + (hz / hl) * look;
        _a.set(ax, Math.max(this.terrain.surfaceAt(ax, az), this.terrain.surfaceAt(m.pos.x, m.pos.z)) + 7, az);
      }
      if (s.vls && m.time < 1.2) _a.copy(m.pos).add(_c.set(0, 200, 0));

      const speed = m.vel.length();
      // thrust / drag
      let targetSpeed = s.speed;
      if (isBomb) targetSpeed = speed;
      if (!isBomb) {
        if (m.time < s.boostTime) m.vel.multiplyScalar(Math.min(1.08, 1 + ((targetSpeed - speed) / Math.max(speed, 1)) * dt * 2));
        else if (s.range < 12000 || s.seeker === 'saclos') { /* sustainer keeps speed */ }
        else m.vel.multiplyScalar(1 - 0.02 * dt);
      }
      // guidance
      const tVel = m.target ? m.target.vel : _c.set(0, 0, 0);
      const maxA = s.maxG * 9.81 * (isBomb ? 1 : Math.min(1, speed / (s.torpedo ? 20 : 200)));
      if (s.seeker === 'saclos' || (s.vls && m.time < 1.2) || (s.topAttack && dist > 250) || (s.seaSkim && dist > 900) || lofting || s.seeker === 'fpv') {
        // command-to-point pursuit
        _b.subVectors(_a, m.pos).normalize().multiplyScalar(Math.max(speed, 50)).sub(m.vel).multiplyScalar(3);
        _b.y += 9.81 * 0.15;
        if (_b.length() > maxA) _b.setLength(maxA);
      } else {
        pnAccel(m.pos, m.vel, _a, tVel, s.navN, maxA, _b);
      }
      m.vel.addScaledVector(_b, dt);
      if (!s.torpedo) m.vel.y -= 9.81 * dt * (isBomb ? 1 : 0.15);
      if (!isBomb && m.time > 0.3 && speed > 1) m.vel.setLength(Math.max(Math.min(m.vel.length(), s.speed * 1.05), Math.min(40, s.speed * 0.8)));
      m.pos.addScaledVector(m.vel, dt);
      if (s.torpedo && m.pos.y > -1.5) { m.pos.y = -1.5; if (m.vel.y > 0) m.vel.y = 0; }

      // proximity fuse
      let detonate = false;
      let hitUnit: Unit | null = null;
      if (m.target && s.prox > 0 && distPointSegment(m.target.pos, m.prevPos, m.pos) < s.prox) {
        detonate = true;
        if (m.target instanceof Missile) {
          m.target.alive = false;
          this.bus.emit('intercept', { pos: m.target.pos.clone(), by: m.weapon.name, team: m.team, unit: m.owner ?? null });
        }
      }
      // APS
      if (!detonate && m.target instanceof Unit && m.target.aps > 0 && !m.target.kindAllDead('aps') && m.pos.distanceTo(m.target.pos) < 30 && s.pen > 0) {
        const t = m.target;
        t.aps--;
        if (this.rng.chance(s.topAttack ? 0.45 : 0.9)) {
          m.alive = false;
          this.bus.emit('aps', { unit: t, pos: m.pos.clone() });
          this.bus.emit('explosion', { pos: m.pos.clone(), kg: 0.5, water: false, air: true });
          if (t.isPlayer) this.radio('APS intercepted inbound missile', t.team, 'good');
          continue;
        }
      }
      // an installation or a wreck in the way takes the hit (checked first so nothing behind it on this step can be struck)
      if (!detonate && !s.torpedo) {
        const st = this.structures.intersect(m.prevPos, m.pos, _hitT);
        if (st) {
          m.pos.lerpVectors(m.prevPos, m.pos, _hitT.t);
          detonate = true;
          // shaped charges hole the steel; the blast below does the rest
          if (s.pen > 0) this.structures.hit(st, 120 + s.pen * 0.15, m.owner);
        }
      }
      if (!detonate && !s.torpedo && this.wrecks.list.length && this.wrecks.intersect(m.prevPos, m.pos, false, _hitT)) {
        m.pos.lerpVectors(m.prevPos, m.pos, _hitT.t);
        detonate = true;
      }
      // contact with units
      if (!detonate) {
        const seg = m.pos.distanceTo(m.prevPos);
        _dir.subVectors(m.pos, m.prevPos).normalize();
        for (const u of this.grid.query(m.pos.x, m.pos.z, seg + 120)) {
          if (u === m.owner || !u.alive || u.team === m.team) continue;
          if (s.torpedo) {
            // a torpedo runs under the hull: detonate when inside the ship's footprint
            if (u.domain !== 'naval') continue;
            if (Math.abs(this.localZ(u, m.pos)) < u.def.dims[2] * 0.5 && Math.abs(this.localX(u, m.pos)) < u.def.dims[0] * 0.5 + 3) { hitUnit = u; detonate = true; break; }
            continue;
          }
          const R = Math.max(u.def.dims[0], u.def.dims[2]) * 0.6 + 2;
          if (distPointSegment(u.pos, m.prevPos, m.pos) > R + 2) continue;
          // homing terminal: a seeker that passes within the hull envelope of its own target strikes it
          // (the 60 Hz step would otherwise let a fast missile skip past a small hull)
          let rayDir = _dir, rayLen = seg + 3;
          if (u === m.target && !isBomb) {
            _c.copy(u.pos);
            if (u.domain === 'ground') _c.y += u.def.dims[1] * 0.5;
            if (distPointSegment(_c, m.prevPos, m.pos) < Math.max(u.def.dims[0], u.def.dims[1]) * 0.5 + 1.5) {
              rayDir = _d2.subVectors(_c, m.prevPos);
              rayLen = rayDir.length() + u.def.dims[2];
              rayDir.normalize();
            }
          }
          const rep = resolveImpact(u, m.prevPos, rayDir, rayLen, {
            kind: s.pen > 0 ? 'CE' : 'HE', pen: s.pen > 0 ? s.pen : 20, dmg: s.pen > 0 ? 120 + s.pen * 0.15 : 150, explosive: s.explosive, tandem: s.tandem, label: m.weapon.name,
          }, this.rng, m.owner, this.time);
          if (rep) { this.onReport(rep); hitUnit = u; detonate = true; break; }
        }
      }
      const ground = this.terrain.heightAt(m.pos.x, m.pos.z);
      if (!detonate && m.pos.y <= (s.torpedo ? ground : Math.max(ground, 0))) detonate = true;
      if (!detonate && m.time > (s.endurance ?? (s.range / Math.max(s.speed, s.torpedo ? 15 : 200)) * 1.4 + 6)) detonate = true;
      if (!m.target && s.seeker !== 'saclos' && s.seeker !== 'gps' && s.seeker !== 'fpv' && !isBomb) { m.lost += dt; if (m.lost > 5) detonate = true; }
      if (!detonate && !isBomb && m.target && !(m.target instanceof Missile) && m.time > 0.5) {
        // lost track if target leaves seeker gimbal
        _b.subVectors(m.target.pos, m.pos).normalize();
        if (_b.dot(_c.copy(m.vel).normalize()) < Math.cos(Math.max(60, s.lockCone) * Math.PI / 180)) m.target = null;
      }
      if (detonate) {
        m.alive = false;
        if (s.torpedo) {
          // under-keel shock: the gas bubble breaks the keel; damage scales with displacement
          const victim = hitUnit ?? (m.target instanceof Unit && m.target.alive && m.target.pos.distanceTo(m.pos) < s.prox + m.target.def.dims[0] ? m.target : null);
          this.bus.emit('explosion', { pos: m.pos.clone().setY(0), kg: s.explosive, water: true, air: false });
          if (victim) { const rep = applyTorpedo(victim, m.pos, s.explosive, m.owner, this.time, m.weapon.name); this.onReport(rep); }
        } else this.explode(m.pos, s.explosive, m.owner, m.weapon.name, ground < 0 && m.pos.y < 2, hitUnit ?? undefined);
      }
    }
  }

  private stepDecoys(dt: number) {
    for (const f of this.flares) {
      f.life -= dt;
      f.vel.y -= (f.kind === 'flare' ? 6 : f.kind === 'decoy' ? 0.5 : 1) * dt;
      f.vel.multiplyScalar(1 - 0.6 * dt);
      f.pos.addScaledVector(f.vel, dt);
      if (f.life <= 0) f.alive = false;
    }
    this.flares = this.flares.filter((f) => f.alive);
    for (const s of this.smoke) { s.life -= dt; s.r += dt * 0.6; s.pos.x += this.windX * dt * 0.3; s.pos.z += this.windZ * dt * 0.3; }
    this.smoke = this.smoke.filter((s) => s.life > 0);
  }

  // ------------------------------------------------------------------ capture
  readonly score: [number, number] = [0, 0];
  private stepCapture(dt: number) {
    for (const p of this.points) {
      let a = 0, b = 0;
      for (const u of this.grid.query(p.x, p.z, p.r)) {
        if (!u.alive || u.domain !== p.domain) continue;
        if (Math.hypot(u.pos.x - p.x, u.pos.z - p.z) > p.r) continue;
        if (u.team === 0) a++; else b++;
      }
      const delta = (a - b) * dt * 0.05;
      if (a !== b) {
        const prevOwner = p.owner;
        p.progress = clamp(p.progress + delta, -1, 1);
        if (p.progress >= 1 && p.owner !== 0) p.owner = 0;
        if (p.progress <= -1 && p.owner !== 1) p.owner = 1;
        if (Math.abs(p.progress) < 0.01 && p.owner !== -1 && Math.sign(p.progress) !== (p.owner === 0 ? 1 : -1)) p.owner = -1;
        if (p.owner !== prevOwner && p.owner !== -1) {
          this.bus.emit('capture', { point: p, team: p.owner });
          this.radio(`${p.owner === 0 ? 'Allied' : 'Enemy'} forces captured ${p.id} · ${p.name}`, p.owner, p.owner === 0 ? 'good' : 'bad');
        }
      }
    }
  }

  radio(text: string, team: Team | -1, tone: WorldEvents['radio']['tone'] = 'info') {
    this.bus.emit('radio', { text, team, tone });
  }

  inboundCount(t: Trackable) {
    let n = 0;
    for (let i = 0; i < this.missiles.count; i++) { const m = this.missiles.items[i]; if (m.alive && m.target === t) n++; }
    return n;
  }

  private localZ(u: Unit, p: Vector3) { return (p.x - u.pos.x) * Math.sin(u.heading) + (p.z - u.pos.z) * Math.cos(u.heading); }
  private localX(u: Unit, p: Vector3) { return (p.x - u.pos.x) * Math.cos(u.heading) - (p.z - u.pos.z) * Math.sin(u.heading); }

  enemiesOf(u: Unit) { return this.units.filter((t) => t.alive && t.team !== u.team); }
}

export function distPointSegment(p: Vector3, a: Vector3, b: Vector3) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const l2 = abx * abx + aby * aby + abz * abz;
  let t = l2 > 0 ? (apx * abx + apy * aby + apz * abz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
function projT(p: Vector3, a: Vector3, dir: Vector3) {
  return (p.x - a.x) * dir.x + (p.y - a.y) * dir.y + (p.z - a.z) * dir.z;
}
