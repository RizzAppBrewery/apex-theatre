import type { Domain } from '../../data/weapons';
import type { TimeOfDay } from '../../data/maps';
import type { World } from '../world/World';
import type { Unit } from '../world/Unit';

export type ObjectiveKind =
  | 'destroy' // team kills of enemy units in a domain (or any)
  | 'destroyClass' // kills of a specific vehicle class
  | 'playerKills' // kills scored by the player personally
  | 'capture' // own team holds the listed points at the same time
  | 'intercept' // own team intercepts N enemy missiles
  | 'survive' // survive until the timer (seconds)
  | 'protect'; // lose no more than N allied units of a domain

export interface Objective {
  kind: ObjectiveKind;
  label: string;
  count?: number;
  domain?: Domain;
  cls?: string;
  points?: string[];
  time?: number;
  optional?: boolean;
}

export interface MissionDef {
  id: string;
  name: string;
  map: string;
  tod: TimeOfDay;
  brief: string;
  /** player's strike group: one vehicle per domain, `start` is the first controlled */
  group: Partial<Record<Domain, string>>;
  start: Domain;
  domains: Domain[];
  scale: number;
  reserve: [number, number];
  mix?: Partial<Record<Domain, number>>;
  enemyPool?: string[];
  objectives: Objective[];
  /** par time for the third star (s) */
  par: number;
  timeLimit: number;
  reward: { credits: number; xp: number };
}

