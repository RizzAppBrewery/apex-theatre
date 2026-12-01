import { Vector3 } from 'three';
import type { World } from './World';
import type { Team, Trackable, Unit } from './Unit';

/**
 * Fixed battlefield installations, one set per team:
 *  - a coastal / hilltop **radar tower** that gives its side early warning (spots enemy aircraft and ships out to
 *    24 km, and ground units within 6 km, from the top of its mast);
 *  - a **fuel depot** of three storage tanks. A tank that is holed burns and then detonates a moment later; the
 *    fireball damages the tanks around it, so one good hit can chain through the whole farm. Every tank lost costs
 *    tickets, and a side whose depot is gone bleeds a ticket every 20 s for the rest of the battle.
 * They are Trackable so AI guns can lay on them.
 */
export type StructureKind = 'radar' | 'fueltank';

export const RADAR_AIR_RANGE = 24000;
export const RADAR_GROUND_RANGE = 6000;
const HP: Record<StructureKind, number> = { radar: 900, fueltank: 420 };
const SIZE: Record<StructureKind, { r: number; h: number }> = { radar: { r: 4.2, h: 32 }, fueltank: { r: 7.5, h: 11 } };

let NEXT = 1;

export class Structure implements Trackable {
  readonly id = NEXT++;
  readonly vel = new Vector3();
  readonly domain = 'ground' as const;
  readonly r: number;
  readonly h: number;
  readonly maxHp: number;
  hp: number;
  alive = true;
  /** holed and burning: detonates at this sim time (fuel tanks) */
  detonateAt = -1;
  destroyedAt = -1;
  lastHitBy: Unit | null = null;
  constructor(readonly kind: StructureKind, readonly team: Team, readonly pos: Vector3, readonly heading: number) {
    this.r = SIZE[kind].r;
    this.h = SIZE[kind].h;
    this.maxHp = this.hp = HP[kind];
  }
  irSig() { return this.alive ? 0.6 : 2; }
  get label() { return this.kind === 'radar' ? 'Radar site' : 'Fuel tank'; }
}

export interface StructureEvent { s: Structure; by: Unit | null; depotLost: boolean }

const _p = new Vector3(), _q = new Vector3();

export class StructureField {
  readonly list: Structure[] = [];
  private bleed = 20;

  constructor(readonly world: World) {
    const map = world.map;
    for (const team of [0, 1] as Team[]) {
      const sp = map.spawns[team].ground;
      if (!sp) continue;
      const r = this.placeRadar(sp.x, sp.z, team);
      if (r) this.list.push(new Structure('radar', team, r, 0));
      const d = this.placeDepot(sp.x, sp.z, sp.heading);
      if (d) {
        // three tanks in a triangle, 22 m apart
        for (let k = 0; k < 3; k++) {
          const a = sp.heading + (k * Math.PI * 2) / 3;
          const x = d.x + Math.sin(a) * 12.7, z = d.z + Math.cos(a) * 12.7;
          this.list.push(new Structure('fueltank', team, new Vector3(x, world.terrain.heightAt(x, z), z), a));
        }
      }
    }
  }

  /** Highest dry ground within 1.8 km of the spawn, preferring sites that overlook the sea. */
  private placeRadar(cx: number, cz: number, team: Team): Vector3 | null {
    const T = this.world.terrain;
    let best: Vector3 | null = null, bestScore = -Infinity;
    for (let r = 300; r <= 1800; r += 150) {
      for (let a = 0; a < 24; a++) {
        const ang = (a / 24) * Math.PI * 2 + team * 0.13;
        const x = cx + Math.sin(ang) * r, z = cz + Math.cos(ang) * r;
        const h = T.heightAt(x, z);
        if (h < 4 || T.buildingTopAt(x, z) > -Infinity || this.nearPoint(x, z, 1.2)) continue;
        let sea = 0;
        if (this.world.map.hasSea) for (let k = 0; k < 8; k++) if (T.heightAt(x + Math.sin(k * 0.785) * 700, z + Math.cos(k * 0.785) * 700) < 0) sea++;
        const flat = this.slope(x, z);
        if (flat > 0.35) continue;
        const score = h + sea * 12 - r * 0.004;
        if (score > bestScore) { bestScore = score; best = new Vector3(x, h, z); }
      }
    }
    return best;
  }

  /** Flat, dry, open ground ~350 m behind the spawn. */
  private placeDepot(cx: number, cz: number, heading: number) {
    const T = this.world.terrain;
    let best: { x: number; z: number } | null = null, bestScore = Infinity;
    for (let r = 200; r <= 900; r += 50) {
      for (let a = -6; a <= 6; a++) {
        const ang = heading + Math.PI + a * 0.18;
        const x = cx + Math.sin(ang) * r, z = cz + Math.cos(ang) * r;
        const h = T.heightAt(x, z);
        if (h < 3 || this.nearPoint(x, z, 1.4)) continue;
        let blocked = false;
        for (let k = 0; k < 8 && !blocked; k++) blocked = T.buildingTopAt(x + Math.sin(k * 0.785) * 22, z + Math.cos(k * 0.785) * 22) > -Infinity;
        if (blocked) continue;
        const score = this.slope(x, z) * 1000 + Math.abs(r - 350) * 0.05 + Math.abs(a) * 0.5;
        if (score < bestScore) { bestScore = score; best = { x, z }; }
      }
    }
    return best;
  }

