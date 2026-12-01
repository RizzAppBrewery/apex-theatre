import * as THREE from 'three';
import { PLAYER_ASSIST, type PlayerAssist } from './difficulty';
import { pickAssist, interceptPoint, lockOrder, nextInCycle, inSolution, AIR_LOCK_RANGE, LOCK_ACQUIRE_S } from './targeting';
import type { EngineKind } from '../audio/engines';
import { FixedLoop } from '../core/Loop';
import { clamp, wrapAngle } from '../core/math';
import { MAP_BY_ID } from '../data/maps';
import { VEHICLE_BY_ID, type VehicleDef } from '../data/vehicles';
import { SHELLS, type Domain, type WeaponDef } from '../data/weapons';
import { World, Missile } from '../sim/world/World';
import { Unit } from '../sim/world/Unit';
import type { WeaponState, Trackable, Team } from '../sim/world/Unit';
import { AIController } from '../sim/ai/AI';
import { BattleDirector } from '../sim/ai/BattleDirector';
import { MissionTracker } from '../sim/missions/missions';
import { leadSolution } from '../sim/ballistics/guidance';
import { TELEGRAPH, TELEGRAPH_LABELS } from '../sim/vehicles/naval/naval';
import { BattleScene, type SensorMode } from '../render/engine/Renderer';
import { CameraRig } from '../render/engine/CameraRig';
import { HitCam } from '../render/xray/HitCam';
import { Input } from '../input/Input';
import { audio } from '../audio/AudioEngine';
import { Spectator } from './Spectator';
import { openingPoints, type PerkId } from './conquest';
import { Hud } from '../ui/hud/Hud';
import { BootCamp } from './BootCamp';
import { launchFromCarrier } from '../sim/vehicles/naval/carrier';
import { CALL_IN_BY_ID, type CallInId } from '../sim/support/Support';
import type { AppLike, BattleResult, BattleSetup } from './types';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _d = new THREE.Vector3(), _m = new THREE.Vector3();
/** Soft gun convergence: the gun only takes the air intercept when it lies within 4° of the sight line. */
const CONVERGE_COS = Math.cos(4 * Math.PI / 180);
/** Padlock camera easing rate (1/s). */
const PADLOCK_RATE = 2.2;

export interface FeedItem { text: string; tone: 'info' | 'good' | 'bad' | 'warn'; t: number }

/**
 * One battle session: owns the World, the Battle Director and AI, the render scene, camera rig,
 * input → controls mapping, the strike group (hot-swap), respawns, rewards and the HUD.
 */
export class Game {
  readonly world: World;
  readonly director: BattleDirector | null;
  readonly ai: AIController;
  readonly scene: BattleScene;
  readonly rig: CameraRig;
  readonly input: Input;
  readonly hud: Hud;
  readonly hitcam = new HitCam();
  readonly mission: MissionTracker | null;
  /** firing range or boot camp: static targets, no Battle Director */
  readonly practice: boolean;
  bootcamp: BootCamp | null = null;
  readonly loop: FixedLoop;
  player: Unit | null = null;
  /** strike group: one unit per domain (may die and be replaced on respawn) */
  group: Partial<Record<Domain, Unit>> = {};
  feed: FeedItem[] = [];
  paused = false;
  ended = false;
  sensor: SensorMode = 'day';
  telegraph = 2;
  jetThrottle = 0.85;
  cruise = false;
  deadTimer = 0;
  respawnOpen = false;
  /** units currently visible to the player / spotted by the team */
  readonly visible = new Set<Unit>();
  readonly spotted = new Set<Unit>();
  seekerTarget: Trackable | null = null;
  lockFlash = 0;
  freeLook = false;
  shake = 0;
  stats: BattleResult;
  private spotTimer = 0;
  private teamSpotTimer = 0;
  private seekerTimer = 0;
  private unsub: (() => void)[] = [];
  private rangeTargets: { def: VehicleDef; pos: THREE.Vector3; heading: number; unit: Unit | null; respawn: number; orbit?: number }[] = [];
  private lastRwr = 0;
  /** seconds left before a fresh lock is confirmed (lock tone, bracket snaps shut) */
  lockAcquire = 0;
  /** padlock: the camera keeps easing toward the locked aircraft */
  padlock = false;
  /** gun solution on an aircraft: the intercept point and whether the sight is on it */
  readonly gunSol = { target: null as Unit | null, lead: new THREE.Vector3(), on: false, tof: 0 };
  /** latched voice callouts, so each warning speaks once per occurrence */
  private latch = { pullUp: false, flooding: false, supersonic: new Set<number>(), torps: 0, winchester: false, heavyDmg: -1, blueLow: false, redLow: false, weather: 'clear' as string };
  private ticketStart: [number, number] = [0, 0];
  private time0 = performance.now();
  private flickY = 0;
  /** operator-flown loitering munition (first-person view while set) */
  fpv: Missile | null = null;
  /** seconds of "signal lost" static after the FPV link ends */
  fpvLost = 0;
  private lwrLatch = false;
  private thunderSeen = 0;
  /** slow-motion orbit of a showcase kill (flagship or > 2 km) */
  /** AI-vs-AI spectator cameras (spectate mode only) */
  readonly spectator: Spectator | null;
  killCam: { victim: Unit; t: number; dur: number; title: string; sub: string; a0: number } | null = null;
  private fpvSaved = { yaw: 0, pitch: 0 };

  /** How forgiving this battle is to the player (from the enemy skill). */
  readonly assist: PlayerAssist;

  constructor(readonly app: AppLike, readonly setup: BattleSetup) {
    this.assist = PLAYER_ASSIST[setup.skill] ?? PLAYER_ASSIST.recruit;
    const map = MAP_BY_ID[setup.map];
    this.world = new World(map, setup.tod, setup.seed);
    this.ai = new AIController(this.world, setup.skill, setup.seed + 11);
    const range = this.practice = setup.mode === 'range' || setup.mode === 'bootcamp';
    this.director = range ? null : new BattleDirector(this.world, {
      scale: setup.scale, domains: setup.domains, reserve: setup.reserve, timeLimit: setup.timeLimit, mix: setup.mix,
      pools: [null, setup.enemyPool ?? null],
    }, setup.seed + 5);
    this.stats = {
      setup, outcome: 'quit', kills: { ground: 0, air: 0, naval: 0 }, deaths: 0, credits: 0, xp: 0, stars: 0, time: 0, longestKill: 0, bvr: 0,
      intercepts: 0, apsSaves: 0, captures: 0, shipsSunk: 0, structures: 0, supportKills: 0, storm: false, aircraftDowned: 0, vehiclesUsed: [], swaps: 0,
    };
    this.scene = new BattleScene(app.gfx, this.world);
    this.rig = new CameraRig(this.scene.camera);
    this.input = new Input(app.hudRoot);
    const s = app.save.data.settings;
    this.input.settings = { sensitivity: s.sensitivity, invertY: s.invertY, gyro: s.gyro, aimAssist: s.aimAssist };
    this.input.enableGyro(s.gyro);
    this.hitcam.enabled = true;
    this.mission = setup.mission ? new MissionTracker(setup.mission, this.world, () => this.player) : null;

    // strike group
    // naval first so a carrier is on station before its jets go to the catapult
    for (const dom of ['naval', 'ground', 'air'] as Domain[]) {
      const id = setup.group[dom];
      if (!id || (dom === 'naval' && !map.hasSea)) continue;
      const u = this.spawnGroupUnit(dom, VEHICLE_BY_ID[id]);
      if (u) this.group[dom] = u;
    }
    const wx = this.world.weather;
    if (range) { wx.dynamic = false; wx.set('clear', 0); }
    else if (setup.weather && setup.weather !== 'dynamic') { wx.dynamic = false; wx.set(setup.weather, 0); }
    if (setup.conquest) this.applyConquestPerks(setup.conquest);
    if (range) { this.setupRange(); for (const u of Object.values(this.group)) if (u) u.holdFire = true; this.world.support.aiEnabled = false; }
    else this.director!.deploy();
    const first = this.group[setup.start] ?? Object.values(this.group)[0];
    this.hud = new Hud(this);
    if (setup.mode === 'spectate') {
      this.world.support.aiTeams = [0, 1];
      this.spectator = new Spectator(this);
      this.hud.buildSpectator();
    } else this.spectator = null;
    if (first) this.takeControl(first, true);
    this.bindEvents();
    this.loop = new FixedLoop((dt) => this.step(dt), (a, dt) => this.frame(a, dt));
    addEventListener('resize', this.onResize);
    if (setup.mission) this.pushFeed(`Mission: ${setup.mission.name}`, 'info');
    if (setup.mode === 'bootcamp') this.bootcamp = new BootCamp(this, !!this.group.naval);
  }

  /** Dynamic Conquest: the defender starts dug in on its half of the objectives, and each side's sector perks apply. */
  private applyConquestPerks(c: NonNullable<BattleSetup['conquest']>) {
    const w = this.world;
    const sp0 = w.map.spawns[0].ground ?? w.map.spawns[0].naval!, sp1 = w.map.spawns[1].ground ?? w.map.spawns[1].naval!;
    const own = openingPoints(w.points, [sp0, sp1], c.kind === 'defend' ? 0 : 1);
    w.points.forEach((p, i) => { const o = own[i]; if (o !== -1) { p.owner = o; p.progress = o === 0 ? 1 : -1; } });
    for (const [team, perks] of [[0, c.perks], [1, c.enemyPerks]] as [Team, PerkId[]][]) {
      const sup = w.support;
      if (perks.includes('command')) sup.score[team] += 150;
      if (perks.includes('radar')) w.awacsUntil[team] = 30;
      if (perks.includes('artillery')) sup.cooldownMul[team].barrage = 0.6;
      if (perks.includes('airfield')) { sup.cooldownMul[team].strike = 0.6; sup.cooldownMul[team].fpv = 0.6; }
    }
    this.pushFeed(c.kind === 'attack' ? 'Conquest: seize the objectives. The enemy holds the near side.' : 'Conquest: counter-attack inbound. Hold the objectives.', c.kind === 'attack' ? 'info' : 'warn');
    audio.voice(c.kind === 'attack' ? 'Sector assault. Take the objectives' : 'Counter-attack inbound. Hold the line', 1);
  }

