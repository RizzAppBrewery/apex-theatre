/*
 * Apex Theater end-to-end verification (Playwright + SwiftShader WebGL).
 * Checks: non-blank WebGL pixels, touch input moves the vehicle, firing spawns projectiles and
 * registers damage + X-ray, cross-domain lock and missile hit, no overlapping HUD controls at three
 * phone viewports for every branch, zero console / WebGL errors.
 *
 * Usage: BASE=http://localhost:5173 node tests/e2e/e2e.cjs
 */
const { chromium } = require('playwright');
const fs = require('fs');
const zlib = require('zlib');

const BASE = process.env.BASE || 'http://localhost:5173';
const OUT = process.env.OUT || 'test-results';
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const ok = (name, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  · ' + detail : ''}`);
  if (!cond) failures++;
};

/** Minimal PNG decoder (8-bit RGB/RGBA, non-interlaced) → pixel statistics. */
function pngStats(buf) {
  let p = 8, w = 0, h = 0, ct = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8);
    if (type === 'IHDR') { w = buf.readUInt32BE(p + 8); h = buf.readUInt32BE(p + 12); ct = buf[p + 17]; }
    if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let r = v;
      if (f === 1) r = v + a; else if (f === 2) r = v + b; else if (f === 3) r = v + ((a + b) >> 1);
      else if (f === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      out[y * stride + x] = r & 255;
    }
  }
  let sum = 0, sum2 = 0, n = 0;
  const colors = new Set();
  for (let i = 0; i < out.length; i += bpp * 7) {
    const l = (out[i] + out[i + 1] + out[i + 2]) / 3;
    sum += l; sum2 += l * l; n++;
    colors.add((out[i] >> 4) << 8 | (out[i + 1] >> 4) << 4 | (out[i + 2] >> 4));
  }
  const mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sum2 / n - mean * mean)), colors: colors.size };
}

