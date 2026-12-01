import type { SaveData } from '../core/SaveSystem';
import { VEHICLE_BY_ID, type VehicleDef } from '../data/vehicles';
import type { BattleResult } from './types';

export const RANKS = ['Recruit', 'Private', 'Corporal', 'Sergeant', 'Staff Sergeant', 'Warrant Officer', 'Lieutenant', 'Captain', 'Major', 'Lt. Colonel', 'Colonel', 'Brigadier', 'Major General', 'General'];

/** XP needed to reach each level (level 0 = 0 xp). */
export function levelFor(xp: number) {
  let lvl = 0, need = 1000, acc = 0;
  while (xp >= acc + need && lvl < RANKS.length - 1) { acc += need; lvl++; need = Math.round(need * 1.35); }
  return { level: lvl, name: RANKS[lvl], into: xp - acc, need };
}

export function requiredLevel(def: VehicleDef) { return Math.max(0, (def.rank - 1) * 2); }

export function canUnlock(save: SaveData, def: VehicleDef): { ok: boolean; why: string } {
  if (save.unlocked.includes(def.id)) return { ok: false, why: 'Owned' };
  const lvl = levelFor(save.xp).level;
  if (lvl < requiredLevel(def)) return { ok: false, why: `Requires ${RANKS[requiredLevel(def)]}` };
  if (save.credits < def.cost) return { ok: false, why: `${def.cost.toLocaleString()} CR needed` };
  return { ok: true, why: `Unlock · ${def.cost.toLocaleString()} CR` };
}

export interface MedalDef { id: string; name: string; desc: string; test: (s: SaveData, r: BattleResult | null) => boolean }

const total = (s: SaveData) => s.career.kills.ground + s.career.kills.air + s.career.kills.naval;

export const MEDALS: MedalDef[] = [
  { id: 'first-blood', name: 'First Blood', desc: 'Score your first kill', test: (s) => total(s) >= 1 },
  { id: 'tank-ace', name: 'Tank Ace', desc: 'Destroy 25 ground vehicles', test: (s) => s.career.kills.ground >= 25 },
  { id: 'tank-legend', name: 'Steel Legend', desc: 'Destroy 100 ground vehicles', test: (s) => s.career.kills.ground >= 100 },
  { id: 'air-ace', name: 'Ace in a Day', desc: 'Shoot down 5 aircraft in one battle', test: (_s, r) => !!r && r.aircraftDowned >= 5 },
  { id: 'sky-hunter', name: 'Sky Hunter', desc: 'Shoot down 30 aircraft', test: (s) => s.career.kills.air >= 30 },
  { id: 'sea-wolf', name: 'Sea Wolf', desc: 'Sink 10 ships', test: (s) => s.career.shipsSunk >= 10 },
  { id: 'admiral', name: 'Fleet Admiral', desc: 'Sink 40 ships', test: (s) => s.career.shipsSunk >= 40 },
  { id: 'long-shot', name: 'Long Shot', desc: 'Kill a target beyond 3 km', test: (s) => s.career.longestKill >= 3000 },
  { id: 'horizon', name: 'Over the Horizon', desc: 'Kill a target beyond 20 km', test: (s) => s.career.longestKill >= 20000 },
  { id: 'bvr', name: 'Beyond Visual Range', desc: 'Air-to-air kill beyond 10 km', test: (s) => s.career.bvrRecord >= 10000 },
  { id: 'shield', name: 'Aegis Shield', desc: 'Intercept 25 missiles', test: (s) => s.career.intercepts >= 25 },
  { id: 'trophy', name: 'Active Defense', desc: 'Defeat 10 missiles with APS', test: (s) => s.career.apsSaves >= 10 },
  { id: 'triad', name: 'Combined Arms', desc: 'Kill with ground, air and naval in one battle', test: (_s, r) => !!r && r.kills.ground > 0 && r.kills.air > 0 && r.kills.naval > 0 },
  { id: 'swapper', name: 'Hot Swap', desc: 'Swap vehicles 5 times in one battle', test: (_s, r) => !!r && r.swaps >= 5 },
  { id: 'untouchable', name: 'Untouchable', desc: 'Win a battle with 5+ kills and no deaths', test: (_s, r) => !!r && r.outcome === 'victory' && r.deaths === 0 && r.kills.ground + r.kills.air + r.kills.naval >= 5 },
  { id: 'rampage', name: 'Rampage', desc: '10 kills in one battle', test: (_s, r) => !!r && r.kills.ground + r.kills.air + r.kills.naval >= 10 },
  { id: 'conqueror', name: 'Conqueror', desc: 'Capture 20 objectives', test: (s) => s.career.captures >= 20 },
  { id: 'veteran', name: 'Veteran', desc: 'Fly, drive and sail 50 sorties', test: (s) => s.career.sorties >= 50 },
  { id: 'campaign-1', name: 'Theater Commander', desc: 'Complete every campaign mission', test: (s) => Object.values(s.campaign).filter((c) => c.stars > 0).length >= 13 },
  { id: 'campaign-3', name: 'Perfect Theater', desc: '3 stars on every campaign mission', test: (s) => Object.values(s.campaign).filter((c) => c.stars >= 3).length >= 13 },
  { id: 'collector', name: 'Armory', desc: 'Own 12 vehicles', test: (s) => s.unlocked.length >= 12 },
  { id: 'general', name: 'Flag Officer', desc: 'Reach the rank of Brigadier', test: (s) => levelFor(s.xp).level >= 11 },
  { id: 'marathon', name: 'Marathon', desc: 'Spend 10 hours in combat', test: (s) => s.career.playTime >= 36000 },
  { id: 'demolition', name: 'Demolition Crew', desc: 'Destroy 10 radar sites or fuel tanks', test: (s) => s.career.structures >= 10 },
  { id: 'lights-out', name: 'Lights Out', desc: 'Destroy 4 installations in one battle', test: (_s, r) => !!r && r.structures >= 4 },
  { id: 'fire-support', name: 'Fire Support', desc: 'Score 10 kills with call-ins', test: (s) => s.career.supportKills >= 10 },
  { id: 'storm-rider', name: 'Storm Rider', desc: 'Win a battle in a squall, sandstorm or blizzard', test: (s) => s.career.stormWins >= 1 },
  { id: 'breakthrough', name: 'Breakthrough', desc: 'Capture a Dynamic Conquest sector', test: (s) => s.career.sectorsTaken >= 1 },
  { id: 'iron-wall', name: 'Iron Wall', desc: 'Break an enemy counter-attack in Dynamic Conquest', test: (_s, r) => !!r && r.setup.conquest?.kind === 'defend' && r.outcome === 'victory' },
  { id: 'conquest', name: 'Theater Liberated', desc: 'Win a full Dynamic Conquest campaign', test: (s) => s.career.medals.includes('conquest') },
];