  private slope(x: number, z: number) {
    const T = this.world.terrain;
    const h = T.heightAt(x, z);
    let m = 0;
    for (let k = 0; k < 6; k++) m = Math.max(m, Math.abs(T.heightAt(x + Math.sin(k * 1.047) * 16, z + Math.cos(k * 1.047) * 16) - h) / 16);
    return m;
  }

  private nearPoint(x: number, z: number, k: number) {
    return this.world.points.some((p) => Math.hypot(p.x - x, p.z - z) < p.r * k);
  }

  radars(team: Team) { return this.list.filter((s) => s.kind === 'radar' && s.team === team && s.alive); }
  depotAlive(team: Team) { return this.list.some((s) => s.kind === 'fueltank' && s.team === team && s.alive); }
  depotTanks(team: Team) { return this.list.filter((s) => s.kind === 'fueltank' && s.team === team); }

  /** First structure the segment a→b passes through (vertical cylinder), with its entry fraction. */
  intersect(a: Vector3, b: Vector3, out: { t: number }): Structure | null {
    let best: Structure | null = null, bestT = Infinity;
    const dx = b.x - a.x, dz = b.z - a.z;
    const L2 = dx * dx + dz * dz;
    for (const s of this.list) {
      if (Math.min(a.y, b.y) > s.pos.y + s.h || Math.max(a.y, b.y) < s.pos.y - 1) continue;
      // radar: the mast is a slim lattice, only the top cabin is wide; fuel tank: full cylinder
      const ox = a.x - s.pos.x, oz = a.z - s.pos.z;
      // closest approach of the segment to the axis in plan
      const t = L2 > 1e-9 ? Math.max(0, Math.min(1, -(ox * dx + oz * dz) / L2)) : 0;
      const cx = ox + dx * t, cz = oz + dz * t;
      const d2 = cx * cx + cz * cz;
      const y = a.y + (b.y - a.y) * t - s.pos.y;
      const rr = s.kind === 'radar' ? (y > s.h - 7 ? s.r : 1.8 + 1.2 * (1 - y / s.h)) : s.r;
      if (d2 > rr * rr || y < -1 || y > s.h) continue;
      // back off to the cylinder wall
      const back = L2 > 1e-9 ? Math.sqrt(Math.max(0, rr * rr - d2) / L2) : 0;
      const te = Math.max(0, t - back);
      if (te < bestT) { bestT = te; best = s; }
    }
    if (best) out.t = bestT;
    return best;
  }

  /** Direct hit from a round or warhead. */
  hit(s: Structure, dmg: number, by: Unit | null) {
    if (!s.alive) return;
    s.hp -= dmg;
    s.lastHitBy = by ?? s.lastHitBy;
    if (s.hp <= 0) this.destroy(s, by);
  }

  /** Blast from an explosion at `pos` (kg TNT). */
  blast(pos: Vector3, kg: number, by: Unit | null) {
    const R = 8 + 6 * Math.cbrt(kg);
    for (const s of this.list) {
      if (!s.alive) continue;
      // nearest point of the structure's axis (scratch distinct from the one callers pass in as `pos`)
      _q.copy(s.pos);
      _q.y = Math.min(Math.max(pos.y, s.pos.y), s.pos.y + s.h);
      const d = Math.max(0, Math.hypot(pos.x - _q.x, pos.z - _q.z) - s.r) + Math.abs(pos.y - _q.y) * 0.5;
      if (d > R) continue;
      this.hit(s, 60 * Math.pow(kg, 0.7) * (1 - d / R), by);
    }
  }

  private destroy(s: Structure, by: Unit | null) {
    const w = this.world;
    s.alive = false;
    s.hp = 0;
    s.destroyedAt = w.time;
    if (s.kind === 'fueltank') {
      // the ruptured tank burns, then the vapour goes up
      s.detonateAt = w.time + 0.5 + w.rng.range(0, 0.9);
    } else {
      w.explode(_p.copy(s.pos).setY(s.pos.y + s.h - 4), 40, by, 'Radar site', false);
    }
    const depotLost = s.kind === 'fueltank' && !this.depotAlive(s.team);
    w.bus.emit('structure', { s, by, depotLost });
    const own = s.team === 0;
    if (s.kind === 'radar') w.radio(own ? 'Our early-warning radar is down. We are blind beyond visual range' : 'Enemy radar site destroyed. Their early warning is gone', -1, own ? 'bad' : 'good');
    else if (depotLost) w.radio(own ? 'Fuel depot destroyed. Our reinforcements are running dry' : 'Enemy fuel depot is burning. Their reserve is bleeding out', -1, own ? 'bad' : 'good');
  }

  step(dt: number) {
    const w = this.world;
    for (const s of this.list) {
      if (s.detonateAt > 0 && w.time >= s.detonateAt) {
        s.detonateAt = -1;
        // fuel-air fireball: chains into neighbouring tanks through the blast
        w.explode(_p.copy(s.pos).setY(s.pos.y + s.h * 0.6), 320, s.lastHitBy, 'Fuel depot', false);
      }
    }
    this.bleed -= dt;
    if (this.bleed <= 0) {
      this.bleed = 20;
      for (const team of [0, 1] as Team[]) if (this.depotTanks(team).length && !this.depotAlive(team)) w.bus.emit('fuelBleed', { team });
    }
  }
}
