import type { Skill } from '../sim/ai/AI';

/**
 * How forgiving a battle is to the player, by enemy skill. Recruit is the default: long spawn protection, one
 * enemy missile at a time with a long gap between launches at you, a tougher vehicle and flares that work.
 * Ace is the full-strength sim.
 */
export interface PlayerAssist {
  /** seconds after spawning or swapping during which the enemy will not launch missiles at you */
  shield: number;
  /** damage you take is multiplied by this */
  toughness: number;
  /** seconds after an enemy missile is launched at you before another one may be */
  launchGap: number;
  /** most enemy missiles that may be homing on you at once */
  maxInbound: number;
  /** multiplier on the chance a flare, chaff or decoy pulls a missile off you (capped at 95 %) */
  cmMul: number;
}

export const PLAYER_ASSIST: Record<Skill, PlayerAssist> = {
  recruit: { shield: 15, toughness: 0.45, launchGap: 18, maxInbound: 1, cmMul: 2.2 },
  veteran: { shield: 10, toughness: 0.7, launchGap: 9, maxInbound: 1, cmMul: 1.6 },
  ace: { shield: 6, toughness: 1, launchGap: 0, maxInbound: 2, cmMul: 1 },
};

/** Default enemy skill for new battles and campaign missions. */
export const DEFAULT_SKILL: Skill = 'recruit';
