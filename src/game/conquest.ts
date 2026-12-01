import { Rng, clamp } from '../core/math';
import { MAX_SCALE, type QualityName } from './scale';
import { SCALE_PRESETS, reserveFor as reserveForScale } from '../sim/ai/BattleDirector';
import type { TimeOfDay } from '../data/maps';
import { MAP_BY_ID } from '../data/maps';
import type { Domain } from '../data/weapons';
import type { Skill } from '../sim/ai/AI';
import type { BattleSetup, BattleResult } from './types';

/**
 * Dynamic Conquest: a six-sector theatre fought one battle at a time. Each sector grants its holder a perk in every
 * battle (whichever side holds it). You attack enemy sectors next to your own; after every battle the enemy may
 * counter-attack one of yours, and that defence has to be fought next. Take the enemy command sector to liberate the
 * theatre; lose your own and the campaign is over. The state is a plain object in the save, so it resumes anywhere.
 */
export type PerkId = 'command' | 'radar' | 'port' | 'artillery' | 'airfield' | 'depot';
export type Side = 0 | 1;

export const PERKS: Record<PerkId, { name: string; desc: string; icon: string }> = {
  command: { name: 'Command Post', desc: '+150 Tactical Score at the start of every battle', icon: '★' },
  radar: { name: 'Radar Station', desc: 'An AWACS sweep opens every battle (30 s)', icon: '◉' },
  port: { name: 'Naval Port', desc: '+4 vehicles in the reinforcement reserve', icon: '⚓' },
  artillery: { name: 'Artillery Park', desc: 'Barrage cooldown cut by 40 %', icon: '✸' },
  airfield: { name: 'Airfield', desc: 'Airstrike and FPV cooldowns cut by 40 %', icon: '✈' },
  depot: { name: 'Fuel Depot', desc: '+25 % reinforcement reserve', icon: '⛽' },
};

export interface SectorDef {
  id: string;
  name: string;
  map: string;
  tod: TimeOfDay;
  perk: PerkId;
  /** layout on the strategic map, 0..1 */
  x: number; y: number;
  links: string[];
  /** command sector of a side: lose it and the campaign is over */
  hq?: Side;
  desc: string;
}

export const SECTORS: SectorDef[] = [
  { id: 'kestrel', name: 'Kestrel FOB', map: 'alpine', tod: 'dawn', perk: 'command', x: 0.12, y: 0.5, links: ['strait', 'fjords'], hq: 0, desc: 'Our forward operating base in the high valleys. If it falls, the offensive is over.' },
  { id: 'strait', name: 'Strait Littoral', map: 'hormuz', tod: 'noon', perk: 'radar', x: 0.38, y: 0.24, links: ['kestrel', 'harbor', 'saqr'], desc: 'The coastal radar chain overlooking the strait. Whoever holds it sees the whole theatre.' },
  { id: 'fjords', name: 'Granite Fjords', map: 'fjord', tod: 'dusk', perk: 'port', x: 0.38, y: 0.76, links: ['kestrel', 'saqr'], desc: 'Deep-water anchorages for the fleet and its reinforcements.' },
  { id: 'harbor', name: 'Harbor Metropolis', map: 'metro', tod: 'noon', perk: 'artillery', x: 0.64, y: 0.24, links: ['strait', 'redcmd'], desc: 'The city artillery parks. Taking them silences half the enemy guns.' },
  { id: 'saqr', name: 'Al-Saqr Airbase', map: 'hormuz', tod: 'dusk', perk: 'airfield', x: 0.64, y: 0.76, links: ['strait', 'fjords', 'redcmd'], desc: 'Hardened shelters and runways: strike aircraft and drones turn around here.' },
  { id: 'redcmd', name: 'Red Command', map: 'metro', tod: 'night', perk: 'depot', x: 0.88, y: 0.5, links: ['harbor', 'saqr'], hq: 1, desc: 'Enemy theatre headquarters and its fuel reserve. Take it to liberate the theatre.' },
];
export const SECTOR_BY_ID: Record<string, SectorDef> = Object.fromEntries(SECTORS.map((s) => [s.id, s]));

