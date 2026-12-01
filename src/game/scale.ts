import type { QualityName } from '../render/engine/Renderer';
import { SCALE_PRESETS, reserveFor } from '../sim/ai/BattleDirector';

export type { QualityName };

/**
 * The largest battle each graphics preset allows. Far units draw as instanced low-detail copies, so even Massive
 * (60 active) stays inside the draw-call budget; Low caps at Standard to spare the CPU on older phones.
 */
export const MAX_SCALE: Record<QualityName, number> = { low: SCALE_PRESETS.standard, medium: SCALE_PRESETS.intense, high: SCALE_PRESETS.massive, ultra: SCALE_PRESETS.massive };

export const SCALE_OPTIONS = [
  { v: SCALE_PRESETS.standard, label: 'Standard 32' },
  { v: SCALE_PRESETS.intense, label: 'Intense 44' },
  { v: SCALE_PRESETS.massive, label: 'Massive 60' },
];

/** Default scale for a mode: Combined Arms (and spectating) open at Intense, skirmish at Standard. */
export function defaultScale(mode: string, q: QualityName) {
  return Math.min(mode === 'skirmish' ? SCALE_PRESETS.standard : SCALE_PRESETS.intense, MAX_SCALE[q]);
}

/** Campaign missions were authored at 16–32 units: scale them up to the 32–44 band, keeping their balance. */
export function missionScale(authored: number, q: QualityName) {
  return Math.min(Math.max(SCALE_PRESETS.standard, Math.min(SCALE_PRESETS.intense, Math.round(authored * 1.6))), MAX_SCALE[q]);
}

/** Mission reserves scaled so the smaller side has at least 60, keeping any deliberate imbalance between sides. */
export function missionReserve(authored: [number, number], scale: number): [number, number] {
  const k = Math.max(reserveFor(scale), 60) / Math.max(1, Math.min(authored[0], authored[1]));
  return [Math.round(authored[0] * k), Math.round(authored[1] * k)];
}
