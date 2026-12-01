import { it } from 'vitest';
import { World } from '../src/sim/world/World';
import { MAP_BY_ID } from '../src/data/maps';
import { AIController } from '../src/sim/ai/AI';
import { BattleDirector } from '../src/sim/ai/BattleDirector';
it('prof', () => {
  const w = new World(MAP_BY_ID.hormuz, 'noon', 42);
  const ai = new AIController(w, 'veteran', 9);
  const d = new BattleDirector(w, { scale: 28, domains: ['ground', 'air', 'naval'], reserve: [40, 40], timeLimit: 0 }, 5);
  d.deploy();
  const t0 = performance.now();
  let aiT = 0;
  const step = (u: any, dt: number) => { const a = performance.now(); ai.step(u, dt); aiT += performance.now() - a; };
  for (let i = 0; i < 60 * 30; i++) { w.step(1 / 60, step); d.step(1 / 60); }
  const c: Record<string, number> = {}; for (let i = 0; i < w.missiles.count; i++) { const m = w.missiles.items[i]; const k = m.weapon.name + (m.target ? '' : ':notgt') + ':' + Math.round(m.time); c[k] = (c[k] ?? 0) + 1; } console.log(JSON.stringify(c));
  console.log('ms/step', (performance.now() - t0) / 1800, 'ai ms/step', aiT / 1800, 'proj', w.projectiles.count, 'missiles', w.missiles.count, 'units', w.units.length);
}, 60000);
