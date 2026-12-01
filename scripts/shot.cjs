// Dev helper: load the app, optionally start a battle, take screenshots and print console errors.
const { chromium } = require('playwright');
(async () => {
  const base = process.env.BASE ?? 'http://localhost:5173';
  const [w, hgt] = (process.env.VP ?? '915x412').split('x').map(Number);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: w, height: hgt }, hasTouch: true, isMobile: false });
  const errors = [];
  p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { console.log(m.type(), m.text().slice(0, 300)); if (m.type() === 'error') errors.push(m.text()); } });
  p.on('pageerror', (e) => { console.log('pageerror', e.message, e.stack?.slice(0, 600)); errors.push(e.message); });
  await p.goto(base);
  await p.waitForTimeout(2500);
  await p.screenshot({ path: 'test-results/menu.png' });
  const steps = (process.env.STEPS ?? '').split('|').filter(Boolean);
  for (const s of steps) {
    const i = s.indexOf(':'); const cmd = s.slice(0, i), arg = s.slice(i + 1);
    if (cmd === 'click') await p.getByText(arg, { exact: false }).first().click();
    if (cmd === 'wait') await p.waitForTimeout(Number(arg));
    if (cmd === 'shot') await p.screenshot({ path: `test-results/${arg}.png` });
    if (cmd === 'eval') console.log(await p.evaluate(arg));
    if (cmd === 'key') await p.keyboard.press(arg);
  }
  console.log('errors:', errors.length);
  await b.close();
})();
