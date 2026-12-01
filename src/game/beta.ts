import { VEHICLES } from '../data/vehicles';
import type { SaveData } from '../core/SaveSystem';

/**
 * Beta test build: every vehicle is owned and every campaign mission is open, so testers can try everything without
 * grinding. Set to false for a release build; saves keep what they own either way.
 */
export const BETA_UNLOCK_ALL = true;

/** Adds every vehicle to the save's owned list (once per new vehicle). Returns true if anything changed. */
export function applyBetaUnlocks(d: SaveData): boolean {
  if (!BETA_UNLOCK_ALL) return false;
  let changed = false;
  for (const v of VEHICLES) if (!d.unlocked.includes(v.id)) { d.unlocked.push(v.id); changed = true; }
  return changed;
}
