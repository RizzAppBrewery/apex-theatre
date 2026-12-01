import type { VehicleClass } from '../data/vehicles';

/**
 * Radio callsigns and hull numbers for every unit in a battle. Aircraft fly in named flights ("HAWK 1-2"), armour
 * is called by platoon ("BRAVO 2-1") and ships carry a pennant number by class ("DDG-64"). Deterministic from the
 * team and the running spawn count, so a battle replays with the same names.
 */
const FLIGHTS: [string[], string[]] = [
  ['HAWK', 'ROOK', 'COBRA', 'SABRE', 'RAVEN', 'LANCER'],
  ['KRAIT', 'TALON', 'VORTEX', 'SPECTRE', 'JACKAL', 'MANTIS'],
];
const ROTARY: [string[], string[]] = [['REAPER', 'GUNSLINGER'], ['HORNET', 'SCORPION']];
const PLATOONS: [string[], string[]] = [['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'], ['IRON', 'STEEL', 'GRANITE', 'ANVIL']];
const PENNANT: Partial<Record<VehicleClass, [string, number, number]>> = {
  carrier: ['CVN', 70, 9], cruiser: ['CG', 52, 20], destroyer: ['DDG', 51, 80], corvette: ['K', 31, 20],
  submarine: ['SSN', 774, 20], missileboat: ['PG', 81, 30], assaultboat: ['CB', 801, 60],
};

export function callsignFor(team: 0 | 1, cls: VehicleClass, n: number): string {
  const pick = (list: string[], k: number) => list[k % list.length];
  if (cls === 'heli') return `${pick(ROTARY[team], n)} ${(n % 4) + 1}`;
  if (cls === 'fighter' || cls === 'attacker' || cls === 'bomber' || cls === 'drone') {
    // pairs of aircraft share a flight name: 1-1, 1-2, then the next flight
    const flight = Math.floor(n / 2);
    return `${pick(FLIGHTS[team], flight)} ${(flight % 3) + 1}-${(n % 2) + 1}`;
  }
  const pen = PENNANT[cls];
  if (pen) {
    const [pre, base, span] = pen;
    // a scrambled but stable number inside the class's range, different per side
    return `${pre}-${base + ((n * 7 + team * 11 + 3) % span)}`;
  }
  // armour, SPAA and guns: platoon and vehicle
  const plt = Math.floor(n / 3);
  return `${pick(PLATOONS[team], plt)} ${(plt % 3) + 1}-${(n % 3) + 1}`;
}

/** Short name used in the kill feed: aircraft by callsign, ships by type and pennant, armour by type. */
export function feedName(u: { isPlayer: boolean; callsign: string; domain: string; def: { short: string } }): string {
  if (u.isPlayer) return u.callsign || u.def.short;
  if (!u.callsign) return u.def.short;
  if (u.domain === 'air') return u.callsign;
  if (u.domain === 'naval') return `${u.def.short} ${u.callsign.replace(/^[A-Z]+-/, '')}`;
  return u.def.short;
}

/** Hands out callsigns in order, counting each family (fixed-wing, rotary, each ship class, armour) separately. */
export class CallsignBook {
  private seq = new Map<string, number>();
  next(team: 0 | 1, cls: VehicleClass): string {
    const fam = cls === 'heli' ? 'heli' : ['fighter', 'attacker', 'bomber', 'drone'].includes(cls) ? 'air' : PENNANT[cls] ? cls : 'ground';
    const key = `${team}:${fam}`;
    const n = this.seq.get(key) ?? 0;
    this.seq.set(key, n + 1);
    return callsignFor(team, cls, n);
  }
}
