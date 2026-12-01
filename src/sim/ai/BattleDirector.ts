import { Vector3 } from 'three';
import { CallsignBook } from '../callsigns';
import { launchFromCarrier } from '../vehicles/naval/carrier';
import { Rng } from '../../core/math';
import { VEHICLES, type VehicleDef } from '../../data/vehicles';
import type { Domain } from '../../data/weapons';
import type { World } from '../world/World';
import type { Unit, Team } from '../world/Unit';

export interface DirectorConfig {
  /** total simultaneous active AI + player units across both teams */
  scale: number;
  domains: Domain[];
  /** reinforcement reserve per team (vehicles) */
  reserve: [number, number];
  /** domain share weights */
  mix?: Partial<Record<Domain, number>>;
  /** restrict enemy/allied pools */
  pools?: [string[] | null, string[] | null];
  /** time limit seconds (0 = none) */
  timeLimit: number;
}

/** Battle scale presets: simultaneous active units across both teams. */
export const SCALE_PRESETS = { standard: 32, intense: 44, massive: 60 } as const;

/** Reinforcement reserve per side for a battle of this many active units (60–120 at the presets). */
export const reserveFor = (scale: number) => Math.round(scale * 1.5 + 12);

/** Initial ground and naval spawns are staged forward so the two sides start this far apart (m). */
export const FRONT_SEPARATION: Partial<Record<Domain, number>> = { ground: 2200, naval: 2600 };

/** Squad size for a reinforcement wave: an armoured platoon, a flight pair, a surface action pair. */
export function squadSize(dom: Domain, def: VehicleDef): number {
  if (dom === 'ground') return 3;
  if (dom === 'naval') return def.cls === 'carrier' || def.cls === 'submarine' ? 1 : 2;
  return def.cls === 'bomber' ? 1 : 2;
}

type Anchor = { x: number; z: number; heading: number; spread: number };

const SECTOR = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'];

/**
 * Orchestrates a living combined-arms battle: keeps each team's per-domain active strength topped up
 * from a reinforcement reserve, emits radio traffic, and tracks tickets/victory.
 */
export class BattleDirector {
  readonly rng: Rng;
  tickets: [number, number];
  /** seconds until each team's next reinforcement wave check */
  waveTimer: [number, number] = [4, 4];
  /** how long each team/domain has sat under strength without enough deficit for a full squad */
  private shortFor = new Map<string, number>();
  bleedTimer = 0;
  ended: -1 | 0 | 1 | 2 = -1; // 2 = draw/timeout
  spawned: [number, number] = [0, 0];
  readonly callsigns = new CallsignBook();
  private radioTimer = 8;

  constructor(readonly world: World, readonly cfg: DirectorConfig, seed = 3) {
    this.rng = new Rng(seed);
    this.tickets = [cfg.reserve[0] + Math.ceil(cfg.scale / 2), cfg.reserve[1] + Math.ceil(cfg.scale / 2)];
    world.bus.on('kill', ({ victim }) => {
      if (victim.scripted) return; // support aircraft are not part of the ticket pool
      const t = victim.team;
      this.tickets[t] = Math.max(0, this.tickets[t] - 1);
    });
    // installations: radar site and each fuel tank are worth a chunk of the reserve; no depot means a slow bleed
    world.bus.on('structure', ({ s }) => {
      this.tickets[s.team] = Math.max(0, this.tickets[s.team] - (s.kind === 'radar' ? 10 : 6));
    });
    world.bus.on('fuelBleed', ({ team }) => { this.tickets[team] = Math.max(0, this.tickets[team] - 1); });
  }

  private targetCounts(team: Team): Record<Domain, number> {
    const w = this.world;
    const doms = this.cfg.domains.filter((d) => d !== 'naval' || w.map.hasSea);
    const mix = { ground: 0.45, air: 0.22, naval: 0.33, ...(this.cfg.mix ?? {}) };
    let total = 0;
    for (const d of doms) total += mix[d];
    const per = this.cfg.scale / 2;
    const out = { ground: 0, air: 0, naval: 0 } as Record<Domain, number>;
    for (const d of doms) out[d] = Math.max(1, Math.round((per * mix[d]) / total));
    void team;
    return out;
  }

