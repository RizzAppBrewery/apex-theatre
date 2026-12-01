import { Quaternion, Vector3 } from 'three';
import type { VehicleDef } from '../../data/vehicles';
import type { Unit } from './Unit';

/**
 * Burnt-out ground vehicles that stay on the battlefield as hard cover. A wreck is an oriented box (the hull's
 * footprint, 90 % of its height) that stops shells and missiles and breaks line of sight between ground units.
 * The newest MAX_WRECKS are kept; the oldest is cleared when another one is added.
 */
export const MAX_WRECKS = 24;

export interface Wreck {
  id: number;
  def: VehicleDef;
  camo: number;
  pos: Vector3;
  quat: Quaternion;
  heading: number;
  /** half extents: x (width), y (height), z (length) */
  hx: number; hy: number; hz: number;
  /** the dead unit has left the unit list, so the wreck itself now stops rounds */
  solid: boolean;
  unit: Unit | null;
}

const _o = new Vector3(), _d = new Vector3();

export class WreckField {
  readonly list: Wreck[] = [];
  add(u: Unit) {
    if (u.domain !== 'ground' || this.list.some((w) => w.id === u.id)) return;
    const d = u.def.dims;
    this.list.push({
      id: u.id, def: u.def, camo: u.camo, pos: u.pos.clone(), quat: u.quat.clone(), heading: u.heading,
      hx: d[0] * 0.5, hy: d[1] * 0.45, hz: d[2] * 0.5, solid: false, unit: u,
    });
    if (this.list.length > MAX_WRECKS) this.list.shift();
  }

  /** The dead unit is leaving the unit list: freeze the wreck where the hulk came to rest. */
  settle(u: Unit) {
    const w = this.list.find((x) => x.id === u.id);
    if (!w) return;
    w.pos.copy(u.pos);
    w.pos.y -= 0.3; // settled on its burnt-out suspension
    w.quat.copy(u.quat);
    w.heading = u.heading;
    w.solid = true;
    w.unit = null;
  }

  /**
   * First wreck the segment a→b passes through, and the fraction along it, or null. `solidOnly` skips hulks still
   * in the unit list (those are hit through the damage model instead).
   */
  intersect(a: Vector3, b: Vector3, solidOnly: boolean, out?: { t: number }): Wreck | null {
    let best: Wreck | null = null, bestT = Infinity;
    const lowY = Math.min(a.y, b.y);
    for (const w of this.list) {
      if (solidOnly && !w.solid) continue;
      if (lowY > w.pos.y + w.hy * 2) continue;
      const t = segBox(a, b, w);
      if (t >= 0 && t < bestT) { bestT = t; best = w; }
    }
    if (best && out) out.t = bestT;
    return best;
  }
}

/** Segment vs oriented box (slab test in the hull's frame). Returns the entry fraction 0..1, or -1. */
function segBox(a: Vector3, b: Vector3, w: Wreck): number {
  const s = Math.sin(w.heading), c = Math.cos(w.heading);
  // local frame: +Z forward (sinθ, cosθ), +X left (cosθ, -sinθ), box spans y 0..2hy above the hull origin
  const ox = a.x - w.pos.x, oz = a.z - w.pos.z;
  _o.set(ox * c - oz * s, a.y - w.pos.y - w.hy, ox * s + oz * c);
  const dx = b.x - a.x, dz = b.z - a.z;
  _d.set(dx * c - dz * s, b.y - a.y, dx * s + dz * c);
  let t0 = 0, t1 = 1;
  const ext = [w.hx, w.hy, w.hz];
  for (let k = 0; k < 3; k++) {
    const o = _o.getComponent(k), d = _d.getComponent(k), e = ext[k];
    if (Math.abs(d) < 1e-9) { if (o < -e || o > e) return -1; continue; }
    let ta = (-e - o) / d, tb = (e - o) / d;
    if (ta > tb) { const x = ta; ta = tb; tb = x; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return -1;
  }
  return t0;
}
