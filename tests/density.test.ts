import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { World } from '../src/sim/world/World';
import { MAP_BY_ID } from '../src/data/maps';
import { BattleDirector, SCALE_PRESETS, reserveFor, squadSize, FRONT_SEPARATION } from '../src/sim/ai/BattleDirector';
import { VEHICLE_BY_ID } from '../src/data/vehicles';
import { interceptPoint, pickAssist, pickMarker, lockOrder, nextInCycle, inSolution, ASSIST_CONE, TAP_RADIUS, type Target } from '../src/game/targeting';
import { MAX_SCALE, defaultScale, missionScale } from '../src/game/scale';

const ALL = ['ground', 'air', 'naval'] as const;

function battle(scale: number, seed = 7) {
  const w = new World(MAP_BY_ID.hormuz, 'noon', seed);
  const dir = new BattleDirector(w, { scale, domains: [...ALL], reserve: [reserveFor(scale), reserveFor(scale)], timeLimit: 0, pools: [null, null] }, seed);
  dir.deploy();
  return { w, dir };
}

describe('battle density', () => {
  it('presets are 32 / 44 / 60 and the reserve runs 60-120 per side', () => {
    expect(SCALE_PRESETS).toEqual({ standard: 32, intense: 44, massive: 60 });
    for (const s of Object.values(SCALE_PRESETS)) {
      expect(reserveFor(s)).toBeGreaterThanOrEqual(60);
      expect(reserveFor(s)).toBeLessThanOrEqual(120);
    }
    expect(defaultScale('ops', 'high')).toBe(44);
    expect(defaultScale('skirmish', 'high')).toBe(32);
    expect(MAX_SCALE.low).toBe(32);
    expect(missionScale(14, 'ultra')).toBeGreaterThanOrEqual(32);
  });

  it.each([32, 44])('deploys %i units across ground, air and sea', (scale) => {
    const { dir } = battle(scale);
    const n = dir.activeAll(0) + dir.activeAll(1);
    expect(n).toBeGreaterThanOrEqual(scale - 2);
    for (const d of ALL) expect(dir.activeCount(1, d)).toBeGreaterThan(0);
  });

  it('ground and naval forces stage about 1.8-2.6 km apart instead of across the map', () => {
    const { w, dir } = battle(32);
    for (const d of ['ground', 'naval'] as const) {
      const a = dir.staging(0, d)!, b = dir.staging(1, d)!;
      const sep = Math.hypot(a.x - b.x, a.z - b.z);
      const mapSep = Math.hypot(w.map.spawns[0][d]!.x - w.map.spawns[1][d]!.x, w.map.spawns[0][d]!.z - w.map.spawns[1][d]!.z);
      expect(sep).toBeLessThan(mapSep);
      expect(sep).toBeGreaterThanOrEqual(FRONT_SEPARATION[d]! * 0.8);
      expect(sep).toBeLessThanOrEqual(2700);
    }
  });

  it('losses come back as a squad wave in one go and the line returns to strength', () => {
    const { w, dir } = battle(44);
    const before = dir.activeCount(1, 'ground');
    const armour = w.units.filter((u) => u.alive && u.team === 1 && u.domain === 'ground').slice(0, 4);
    for (const u of armour) { u.alive = false; u.hp = 0; }
    const ids = new Set(w.units.map((u) => u.id));
    dir.step(4.01);
    const fresh = w.units.filter((u) => !ids.has(u.id) && u.team === 1 && u.domain === 'ground');
    expect(fresh.length).toBeGreaterThanOrEqual(2);
    expect(fresh.length).toBeLessThanOrEqual(4);
    // the squad spawns together in formation, not spread across the map
    const c = fresh[0].pos;
    for (const u of fresh) expect(u.pos.distanceTo(c)).toBeLessThan(200);
    for (let i = 0; i < 4 && dir.activeCount(1, 'ground') < before; i++) dir.step(4.01);
    expect(dir.activeCount(1, 'ground')).toBe(before);
    expect(dir.activeAll(0) + dir.activeAll(1)).toBeGreaterThanOrEqual(42);
  });

  it('squads are 2-4 strong (capital ships and bombers alone)', () => {
    expect(squadSize('ground', VEHICLE_BY_ID.m1a2sep3)).toBe(3);
    expect(squadSize('naval', VEHICLE_BY_ID.cvn78)).toBe(1);
    expect(squadSize('air', VEHICLE_BY_ID.b21)).toBe(1);
    expect(squadSize('air', VEHICLE_BY_ID.f35a)).toBe(2);
  });

  it('fast jets spawn in the 350-1,800 m band, not miles up', () => {
    const { w } = battle(44, 9);
    const jets = w.units.filter((u) => u.domain === 'air' && !u.def.air?.heli && u.cat < 0 && u.trap < 0);
    expect(jets.length).toBeGreaterThan(0);
    for (const j of jets) {
      const agl = j.pos.y - w.terrain.surfaceAt(j.pos.x, j.pos.z);
      expect(agl).toBeGreaterThanOrEqual(350);
      expect(agl).toBeLessThanOrEqual(1850);
    }
  });
});

