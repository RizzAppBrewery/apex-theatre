import type { QualityName } from '../render/engine/Renderer';
import type { ConquestState } from '../game/conquest';

export interface Settings {
  quality: QualityName;
  sensitivity: number;
  invertY: boolean;
  hudScale: number;
  hudOpacity: number;
  master: number;
  sfx: number;
  music: number;
  muted: boolean;
  gyro: boolean;
  aimAssist: boolean;
  flightMode: 'instructor' | 'ace';
  fps: boolean;
  sandbox: boolean;
  haptics: boolean;
  autoSmoke: boolean;
  /** flares/chaff/decoys go out by themselves when a missile homing on you is about 3 s out */
  autoCm: boolean;
  cinematic: boolean;
  callsign: string;
  hullNumber: string;
}

export interface Career {
  sorties: number;
  wins: number;
  kills: { ground: number; air: number; naval: number };
  deaths: number;
  longestKill: number;
  bvrRecord: number;
  intercepts: number;
  apsSaves: number;
  shipsSunk: number;
  aircraftDowned: number;
  captures: number;
  /** radar sites and fuel tanks destroyed */
  structures: number;
  /** kills by artillery, FPV and airstrike call-ins */
  supportKills: number;
  /** battles won in bad weather */
  stormWins: number;
  /** Dynamic Conquest sectors captured */
  sectorsTaken: number;
  playTime: number;
  medals: string[];
  challengeDay: number;
  challengeProgress: Record<string, number>;
  challengesDone: string[];
}

export interface HudButtonPos { x: number; y: number; s: number }

export interface SaveData {
  version: 1;
  credits: number;
  xp: number;
  unlocked: string[];
  selected: { ground: string; air: string; naval: string };
  camo: Record<string, number>;
  loadout: Record<string, { shell?: number; ter?: number }>;
  mastery: Record<string, number>;
  settings: Settings;
  hud: Record<string, Record<string, HudButtonPos>>;
  campaign: Record<string, { stars: number; best: number }>;
  career: Career;
  /** Dynamic Conquest campaign in progress (validated by loadConquest) */
  conquest: ConquestState | null;
  /** boot camp completed at least once */
  tutorialDone: boolean;
}

const KEY = 'apex-theater-save-v1';

export const defaultSave = (): SaveData => ({
  version: 1,
  credits: 2500,
  xp: 0,
  unlocked: ['m1a2sep3', 'm2a4', 'cv9040', 'a10c', 'visby', 'cb90'],
  selected: { ground: 'm1a2sep3', air: 'a10c', naval: 'visby' },
  camo: {},
  loadout: {},
  mastery: {},
  settings: {
    quality: 'medium', sensitivity: 1, invertY: false, hudScale: 1, hudOpacity: 0.92, master: 0.8, sfx: 1, music: 0.5, muted: false,
    gyro: false, aimAssist: true, flightMode: 'instructor', fps: false, sandbox: false, haptics: true, autoSmoke: false, autoCm: true, cinematic: true,
    callsign: 'VIPER', hullNumber: '07',
  },
  hud: {},
  campaign: {},
  career: {
    sorties: 0, wins: 0, kills: { ground: 0, air: 0, naval: 0 }, deaths: 0, longestKill: 0, bvrRecord: 0, intercepts: 0, apsSaves: 0,
    shipsSunk: 0, aircraftDowned: 0, captures: 0, structures: 0, supportKills: 0, stormWins: 0, sectorsTaken: 0, playTime: 0, medals: [], challengeDay: 0, challengeProgress: {}, challengesDone: [],
  },
  conquest: null,
  tutorialDone: false,
});

function merge<T>(base: T, over: any): T {
  if (!over || typeof over !== 'object' || Array.isArray(base)) return (over ?? base) as T;
  const out: any = { ...base };
  for (const k of Object.keys(over)) {
    const b = (base as any)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) ? merge(b, over[k]) : over[k];
  }
  return out;
}

/** LocalStorage-backed save with defensive parsing and JSON export/import backup. */
export class SaveSystem {
  data: SaveData;
  private listeners = new Set<() => void>();
  constructor() {
    this.data = this.load();
  }
  private load(): SaveData {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return merge(defaultSave(), JSON.parse(raw));
    } catch { /* corrupted or blocked storage: start fresh */ }
    return defaultSave();
  }
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* storage full/blocked */ }
    this.listeners.forEach((l) => l());
  }
  onChange(f: () => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  export() { return JSON.stringify(this.data); }
  import(json: string) {
    const parsed = JSON.parse(json);
    if (!parsed || parsed.version !== 1) throw new Error('Not an Apex Theater save file');
    this.data = merge(defaultSave(), parsed);
    this.save();
  }
  reset() { this.data = defaultSave(); this.save(); }
  isUnlocked(id: string) { return this.data.settings.sandbox || this.data.unlocked.includes(id); }
}