export interface ConquestLog { turn: number; sector: string; kind: 'attack' | 'defend'; won: boolean }

export interface ConquestState {
  version: 1;
  seed: number;
  turn: number;
  owner: Record<string, Side>;
  /** war strength 20..100 per side: drives enemy skill and counter-attacks */
  strength: [number, number];
  /** a counter-attack that must be fought next */
  pending: string | null;
  /** the sector the last battle was fought over (shown on the map) */
  last: string | null;
  log: ConquestLog[];
  /** 0 = theatre liberated, 1 = campaign lost */
  done: Side | null;
}

export function newConquest(seed = Date.now() % 100000): ConquestState {
  const owner: Record<string, Side> = {};
  for (const s of SECTORS) owner[s.id] = s.hq === 0 ? 0 : 1;
  return { version: 1, seed, turn: 1, owner, strength: [60, 80], pending: null, last: null, log: [], done: null };
}

/** Accept only a well-formed saved campaign (old or corrupted saves start fresh). */
export function loadConquest(raw: unknown): ConquestState | null {
  const s = raw as ConquestState | null;
  if (!s || s.version !== 1 || typeof s.turn !== 'number' || !s.owner || !Array.isArray(s.strength)) return null;
  for (const d of SECTORS) if (s.owner[d.id] !== 0 && s.owner[d.id] !== 1) return null;
  return s;
}

export const perksFor = (st: ConquestState, side: Side): PerkId[] => SECTORS.filter((s) => st.owner[s.id] === side).map((s) => s.perk);
export const held = (st: ConquestState, side: Side) => SECTORS.filter((s) => st.owner[s.id] === side).length;

/** Enemy sectors that border one of ours. */
export function attackable(st: ConquestState): string[] {
  if (st.pending || st.done !== null) return [];
  return SECTORS.filter((s) => st.owner[s.id] === 1 && s.links.some((l) => st.owner[l] === 0)).map((s) => s.id);
}

export function enemySkill(st: ConquestState): Skill {
  const s = st.strength[1] + st.turn * 2;
  return s >= 95 ? 'ace' : s >= 55 ? 'veteran' : 'recruit';
}


/** The battle for a sector: we attack an enemy sector, or defend one of ours against a counter-attack. */
export function sectorSetup(st: ConquestState, sectorId: string, opts: { quality: QualityName; group: Partial<Record<Domain, string>> }): BattleSetup {
  const sec = SECTOR_BY_ID[sectorId];
  const map = MAP_BY_ID[sec.map];
  const kind: 'attack' | 'defend' = st.owner[sectorId] === 1 ? 'attack' : 'defend';
  const scale = Math.min(SCALE_PRESETS.intense, MAX_SCALE[opts.quality]);
  const perks = perksFor(st, 0), enemyPerks = perksFor(st, 1);
  const base = Math.round(reserveForScale(scale) * 0.8);
  const reserveFor = (p: PerkId[], attacking: boolean) => Math.round((base + (p.includes('port') ? 4 : 0)) * (p.includes('depot') ? 1.25 : 1) * (attacking ? 1.3 : 1));
  const domains = (['ground', 'air', 'naval'] as Domain[]).filter((d) => d !== 'naval' || map.hasSea);
  const group: Partial<Record<Domain, string>> = {};
  for (const d of domains) if (opts.group[d]) group[d] = opts.group[d];
  return {
    mode: 'conquest', map: sec.map, tod: sec.tod, seed: st.seed * 31 + st.turn * 7 + SECTORS.indexOf(sec),
    group, start: 'ground', scale, skill: enemySkill(st), domains,
    reserve: [reserveFor(perks, kind === 'attack'), reserveFor(enemyPerks, kind === 'defend')], timeLimit: 1200,
    weather: 'dynamic', sector: sectorId, conquest: { kind, perks, enemyPerks, turn: st.turn },
  };
}

export interface ConquestOutcome {
  won: boolean;
  flipped: boolean;
  /** sector the enemy is now counter-attacking (fight it next) */
  counter: string | null;
  done: Side | null;
  bonus: number;
  lines: string[];
}

