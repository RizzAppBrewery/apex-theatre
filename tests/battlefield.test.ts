import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { World } from '../src/sim/world/World';
import { MAP_BY_ID } from '../src/data/maps';
import { VEHICLE_BY_ID } from '../src/data/vehicles';
import { MAX_WRECKS } from '../src/sim/world/Wrecks';
import { SHELLS } from '../src/data/weapons';

const idle = () => undefined;
const run = (w: World, sec: number) => { for (let i = 0; i < sec * 60; i++) w.step(1 / 60, idle); };

describe('battlefield persistence', () => {
  it('a knocked-out Bradley stays as a wreck that blocks sight lines and stops tank rounds', () => {
    const w = new World(MAP_BY_ID.hormuz, 'noon', 11);
    w.weather.dynamic = false;
    const me = w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-1800, 0, -400), 0);
    const tank = w.spawn(VEHICLE_BY_ID.t90m, 1, new Vector3(-1800, 0, 600), Math.PI);
    tank.holdFire = me.holdFire = true;
    w.step(1 / 60, idle);
    expect(w.canSee(me, tank)).toBe(true);
    // a Bradley brews up 14 m in front of the T-90
    const ifv = w.spawn(VEHICLE_BY_ID.m2a4, 1, new Vector3(-1800, 0, 586), Math.PI / 2);
    w.step(1 / 60, idle);
    ifv.alive = false;
    w.onKill(ifv, me, 'test');
    expect(w.wrecks.list.length).toBe(1);
    expect(w.wrecks.list[0].solid).toBe(false);
    run(w, 47);
    expect(w.units.includes(ifv)).toBe(false);
    const wk = w.wrecks.list[0];
    expect(wk.solid).toBe(true);
    // hull-down behind the hulk: the T-90 is out of sight
    expect(w.canSee(me, tank)).toBe(false);
    // and a round fired straight at it strikes the wreck instead
    const hp0 = tank.totalModuleHealth();
    let hitWreck = false;
    w.bus.on('impact', ({ pos, kind }) => {  if (kind === 'armor' && pos.distanceTo(wk.pos) < 6) hitWreck = true; });
    const gun = me.weapons.find((x) => x.mount.slot === 'primary')!;
    const muzzle = me.pos.clone().add(new Vector3(0, 2.4, 4));
    const aim = tank.pos.clone().setY(tank.pos.y + 1.2 + 1.8).sub(muzzle) // +1.8 m: drop over 1 km.normalize();
    w.fireShell(me, gun, SHELLS[gun.def.shells![0]], muzzle, aim);
    run(w, 2);
    expect(hitWreck).toBe(true);
    expect(tank.totalModuleHealth()).toBeCloseTo(hp0, 5);
  }, 30000);

  it('keeps only the newest wrecks', () => {
    const w = new World(MAP_BY_ID.hormuz, 'noon', 3);
    for (let i = 0; i < MAX_WRECKS + 6; i++) {
      const u = w.spawn(VEHICLE_BY_ID.t90m, 1, new Vector3(-2000 + i * 20, 0, -2000), 0);
      u.alive = false;
      w.onKill(u, null, 'test');
    }
    expect(w.wrecks.list.length).toBe(MAX_WRECKS);
    expect(w.wrecks.list[0].id).toBe(w.units[6].id);
  });
});

describe('installations', () => {
  it('every theatre has a radar site and a three-tank fuel depot per side, on dry ground', () => {
    for (const id of ['hormuz', 'fjord', 'metro', 'alpine']) {
      const w = new World(MAP_BY_ID[id], 'noon', 5);
      for (const team of [0, 1] as const) {
        expect(w.structures.radars(team).length, `${id} radar ${team}`).toBe(1);
        expect(w.structures.depotTanks(team).length, `${id} depot ${team}`).toBe(3);
      }
      for (const st of w.structures.list) expect(w.terrain.heightAt(st.pos.x, st.pos.z)).toBeGreaterThan(2);
    }
  });

  it('one heavy hit on a fuel tank chains through the depot and drains tickets', async () => {
    const { BattleDirector } = await import('../src/sim/ai/BattleDirector');
    const w = new World(MAP_BY_ID.hormuz, 'noon', 11);
    const dir = new BattleDirector(w, { scale: 8, domains: ['ground'], reserve: [20, 20], timeLimit: 0, pools: [null, null] }, 3);
    const t0 = dir.tickets[1];
    const tanks = w.structures.depotTanks(1);
    const events: string[] = [];
    w.bus.on('structure', ({ s, depotLost }) => events.push(`${s.kind}${depotLost ? ':lost' : ''}`));
    // a 2000 lb-class bomb on the first tank's roof
    w.explode(tanks[0].pos.clone().setY(tanks[0].pos.y + 11), 90, null, 'test', false);
    expect(tanks[0].alive).toBe(false);
    run(w, 6);
    expect(tanks.every((t) => !t.alive)).toBe(true);
    expect(events.filter((e) => e.startsWith('fueltank')).length).toBe(3);
    expect(events).toContain('fueltank:lost');
    dir.step(1 / 60);
    expect(dir.tickets[1]).toBeLessThanOrEqual(t0 - 18);
    // no depot: a ticket every 20 s
    const t1 = dir.tickets[1];
    for (let i = 0; i < 60 * 21; i++) w.step(1 / 60, idle);
    expect(dir.tickets[1]).toBeLessThan(t1);
  }, 30000);

  it('a radar site spots aircraft far beyond eyesight until it is knocked down', () => {
    const w = new World(MAP_BY_ID.hormuz, 'noon', 11);
    const radar = w.structures.radars(0)[0];
    w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-2300, 0, -2900), 0);
    const jet = w.spawn(VEHICLE_BY_ID.typhoon, 1, new Vector3(radar.pos.x + 3000, 3000, radar.pos.z + 9000), Math.PI); // ~9.5 km: well beyond eyesight (6 km), inside the radar's reach on a 0.5 m² Typhoon;
    w.updateSpotting();
    expect(w.teamSpotted[0].has(jet)).toBe(true);
    // shells on the mast until it falls
    for (let i = 0; i < 40 && radar.alive; i++) w.explode(radar.pos.clone().setY(radar.pos.y + 28), 11, null, 'test', false);
    expect(radar.alive).toBe(false);
    w.updateSpotting();
    expect(w.teamSpotted[0].has(jet)).toBe(false);
  });
});
