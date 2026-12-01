import { describe, expect, it } from 'vitest';
import { CallsignBook, callsignFor, feedName } from '../src/sim/callsigns';
import { MEDALS, CHALLENGE_POOL, applyResult } from '../src/game/progression';
import { defaultSave } from '../src/core/SaveSystem';
import type { BattleResult, BattleSetup } from '../src/game/types';

describe('callsigns', () => {
  it('flies aircraft in pairs, numbers armour by platoon and ships by pennant', () => {
    const b = new CallsignBook();
    expect([b.next(0, 'fighter'), b.next(0, 'attacker'), b.next(0, 'fighter')]).toEqual(['HAWK 1-1', 'HAWK 1-2', 'ROOK 2-1']);
    expect([b.next(0, 'mbt'), b.next(0, 'ifv'), b.next(0, 'mbt'), b.next(0, 'spaa')]).toEqual(['ALPHA 1-1', 'ALPHA 1-2', 'ALPHA 1-3', 'BRAVO 2-1']);
    expect(b.next(1, 'fighter')).toBe('KRAIT 1-1');
    expect(b.next(0, 'destroyer')).toMatch(/^DDG-\d+$/);
    expect(b.next(0, 'carrier')).toMatch(/^CVN-7\d$/);
    expect(b.next(0, 'heli')).toBe('REAPER 1');
  });
  it('gives every ship of a class in one battle a distinct pennant', () => {
    for (const cls of ['destroyer', 'corvette', 'missileboat'] as const) {
      const seen = new Set(Array.from({ length: 6 }, (_, n) => callsignFor(0, cls, n)));
      expect(seen.size).toBe(6);
    }
  });
  it('names units compactly in the kill feed', () => {
    expect(feedName({ isPlayer: true, callsign: 'VIPER 07', domain: 'ground', def: { short: 'M1A2' } })).toBe('VIPER 07');
    expect(feedName({ isPlayer: false, callsign: 'HAWK 1-2', domain: 'air', def: { short: 'F-35A' } })).toBe('HAWK 1-2');
    expect(feedName({ isPlayer: false, callsign: 'DDG-64', domain: 'naval', def: { short: 'DDG Flt III' } })).toBe('DDG Flt III 64');
    expect(feedName({ isPlayer: false, callsign: 'ALPHA 1-1', domain: 'ground', def: { short: 'T-90M' } })).toBe('T-90M');
  });
});

const setup = (over: Partial<BattleSetup> = {}): BattleSetup => ({ mode: 'skirmish', map: 'hormuz', tod: 'noon', seed: 1, group: {}, start: 'ground', scale: 24, skill: 'veteran', domains: ['ground'], reserve: [20, 20], timeLimit: 600, ...over } as BattleSetup);
const result = (over: Partial<BattleResult> = {}): BattleResult => ({
  setup: setup(), outcome: 'victory', kills: { ground: 0, air: 0, naval: 0 }, deaths: 0, credits: 0, xp: 0, stars: 0, time: 300, longestKill: 0, bvr: 0,
  intercepts: 0, apsSaves: 0, captures: 0, shipsSunk: 0, structures: 0, supportKills: 0, storm: false, aircraftDowned: 0, vehiclesUsed: [], swaps: 0, ...over,
});

describe('medals and challenges', () => {
  it('has 20+ medals and 12+ challenges with unique ids', () => {
    expect(MEDALS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(MEDALS.map((m) => m.id)).size).toBe(MEDALS.length);
    expect(CHALLENGE_POOL.length).toBeGreaterThanOrEqual(12);
    expect(new Set(CHALLENGE_POOL.map((c) => c.id)).size).toBe(CHALLENGE_POOL.length);
  });
  it('records installations, call-in kills, storm wins and sectors, and awards their medals', () => {
    const s = defaultSave();
    const a = applyResult(s, result({ structures: 4, supportKills: 2, storm: true, setup: setup({ mode: 'conquest', conquest: { kind: 'attack', perks: [], enemyPerks: [], turn: 1 } }) }));
    expect(s.career).toMatchObject({ structures: 4, supportKills: 2, stormWins: 1, sectorsTaken: 1 });
    const ids = a.newMedals.map((m) => m.id);
    expect(ids).toEqual(expect.arrayContaining(['lights-out', 'storm-rider', 'breakthrough']));
    expect(ids).not.toContain('demolition');
    const b = applyResult(s, result({ structures: 6, setup: setup({ mode: 'conquest', conquest: { kind: 'defend', perks: [], enemyPerks: [], turn: 2 } }) }));
    expect(b.newMedals.map((m) => m.id)).toEqual(expect.arrayContaining(['demolition', 'iron-wall']));
  });
  it('a storm defeat is not a storm win', () => {
    const s = defaultSave();
    applyResult(s, result({ storm: true, outcome: 'defeat' }));
    expect(s.career.stormWins).toBe(0);
  });
});
