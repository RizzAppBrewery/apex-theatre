import { Quaternion, Vector3 } from 'three';
import type { VehicleDef, Mount } from '../../data/vehicles';
import { WEAPONS, SHELLS, type WeaponDef, type Domain } from '../../data/weapons';
import { getLayout, type Layout } from '../damage/layout';

export type Team = 0 | 1;

export interface Controls {
  throttle: number; // -1..1 (ground/naval telegraph, air throttle 0..1, heli forward)
  steer: number; // -1..1 (positive = right)
  strafe: number; // heli lateral
  collective: number; // heli -1..1
  aim: Vector3; // world-space desired aim direction (unit)
  /** Ace-mode direct stick for jets (pitch up +, roll right +, yaw right +) */
  stick: { pitch: number; roll: number; yaw: number };
  directStick: boolean;
  afterburner: boolean;
  fire: [boolean, boolean, boolean]; // primary, secondary, tertiary
  countermeasure: boolean;
  smoke: boolean;
  repair: boolean;
}

export const newControls = (): Controls => ({
  throttle: 0, steer: 0, strafe: 0, collective: 0, aim: new Vector3(0, 0, 1),
  stick: { pitch: 0, roll: 0, yaw: 0 }, directStick: false, afterburner: false,
  fire: [false, false, false], countermeasure: false, smoke: false, repair: false,
});

export interface WeaponState {
  def: WeaponDef;
  mount: Mount;
  ammo: number;
  cooldown: number;
  burstLeft: number;
  shellIdx: number;
  salvoCount: number;
}

export interface Trackable {
  pos: Vector3;
  vel: Vector3;
  alive: boolean;
  team: Team;
  irSig(): number;
  domain: Domain | 'missile';
}

let NEXT_ID = 1;
export const PERISCOPE_DEPTH = 14;

export class Unit implements Trackable {
  readonly id = NEXT_ID++;
  readonly layout: Layout;
  readonly domain: Domain;
  pos = new Vector3();
  prevPos = new Vector3();
  vel = new Vector3();
  quat = new Quaternion();
  prevQuat = new Quaternion();
  heading = 0;
  speed = 0;
  // turret (relative to hull) and gun pitch
  turretYaw = 0;
  gunPitch = 0;
  prevTurretYaw = 0;
  prevGunPitch = 0;
  // flight state
  throttle = 0.7;
  gLoad = 1;
  stalled = false;
  rotorSpin = 0;
  // status
  alive = true;
  deathTime = 0;
  wreckSink = 0;
  killedBy: Unit | null = null;
  fire = 0; // seconds of active fire
  flooding = 0; // 0..1
  listAngle = 0;
  aps: number;
  smokeCharges: number;
  cm: number; // flares/chaff/decoys
  cmCooldown = 0;
  smokeCooldown = 0;
  repairTimer = 0;
  hp: number;
  readonly modHp: Float32Array;
  readonly modMax: Float32Array;
  weapons: WeaponState[] = [];
  /** current locked target for guided weapons */
  lock: Trackable | null = null;
  lockTime = 0;
  /** threat warnings (seconds remaining) */
  rwr = { search: 0, lock: 0, launch: 0, laser: 0, bearing: 0, laserBearing: 0 };
  isPlayer = false;
  playerControlled = false;
  lodTier: 0 | 1 | 2 = 0;
  aiAcc = 0;
  controls = newControls();
  ai: any = null; // AI state (owned by sim/ai)
  squad = 0;
  // stats
  kills = 0;
  assists = 0;
  lastDamagedBy: Unit | null = null;
  lastDamageTime = -99;
  spawnTime = 0;
  camo = 0;
  /** radio callsign (aircraft, armour) or hull number (ships); empty when unassigned */
  callsign = '';
  /** number painted on the hull or tail (player's chosen number, ships' pennant); empty for none */
  hull = '';
  crewTransfer = 0;
  muzzleFlash = 0;
  terSel = 0;
  /** weapons safe unless the player is driving (firing-range wingmen) */
  holdFire = false;
  // submarine state
  /** metres below the surface (0 = surfaced) */
  depth = 0;
  /** commanded depth */
  depthCmd = 0;
  /** seconds of acoustic transient after a launch (detectable while > 0) */
  transient = 0;
  // carrier aviation state
  /** catapult stroke timer (>= 0 while on the catapult) */
  cat = -1;
  catDist = 0;
  /** arrested-landing / rearm timer (>= 0 while trapped on deck) */
  trap = -1;
  carrier: Unit | null = null;
  /** jet on final approach to a carrier: terrain-floor safety is relaxed so it can descend to the deck */
  landing = false;
  // tactical support / electronic warfare
  /** driven by a support script (strike run) instead of the AI; not part of the ticket pool */
  scripted = false;
  /** taken off the battlefield without dying (support jet left the area) */
  removed = false;
  /** self-protection jammer radiating (def.ecm > 0) */
  ecmOn = false;
  /** Spawn protection (s): enemy AI will not launch missiles at this unit and avoids picking it while > 0. */
  shield = 0;
  /** Damage taken is multiplied by this (player assist on easier difficulties; 1 for everything else). */
  toughness = 1;
  /** Seconds until the enemy AI may launch another missile at this unit (set after each launch at the player). */
  launchGate = 0;
  /** Most enemy missiles that may home on this unit at once (0 = the domain default). */
  maxInbound = 0;
  /** Multiplier on the chance this unit's flares, chaff or decoys pull a missile off it. */
  cmMul = 1;
  /** strongest enemy jamming on this unit's radar, 0..1 (updated at 2 Hz) */
  jammed = 0;

