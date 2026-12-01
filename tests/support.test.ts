import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { World } from '../src/sim/world/World';
import { MAP_BY_ID } from '../src/data/maps';
import { VEHICLE_BY_ID } from '../src/data/vehicles';
import { WEAPONS } from '../src/data/weapons';
import { AIController } from '../src/sim/ai/AI';
import { CALL_IN_BY_ID } from '../src/sim/support/Support';
import type { Unit } from '../src/sim/world/Unit';

const mkWorld = () => new World(MAP_BY_ID.hormuz, 'noon', 11);
const idle = () => undefined;
const run = (w: World, sec: number, until?: () => boolean) => {
  for (let i = 0; i < sec * 60; i++) { w.step(1 / 60, idle); if (until?.()) return true; }
  return false;
};
/** totalModuleHealth is a 0..1 fraction */
const hurt = (u: Unit, hp0: number) => !u.alive || u.totalModuleHealth() < hp0 - 1e-3;

describe('tactical support', () => {
  it('earns Tactical Score from the player\'s own kills and spends it on call-ins', () => {
    const w = mkWorld();
    const me = w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-2300, 0, -2900), 0);
    me.isPlayer = true;
    const foe = w.spawn(VEHICLE_BY_ID.m2a4, 1, new Vector3(-2300, 0, -2700), Math.PI);
    w.step(1 / 60, idle);
    expect(w.support.canCall(0, 'awacs')).toBe(false);
    w.onKill(foe, me, 'test');
    expect(w.support.score[0]).toBeGreaterThan(40);
    w.support.score[0] = 1000;
    expect(w.support.awacs(0)).toBe(true);
    expect(w.support.score[0]).toBe(1000 - CALL_IN_BY_ID.awacs.cost);
    expect(w.support.awacs(0)).toBe(false); // on cooldown
  });

  it('a Switchblade flown onto a tank roof penetrates it', () => {
    const w = mkWorld();
    const me = w.spawn(VEHICLE_BY_ID.cv9040, 0, new Vector3(-2300, 0, -2900), 0);
    const tank = w.spawn(VEHICLE_BY_ID.t90m, 1, new Vector3(-2300, 0, -2500), Math.PI);
    w.step(1 / 60, idle);
    const hp0 = tank.totalModuleHealth();
    const m = w.support.launchFpv(me, true)!;
    expect(m).toBeTruthy();
    let peak = 0;
    const dir = new Vector3();
    const hit = run(w, 40, () => {
      // operator: climb to ~120 m, then dive steeply onto the roof
      const flat = Math.hypot(tank.pos.x - m.pos.x, tank.pos.z - m.pos.z);
      peak = Math.max(peak, m.pos.y - tank.pos.y);
      if (flat > 140) dir.set(tank.pos.x - m.pos.x, 0, tank.pos.z - m.pos.z).normalize().setY(m.pos.y - tank.pos.y < 120 ? 0.5 : 0).normalize();
      else dir.subVectors(tank.pos, m.pos).add(new Vector3(0, 1.5, 0)).normalize();
      if (m.alive) w.support.steerFpv(m, dir);
      return hurt(tank, hp0);
    });
    expect(peak).toBeGreaterThan(60);
    expect(hit).toBe(true);
  }, 30000);

  it('155 mm barrage: twelve Excalibur rounds whistle in on the grid point', () => {
    const w = mkWorld();
    const me = w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-2300, 0, -2900), 0);
    // a mechanised platoon laagered up: five Bradleys 12 m apart
    const ifvs = [0, 1, 2, 3, 4].map((i) => w.spawn(VEHICLE_BY_ID.m2a4, 1, new Vector3(-1800 + (i % 3) * 12, 0, Math.floor(i / 3) * 12), 0));
    const hp0 = ifvs.map((u) => u.totalModuleHealth());
    let whistles = 0, launches = 0;
    w.bus.on('incoming', () => whistles++);
    w.bus.on('missileLaunch', ({ m }) => { if (m.weapon === WEAPONS.excalibur) launches++; });
    expect(w.support.barrage(me, -1788, 6, true)).toBe(true);
    run(w, 20);
    expect(launches).toBe(12);
    expect(whistles).toBe(12);
    expect(ifvs.some((u, i) => hurt(u, hp0[i]))).toBe(true);
    expect(w.support.shells.length).toBe(0);
  }, 30000);

  it('AWACS sweep reveals stealth jets and deep submarines for 30 s', () => {
    const w = mkWorld();
    w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-2300, 0, -2900), 0);
    const su57 = w.spawn(VEHICLE_BY_ID.su57, 1, new Vector3(-500, 6000, 3800), Math.PI);
    const sub = w.spawn(VEHICLE_BY_ID.ssn774, 1, new Vector3(3600, 0, 3000), Math.PI);
    sub.depth = sub.depthCmd = 60;
    // with our early-warning radar site knocked out, nothing sees that far
    for (const r of w.structures.radars(0)) r.alive = false;
    w.updateSpotting();
    expect(w.teamSpotted[0].has(su57)).toBe(false);
    expect(w.teamSpotted[0].has(sub)).toBe(false);
    w.support.awacs(0, true);
    expect(w.teamSpotted[0].has(su57)).toBe(true);
    expect(w.teamSpotted[0].has(sub)).toBe(true);
    run(w, 31);
    w.updateSpotting();
    expect(w.teamSpotted[0].has(sub)).toBe(false);
  }, 30000);

  it('laser airstrike: the jet flies in, drops a GBU-12 on the lased tank, and leaves without costing tickets', () => {
    const w = mkWorld();
    const lazer = w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-1800, 0, -400), 0);
    const tank = w.spawn(VEHICLE_BY_ID.t90m, 1, new Vector3(-1800, 0, 600), Math.PI);
    w.step(1 / 60, idle);
    expect(w.canSee(lazer, tank)).toBe(true);
    const hp0 = tank.totalModuleHealth();
    const jet = w.support.strike(lazer, tank, tank.pos.clone(), true)!;
    expect(jet.scripted).toBe(true);
    let bombs = 0;
    w.bus.on('missileLaunch', ({ m }) => { if (m.weapon === WEAPONS.gbu12) bombs++; });
    let lased = false;
    const hit = run(w, 120, () => { if (tank.rwr.laser > 0) lased = true; return hurt(tank, hp0); });
    expect(bombs).toBe(1);
    expect(lased).toBe(true); // the target's laser warner saw the designator
    expect(hit).toBe(true);
    run(w, 40);
    expect(w.units.includes(jet)).toBe(false);
    expect(w.support.strikes.length).toBe(0);
  }, 30000);

  it('ECM: a radiating jammer shortens radar lock range, breaks tracks, and draws anti-radiation missiles', () => {
    const w = mkWorld();
    // 40 km: inside the F-35's radar range on a Typhoon (~59 km) until the Typhoon's jammer denies range (~38 km)
    const f35 = w.spawn(VEHICLE_BY_ID.f35a, 0, new Vector3(0, 8000, -20000), 0);
    const su = w.spawn(VEHICLE_BY_ID.typhoon, 1, new Vector3(0, 8000, 20000), Math.PI);
    w.step(1 / 60, idle);
    const aim = new Vector3().subVectors(su.pos, f35.pos).normalize();
    expect(w.findLockTarget(f35, WEAPONS.aim120d, aim, 30)).toBe(su);
    su.ecmOn = true;
    expect(w.findLockTarget(f35, WEAPONS.aim120d, aim, 30)).toBeNull();
    // jammed radar on the victim side (noise falls off to nothing at 25 km)
    w.updateJamming();
    expect(f35.jammed).toBe(0);
    su.pos.z = -10000;
    w.updateJamming();
    expect(f35.jammed).toBeGreaterThan(0.3);
    // home-on-jam: anti-radiation seekers ignore silent armour but home on anything radiating a jammer
    const tank = w.spawn(VEHICLE_BY_ID.t90m, 1, new Vector3(-3000, 0, 0), 0);
    expect(w.canTarget(WEAPONS.aargm, tank)).toBe(false);
    tank.ecmOn = true;
    expect(w.canTarget(WEAPONS.aargm, tank)).toBe(true);
    // track breaks: AMRAAMs fired at a jamming fighter from long range lose lock some of the time
    let broken = 0;
    for (let k = 0; k < 12; k++) {
      const ww = new World(MAP_BY_ID.hormuz, 'noon', 100 + k);
      const a = ww.spawn(VEHICLE_BY_ID.f35a, 0, new Vector3(0, 6000, -6000), 0);
      const b = ww.spawn(VEHICLE_BY_ID.typhoon, 1, new Vector3(0, 6000, 14000 - 6000), Math.PI);
      b.ecmOn = true;
      const m = ww.spawnMissile(a, WEAPONS.aim120d, a.pos.clone().add(new Vector3(0, -2, 20)), new Vector3(0, 0, 400), b)!;
      for (let i = 0; i < 60 * 12 && m.alive; i++) { ww.step(1 / 60, idle); if (m.decoyed) { broken++; break; } }
    }
    expect(broken).toBeGreaterThan(0);
    expect(broken).toBeLessThan(12);
  }, 60000);

  it('laser warning: lased AI armour pops thermal smoke, and smoke blinds the designator', () => {
    const w = mkWorld();
    const ai = new AIController(w, 'ace', 3);
    const lazer = w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-1800, 0, -400), 0);
    const tank = w.spawn(VEHICLE_BY_ID.t90m, 1, new Vector3(-1800, 0, 600), Math.PI);
    w.step(1 / 60, idle);
    const charges = tank.smokeCharges;
    w.lase(lazer, tank, 3);
    expect(tank.rwr.laser).toBeGreaterThan(0);
    expect(Math.abs(tank.rwr.laserBearing - Math.PI)).toBeLessThan(0.05); // the emitter is due "south" of it
    let popped = false;
    // the AI reacts on its next think; each fresh warning is another chance (skill-dependent)
    for (let k = 0; k < 40 && !popped; k++) {
      w.lase(lazer, tank, 3);
      w.step(1 / 60, ai.step);
      popped = tank.smokeCharges < charges;
      if (!popped && tank.ai) { tank.ai.lwrReacted = false; tank.rwr.laser = 0; }
    }
    expect(popped).toBe(true);
    run(w, 1);
    expect(w.smokeBlocks(lazer.pos, tank.pos)).toBe(true);
    expect(w.canSee(lazer, tank)).toBe(false);
  }, 30000);
});