const tgt = (pos: Vector3, vel: Vector3, domain = 'air', team = 1): Target => ({ pos, vel, domain, alive: true, team, def: { dims: [10, 3, 14] } });
const cam = new Vector3(0, 0, 0);

describe('air targeting', () => {
  it('the assist pulls to the ballistic intercept point, not the aircraft', () => {
    const jet = tgt(new Vector3(0, 0, 1500), new Vector3(250, 0, 0));
    const shell = { speed: 1000, drag: 0 };
    const lead = new Vector3();
    const tof = interceptPoint(cam, jet, shell, lead);
    expect(tof).toBeGreaterThan(1.4);
    expect(lead.x).toBeCloseTo(250 * tof, 0);
    // crosshair on the lead point: the assist holds it there rather than dragging back onto the airframe
    const dir = lead.clone().normalize();
    const out = new Vector3();
    expect(pickAssist(cam, dir, false, 0, [jet], shell, out)).toBe(jet);
    expect(out.angleTo(dir)).toBeLessThan(1e-3);
    expect(out.angleTo(jet.pos.clone().normalize())).toBeGreaterThan(0.1);
  });

  it('aircraft get a 7.5° cone (4° zoomed); surface targets a tight one', () => {
    const off = (deg: number) => new Vector3(Math.sin(deg * Math.PI / 180), 0, Math.cos(deg * Math.PI / 180));
    const out = new Vector3();
    const fwd = new Vector3(0, 0, 1);
    const still = new Vector3();
    expect(pickAssist(cam, fwd, false, 0, [tgt(off(7).multiplyScalar(1000), still)], null, out)).not.toBeNull();
    expect(pickAssist(cam, fwd, true, 0, [tgt(off(7).multiplyScalar(1000), still)], null, out)).toBeNull();
    expect(pickAssist(cam, fwd, false, 0, [tgt(off(7).multiplyScalar(1000), still, 'ground')], null, out)).toBeNull();
    expect(ASSIST_CONE.air.open).toBe(7.5);
    // friendlies and wrecks never pull
    expect(pickAssist(cam, fwd, false, 0, [tgt(off(1).multiplyScalar(1000), still, 'air', 0)], null, out)).toBeNull();
  });

  it('a 72 px finger tap picks the aircraft over a nearer tank marker', () => {
    const markers = [{ x: 100, y: 100, air: false }, { x: 160, y: 140, air: true }, { x: 400, y: 100, air: true }];
    expect(TAP_RADIUS.touch).toBe(72);
    expect(pickMarker(markers, 105, 104, TAP_RADIUS.touch)).toBe(1);
    // mouse radius is tighter: the aircraft is out of reach, the tank is taken
    expect(pickMarker(markers, 105, 104, TAP_RADIUS.mouse)).toBe(0);
    expect(pickMarker(markers, 700, 300, TAP_RADIUS.touch)).toBe(-1);
  });

  it('smart LOCK takes the aircraft nearest the crosshair inside 35°, then the rest by range, then unlocks', () => {
    const still = new Vector3();
    const aim = new Vector3(0, 0, 1);
    const near = tgt(new Vector3(-3000, 0, 400), still); // close but far off the nose
    const nose = tgt(new Vector3(200, 0, 8000), still); // far but almost on the crosshair
    const wide = tgt(new Vector3(2500, 0, 5000), still); // inside the cone, further off
    const far = tgt(new Vector3(0, 0, -15000), still); // out of range
    const ground = tgt(new Vector3(0, 0, 900), still, 'ground');
    const order = lockOrder(cam, aim, 0, [near, nose, wide, far, ground]);
    expect(order).toEqual([nose, wide, near]);
    expect(nextInCycle(order, null)).toBe(nose);
    expect(nextInCycle(order, nose)).toBe(wide);
    expect(nextInCycle(order, near)).toBeNull();
  });

  it('IN SOLUTION only when the sight covers the lead point', () => {
    const jet = tgt(new Vector3(0, 0, 1200), new Vector3(200, 0, 0));
    const lead = new Vector3();
    interceptPoint(cam, jet, { speed: 1100, drag: 0 }, lead);
    expect(inSolution(cam, lead.clone().normalize(), lead, jet)).toBe(true);
    expect(inSolution(cam, jet.pos.clone().normalize(), lead, jet)).toBe(false);
  });
});