  private spawnGroupUnit(dom: Domain, def: VehicleDef): Unit | null {
    if (this.director) {
      const u = this.director.spawnUnit(0, dom, def, true);
      if (u) { u.camo = this.app.save.data.camo[def.id] ?? u.camo; u.hull = this.app.save.data.settings.hullNumber; }
      const carrier = def.air?.carrier ? this.world.carrierFor(0) : null;
      if (u && carrier && u.cat < 0) launchFromCarrier(u, carrier);
      return u;
    }
    const zone = this.world.map.spawns[0][dom];
    if (!zone) return null;
    const pos = new THREE.Vector3(zone.x, dom === 'air' ? (def.air?.heli ? 0 : 1500) : 0, zone.z);
    let heading = zone.heading;
    if (dom === 'air' && def.air?.heli) pos.y = this.world.terrain.surfaceAt(pos.x, pos.z) + 40;
    else if (dom === 'air') {
      // practice jets start behind the firing line, inbound to the target lanes
      const g = this.world.map.spawns[0].ground;
      if (g) {
        heading = g.heading;
        pos.set(g.x - Math.sin(g.heading) * 2600, 0, g.z - Math.cos(g.heading) * 2600);
        pos.y = Math.max(0, this.world.terrain.heightAt(pos.x, pos.z)) + 700;
      }
    }
    const u = this.world.spawn(def, 0, pos, heading);
    u.camo = this.app.save.data.camo[def.id] ?? 0;
    return u;
  }

  start() { this.loop.start(); }

  // ------------------------------------------------------------------ control / hot-swap
  takeControl(u: Unit, initial = false) {
    if (this.fpv) this.endFpv(true);
    const prev = this.player;
    if (prev && prev !== u) {
      // the vehicle left behind goes back to being an ordinary AI unit
      prev.toughness = 1; prev.maxInbound = 0; prev.cmMul = 1; prev.launchGate = 0; prev.shield = 0;
      prev.isPlayer = false;
      prev.playerControlled = false;
      prev.ai = null;
      prev.controls.fire = [false, false, false];
      prev.controls.directStick = false;
      if (prev.alive) this.stats.swaps++;
    }
    this.player = u;
    u.isPlayer = true;
    // spawn protection: a few seconds before the enemy will launch at the new vehicle, and missiles already
    // homing on it lose their track (they were fired at an AI, not at a player who has not seen them yet)
    const assist = this.assist;
    u.shield = assist.shield;
    u.toughness = assist.toughness;
    u.maxInbound = assist.maxInbound;
    u.cmMul = assist.cmMul;
    for (let i = 0; i < this.world.missiles.count; i++) {
      const m = this.world.missiles.items[i];
      if (m.alive && m.target === u) { m.target = null; m.decoyed = true; }
    }
    const s = this.app.save.data.settings;
    u.callsign = `${s.callsign} ${s.hullNumber}`;
    u.hull = s.hullNumber;
    u.playerControlled = true;
    u.ai = null;
    this.world.player = u;
    if (!this.stats.vehiclesUsed.includes(u.def.id)) this.stats.vehiclesUsed.push(u.def.id);
    this.rig.reset(u);
    this.cruise = false;
    this.freeLook = false;
    this.deadTimer = 0;
    if (u.domain === 'naval') {
      // nearest telegraph detent to current speed
      const f = u.speed / u.def.maxSpeed;
      let best = 2;
      TELEGRAPH.forEach((t, i) => { if (Math.abs(t - f) < Math.abs(TELEGRAPH[best] - f)) best = i; });
      this.telegraph = initial ? 4 : best;
    }
    if (u.domain === 'air') this.jetThrottle = u.def.air?.heli ? 0 : Math.max(0.6, u.throttle);
    if (u.domain === 'ground') u.controls.throttle = 0;
    // flight mode
    u.controls.directStick = u.domain === 'air' && !u.def.air?.heli && this.app.save.data.settings.flightMode === 'ace';
    this.setSensor('day');
    this.rig.zoom = 0;
    this.rig.mode = 'chase';
    this.seekerTarget = null;
    audio.setEngine(engineFor(u));
    this.hud.build(u);
    if (!initial) {
      this.pushFeed(`Now commanding ${u.def.name}`, 'good');
      audio.voice(`${u.def.short} online`, 1);
      this.app.haptic('medium');
    }
  }

  /** Living strike-group units other than the current one. */
  swapTargets(): Unit[] {
    return (Object.values(this.group) as Unit[]).filter((u) => u && u.alive && u !== this.player);
  }

  swapTo(dom: Domain) {
    const u = this.group[dom];
    if (u && u.alive && u !== this.player) { this.takeControl(u); this.closeRespawn(); }
  }

  cycleSwap() {
    const opts = this.swapTargets();
    if (!opts.length) { this.app.toast('No other strike group units alive'); return; }
    const order: Domain[] = ['ground', 'air', 'naval'];
    const cur = this.player ? order.indexOf(this.player.domain) : -1;
    for (let k = 1; k <= 3; k++) {
      const d = order[(cur + k) % 3];
      const u = this.group[d];
      if (u && u.alive && u !== this.player) { this.takeControl(u); return; }
    }
  }

  canRespawn() {
    if (this.practice) return true;
    return !!this.director && this.director.tickets[0] > 0 && this.director.ended < 0;
  }

  /** Respawn a fresh vehicle for a domain from the reserve (consumes a ticket through the kill). */
  respawn(dom: Domain) {
    const id = this.setup.group[dom];
    if (!id) return;
    const def = VEHICLE_BY_ID[id];
    const old = this.group[dom];
    if (old && old.alive && old !== this.player) { this.takeControl(old); this.closeRespawn(); return; }
    const u = this.spawnGroupUnit(dom, def);
    if (!u) return;
    this.group[dom] = u;
    this.takeControl(u);
    this.closeRespawn();
  }

  private closeRespawn() { this.respawnOpen = false; this.hud.hideRespawn(); }

  // ------------------------------------------------------------------ range
  private setupRange() {
    const w = this.world;
    const g = w.map.spawns[0].ground!;
    const n = w.map.spawns[0].naval;
    const fx = Math.sin(g.heading), fz = Math.cos(g.heading);
    const lx = Math.cos(g.heading), lz = -Math.sin(g.heading);
    const grounds = ['t90m', 'leo2a8', 'pantsir', 'cv9040', 'm2a4', 'k2'];
    grounds.forEach((id, i) => {
      const dist = 400 + i * 300;
      const side = (i % 2 ? 1 : -1) * (60 + i * 25);
      const pos = new THREE.Vector3(g.x + fx * dist + lx * side, 0, g.z + fz * dist + lz * side);
      // slide sideways until the target is in clear view of the firing line
      const eyeY = w.terrain.heightAt(g.x, g.z) + 3.2;
      for (let k = 0; k < 24; k++) {
        const tx = g.x + fx * dist + lx * (side + k * 40 * (k % 2 ? 1 : -1)), tz = g.z + fz * dist + lz * (side + k * 40 * (k % 2 ? 1 : -1));
        const ty = w.terrain.heightAt(tx, tz);
        if (ty > 0.5 && w.terrain.los(g.x, eyeY - 0.8, g.z, tx, ty + 0.3, tz, 0, 10)) { pos.set(tx, 0, tz); break; }
      }
      this.rangeTargets.push({ def: VEHICLE_BY_ID[id], pos, heading: g.heading + Math.PI + (i % 3 - 1) * 0.7, unit: null, respawn: 0 });
    });
    if (n && w.map.hasSea) {
      ['type055', 'skjold', 'cb90'].forEach((id, i) => {
        const pos = new THREE.Vector3(n.x + Math.sin(n.heading) * (2500 + i * 1500), 0, n.z + Math.cos(n.heading) * (2500 + i * 1500) + (i - 1) * 300);
        this.rangeTargets.push({ def: VEHICLE_BY_ID[id], pos, heading: n.heading + Math.PI / 2, unit: null, respawn: 0 });
      });
    }
    ['su57', 'ah64e'].forEach((id, i) => {
      const pos = new THREE.Vector3(g.x + fx * 2500, 0, g.z + fz * 2500 + i * 600);
      pos.y = id === 'ah64e' ? w.terrain.surfaceAt(pos.x, pos.z) + 120 : 1800;
      this.rangeTargets.push({ def: VEHICLE_BY_ID[id], pos, heading: 0, unit: null, respawn: 0, orbit: i * 3 });
    });
    for (const t of this.rangeTargets) this.spawnRangeTarget(t);
  }

  private spawnRangeTarget(t: Game['rangeTargets'][number]) {
    const u = this.world.spawn(t.def, 1, t.pos.clone(), t.heading);
    u.playerControlled = true; // static/drone target: no AI
    u.camo = t.def.branch === 'naval' ? 4 : t.def.branch === 'air' ? 7 : 5;
    for (const w of u.weapons) w.ammo = 0;
    if (u.domain === 'air') { u.controls.throttle = 0.7; u.controls.collective = 0; }
    t.unit = u;
  }