export const MISSIONS: MissionDef[] = [
  {
    id: 'm01', name: 'Tanker Escort', map: 'hormuz', tod: 'dawn', start: 'naval', group: { naval: 'visby', air: 'a10c' },
    brief: 'A convoy is running the strait at first light. Enemy fast attack craft and shore batteries will try to close the lane with sea-skimming missiles. Keep the lane open.',
    domains: ['naval', 'air'], scale: 16, reserve: [10, 10], mix: { naval: 0.7, air: 0.3 },
    objectives: [
      { kind: 'intercept', label: 'Intercept inbound missiles', count: 4 },
      { kind: 'destroy', domain: 'naval', label: 'Sink enemy surface combatants', count: 3 },
    ],
    par: 360, timeLimit: 900, reward: { credits: 1800, xp: 900 },
  },
  {
    id: 'm02', name: 'Highway Thunder', map: 'hormuz', tod: 'noon', start: 'ground', group: { ground: 'm1a2sep3', air: 'a10c' },
    brief: 'Armored columns are racing up the desert highway. Break the spearhead and take the junction before their reserves arrive.',
    domains: ['ground', 'air'], scale: 22, reserve: [12, 12], mix: { ground: 0.75, air: 0.25 },
    objectives: [
      { kind: 'destroy', domain: 'ground', label: 'Destroy enemy armor', count: 8 },
      { kind: 'capture', points: ['B'], label: 'Capture Highway Junction (B)' },
    ],
    par: 420, timeLimit: 1080, reward: { credits: 2000, xp: 1000 },
  },
  {
    id: 'm03', name: 'Wild Weasel', map: 'hormuz', tod: 'dusk', start: 'air', group: { air: 'f35a', ground: 'cv9040' },
    brief: 'Layered air defenses cover Radar Ridge. Suppress the SPAAG batteries so the strike package can follow, then sweep their fighter cover.',
    domains: ['ground', 'air'], scale: 20, reserve: [10, 10], mix: { ground: 0.6, air: 0.4 },
    enemyPool: ['t90m', 'pantsir', 'cv9040', 'su57', 'm2a4'],
    objectives: [
      { kind: 'destroyClass', cls: 'spaa', label: 'Destroy SPAA batteries', count: 2 },
      { kind: 'destroy', domain: 'air', label: 'Shoot down enemy aircraft', count: 2 },
    ],
    par: 420, timeLimit: 1080, reward: { credits: 2200, xp: 1100 },
  },
  {
    id: 'm04', name: 'Shadow Channel', map: 'fjord', tod: 'dawn', start: 'naval', group: { naval: 'visby', ground: 'cv9040' },
    brief: 'Use the granite islands to mask your stealth corvette. Ambush the enemy surface group in the main channel before it reaches the ferry landing.',
    domains: ['naval', 'ground'], scale: 18, reserve: [10, 10], mix: { naval: 0.6, ground: 0.4 },
    objectives: [
      { kind: 'destroy', domain: 'naval', label: 'Sink enemy ships', count: 4 },
      { kind: 'protect', domain: 'naval', count: 2, label: 'Lose no more than 2 allied ships' },
    ],
    par: 420, timeLimit: 1080, reward: { credits: 2200, xp: 1100 },
  },
  {
    id: 'm05', name: 'Ridge Hunters', map: 'fjord', tod: 'storm', start: 'air', group: { air: 'ah64e', ground: 'leo2a8' },
    brief: 'A storm grounds the fast movers. Pop up from behind the ridges, kill armor with Hellfires and drop back into cover before their SHORAD finds you.',
    domains: ['ground', 'air'], scale: 22, reserve: [12, 12], mix: { ground: 0.8, air: 0.2 },
    objectives: [
      { kind: 'destroy', domain: 'ground', label: 'Destroy enemy ground forces', count: 10 },
      { kind: 'playerKills', label: 'Score 5 kills yourself', count: 5 },
    ],
    par: 480, timeLimit: 1200, reward: { credits: 2400, xp: 1200 },
  },
  {
    id: 'm06', name: 'Valley Fight', map: 'fjord', tod: 'noon', start: 'air', group: { air: 'typhoon', naval: 'skjold' },
    brief: 'Enemy fighters are contesting the fjord. Win air superiority beyond and within visual range.',
    domains: ['air', 'naval'], scale: 18, reserve: [10, 10], mix: { air: 0.65, naval: 0.35 },
    objectives: [
      { kind: 'destroy', domain: 'air', label: 'Shoot down enemy aircraft', count: 6 },
    ],
    par: 420, timeLimit: 1080, reward: { credits: 2400, xp: 1200 },
  },
  {
    id: 'm07', name: 'Harbor Breach', map: 'metro', tod: 'night', start: 'ground', group: { ground: 'leo2a8', air: 'ah64e' },
    brief: 'Night assault on the port. Your thermals see what their optics cannot. Take the port complex and the inland plaza.',
    domains: ['ground', 'air'], scale: 24, reserve: [14, 14], mix: { ground: 0.8, air: 0.2 },
    objectives: [
      { kind: 'capture', points: ['A', 'C'], label: 'Hold A and C together' },
      { kind: 'destroy', domain: 'ground', label: 'Destroy defenders', count: 8 },
    ],
    par: 540, timeLimit: 1200, reward: { credits: 2600, xp: 1300 },
  },
  {
    id: 'm08', name: 'Seawall', map: 'metro', tod: 'dusk', start: 'naval', group: { naval: 'ddg3', air: 'f35a', ground: 'm1a2sep3' },
    brief: 'The enemy is launching a coordinated anti-ship strike against the harbor. Hold the line with Aegis, then counter-attack.',
    domains: ['naval', 'air', 'ground'], scale: 24, reserve: [12, 12],
    objectives: [
      { kind: 'intercept', label: 'Intercept inbound missiles', count: 6 },
      { kind: 'destroy', domain: 'naval', label: 'Sink enemy ships', count: 3 },
      { kind: 'protect', domain: 'naval', count: 2, label: 'Lose no more than 2 allied ships', optional: true },
    ],
    par: 540, timeLimit: 1200, reward: { credits: 2800, xp: 1400 },
  },
  {
    id: 'm09', name: 'Urban Overwatch', map: 'metro', tod: 'noon', start: 'air', group: { air: 'a10c', ground: 'm2a4' },
    brief: 'Close air support over the city. Friendly infantry carriers are pinned. Bring the gun.',
    domains: ['ground', 'air'], scale: 24, reserve: [14, 14], mix: { ground: 0.8, air: 0.2 },
    objectives: [
      { kind: 'destroy', domain: 'ground', label: 'Destroy enemy ground units', count: 12 },
    ],
    par: 480, timeLimit: 1200, reward: { credits: 2800, xp: 1400 },
  },
  {
    id: 'm10', name: 'Pass Defense', map: 'alpine', tod: 'dawn', start: 'ground', group: { ground: 'k2', air: 'ah64e' },
    brief: 'Hold the mountain pass until reinforcements arrive. The enemy will throw everything at you.',
    domains: ['ground', 'air'], scale: 24, reserve: [10, 18], mix: { ground: 0.8, air: 0.2 },
    objectives: [
      { kind: 'survive', time: 360, label: 'Hold out for 6 minutes' },
      { kind: 'capture', points: ['B'], label: 'Keep the pass (B) in friendly hands', optional: true },
    ],
    par: 360, timeLimit: 900, reward: { credits: 3000, xp: 1500 },
  },
  {
    id: 'm11', name: 'Mountain Strike', map: 'alpine', tod: 'storm', start: 'air', group: { air: 'f22a', ground: 'skyranger' },
    brief: 'Clouds hide the valley. Clear the sky, then hit the armor columns moving through the gorge.',
    domains: ['ground', 'air'], scale: 22, reserve: [12, 12], mix: { ground: 0.6, air: 0.4 },
    objectives: [
      { kind: 'destroy', domain: 'air', label: 'Shoot down enemy aircraft', count: 4 },
      { kind: 'destroy', domain: 'ground', label: 'Destroy enemy armor', count: 6 },
    ],
    par: 540, timeLimit: 1200, reward: { credits: 3200, xp: 1600 },
  },
  {
    id: 'm12', name: 'Night Raid', map: 'alpine', tod: 'night', start: 'ground', group: { ground: 'leo2a8', air: 'f35a' },
    brief: 'A deep raid under darkness. Their older optics are blind past a few hundred meters. Strike hard and keep moving.',
    domains: ['ground', 'air'], scale: 22, reserve: [10, 12], mix: { ground: 0.8, air: 0.2 },
    enemyPool: ['t90m', 'pantsir', 'cv9040', 'm2a4', 'su57'],
    objectives: [
      { kind: 'playerKills', label: 'Score 6 kills yourself', count: 6 },
      { kind: 'capture', points: ['A', 'B'], label: 'Hold A and B together' },
    ],
    par: 540, timeLimit: 1200, reward: { credits: 3400, xp: 1700 },
  },
  {
    id: 'm13', name: 'Theater Finale', map: 'hormuz', tod: 'night', start: 'naval', group: { naval: 'ddg3', air: 'f35a', ground: 'm1a2sep3' },
    brief: 'Everything converges on the strait. Command your full strike group and hot-swap between sea, air and land to break the enemy for good.',
    domains: ['ground', 'air', 'naval'], scale: 32, reserve: [18, 18],
    objectives: [
      { kind: 'destroy', label: 'Destroy enemy units', count: 25 },
      { kind: 'capture', points: ['A', 'B', 'C'], label: 'Hold every land objective together' },
    ],
    par: 720, timeLimit: 1500, reward: { credits: 5000, xp: 2500 },
  },
];

