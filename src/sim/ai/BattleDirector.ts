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

export const SCALE_PRESETS = { small: 16, standard: 28, massive: 40 } as const;

const SECTOR = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'];

/**
 * Orchestrates a living combined-arms battle: keeps each team's per-domain active strength topped up
 * from a reinforcement reserve, emits radio traffic, and tracks tickets/victory.
 */
export class BattleDirector {
  readonly rng: Rng;
  tickets: [number, number];
  spawnTimer = 3;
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

  spawnUnit(team: Team, dom: Domain, def?: VehicleDef, initial = false): Unit | null {
    const w = this.world;
    const zone = w.map.spawns[team][dom];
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
        const g = w.map.spawns[team].ground ?? zone;
        pos.set(g.x + this.rng.range(-150, 150), 0, g.z + this.rng.range(-150, 150));
        pos.y = w.terrain.surfaceAt(pos.x, pos.z) + 60;
      } else pos.y = 1800 + this.rng.range(0, 1400);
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
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 1.6;
      for (const team of [0, 1] as Team[]) {
        const counts = this.targetCounts(team);
        for (const d of Object.keys(counts) as Domain[]) {
          const deficit = counts[d] - this.activeCount(team, d);
          if (deficit > 0 && this.tickets[team] > this.activeAll(team)) {
            const u = this.spawnUnit(team, d);
            if (u && this.rng.chance(0.4)) this.callout(u);
            break;
          }
        }
      }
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

  activeAll(team: Team) { let n = 0; for (const u of this.world.units) if (u.alive && u.team === team && !u.scripted) n++; return n; }

  private sectorOf(x: number, z: number) {
    const w = this.world;
    let best = 'open ground', bd = Infinity;
    for (const p of w.points) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = `Sector ${SECTOR[w.points.indexOf(p)] ?? p.id}`; } }
    return best;
  }

  private callout(u: Unit) {
    const w = this.world;
    const side = u.team === 0 ? 'Allied' : 'Enemy';
    const what = u.domain === 'ground' ? (u.def.cls === 'spaa' ? 'air-defense battery' : 'armored column')
      : u.domain === 'air' ? (u.def.air?.heli ? 'attack helicopter flight' : 'fast movers') : 'surface group';
    const verb = u.domain === 'air' ? 'inbound' : 'advancing';
    w.radio(`${side} ${u.def.short} ${what} ${verb} near ${this.sectorOf(u.pos.x, u.pos.z)}`, u.team, u.team === 0 ? 'info' : 'warn');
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
