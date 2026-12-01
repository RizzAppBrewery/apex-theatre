import type { Domain } from './weapons';

export type TimeOfDay = 'dawn' | 'noon' | 'storm' | 'dusk' | 'night';
export type MapKind = 'littoral' | 'fjord' | 'metro' | 'alpine';

export interface CapturePoint { id: string; name: string; x: number; z: number; r: number; domain: Domain }
export interface SpawnZone { x: number; z: number; heading: number; spread: number }

export interface MapDef {
  id: string;
  name: string;
  region: string;
  kind: MapKind;
  desc: string;
  seed: number;
  half: number; // half-extent of playable area (m)
  hasSea: boolean;
  /** ground color ramp: low, mid, high, cliff */
  palette: [number, number, number, number];
  snowLine: number;
  points: CapturePoint[];
  spawns: Record<0 | 1, Partial<Record<Domain, SpawnZone>>>;
}

export const MAPS: MapDef[] = [
  {
    id: 'hormuz', name: 'Strait Littoral', region: 'Gulf of Oman', kind: 'littoral', seed: 1337, half: 4000, hasSea: true,
    desc: 'Arid coastal cliffs, shipping lanes, radar islands and a desert tank highway. Every domain fights here.',
    palette: [0xc9b48a, 0xb89c6e, 0x9c7f58, 0x7a6450], snowLine: 9999,
    points: [
      { id: 'A', name: 'Port Complex', x: -900, z: -1300, r: 160, domain: 'ground' },
      { id: 'B', name: 'Highway Junction', x: -1800, z: 0, r: 160, domain: 'ground' },
      { id: 'C', name: 'Radar Ridge', x: -1100, z: 1400, r: 160, domain: 'ground' },
      { id: 'N', name: 'Shipping Lane', x: 1500, z: 0, r: 450, domain: 'naval' },
    ],
    spawns: {
      0: { ground: { x: -2300, z: -2900, heading: 0, spread: 160 }, naval: { x: 1600, z: -3300, heading: 0, spread: 400 }, air: { x: -800, z: -3900, heading: 0, spread: 600 } },
      1: { ground: { x: -2000, z: 2900, heading: Math.PI, spread: 160 }, naval: { x: 1700, z: 3300, heading: Math.PI, spread: 400 }, air: { x: -800, z: 3900, heading: Math.PI, spread: 600 } },
    },
  },
  {
    id: 'fjord', name: 'Granite Fjords', region: 'Nordic Archipelago', kind: 'fjord', seed: 4242, half: 4000, hasSea: true,
    desc: 'Deep glacial channels between snow-dusted granite islands. Stealth corvettes, ridge-peeking helicopters and valley dogfights.',
    palette: [0x5d6b52, 0x6f7462, 0x8a8a86, 0x5b5d60], snowLine: 120,
    points: [
      { id: 'A', name: 'Ferry Landing', x: -1500, z: -900, r: 150, domain: 'ground' },
      { id: 'B', name: 'Mountain Pass', x: -2200, z: 300, r: 150, domain: 'ground' },
      { id: 'C', name: 'Coastal Airbase', x: -1500, z: 1500, r: 160, domain: 'ground' },
      { id: 'N', name: 'Main Channel', x: 1000, z: 0, r: 450, domain: 'naval' },
    ],
    spawns: {
      0: { ground: { x: -2400, z: -2700, heading: 0, spread: 140 }, naval: { x: 1200, z: -3300, heading: 0, spread: 300 }, air: { x: 0, z: -3900, heading: 0, spread: 600 } },
      1: { ground: { x: -2300, z: 2800, heading: Math.PI, spread: 140 }, naval: { x: 900, z: 3300, heading: Math.PI, spread: 300 }, air: { x: 0, z: 3900, heading: Math.PI, spread: 600 } },
    },
  },
  {
    id: 'metro', name: 'Harbor Metropolis', region: 'Black Sea Coast', kind: 'metro', seed: 9001, half: 4000, hasSea: true,
    desc: 'Modern port city with seawalls and harbor cranes, rolling hills inland and an offshore naval battleground.',
    palette: [0x6f7f4e, 0x7c8556, 0x8d8a6a, 0x6d6658], snowLine: 9999,
    points: [
      { id: 'A', name: 'Harbor District', x: -1000, z: 600, r: 170, domain: 'ground' },
      { id: 'B', name: 'City Center', x: 0, z: -500, r: 170, domain: 'ground' },
      { id: 'C', name: 'Hilltop Relay', x: 1200, z: -1700, r: 160, domain: 'ground' },
      { id: 'N', name: 'Outer Roads', x: 0, z: 2600, r: 500, domain: 'naval' },
    ],
    spawns: {
      0: { ground: { x: -3000, z: -1800, heading: Math.PI / 2, spread: 150 }, naval: { x: -3200, z: 2700, heading: Math.PI / 2, spread: 350 }, air: { x: -3900, z: 0, heading: Math.PI / 2, spread: 600 } },
      1: { ground: { x: 3000, z: -1800, heading: -Math.PI / 2, spread: 150 }, naval: { x: 3200, z: 2700, heading: -Math.PI / 2, spread: 350 }, air: { x: 3900, z: 0, heading: -Math.PI / 2, spread: 600 } },
    },
  },
  {
    id: 'alpine', name: 'Alpine Valley', region: 'High Alps', kind: 'alpine', seed: 777, half: 4000, hasSea: false,
    desc: 'Terraced ridges, a river crossing and SAM sites under high-altitude contrail skies. Armor and aviation only.',
    palette: [0x56703f, 0x6b7a4c, 0x7f7c70, 0x6a6a6a], snowLine: 330,
    points: [
      { id: 'A', name: 'River Bridge', x: 0, z: 0, r: 160, domain: 'ground' },
      { id: 'B', name: 'North Terraces', x: -900, z: -700, r: 150, domain: 'ground' },
      { id: 'C', name: 'SAM Hill', x: 900, z: 650, r: 150, domain: 'ground' },
    ],
    spawns: {
      0: { ground: { x: -3000, z: 150, heading: Math.PI / 2, spread: 150 }, air: { x: -3900, z: 0, heading: Math.PI / 2, spread: 600 } },
      1: { ground: { x: 3000, z: -150, heading: -Math.PI / 2, spread: 150 }, air: { x: 3900, z: 0, heading: -Math.PI / 2, spread: 600 } },
    },
  },
];

export const MAP_BY_ID: Record<string, MapDef> = Object.fromEntries(MAPS.map((m) => [m.id, m]));
