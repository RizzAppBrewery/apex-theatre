import { Vector3 } from 'three';

const _r = new Vector3(), _v = new Vector3(), _om = new Vector3();

/**
 * Proportional navigation: a = N · Ω × Vm, Ω = (r × v_rel) / |r|².
 * Writes lateral acceleration (m/s²) into `out`, clamped to maxAccel.
 */
export function pnAccel(mPos: Vector3, mVel: Vector3, tPos: Vector3, tVel: Vector3, N: number, maxAccel: number, out: Vector3) {
  _r.subVectors(tPos, mPos);
  _v.subVectors(tVel, mVel);
  const r2 = Math.max(1, _r.lengthSq());
  _om.crossVectors(_r, _v).divideScalar(r2);
  out.crossVectors(_om, mVel).multiplyScalar(N);
  // add a small pursuit term so slow/no-closure geometries still converge
  const speed = mVel.length() || 1;
  const pursuit = _r.normalize().multiplyScalar(speed).sub(mVel).multiplyScalar(0.8);
  out.add(pursuit);
  const l = out.length();
  if (l > maxAccel) out.multiplyScalar(maxAccel / l);
  return out;
}

/**
 * Lead solution for a ballistic shooter: returns time of flight and writes aim point.
 * Iterates intercept with gravity drop compensation (flat fire approximation with drag).
 */
export function leadSolution(shooter: Vector3, target: Vector3, tVel: Vector3, speed: number, drag: number, gravity: boolean, out: Vector3) {
  let t = shooter.distanceTo(target) / speed;
  for (let i = 0; i < 4; i++) {
    out.copy(target).addScaledVector(tVel, t);
    const d = shooter.distanceTo(out);
    // drag-adjusted time of flight: v(t) = v0/(1+k v0 t) => d = ln(1+k v0 t)/k
    t = drag > 0 ? (Math.exp(Math.min(20, drag * d)) - 1) / (drag * speed) : d / speed;
  }
  out.copy(target).addScaledVector(tVel, t);
  if (gravity) out.y += 0.5 * 9.81 * t * t;
  return t;
}