describe('spawn protection', () => {
  it('enemy SAMs hold their missiles while a vehicle is shielded, then engage', async () => {
    const { AIController } = await import('../src/sim/ai/AI');
    const w = new World(MAP_BY_ID.hormuz, 'noon', 42);
    const sam = w.spawn(VEHICLE_BY_ID.pantsir, 0, new Vector3(-2000, 0, -1500), 0);
    const jet = w.spawn(VEHICLE_BY_ID.a10c, 1, new Vector3(-2000, 700, 2500), Math.PI);
    jet.shield = 6;
    const ai = new AIController(w, 'ace', 1);
    let at = -1;
    w.bus.on('missileLaunch', ({ m }) => { if (m.target === jet && at < 0) at = w.time; });
    for (let i = 0; i < 60 * 20 && at < 0; i++) {
      w.step(1 / 60, (u, dt) => { if (u === sam) ai.step(u, dt); else { u.controls.aim.set(0, 0, -1); u.controls.throttle = 0.8; } });
      jet.shield = Math.max(0, jet.shield - 1 / 60);
    }
    expect(at).toBeGreaterThanOrEqual(6);
  }, 30000);
});

describe('player assist (difficulty)', () => {
  it('Recruit is the default and the most forgiving level', async () => {
    const { PLAYER_ASSIST, DEFAULT_SKILL } = await import('../src/game/difficulty');
    expect(DEFAULT_SKILL).toBe('recruit');
    const r = PLAYER_ASSIST.recruit, a = PLAYER_ASSIST.ace;
    expect(r.shield).toBeGreaterThanOrEqual(15);
    expect(r.toughness).toBeLessThan(a.toughness);
    expect(r.launchGap).toBeGreaterThan(a.launchGap);
    expect(r.maxInbound).toBe(1);
    expect(r.cmMul).toBeGreaterThan(a.cmMul);
  });

  it('toughness scales the damage a vehicle takes from the same blast', async () => {
    const { applyBlast } = await import('../src/sim/damage/DamageModel');
    const { Rng } = await import('../src/core/math');
    const hpAfter = (tough: number) => {
      const w = new World(MAP_BY_ID.hormuz, 'noon', 42);
      const jet = w.spawn(VEHICLE_BY_ID.f35a, 0, new Vector3(-2000, 800, 0), 0);
      jet.toughness = tough;
      applyBlast(jet, jet.pos.clone().add(new Vector3(6, 0, 0)), 4, new Rng(5), null, 0, 'test');
      return jet.hp;
    };
    const full = VEHICLE_BY_ID.f35a.hp;
    expect(full - hpAfter(0.45)).toBeLessThan((full - hpAfter(1)) * 0.75);
  });

  it('enemy SAMs wait out the launch gap before firing at the player again', async () => {
    const { AIController } = await import('../src/sim/ai/AI');
    const w = new World(MAP_BY_ID.hormuz, 'noon', 42);
    const sam = w.spawn(VEHICLE_BY_ID.pantsir, 0, new Vector3(-2000, 0, -1500), 0);
    const jet = w.spawn(VEHICLE_BY_ID.a10c, 1, new Vector3(-2000, 700, 2500), Math.PI);
    jet.launchGate = 8;
    const ai = new AIController(w, 'ace', 1);
    let at = -1;
    w.bus.on('missileLaunch', ({ m }) => { if (m.target === jet && at < 0) at = w.time; });
    for (let i = 0; i < 60 * 20 && at < 0; i++) w.step(1 / 60, (u, dt) => { if (u === sam) ai.step(u, dt); else { u.controls.aim.set(0, 0, -1); u.controls.throttle = 0.8; } });
    expect(at).toBeGreaterThanOrEqual(8);
  }, 30000);
});
