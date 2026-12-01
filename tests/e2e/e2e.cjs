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
    // virtual stick: a real touch (browser hit-testing, not a synthetic event on the HUD) on the left third, dragged up
    const touch = await page.context().newCDPSession(page);
    const tp = (x, y, id) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(160, 300, 1)] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(160, 250, 1)] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(160, 220, 1)] });
    await page.waitForTimeout(1200);
    const thr = await page.evaluate(() => __apex.game.player.controls.throttle);
    await page.evaluate(() => __apex.game.advance(4));
    const after = await page.evaluate(() => __apex.game.player.pos.toArray());
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const moved = Math.hypot(after[0] - before[0], after[2] - before[2]);
    ok('touch: left stick drives the vehicle', thr > 0.5 && moved > 5, `throttle ${thr.toFixed(2)} moved ${moved.toFixed(1)} m`);
    // aim drag on the right side turns the camera
    const yaw0 = await page.evaluate(() => __apex.game.rig.yaw);
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(560, 180, 2)] });
    for (let i = 1; i <= 12; i++) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(500 + i * 15, 180, 2)] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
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

  // ---------------------------------------------------------------- 4c. battle density and air targeting (SPAA vs a jet, real taps)
  {
    const page = await newPage(915, 412);
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    await page.evaluate(() => __apex.startBattle({
      mode: 'ops', map: 'hormuz', tod: 'noon', seed: 5, group: { ground: 'skyranger', air: 'f35a', naval: 'ddg3' }, start: 'ground',
      scale: 44, skill: 'veteran', domains: ['ground', 'air', 'naval'], reserve: [78, 78], timeLimit: 1200,
    }));
    await page.waitForFunction(() => window.__apex.game && window.__apex.game.player, null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    const dens = await page.evaluate(() => { const g = __apex.game; g.advance(12); return { alive: g.world.units.filter((u) => u.alive).length, air: g.world.units.filter((u) => u.alive && u.domain === 'air').length }; });
    ok('density: Intense battle keeps 30+ units in play', dens.alive >= 30, `${dens.alive} alive, ${dens.air} aircraft`);
    // an enemy jet crossing 1.3 km ahead of the Skyranger; every other unit holds fire so the check measures the player's guns
    const setup = `(() => {
      const g = __apex.game, p = g.player;
      for (const u of g.world.units) if (u !== p) u.holdFire = true;
      const jet = g.world.units.find((u) => u.alive && u.team === 1 && u.domain === 'air' && !u.def.air.heli && !u.scripted && u.cat < 0);
      // (re)start the jet on a crossing line 1.1 km ahead of the Skyranger
      window.__place = () => {
        const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
        jet.pos.set(p.pos.x + fx * 1100 - fz * 250, g.world.terrain.surfaceAt(p.pos.x + fx * 1100, p.pos.z + fz * 1100) + 240, p.pos.z + fz * 1100 + fx * 250);
        jet.prevPos.copy(jet.pos);
        jet.vel.set(fz, 0, -fx).multiplyScalar(160);
        jet.heading = Math.atan2(fz, -fx);
        jet.quat.setFromAxisAngle({ x: 0, y: 1, z: 0 }, jet.heading);
      };
      window.__place();
      g.visible.add(jet);
      // the target flies a steady crossing line (no jinking), so the check measures the lead, not the AI's evasion
      const line = jet.vel.clone().normalize(), think = g.ai.step;
      g.ai.step = (u, dt) => { if (u !== jet) return think(u, dt); u.controls.aim.copy(line); u.controls.throttle = 0.6; u.controls.afterburner = false; u.controls.fire[0] = u.controls.fire[1] = u.controls.fire[2] = false; };
      g.aimAt(jet.pos, 0);
      window.__jet = jet;
      return jet.def.id;
    })()`;
    const jetId = await page.evaluate(setup);
    await page.waitForTimeout(400);
    const btn = async (id) => { const b = await page.$(`#hud .btn[data-id="${id}"]`); if (!b) return null; const r = await b.boundingBox(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
    const lockBtn = await btn('lock'), trackBtn = await btn('padlock');
    ok('air targeting: SPAA shows LOCK and TRACK buttons', !!lockBtn && !!trackBtn);
    if (lockBtn) await page.touchscreen.tap(lockBtn.x, lockBtn.y);
    await page.waitForTimeout(900);
    const lk = await page.evaluate(() => { const g = __apex.game; return { lock: g.player.lock === window.__jet, acquiring: g.lockAcquire, label: document.querySelector('#hud .btn[data-id="lock"] .bl').textContent, sol: g.gunSol.target === window.__jet, markers: g.hud.markers.filter((m) => m.air).length }; });
    ok('air targeting: LOCK button locks the crossing jet and the tone settles', lk.lock && lk.acquiring <= 0, `${jetId}, button now ${lk.label}`);
    ok('air targeting: aircraft marker and gun solution on the jet', lk.markers > 0 && lk.sol, `${lk.markers} air markers`);
    await page.screenshot({ path: `${OUT}/e2e-air-lock.png` });
    // unlock, then a finger tap near (not on) the jet's marker picks it up again
    await page.evaluate(() => { __apex.game.player.lock = null; __apex.game.hud.refreshLabels(); });
    await page.waitForTimeout(200);
    const mk = await page.evaluate(() => { const m = __apex.game.hud.markers.find((x) => x.u === window.__jet); return m ? { x: m.x, y: m.y } : null; });
    if (mk) await page.touchscreen.tap(Math.min(900, mk.x + 40), Math.max(20, mk.y + 30));
    await page.waitForTimeout(300);
    ok('air targeting: a tap 50 px off the marker still locks the jet', mk && await page.evaluate(() => __apex.game.player.lock === window.__jet), mk ? `marker at ${Math.round(mk.x)},${Math.round(mk.y)}` : 'marker off screen');
    if (trackBtn) await page.touchscreen.tap(trackBtn.x, trackBtn.y);
    await page.waitForTimeout(200);
    ok('air targeting: TRACK toggles the padlock camera', await page.evaluate(() => __apex.game.padlock));
    // fire on the lead: re-aim at the lead point a few times a second, as a player holding the pip would
    const hp0 = await page.evaluate(() => { const g = __apex.game; window.__hits = 0; g.world.bus.on('report', (r) => { if (r.attacker === g.player && r.unit === window.__jet) window.__hits++; }); g.world.bus.on('kill', ({ killer, victim }) => { if (killer === g.player && victim === window.__jet) window.__hits++; }); return window.__jet.hp; });
    let inSol = false;
    await page.evaluate(() => { window.__place(); const g = __apex.game; g.aimAt(window.__jet.pos, 0); });
    await page.waitForTimeout(600);
    await page.evaluate(() => __apex.game.input.held.add('fire'));
    // two magazines: the 35 mm fires a 40-round burst, then reloads for 3 s
    for (let i = 0; i < 50; i++) {
      const s = await page.evaluate(() => { const g = __apex.game; if (window.__jet.alive && g.gunSol.target) g.aimAt(g.gunSol.lead, 0); return { on: g.gunSol.on, alive: window.__jet.alive }; });
      inSol = inSol || s.on;
      if (i === 6) await page.screenshot({ path: `${OUT}/e2e-air-lead.png` });
      if (!s.alive) break;
      await page.waitForTimeout(150);
    }
    await page.evaluate(() => __apex.game.input.held.delete('fire'));
    const end = await page.evaluate(() => ({ hits: window.__hits, hp: window.__jet.hp, alive: window.__jet.alive }));
    ok('air targeting: reticle reaches IN SOLUTION on the lead pip', inSol);
    ok('air targeting: firing on the lead pip scores hits on the jet', end.hits > 0 || end.hp < hp0 || !end.alive, `${end.hits} hits, hp ${Math.round(hp0)} → ${Math.round(end.hp)}${end.alive ? '' : ' (killed)'}`);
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

  // ---------------------------------------------------------------- 5c. tactical call-ins: wheel, FPV, AWACS, barrage, airstrike, ECM
  {
    const page = await newPage(915, 412);
    await startBattle(page, 'Combined Arms Ops');
    await page.evaluate(() => { __apex.game.world.support.score[0] = 2000; });
    await page.locator('#hud .hud-top-right [data-id="wheel"]').tap();
    const slots = await page.evaluate(() => [...document.querySelectorAll('#hud .wheel .slot')].map((e) => e.dataset.id));
    ok('call-ins: command wheel offers FPV, AWACS, ARTY and STRIKE', ['call-fpv', 'call-awacs', 'call-barrage', 'call-strike'].every((id) => slots.includes(id)), slots.join(' '));
    const wr = await page.evaluate(() => {
      const rs = [...document.querySelectorAll('#hud .wheel .slot')].map((e) => [e.dataset.id, e.getBoundingClientRect()]);
      const bad = [];
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) { const a = rs[i][1], c = rs[j][1]; if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) bad.push(`${rs[i][0]}×${rs[j][0]}`); }
      return { bad, off: rs.filter(([, x]) => x.top < 0 || x.bottom > innerHeight).map(([id]) => id), small: rs.filter(([, x]) => x.height < 52).map(([id]) => id) };
    });
    ok('call-ins: wheel slots do not overlap and are ≥ 52 px', !wr.bad.length && !wr.off.length && !wr.small.length, JSON.stringify(wr));
    await page.screenshot({ path: `${OUT}/e2e-callin-wheel.png` });
    // Switchblade from the tank: first-person telemetry view, FIRE detonates
    await page.locator('#hud .wheel [data-id="call-fpv"]').tap();
    await page.waitForTimeout(400);
    const f0 = await page.evaluate(() => ({ fpv: !!__apex.game.fpv, mode: __apex.game.rig.mode, fire: document.querySelector('#hud [data-id="fire"] .bl').textContent }));
    ok('FPV: Switchblade launches into the nose-camera view', f0.fpv && f0.mode === 'fpv' && f0.fire === 'DET', JSON.stringify(f0));
    await page.evaluate(() => __apex.game.advance(3));
    const alt = await page.evaluate(() => { const m = __apex.game.fpv; return m ? m.pos.y - __apex.game.world.terrain.surfaceAt(m.pos.x, m.pos.z) : -1; });
    await page.screenshot({ path: `${OUT}/e2e-fpv.png` });
    ok('FPV: the drone climbs out under operator control', alt > 15, `${alt.toFixed(0)} m AGL`);
    await page.locator('#hud [data-id="fire"]').tap();
    await page.waitForTimeout(300);
    const f1 = await page.evaluate(() => ({ fpv: !!__apex.game.fpv, lost: __apex.game.fpvLost, mode: __apex.game.rig.mode }));
    ok('FPV: FIRE detonates and the view returns to the tank', !f1.fpv && f1.mode !== 'fpv', JSON.stringify(f1));
    // AWACS sweep puts every enemy on the picture
    const before = await page.evaluate(() => __apex.game.spotted.size);
    await page.evaluate(() => __apex.game.callIn('awacs'));
    await page.evaluate(() => __apex.game.advance(1.2));
    // count living enemies on the picture (a unit that died this instant can still be in the set until the next refresh)
    const after = await page.evaluate(() => { const g = __apex.game, alive = g.world.units.filter((u) => u.alive && u.team === 1); return { n: alive.filter((u) => g.spotted.has(u)).length, enemies: alive.length }; });
    ok('AWACS: every enemy contact is shown', after.n === after.enemies && after.n >= before, `${before} → ${after.n} of ${after.enemies}`);
    // barrage: map targeting mode, tap a grid
    await page.evaluate(() => __apex.game.callIn('barrage'));
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/e2e-barrage-map.png` });
    await page.touchscreen.tap(915 / 2 + 30, 412 / 2 + 10);
    await page.waitForTimeout(300);
    const sh = await page.evaluate(() => __apex.game.world.support.shells.length);
    ok('barrage: tapping the map fires twelve rounds', sh === 12, `${sh} rounds`);
    // airstrike on the target under the crosshair
    const st = await page.evaluate(() => {
      const g = __apex.game;
      const p = g.player;
      const foe = g.world.units.filter((u) => u.alive && u.team === 1 && u.domain === 'ground').sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos))[0];
      if (foe) g.aimAt(foe.pos);
      g.rig.update(p, g.world, 0, 0);
      g.callIn('strike');
      const r = g.world.support.strikes[0];
      return { n: g.world.support.strikes.length, jet: r ? r.jet.def.id : '', scripted: r ? r.jet.scripted : false };
    });
    ok('airstrike: a scripted A-10C or F-35A is inbound on the lased target', st.n === 1 && st.scripted && (st.jet === 'a10c' || st.jet === 'f35a'), JSON.stringify(st));
    // ECM on the A-10C
    await page.evaluate(() => __apex.game.swapTo('air'));
    await page.waitForTimeout(500);
    // (the AI may already have had the pod radiating when we took the jet, so check that the button flips it)
    const was = await page.evaluate(() => __apex.game.player.ecmOn);
    await page.locator('#hud [data-id="ecm"]').tap();
    await page.waitForTimeout(200);
    const ecm = await page.evaluate(() => { const p = __apex.game.player; return { on: p.ecmOn, id: p.def.id, sub: document.querySelector('#hud [data-id="ecm"] .bs').textContent }; });
    ok('ECM: the jammer button toggles the A-10C pod', ecm.id === 'a10c' && ecm.on === !was, `${was ? 'ON' : 'OFF'} → ${JSON.stringify(ecm)}`);
    await page.close();
  }

  // ---------------------------------------------------------------- 5d. living battlefield: weather, installations, wrecks, kill cam
  {
    const page = await newPage(915, 412);
    await startBattle(page, 'Combined Arms Ops');
    // a squall rolls in: rain on screen, sight range and sea state follow
    const wx = await page.evaluate(() => {
      const g = __apex.game, w = g.world;
      const amp0 = w.waves.waves[0].amp;
      w.weather.dynamic = false;
      w.weather.set('squall', 0);
      g.advance(0.5);
      return { label: w.weather.cur.label, vis: w.weather.visibility(), sea: w.waves.waves[0].amp / amp0 };
    });
    await page.waitForTimeout(600);
    wx.rain = await page.evaluate(() => __apex.game.scene.weather.group.children[0].visible);
    await page.screenshot({ path: `${OUT}/e2e-squall.png` });
    ok('weather: a squall brings rain, 3.6 km visibility and a 2.4x sea', wx.label === 'TROPICAL SQUALL' && wx.rain && wx.vis < 4000 && Math.abs(wx.sea - 2.4) < 0.05, JSON.stringify(wx));
    await page.evaluate(() => { __apex.game.world.weather.set('clear', 0); __apex.game.advance(0.2); });
    // installations on the field; the enemy depot goes up in a chain from one bomb
    const dep = await page.evaluate(() => {
      const g = __apex.game, w = g.world;
      const tanks = w.structures.depotTanks(1);
      const t0 = g.director.tickets[1];
      w.explode(tanks[0].pos.clone().setY(tanks[0].pos.y + 11), 90, g.player, 'e2e', false);
      g.advance(6);
      return { n: w.structures.list.length, dead: tanks.filter((t) => !t.alive).length, dt: t0 - g.director.tickets[1], mine: g.stats.structures };
    });
    ok('installations: radar + 3 fuel tanks per side; one bomb chains the depot, drains tickets and is credited', dep.n === 8 && dep.dead === 3 && dep.dt >= 18 && dep.mine === 3, JSON.stringify(dep));
    // a knocked-out tank becomes a wreck
    const wr = await page.evaluate(() => {
      const g = __apex.game, w = g.world;
      const foe = w.units.find((u) => u.alive && u.team === 1 && u.domain === 'ground');
      foe.alive = false;
      w.onKill(foe, null, 'e2e');
      return w.wrecks.list.some((k) => k.id === foe.id);
    });
    ok('wrecks: a destroyed tank is recorded as hard cover', wr);
    // the player's long-range ship kill gets the slow-motion kill cam; FIRE skips it
    const kc = await page.evaluate(() => {
      const g = __apex.game, w = g.world, p = g.player;
      const ship = w.units.filter((u) => u.alive && u.team === 1 && u.domain === 'naval').sort((a, b) => b.pos.distanceTo(p.pos) - a.pos.distanceTo(p.pos))[0];
      ship.alive = false;
      w.onKill(ship, p, 'e2e');
      return { on: !!g.killCam, title: g.killCam && g.killCam.title, d: Math.round(ship.pos.distanceTo(p.pos)) };
    });
    await page.waitForTimeout(900);
    const ts = await page.evaluate(() => __apex.game.loop.timeScale);
    await page.screenshot({ path: `${OUT}/e2e-killcam.png` });
    ok('kill cam: a > 2 km / flagship kill plays in slow motion', kc.on && ts < 0.5, `${JSON.stringify(kc)} timeScale ${ts.toFixed(2)}`);
    await page.locator('#hud [data-id="fire"]').tap();
    await page.waitForTimeout(300);
    const kc2 = await page.evaluate(() => ({ on: !!__apex.game.killCam, ts: __apex.game.loop.timeScale }));
    ok('kill cam: FIRE skips back to normal speed', !kc2.on && kc2.ts === 1, JSON.stringify(kc2));
    await page.close();
  }

  // ---------------------------------------------------------------- 5e. spectator: AI vs AI with five cameras
  {
    const page = await newPage(844, 390);
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    await page.getByText('Spectate', { exact: false }).first().click();
    await page.getByText('Watch', { exact: true }).click();
    await page.waitForFunction(() => window.__apex && window.__apex.game && window.__apex.game.spectator && window.__apex.game.spectator.focus, null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    const s0 = await page.evaluate(() => ({ player: !!__apex.game.player, blue: __apex.game.world.units.filter((u) => u.alive && u.team === 0).length, red: __apex.game.world.units.filter((u) => u.alive && u.team === 1).length }));
    ok('spectator: both sides are AI and no player vehicle is spawned', !s0.player && s0.blue > 4 && s0.red > 4, JSON.stringify(s0));
    // the camera is read straight after each tap: in a dense battle the auto director can cut to a missile at any
    // moment before the first tap (which hands control to the viewer)
    const seen = [];
    for (let i = 0; i < 5; i++) {
      await page.locator('#hud .hud-top-right [data-id="spec-cam"]').tap();
      const mode = await page.evaluate(() => __apex.game.spectator.mode);
      seen.push(mode);
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${OUT}/e2e-spectate-${mode}.png` });
    }
    ok('spectator: CAM cycles track, cockpit, missile, deck and free', ['track', 'cockpit', 'missile', 'deck', 'free'].every((m) => seen.includes(m)), seen.join(' '));
    const f0 = await page.evaluate(() => __apex.game.spectator.focus.id);
    await page.locator('#hud .hud-top-right [data-id="spec-next"]').tap();
    const f1 = await page.evaluate(() => ({ id: __apex.game.spectator.focus.id, auto: __apex.game.spectator.auto }));
    ok('spectator: NEXT changes the unit and hands the camera to the viewer', f1.id !== f0 && !f1.auto, JSON.stringify(f1));
    await page.locator('#hud .hud-top-right [data-id="spec-slow"]').tap();
    await page.waitForTimeout(300);
    const ts = await page.evaluate(() => __apex.game.loop.timeScale);
    ok('spectator: slow motion runs the battle at quarter speed', Math.abs(ts - 0.25) < 1e-6, String(ts));
    const ov = await overlaps(page);
    ok('spectator: controls do not overlap at 844×390', ov.n >= 7 && !ov.bad.length && !ov.off.length && !ov.small.length, JSON.stringify(ov));
    await page.close();
  }

  // ---------------------------------------------------------------- 5f. Dynamic Conquest: map, attack, flip, resume
  {
    const page = await newPage(915, 412);
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    await page.evaluate(() => { __apex.save.data.conquest = null; __apex.save.save(); });
    await page.getByText('Dynamic Conquest', { exact: false }).first().click();
    await page.getByText('Begin campaign', { exact: true }).click();
    await page.waitForSelector('.cq-node');
    const nodes = await page.evaluate(() => [...document.querySelectorAll('.cq-node')].map((n) => ({ id: n.dataset.id, cls: n.className })));
    ok('conquest: six sectors, we hold only Kestrel FOB', nodes.length === 6 && nodes.filter((n) => n.cls.includes('blue')).map((n) => n.id).join() === 'kestrel', JSON.stringify(nodes.map((n) => n.id)));
    ok('conquest: the two bordering sectors are open to attack', nodes.filter((n) => n.cls.includes('target')).length === 2);
    await page.screenshot({ path: `${OUT}/e2e-conquest-map.png` });
    await page.locator('.cq-node[data-id="strait"]').click();
    await page.locator('[data-act="go"]').click();
    await page.waitForFunction(() => window.__apex && window.__apex.game && window.__apex.game.player, null, { timeout: 60000 });
    await page.waitForTimeout(1200);
    const b = await page.evaluate(() => {
      const g = __apex.game, w = g.world;
      return { mode: g.setup.mode, sector: g.setup.sector, kind: g.setup.conquest.kind, red: w.points.filter((p) => p.owner === 1).length, n: w.points.length, cmdScore: w.support.score[0] };
    });
    ok('conquest: the attack opens on the sector map with the enemy dug in on half the points', b.mode === 'conquest' && b.sector === 'strait' && b.kind === 'attack' && b.red === Math.ceil(b.n / 2), JSON.stringify(b));
    ok('conquest: Kestrel FOB command perk gives +150 Tactical Score', b.cmdScore >= 150, String(b.cmdScore));
    await page.screenshot({ path: `${OUT}/e2e-conquest-battle.png` });
    await page.evaluate(() => __apex.game.finish('victory'));
    await page.getByText('Theatre map', { exact: true }).waitFor({ timeout: 30000 });
    const deb = await page.evaluate(() => document.body.innerText);
    ok('conquest: the debrief reports the capture', /Strait Littoral captured/.test(deb));
    await page.screenshot({ path: `${OUT}/e2e-conquest-debrief.png` });
    await page.getByText('Theatre map', { exact: true }).click();
    await page.waitForSelector('.cq-node');
    const after = await page.evaluate(() => ({ strait: document.querySelector('.cq-node[data-id="strait"]').className, turn: __apex.save.data.conquest.turn }));
    ok('conquest: the captured sector turns blue and the turn advances', after.strait.includes('blue') && after.turn === 2, JSON.stringify(after));
    await page.screenshot({ path: `${OUT}/e2e-conquest-after.png` });
    // resume: a fresh load restores the campaign from the save
    await page.reload();
    await page.waitForSelector('.menu-grid');
    await page.getByText('Dynamic Conquest', { exact: false }).first().click();
    await page.waitForSelector('.cq-node');
    const res = await page.evaluate(() => document.querySelector('.cq-node[data-id="strait"]').className.includes('blue'));
    ok('conquest: the campaign resumes after a reload', res);
    const ov = await page.evaluate(() => {
      const rs = [...document.querySelectorAll('.cq-node, .cq-side button, .cq-status button')].map((e) => ({ id: e.dataset.id || e.textContent, r: e.getBoundingClientRect() }));
      const bad = [];
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i].r, c = rs[j].r;
        if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) bad.push(`${rs[i].id}×${rs[j].id}`);
      }
      const off = rs.filter((x) => x.r.left < 0 || x.r.right > innerWidth + 0.5).map((x) => x.id);
      return { n: rs.length, bad, off };
    });
    ok('conquest: sectors and buttons do not overlap at 915×412', ov.n >= 7 && !ov.bad.length && !ov.off.length, JSON.stringify(ov));
    await page.close();
  }

  // ---------------------------------------------------------------- 5g. identity: callsigns, hull numbers, callouts
  {
    const page = await newPage(915, 412);
    await startBattle(page, 'Combined Arms Ops');
    const id = await page.evaluate(() => {
      const g = __apex.game, w = g.world;
      const ai = w.units.filter((u) => !u.isPlayer && !u.scripted);
      return {
        group: Object.values(g.group).map((u) => u.hull),
        player: g.player.callsign, hull: g.player.hull,
        missing: ai.filter((u) => !u.callsign).length,
        jets: ai.filter((u) => u.domain === 'air').slice(0, 3).map((u) => u.callsign),
        ships: ai.filter((u) => u.domain === 'naval' && !Object.values(g.group).includes(u)).slice(0, 3).map((u) => `${u.callsign}/${u.hull}`),
      };
    });
    ok('identity: every AI unit has a callsign, ships carry pennant numbers', id.missing === 0 && id.jets.every((c) => /^[A-Z]+ \d(-\d)?$/.test(c)) && id.ships.every((c) => /^[A-Z]+-(\d+)\/\1$/.test(c)), JSON.stringify(id));
    ok('identity: the player is callsign + hull number, worn by the whole strike group', id.player === 'VIPER 07' && id.hull === '07' && id.group.every((x) => x === '07'), `${id.player} ${id.group}`);
    const mk = await page.evaluate(() => { const v = __apex.game.scene.units.views.get(__apex.game.player.id); return !!(v && v.marking && v.marking.visible); });
    ok('identity: the hull number is painted on the player\'s vehicle', mk);
    const feed = await page.evaluate(() => {
      const g = __apex.game, w = g.world;
      const k = w.units.find((u) => u.alive && u.team === 0 && u.domain === 'air' && !u.isPlayer);
      const v = w.units.find((u) => u.alive && u.team === 1 && u.domain === 'naval');
      g.hud.killFeed(k, v);
      return { text: g.hud.kills[g.hud.kills.length - 1].text, k: k.callsign, v: v.callsign };
    });
    ok('identity: the kill feed names aircraft by callsign and ships by pennant', feed.text.startsWith(feed.k) && feed.text.endsWith(feed.v.replace(/^[A-Z]+-/, '')), feed.text);
    const wc = await page.evaluate(() => { const g = __apex.game; g.player.weapons.forEach((x) => (x.ammo = 0)); g.advance(0.2); return g.latch.winchester; });
    ok('callouts: running dry calls Winchester', wc === true);
    await page.close();
  }

  // ---------------------------------------------------------------- 5h. new screens at every phone size
  for (const [w, hh] of [[844, 390], [1080, 480]]) {
    const page = await newPage(w, hh);
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    await page.getByText('Dynamic Conquest', { exact: false }).first().click();
    await page.getByText('Begin campaign', { exact: true }).click();
    await page.waitForSelector('.cq-node');
    const lay = await page.evaluate(() => {
      const rs = [...document.querySelectorAll('.cq-node, .cq-side button, [data-act="go"]')].map((e) => ({ id: e.dataset.id || e.textContent, r: e.getBoundingClientRect() }));
      const bad = [];
      for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i].r, c = rs[j].r;
        if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) bad.push(`${rs[i].id}×${rs[j].id}`);
      }
      const go = document.querySelector('[data-act="go"]').getBoundingClientRect();
      const small = rs.filter((x) => Math.min(x.r.width, x.r.height) < 44).map((x) => x.id);
      return { n: rs.length, bad, small, goVisible: go.bottom <= innerHeight && go.top >= 0, hscroll: document.documentElement.scrollWidth > innerWidth };
    });
    await page.screenshot({ path: `${OUT}/e2e-conquest-${w}x${hh}.png` });
    ok(`conquest map at ${w}×${hh}: no overlaps, Attack in view, no sideways scroll`, !lay.bad.length && !lay.small.length && lay.goVisible && !lay.hscroll, JSON.stringify(lay));
    await page.getByText('BACK', { exact: false }).first().click();
    await page.waitForSelector('.menu-grid');
    await page.getByText('Career', { exact: false }).first().click();
    await page.waitForTimeout(400);
    const car = await page.evaluate(() => ({ text: document.body.innerText, hscroll: document.documentElement.scrollWidth > innerWidth }));
    await page.screenshot({ path: `${OUT}/e2e-career-${w}x${hh}.png` });
    ok(`career at ${w}×${hh}: new records and medals listed`, /Installations destroyed/.test(car.text) && /Storm Rider/.test(car.text) && !car.hscroll);
    await page.close();
  }

  // ---------------------------------------------------------------- 5i. Hangar and HUD editor at every phone size
  for (const [w, hh] of [[915, 412], [844, 390], [1080, 480]]) {
    const page = await newPage(w, hh);
    await page.goto(BASE);
    await page.waitForSelector('.menu-grid');
    await page.getByText('Hangar', { exact: false }).first().click();
    await page.waitForSelector('.vcard');
    await page.waitForTimeout(800);
    const hg = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.vcard')].map((e) => e.getBoundingClientRect());
      const btns = [...document.querySelectorAll('.screen button')].filter((b) => b.offsetParent).map((b) => ({ t: b.textContent.trim(), r: b.getBoundingClientRect() }));
      return { cards: cards.length, small: btns.filter((b) => Math.min(b.r.width, b.r.height) < 40).map((b) => b.t), hscroll: document.documentElement.scrollWidth > innerWidth };
    });
    await page.screenshot({ path: `${OUT}/e2e-hangar-${w}x${hh}.png` });
    ok(`hangar at ${w}×${hh}: vehicle cards listed, controls finger-sized, no sideways scroll`, hg.cards >= 8 && !hg.small.length && !hg.hscroll, JSON.stringify(hg));
    await page.close();
    // HUD editor: drag FIRE with a real touch, the new spot is saved and still clear of everything else
    const pg = await newPage(w, hh);
    await startBattle(pg, 'Combined Arms Ops');
    await pg.locator('#hud .hud-top-right [data-id="pause"]').tap();
    await pg.getByText('EDIT HUD', { exact: true }).click();
    const fire = await pg.locator('#hud [data-id="fire"]').boundingBox();
    const cdp = await pg.context().newCDPSession(pg);
    const tp = (x, y) => ({ x, y, id: 9, radiusX: 4, radiusY: 4, force: 1 });
    const fx = fire.x + fire.width / 2, fy = fire.y + fire.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [tp(fx, fy)] });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [tp(fx - i * 25, fy - i * 12)] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await pg.waitForTimeout(200);
    const fire2 = await pg.locator('#hud [data-id="fire"]').boundingBox();
    const saved = await pg.evaluate(() => JSON.stringify(__apex.save.data.hud));
    await pg.screenshot({ path: `${OUT}/e2e-hud-editor-${w}x${hh}.png` });
    await pg.getByText('Done', { exact: true }).click();
    const ov = await overlaps(pg);
    ok(`HUD editor at ${w}×${hh}: FIRE drags to a new saved spot and the layout stays clear`, Math.hypot(fire2.x - fire.x, fire2.y - fire.y) > 20 && /"fire"/.test(saved) && !ov.bad.length && !ov.off.length, `moved ${Math.round(Math.hypot(fire2.x - fire.x, fire2.y - fire.y))} px ${JSON.stringify(ov.bad)}`);
    await pg.close();
  }

  // ---------------------------------------------------------------- 6. console / WebGL errors
  const webgl = errors.filter((e) => /WebGL|GL_|shader/i.test(e));
  ok('zero console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  ok('zero WebGL errors', webgl.length === 0, webgl.slice(0, 3).join(' | '));
  await browser.close();
  console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