  private stepRange(dt: number) {
    for (const t of this.rangeTargets) {
      const u = t.unit;
      if (u && u.alive) {
        if (u.domain === 'air') {
          t.orbit = (t.orbit ?? 0) + dt * (u.def.air?.heli ? 0.12 : 0.08);
          const R = u.def.air?.heli ? 300 : 1600;
          const tx = t.pos.x + Math.sin(t.orbit) * R, tz = t.pos.z + Math.cos(t.orbit) * R;
          u.controls.aim.set(tx - u.pos.x, (t.pos.y - u.pos.y) * 0.5, tz - u.pos.z).normalize();
          u.controls.throttle = u.def.air?.heli ? 0.5 : 0.7;
          u.controls.collective = clamp((t.pos.y - u.pos.y) * 0.05, -1, 1);
        }
        continue;
      }
      t.respawn += dt;
      if (t.respawn > 6) { t.respawn = 0; this.spawnRangeTarget(t); }
    }
  }

  // ------------------------------------------------------------------ events
  private bindEvents() {
    const b = this.world.bus;
    const near = (p: THREE.Vector3, r: number) => p.distanceToSquared(this.scene.camera.position) < r * r;
    this.unsub.push(
      b.on('shot', ({ unit, weapon, pos }) => {
        // opening fire ends spawn protection
        if (unit === this.player) unit.shield = 0;
        if (!near(pos, 6000)) return;
        audio.shot(weapon.sound, pos, unit.id, weapon.caliber);
        if (unit === this.player) {
          if (weapon.caliber >= 100) { this.shake = Math.max(this.shake, unit.domain === 'naval' ? 0.5 : 1); this.app.haptic('heavy'); }
          else if (weapon.caliber >= 25 && weapon.kind !== 'ciws') this.app.haptic('light');
        }
      }),
      b.on('missileLaunch', ({ m }) => {
        if (m.owner && m.owner === this.player) m.owner.shield = 0;
        if (near(m.pos, 6000)) audio.shot('missile', m.pos, m.owner?.id ?? 0, 0);
        if (m.owner === this.player && m.weapon.id !== 'excalibur') this.app.haptic('medium');
        if (this.player && m.target === this.player) { this.app.haptic('warning'); this.player.launchGate = this.assist.launchGap; }
      }),
      b.on('explosion', ({ pos, kg, water }) => {
        if (!near(pos, 8000)) return;
        audio.explosion(pos, kg, water);
        const d = pos.distanceTo(this.scene.camera.position);
        const s = Math.min(1.5, (kg * 8) / Math.max(30, d));
        this.shake = Math.max(this.shake, s);
      }),
      b.on('impact', ({ pos, kind, caliber }) => { if (near(pos, 2500)) audio.impact(pos, kind, caliber); }),
      b.on('incoming', ({ pos, eta }) => { if (near(pos, 1500)) audio.whistle(pos, eta); }),
      b.on('radio', ({ text, team, tone }) => { if (team !== 1) this.pushFeed(text, tone); }),
      b.on('report', (rep) => {
        if (rep.attacker === this.player && rep.unit.team !== this.player?.team) {
          this.hud.hitMarker(rep.result, rep.killed);
          this.hitcam.offer(rep, this.world.time);
        } else if (rep.unit === this.player) {
          if (rep.result === 'pen' || rep.result === 'blast' || rep.result === 'external') { this.app.haptic('heavy'); this.hud.damageFlash(); }
          if (rep.killed) this.hitcam.offer(rep, this.world.time, true);
          else if (rep.result === 'ricochet' || rep.result === 'nonpen') audio.voice(rep.result === 'ricochet' ? 'Ricochet' : 'Armor held', 3);
        }
      }),
      b.on('kill', ({ victim, killer, cause }) => this.onKill(victim, killer, cause)),
      b.on('intercept', ({ unit, team }) => {
        if (unit && unit === this.player) { this.stats.intercepts++; this.hud.flashText('INTERCEPT', '#4adede'); audio.voice('Splash', 3); }
        else if (team === 0 && unit && unit.domain === 'naval' && near(unit.pos, 6000)) audio.voice('Fleet intercept', 4);
      }),
      b.on('aps', ({ unit }) => {
        if (unit === this.player) { this.stats.apsSaves++; this.hud.flashText('APS INTERCEPT', '#b8f04a'); audio.voice('Active protection engaged', 2); this.app.haptic('medium'); }
      }),
      b.on('structure', ({ s, by, depotLost }) => {
        if (by && by === this.player && s.team !== by.team) {
          this.stats.structures++;
          if (s.kind === 'radar') { this.award(350, 160, 'Radar site destroyed'); this.hud.flashText('RADAR DESTROYED', '#ffb020'); }
          else { this.award(200, 90, depotLost ? 'Fuel depot destroyed' : 'Fuel tank destroyed'); this.hud.flashText(depotLost ? 'DEPOT DESTROYED' : 'FUEL TANK HIT', '#ffb020'); }
          this.app.haptic('success');
        }
        if (s.team === 0) audio.voice(s.kind === 'radar' ? 'Early warning radar is down' : depotLost ? 'Fuel depot lost' : 'Fuel depot under attack', 3);
      }),
      b.on('capture', ({ team }) => {
        if (team === 0) {
          const p = this.player;
          if (p && this.world.points.some((q) => q.owner === 0 && Math.hypot(p.pos.x - q.x, p.pos.z - q.z) < q.r * 1.2)) { this.stats.captures++; this.award(150, 80, 'Capture'); }
          audio.voice('Objective captured', 2);
        } else audio.voice('We lost an objective', 2);
      }),
    );
  }

  private award(credits: number, xp: number, why: string) {
    this.stats.credits += credits;
    this.stats.xp += xp;
    this.hud.reward(`+${credits} CR  +${xp} XP  ${why}`);
  }

  private onKill(victim: Unit, killer: Unit | null, cause: string) {
    const p = this.player;
    // a laser-guided airstrike the player called in counts as the player's kill (only the player calls them for blue)
    const strike = !!(p && killer && killer.scripted && killer.team === p.team && victim.team !== p.team && this.setup.mode !== 'spectate');
    if (strike) {
      this.stats.kills[victim.domain]++;
      this.stats.supportKills++;
      if (victim.domain === 'naval') this.stats.shipsSunk++;
      const base = Math.round(80 + victim.def.cost / 60);
      this.award(base, Math.round(base * 0.6), `${victim.def.short} destroyed · airstrike`);
      audio.voice('Good hits, target destroyed', 1.5);
      this.app.haptic('success');
    }
    if (killer && killer === p && victim.team !== p.team) {
      this.stats.kills[victim.domain]++;
      if (cause === 'Switchblade 600' || cause === 'M982 Excalibur 155mm') this.stats.supportKills++;
      if (victim.domain === 'naval') this.stats.shipsSunk++;
      if (victim.domain === 'air') this.stats.aircraftDowned++;
      const d = killer.pos.distanceTo(victim.pos);
      this.stats.longestKill = Math.max(this.stats.longestKill, d);
      if (victim.domain === 'air' && killer.domain === 'air' && d > 9000) this.stats.bvr = Math.max(this.stats.bvr, d);
      const base = Math.round(80 + victim.def.cost / 60);
      const cross = victim.domain !== killer.domain ? 1.25 : 1;
      this.award(Math.round(base * cross), Math.round(base * 0.6 * cross), `${victim.def.short} destroyed${cross > 1 ? ' · cross-domain' : ''}`);
      this.hud.killBanner(`${victim.def.name}`, `${(d / 1000).toFixed(2)} km · ${cause}`);
      const flagship = ['carrier', 'cruiser', 'destroyer', 'submarine', 'bomber'].includes(victim.def.cls);
      if (this.app.save.data.settings.cinematic && !this.killCam && !this.fpv && (flagship || d > 2000)) this.startKillCam(victim, flagship ? 'FLAGSHIP KILL' : 'LONG-RANGE KILL', `${victim.def.name} · ${(d / 1000).toFixed(2)} km · ${cause}`);
      audio.voice(victim.domain === 'air' ? 'Splash one' : victim.domain === 'naval' ? 'Target sunk' : 'Target destroyed', 1.5);
      this.app.haptic('success');
    } else if (victim === p) {
      this.stats.deaths++;
      this.pushFeed(`${victim.def.short} lost${killer ? ` to ${killer.def.short}` : ''} · ${cause}`, 'bad');
      audio.voice('We are hit, vehicle lost', 1);
      this.app.haptic('heavy');
      this.deadTimer = 0.0001;
    } else if (victim.team === 0 && (Object.values(this.group) as Unit[]).includes(victim)) {
      this.pushFeed(`Strike group ${victim.def.short} lost`, 'bad');
    }
    if (killer && victim.team !== killer.team && (victim.domain !== 'air' || near(victim.pos, this.scene.camera.position, 5000))) {
      this.hud.killFeed(killer, victim);
    }
  }

  private startKillCam(victim: Unit, title: string, sub: string) {
    const p = this.player;
    // open on the side the shot came from, then sweep round
    const a0 = p ? Math.atan2(p.pos.x - victim.pos.x, p.pos.z - victim.pos.z) : 0;
    this.killCam = { victim, t: 0, dur: 3.4, title, sub, a0 };
    this.rig.cut();
    audio.voice(title === 'FLAGSHIP KILL' ? 'Flagship destroyed' : 'Long range kill', 0);
  }

