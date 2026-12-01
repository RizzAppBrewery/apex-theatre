import { Vector3 } from 'three';
import { leadSolution } from '../sim/ballistics/guidance';

/**
 * Player targeting maths, kept free of the DOM and the renderer so it can be unit-tested: where to aim at a moving
 * target (the ballistic intercept point), which target the touch aim assist should pull toward, which HUD marker a
 * tap meant, and the order the LOCK button walks through enemy aircraft.
 */

/** Touch aim-assist acquisition cones in degrees: generous for aircraft, tight for surface targets. */
export const ASSIST_CONE = { air: { open: 7.5, zoom: 4.0 }, surface: { open: 3.2, zoom: 1.2 } } as const;
/** Tap-to-lock hit radius on a touchscreen and with a mouse (px). */
export const TAP_RADIUS = { touch: 72, mouse: 44 } as const;
/** Smart LOCK: aircraft inside this cone around the crosshair come first (degrees). */
export const LOCK_CONE_DEG = 35;
/** Furthest an aircraft can be locked or tracked from its HUD marker (m). */
export const AIR_LOCK_RANGE = 12000;
/** Seconds from pressing LOCK to the lock tone. */
export const LOCK_ACQUIRE_S = 0.5;

export interface Target { pos: Vector3; vel: Vector3; domain: string; alive: boolean; team: number; def: { dims: [number, number, number] } }
export interface Shell { speed: number; drag: number }

const _t = new Vector3(), _d = new Vector3();

/**
 * Where to point to hit a moving target: its position after the round's time of flight (drag included). Gravity is
 * left out because the gun computer already elevates for drop to whatever point the sight is on. Returns the time
 * of flight; `out` receives the intercept point.
 */
export function interceptPoint(shooter: Vector3, target: Target, shell: Shell | null, out: Vector3): number {
  _t.copy(target.pos);
  if (target.domain === 'ground') _t.y += target.def.dims[1] * 0.6;
  if (!shell || target.vel.lengthSq() < 0.25) { out.copy(_t); return shell ? shooter.distanceTo(_t) / shell.speed : 0; }
  return leadSolution(shooter, _t, target.vel, shell.speed, shell.drag, false, out);
}

/**
 * The target the aim assist should pull toward: the enemy whose intercept point sits closest to the crosshair inside
 * the assist cone (wider for aircraft). `outDir` receives the unit direction from the camera to that point.
 */
export function pickAssist(cam: Vector3, dir: Vector3, zoomed: boolean, team: number, cands: Iterable<Target>, shell: Shell | null, outDir: Vector3): Target | null {
  let best: Target | null = null, bestScore = Infinity;
  for (const u of cands) {
    if (!u.alive || u.team === team) continue;
    const cone = (u.domain === 'air' ? ASSIST_CONE.air : ASSIST_CONE.surface)[zoomed ? 'zoom' : 'open'] * Math.PI / 180;
    interceptPoint(cam, u, shell, _d);
    _d.sub(cam).normalize();
    const a = Math.acos(Math.max(-1, Math.min(1, _d.dot(dir))));
    if (a > cone) continue;
    // normalised by the cone so a plane near the edge of its wide cone does not beat a tank dead centre
    const score = a / cone;
    if (score < bestScore) { bestScore = score; best = u; outDir.copy(_d); }
  }
  return best;
}

/**
 * Which marker a tap meant: an enemy aircraft within the radius wins over anything else (the closest aircraft to the
 * finger); otherwise the closest marker of any kind. Returns the index, or -1.
 */
export function pickMarker(markers: { x: number; y: number; air: boolean }[], x: number, y: number, radius: number): number {
  let air = -1, any = -1, ad = radius * radius, nd = radius * radius;
  markers.forEach((m, i) => {
    const d = (m.x - x) ** 2 + (m.y - y) ** 2;
    if (m.air && d <= ad) { ad = d; air = i; }
    if (d <= nd) { nd = d; any = i; }
  });
  return air >= 0 ? air : any;
}

/**
 * The order LOCK walks through enemy aircraft: those inside the 35° cone around the crosshair first, nearest the
 * crosshair first (ties go to the closer jet); then every other aircraft in range, nearest first.
 */
export function lockOrder<T extends Target>(from: Vector3, aim: Vector3, team: number, cands: Iterable<T>, range = AIR_LOCK_RANGE): T[] {
  const cos = Math.cos(LOCK_CONE_DEG * Math.PI / 180);
  const inCone: { u: T; s: number }[] = [], rest: { u: T; s: number }[] = [];
  for (const u of cands) {
    if (!u.alive || u.team === team || u.domain !== 'air') continue;
    _d.subVectors(u.pos, from);
    const d = _d.length();
    if (d > range || d < 1) continue;
    const c = _d.dot(aim) / d;
    if (c >= cos) inCone.push({ u, s: Math.acos(Math.min(1, c)) + d / 60000 });
    else rest.push({ u, s: d });
  }
  inCone.sort((a, b) => a.s - b.s);
  rest.sort((a, b) => a.s - b.s);
  return [...inCone, ...rest].map((x) => x.u);
}

/** The next target after `current` in a LOCK cycle, or null when the cycle has gone all the way round (unlock). */
export function nextInCycle<T>(order: T[], current: T | null): T | null {
  if (!order.length) return null;
  if (!current) return order[0];
  const i = order.indexOf(current);
  if (i < 0) return order[0];
  return i + 1 < order.length ? order[i + 1] : null;
}

/**
 * Whether the sight is on the lead point: the angle between the crosshair and the intercept point is inside the
 * target's own angular size (at least 0.6°), so a burst fired now meets the aircraft.
 */
export function inSolution(cam: Vector3, dir: Vector3, lead: Vector3, target: Target): boolean {
  _d.subVectors(lead, cam);
  const dist = _d.length();
  if (dist < 1) return true;
  const a = Math.acos(Math.max(-1, Math.min(1, _d.dot(dir) / dist)));
  const size = Math.max(target.def.dims[0], target.def.dims[2], 8);
  return a <= Math.max(0.6 * Math.PI / 180, Math.atan(size / dist));
}
