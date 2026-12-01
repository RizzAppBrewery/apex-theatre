import type { AmmoType } from '../../data/weapons';
import type { ArmorFace } from '../../data/vehicles';

export const RAD2DEG = 180 / Math.PI;

/** Effective line-of-sight thickness of a plate hit at `angle` radians from its normal. */
export function effectiveThickness(base: number, angle: number) {
  return base / Math.max(Math.cos(angle), 0.12);
}

export type PenKind = 'KE' | 'CE' | 'HE';
export function penKind(t: AmmoType | 'MISSILE_CE' | 'MISSILE_HE'): PenKind {
  switch (t) {
    case 'APFSDS': case 'AP': case 'API': case 'SAP': return 'KE';
    case 'HEAT': case 'MPAT': case 'MISSILE_CE': return 'CE';
    default: return 'HE';
  }
}

/** Probability that a round ricochets/fails to fuse at `angleDeg` from the plate normal. */
export function ricochetChance(kind: PenKind, angleDeg: number) {
  if (kind === 'KE') {
    if (angleDeg <= 60) return 0;
    if (angleDeg >= 80) return 1;
    // ramps sharply past 72°
    const t = (angleDeg - 60) / 20;
    return angleDeg > 72 ? 0.5 + 0.5 * t : 0.15 * t;
  }
  if (kind === 'CE') {
    if (angleDeg <= 68) return 0;
    if (angleDeg >= 82) return 1;
    return (angleDeg - 68) / 14;
  }
  return 0;
}

export interface PenInput {
  kind: PenKind;
  pen: number; // mm at this range
  face: ArmorFace;
  angle: number; // radians from (sloped) face normal
  eraIntact: boolean;
  tandem?: boolean;
  roll: number; // uniform 0..1 random for ricochet
  eraRoll?: number; // uniform 0..1 random for ERA effectiveness
}
export interface PenResult {
  result: 'pen' | 'ricochet' | 'nonpen';
  effThickness: number;
  effPen: number;
  eraTriggered: boolean;
  residual: number; // remaining pen after armor (mm), drives spall
}

/**
 * Core penetration resolver. KE uses the face's KE-equivalent, CE uses its CE-equivalent,
 * ERA reduces CE by 65–80 % (tandem charges mostly defeat it) and KE by ~25 %.
 */
export function resolvePenetration(i: PenInput): PenResult {
  const deg = i.angle * RAD2DEG;
  const base = i.kind === 'KE' ? i.face.ke : i.kind === 'CE' ? i.face.ce : i.face.ke;
  const effT = effectiveThickness(base, i.angle);
  let pen = i.pen;
  let eraTriggered = false;
  if (i.eraIntact && i.face.era && i.kind !== 'HE') {
    eraTriggered = true;
    const r = i.eraRoll ?? 0.5;
    if (i.kind === 'CE') pen *= i.tandem ? 0.9 : 1 - (0.65 + 0.15 * r);
    else pen *= 0.75;
  }
  if (i.roll < ricochetChance(i.kind, deg)) {
    return { result: 'ricochet', effThickness: effT, effPen: pen, eraTriggered, residual: 0 };
  }
  if (pen > effT) return { result: 'pen', effThickness: effT, effPen: pen, eraTriggered, residual: pen - effT };
  return { result: 'nonpen', effThickness: effT, effPen: pen, eraTriggered, residual: 0 };
}

/** Probability of penetration across uniform ricochet rolls — used by Protection Analysis UI. */
export function penProbability(kind: PenKind, pen: number, face: ArmorFace, angle: number, eraIntact: boolean, tandem = false) {
  const deg = angle * RAD2DEG;
  const r = resolvePenetration({ kind, pen, face, angle, eraIntact, tandem, roll: 1, eraRoll: 0.5 });
  if (r.result !== 'pen') return 0;
  return 1 - ricochetChance(kind, deg);
}

/** HE overpressure penetration in mm from filler mass (kg TNT). */
export function hePen(explosiveKg: number) {
  return Math.min(120, 12 + 22 * Math.cbrt(explosiveKg) * 2.2);
}