/** Fold a finished conquest battle into the campaign. A withdrawal counts as a loss. */
export function applyConquest(st: ConquestState, r: BattleResult): ConquestOutcome {
  const sectorId = r.setup.sector!;
  const sec = SECTOR_BY_ID[sectorId];
  const kind = r.setup.conquest?.kind ?? (st.owner[sectorId] === 1 ? 'attack' : 'defend');
  const won = r.outcome === 'victory';
  const rng = new Rng(st.seed * 977 + st.turn * 131);
  const lines: string[] = [];
  let flipped = false, bonus = 0;
  if (kind === 'attack') {
    if (won) { st.owner[sectorId] = 0; flipped = true; bonus = 600; lines.push(`${sec.name} captured. ${PERKS[sec.perk].name} is ours: ${PERKS[sec.perk].desc.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}.`); }
    else lines.push(`The assault on ${sec.name} failed. The enemy holds the sector.`);
  } else {
    if (won) { bonus = 400; lines.push(`${sec.name} held. The counter-attack was broken.`); }
    else { st.owner[sectorId] = 1; flipped = true; lines.push(`${sec.name} has fallen to the counter-attack. We lose the ${PERKS[sec.perk].name}.`); }
  }
  // war strength: decisive results bleed the loser
  const margin = clamp((r.kills.ground + r.kills.air + r.kills.naval) / 4, 0, 6);
  if (won) { st.strength[1] = clamp(st.strength[1] - 12 - margin, 20, 100); st.strength[0] = clamp(st.strength[0] + 4, 20, 100); }
  else { st.strength[1] = clamp(st.strength[1] + 8, 20, 100); st.strength[0] = clamp(st.strength[0] - 10, 20, 100); }
  // the enemy rebuilds a little every turn, more for every sector it still holds
  st.strength[1] = clamp(st.strength[1] + held(st, 1) * 1.5, 20, 100);
  st.log.push({ turn: st.turn, sector: sectorId, kind, won });
  st.last = sectorId;
  st.pending = null;
  st.turn++;
  // campaign end
  const hq0 = SECTORS.find((s) => s.hq === 0)!, hq1 = SECTORS.find((s) => s.hq === 1)!;
  if (st.owner[hq1.id] === 0) { st.done = 0; bonus += 5000; lines.push('Red Command has fallen. The theatre is liberated.'); }
  else if (st.owner[hq0.id] === 1) { st.done = 1; lines.push('Kestrel FOB is lost. The offensive is over.'); }
  // counter-attack: a stronger enemy hits back more often, and harder after a win of its own
  let counter: string | null = null;
  if (st.done === null) {
    const front = SECTORS.filter((s) => st.owner[s.id] === 0 && s.links.some((l) => st.owner[l] === 1));
    const chance = clamp(0.12 + st.strength[1] / 220 + (won ? 0 : 0.15) + (flipped && kind === 'attack' ? 0.12 : 0), 0, 0.85);
    if (front.length && rng.chance(chance)) {
      // most likely the sector we just took, otherwise the most exposed one
      const pick = front.find((s) => s.id === sectorId && kind === 'attack' && won)
        ?? front.slice().sort((a, b) => b.links.filter((l) => st.owner[l] === 1).length - a.links.filter((l) => st.owner[l] === 1).length)[0];
      counter = pick.id;
      st.pending = counter;
      lines.push(`Enemy counter-attack on ${pick.name}! It must be defended before anything else.`);
    }
  }
  return { won, flipped, counter, done: st.done, bonus, lines };
}

/** Which capture points each side holds when a conquest battle opens: the defender dug in on its half. */
export function openingPoints(points: { x: number; z: number }[], spawns: [{ x: number; z: number }, { x: number; z: number }], defender: Side): (Side | -1)[] {
  const sp = spawns[defender], other = spawns[defender === 0 ? 1 : 0];
  const order = points.map((p, i) => ({ i, d: Math.hypot(p.x - sp.x, p.z - sp.z) - Math.hypot(p.x - other.x, p.z - other.z) })).sort((a, b) => a.d - b.d);
  const out: (Side | -1)[] = points.map(() => -1);
  for (let k = 0; k < Math.ceil(points.length / 2); k++) out[order[k].i] = defender;
  return out;
}