  /** Slow-motion orbit on a kill the viewer did not make (spectator showcase). */
  showcaseKill(victim: Unit) {
    const k = victim.killedBy ?? victim.lastDamagedBy;
    const d = k ? k.pos.distanceTo(victim.pos) : 0;
    this.startKillCam(victim, 'FLAGSHIP DOWN', `${victim.def.name}${k ? ` · by ${k.def.short}${d > 0 ? ` at ${(d / 1000).toFixed(1)} km` : ''}` : ''}`);
  }

  /** Skip the kill cam (any tap / fire). */
  endKillCam() {
    if (!this.killCam) return;
    this.killCam = null;
    this.loop.timeScale = this.paused ? 0 : 1;
    if (this.player) this.rig.reset(this.player);
    else this.rig.cut();
  }

  pushFeed(text: string, tone: FeedItem['tone']) {
    this.feed.push({ text, tone, t: this.world.time });
    if (this.feed.length > 6) this.feed.shift();
  }

  // ------------------------------------------------------------------ sensors / weapons helpers
  setSensor(m: SensorMode) {
    const p = this.player;
    if (m !== 'day' && p && !p.hasThermal()) { this.app.toast('Thermal sight damaged'); m = 'day'; }
    this.sensor = m;
    const gen = p?.def.thermal ?? 2;
    const tint = gen === 3 ? 0xe8f4ff : gen === 2 ? 0xd8f0d8 : 0xb8e8b0;
    this.scene.setSensor(m, tint);
  }
  cycleSensor() {
    const order: SensorMode[] = ['day', 'whot', 'bhot'];
    this.setSensor(order[(order.indexOf(this.sensor) + 1) % 3]);
  }

  /** Guided weapons in fire-priority order: selected tertiary, secondary, primary. */
  private guidedWeapons(): WeaponState[] {
    const p = this.player;
    if (!p) return [];
    const ter = p.weaponsInSlot('tertiary');
    const sel = ter.length ? ter[p.terSel % ter.length] : null;
    return [sel, ...p.weaponsInSlot('secondary'), ...p.weaponsInSlot('primary'), ...ter].filter((w, i, a): w is WeaponState => !!w && w.def.kind === 'missile' && w.ammo > 0 && a.indexOf(w) === i);
  }

  /**
   * LOCK: toggles off an existing lock; otherwise tries every guided weapon (in priority order) and
   * locks the best target any of them can engage, so one button works across domains.
   */
  toggleLock(target?: Trackable | null) {
    const p = this.player;
    if (!p) return;
    // smart LOCK: walk the enemy aircraft (crosshair cone first, then nearest), and unlock after the last one
    if (target === undefined) {
      const order = this.airLockOrder();
      const cur = p.lock instanceof Unit && p.lock.domain === 'air' ? p.lock : null;
      if (order.length && (cur || !p.lock)) {
        const next = nextInCycle(order, cur);
        if (next) { this.lockOn(next); return; }
      }
      if (p.lock) { p.lock = null; this.lockAcquire = 0; audio.beep(440, 0.06, 0.15); this.hud.refreshLabels(); return; }
    }
    const ws = this.guidedWeapons();
    if (!ws.length) { this.app.toast('No guided weapon available'); return; }
    let t: Trackable | null = null;
    let wpn: WeaponState | null = null;
    if (target) {
      const dom = target instanceof Missile ? 'missile' : (target as Unit).domain;
      wpn = ws.find((w) => dom === 'missile' ? w.def.targets.includes('air') && p.domain === 'naval' : w.def.targets.includes(dom as Domain)) ?? null;
      // an aircraft can always be tracked for the gun lead and the padlock camera, even with no missile for it
      if (!wpn && target instanceof Unit && target.domain === 'air') { this.lockOn(target); return; }
      if (!wpn) { this.app.toast('No weapon can engage that target'); return; }
      t = target;
    } else {
      for (const w of ws) {
        const spec = w.def.missile!;
        t = this.world.findLockTarget(p, w.def, p.controls.aim, Math.max(spec.lockCone, 8), spec.seeker === 'active' && p.domain === 'naval');
        if (t) { wpn = w; break; }
      }
    }
    if (!t || !wpn) { this.app.toast('No target in seeker cone'); audio.beep(220, 0.12, 0.15); return; }
    p.lock = t;
    p.lockTime = this.world.time;
    this.lockAcquire = LOCK_ACQUIRE_S;
    audio.beep(980, 0.04, 0.12);
    // point the matching tertiary selector at the weapon that locked
    const ter = p.weaponsInSlot('tertiary');
    const ti = ter.indexOf(wpn);
    if (ti >= 0) p.terSel = ti;
    this.hud.refreshLabels();
    this.app.toast(`${wpn.def.name} locking · fire ${wpn.mount.slot === 'primary' ? '1' : wpn.mount.slot === 'secondary' ? '2' : '3'}`);
  }

  /** Enemy aircraft the player can lock or track (seen, or on the team's radar picture), in LOCK order. */
  airLockOrder(): Unit[] {
    const p = this.player;
    if (!p) return [];
    const known = this.world.units.filter((u) => u.alive && u.team !== p.team && u.domain === 'air' && !u.scripted && (this.visible.has(u) || this.spotted.has(u)));
    return lockOrder(p.pos, this.rig.dir(_d).clone(), p.team, known, AIR_LOCK_RANGE);
  }

  /** Lock (or, with no missile that can reach it, track) an enemy aircraft; the tone sounds when the lock settles. */
  private lockOn(t: Unit) {
    const p = this.player!;
    p.lock = t;
    p.lockTime = this.world.time;
    this.lockAcquire = LOCK_ACQUIRE_S;
    audio.beep(980, 0.04, 0.12);
    const ws = this.guidedWeapons();
    const wpn = ws.find((w) => w.def.targets.includes('air'));
    if (wpn) {
      const ter = p.weaponsInSlot('tertiary');
      const ti = ter.indexOf(wpn);
      if (ti >= 0) p.terSel = ti;
    }
    const d = t.pos.distanceTo(p.pos);
    this.app.toast(`${wpn ? 'Locking' : 'Tracking'} ${t.def.short}${t.callsign ? ` ${t.callsign}` : ''} · ${(d / 1000).toFixed(1)} km`, 1200);
    this.hud.refreshLabels();
  }

  /** Confirm a lock once the seeker has settled: chirp, voice, haptic, and the HUD bracket snaps shut. */
  private stepLock(dt: number) {
    const p = this.player;
    if (!p || !p.lock) { this.lockAcquire = 0; return; }
    if (this.lockAcquire <= 0) return;
    this.lockAcquire -= dt;
    if (this.lockAcquire <= 0) {
      this.lockFlash = 0.6;
      audio.beep(1320, 0.05, 0.2);
      audio.beep(1760, 0.08, 0.2);
      this.app.haptic('light');
      if (!(p.lock instanceof Missile)) audio.voice('Locked', 2);
    }
  }

  /**
   * Auto countermeasures (setting, on by default): flares, chaff or a decoy go out by themselves when an enemy
   * missile homing on you is about three seconds out.
   */
  private autoCountermeasure(p: Unit) {
    if (!p.alive || p.cm <= 0 || p.cmCooldown > 0 || !this.app.save.data.settings.autoCm) return;
    const ms = this.world.missiles;
    for (let i = 0; i < ms.count; i++) {
      const m = ms.items[i];
      if (!m.alive || m.target !== p || m.decoyed) continue;
      const d = m.pos.distanceTo(p.pos);
      const closing = Math.max(150, m.vel.length());
      if (d / closing < 3) { p.controls.countermeasure = true; return; }
    }
  }

  togglePadlock() {
    this.padlock = !this.padlock;
    this.app.toast(this.padlock ? 'Padlock on · camera follows your locked aircraft' : 'Padlock off', 1200);
    audio.beep(this.padlock ? 1100 : 600, 0.05, 0.12);
    this.hud.refreshLabels();
  }

  /** The selected (else first) loaded missile that can engage aircraft, for the HUD seeker ring. Allocation-free. */
  airMissile(): WeaponState | null {
    const p = this.player;
    if (!p) return null;
    const ter = p.weaponsInSlot('tertiary');
    const sel = ter.length ? ter[p.terSel % ter.length] : null;
    if (sel && sel.def.kind === 'missile' && sel.ammo > 0 && sel.def.targets.includes('air')) return sel;
    for (const w of p.weapons) if (w.def.kind === 'missile' && w.ammo > 0 && w.def.targets.includes('air')) return w;
    return null;
  }

  /** The guided weapon a lock would be used for (first in priority order). */
  lockWeapon(): WeaponState | null { return this.guidedWeapons()[0] ?? null; }

  cycleShell() {
    const p = this.player;
    if (!p) return;
    const w = p.weaponsInSlot('primary')[0];
    if (!w?.def.shells || w.def.shells.length < 2) return;
    w.shellIdx = (w.shellIdx + 1) % w.def.shells.length;
    // switching ammo requires a reload
    w.cooldown = Math.max(w.cooldown, w.def.reload * p.reloadMul());
    this.app.toast(`Loading ${SHELLS[w.def.shells[w.shellIdx]].name}`);
  }

  cycleTertiary() {
    const p = this.player;
    if (!p) return;
    const ter = p.weaponsInSlot('tertiary');
    if (ter.length < 2) return;
    p.terSel = (p.terSel + 1) % ter.length;
    p.lock = null;
    this.app.toast(ter[p.terSel].def.name);
    this.hud.refreshLabels();
  }

