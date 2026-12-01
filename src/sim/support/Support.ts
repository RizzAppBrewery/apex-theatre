import { Vector3 } from 'three';
import { clamp } from '../../core/math';
import { WEAPONS } from '../../data/weapons';
import { VEHICLE_BY_ID } from '../../data/vehicles';
import type { Unit, Team } from '../world/Unit';
import type { Missile, World } from '../world/World';

/**
 * Tactical support call-ins, bought with Tactical Score earned in battle:
 * - Switchblade 600 loitering munition, flown by the operator in first person
 * - 155 mm Excalibur barrage on a map grid
 * - AWACS full-theatre radar sweep (stealth and submerged contacts included)
 * - Laser-guided airstrike: an allied A-10C or F-35A flies a run and drops a GBU-12 on the spot you lase
 * Pure sim (no DOM): the Game drives it from the HUD wheel and map, the enemy AI uses barrages and sweeps too.
 */
export type CallInId = 'fpv' | 'barrage' | 'awacs' | 'strike';

export interface CallInDef {
  id: CallInId;
  name: string;
  short: string;
  cost: number;
  cooldown: number;
  desc: string;
}

export const CALL_INS: CallInDef[] = [
  { id: 'fpv', name: 'Switchblade 600', short: 'FPV', cost: 150, cooldown: 25, desc: 'Fly a loitering munition into a roof or a radar mast' },
  { id: 'awacs', name: 'AWACS Sweep', short: 'AWACS', cost: 200, cooldown: 90, desc: 'Every contact in the theatre for 30 s, stealth included' },
  { id: 'barrage', name: '155 mm Barrage', short: 'ARTY', cost: 250, cooldown: 60, desc: 'Twelve Excalibur rounds on a map grid' },
  { id: 'strike', name: 'Laser Airstrike', short: 'STRIKE', cost: 300, cooldown: 75, desc: 'Lase a target; an allied jet drops a GBU-12 on it' },
];
export const CALL_IN_BY_ID = Object.fromEntries(CALL_INS.map((c) => [c.id, c])) as Record<CallInId, CallInDef>;

export const AWACS_SECONDS = 30;
const BARRAGE_ROUNDS = 12;
const BARRAGE_RADIUS = 40;

interface Shell { m: Missile | null; at: number; owner: Unit; impact: Vector3; whistled: boolean; team: Team }
interface StrikeRun {
  jet: Unit;
  designator: Unit;
  target: Unit | null;
  point: Vector3;
  phase: 'ingress' | 'egress';
  bomb: Missile | null;
  t: number;
  team: Team;
}

const _v = new Vector3(), _w = new Vector3();

export class SupportOps {
  /** Tactical Score per team (team 0 is the player's own score) */
  readonly score: [number, number] = [0, 0];
  /** sim time each call-in is ready again, per team */
  readonly readyAt: [Record<CallInId, number>, Record<CallInId, number>] = [
    { fpv: 0, barrage: 0, awacs: 0, strike: 0 },
    { fpv: 0, barrage: 0, awacs: 0, strike: 0 },
  ];
  readonly shells: Shell[] = [];
  readonly strikes: StrikeRun[] = [];
  /** the operator-flown loitering munitions in the air */
  readonly fpvs: Missile[] = [];
  /** enemy AI call-ins (off in practice modes) */
  aiEnabled = true;
  /** sides whose call-ins the AI runs (the player's side too when spectating) */
  aiTeams: Team[] = [1];
  /** per-side call-in cooldown multipliers (Dynamic Conquest sector perks) */
  cooldownMul: [Partial<Record<CallInId, number>>, Partial<Record<CallInId, number>>] = [{}, {}];
  private aiTimer = 20;
  private bound = false;

  constructor(readonly world: World) {}

  /** Earn Tactical Score from combat events (bound lazily: the bus exists before the world finishes construction). */
  bind() {
    if (this.bound) return;
    this.bound = true;
    const b = this.world.bus;
    b.on('kill', ({ victim, killer }) => {
      if (!killer || killer.team === victim.team) return;
      if (killer.team === 0 && !killer.isPlayer && !this.aiTeams.includes(0)) return; // the player's score is personal
      this.score[killer.team] += killer.team === 0 ? 40 + Math.round(victim.def.cost / 100) : 35;
    });
    b.on('report', (r) => {
      if (r.attacker?.isPlayer && r.unit.team !== r.attacker.team && (r.result === 'pen' || r.result === 'blast')) this.score[0] += 10;
    });
    b.on('capture', ({ team }) => { this.score[team] += team === 0 ? 60 : 50; });
    b.on('structure', ({ s, by }) => {
      if (!by || by.team === s.team || (by.team === 0 && !by.isPlayer)) return;
      this.score[by.team] += s.kind === 'radar' ? 120 : 70;
    });
  }

