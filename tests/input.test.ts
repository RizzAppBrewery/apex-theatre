import { beforeEach, describe, expect, it } from 'vitest';
import { Input, aimCurve } from '../src/input/Input';

/** Minimal DOM stand-ins: handlers are kept per type and invoked with plain pointer-event objects. */
type H = (e: any) => void;
const bus = () => {
  const map = new Map<string, Set<H>>();
  return {
    map,
    addEventListener: (t: string, h: H) => { if (!map.has(t)) map.set(t, new Set()); map.get(t)!.add(h); },
    removeEventListener: (t: string, h: H) => map.get(t)?.delete(h),
    fire: (t: string, e: any) => map.get(t)?.forEach((h) => h(e)),
  };
};
let win: ReturnType<typeof bus> & { innerWidth: number; innerHeight: number };
let surface: ReturnType<typeof bus> & { style: Record<string, string>; contains: (x: unknown) => boolean };
let canvas: { tagName: string };
const ev = (pointerId: number, x: number, y: number, t: number) => ({ pointerId, pointerType: 'touch', clientX: x, clientY: y, timeStamp: t, target: canvas, preventDefault() {} });

beforeEach(() => {
  win = Object.assign(bus(), { innerWidth: 900, innerHeight: 400 });
  surface = Object.assign(bus(), { style: {}, contains: () => false });
  canvas = { tagName: 'CANVAS' };
  (globalThis as any).window = win;
  (globalThis as any).document = { addEventListener() {}, removeEventListener() {}, pointerLockElement: null };
});

describe('aim curve', () => {
  it('slow drags are fine-grained, fast swipes accelerate, and it is monotonic in speed', () => {
    const slow = aimCurve(10, 60), mid = aimCurve(10, 1200), fast = aimCurve(10, 3500);
    expect(slow).toBeGreaterThan(0);
    expect(slow / 10).toBeLessThan(0.0042 * 0.6);
    expect(mid).toBeGreaterThan(slow);
    expect(fast / slow).toBeGreaterThan(3);
    for (let s = 0; s < 4000; s += 100) expect(aimCurve(10, s + 100)).toBeGreaterThanOrEqual(aimCurve(10, s));
  });
  it('is odd-symmetric and scales with sensitivity', () => {
    expect(aimCurve(-25, 800)).toBeCloseTo(-aimCurve(25, 800));
    expect(aimCurve(25, 800, 2)).toBeCloseTo(aimCurve(25, 800) * 2);
  });
});

describe('multi-touch', () => {
  it('a left-thumb stick and a right-thumb aim drag run at once without stealing each other', () => {
    const inp = new Input(surface as any);
    // left thumb lands on the battlefield canvas, right thumb too
    win.fire('pointerdown', ev(1, 150, 300, 0));
    win.fire('pointerdown', ev(2, 700, 200, 5));
    expect(inp.stick.active).toBe(true);
    expect(inp.stick.id).toBe(1);
    win.fire('pointermove', ev(1, 150, 240, 50));
    win.fire('pointermove', ev(2, 760, 200, 60));
    expect(inp.stick.y).toBeCloseTo(1);
    expect(inp.aimYaw).toBeGreaterThan(0);
    // the aim finger lifts: the stick keeps driving
    win.fire('pointerup', ev(2, 760, 200, 80));
    expect(inp.stick.active).toBe(true);
    const yaw = inp.aimYaw;
    win.fire('pointermove', ev(1, 150, 250, 100));
    expect(inp.aimYaw).toBe(yaw);
    // a third finger on the right picks up aiming
    win.fire('pointerdown', ev(3, 650, 150, 120));
    win.fire('pointermove', ev(3, 650, 120, 140));
    expect(inp.aimPitch).toBeLessThan(0);
    win.fire('pointerup', ev(1, 150, 250, 200));
    expect(inp.stick.active).toBe(false);
    expect(inp.stick.x).toBe(0);
    inp.dispose();
  });
  it('the stick floats: dragging past its rim pulls the origin along and stays at full deflection', () => {
    const inp = new Input(surface as any);
    win.fire('pointerdown', ev(1, 150, 300, 0));
    win.fire('pointermove', ev(1, 150, 100, 30));
    expect(inp.stick.y).toBeCloseTo(1);
    expect(inp.stick.oy).toBeCloseTo(160);
    win.fire('pointermove', ev(1, 150, 160, 60));
    expect(inp.stick.y).toBeCloseTo(0);
    inp.dispose();
  });
  it('a quick still touch is a tap (by event time, so a slow frame cannot turn it into a hold)', () => {
    const inp = new Input(surface as any);
    win.fire('pointerdown', ev(4, 600, 200, 1000));
    win.fire('pointerup', ev(4, 603, 202, 1120));
    expect(inp.taps).toEqual([{ x: 603, y: 202 }]);
    win.fire('pointerdown', ev(5, 600, 200, 2000));
    win.fire('pointerup', ev(5, 640, 200, 2050));
    expect(inp.taps.length).toBe(1);
    inp.dispose();
  });
  it('touches on HUD buttons (not the canvas) never start the stick or aim', () => {
    const inp = new Input(surface as any);
    win.fire('pointerdown', { ...ev(6, 150, 300, 0), target: { tagName: 'BUTTON' } });
    expect(inp.stick.active).toBe(false);
    inp.dispose();
  });
});
