/**
 * Draw-call and frame audit: a combined-arms battle at each quality preset's largest scale (Low 32, Medium 44,
 * High/Ultra 60 "Massive"), sampled from several camera positions over 30 s of battle. Fails if any sample exceeds the 120 draw-call budget.
 *   BASE=http://127.0.0.1:4173 node scripts/drawcall-audit.cjs
 */
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:5173';
const BUDGET = 120;
const SCALE = { low: 32, medium: 44, high: 60, ultra: 60 };
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let worst = 0;
  const rows = [];
  for (const quality of ['low', 'medium', 'high', 'ultra']) {
    const page = await browser.newPage({ viewport: { width: 915, height: 412 } });
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    await page.evaluate((q) => { __apex.save.data.settings.quality = q; __apex.save.save(); }, quality);
    await page.reload();
    await page.waitForSelector('.menu-grid');
    await page.evaluate((scale) => __apex.startBattle({
      mode: 'skirmish', map: 'hormuz', tod: 'noon', seed: 7, group: { ground: 'm1a2sep3', air: 'a10c', naval: 'visby' }, start: 'ground',
      scale, skill: 'veteran', domains: ['ground', 'air', 'naval'], reserve: [Math.round(scale * 1.5 + 12), Math.round(scale * 1.5 + 12)], timeLimit: 1200, weather: 'squall',
    }), SCALE[quality]);
    await page.waitForFunction(() => window.__apex.game && window.__apex.game.player, null, { timeout: 60000 });
    const sample = async (label, setup) => {
      await page.evaluate(setup);
      await page.waitForTimeout(700);
      const r = await page.evaluate(() => ({ calls: __apex.gfx.renderer.info.render.calls, tris: __apex.gfx.renderer.info.render.triangles, units: __apex.game.world.units.filter((u) => u.alive).length }));
      rows.push({ quality, label, ...r });
      worst = Math.max(worst, r.calls);
    };
    await sample('chase', () => {});
    await page.evaluate(() => __apex.game.advance(30));
    await sample('chase +30 s', () => {});
    await sample('thermal', () => { __apex.game.scene.setSensor('whot'); });
    await sample('fleet', () => { const g = __apex.game; g.scene.setSensor('day'); const s = g.world.units.find((u) => u.alive && u.domain === 'naval' && u.team === 0); if (s) g.takeControl(s); });
    await sample('jet', () => { const g = __apex.game; const j = g.world.units.find((u) => u.alive && u.domain === 'air' && u.team === 0 && !u.scripted); if (j) g.takeControl(j); });
    await page.close();
  }
  for (const r of rows) console.log(`${r.quality.padEnd(7)} ${r.label.padEnd(12)} ${String(r.calls).padStart(4)} calls  ${String(Math.round(r.tris / 1000)).padStart(5)}k tris  ${r.units} units`);
  console.log(worst <= BUDGET ? `\nPASS worst ${worst} ≤ ${BUDGET}` : `\nFAIL worst ${worst} > ${BUDGET}`);
  await browser.close();
  process.exit(worst <= BUDGET ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