export interface ChallengeDef { id: string; label: string; goal: number; measure: (r: BattleResult) => number; reward: number }

export const CHALLENGE_POOL: ChallengeDef[] = [
  { id: 'c-ground5', label: 'Destroy 5 ground vehicles', goal: 5, measure: (r) => r.kills.ground, reward: 800 },
  { id: 'c-air3', label: 'Shoot down 3 aircraft', goal: 3, measure: (r) => r.kills.air, reward: 900 },
  { id: 'c-naval2', label: 'Sink 2 ships', goal: 2, measure: (r) => r.kills.naval, reward: 900 },
  { id: 'c-cap3', label: 'Capture 3 objectives', goal: 3, measure: (r) => r.captures, reward: 700 },
  { id: 'c-int5', label: 'Intercept 5 missiles', goal: 5, measure: (r) => r.intercepts, reward: 800 },
  { id: 'c-win2', label: 'Win 2 battles', goal: 2, measure: (r) => (r.outcome === 'victory' ? 1 : 0), reward: 1000 },
  { id: 'c-swap', label: 'Hot-swap 6 times', goal: 6, measure: (r) => r.swaps, reward: 600 },
  { id: 'c-long', label: 'Score a kill beyond 2 km', goal: 1, measure: (r) => (r.longestKill >= 2000 ? 1 : 0), reward: 700 },
  { id: 'c-aps', label: 'Defeat 2 missiles with APS', goal: 2, measure: (r) => r.apsSaves, reward: 700 },
  { id: 'c-struct2', label: 'Destroy 2 radar sites or fuel tanks', goal: 2, measure: (r) => r.structures, reward: 900 },
  { id: 'c-support3', label: 'Score 3 kills with call-ins', goal: 3, measure: (r) => r.supportKills, reward: 900 },
  { id: 'c-storm', label: 'Win a battle in bad weather', goal: 1, measure: (r) => (r.storm && r.outcome === 'victory' ? 1 : 0), reward: 1100 },
  { id: 'c-kills12', label: 'Score 12 kills', goal: 12, measure: (r) => r.kills.ground + r.kills.air + r.kills.naval, reward: 1200 },
];

