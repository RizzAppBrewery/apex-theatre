import type { Domain } from '../data/weapons';
import type { TimeOfDay } from '../data/maps';
import type { WeatherKind } from '../sim/world/Weather';
import type { Skill } from '../sim/ai/AI';
import type { MissionDef } from '../sim/missions/missions';
import type { GfxCore } from '../render/engine/Renderer';
import type { SaveSystem } from '../core/SaveSystem';

export type BattleMode = 'ops' | 'campaign' | 'skirmish' | 'range' | 'conquest' | 'bootcamp' | 'spectate';

export interface BattleSetup {
  mode: BattleMode;
  map: string;
  tod: TimeOfDay;
  seed: number;
  /** player's strike group: vehicle id per domain */
  group: Partial<Record<Domain, string>>;
  start: Domain;
  scale: number;
  skill: Skill;
  domains: Domain[];
  reserve: [number, number];
  timeLimit: number;
  mix?: Partial<Record<Domain, number>>;
  enemyPool?: string[];
  mission?: MissionDef;
  /** pinned weather front, or dynamic fronts (default) */
  weather?: WeatherKind | 'dynamic';
  /** conquest sector id (Expansion phase 5) */
  sector?: string;
}

export interface BattleResult {
  setup: BattleSetup;
  outcome: 'victory' | 'defeat' | 'draw' | 'quit';
  kills: { ground: number; air: number; naval: number };
  deaths: number;
  credits: number;
  xp: number;
  stars: number;
  time: number;
  longestKill: number;
  bvr: number;
  intercepts: number;
  apsSaves: number;
  captures: number;
  shipsSunk: number;
  /** radar sites and fuel tanks the player destroyed */
  structures: number;
  aircraftDowned: number;
  vehiclesUsed: string[];
  swaps: number;
  objectives?: { label: string; done: boolean; optional: boolean }[];
}

export type HapticKind = 'light' | 'medium' | 'heavy' | 'success' | 'warning';

export interface AppLike {
  readonly gfx: GfxCore;
  readonly save: SaveSystem;
  readonly canvas: HTMLCanvasElement;
  readonly hudRoot: HTMLElement;
  readonly uiRoot: HTMLElement;
  haptic(kind: HapticKind): void;
  toast(msg: string, ms?: number): void;
  onBattleEnd(result: BattleResult): void;
}
