import { reserveFor } from '../src/sim/ai/BattleDirector';
import { describe, it, expect } from 'vitest';
import {
  newConquest, loadConquest, attackable, sectorSetup, applyConquest, perksFor, openingPoints, SECTORS, SECTOR_BY_ID, type ConquestState,
} from '../src/game/conquest';
import type { BattleResult, BattleSetup } from '../src/game/types';
import { defaultSave } from '../src/core/SaveSystem';
import { World } from '../src/sim/world/World';
import { MAP_BY_ID } from '../src/data/maps';
import { VEHICLE_BY_ID } from '../src/data/vehicles';
import { Vector3 } from 'three';

const result = (setup: BattleSetup, outcome: BattleResult['outcome'], kills = 6): BattleResult => ({
  setup, outcome, kills: { ground: kills, air: 0, naval: 0 }, deaths: 0, credits: 0, xp: 0, stars: 0, time: 600, longestKill: 0, bvr: 0,
  intercepts: 0, apsSaves: 0, captures: 0, shipsSunk: 0, structures: 0, supportKills: 0, storm: false, aircraftDowned: 0, vehiclesUsed: [], swaps: 0,
});
const group = { ground: 'm1a2sep3', air: 'a10c', naval: 'visby' };
const fight = (st: ConquestState, id: string, outcome: BattleResult['outcome']) => applyConquest(st, result(sectorSetup(st, id, { quality: 'medium', group }), outcome));

describe('Dynamic Conquest', () => {
  it('opens with our HQ against five enemy sectors, and only bordering sectors can be attacked', () => {
    const st = newConquest(42);
    expect(SECTORS.length).toBe(6);
    expect(SECTORS.filter((s) => st.owner[s.id] === 0).map((s) => s.id)).toEqual(['kestrel']);
    expect(attackable(st).sort()).toEqual(['fjords', 'strait']);
    // links are symmetric
    for (const s of SECTORS) for (const l of s.links) expect(SECTOR_BY_ID[l].links).toContain(s.id);
  });

  it('builds a sector battle with both sides\' perks, the attacker\'s reserve bonus and sea domains only where there is sea', () => {
    const st = newConquest(42);
    const s = sectorSetup(st, 'strait', { quality: 'medium', group });
    expect(s.mode).toBe('conquest');
    expect(s.map).toBe('hormuz');
    expect(s.conquest!.kind).toBe('attack');
    expect(s.conquest!.perks).toEqual(['command']);
    expect(s.conquest!.enemyPerks).toContain('depot');
    // Intense scale (44 active), base reserve 80 % of the 78-vehicle preset; enemy holds the depot (+25 %) and the
    // port (+4) but we attack (+30 %)
    expect(s.scale).toBe(44);
    const base = Math.round(reserveFor(44) * 0.8);
    expect(s.reserve[0]).toBe(Math.round(base * 1.3));
    expect(s.reserve[1]).toBe(Math.round((base + 4) * 1.25));
    expect(s.domains).toContain('naval');
    const alp = sectorSetup({ ...st, owner: { ...st.owner, kestrel: 1 } }, 'kestrel', { quality: 'medium', group });
    expect(alp.domains).not.toContain('naval');
    expect(alp.group.naval).toBeUndefined();
  });

  it('a won assault captures the sector and its perk; a lost defence gives it back', () => {
    const st = newConquest(7);
    const o = fight(st, 'strait', 'victory');
    expect(o.won && o.flipped).toBe(true);
    expect(st.owner.strait).toBe(0);
    expect(perksFor(st, 0)).toContain('radar');
    expect(st.turn).toBe(2);
    expect(o.bonus).toBe(600);
    // force a counter-attack on it and lose the defence
    st.pending = 'strait';
    expect(attackable(st)).toEqual([]);
    const d = fight(st, 'strait', 'defeat');
    expect(d.flipped).toBe(true);
    expect(st.owner.strait).toBe(1);
    expect(st.log.map((l) => `${l.kind}:${l.won}`)).toEqual(['attack:true', 'defend:false']);
  });

  it('the enemy counter-attacks sometimes, more often when strong; taking Red Command wins the theatre', () => {
    let counters = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const st = newConquest(seed);
      st.strength[1] = 100;
      if (fight(st, 'strait', 'victory').counter) counters++;
    }
    expect(counters).toBeGreaterThan(5);
    expect(counters).toBeLessThan(40);
    const st = newConquest(3);
    for (const id of ['strait', 'harbor']) { fight(st, id, 'victory'); st.pending = null; }
    const end = fight(st, 'redcmd', 'victory');
    expect(end.done).toBe(0);
    expect(st.done).toBe(0);
    expect(end.bonus).toBeGreaterThanOrEqual(5000);
    expect(attackable(st)).toEqual([]);
  });

  it('losing the HQ ends the campaign; a withdrawal counts as a defeat', () => {
    const st = newConquest(5);
    st.pending = 'kestrel';
    const o = fight(st, 'kestrel', 'quit');
    expect(o.won).toBe(false);
    expect(st.done).toBe(1);
  });

  it('survives a save round-trip and rejects junk', () => {
    const save = defaultSave();
    const st = newConquest(9);
    fight(st, 'fjords', 'victory');
    save.conquest = st;
    const back = loadConquest(JSON.parse(JSON.stringify(save)).conquest);
    expect(back).toEqual(st);
    expect(loadConquest(null)).toBeNull();
    expect(loadConquest({ version: 1, turn: 'x' })).toBeNull();
    expect(loadConquest({ ...st, owner: { kestrel: 0 } })).toBeNull();
  });

  it('the defender opens holding the objectives on its own half', () => {
    const m = MAP_BY_ID.hormuz;
    const sp: [{ x: number; z: number }, { x: number; z: number }] = [m.spawns[0].ground!, m.spawns[1].ground!];
    const own = openingPoints(m.points, sp, 1);
    expect(own.filter((o) => o === 1).length).toBe(Math.ceil(m.points.length / 2));
    expect(own.filter((o) => o === 0).length).toBe(0);
    // every point it holds is nearer its own spawn than ours
    m.points.forEach((p, i) => { if (own[i] === 1) expect(Math.hypot(p.x - sp[1].x, p.z - sp[1].z)).toBeLessThan(Math.hypot(p.x - sp[0].x, p.z - sp[0].z) + 1500); });
  });

  it('sector perks change call-in cooldowns in battle', () => {
    const w = new World(MAP_BY_ID.hormuz, 'noon', 3);
    const me = w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-2300, 0, -2900), 0);
    w.support.cooldownMul[0].barrage = 0.6;
    w.support.score[0] = 1000;
    expect(w.support.barrage(me, -1800, 0)).toBe(true);
    expect(w.support.cooldownLeft(0, 'barrage')).toBeCloseTo(36, 3);
  });
});