/** Three daily challenges, deterministic per calendar day. */
export function dailyChallenges(day: number): ChallengeDef[] {
  const out: ChallengeDef[] = [];
  let x = (day * 2654435761) >>> 0;
  const pool = [...CHALLENGE_POOL];
  for (let i = 0; i < 3 && pool.length; i++) {
    x = (x * 1664525 + 1013904223) >>> 0;
    out.push(pool.splice(x % pool.length, 1)[0]);
  }
  return out;
}

export const today = () => Math.floor(Date.now() / 86400000);

export interface Applied { newMedals: MedalDef[]; rankUp: string | null; challengesDone: ChallengeDef[]; bonusCredits: number }

/** Apply a finished battle to the save: credits, XP, career, mastery, campaign stars, medals, challenges. */
export function applyResult(save: SaveData, r: BattleResult): Applied {
  const before = levelFor(save.xp).level;
  const c = save.career;
  save.credits += r.credits;
  save.xp += r.xp;
  const practice = r.setup.mode === 'range' || r.setup.mode === 'bootcamp';
  if (r.setup.mode === 'bootcamp' && r.outcome === 'victory') save.tutorialDone = true;
  // watching an AI battle earns nothing and leaves the service record untouched
  if (r.setup.mode === 'spectate') return { newMedals: [], rankUp: null, challengesDone: [], bonusCredits: 0 };
  if (!practice) c.sorties++;
  if (r.outcome === 'victory') c.wins++;
  c.kills.ground += r.kills.ground;
  c.kills.air += r.kills.air;
  c.kills.naval += r.kills.naval;
  c.deaths += r.deaths;
  c.longestKill = Math.max(c.longestKill, r.longestKill);
  c.bvrRecord = Math.max(c.bvrRecord, r.bvr);
  c.intercepts += r.intercepts;
  c.apsSaves += r.apsSaves;
  c.shipsSunk += r.shipsSunk;
  c.aircraftDowned += r.aircraftDowned;
  c.captures += r.captures;
  c.structures += r.structures;
  c.supportKills += r.supportKills;
  if (r.storm && r.outcome === 'victory') c.stormWins++;
  if (r.setup.conquest?.kind === 'attack' && r.outcome === 'victory') c.sectorsTaken++;
  c.playTime += r.time;
  for (const id of r.vehiclesUsed) save.mastery[id] = (save.mastery[id] ?? 0) + Math.round(r.xp / Math.max(1, r.vehiclesUsed.length));
  if (r.setup.mission) {
    const prev = save.campaign[r.setup.mission.id] ?? { stars: 0, best: 0 };
    save.campaign[r.setup.mission.id] = { stars: Math.max(prev.stars, r.stars), best: r.outcome === 'victory' ? (prev.best ? Math.min(prev.best, r.time) : r.time) : prev.best };
  }
  // daily challenges
  const d = today();
  if (c.challengeDay !== d) { c.challengeDay = d; c.challengeProgress = {}; c.challengesDone = []; }
  const done: ChallengeDef[] = [];
  let bonus = 0;
  if (!practice) for (const ch of dailyChallenges(d)) {
    if (c.challengesDone.includes(ch.id)) continue;
    c.challengeProgress[ch.id] = (c.challengeProgress[ch.id] ?? 0) + ch.measure(r);
    if (c.challengeProgress[ch.id] >= ch.goal) { c.challengesDone.push(ch.id); done.push(ch); bonus += ch.reward; }
  }
  save.credits += bonus;
  const newMedals: MedalDef[] = [];
  for (const m of MEDALS) {
    if (m.id === 'conquest') continue;
    if (!c.medals.includes(m.id) && m.test(save, r)) { c.medals.push(m.id); newMedals.push(m); }
  }
  const after = levelFor(save.xp).level;
  return { newMedals, rankUp: after > before ? RANKS[after] : null, challengesDone: done, bonusCredits: bonus };
}

export function vehicleName(id: string) { return VEHICLE_BY_ID[id]?.name ?? id; }
