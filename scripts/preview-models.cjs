// Renders model-preview.html for each branch with Playwright and saves screenshots for visual review.
const { chromium } = require('playwright');
(async () => {
const base = process.argv[2] ?? 'http://localhost:5173';
const out = process.argv[3] ?? 'test-results';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
for (const br of ['ground', 'air', 'naval']) {
  await p.goto(`${base}/model-preview.html?b=${br}${process.argv[4] ?? ''}`);
  await p.waitForFunction(() => window.ready === true, null, { timeout: 30000 });
  console.log(br, JSON.stringify(await p.evaluate(() => window.parts)));
  await p.screenshot({ path: `${out}/models-${br}.png` });
}
await b.close();
})();