  toggleZoom() {
    const p = this.player;
    if (!p) return;
    const max = p.domain === 'air' ? (p.def.air?.heli ? 2 : 1) : 2;
    this.rig.zoom = (this.rig.zoom + 1) % (max + 1);
    this.rig.mode = this.rig.zoom > 0 && (p.domain !== 'air' || p.def.air?.heli) ? 'scope' : 'chase';
    this.input.gyroActive = this.rig.zoom > 0;
    this.app.haptic('light');
  }

  // ------------------------------------------------------------------ per-frame input → controls
  private applyInput(dt: number) {
    const inp = this.input;
    inp.poll(dt);
    const p = this.player;
    if (inp.wasPressed('pause')) this.togglePause();
    if (inp.wasPressed('map')) this.hud.toggleMap();
    if (inp.wasPressed('wheel')) this.hud.openWheel();
    if (this.spectator && !this.paused) {
      if (this.killCam && (inp.wasPressed('fire') || inp.wasPressed('fire2'))) this.endKillCam();
      this.spectator.input(inp, dt);
      inp.endFrame();
      return;
    }
    if (this.paused || !p) { inp.endFrame(); return; }
    if (!p.alive) {
      if (inp.wasPressed('swap')) this.cycleSwap();
      this.rig.addAim(inp.aimYaw, inp.aimPitch, null);
      inp.endFrame();
      return;
    }
    // tactical call-ins and electronic warfare (keyboard shortcuts; touch goes through the command wheel / ECM button)
    for (const id of ['fpv', 'awacs', 'barrage', 'strike'] as CallInId[]) if (inp.wasPressed(`call-${id}`)) this.callIn(id);
    if (inp.wasPressed('ecm')) this.toggleEcm();
    if (this.fpv) { this.fpvInput(dt); inp.endFrame(); return; }
    // a trigger press skips the kill cam (the press itself is swallowed so it does not waste a round)
    if (this.killCam) {
      if (inp.wasPressed('fire') || inp.wasPressed('fire2') || inp.wasPressed('fire3')) this.endKillCam();
      p.controls.fire[0] = p.controls.fire[1] = p.controls.fire[2] = false;
      inp.endFrame();
      return;
    }
    const c = p.controls;
    const mv = inp.move();
    const s = this.app.save.data.settings;
    // aim (with touch aim assist: friction + gentle magnetism near a visible target)
    let dy = inp.aimYaw, dp = inp.aimPitch;
    const dragging = !!(dy || dp);
    const firing = inp.isHeld('fire') || inp.isHeld('fire2') || inp.isHeld('fire3');
    if (dragging) this.lastDrag = this.world.time;
    // hands-off magnetism only for the aircraft you locked, and not straight after you looked away
    const holdOnLock = !!this.gunSol.target && this.gunSol.target === p.lock && this.world.time - this.lastDrag > 1;
    if (s.aimAssist && inp.touchMode && (dragging || firing || holdOnLock)) {
      // magnetism toward the ballistic lead point: while dragging (with friction), while firing, and while the
      // sight is held near the locked aircraft
      const a = this.assistTarget();
      // a drag that is opening the angle on the target is the player looking away: no friction and no pull
      const ang = a ? Math.acos(clamp(a.dot(this.rig.dir(_d)), -1, 1)) : 0;
      const leaving = !!a && dragging && this.assistLast === this.assistUnit && ang > this.assistAng + 1e-4;
      this.assistLast = this.assistUnit;
      this.assistAng = ang;
      if (a && !leaving) {
        if (dragging) { dy *= 0.6; dp *= 0.6; }
        const k = Math.min(1, dt * (dragging ? 2.5 : 1.8));
        const ty = Math.atan2(a.x, a.z), tp = Math.asin(clamp(a.y, -1, 1));
        this.rig.yaw = wrapAngle(this.rig.yaw + wrapAngle(ty - this.rig.yaw) * k);
        this.rig.pitch += (tp - this.rig.pitch) * k;
      }
    }
    // padlock: ease the view toward the locked aircraft whenever the player is not looking around; inside gun range
    // it holds the lead point instead, so the sight sits where the burst has to go
    const pl = p.lock;
    if (this.padlock && !dragging && pl instanceof Unit && pl.alive && pl.domain === 'air') {
      // feed-forward: aim ahead by the target's motion over the easing time constant, so a crossing jet is held
      // on the point instead of trailed by the follow lag
      _v.copy(this.gunSol.target === pl ? this.gunSol.lead : pl.pos).addScaledVector(pl.vel, 1 / PADLOCK_RATE);
      _v.sub(this.scene.camera.position).normalize();
      const ty = Math.atan2(_v.x, _v.z), tp = Math.asin(clamp(_v.y, -1, 1));
      const k = Math.min(1, dt * PADLOCK_RATE);
      this.rig.yaw = wrapAngle(this.rig.yaw + wrapAngle(ty - this.rig.yaw) * k);
      this.rig.pitch += (tp - this.rig.pitch) * k;
    }
    if (p.domain === 'air' && !p.def.air?.heli && c.directStick && !this.freeLook) {
      // ace: right side looks around; stick flies
      this.rig.addAim(dy, dp, p);
    } else this.rig.addAim(dy, dp, p);

    if (inp.wasPressed('zoom') || inp.wheel) this.toggleZoom();
    if (inp.wasPressed('sensor')) this.cycleSensor();
    if (inp.wasPressed('lock')) this.toggleLock();
    if (inp.wasPressed('padlock')) this.togglePadlock();
    this.stepLock(dt);
    this.updateGunSolution();
    if (inp.wasPressed('shell')) this.cycleShell();
    if (inp.wasPressed('cycle')) this.cycleTertiary();
    if (inp.wasPressed('swap')) this.cycleSwap();
    if (inp.wasPressed('camera')) this.cycleCamera();
    if (inp.wasPressed('cm')) c.countermeasure = true;
    if (inp.wasPressed('smoke')) c.smoke = true;
    if (inp.wasPressed('repair')) { c.repair = !c.repair; this.app.toast(c.repair ? (p.domain === 'naval' ? 'Damage control teams deployed' : 'Repairing: stay stopped') : 'Repair cancelled'); }
    // tap-to-lock on markers
    for (const t of inp.taps) {
      if (this.hud.handleMapTap(t.x, t.y)) break;
      const hit = this.hud.markerAt(t.x, t.y);
      if (hit) this.toggleLock(hit);
    }
    c.fire[0] = inp.isHeld('fire');
    c.fire[1] = inp.isHeld('fire2');
    c.fire[2] = inp.isHeld('fire3');

    const cam = this.rig.dir(_d);
    switch (p.domain) {
      case 'ground': {
        if (inp.swipeUp) { this.cruise = true; this.app.toast('Cruise lock'); }
        if (this.cruise && mv.y < -0.3) this.cruise = false;
        c.throttle = this.cruise ? Math.max(1, mv.y) : mv.y;
        c.steer = mv.x;
        this.aimWithBallistics(p);
        break;
      }
      case 'naval': {
        // flick the stick up/down to step the engine telegraph
        if (mv.y > 0.8 && this.flickY <= 0.8) this.setTelegraph(this.telegraph + 1);
        if (mv.y < -0.8 && this.flickY >= -0.8) this.setTelegraph(this.telegraph - 1);
        this.flickY = mv.y;
        c.throttle = TELEGRAPH[this.telegraph];
        c.steer = mv.x;
        // submarine: DIVE deepens the commanded depth, SURF raises it
        c.collective = p.def.cls === 'submarine' ? (inp.isHeld('dive') ? 1 : 0) - (inp.isHeld('surface') ? 1 : 0) : 0;
        this.aimWithBallistics(p);
        break;
      }
      case 'air': {
        if (p.def.air?.heli) {
          c.throttle = mv.y;
          c.strafe = mv.x;
          c.steer = 0;
          c.collective = (inp.isHeld('up') || inp.isHeld('boost') ? 1 : 0) - (inp.isHeld('down') ? 1 : 0);
          this.aimWithBallistics(p);
        } else {
          if (c.directStick) {
            c.stick.pitch = mv.y;
            c.stick.roll = mv.x;
            c.stick.yaw = 0;
            c.aim.set(0, 0, 1).applyQuaternion(p.quat);
          } else {
            c.aim.copy(cam);
            // stick x adds roll-to-turn by nudging the aim; stick y trims throttle
            if (Math.abs(mv.x) > 0.1) { this.rig.yaw = wrapAngle(this.rig.yaw - mv.x * dt * 0.9); }
            this.jetThrottle = clamp(this.jetThrottle + mv.y * dt * 0.6, 0, 1);
          }
          c.throttle = this.jetThrottle;
          c.afterburner = inp.isHeld('boost') || this.jetThrottle >= 0.995 && this.hud.abDetent;
        }
        break;
      }
    }
    inp.endFrame();
  }

  /** Flying the Switchblade: drag (or the stick) steers the nose camera, any FIRE button detonates. */
  private fpvInput(dt: number) {
    const inp = this.input;
    const p = this.player!;
    const m = this.fpv!;
    this.rig.addAim(inp.aimYaw, inp.aimPitch, null);
    const mv = inp.move();
    if (Math.abs(mv.x) > 0.1) this.rig.yaw = wrapAngle(this.rig.yaw - mv.x * dt * 1.4);
    if (Math.abs(mv.y) > 0.1) this.rig.pitch = clamp(this.rig.pitch + mv.y * dt * 1.0, -1.35, 1.2);
    const c = p.controls;
    c.throttle = 0;
    c.steer = 0;
    c.fire[0] = c.fire[1] = c.fire[2] = false;
    if (inp.wasPressed('fire') || inp.wasPressed('fire2') || inp.wasPressed('fire3')) this.world.support.detonateFpv(m);
    if (inp.wasPressed('swap') || inp.wasPressed('camera')) this.endFpv(true);
    for (const t of inp.taps) if (this.hud.handleMapTap(t.x, t.y)) break;
  }