  ready(team: Team, id: CallInId) { return this.world.time >= this.readyAt[team][id]; }
  cooldownLeft(team: Team, id: CallInId) { return Math.max(0, this.readyAt[team][id] - this.world.time); }
  affordable(team: Team, id: CallInId) { return this.score[team] >= CALL_IN_BY_ID[id].cost; }
  canCall(team: Team, id: CallInId) { return this.ready(team, id) && this.affordable(team, id); }

  private spend(team: Team, id: CallInId): boolean {
    if (!this.canCall(team, id)) return false;
    this.score[team] -= CALL_IN_BY_ID[id].cost;
    this.readyAt[team][id] = this.world.time + CALL_IN_BY_ID[id].cooldown * (this.cooldownMul[team][id] ?? 1);
    return true;
  }

  // ------------------------------------------------------------------ Switchblade
  /** Launch a loitering munition from a ground vehicle or boat; steer it with `steerFpv`. */
  launchFpv(owner: Unit, free = false): Missile | null {
    if (!owner.alive || owner.domain === 'air') return null;
    if (!free && !this.spend(owner.team, 'fpv')) return null;
    owner.forward(_w);
    _v.copy(owner.pos);
    _v.y += owner.def.dims[1] + 1.5;
    const vel = _w.clone().multiplyScalar(8).add(new Vector3(0, 14, 0));
    const m = this.world.spawnMissile(owner, WEAPONS.switchblade, _v, vel, null, _v.clone().addScaledVector(_w, 300).setY(_v.y + 60));
    if (m) this.fpvs.push(m);
    return m;
  }

  /** Point the loitering munition along a direction (the operator's camera). */
  steerFpv(m: Missile, dir: Vector3) {
    if (!m.alive) return;
    m.aimPoint.copy(m.pos).addScaledVector(dir, 300);
  }

  /** Operator-commanded detonation. */
  detonateFpv(m: Missile) {
    if (!m.alive) return;
    m.alive = false;
    const g = this.world.terrain.heightAt(m.pos.x, m.pos.z);
    this.world.explode(m.pos, m.spec.explosive, m.owner, m.weapon.name, g < 0 && m.pos.y < 2);
  }