export interface ObjectiveState { def: Objective; progress: number; done: boolean; failed: boolean }

/**
 * Tracks mission objectives from world events. Required objectives must all be done for victory;
 * any failed required objective (protect) ends the mission in defeat.
 */
export class MissionTracker {
  readonly states: ObjectiveState[];
  private kills = { all: 0, ground: 0, air: 0, naval: 0 } as Record<string, number>;
  private clsKills = new Map<string, number>();
  private allyLosses = { ground: 0, air: 0, naval: 0 } as Record<string, number>;
  private intercepts = 0;
  playerKills = 0;
  result: 'running' | 'won' | 'lost' = 'running';
  completedAt = 0;

  constructor(readonly def: MissionDef, readonly world: World, readonly player: () => Unit | null) {
    this.states = def.objectives.map((o) => ({ def: o, progress: 0, done: false, failed: false }));
    world.bus.on('kill', ({ victim, killer }) => {
      if (victim.team === 1) {
        this.kills.all++;
        this.kills[victim.domain]++;
        this.clsKills.set(victim.def.cls, (this.clsKills.get(victim.def.cls) ?? 0) + 1);
        if (killer && killer.isPlayer) this.playerKills++;
      } else this.allyLosses[victim.domain]++;
    });
    world.bus.on('intercept', ({ team }) => { if (team === 0) this.intercepts++; });
    world.bus.on('aps', ({ unit }) => { if (unit.team === 0) this.intercepts++; });
  }

  step() {
    if (this.result !== 'running') return;
    const w = this.world;
    for (const s of this.states) {
      const o = s.def;
      const n = o.count ?? 1;
      switch (o.kind) {
        case 'destroy': s.progress = Math.min(1, (o.domain ? this.kills[o.domain] : this.kills.all) / n); break;
        case 'destroyClass': s.progress = Math.min(1, (this.clsKills.get(o.cls!) ?? 0) / n); break;
        case 'playerKills': s.progress = Math.min(1, this.playerKills / n); break;
        case 'intercept': s.progress = Math.min(1, this.intercepts / n); break;
        case 'survive': s.progress = Math.min(1, w.time / o.time!); break;
        case 'capture': {
          const pts = w.points.filter((p) => o.points!.includes(p.id));
          const held = pts.filter((p) => p.owner === 0).length;
          s.progress = pts.length ? held / pts.length : 0;
          if (s.done && held < pts.length && o.optional) s.done = false;
          break;
        }
        case 'protect': {
          const lost = this.allyLosses[o.domain!];
          s.progress = 1 - Math.min(1, lost / (n + 1));
          if (lost > n) s.failed = true;
          break;
        }
      }
      if (o.kind !== 'protect' && s.progress >= 1) s.done = true;
      if (o.kind === 'protect') s.done = !s.failed;
    }
    const required = this.states.filter((s) => !s.def.optional);
    if (required.some((s) => s.failed)) { this.result = 'lost'; this.completedAt = w.time; return; }
    if (required.every((s) => s.done)) { this.result = 'won'; this.completedAt = w.time; }
  }

  /** 1 star = victory, 2 = all optional objectives too, 3 = under par time */
  stars() {
    if (this.result !== 'won') return 0;
    let s = 1;
    if (this.states.every((x) => x.done)) s++;
    if (this.completedAt <= this.def.par) s++;
    return s;
  }
}