  /** Leave the drone's camera (optionally blowing it up) and hand the view back to the vehicle. */
  endFpv(detonate: boolean) {
    const m = this.fpv;
    if (!m) return;
    if (detonate && m.alive) this.world.support.detonateFpv(m);
    this.fpv = null;
    this.fpvLost = 0.9;
    if (this.player) audio.setEngine(engineFor(this.player));
    const p = this.player;
    if (p) {
      this.rig.reset(p);
      this.rig.yaw = this.fpvSaved.yaw;
      this.rig.pitch = this.fpvSaved.pitch;
    }
    this.hud.refreshLabels();
  }

  /**
   * Spend Tactical Score on a support call-in. FPV launches at once, AWACS sweeps at once, the barrage asks for a
   * map tap, and the airstrike takes the target (or ground spot) under the crosshair as the laser designation.
   */
  callIn(id: CallInId) {
    const p = this.player;
    const sup = this.world.support;
    const def = CALL_IN_BY_ID[id];
    if (!p || !p.alive || this.ended) return;
    if (!sup.ready(0, id)) { this.app.toast(`${def.name} ready in ${Math.ceil(sup.cooldownLeft(0, id))} s`); return; }
    if (!sup.affordable(0, id)) { this.app.toast(`${def.name} needs ${def.cost} TS · you have ${Math.floor(sup.score[0])}`); audio.beep(220, 0.12, 0.15); return; }
    switch (id) {
      case 'fpv': {
        if (p.domain === 'air') { this.app.toast('Launch the Switchblade from a tank or a boat'); return; }
        if (this.fpv) return;
        const m = sup.launchFpv(p);
        if (!m) { this.app.toast('Launcher busy'); return; }
        this.fpvSaved = { yaw: this.rig.yaw, pitch: this.rig.pitch };
        this.fpv = m;
        audio.setEngine('fpv');
        this.fpvLost = 0;
        this.rig.zoom = 0;
        this.rig.pitch = 0.18;
        audio.voice('Switchblade away', 1);
        this.app.haptic('medium');
        break;
      }
      case 'awacs':
        if (sup.awacs(0)) { this.teamSpotTimer = 0; audio.voice('AWACS on station', 1); this.hud.flashText('AWACS SWEEP', '#4fb3ff'); }
        break;
      case 'barrage':
        this.hud.openMapTarget('barrage');
        this.app.toast('Tap the map to place the 155 mm barrage');
        break;
      case 'strike': {
        const d = this.designate();
        if (!d) { this.app.toast('Put the crosshair on a target or on open ground within 8 km'); audio.beep(220, 0.12, 0.15); return; }
        if (sup.strike(p, d.unit, d.point)) {
          audio.voice('Strike inbound, keep the laser on', 1);
          this.hud.flashText(d.unit ? `LASING ${d.unit.def.short.toUpperCase()}` : 'LASING SPOT', '#ffb020');
        }
        break;
      }
    }
    this.hud.refreshLabels();
  }

  /** Barrage placed from the tactical map. */
  placeBarrage(x: number, z: number): boolean {
    const p = this.player;
    if (!p || !p.alive) return false;
    const ok = this.world.support.barrage(p, x, z);
    if (ok) { audio.voice('Shot, over', 1); this.app.haptic('medium'); }
    else this.app.toast('Barrage not available');
    return ok;
  }

  /** Laser designation for an airstrike: the locked or crosshair target, else the ground under the crosshair. */
  designate(): { unit: Unit | null; point: THREE.Vector3 } | null {
    const p = this.player;
    if (!p) return null;
    const w = this.world;
    const lk = p.lock;
    if (lk && !(lk instanceof Missile) && lk.alive && (lk as Unit).team !== p.team && (lk as Unit).domain !== 'air') return { unit: lk as Unit, point: lk.pos.clone() };
    const ap = this.rig.aimPoint;
    if (this.rig.aimDist >= 4999 || ap.distanceTo(p.pos) > 8000) return null;
    let best: Unit | null = null, bd = Infinity;
    for (const u of w.units) {
      if (!u.alive || u.team === p.team || u.domain === 'air') continue;
      const d = u.pos.distanceTo(ap);
      if (d < Math.max(u.def.dims[0], u.def.dims[2]) * 0.6 + 10 && d < bd) { bd = d; best = u; }
    }
    return { unit: best, point: best ? best.pos.clone() : ap.clone() };
  }

  toggleEcm() {
    const p = this.player;
    if (!p || !p.alive) return;
    if (!(p.def.ecm ?? 0)) { this.app.toast('No jammer fitted'); return; }
    p.ecmOn = !p.ecmOn;
    this.app.toast(p.ecmOn ? 'ECM ON · enemy radar locks degraded · you are radiating' : 'ECM OFF');
    audio.beep(p.ecmOn ? 1100 : 600, 0.06, 0.15);
    this.hud.refreshLabels();
  }

  setTelegraph(i: number) {
    this.telegraph = clamp(i, 0, TELEGRAPH.length - 1);
    this.app.haptic('light');
    audio.beep(880, 0.04, 0.12, 'triangle');
    this.hud.syncTelegraph();
    this.app.toast(TELEGRAPH_LABELS[this.telegraph], 900);
  }

  /** Point the gun so its round lands on the camera's aim point (laser rangefinder + ballistic computer). */
  private aimWithBallistics(p: Unit) {
    const w = p.weaponsInSlot('primary')[0];
    const target = this.rig.aimPoint;
    this.world.muzzle(p, w ?? p.weapons[0], _m, _w);
    const shell = w && w.def.kind !== 'missile' ? p.currentShell(w) : null;
    const sol = this.gunSol;
    p.controls.aim.subVectors(target, _m).normalize();
    if (shell && sol.on && sol.target) {
      // in solution: soft convergence, the gun takes the computed intercept (drop included) as long as it stays
      // within a few degrees of the sight, so the burst meets the aircraft without the gun aiming itself
      leadSolution(_m, sol.target.pos, sol.target.vel, shell.speed, shell.drag, true, _w);
      _w.sub(_m).normalize();
      if (_w.dot(p.controls.aim) > CONVERGE_COS) p.controls.aim.copy(_w);
    } else if (shell && this.rig.aimDist < 4990) {
      // ranged on terrain or a target: elevate for drop. On open sky there is no range to elevate for (a 5 km
      // "sky" range would stand a flak gun on its end), so the gun follows the sight line.
      leadSolution(_m, target, _v.set(0, 0, 0), shell.speed, shell.drag, true, _w);
      p.controls.aim.subVectors(_w, _m).normalize();
    }
    if (!Number.isFinite(p.controls.aim.x)) this.rig.dir(p.controls.aim);
  }


  /** The primary gun's current round, used to lead moving targets (null for missile-only mounts). */
  private gunShell() {
    const p = this.player!;
    const w = p.weaponsInSlot('primary')[0];
    const sh = w && w.def.kind !== 'missile' ? p.currentShell(w) : null;
    return sh ? { speed: sh.speed, drag: sh.drag } : null;
  }

  /** Aim-assist pull: the direction to the ballistic intercept point of the best target in the assist cone. */
  private assistTarget(): THREE.Vector3 | null {
    const p = this.player!;
    const dir = this.rig.dir(_d);
    const cam = this.scene.camera.position;
    const t = pickAssist(cam, dir, !!this.rig.zoom, p.team, this.visible, this.gunShell(), this._assist);
    this.assistUnit = t as Unit | null;
    return t ? this._assist : null;
  }
  private _assist = new THREE.Vector3();
  /** The assist's current target and the previous frame's one with its angle off the sight (rad). */
  private assistUnit: Unit | null = null;
  private assistLast: Unit | null = null;
  private assistAng = 0;
  /** world time of the last aim drag */
  private lastDrag = -10;

  /**
   * Gun solution on an aircraft: the locked one, or the nearest enemy aircraft within 2.5 km of the sight. The lead
   * point is where it will be when the round arrives; "on" when the sight covers it.
   */
  private updateGunSolution() {
    const g = this.gunSol;
    g.target = null; g.on = false;
    const p = this.player;
    const shell = p && p.alive ? this.gunShell() : null;
    if (!p || !shell) return;
    const cam = this.scene.camera.position;
    const dir = this.rig.dir(_d);
    let t: Unit | null = p.lock instanceof Unit && p.lock.alive && p.lock.domain === 'air' && p.lock.pos.distanceTo(p.pos) < 4000 ? p.lock : null;
    if (!t) {
      let best = Math.cos(12 * Math.PI / 180);
      for (const u of this.visible) {
        if (!u.alive || u.team === p.team || u.domain !== 'air') continue;
        _v.subVectors(u.pos, cam);
        const d = _v.length();
        if (d > 2500) continue;
        const c = _v.dot(dir) / d;
        if (c > best) { best = c; t = u; }
      }
    }
    if (!t) return;
    g.target = t;
    g.tof = interceptPoint(cam, t, shell, g.lead);
    g.on = inSolution(cam, dir, g.lead, t);
  }

  cycleCamera() {
    const modes = ['chase', 'orbit'] as const;
    this.rig.mode = this.rig.mode === 'chase' || this.rig.mode === 'scope' ? 'orbit' : 'chase';
    this.rig.zoom = 0;
    void modes;
  }

