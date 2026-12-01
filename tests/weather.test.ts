import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { World } from '../src/sim/world/World';
import { MAP_BY_ID } from '../src/data/maps';
import { VEHICLE_BY_ID } from '../src/data/vehicles';
import { Weather, CLIMATE, WEATHER } from '../src/sim/world/Weather';
import { Rng } from '../src/core/math';

const idle = () => undefined;

describe('dynamic weather', () => {
  it('starts from the time of day, rolls fronts the theatre allows, and blends smoothly', () => {
    expect(new Weather('alpine', 'storm', new Rng(1)).state).toBe('blizzard');
    expect(new Weather('littoral', 'storm', new Rng(1)).state).toBe('squall');
    const wx = new Weather('fjord', 'noon', new Rng(7));
    expect(wx.state).toBe('clear');
    const seen = new Set<string>();
    let prevRain = wx.cur.rain, maxJump = 0;
    for (let t = 0; t < 3600 * 2; t++) { // two hours at 1 Hz
      const k = wx.step(1);
      if (k) seen.add(k);
      maxJump = Math.max(maxJump, Math.abs(wx.cur.rain - prevRain));
      prevRain = wx.cur.rain;
    }
    expect(seen.size).toBeGreaterThan(1);
    for (const k of seen) expect(CLIMATE.fjord).toContain(k);
    // a 40 s blend never steps the rain more than a few percent per second
    expect(maxJump).toBeLessThan(0.06);
  });

  it('a squall shortens sight lines, roughens the sea, raises the wind and throws lightning', () => {
    const w = new World(MAP_BY_ID.hormuz, 'noon', 11);
    w.weather.dynamic = false;
    const a = w.spawn(VEHICLE_BY_ID.m1a2sep3, 0, new Vector3(-1800, 0, -400), 0);
    // a jet 7 km out: inside the 9 km clear-air sight range, outside it in rain (x0.72 for thermal sights)
    const b = w.spawn(VEHICLE_BY_ID.su57, 1, new Vector3(-1800, 3000, 6200), 0);
    w.step(1 / 60, idle);
    expect(a.pos.distanceTo(b.pos)).toBeGreaterThan(6600);
    expect(w.canSee(a, b)).toBe(true);
    const amp0 = w.waves.waves[0].amp;
    w.weather.set('squall', 0);
    for (let i = 0; i < 60; i++) w.step(1 / 60, idle);
    expect(w.canSee(a, b)).toBe(false); // 9 km x 0.72 = 6.5 km
    expect(w.waves.waves[0].amp).toBeCloseTo(amp0 * WEATHER.squall.sea, 3);
    expect(Math.hypot(w.windX, w.windZ)).toBeCloseTo(WEATHER.squall.wind, 3);
    expect(w.weather.visibility()).toBeLessThan(4000);
    let s0 = w.weather.strikes;
    for (let i = 0; i < 60 * 120; i++) w.weather.step(1 / 60);
    expect(w.weather.strikes).toBeGreaterThan(s0);
    // the front passes: everything returns to the base state
    w.weather.set('clear', 0);
    s0 = w.weather.strikes;
    w.step(1 / 60, idle);
    expect(a.pos.distanceTo(b.pos)).toBeLessThan(8800);
    expect(w.canSee(a, b)).toBe(true);
    expect(w.waves.waves[0].amp).toBeCloseTo(amp0, 3);
    for (let i = 0; i < 60 * 60; i++) w.weather.step(1 / 60);
    expect(w.weather.strikes).toBe(s0);
  }, 30000);
});