  constructor(readonly def: VehicleDef, readonly team: Team) {
    this.domain = def.branch;
    this.layout = getLayout(def);
    this.modHp = new Float32Array(this.layout.modules.map((m) => m.hp));
    this.modMax = new Float32Array(this.layout.modules.map((m) => m.hp));
    this.hp = def.hp;
    this.aps = def.aps;
    this.smokeCharges = def.smoke;
    this.cm = def.countermeasures;
    for (const mount of def.mounts) {
      const w = WEAPONS[mount.weapon];
      if (!w) continue;
      this.weapons.push({ def: w, mount, ammo: mount.ammo, cooldown: 0, burstLeft: w.burst ?? 1, shellIdx: 0, salvoCount: 0 });
    }
  }

  /** submarine below periscope depth: hidden from radar/eyes and immune to anything but torpedoes */
  submerged() { return this.def.cls === 'submarine' && this.depth > PERISCOPE_DEPTH; }

  irSig() {
    let s = this.def.ir;
    if (this.domain === 'air') s *= this.controls.afterburner ? 2.2 : 0.8 + this.throttle * 0.6;
    if (this.fire > 0) s *= 2.5;
    if (!this.alive) s *= 0.6;
    return s;
  }

  forward(out: Vector3) { return out.set(0, 0, 1).applyQuaternion(this.quat); }
  up(out: Vector3) { return out.set(0, 1, 0).applyQuaternion(this.quat); }

  weaponsInSlot(slot: Mount['slot']) { return this.weapons.filter((w) => w.mount.slot === slot); }

  modIndex(kind: string) { return this.layout.modules.findIndex((m) => m.kind === kind); }
  modAlive(i: number) { return i >= 0 && this.modHp[i] > 0; }
  /** fraction 0..1 of healthy modules of a kind (missing kind = 1) */
  kindHealth(kind: string) {
    let a = 0, n = 0;
    this.layout.modules.forEach((m, i) => { if (m.kind === kind) { n++; a += this.modHp[i] / this.modMax[i]; } });
    return n ? a / n : 1;
  }
  kindAllDead(kind: string) {
    let any = false;
    for (let i = 0; i < this.layout.modules.length; i++) if (this.layout.modules[i].kind === kind) { any = true; if (this.modHp[i] > 0) return false; }
    return any;
  }
  kindAnyDead(kind: string) {
    for (let i = 0; i < this.layout.modules.length; i++) if (this.layout.modules[i].kind === kind && this.modHp[i] <= 0) return true;
    return false;
  }
  crewAlive() {
    let c = 0;
    this.layout.modules.forEach((m, i) => { if ((m.kind === 'crew' || m.kind === 'pilot') && this.modHp[i] > 0) c++; });
    return c;
  }
  crewTotal() { return this.layout.modules.filter((m) => m.kind === 'crew' || m.kind === 'pilot').length; }

  /** Mobility state, used by controllers. */
  mobility() {
    if (!this.alive) return 0;
    if (this.domain === 'ground') {
      if (this.kindAnyDead('track') || this.kindAllDead('engine') || this.kindAllDead('transmission')) return 0;
      const d = this.layout.modules.findIndex((m) => m.name === 'Driver');
      if (d >= 0 && this.modHp[d] <= 0) return 0;
      if (this.kindAllDead('driverCtrl')) return 0;
      return 0.4 + 0.6 * Math.min(this.kindHealth('engine'), this.kindHealth('transmission'));
    }
    if (this.domain === 'naval') {
      if (this.kindAllDead('engineRoom')) return 0;
      return 0.4 + 0.6 * this.kindHealth('engineRoom');
    }
    return Math.max(0.15, this.kindHealth('engine'));
  }

  canFirePrimary() {
    if (this.domain === 'ground') {
      if (this.kindAllDead('barrel') || this.kindAllDead('breech')) return false;
      const g = this.layout.modules.findIndex((m) => m.name === 'Gunner');
      const c = this.layout.modules.findIndex((m) => m.name === 'Commander');
      if (g >= 0 && this.modHp[g] <= 0 && c >= 0 && this.modHp[c] <= 0) return false;
    }
    if (this.domain === 'naval' && this.kindAllDead('mainGun')) return false;
    return true;
  }

  reloadMul() {
    if (this.domain !== 'ground') return 1;
    if (this.def.autoloader) return this.kindAllDead('autoloader') ? 99 : 1;
    const l = this.layout.modules.findIndex((m) => m.name === 'Loader');
    return l >= 0 && this.modHp[l] <= 0 ? 1.8 : 1;
  }

  turretSpeedMul() {
    if (this.domain === 'ground' && this.kindAllDead('power')) return 0.25;
    return 1;
  }

  hasThermal() { return !(this.domain === 'ground' && this.kindAllDead('fcs')); }

  currentShell(w: WeaponState) {
    const id = w.def.shells?.[w.shellIdx % (w.def.shells?.length ?? 1)];
    return id ? SHELLS[id] : undefined;
  }

  totalModuleHealth() {
    let s = 0, m = 0;
    for (let i = 0; i < this.modHp.length; i++) { s += this.modHp[i]; m += this.modMax[i]; }
    return s / m;
  }

  /** 0..1 overall health indicator for HUD */
  healthFrac() {
    if (!this.alive) return 0;
    if (this.domain === 'ground') return Math.min(this.crewAlive() / this.crewTotal(), this.totalModuleHealth());
    if (this.domain === 'naval') return Math.max(0, Math.min(this.hp / this.def.hp, 1 - this.flooding));
    return Math.max(0, this.hp / this.def.hp);
  }
}