  private pool(team: Team, dom: Domain): VehicleDef[] {
    const restrict = this.cfg.pools?.[team];
    let p = VEHICLES.filter((v) => v.branch === dom && (!restrict || restrict.includes(v.id)));
    if (!p.length) p = VEHICLES.filter((v) => v.branch === dom);
    // team 0 leans western, team 1 leans eastern, both use mixed fleets
    const lean = team === 0 ? 'west' : 'east';
    const weighted: VehicleDef[] = [];
    // capital ships are rare: one carrier per team at a time, at most two submarines
    const alive = (cls: string) => this.world.units.filter((u) => u.alive && u.team === team && u.def.cls === cls).length;
    p = p.filter((v) => (v.cls !== 'carrier' || alive('carrier') === 0) && (v.cls !== 'submarine' || alive('submarine') < 2));
    if (!p.length) p = VEHICLES.filter((v) => v.branch === dom && v.cls !== 'carrier' && v.cls !== 'submarine');
    for (const v of p) { weighted.push(v); if (v.faction === lean) weighted.push(v, v); }
    return weighted;
  }

  /**
   * Where a team's ground or naval force stages: the map's spawn zone pulled forward along the line between the two
   * sides so they start FRONT_SEPARATION apart, near the contested sectors. Air keeps the map's far spawn (big skies).
   */
  staging(team: Team, dom: Domain): Anchor | null {
    const w = this.world;
    const zone = w.map.spawns[team][dom];
    const other = w.map.spawns[team === 0 ? 1 : 0][dom];
    const sep = FRONT_SEPARATION[dom];
    if (!zone || !other || !sep) return zone ?? null;
    const dx = zone.x - other.x, dz = zone.z - other.z, d = Math.hypot(dx, dz);
    if (d <= sep) return zone;
    const mx = (zone.x + other.x) / 2, mz = (zone.z + other.z) / 2;
    const k = sep / 2 / d;
    const fwd = { x: mx + dx * k, z: mz + dz * k, heading: zone.heading, spread: zone.spread };
    // the forward spot must suit the domain (dry land for armour, deep water for ships); otherwise slide back
    for (let f = 1; f >= 0; f -= 0.125) {
      const x = zone.x + (fwd.x - zone.x) * f, z = zone.z + (fwd.z - zone.z) * f;
      const h = w.terrain.heightAt(x, z);
      if (dom === 'ground' ? h > 1 : h < -12) return { x, z, heading: zone.heading, spread: zone.spread };
    }
    return zone;
  }

  /**
   * Reinforcement entry point for a wave: a friendly-held capture point out of the enemy's reach (staged behind it,
   * toward home), else the forward staging area if it is not under the guns, else the map's rear spawn.
   */
  private reinforceAnchor(team: Team, dom: Domain): Anchor | null {
    const w = this.world;
    const rear = w.map.spawns[team][dom === 'air' ? 'ground' : dom] ?? w.map.spawns[team][dom];
    if (!rear) return null;
    const safe = (x: number, z: number, r: number) => !w.units.some((e) => e.alive && e.team !== team && e.domain !== 'air' && (e.pos.x - x) ** 2 + (e.pos.z - z) ** 2 < r * r);
    if (dom === 'ground' || dom === 'air') {
      const held = w.points.filter((p) => p.domain === 'ground' && p.owner === team);
      // the held point nearest the enemy's side is the most useful, as long as no enemy is close to it
      const enemyHome = w.map.spawns[team === 0 ? 1 : 0].ground ?? rear;
      held.sort((a, b) => Math.hypot(a.x - enemyHome.x, a.z - enemyHome.z) - Math.hypot(b.x - enemyHome.x, b.z - enemyHome.z));
      for (const p of held) {
        const bx = rear.x - p.x, bz = rear.z - p.z, bl = Math.hypot(bx, bz) || 1;
        const x = p.x + (bx / bl) * (p.r + 140), z = p.z + (bz / bl) * (p.r + 140);
        if (w.terrain.heightAt(x, z) > 1 && safe(x, z, 1200)) return { x, z, heading: Math.atan2(-bx, -bz), spread: 60 };
      }
    }
    if (dom === 'air') return null;
    const fwd = this.staging(team, dom);
    if (fwd && safe(fwd.x, fwd.z, 1400)) return fwd;
    return rear;
  }