  togglePause(force?: boolean) {
    this.paused = force ?? !this.paused;
    this.loop.timeScale = this.paused ? 0 : 1;
    if (this.paused) this.hud.showPause(); else this.hud.hidePause();
  }

  // ------------------------------------------------------------------ fixed step
  private step(dt: number) {
    if (this.ended) return;
    const w = this.world;
    const p = this.player;
    if (p) { w.focus.copy(p.pos); if (p.shield > 0) p.shield = Math.max(0, p.shield - dt); this.autoCountermeasure(p); }
    else if (this.spectator) w.focus.copy(this.scene.camera.position);
    w.step(dt, this.ai.step);
    this.director?.step(dt);
    if (this.practice) this.stepRange(dt);
    this.bootcamp?.step(dt);
    this.mission?.step();
    // player threat warnings + voice
    if (p && p.alive) {
      const r = p.rwr;
      const lvl = r.launch > 0 ? 3 : r.lock > 0 ? 2 : r.search > 0 ? 1 : 0;
      if (lvl !== this.lastRwr) {
        audio.warn(lvl === 3 ? 'launch' : lvl === 2 ? 'lock' : lvl === 1 && p.domain === 'air' ? 'search' : null);
        if (lvl === 3) { audio.voice(p.domain === 'naval' ? 'Vampire, vampire' : 'Missile launch', 2.5); this.app.haptic('warning'); }
        else if (lvl === 2 && this.lastRwr < 2 && p.domain !== 'ground') { audio.voice('Radar lock', 3); this.app.haptic('light'); }
        this.lastRwr = lvl;
      }
      if (p.domain === 'air' && !p.def.air?.heli && p.stalled) audio.voice('Stall', 4);
      // laser warning receiver: voice + haptic on a new warning, thermal smoke if auto-smoke is on
      if (r.laser > 0 && !this.lwrLatch) {
        this.lwrLatch = true;
        audio.voice('Laser warning', 2);
        this.app.haptic('warning');
        if (p.domain === 'ground' && this.app.save.data.settings.autoSmoke && p.smokeCharges > 0 && p.smokeCooldown <= 0) {
          p.controls.smoke = true;
          this.pushFeed('LWR: thermal smoke deployed', 'info');
        }
      } else if (r.laser <= 0) this.lwrLatch = false;
      if (p.fire > 0 && p.fire < dt * 1.5) audio.voice('Fire on board', 3);
      this.callouts(p);
    }
    this.battleCallouts();
    if (p && !p.alive) {
      this.deadTimer += dt;
      if (this.deadTimer > 2.5 && !this.respawnOpen && !this.ended) {
        this.respawnOpen = true;
        this.hud.showRespawn();
      }
    }
    this.checkEnd();
  }

  /** Crew callouts about the player's own vehicle: terrain, torpedoes, ammunition, damage. */
  private callouts(p: Unit) {
    const L = this.latch, w = this.world;
    // ground proximity for fixed-wing: sinking fast and low
    if (p.domain === 'air' && !p.def.air?.heli) {
      const agl = p.pos.y - w.terrain.surfaceAt(p.pos.x, p.pos.z);
      if (!L.pullUp && agl < 150 && p.vel.y < -25) { L.pullUp = true; audio.voice('Pull up, pull up', 1.5); this.app.haptic('warning'); this.hud.flashText('PULL UP', '#ff3b4e'); }
      else if (L.pullUp && (agl > 250 || p.vel.y > 0)) L.pullUp = false;
    }
    // torpedoes homing on our ship or submarine
    if (p.domain === 'naval') {
      let n = 0;
      const ms = w.missiles;
      for (let i = 0; i < ms.count; i++) { const m = ms.items[i]; if (m.alive && m.spec.torpedo && m.target === p) n++; }
      if (n > L.torps) { audio.voice('Torpedo in the water', 2); this.app.haptic('heavy'); this.hud.flashText('TORPEDO', '#ff3b4e'); }
      L.torps = n;
    }
    // a hull breach letting water in
    if (p.domain === 'naval') {
      if (!L.flooding && p.flooding > 0.05) { L.flooding = true; audio.voice('Flooding, damage control', 2); this.app.haptic('heavy'); this.hud.flashText('FLOODING', '#4fb3ff'); }
      else if (L.flooding && p.flooding <= 0.01) L.flooding = false;
    }
    // every weapon dry
    const dry = p.weapons.length > 0 && p.weapons.every((x) => x.ammo <= 0);
    if (dry && !L.winchester) { L.winchester = true; audio.voice('Winchester, out of ammunition', 2); this.app.haptic('warning'); }
    else if (!dry) L.winchester = false;
    // heavy damage, once per vehicle
    if (p.hp < p.def.hp * 0.3 && L.heavyDmg !== p.id) { L.heavyDmg = p.id; audio.voice('Heavy damage, consider a swap', 3); this.app.haptic('heavy'); }
  }

  /** Battle-level callouts: weather fronts, sonic booms and how the ticket war is going. */
  private battleCallouts() {
    const L = this.latch, w = this.world;
    // jets going supersonic crack the sound barrier: in the cockpit, or as a boom rolling past from outside
    const cam = this.scene.camera.position;
    for (const u of w.units) {
      if (u.domain !== 'air' || u.def.air?.heli || !u.alive) { L.supersonic.delete(u.id); continue; }
      const fast = u.vel.length() > 343;
      if (fast && !L.supersonic.has(u.id)) {
        L.supersonic.add(u.id);
        if (u === this.player) { audio.sonicBoom(null); this.app.haptic('medium'); }
        else if (u.pos.distanceToSquared(cam) < 4000 * 4000) audio.sonicBoom(u.pos);
      } else if (!fast && u.vel.length() < 320) L.supersonic.delete(u.id);
    }
    const wx = w.weather.state;
    if (wx !== L.weather) {
      if (w.time > 2 && this.setup.mode !== 'range') audio.voice(wx === 'clear' ? 'Weather clearing' : 'Weather front moving in, visibility dropping', 4);
      L.weather = wx;
    }
    const d = this.director;
    if (!d || this.setup.mode === 'spectate') return;
    if (!this.ticketStart[0]) this.ticketStart = [d.tickets[0], d.tickets[1]];
    if (!L.blueLow && d.tickets[0] < this.ticketStart[0] * 0.2) { L.blueLow = true; audio.voice('Reinforcements running low', 3); this.app.haptic('warning'); }
    if (!L.redLow && d.tickets[1] < this.ticketStart[1] * 0.2) { L.redLow = true; audio.voice('Enemy forces are breaking', 3); this.app.haptic('success'); }
  }

  /** The three closest other vehicles you could hear from the camera, nearest first. */
  private nearbyEngines() {
    const cam = this.scene.camera.position, p = this.player;
    const list = this.nearList;
    list.length = 0;
    if (!this.paused && !(p && p.alive && p.depth > 8)) {
      for (const u of this.world.units) {
        if (!u.alive || u === p) continue;
        const reach = u.domain === 'air' ? (u.def.air?.heli ? 900 : 1800) : u.domain === 'naval' ? (u.def.cls === 'submarine' ? 60 : 700) : 350;
        const d2 = u.pos.distanceToSquared(cam);
        if (d2 > reach * reach) continue;
        const thr = u.domain === 'air' ? (u.def.air?.heli ? 0.6 : u.throttle) : Math.min(1, Math.abs(u.speed) / Math.max(1, u.def.maxSpeed));
        list.push({ id: u.id, kind: engineFor(u), pos: u.pos, throttle: thr, speed: Math.abs(u.speed), d2 });
      }
      list.sort((a, b) => a.d2 - b.d2);
    }
    audio.nearEngines(list);
  }
  private nearList: { id: number; kind: EngineKind; pos: THREE.Vector3; throttle: number; speed: number; d2: number }[] = [];

  private checkEnd() {
    if (this.ended) return;
    if (!this.stats.storm && this.world.weather.state !== 'clear') this.stats.storm = true;
    let outcome: BattleResult['outcome'] | null = null;
    if (this.mission) {
      if (this.mission.result === 'won') outcome = 'victory';
      else if (this.mission.result === 'lost') outcome = 'defeat';
    }
    if (!outcome && this.director && this.director.ended >= 0) {
      outcome = this.director.ended === 0 ? (this.mission ? 'defeat' : 'victory') : this.director.ended === 1 ? 'defeat' : 'draw';
      if (this.mission && this.director.ended === 0) outcome = this.mission.result === 'won' ? 'victory' : 'defeat';
    }
    if (!outcome && this.setup.timeLimit > 0 && this.world.time > this.setup.timeLimit && this.mission) outcome = 'defeat';
    // no vehicles left at all and no tickets
    if (!outcome && this.director && this.player && !this.player.alive && this.deadTimer > 4 && this.swapTargets().length === 0 && this.director.tickets[0] <= 0) outcome = 'defeat';
    if (outcome) this.finish(outcome);
  }

