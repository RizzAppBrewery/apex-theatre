import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { World } from '../src/sim/world/World';
import { MAP_BY_ID } from '../src/data/maps';
import { VEHICLE_BY_ID } from '../src/data/vehicles';
import { AIController } from '../src/sim/ai/AI';
import { BattleDirector } from '../src/sim/ai/BattleDirector';
import { resolveImpact } from '../src/sim/damage/DamageModel';
import { Rng } from '../src/core/math';

const mkWorld = () => new World(MAP_BY_ID.hormuz, 'noon', 42);
const noAI = () => {};

describe('damage model', () => {
  it('APFSDS penetrates side armor and damages internal modules via spall', () => {
    const w = mkWorld();
    const t = w.spawn(VEHICLE_BY_ID.t90m, 1, new Vector3(-2000, 0, 0), 0);
    const origin = t.pos.clone().add(new Vector3(30, 1.4, 0));
    const rep = resolveImpact(t, origin, new Vector3(-1, 0, 0), 60, { kind: 'KE', pen: 700, dmg: 260, explosive: 0, label: 'APFSDS' }, new Rng(1), null, 0)!;
    expect(rep).not.toBeNull();
    expect(rep.face).toBe('side');
    expect(rep.result).toBe('pen');
    expect(rep.spall.length).toBeGreaterThan(5);
    expect(rep.damaged.length).toBeGreaterThan(0);
  });
  it('frontal KE shot on M1A2 glacis does not penetrate', () => {
    const w = mkWorld();
    const t = w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-2000, 0, 0), 0);
    const rep = resolveImpact(t, t.pos.clone().add(new Vector3(0, 1.2, 40)), new Vector3(0, 0, -1), 80, { kind: 'KE', pen: 680, dmg: 260, explosive: 0, label: 'APFSDS' }, new Rng(2), null, 0)!;
    expect(rep.face).toBe('front');
    expect(rep.result).not.toBe('pen');
  });
  it('top-attack HEAT defeats thin roof armor', () => {
    const w = mkWorld();
    const t = w.spawn(VEHICLE_BY_ID.leo2a8, 1, new Vector3(-2000, 0, 0), 0);
    const rep = resolveImpact(t, t.pos.clone().add(new Vector3(0, 30, 0)), new Vector3(0, -1, 0), 60, { kind: 'CE', pen: 900, dmg: 200, explosive: 3, tandem: true, label: 'TOW-2B' }, new Rng(3), null, 0)!;
    expect(rep.face).toBe('top');
    expect(rep.result).toBe('pen');
  });
  it('naval hits below the waterline cause flooding', () => {
    const w = mkWorld();
    const s = w.spawn(VEHICLE_BY_ID.visby, 1, new Vector3(1500, 0, 0), 0);
    s.pos.y = 0;
    resolveImpact(s, s.pos.clone().add(new Vector3(40, -1.2, 0)), new Vector3(-1, 0, 0), 80, { kind: 'HE', pen: 200, dmg: 300, explosive: 120, label: 'NSM' }, new Rng(4), null, 0);
    expect(s.flooding).toBeGreaterThan(0);
    expect(s.hp).toBeLessThan(s.def.hp);
  });
});

describe('cross-domain engagements', () => {
  it('ground SPAAG SAM shoots down an aircraft', () => {
    const w = mkWorld();
    const sam = w.spawn(VEHICLE_BY_ID.pantsir, 0, new Vector3(-2000, 0, -1500), 0);
    const jet = w.spawn(VEHICLE_BY_ID.a10c, 1, new Vector3(-2000, 700, 2500), Math.PI);
    const ai = new AIController(w, 'ace', 1);
    let killed = false;
    w.bus.on('kill', ({ victim }) => { if (victim === jet) killed = true; });
    for (let i = 0; i < 60 * 40 && !killed; i++) w.step(1 / 60, (u, dt) => { if (u === sam) ai.step(u, dt); else { u.controls.aim.set(0, 0, -1); u.controls.throttle = 0.8; } });
    expect(killed).toBe(true);
  }, 30000);
  it('tank MPAT airburst damages a hovering helicopter', () => {
    const w = mkWorld();
    const tank = w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-2000, 0, -1200), 0);
    const heli = w.spawn(VEHICLE_BY_ID.ah64e, 1, new Vector3(-2000, 0, -300), Math.PI);
    heli.pos.y = w.terrain.surfaceAt(heli.pos.x, heli.pos.z) + 40;
    const ai = new AIController(w, 'ace', 2);
    const hp0 = heli.hp;
    for (let i = 0; i < 60 * 25 && heli.alive; i++) w.step(1 / 60, (u, dt) => { if (u === tank) ai.step(u, dt); else { u.controls.collective = 0; u.controls.throttle = 0; } });
    expect(heli.hp < hp0 || !heli.alive).toBe(true);
  }, 30000);
  it('destroyer CIWS / SAM intercept inbound anti-ship missiles', () => {
    const w = mkWorld();
    const ddg = w.spawn(VEHICLE_BY_ID.ddg3, 0, new Vector3(1500, 0, -500), 0);
    const boat = w.spawn(VEHICLE_BY_ID.skjold, 1, new Vector3(1500, 0, 9000), Math.PI);
    let intercepts = 0;
    w.bus.on('intercept', () => intercepts++);
    const ai = new AIController(w, 'ace', 3);
    for (let i = 0; i < 60 * 60; i++) {
      w.step(1 / 60, (u, dt) => { ai.step(u, dt); });
      if (i % 240 === 0 && boat.alive) { boat.lock = ddg; const nsm = boat.weapons.find((x) => x.def.id === 'nsm')!; nsm.cooldown = 0; w.tryFire(boat, nsm); }
    }
    expect(intercepts).toBeGreaterThan(0);
  }, 30000);
});

describe('battle director', () => {
  it('deploys 28 units across all domains and runs AI-vs-AI combat', () => {
    const w = mkWorld();
    const ai = new AIController(w, 'veteran', 9);
    const d = new BattleDirector(w, { scale: 28, domains: ['ground', 'air', 'naval'], reserve: [40, 40], timeLimit: 0 }, 5);
    d.deploy();
    const alive = w.units.filter((u) => u.alive);
    expect(alive.length).toBeGreaterThanOrEqual(24);
    expect(new Set(alive.map((u) => u.domain)).size).toBe(3);
    let shots = 0, kills = 0;
    w.bus.on('shot', () => shots++);
    w.bus.on('kill', () => kills++);
    for (let i = 0; i < 60 * 90; i++) { w.step(1 / 60, ai.step); d.step(1 / 60); }
    expect(shots).toBeGreaterThan(50);
    expect(kills).toBeGreaterThan(0);
    expect(d.activeTotal()).toBeGreaterThanOrEqual(20);
  }, 90000);
});