  spawnUnit(team: Team, dom: Domain, def?: VehicleDef, initial = false, at?: Anchor | null): Unit | null {
    const w = this.world;
    const zone = at ?? (dom === 'air' ? w.map.spawns[team][dom] : this.staging(team, dom));
    if (!zone) return null;
    def ??= this.rng.pick(this.pool(team, dom));
    const pos = new Vector3();
    for (let tries = 0; tries < 12; tries++) {
      const side = (this.rng.next() - 0.5) * 2 * zone.spread * (dom === 'naval' ? 2.2 : 1.6);
      const back = this.rng.range(0, zone.spread) * (initial ? 0.6 : 1);
      // spread perpendicular to heading, offset behind
      const fx = Math.sin(zone.heading), fz = Math.cos(zone.heading);
      pos.set(zone.x + fz * side - fx * back, 0, zone.z - fx * side - fz * back);
      if (dom === 'ground' && w.terrain.heightAt(pos.x, pos.z) > 0.5) break;
      if (dom === 'naval' && w.terrain.heightAt(pos.x, pos.z) < -def.naval!.draft - 2) break;
      if (dom === 'air') break;
    }
    if (dom === 'air') {
      if (def.air?.heli) {
        const g = at ?? this.staging(team, 'ground') ?? zone;
        pos.set(g.x + this.rng.range(-150, 150), 0, g.z + this.rng.range(-150, 150));
        pos.y = w.terrain.surfaceAt(pos.x, pos.z) + 60;
      } else {
        // low enough to see and fight: CAP fighters 1,200–1,800 m, strike jets and drones 600–1,400 m above the ground
        const band = def.cls === 'fighter' ? [1200, 1800] : def.cls === 'bomber' ? [1400, 1800] : [600, 1400];
        pos.y = w.terrain.surfaceAt(pos.x, pos.z) + this.rng.range(band[0], band[1]);
      }
    }
    const u = w.spawn(def, team, pos, zone.heading + this.rng.range(-0.15, 0.15));
    // carrier jets launch off the deck when their carrier is at sea
    const carrier = def.air?.carrier ? w.carrierFor(team) : null;
    if (carrier && (initial || this.rng.chance(0.65))) launchFromCarrier(u, carrier);
    u.camo = team === 0 ? { ground: 0, air: 6, naval: 3 }[dom] : { ground: 5, air: 7, naval: 4 }[dom];
    u.callsign = this.callsigns.next(team, def.cls);
    // ships wear their pennant number on the bow
    if (dom === 'naval') u.hull = u.callsign.replace(/^[A-Z]+-/, '');
    this.spawned[team]++;
    return u;
  }

  /** Initial deployment. */
  deploy() {
    for (const team of [0, 1] as Team[]) {
      const counts = this.targetCounts(team);
      // ships first so carrier jets can start on the catapults
      for (const d of (Object.keys(counts) as Domain[]).sort((a, b) => (a === 'naval' ? -1 : 0) - (b === 'naval' ? -1 : 0))) {
        let n = counts[d] - this.activeCount(team, d);
        while (n-- > 0) this.spawnUnit(team, d, undefined, true);
      }
    }
  }

  activeCount(team: Team, dom: Domain) {
    let n = 0;
    for (const u of this.world.units) if (u.alive && u.team === team && u.domain === dom && !u.scripted) n++;
    return n;
  }
  activeTotal() { return this.world.units.filter((u) => u.alive).length; }

  step(dt: number) {
    if (this.ended >= 0) return;
    const w = this.world;
    for (const team of [0, 1] as Team[]) {
      this.waveTimer[team] -= dt;
      if (this.waveTimer[team] <= 0) { this.waveTimer[team] = 4; this.reinforce(team, 4); }
    }
    // capture bleed: majority holder drains enemy tickets
    this.bleedTimer -= dt;
    if (this.bleedTimer <= 0) {
      this.bleedTimer = 8;
      let a = 0, b = 0;
      for (const p of w.points) { if (p.owner === 0) a++; else if (p.owner === 1) b++; }
      if (a > b) this.tickets[1] = Math.max(0, this.tickets[1] - (a - b));
      if (b > a) this.tickets[0] = Math.max(0, this.tickets[0] - (b - a));
    }
    this.radioTimer -= dt;
    if (this.radioTimer <= 0) { this.radioTimer = 14 + this.rng.range(0, 10); this.ambientRadio(); }
    if (this.tickets[0] <= 0 || this.activeAll(0) === 0 && this.tickets[0] <= 0) this.ended = 1;
    else if (this.tickets[1] <= 0) this.ended = 0;
    else if (this.cfg.timeLimit > 0 && w.time > this.cfg.timeLimit) this.ended = this.tickets[0] > this.tickets[1] ? 0 : this.tickets[1] > this.tickets[0] ? 1 : 2;
  }

  /**
   * Reinforcement waves: a domain that is short gets a whole squad at once (three tanks, a pair of jets or
   * helicopters, two ships) rather than one vehicle every few seconds. A shortfall smaller than a squad is filled
   * once it has lasted 12 s, so the line never stays thin.
   */
  reinforce(team: Team, dt: number) {
    const counts = this.targetCounts(team);
    for (const d of Object.keys(counts) as Domain[]) {
      const deficit = counts[d] - this.activeCount(team, d);
      const key = `${team}:${d}`;
      if (deficit <= 0) { this.shortFor.delete(key); continue; }
      const reserve = this.tickets[team] - this.activeAll(team);
      if (reserve <= 0) continue;
      const def = this.rng.pick(this.pool(team, d));
      const size = squadSize(d, def);
      const waited = (this.shortFor.get(key) ?? 0) + dt;
      if (deficit < size && waited < 12) { this.shortFor.set(key, waited); continue; }
      this.shortFor.delete(key);
      this.spawnWave(team, d, def, Math.min(size, deficit, reserve));
    }
  }