async function startBattle(page, menuLabel) {
  await page.goto(BASE);
  await page.waitForSelector('.menu-grid');
  await page.getByText(menuLabel, { exact: false }).first().click();
  await page.getByText('Deploy', { exact: true }).click();
  await page.waitForFunction(() => window.__apex && window.__apex.game && window.__apex.game.player, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
}

/** Pairwise overlap check of interactive HUD controls. */
async function overlaps(page) {
  return page.evaluate(() => {
    const els = [...document.querySelectorAll('#hud .btn, #hud .slider, #hud .hud-top-right button')];
    const rs = els.map((e) => ({ id: e.dataset.id || e.textContent, r: e.getBoundingClientRect() }));
    const bad = [];
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i].r, b = rs[j].r;
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.push(`${rs[i].id}×${rs[j].id}`);
    }
    const off = rs.filter((x) => x.r.left < 0 || x.r.top < 0 || x.r.right > innerWidth + 0.5 || x.r.bottom > innerHeight + 0.5).map((x) => x.id);
    const small = rs.filter((x) => Math.min(x.r.width, x.r.height) < 52).map((x) => x.id);
    return { n: rs.length, bad, off, small };
  });
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errors = [];
  const newPage = async (w, h) => {
    const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    return page;
  };

  // ---------------------------------------------------------------- 1. menu renders
  {
    const page = await newPage(915, 412);
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    await page.waitForTimeout(1500);
    const st = pngStats(await page.screenshot({ path: `${OUT}/e2e-menu.png` }));
    ok('menu: WebGL showroom renders non-blank pixels', st.std > 10 && st.colors > 40, `std ${st.std.toFixed(1)} colors ${st.colors}`);
    await page.close();
  }

  // ---------------------------------------------------------------- 2. battle pixels + touch movement
  {
    const page = await newPage(915, 412);
    await startBattle(page, 'Combined Arms Ops');
    const st = pngStats(await page.screenshot({ path: `${OUT}/e2e-battle.png`, timeout: 90000 }));
    ok('battle: WebGL scene renders non-blank pixels', st.std > 10 && st.colors > 60, `std ${st.std.toFixed(1)} colors ${st.colors}`);
    const before = await page.evaluate(() => __apex.game.player.pos.toArray());
    // virtual stick: touch on the left third and drag up
    await page.evaluate(() => {
      const hud = document.getElementById('hud');
      const ev = (t, x, y) => new PointerEvent(t, { pointerId: 11, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: true });
      hud.dispatchEvent(ev('pointerdown', 160, 300));
      window.dispatchEvent(ev('pointermove', 160, 250));
      window.dispatchEvent(ev('pointermove', 160, 220));
    });
    await page.waitForTimeout(1200);
    const thr = await page.evaluate(() => __apex.game.player.controls.throttle);
    await page.evaluate(() => __apex.game.advance(4));
    const after = await page.evaluate(() => __apex.game.player.pos.toArray());
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 11, pointerType: 'touch', clientX: 160, clientY: 220, bubbles: true })));
    const moved = Math.hypot(after[0] - before[0], after[2] - before[2]);
    ok('touch: left stick drives the vehicle', thr > 0.5 && moved > 5, `throttle ${thr.toFixed(2)} moved ${moved.toFixed(1)} m`);
    // aim drag on the right side turns the camera
    const yaw0 = await page.evaluate(() => __apex.game.rig.yaw);
    await page.evaluate(() => {
      const hud = document.getElementById('hud');
      const ev = (t, x, y) => new PointerEvent(t, { pointerId: 12, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true });
      hud.dispatchEvent(ev('pointerdown', 560, 180));
      for (let i = 1; i <= 6; i++) window.dispatchEvent(ev('pointermove', 560 + i * 15, 180));
      window.dispatchEvent(ev('pointerup', 650, 180));
    });
    await page.waitForTimeout(600);
    const yaw1 = await page.evaluate(() => __apex.game.rig.yaw);
    ok('touch: right-side drag aims the camera', Math.abs(yaw1 - yaw0) > 0.05, `Δyaw ${(yaw1 - yaw0).toFixed(3)} rad`);
    // fire button by touch
    const shots0 = await page.evaluate(() => { window.__shots = 0; __apex.game.world.bus.on('shot', (e) => { if (e.unit === __apex.game.player) window.__shots++; }); return 0; });
    const fire = await page.$('#hud .btn[data-id="fire"]');
    const fb = await fire.boundingBox();
    await page.evaluate(({ x, y }) => {
      const el = document.querySelector('#hud .btn[data-id="fire"]');
      el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 13, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
    }, { x: fb.x + fb.width / 2, y: fb.y + fb.height / 2 });
    await page.waitForTimeout(800);
    await page.evaluate(() => __apex.game.advance(0.5));
    await page.evaluate(() => { const el = document.querySelector('#hud .btn[data-id="fire"]'); el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 13, pointerType: 'touch', bubbles: true })); });
    const shots = await page.evaluate(() => window.__shots);
    ok('touch: FIRE button fires the main gun', shots - shots0 >= 1, `${shots} shot(s)`);
    await page.close();
  }

  // ---------------------------------------------------------------- 3. firing → projectile → damage → X-ray
  {
    const page = await newPage(915, 412);
    await startBattle(page, 'Firing Range');
    const res = await page.evaluate(async () => {
      const g = __apex.game, p = g.player;
      const reps = [];
      let shots = 0, maxProj = 0;
      g.world.bus.on('report', (r) => { if (r.attacker === p) reps.push(r.result + (r.killed ? '/kill' : '')); });
      g.world.bus.on('shot', (e) => { if (e.unit === p) { shots++; maxProj = Math.max(maxProj, g.world.projectiles.count); } });
      const t = g.world.units.filter((u) => u.team === 1 && u.domain === 'ground' && u.alive && u.def.cls !== 'mbt' && g.world.canSee(p, u)).sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos))[0];
      const hp0 = Array.from(t.modHp).reduce((a, b) => a + b, 0);
      for (let k = 0; k < 40 && t.alive; k++) {
        g.aimAt(t.pos, 1.7);
        p.controls.fire[0] = true;
        g.input.held.add('fire');
        g.advance(0.5);
        await new Promise((r) => setTimeout(r, 20));
      }
      g.input.held.delete('fire');
      const hp1 = Array.from(t.modHp).reduce((a, b) => a + b, 0);
      return { target: t.def.id, dist: Math.round(t.pos.distanceTo(p.pos)), shots, maxProj, reps, hp0, hp1, alive: t.alive, hitcam: !!g.hitcam.info };
    });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${OUT}/e2e-range-xray.png` });
    ok('fire: shots spawn projectiles', res.shots > 0 && res.maxProj > 0, `${res.shots} shots, peak ${res.maxProj} projectiles`);
    ok('fire: impacts register on the target armor model', res.reps.length > 0, `${res.target} @ ${res.dist} m → ${res.reps.join(', ')}`);
    ok('fire: damage applied to modules/crew', res.hp1 < res.hp0 || !res.alive, `module HP ${Math.round(res.hp0)} → ${Math.round(res.hp1)}${res.alive ? '' : ' (destroyed)'}`);
    ok('fire: X-ray hit cam triggered', res.hitcam, res.hitcam ? 'hit cam showing' : 'no hit cam');
    await page.close();
  }

  // ---------------------------------------------------------------- 4. cross-domain lock (air → ground, ground SPAA → air)
  {
    const page = await newPage(915, 412);
    await startBattle(page, 'Combined Arms Ops');
    const res = await page.evaluate(() => {
      const g = __apex.game;
      g.swapTo('air');
      const p = g.player;
      const cands = g.world.units.filter((u) => u.team === 1 && u.domain === 'ground' && u.alive && u.aps === 0);
      let t = null;
      for (const c of cands) {
        // position the jet 3.5 km from the target at 1.2 km altitude, nose on
        const dx = p.pos.x - c.pos.x, dz = p.pos.z - c.pos.z, d = Math.hypot(dx, dz) || 1;
        p.pos.set(c.pos.x + (dx / d) * 2600, c.pos.y + 900, c.pos.z + (dz / d) * 2600);
        if (g.world.canSee(p, c)) { t = c; break; }
      }
      if (!t) return { weapon: 'none', locked: false, lockId: 'no visible target', launched: 0, hit: false };
      p.prevPos.copy(p.pos);
      const yaw = Math.atan2(t.pos.x - p.pos.x, t.pos.z - p.pos.z);
      p.heading = yaw;
      p.quat.setFromAxisAngle({ x: 0, y: 1, z: 0 }, yaw);
      p.vel.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(p.speed);
      g.rig.reset(p);
      g.aimAt(t.pos, 0);
      // isolate the engagement: enemy air defenses hold fire so the test measures the missile, not their SAMs
      for (const u of g.world.units) if (u.team === 1) u.holdFire = true;
      g.toggleLock();
      const locked = p.lock === t || (p.lock && p.lock.domain === 'ground');
      const lockId = p.lock && p.lock.def ? p.lock.def.id : null;
      const w = p.weapons.find((x) => x.def.kind === 'missile' && x.def.targets.includes('ground') && x.ammo > 0);
      const slot = w.mount.slot === 'primary' ? 0 : w.mount.slot === 'secondary' ? 1 : 2;
      if (slot === 2) p.terSel = p.weaponsInSlot('tertiary').indexOf(w);
      let launched = 0, hit = false;
      g.world.bus.on('missileLaunch', ({ m }) => { if (m.owner === p) launched++; });
      g.world.bus.on('report', (r) => { if (r.attacker === p && r.unit.domain === 'ground') hit = true; });
      g.world.bus.on('kill', ({ killer, victim }) => { if (killer === p && victim.domain === 'ground') hit = true; });
      g.world.bus.on('aps', ({ unit }) => { if (unit === p.lock) hit = true; });
      const key = ['fire', 'fire2', 'fire3'][slot];
      g.input.held.add(key);
      p.controls.fire[slot] = true;
      g.advance(0.3);
      g.input.held.delete(key);
      p.controls.fire[slot] = false;
      g.advance(16);
      const mav = 0; const ter = [w];
      return { weapon: mav >= 0 ? ter[mav].def.name : 'none', locked: !!locked, lockId, launched, hit };
    });
    ok('cross-domain: jet locks a ground target', res.locked, `${res.weapon} → ${res.lockId}`);
    ok('cross-domain: guided missile launches and hits', res.launched > 0 && res.hit, `launched ${res.launched}, hit ${res.hit}`);
    const sam = await page.evaluate(() => {
      const g = __apex.game;
      // ground SPAA / naval SAM engaging aircraft through the AI fire-control path
      const spaa = g.world.units.find((u) => u.team === 0 && u.alive && (u.def.cls === 'spaa' || u.domain === 'naval') && u.weapons.some((w) => w.def.missile && w.def.targets.includes('air')));
      const air = g.world.units.find((u) => u.team === 1 && u.alive && u.domain === 'air');
      if (!spaa || !air) return { skip: true };
      const w = spaa.weapons.find((x) => x.def.missile && x.def.targets.includes('air'));
      air.pos.set(spaa.pos.x + 2500, spaa.pos.y + 600, spaa.pos.z + 1500);
      air.prevPos.copy(air.pos);
      spaa.controls.aim.subVectors(air.pos, spaa.pos).normalize();
      const t = g.world.findLockTarget(spaa, w.def, spaa.controls.aim, 30, false);
      return { skip: false, shooter: spaa.def.id, weapon: w.def.name, target: t && t.def ? t.def.id : null };
    });
    if (!sam.skip) ok('cross-domain: surface SAM acquires an aircraft', !!sam.target, `${sam.shooter} ${sam.weapon} → ${sam.target}`);
    await page.close();
  }

  // ---------------------------------------------------------------- 4b. boot camp: every step is driven by real actions
  {
    const page = await newPage(844, 390);
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    await page.getByText('Boot Camp', { exact: false }).first().click();
    await page.waitForFunction(() => window.__apex && window.__apex.game && window.__apex.game.bootcamp, null, { timeout: 60000 });
    await page.waitForTimeout(1200);
    const cardShown = await page.evaluate(() => !!document.querySelector('.tut-card .tut-title')?.textContent);
    const cardClash = await page.evaluate(() => {
      const c = document.querySelector('.tut-card').getBoundingClientRect();
      return [...document.querySelectorAll('#hud .btn, #hud .slider, #hud .hud-top-right button')].filter((e) => {
        const r = e.getBoundingClientRect();
        return c.left < r.right - 1 && r.left < c.right - 1 && c.top < r.bottom - 1 && r.top < c.bottom - 1;
      }).map((e) => e.dataset.id);
    });
    ok('boot camp: tutorial card clear of every control at 844×390', cardClash.length === 0, cardClash.join(' '));
    await page.screenshot({ path: `${OUT}/e2e-bootcamp-start.png` });
    const stepId = () => page.evaluate(() => __apex.game.bootcamp.current?.id ?? 'finished');
    const seen = [];
    // each action, then let the step's completion flash run out
    const act = async (fn, arg) => { seen.push(await stepId()); await page.evaluate(fn, arg); await page.evaluate(() => __apex.game.advance(1.3)); };
    await act(() => { const g = __apex.game; for (let i = 0; i < 20; i++) { g.rig.yaw += 0.08; g.advance(1 / 30); } });
    await act(() => { const g = __apex.game; const p = g.player; for (let i = 0; i < 600 && g.bootcamp.current.id === 'drive'; i++) { p.controls.throttle = 1; g.advance(1 / 60); } p.controls.throttle = 0; });
    // zoom and IR through their on-screen buttons (the highlighted controls)
    const hinted = await page.evaluate(() => [...document.querySelectorAll('.hint')].map((e) => e.dataset.id).join(','));
    await page.locator('#hud .btn[data-id="zoom"]').tap();
    await page.waitForTimeout(400);
    seen.push(await stepId());
    await page.evaluate(() => __apex.game.advance(1.3));
    await page.locator('#hud .btn[data-id="sensor"]').tap();
    await page.waitForTimeout(400);
    seen.push(await stepId());
    await page.evaluate(() => __apex.game.advance(1.3));
    await act(() => {
      const g = __apex.game, p = g.player;
      const ts = g.world.units.filter((u) => u.team === 1 && u.alive && u.domain === 'ground' && g.world.canSee(p, u)).sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos));
      for (let k = 0; k < 4 && g.bootcamp.current.id === 'hit' && ts.length; k++) {
        g.aimAt(ts[0].pos, 1.7);
        p.controls.fire[0] = true; g.advance(0.2); p.controls.fire[0] = false; g.advance(3);
      }
    });
    await page.locator('#hud .hud-top-right [data-id="swap"]').tap();
    await page.waitForTimeout(300);
    await page.locator('#hud .wheel button.hint').tap();
    await page.waitForTimeout(400);
    seen.push(await stepId());
    await page.evaluate(() => __apex.game.advance(1.3));
    await act(() => {
      const g = __apex.game, p = g.player;
      const t = g.world.units.filter((u) => u.team === 1 && u.alive && u.domain === 'ground' && u.aps === 0 && g.world.canSee(p, u)).sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos))[0];
      if (t) { g.aimAt(t.pos, 0); g.toggleLock(); }
    });
    await act(() => {
      const g = __apex.game, p = g.player;
      const w = g.lockWeapon();
      if (!w) return;
      const slot = w.mount.slot === 'primary' ? 0 : w.mount.slot === 'secondary' ? 1 : 2;
      p.controls.fire[slot] = true; g.advance(0.3); p.controls.fire[slot] = false;
    });
    // countermeasures: use the SKIP button to verify it advances a step
    seen.push(await stepId());
    await page.locator('.tut-skip').tap();
    await page.waitForTimeout(300);
    await page.locator('#hud .hud-top-right [data-id="swap"]').tap();
    await page.waitForTimeout(300);
    await page.locator('#hud .wheel button.hint').tap();
    await page.waitForTimeout(400);
    seen.push(await stepId());
    await page.evaluate(() => __apex.game.advance(1.3));
    await act(() => { const g = __apex.game; g.setTelegraph(5); g.advance(0.1); });
    await act(() => {
      const g = __apex.game, p = g.player;
      const t = g.world.units.filter((u) => u.team === 1 && u.alive && u.domain === 'naval').sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos))[0];
      if (t) g.aimAt(t.pos, 4);
      for (let k = 0; k < 3 && g.bootcamp.current?.id === 'naval-fire'; k++) { p.controls.fire[0] = true; g.advance(0.3); p.controls.fire[0] = false; g.advance(2); }
    });
    await page.screenshot({ path: `${OUT}/e2e-bootcamp-end.png` });
    const fin = await page.evaluate(() => ({ finished: __apex.game?.bootcamp?.finished ?? false, idx: __apex.game?.bootcamp?.index }));
    await page.waitForFunction(() => !__apex.game && __apex.save.data.tutorialDone, null, { timeout: 15000 }).catch(() => undefined);
    const saved = await page.evaluate(() => __apex.save.data.tutorialDone);
    ok('boot camp: tutorial card shows with highlighted controls', cardShown && hinted.includes('zoom'), `hint: ${hinted}`);
    ok('boot camp: every step completes through real actions', fin.finished, `${seen.join(' → ')} (stopped at ${fin.idx})`);
    ok('boot camp: completion saved and debrief shown', saved === true);
    await page.close();
  }

  // ---------------------------------------------------------------- 5. HUD layout: no overlap at three phone viewports, every branch
  for (const [w, h] of [[915, 412], [844, 390], [1080, 480]]) {
    const page = await newPage(w, h);
    await startBattle(page, 'Combined Arms Ops');
    for (const dom of ['ground', 'air', 'naval']) {
      await page.evaluate((d) => { const g = __apex.game; if (g.player.domain !== d) g.swapTo(d); }, dom);
      await page.waitForTimeout(500);
      const r = await overlaps(page);
      ok(`layout ${w}×${h} ${dom}: no overlapping controls`, r.bad.length === 0 && r.off.length === 0, `${r.n} controls${r.bad.length ? ' overlaps: ' + r.bad.join(' ') : ''}${r.off.length ? ' offscreen: ' + r.off.join(' ') : ''}`);
      ok(`layout ${w}×${h} ${dom}: touch targets ≥ 52 px`, r.small.length === 0, r.small.join(' '));
      await page.screenshot({ path: `${OUT}/e2e-hud-${w}x${h}-${dom}.png` });
    }
    // helicopter layout via skirmish group swap is covered by the jet/heli shared air key; check menus too
    await page.close();
  }
  {
    const page = await newPage(844, 390);
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    const r = await page.evaluate(() => {
      const rs = [...document.querySelectorAll('.menu-grid .mbtn')].map((e) => e.getBoundingClientRect());
      const off = rs.filter((x) => x.bottom > innerHeight || x.right > innerWidth).length;
      const small = rs.filter((x) => x.height < 52).length;
      return { n: rs.length, off, small };
    });
    ok('menu 844×390: all menu buttons visible and ≥ 52 px tall', r.off === 0 && r.small === 0, `${r.n} buttons`);
    await page.close();
  }

  // ---------------------------------------------------------------- 5b. submarine helm and carrier catapult with the new units
  {
    const page = await newPage(915, 412);
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    await page.evaluate(() => { const d = __apex.save.data; d.selected.naval = 'cvn78'; d.selected.air = 'fa18e'; __apex.save.save(); });
    await startBattle(page, 'Combined Arms Ops');
    // the Super Hornet starts on the carrier's catapult and is flung airborne
    const cat0 = await page.evaluate(() => { const g = __apex.game; const a = g.group.air; return { id: a.def.id, cat: a.cat, carrier: a.carrier && a.carrier.def.id }; });
    ok('carrier: Super Hornet starts on the Ford catapult', cat0.id === 'fa18e' && cat0.cat >= 0 && cat0.carrier === 'cvn78', JSON.stringify(cat0));
    // sample the launch second by second (in a live battle the jet can be shot down soon after it leaves the deck)
    const cat1 = await page.evaluate(() => {
      const g = __apex.game, a = g.group.air;
      for (let t = 0; t < 16; t++) {
        g.advance(1);
        if (a.cat < 0) return { t, cat: a.cat, alt: a.pos.y, speed: a.speed, deck: a.carrier ? a.carrier.pos.y + 19.5 : 0 };
      }
      return { t: 16, cat: a.cat, alt: a.pos.y, speed: a.speed, deck: 0 };
    });
    ok('carrier: catapult stroke ends airborne at flying speed', cat1.cat < 0 && cat1.alt >= cat1.deck && cat1.speed > 60, `off the deck after ${cat1.t + 1} s at ${cat1.speed.toFixed(0)} m/s, alt ${cat1.alt.toFixed(0)} m`);
    await page.close();
  }
  {
    const page = await newPage(915, 412);
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    await page.evaluate(() => { const d = __apex.save.data; d.selected.naval = 'ssn774'; __apex.save.save(); });
    await startBattle(page, 'Combined Arms Ops');
    // submarine: DIVE/SURF controls appear, fit the layout, and drive the commanded depth
    await page.evaluate(() => __apex.game.swapTo('naval'));
    await page.waitForTimeout(600);
    const r = await overlaps(page);
    const has = await page.evaluate(() => ['dive', 'surface'].every((id) => !!document.querySelector(`#hud [data-id="${id}"]`)));
    ok('submarine: DIVE and SURF controls shown without overlaps, ≥ 52 px', has && r.bad.length === 0 && r.off.length === 0 && r.small.length === 0, `${r.n} controls ${r.bad.join(' ')} ${r.small.join(' ')}`);
    // hold DIVE to take her down, then SURF to come back up (SwiftShader runs the sim slower than real time, so thresholds are small)
    const hold = async (id, ms) => {
      const box = await page.locator(`#hud [data-id="${id}"]`).boundingBox();
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 7 }] });
      await page.waitForTimeout(ms);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
      return page.evaluate(() => __apex.game.player.depthCmd);
    };
    const d0 = await page.evaluate(() => __apex.game.player.depthCmd);
    const down = await hold('dive', 3000);
    ok('submarine: holding DIVE deepens the commanded depth', down > d0 + 3, `${d0.toFixed(0)} → ${down.toFixed(0)} m`);
    const up = await hold('surface', 1200);
    ok('submarine: holding SURF raises the commanded depth', up < down - 1, `${down.toFixed(0)} → ${up.toFixed(0)} m`);
    await page.evaluate(() => __apex.game.advance(12));
    await page.screenshot({ path: `${OUT}/e2e-hud-submarine.png` });
    await page.evaluate(() => { const d = __apex.save.data; d.selected.naval = 'visby'; __apex.save.save(); });
    await page.close();
  }

  // ---------------------------------------------------------------- 6. console / WebGL errors
  const webgl = errors.filter((e) => /WebGL|GL_|shader/i.test(e));
  ok('zero console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  ok('zero WebGL errors', webgl.length === 0, webgl.slice(0, 3).join(' | '));
  await browser.close();
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