  finish(outcome: BattleResult['outcome']) {
    if (this.ended) return;
    this.ended = true;
    const st = this.stats;
    st.outcome = outcome;
    st.time = this.world.time;
    if (this.mission) {
      st.stars = this.mission.stars();
      st.objectives = this.mission.states.map((s) => ({ label: s.def.label, done: s.done, optional: !!s.def.optional }));
      if (outcome === 'victory') { st.credits += this.mission.def.reward.credits; st.xp += this.mission.def.reward.xp; }
    } else if (outcome === 'victory') { st.credits += 1200; st.xp += 600; }
    else if (outcome === 'draw') { st.credits += 500; st.xp += 250; }
    if (this.setup.mode === 'range') { st.credits = 0; st.xp = Math.round(st.xp * 0.2); }
    if (this.setup.mode === 'spectate') { st.credits = 0; st.xp = 0; }
    if (this.setup.mode === 'bootcamp') {
      const first = !this.app.save.data.tutorialDone;
      st.credits = outcome === 'victory' && first ? 1500 : 0;
      st.xp = outcome === 'victory' ? (first ? 500 : 50) : 0;
    }
    audio.voice(outcome === 'victory' ? 'Victory' : outcome === 'defeat' ? 'Defeat' : 'Battle over', 0);
    this.hud.showEnd(outcome);
    setTimeout(() => this.app.onBattleEnd(st), outcome === 'quit' ? 0 : 2600);
  }

  // ------------------------------------------------------------------ render frame
  private frame(alpha: number, dt: number) {
    this.applyInput(dt);
    const p = this.player;
    const w = this.world;
    const real = this.paused ? 0 : dt;
    // visibility (5 Hz player LOS, 1 Hz team spotting)
    this.spotTimer -= real;
    if (p && this.spotTimer <= 0) {
      this.spotTimer = 0.2;
      this.visible.clear();
      for (const u of w.units) {
        if (!u.alive || u === p) continue;
        if (u.team === p.team) { if (u.pos.distanceToSquared(p.pos) < 6000 * 6000) this.visible.add(u); continue; }
        if (p.alive && w.canSee(p, u)) this.visible.add(u);
        // the drone's camera sees what is in front of it
        else if (this.fpv && u.pos.distanceToSquared(this.fpv.pos) < 2000 * 2000 && w.terrain.los(this.fpv.pos.x, this.fpv.pos.y, this.fpv.pos.z, u.pos.x, u.pos.y + 1.5, u.pos.z)) this.visible.add(u);
      }
    }
    this.teamSpotTimer -= real;
    if (this.teamSpotTimer <= 0) {
      this.teamSpotTimer = 1;
      this.spotted.clear();
      const allies = w.units.filter((u) => u.alive && u.team === 0);
      const awacs = w.awacsActive(0);
      for (const e of w.units) {
        if (!e.alive || e.team === 0) continue;
        if (awacs || this.spectator || w.radarSees(0, e)) { this.spotted.add(e); continue; }
        for (const a of allies) { if (a.pos.distanceToSquared(e.pos) < 4500 * 4500 && w.canSee(a, e)) { this.spotted.add(e); break; } }
      }
    }
    // seeker tone for IR/radar weapons when a target sits in the cone
    this.seekerTimer -= real;
    if (p && p.alive && this.seekerTimer <= 0) {
      this.seekerTimer = 0.25;
      const lw = this.lockWeapon();
      if (lw && !p.lock && p.domain === 'air') {
        this.seekerTarget = w.findLockTarget(p, lw.def, p.controls.aim, lw.def.missile!.lockCone, false);
        audio.warn(this.seekerTarget ? 'seekerLock' : lw.def.missile!.seeker === 'ir' ? 'seeker' : null);
      } else if (this.seekerTarget) { this.seekerTarget = null; audio.warn(null); }
    }
    // camera
    if (this.killCam) {
      const k = this.killCam;
      k.t += real;
      // ease into 0.2x, hold, ease back out over the last half second
      const s = k.t < 0.3 ? 1 - (k.t / 0.3) * 0.8 : k.t > k.dur - 0.5 ? 0.2 + ((k.t - (k.dur - 0.5)) / 0.5) * 0.8 : 0.2;
      this.loop.timeScale = this.paused ? 0 : clamp(s, 0.2, 1);
      const v = k.victim;
      const R = Math.max(26, Math.max(v.def.dims[0], v.def.dims[2]) * 1.7);
      _d.copy(v.pos);
      _d.y += v.def.dims[1] * 0.5;
      this.rig.updateCinematic(_d, R, k.a0 + k.t * 0.45, R * 0.3 + 3, w, real, 46);
      if (k.t >= k.dur) this.endKillCam();
    } else if (this.spectator) this.spectator.update(real);
    else if (this.fpv && !this.fpv.alive) this.endFpv(false);
    this.fpvLost = Math.max(0, this.fpvLost - real);
    if (p && this.fpv) {
      w.support.steerFpv(this.fpv, this.rig.dir(_d));
      this.rig.updateFpv(this.fpv, w, p, real);
    } else if (p && !this.killCam) {
      if (!p.alive && this.deadTimer > 0.4) this.rig.mode = 'orbit';
      this.rig.update(p, w, real, this.shake * (this.app.save.data.settings.cinematic ? 1 : 0.4));
    }
    this.shake = Math.max(0, this.shake - real * 2.5);
    this.lockFlash = Math.max(0, this.lockFlash - real);
    // audio
    audio.setListener(this.scene.camera.position, this.scene.camera);
    if (this.fpv) audio.updateEngine(1, false, this.fpv.vel.length());
    else if (p && p.alive) audio.updateEngine(p.domain === 'naval' ? Math.abs(TELEGRAPH[this.telegraph]) : p.domain === 'air' ? (p.def.air?.heli ? 0.6 + Math.abs(p.controls.collective) * 0.3 : p.throttle) : Math.abs(p.controls.throttle), p.controls.afterburner, Math.abs(p.speed));
    else audio.updateEngine(0, false, 0);
    audio.musicUpdate(this.intensity(), real);
    audio.jamStatic(p && p.alive && !this.paused && (p.def.radar > 0 || p.domain === 'air') ? p.jammed : 0);
    this.nearbyEngines();
    const wx = this.world.weather;
    const under = !!(p && p.alive && p.depth > 8);
    audio.ambience(this.paused || under ? 0 : wx.cur.rain, this.paused || under ? 0 : Math.min(1, Math.max(0, wx.cur.wind - 3) / 15), this.world.time);
    if (wx.strikes !== this.thunderSeen) { this.thunderSeen = wx.strikes; if (!under) audio.thunder(400 + Math.random() * 5000); }
    audio.update();
    // render (hide own hull inside the gunner sight; jets keep the cockpit-less chase view)
    this.scene.units.hideId = p && this.rig.mode === 'scope' ? p.id : -1;
    this.scene.render(alpha, real, p, this.loop.timeScale);
    this.hitcam.update(real);
    this.hud.update(real);
    const r = this.hud.hitcamRect();
    if (r && this.hitcam.active) this.hitcam.render(this.app.gfx.renderer, r.x, r.y, r.w, r.h);
    this.app.gfx.adapt(this.loop.fps, dt);
  }

  private intensity() {
    const p = this.player;
    if (!p) return 0;
    let n = 0;
    for (const u of this.visible) if (u.team !== p.team) n++;
    return Math.min(1, n / 6 + (p.rwr.launch > 0 ? 0.5 : 0) + (this.world.time - p.lastDamageTime < 6 ? 0.3 : 0));
  }

  private onResize = () => { this.app.gfx.resize(); this.scene.resize(); this.hud.resize(); };

  quit() { this.finish('quit'); }

  // ------------------------------------------------------------------ automation hooks (Playwright E2E)
  /** Point the camera/crosshair at a world position (aim-assist style snap). */
  aimAt(pos: THREE.Vector3, yOff = 1.2) {
    if (this.player) this.rig.update(this.player, this.world, 0, 0);
    const c = this.scene.camera.position;
    const dx = pos.x - c.x, dz = pos.z - c.z, dy = pos.y + yOff - c.y;
    this.rig.yaw = Math.atan2(dx, dz);
    this.rig.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    if (this.player) this.rig.update(this.player, this.world, 0, 0);
    if (this.player && this.player.domain !== 'air') this.aimWithBallistics(this.player);
    else if (this.player) this.player.controls.aim.copy(this.rig.dir(_d));
  }

  /** Run the simulation synchronously (no rendering) for `sec` seconds. */
  advance(sec: number) {
    const n = Math.round(sec * 60);
    for (let i = 0; i < n && !this.ended; i++) {
      if (this.player?.alive && this.player.domain !== 'air') this.aimWithBallistics(this.player);
      this.step(1 / 60);
    }
  }

  dispose() {
    this.loop.stop();
    removeEventListener('resize', this.onResize);
    this.unsub.forEach((f) => f());
    this.input.enableGyro(false);
    this.input.dispose();
    this.hud.dispose();
    this.hitcam.dispose();
    this.spectator?.dispose();
    this.bootcamp?.dispose();
    this.scene.dispose();
    audio.setEngine(null);
    audio.warn(null);
    audio.stopAll();
    this.world.bus.clear();
    void this.time0;
  }
}

function near(a: THREE.Vector3, b: THREE.Vector3, r: number) { return a.distanceToSquared(b) < r * r; }

/** Which propulsion synth a vehicle gets: by class first, then by size and drive. */
export function engineFor(u: Unit): EngineKind {
  const c = u.def.cls;
  if (u.domain === 'air') return u.def.air?.heli ? 'rotor' : c === 'drone' ? 'prop' : 'jet';
  if (u.domain === 'naval') {
    if (c === 'submarine') return 'sub';
    if (c === 'carrier') return 'carrier';
    if (c === 'assaultboat') return 'waterjet';
    return u.def.dims[2] < 40 ? 'boat' : 'ship';
  }
  // the Abrams family runs a gas turbine; everything else on tracks or wheels is a diesel
  return u.def.id.startsWith('m1') ? 'turbine' : 'diesel';
}

export type { WeaponDef };
