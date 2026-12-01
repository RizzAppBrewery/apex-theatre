import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { World } from '../src/sim/world/World';
import { MAP_BY_ID } from '../src/data/maps';
import { VEHICLES, type VehicleDef } from '../src/data/vehicles';
import { resolveImpact, applyBlast } from '../src/sim/damage/DamageModel';
import { Rng } from '../src/core/math';

/**
 * Every vehicle in the roster takes real damage from the other two domains' heaviest weapons: a ground or naval
 * anti-ship / anti-armour missile, an air-dropped bomb, a naval gun shell. No unit is immune to the cross-domain
 * threat it should fear, and hits always register on the hull and its modules.
 */
const place = (w: World, d: VehicleDef) => {
  const pos = d.branch === 'naval' ? new Vector3(1500, 0, 0) : d.branch === 'air' ? new Vector3(-2000, 0, 0) : new Vector3(-2000, 0, 0);
  const u = w.spawn(d, 1, pos, 0);
  if (d.branch === 'air') u.pos.y = w.terrain.surfaceAt(pos.x, pos.z) + 600;
  if (d.branch === 'naval') u.pos.y = 0;
  return u;
};
// representative cross-domain hits: from the side, from above, and below the waterline for ships
const THREATS: Record<string, { from: Vector3; dir: Vector3; spec: Parameters<typeof resolveImpact>[4]; label: string }[]> = {
  ground: [
    { label: 'Hellfire from a helicopter (air → ground)', from: new Vector3(0, 40, 40), dir: new Vector3(0, -0.7, -0.7).normalize(), spec: { kind: 'CE', pen: 1000, dmg: 260, explosive: 4, tandem: true, label: 'AGM-114' } },
    { label: 'Excalibur 155 mm round on the roof (artillery → ground)', from: new Vector3(0, 60, 0), dir: new Vector3(0, -1, 0), spec: { kind: 'HE', pen: 60, dmg: 400, explosive: 10, label: 'M982' } },
    { label: 'Naval Strike Missile from a corvette (sea → ground)', from: new Vector3(60, 1.4, 0), dir: new Vector3(-1, 0, 0), spec: { kind: 'HE', pen: 200, dmg: 700, explosive: 120, label: 'NSM' } },
  ],
  air: [
    { label: 'SAM proximity hit (ground/sea → air)', from: new Vector3(20, 0, 0), dir: new Vector3(-1, 0, 0), spec: { kind: 'HE', pen: 20, dmg: 320, explosive: 9, label: 'ESSM' } },
  ],
  naval: [
    { label: 'Anti-ship missile (air/ground → sea)', from: new Vector3(60, 2, 0), dir: new Vector3(-1, 0, 0), spec: { kind: 'HE', pen: 200, dmg: 700, explosive: 120, label: 'NSM' } },
    { label: 'Laser-guided bomb on the deck (air → sea)', from: new Vector3(0, 60, 0), dir: new Vector3(0, -1, 0), spec: { kind: 'HE', pen: 200, dmg: 600, explosive: 87, label: 'GBU-12' } },
  ],
};

describe('cross-domain damage across the whole roster', () => {
  // one theatre for every shot: each test spawns its own fresh target
  let world: World | null = null;
  for (const d of VEHICLES) {
    for (const t of THREATS[d.branch]) {
      it(`${d.name}: ${t.label}`, () => {
        const w = (world ??= new World(MAP_BY_ID.hormuz, 'noon', 9));
        const u = place(w, d);
        const hp0 = u.hp;
        const center = u.pos.clone().add(new Vector3(0, d.dims[1] * (d.branch === 'naval' ? 0.35 : 0.5), 0));
        // the origin sits outside the hull bounds, offset along the threat axis
        const reach = Math.max(...d.dims) * 0.75 + 5;
        const from = center.clone().addScaledVector(t.dir, -reach);
        if (d.branch === 'naval' && t.label.startsWith('Anti-ship')) from.y = u.pos.y + 1.5;
        if (d.branch === 'air') {
          // air threats are proximity-fuzed: the warhead bursts a few metres off the airframe
          const burst = u.pos.clone().addScaledVector(t.dir, -6);
          const rep = applyBlast(u, burst, t.spec.explosive, new Rng(5), null, 0, t.spec.label);
          expect(rep, 'the burst must reach the airframe').not.toBeNull();
          expect(u.hp < hp0 || !u.alive).toBe(true);
          return;
        }
        const rep = resolveImpact(u, from, t.dir.clone(), 250, t.spec, new Rng(5), null, 0);
        expect(rep, 'the shot must strike the hull').not.toBeNull();
        expect(u.hp < hp0 || !u.alive || rep!.damaged.length > 0, `${rep!.result} on ${rep!.face}`).toBe(true);
      });
    }
  }
});