  // ------------------------------------------------------------------ 155 mm barrage
  /** Twelve GPS-guided rounds on a grid point, first splash ~8 s after the call. */
  barrage(owner: Unit, x: number, z: number, free = false): boolean {
    const team = owner.team;
    if (!free && !this.spend(team, 'barrage')) return false;
    const w = this.world;
    const rng = w.rng;
    for (let i = 0; i < BARRAGE_ROUNDS; i++) {
      const a = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.next()) * BARRAGE_RADIUS;
      const ix = x + Math.cos(a) * r, iz = z + Math.sin(a) * r;
      this.shells.push({ m: null, at: w.time + 2 + i * 0.4 + rng.range(0, 0.25), owner, impact: new Vector3(ix, w.terrain.surfaceAt(ix, iz), iz), whistled: false, team });
    }
    w.radio(team === 0 ? 'Fire mission: 155 mm, twelve rounds Excalibur. Shot, over' : `Incoming artillery near grid ${gridRef(w, x, z)}!`, 0, team === 0 ? 'info' : 'warn');
    return true;
  }

  // ------------------------------------------------------------------ AWACS
  awacs(team: Team, free = false): boolean {
    if (!free && !this.spend(team, 'awacs')) return false;
    const w = this.world;
    w.awacsUntil[team] = w.time + AWACS_SECONDS;
    w.updateSpotting();
    const n = w.teamSpotted[team].size;
    if (team === 0) w.radio(`Overlord: AWACS on station, picture is ${n} contacts. Sharing for ${AWACS_SECONDS} s`, 0, 'good');
    else w.radio('Enemy AWACS sweep: our positions are exposed', 0, 'warn');
    return true;
  }

  // ------------------------------------------------------------------ laser airstrike
  /**
   * Call an allied jet onto a lased target (or a lased ground point). The designator must keep the laser on:
   * if it loses sight (smoke, terrain, death) the bomb falls ballistic onto the last spot.
   */
  strike(designator: Unit, target: Unit | null, point: Vector3, free = false): Unit | null {
    const team = designator.team;
    const w = this.world;
    if (target && (!target.alive || target.domain === 'air')) return null;
    if (!free && !this.spend(team, 'strike')) return null;
    // SAM cover near the target: send the stealth F-35A, otherwise the A-10C
    let defended = false;
    for (const u of w.units) if (u.alive && u.team !== team && u.def.cls === 'spaa' && u.pos.distanceTo(point) < 7000) { defended = true; break; }
    const def = VEHICLE_BY_ID[defended ? 'f35a' : 'a10c'];
    const home = w.map.spawns[team].air ?? w.map.spawns[team].ground!;
    _v.set(home.x - point.x, 0, home.z - point.z);
    if (_v.lengthSq() < 1) _v.set(0, 0, team === 0 ? -1 : 1);
    _v.normalize();
    const alt = defended ? 2600 : 1500;
    const start = new Vector3(point.x + _v.x * 6500, 0, point.z + _v.z * 6500);
    start.y = Math.max(alt, w.terrain.surfaceAt(start.x, start.z) + 600);
    const heading = Math.atan2(-_v.x, -_v.z);
    const jet = w.spawn(def, team, start, heading);
    jet.scripted = true;
    jet.holdFire = true;
    jet.cm = def.countermeasures;
    jet.controls.directStick = false;
    this.strikes.push({ jet, designator, target, point: point.clone(), phase: 'ingress', bomb: null, t: 0, team });
    const call = defended ? 'Lightning 1-1' : 'Hawg 1-1';
    w.radio(`${call}, ${def.short}: inbound from 6.5 km. ${target ? `Lase the ${target.def.short}` : 'Lase the spot'} and hold the laser on`, team, 'info');
    return jet;
  }

  // ------------------------------------------------------------------ per-step
  step(dt: number) {
    if (!this.bound) this.bind();
    const w = this.world;
    // FPV: link loss when the operator dies, prune finished flights
    for (let i = this.fpvs.length - 1; i >= 0; i--) {
      const m = this.fpvs[i];
      if (m.alive && !m.owner.alive) this.detonateFpv(m);
      if (!m.alive || m.weapon !== WEAPONS.switchblade) this.fpvs.splice(i, 1);
    }
    // barrage: rounds leave the tubes on schedule, whistle ~2 s before impact
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      if (!s.m) {
        if (w.time < s.at) continue;
        // fired from the friendly side: high, steep descent onto the grid point
        const home = w.map.spawns[s.team].ground ?? w.map.spawns[s.team].naval!;
        _v.set(home.x - s.impact.x, 0, home.z - s.impact.z);
        if (_v.lengthSq() < 1) _v.set(0, 0, 1);
        _v.normalize().multiplyScalar(900);
        const pos = new Vector3(s.impact.x + _v.x, s.impact.y + 1700, s.impact.z + _v.z);
        const vel = new Vector3().subVectors(s.impact, pos).setLength(300);
        s.m = w.spawnMissile(s.owner, WEAPONS.excalibur, pos, vel, null, s.impact);
        if (!s.m) { this.shells.splice(i, 1); continue; }
        if (i === this.shells.length - 1 && s.team === 0) w.radio('Splash, over', 0, 'info');
        continue;
      }
      const m = s.m;
      if (!m.alive) { this.shells.splice(i, 1); continue; }
      const eta = m.pos.distanceTo(s.impact) / Math.max(1, m.vel.length());
      if (!s.whistled && eta < 2.2) { s.whistled = true; w.bus.emit('incoming', { pos: s.impact.clone(), eta, team: s.team }); }
    }
    for (let i = this.strikes.length - 1; i >= 0; i--) if (!this.stepStrike(this.strikes[i], dt)) this.strikes.splice(i, 1);
    if (this.aiEnabled) {
      this.aiTimer -= dt;
      if (this.aiTimer <= 0) { this.aiTimer = 6; for (const t of this.aiTeams) this.stepEnemyAi(t); }
    }
  }

  /** Returns false when the run is over. */
  private stepStrike(r: StrikeRun, dt: number): boolean {
    const w = this.world;
    const jet = r.jet;
    r.t += dt;
    if (!jet.alive) {
      if (!jet.removed) w.radio(`${jet.def.short} strike aircraft lost`, r.team, 'bad');
      this.guideBomb(r);
      return !!r.bomb?.alive;
    }
    const c = jet.controls;
    c.directStick = false;
    if (r.target?.alive) r.point.copy(r.target.pos);
    _v.set(r.point.x - jet.pos.x, 0, r.point.z - jet.pos.z);
    const hd = _v.length();
    const alt = jet.def.id === 'f35a' ? 2600 : 1500;
    if (r.phase === 'ingress') {
      // fly at the attack altitude toward the target, terrain-safe
      const floor = w.terrain.surfaceAt(jet.pos.x + (_v.x / (hd || 1)) * 800, jet.pos.z + (_v.z / (hd || 1)) * 800) + 400;
      const wantY = Math.max(r.point.y + alt, floor);
      c.aim.set(_v.x, (wantY - jet.pos.y) * 0.8, _v.z).normalize();
      c.throttle = 1;
      c.afterburner = false;
      // release: inside the toss envelope and roughly lined up
      jet.forward(_w);
      const lined = (_w.x * _v.x + _w.z * _v.z) / (Math.hypot(_w.x, _w.z) * (hd || 1)) > Math.cos(0.45);
      const envelope = Math.sqrt(2 * Math.max(200, jet.pos.y - r.point.y) / 9.81) * jet.speed * 0.95;
      if (lined && hd < envelope && hd > 600) {
        _w.copy(jet.vel);
        r.bomb = w.spawnMissile(jet, WEAPONS.gbu12, _w.set(jet.pos.x, jet.pos.y - 1.5, jet.pos.z), jet.vel, r.target, r.point);
        r.phase = 'egress';
        r.t = 0;
        w.radio(`${jet.def.short}: bomb away, ${(hd / 1000).toFixed(1)} km. Keep the laser on`, r.team, 'info');
      } else if (hd < 600) {
        // overflew without a solution: go around
        c.aim.set(-_v.x, 0.3, -_v.z).normalize();
      }
    } else {
      // egress: break away and climb, then leave the area
      jet.forward(_w);
      c.aim.set(_w.x, 0.35, _w.z).normalize();
      c.throttle = 1;
      c.afterburner = r.t > 3 && (jet.def.air?.abThrust ?? 0) > (jet.def.air?.thrust ?? 0);
      if (r.t > 4 && jet.rwr.launch > 0 && jet.cmCooldown <= 0) c.countermeasure = true;
      if (r.t > 28) { w.remove(jet); this.guideBomb(r); return !!r.bomb?.alive; }
    }
    this.guideBomb(r);
    return true;
  }

  /** The designator's laser spot: the bomb homes while the spot is on, otherwise falls on the last spot. */
  private guideBomb(r: StrikeRun) {
    const w = this.world;
    const m = r.bomb;
    if (!m || !m.alive || (w.tick + m.id) % 15 !== 0) return;
    const d = r.designator;
    let spot = false;
    if (d.alive) {
      if (r.target) spot = r.target.alive && w.canSee(d, r.target);
      else spot = w.terrain.los(d.pos.x, d.pos.y + 2.5, d.pos.z, r.point.x, r.point.y + 1, r.point.z) && !w.smokeBlocks(d.pos, r.point);
    }
    if (spot) {
      if (r.target) { m.target = r.target; w.lase(d, r.target, 0.6); }
      else m.aimPoint.copy(r.point);
    } else if (m.target) {
      m.aimPoint.copy(m.target.pos);
      m.target = null;
    }
  }

  /** Enemy commander: barrages a spotted cluster and calls sweeps when it can afford them. */
  private stepEnemyAi(team: Team) {
    const w = this.world;
    const foe: Team = team === 0 ? 1 : 0;
    if (this.canCall(team, 'awacs') && this.score[team] > 400) { this.awacs(team); return; }
    if (!this.canCall(team, 'barrage')) return;
    let best: Unit | null = null, bestN = 0;
    for (const u of w.teamSpotted[team]) {
      if (!u.alive || u.domain !== 'ground' || u.scripted) continue;
      let n = 1;
      for (const o of w.teamSpotted[team]) if (o !== u && o.alive && o.domain === 'ground' && o.pos.distanceToSquared(u.pos) < 150 * 150) n++;
      if (u.isPlayer) n += 0.5;
      if (n > bestN) { bestN = n; best = u; }
    }
    // with no worthwhile cluster in sight, shell the opposing fuel depot (its position is no secret)
    let depot: Vector3 | null = null;
    if (bestN < 2 && w.rng.chance(0.35)) {
      const tank = w.structures.depotTanks(foe).find((t) => t.alive);
      if (tank) depot = tank.pos;
    }
    if (!best && !depot) return;
    let owner: Unit | null = null;
    for (const u of w.units) if (u.alive && u.team === team && u.domain === 'ground') { owner = u; break; }
    if (!owner) return;
    // lead a moving target by the shell's flight time, with a battery's dispersion
    if (depot) { this.barrage(owner, depot.x + w.rng.range(-15, 15), depot.z + w.rng.range(-15, 15)); return; }
    if (!best) return;
    const lead = 9;
    this.barrage(owner, best.pos.x + clamp(best.vel.x * lead, -120, 120) + w.rng.range(-40, 40), best.pos.z + clamp(best.vel.z * lead, -120, 120) + w.rng.range(-40, 40));
  }

  reset() {
    this.shells.length = 0;
    this.strikes.length = 0;
    this.fpvs.length = 0;
  }
}

/** Map grid reference (A-H columns west→east, 1-8 rows north→south) for radio calls. */
export function gridRef(w: World, x: number, z: number) {
  const half = w.map.half;
  const col = clamp(Math.floor(((half - x) / (half * 2)) * 8), 0, 7);
  const row = clamp(Math.floor(((half - z) / (half * 2)) * 8), 0, 7);
  return `${'ABCDEFGH'[col]}${row + 1}`;
}

