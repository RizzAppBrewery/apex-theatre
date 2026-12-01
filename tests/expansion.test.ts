import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { World } from '../src/sim/world/World';
import { MAP_BY_ID } from '../src/data/maps';
import { VEHICLE_BY_ID } from '../src/data/vehicles';
import { WEAPONS } from '../src/data/weapons';
import { getModel } from '../src/render/models';
import { launchFromCarrier, fromCarrierLocal, DECK_Y, LAND_ORIGIN, LAND_ANGLE } from '../src/sim/vehicles/naval/carrier';
import type { Unit } from '../src/sim/world/Unit';

const mkWorld = () => new World(MAP_BY_ID.hormuz, 'noon', 7);
const idle = () => undefined;
const wpn = (u: Unit, id: string) => u.weapons.find((w) => w.def.id === id)!;

describe('expansion units', () => {
  it('every new vehicle builds an articulated model with at least 15 parts', () => {
    for (const id of ['himars', 'chally3', 'leclerc', 'mshorad', 'fa18e', 'ka52', 'mq9', 'b21', 'ssn774', 'cvn78']) {
      const a = getModel(VEHICLE_BY_ID[id], 0);
      expect(a.partCount, id).toBeGreaterThanOrEqual(15);
      expect(a.merged.getAttribute('position').count, id).toBeGreaterThan(100);
    }
  });

  it('a Mk 48 torpedo breaks the keel of a destroyer', () => {
    const w = mkWorld();
    const sub = w.spawn(VEHICLE_BY_ID.ssn774, 0, new Vector3(3600, 0, -1500), 0);
    sub.depthCmd = sub.depth = 25;
    const ddg = w.spawn(VEHICLE_BY_ID.ddg3, 1, new Vector3(3600, 0, 1500), Math.PI / 2);
    for (let i = 0; i < 30; i++) w.step(1 / 60, idle);
    sub.lock = ddg;
    expect(w.tryFire(sub, wpn(sub, 'mk48'))).toBe(true);
    let sunk = false;
    w.bus.on('kill', ({ victim }) => { if (victim === ddg) sunk = true; });
    for (let i = 0; i < 60 * 160 && !sunk; i++) w.step(1 / 60, idle);
    expect(sunk).toBe(true);
  }, 30000);

  it('a deep submarine is hidden from eyes and radar, found by destroyer sonar, and only torpedoes can engage it', () => {
    const w = mkWorld();
    const sub = w.spawn(VEHICLE_BY_ID.ssn774, 1, new Vector3(3600, 0, 0), 0);
    const corvette = w.spawn(VEHICLE_BY_ID.visby, 0, new Vector3(3600, 0, 2000), Math.PI);
    const ddg = w.spawn(VEHICLE_BY_ID.ddg3, 0, new Vector3(3200, 0, -3000), 0);
    expect(w.canSee(corvette, sub)).toBe(true); // surfaced
    sub.depth = sub.depthCmd = 30;
    expect(sub.submerged()).toBe(true);
    expect(w.canSee(corvette, sub)).toBe(false);
    expect(w.canSee(ddg, sub)).toBe(true);
    expect(w.canTarget(WEAPONS.harpoon, sub)).toBe(false);
    expect(w.canTarget(WEAPONS.mk54, sub)).toBe(true);
    // a launch transient gives the boat away
    sub.transient = 5;
    expect(w.canSee(corvette, sub)).toBe(true);
  });

  it('AARGM-ER locks radar emitters and ignores emitter-less armour', () => {
    const w = mkWorld();
    const jet = w.spawn(VEHICLE_BY_ID.fa18e, 0, new Vector3(-2500, 1800, -4000), 0);
    const tank = w.spawn(VEHICLE_BY_ID.t90m, 1, new Vector3(-2500, 0, 2000), 0);
    const aim = new Vector3().subVectors(tank.pos, jet.pos).normalize();
    expect(w.findLockTarget(jet, WEAPONS.aargm, aim, 60)).toBeNull();
    const sam = w.spawn(VEHICLE_BY_ID.pantsir, 1, new Vector3(-2300, 0, 2100), 0);
    expect(w.findLockTarget(jet, WEAPONS.aargm, aim, 60)).toBe(sam);
  });

  it('HIMARS fire mission: GMLRS arcs onto a target the team has spotted', () => {
    const w = mkWorld();
    const h = w.spawn(VEHICLE_BY_ID.himars, 0, new Vector3(-3600, 0, -3500), 0);
    const target = w.spawn(VEHICLE_BY_ID.m2a4, 1, new Vector3(-3000, 0, 2500), Math.PI);
    w.spawn(VEHICLE_BY_ID.cv9040, 0, new Vector3(-3000, 0, 2100), 0); // forward observer
    for (let i = 0; i < 70; i++) w.step(1 / 60, idle);
    expect(w.teamSpotted[0].has(target)).toBe(true);
    const lock = w.findLockTarget(h, WEAPONS.gmlrs, new Vector3(0, 0.5, 1).normalize(), 180);
    expect(lock).toBe(target);
    h.lock = lock;
    let peak = 0, hit = false;
    w.bus.on('report', () => undefined);
    const hp0 = target.totalModuleHealth();
    expect(w.tryFire(h, wpn(h, 'gmlrs'))).toBe(true);
    for (let i = 0; i < 60 * 40; i++) {
      w.step(1 / 60, idle);
      for (let j = 0; j < w.missiles.count; j++) peak = Math.max(peak, w.missiles.items[j].pos.y);
      if (!target.alive || target.totalModuleHealth() < hp0) { hit = true; break; }
    }
    expect(peak).toBeGreaterThan(1500); // ballistic arc, not a flat shot
    expect(hit).toBe(true);
  }, 30000);

  it('carrier jets catapult off the deck, trap on the wire, rearm and relaunch', () => {
    const w = mkWorld();
    const cvn = w.spawn(VEHICLE_BY_ID.cvn78, 0, new Vector3(3600, 0, -1500), 0);
    const jet = w.spawn(VEHICLE_BY_ID.fa18e, 0, new Vector3(0, 1000, 0), 0);
    launchFromCarrier(jet, cvn);
    expect(jet.pos.y).toBeGreaterThan(DECK_Y);
    for (let i = 0; i < 60 * 8; i++) { jet.controls.throttle = 1; jet.controls.aim.set(0, 0.2, 1).normalize(); w.step(1 / 60, idle); }
    expect(jet.cat).toBe(-1);
    expect(jet.alive).toBe(true);
    expect(jet.speed).toBeGreaterThan(jet.def.air!.stall);
    expect(jet.pos.y).toBeGreaterThan(30);
    // set up on short final, lined up with the angled deck, just above the wires
    const sa = Math.sin(LAND_ANGLE), ca = Math.cos(LAND_ANGLE);
    fromCarrierLocal(cvn, new Vector3(LAND_ORIGIN.x - sa * 5, DECK_Y + 3, LAND_ORIGIN.z - ca * 5), jet.pos);
    jet.heading = cvn.heading + LAND_ANGLE;
    jet.quat.setFromAxisAngle(new Vector3(0, 1, 0), jet.heading);
    jet.speed = 70;
    jet.vel.set(Math.sin(jet.heading) * 70, -3, Math.cos(jet.heading) * 70);
    wpn(jet, 'aim120d').ammo = 0;
    for (let i = 0; i < 20 && jet.trap < 0; i++) { jet.controls.throttle = 0.2; jet.controls.aim.set(Math.sin(jet.heading), -0.05, Math.cos(jet.heading)).normalize(); w.step(1 / 60, idle); }
    expect(jet.trap).toBeGreaterThanOrEqual(0);
    expect(jet.alive).toBe(true);
    for (let i = 0; i < 60 * 8; i++) w.step(1 / 60, idle);
    expect(wpn(jet, 'aim120d').ammo).toBe(4);
    expect(jet.cat).toBeGreaterThanOrEqual(0);
  });
});
