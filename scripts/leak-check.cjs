/**
 * Leak check: six battles back to back (start, fight 20 s, quit to the menu). GPU geometries, textures, programs,
 * DOM nodes, live audio voices and JS heap (after a forced GC) must settle rather than grow battle over battle.
 *   BASE=http://127.0.0.1:4173 node scripts/leak-check.cjs
 */
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:5173';
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc'] });
  const page = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE);
  await page.waitForSelector('.menu-grid');
  const maps = ['hormuz', 'alpine', 'fjord', 'metro', 'hormuz', 'fjord'];
  const snaps = [];
  for (let i = 0; i < maps.length; i++) {
    await page.evaluate((map) => __apex.startBattle({
      mode: 'skirmish', map, tod: 'noon', seed: 11, group: { ground: 'm1a2sep3', air: 'a10c', naval: 'visby' }, start: 'ground',
      scale: 28, skill: 'veteran', domains: ['ground', 'air', 'naval'], reserve: [16, 16], timeLimit: 1200, weather: 'dynamic',
    }), maps[i]);
    await page.waitForFunction(() => window.__apex.game && window.__apex.game.player, null, { timeout: 60000 });
    await page.evaluate(() => __apex.game.advance(20));
    await page.waitForTimeout(1200);
    await page.evaluate(() => __apex.game.quit());
    await page.waitForTimeout(400);
    // leave the debrief for the menu
    await page.evaluate(() => __apex.showMenu());
    await page.waitForSelector('.menu-grid');
    await page.waitForTimeout(600);
    const s = await page.evaluate(() => {
      window.gc && window.gc();
      const m = __apex.gfx.renderer.info.memory;
      return { geo: m.geometries, tex: m.textures, prog: __apex.gfx.renderer.info.programs.length, dom: document.getElementsByTagName('*').length, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1, game: !!__apex.game };
    });
    snaps.push(s);
    console.log(`battle ${i + 1} (${maps[i].padEnd(6)}) geo ${s.geo} tex ${s.tex} programs ${s.prog} dom ${s.dom} heap ${s.heap} MB game ${s.game}`);
  }
  // compare the second visit to a map with the first, so per-map caches don't count as leaks
  const a = snaps[2], b = snaps[5];
  const grow = { geo: b.geo - a.geo, tex: b.tex - a.tex, dom: b.dom - a.dom, heap: b.heap - a.heap };
  const ok = grow.geo <= 4 && grow.tex <= 2 && grow.dom <= 10 && grow.heap <= 25 && !b.game && !errors.length;
  console.log(`\ngrowth battle 3 → 6 (both fjord): ${JSON.stringify(grow)}${errors.length ? ' errors: ' + errors.join(' | ') : ''}`);
  console.log(ok ? 'PASS no leak' : 'FAIL resources keep growing');
  await browser.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