  /** Spawn n of one vehicle type in formation: armour in a wedge, aircraft in echelon, ships in line abreast. */
  spawnWave(team: Team, dom: Domain, def: VehicleDef, n: number): Unit[] {
    const out: Unit[] = [];
    const base = this.reinforceAnchor(team, dom);
    const fixedWing = dom === 'air' && !def.air?.heli;
    for (let i = 0; i < n; i++) {
      let at: Anchor | null = null;
      if (base && !fixedWing) {
        const fx = Math.sin(base.heading), fz = Math.cos(base.heading);
        const gap = dom === 'naval' ? 320 : dom === 'air' ? 90 : 28;
        const side = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * gap, back = Math.ceil(i / 2) * gap * 0.6;
        at = { x: base.x + fz * side - fx * back, z: base.z - fx * side - fz * back, heading: base.heading, spread: dom === 'naval' ? 60 : 12 };
      }
      const u = this.spawnUnit(team, dom, def, false, at);
      if (!u) break;
      // the jet pair flies in echelon off the leader
      if (fixedWing && out.length && out[0].cat < 0 && u.cat < 0 && out[0].vel.lengthSq() > 1) {
        const lead = out[0];
        u.pos.copy(lead.pos).add(new Vector3(Math.cos(lead.heading) * 140 * i, 25 * i, -Math.sin(lead.heading) * 140 * i).addScaledVector(lead.vel.clone().normalize(), -90 * i));
        u.prevPos.copy(u.pos);
      }
      out.push(u);
    }
    if (out.length && this.rng.chance(0.6)) this.callout(out[0], out.length);
    return out;
  }

  activeAll(team: Team) { let n = 0; for (const u of this.world.units) if (u.alive && u.team === team && !u.scripted) n++; return n; }

  private sectorOf(x: number, z: number) {
    const w = this.world;
    let best = 'open ground', bd = Infinity;
    for (const p of w.points) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = `Sector ${SECTOR[w.points.indexOf(p)] ?? p.id}`; } }
    return best;
  }

  private callout(u: Unit, n = 1) {
    const w = this.world;
    const side = u.team === 0 ? 'Allied' : 'Enemy';
    const what = u.domain === 'ground' ? (u.def.cls === 'spaa' ? 'air-defense battery' : n >= 3 ? 'armored platoon' : 'armored column')
      : u.domain === 'air' ? (u.def.air?.heli ? 'attack helicopter flight' : n >= 2 ? 'fighter pair' : 'fast movers') : n >= 2 ? 'surface action group' : 'surface group';
    const verb = u.domain === 'air' ? 'inbound' : 'advancing';
    w.radio(`${side} ${n > 1 ? `${n}× ` : ''}${u.def.short} ${what} ${verb} near ${this.sectorOf(u.pos.x, u.pos.z)}`, u.team, u.team === 0 ? 'info' : 'warn');
  }

  private ambientRadio() {
    const w = this.world;
    const lines: string[] = [];
    // only surface combatants with point defence or SAMs can engage sea-skimmers (not submarines)
    const ships = w.units.filter((u) => u.alive && u.domain === 'naval' && u.team === 0 && u.def.cls !== 'submarine' && u.weapons.some((ws) => ws.def.targets.includes('air')));
    const jets = w.units.filter((u) => u.alive && u.domain === 'air' && !u.def.air?.heli);
    const inbound = [] as string[];
    for (let i = 0; i < w.missiles.count; i++) { const m = w.missiles.items[i]; if (m.spec.seaSkim && m.team === 1) inbound.push(m.weapon.name); }
    if (inbound.length && ships.length) lines.push(`${ships[0].def.short} engaging ${inbound.length} inbound sea-skimmer${inbound.length > 1 ? 's' : ''}`);
    const ally = jets.find((j) => j.team === 0 && j.ai?.target && (j.ai.target as Unit).domain === 'air');
    if (ally) lines.push(`Allied ${ally.def.short} engaging hostile ${(ally.ai.target as Unit).def.short}`);
    const held = w.points.filter((p) => p.owner === 1);
    if (held.length) lines.push(`Enemy holds ${held.map((p) => p.id).join(', ')}. Push to retake`);
    if (lines.length) w.radio(this.rng.pick(lines), 0, 'info');
  }
}
