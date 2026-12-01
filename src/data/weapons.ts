export type Domain = 'ground' | 'air' | 'naval';
export type AmmoType = 'APFSDS' | 'HEAT' | 'HE' | 'MPAT' | 'SAP' | 'HEVT' | 'API' | 'AP';

/** Kinetic or chemical gun round. pen in mm RHA at muzzle; penLoss = fraction lost per km (KE only). */
export interface ShellDef {
  id: string;
  name: string;
  type: AmmoType;
  caliber: number; // mm
  speed: number; // m/s muzzle
  pen: number; // mm RHAe
  penLoss: number; // fraction per 1000 m
  drag: number; // k in dv/dt = -k v^2 (1/m)
  explosive: number; // kg TNT equivalent filler
  dmg: number; // base structural damage on hit
  prox: number; // proximity fuse radius vs air targets (m), 0 = none
  tracer: number; // hex color
}

export type Seeker = 'ir' | 'radar' | 'saclos' | 'laser' | 'gps' | 'active' | 'arm' | 'fpv';
export interface MissileSpec {
  seeker: Seeker;
  speed: number; // cruise m/s
  boostTime: number; // seconds of motor burn
  maxG: number;
  range: number; // max engagement (m)
  minRange: number;
  pen: number; // CE penetration mm (HEAT warhead) or 0 for blast
  explosive: number; // kg
  prox: number; // proximity fuse radius (m)
  topAttack?: boolean;
  seaSkim?: boolean;
  lockCone: number; // degrees, seeker gimbal half-angle at launch
  navN: number; // proportional navigation constant
  tandem?: boolean; // tandem charge defeats ERA
  vls?: boolean;
  /** ballistic loft toward a fixed point (rocket artillery / long-range strike) */
  loft?: boolean;
  /** runs underwater: depth-keeping, no gravity, detonates under the keel */
  torpedo?: boolean;
  /** flight time limit in seconds (loitering munitions); otherwise derived from range/speed */
  endurance?: number;
}

export interface WeaponDef {
  id: string;
  name: string;
  kind: 'gun' | 'auto' | 'missile' | 'bomb' | 'ciws';
  caliber: number;
  reload: number; // seconds between shots
  burst?: number; // shots before magReload
  magReload?: number;
  shells?: string[];
  missile?: MissileSpec;
  bombGuided?: boolean;
  spread: number; // mrad dispersion
  targets: Domain[];
  range: number;
  sound: 'tankgun' | 'auto' | 'gau8' | 'vulcan' | 'navalgun' | 'mg' | 'missile' | 'bomb' | 'ciws';
}

export const SHELLS: Record<string, ShellDef> = {};
const S = (s: ShellDef) => (SHELLS[s.id] = s);

// --- 120/125 mm tank rounds
S({ id: 'm829a4', name: 'M829A4 APFSDS', type: 'APFSDS', caliber: 120, speed: 1650, pen: 720, penLoss: 0.05, drag: 0.000035, explosive: 0, dmg: 260, prox: 0, tracer: 0xffd27a });
S({ id: 'm830a1', name: 'M830A1 MPAT', type: 'MPAT', caliber: 120, speed: 1410, pen: 480, penLoss: 0, drag: 0.00011, explosive: 3.2, dmg: 220, prox: 11, tracer: 0xffb36b });
S({ id: 'dm73', name: 'DM73 APFSDS', type: 'APFSDS', caliber: 120, speed: 1750, pen: 700, penLoss: 0.045, drag: 0.000033, explosive: 0, dmg: 250, prox: 0, tracer: 0xffd27a });
S({ id: 'dm11', name: 'DM11 HE-ABM', type: 'MPAT', caliber: 120, speed: 1100, pen: 60, penLoss: 0, drag: 0.00012, explosive: 3.0, dmg: 200, prox: 11, tracer: 0xffa060 });
S({ id: '3bm60', name: '3BM60 Svinets-2', type: 'APFSDS', caliber: 125, speed: 1660, pen: 680, penLoss: 0.055, drag: 0.000038, explosive: 0, dmg: 255, prox: 0, tracer: 0xffd27a });
S({ id: '3of26', name: '3OF26 HE-FRAG', type: 'HE', caliber: 125, speed: 850, pen: 50, penLoss: 0, drag: 0.00012, explosive: 3.4, dmg: 230, prox: 0, tracer: 0xffa060 });
S({ id: 'k279', name: 'K279 APFSDS', type: 'APFSDS', caliber: 120, speed: 1780, pen: 690, penLoss: 0.05, drag: 0.000034, explosive: 0, dmg: 250, prox: 0, tracer: 0xffd27a });
S({ id: 'ofl120', name: 'OFL 120 F2 APFSDS', type: 'APFSDS', caliber: 120, speed: 1790, pen: 650, penLoss: 0.05, drag: 0.000034, explosive: 0, dmg: 250, prox: 0, tracer: 0xffd27a });
S({ id: 'oecc120', name: 'OECC 120 HEAT-MP', type: 'HEAT', caliber: 120, speed: 1100, pen: 560, penLoss: 0, drag: 0.0001, explosive: 2.4, dmg: 215, prox: 9, tracer: 0xffb36b });
S({ id: 'k280', name: 'K280 HEAT-MP', type: 'HEAT', caliber: 120, speed: 1140, pen: 600, penLoss: 0, drag: 0.0001, explosive: 2.6, dmg: 220, prox: 9, tracer: 0xffb36b });
// --- autocannons
S({ id: '25apds', name: 'M919 25mm APFSDS-T', type: 'APFSDS', caliber: 25, speed: 1390, pen: 105, penLoss: 0.12, drag: 0.0006, explosive: 0, dmg: 22, prox: 0, tracer: 0xff6b4a });
S({ id: '25he', name: 'M792 25mm HEI-T', type: 'HE', caliber: 25, speed: 1100, pen: 8, penLoss: 0, drag: 0.0009, explosive: 0.03, dmg: 26, prox: 0, tracer: 0xff6b4a });
S({ id: '30apds', name: '30mm APDS-T', type: 'APFSDS', caliber: 30, speed: 1120, pen: 65, penLoss: 0.12, drag: 0.0007, explosive: 0, dmg: 26, prox: 0, tracer: 0xff6b4a });
S({ id: '30he', name: '30mm HE-FRAG-T', type: 'HE', caliber: 30, speed: 960, pen: 8, penLoss: 0, drag: 0.0009, explosive: 0.05, dmg: 30, prox: 6, tracer: 0xff6b4a });
S({ id: '30gau', name: 'PGU-14 API', type: 'API', caliber: 30, speed: 1010, pen: 70, penLoss: 0.1, drag: 0.0006, explosive: 0.01, dmg: 34, prox: 0, tracer: 0xffe08a });
S({ id: '30m230', name: 'M789 HEDP', type: 'HEAT', caliber: 30, speed: 805, pen: 50, penLoss: 0, drag: 0.001, explosive: 0.03, dmg: 30, prox: 0, tracer: 0xffe08a });
S({ id: '30prox', name: 'XM1211 30mm HEP', type: 'HEVT', caliber: 30, speed: 1080, pen: 12, penLoss: 0, drag: 0.0008, explosive: 0.06, dmg: 30, prox: 8, tracer: 0xff6b4a });
S({ id: '20pgu', name: '20mm PGU-28', type: 'API', caliber: 20, speed: 1030, pen: 24, penLoss: 0.15, drag: 0.0009, explosive: 0.01, dmg: 18, prox: 0, tracer: 0xffe08a });
S({ id: '27bk', name: '27mm HEI', type: 'HE', caliber: 27, speed: 1025, pen: 20, penLoss: 0.1, drag: 0.0009, explosive: 0.03, dmg: 22, prox: 0, tracer: 0xffe08a });
S({ id: '35ahead', name: '35mm AHEAD', type: 'HEVT', caliber: 35, speed: 1050, pen: 10, penLoss: 0, drag: 0.0008, explosive: 0.05, dmg: 30, prox: 10, tracer: 0xff6b4a });
S({ id: '40apfsds', name: '40mm APFSDS-T', type: 'APFSDS', caliber: 40, speed: 1500, pen: 140, penLoss: 0.1, drag: 0.0004, explosive: 0, dmg: 40, prox: 0, tracer: 0xff6b4a });
S({ id: '127mg', name: '12.7mm API', type: 'API', caliber: 12.7, speed: 890, pen: 20, penLoss: 0.2, drag: 0.0012, explosive: 0, dmg: 10, prox: 0, tracer: 0xff6b4a });
S({ id: '20ciws', name: 'Mk 244 20mm ELC', type: 'AP', caliber: 20, speed: 1110, pen: 30, penLoss: 0.15, drag: 0.0008, explosive: 0, dmg: 16, prox: 0, tracer: 0xffd080 });
// --- naval guns
S({ id: '127he', name: '5"/62 HE-VT', type: 'HEVT', caliber: 127, speed: 810, pen: 40, penLoss: 0, drag: 0.00009, explosive: 3.6, dmg: 320, prox: 15, tracer: 0xffa060 });
S({ id: '127sap', name: '5"/62 SAP', type: 'SAP', caliber: 127, speed: 810, pen: 95, penLoss: 0.03, drag: 0.00008, explosive: 1.8, dmg: 380, prox: 0, tracer: 0xffa060 });
S({ id: '155lrlap', name: '155mm HE', type: 'HE', caliber: 155, speed: 830, pen: 60, penLoss: 0, drag: 0.00007, explosive: 9, dmg: 480, prox: 0, tracer: 0xffa060 });
S({ id: '130he', name: '130mm HE', type: 'HEVT', caliber: 130, speed: 850, pen: 45, penLoss: 0, drag: 0.00009, explosive: 4, dmg: 340, prox: 14, tracer: 0xffa060 });
S({ id: '76he', name: '76mm HE-VT', type: 'HEVT', caliber: 76, speed: 925, pen: 25, penLoss: 0, drag: 0.00018, explosive: 0.75, dmg: 140, prox: 11, tracer: 0xffa060 });
S({ id: '57he', name: '57mm 3P', type: 'HEVT', caliber: 57, speed: 1025, pen: 18, penLoss: 0, drag: 0.00025, explosive: 0.42, dmg: 90, prox: 10, tracer: 0xffa060 });

export const WEAPONS: Record<string, WeaponDef> = {};
const W = (w: WeaponDef) => (WEAPONS[w.id] = w);
const ALL: Domain[] = ['ground', 'air', 'naval'];

// Tank main guns
W({ id: 'm256', name: '120mm M256', kind: 'gun', caliber: 120, reload: 6.0, shells: ['m829a4', 'm830a1'], spread: 0.25, targets: ALL, range: 3500, sound: 'tankgun' });
W({ id: 'l55a1', name: '120mm L/55A1', kind: 'gun', caliber: 120, reload: 5.6, shells: ['dm73', 'dm11'], spread: 0.2, targets: ALL, range: 3800, sound: 'tankgun' });
W({ id: '2a46m5', name: '125mm 2A46M-5', kind: 'gun', caliber: 125, reload: 7.1, shells: ['3bm60', '3of26'], spread: 0.3, targets: ALL, range: 3300, sound: 'tankgun' });
W({ id: 'cn120', name: '120mm CN120-26/52', kind: 'gun', caliber: 120, reload: 5.0, shells: ['ofl120', 'oecc120'], spread: 0.22, targets: ALL, range: 3500, sound: 'tankgun' });
W({ id: 'cn08', name: '120mm CN08 L/55', kind: 'gun', caliber: 120, reload: 4.0, shells: ['k279', 'k280'], spread: 0.22, targets: ALL, range: 3600, sound: 'tankgun' });
// autocannons / MGs
W({ id: 'm242', name: '25mm M242 Bushmaster', kind: 'auto', caliber: 25, reload: 0.3, burst: 30, magReload: 4, shells: ['25apds', '25he'], spread: 1.2, targets: ALL, range: 2200, sound: 'auto' });
W({ id: 'bofors40', name: '40mm Bofors L/70', kind: 'auto', caliber: 40, reload: 0.36, burst: 24, magReload: 5, shells: ['40apfsds'], spread: 1.0, targets: ALL, range: 2600, sound: 'auto' });
W({ id: 'm2hb', name: '12.7mm M2HB', kind: 'auto', caliber: 12.7, reload: 0.11, burst: 100, magReload: 6, shells: ['127mg'], spread: 3, targets: ALL, range: 1500, sound: 'mg' });
W({ id: 'kdg35', name: '35mm Revolver Cannon', kind: 'auto', caliber: 35, reload: 0.06, burst: 40, magReload: 3, shells: ['35ahead'], spread: 1.4, targets: ['air', 'ground', 'naval'], range: 4000, sound: 'auto' });
W({ id: '2a38m', name: '2×30mm 2A38M', kind: 'auto', caliber: 30, reload: 0.03, burst: 70, magReload: 4, shells: ['30he', '30apds'], spread: 1.8, targets: ['air', 'ground', 'naval'], range: 4000, sound: 'auto' });
W({ id: 'xm914', name: '30mm XM914 Chain Gun', kind: 'auto', caliber: 30, reload: 0.3, burst: 30, magReload: 3, shells: ['30prox', '30apds'], spread: 1.2, targets: ALL, range: 3000, sound: 'auto' });
W({ id: '2a42', name: '30mm 2A42', kind: 'auto', caliber: 30, reload: 0.11, burst: 60, magReload: 3, shells: ['30apds', '30he'], spread: 3.5, targets: ALL, range: 2000, sound: 'auto' });
W({ id: 'mk44', name: '30mm Mk44 RWS', kind: 'auto', caliber: 30, reload: 0.3, burst: 40, magReload: 4, shells: ['30apds', '30he'], spread: 1.3, targets: ALL, range: 2400, sound: 'auto' });
// aircraft guns
W({ id: 'gau8', name: 'GAU-8/A Avenger', kind: 'auto', caliber: 30, reload: 0.0154, burst: 200, magReload: 3, shells: ['30gau'], spread: 4, targets: ALL, range: 1600, sound: 'gau8' });
W({ id: 'm61', name: '20mm M61A2 Vulcan', kind: 'auto', caliber: 20, reload: 0.0109, burst: 140, magReload: 3, shells: ['20pgu'], spread: 3, targets: ALL, range: 1100, sound: 'vulcan' });
W({ id: 'gau22', name: '25mm GAU-22/A', kind: 'auto', caliber: 25, reload: 0.018, burst: 110, magReload: 3, shells: ['25he'], spread: 3, targets: ALL, range: 1200, sound: 'vulcan' });
W({ id: 'gsh301', name: '30mm GSh-30-1', kind: 'auto', caliber: 30, reload: 0.04, burst: 75, magReload: 3, shells: ['30he'], spread: 3, targets: ALL, range: 1200, sound: 'vulcan' });
W({ id: 'bk27', name: '27mm BK-27', kind: 'auto', caliber: 27, reload: 0.035, burst: 90, magReload: 3, shells: ['27bk'], spread: 3, targets: ALL, range: 1200, sound: 'vulcan' });
W({ id: 'm230', name: '30mm M230 Chain Gun', kind: 'auto', caliber: 30, reload: 0.096, burst: 50, magReload: 3, shells: ['30m230'], spread: 5, targets: ALL, range: 1800, sound: 'auto' });
// naval guns
W({ id: 'mk45', name: '5"/62 Mk 45 Mod 4', kind: 'gun', caliber: 127, reload: 3.0, shells: ['127he', '127sap'], spread: 1.0, targets: ALL, range: 9000, sound: 'navalgun' });
W({ id: 'h130', name: '130mm H/PJ-38', kind: 'gun', caliber: 130, reload: 2.4, shells: ['130he'], spread: 1.0, targets: ALL, range: 9000, sound: 'navalgun' });
W({ id: 'oto76', name: '76mm Super Rapido', kind: 'gun', caliber: 76, reload: 0.5, shells: ['76he'], spread: 1.2, targets: ALL, range: 7000, sound: 'navalgun' });
W({ id: 'bofors57', name: '57mm Mk3', kind: 'gun', caliber: 57, reload: 0.27, shells: ['57he'], spread: 1.2, targets: ALL, range: 6500, sound: 'navalgun' });
W({ id: 'phalanx', name: 'Mk 15 Phalanx CIWS', kind: 'ciws', caliber: 20, reload: 0.013, burst: 120, magReload: 2.5, shells: ['20ciws'], spread: 2.5, targets: ['air'], range: 1800, sound: 'ciws' });
W({ id: 'ciws30', name: 'Type 1130 CIWS', kind: 'ciws', caliber: 30, reload: 0.006, burst: 150, magReload: 2.5, shells: ['30he'], spread: 2.5, targets: ['air'], range: 2200, sound: 'ciws' });

// Missiles
const M = (id: string, name: string, m: MissileSpec, targets: Domain[], reload: number, caliber = 180): WeaponDef =>
  W({ id, name, kind: 'missile', caliber, reload, missile: m, spread: 0, targets, range: m.range, sound: 'missile' });

// ATGMs
M('refleks', '9M119M1 Refleks', { seeker: 'saclos', speed: 350, boostTime: 1.5, maxG: 12, range: 5000, minRange: 100, pen: 850, explosive: 4, prox: 0, lockCone: 8, navN: 3, tandem: true }, ['ground', 'air', 'naval'], 8);
M('tow2b', 'BGM-71F TOW-2B', { seeker: 'saclos', speed: 300, boostTime: 1.5, maxG: 10, range: 3750, minRange: 65, pen: 900, explosive: 3, prox: 0, topAttack: true, lockCone: 8, navN: 3, tandem: true }, ['ground', 'naval'], 10);
M('kstar', 'KSTAR Top-Attack', { seeker: 'ir', speed: 280, boostTime: 1.2, maxG: 15, range: 3500, minRange: 200, pen: 700, explosive: 2, prox: 0, topAttack: true, lockCone: 10, navN: 4, tandem: true }, ['ground'], 12);
M('hellfire', 'AGM-114L Hellfire', { seeker: 'radar', speed: 425, boostTime: 2.5, maxG: 20, range: 8000, minRange: 300, pen: 1000, explosive: 4, prox: 0, topAttack: true, lockCone: 20, navN: 4, tandem: true }, ['ground', 'naval'], 1.0);
M('vikhr', '9K121 Vikhr-M', { seeker: 'saclos', speed: 600, boostTime: 2, maxG: 18, range: 8000, minRange: 300, pen: 900, explosive: 4, prox: 3, lockCone: 10, navN: 3, tandem: true }, ['ground', 'air', 'naval'], 1.5, 130);
M('spikenlos', 'Spike NLOS', { seeker: 'ir', speed: 180, boostTime: 3, maxG: 12, range: 25000, minRange: 500, pen: 1000, explosive: 6, prox: 0, topAttack: true, lockCone: 25, navN: 3, tandem: true }, ['ground', 'naval'], 6);
// AAMs
M('aim9x', 'AIM-9X Block II', { seeker: 'ir', speed: 900, boostTime: 5, maxG: 50, range: 10000, minRange: 300, pen: 0, explosive: 9.4, prox: 9, lockCone: 90, navN: 4 }, ['air'], 1.0, 127);
M('aim120d', 'AIM-120D AMRAAM', { seeker: 'active', speed: 1250, boostTime: 7, maxG: 40, range: 45000, minRange: 800, pen: 0, explosive: 18, prox: 12, lockCone: 60, navN: 4 }, ['air'], 1.5);
M('r77m', 'R-77M', { seeker: 'active', speed: 1200, boostTime: 8, maxG: 40, range: 45000, minRange: 800, pen: 0, explosive: 22, prox: 12, lockCone: 60, navN: 4 }, ['air'], 1.5);
M('r74m2', 'R-74M2', { seeker: 'ir', speed: 850, boostTime: 5, maxG: 55, range: 9000, minRange: 300, pen: 0, explosive: 7.4, prox: 8, lockCone: 75, navN: 4 }, ['air'], 1.0, 120);
M('meteor', 'MBDA Meteor', { seeker: 'active', speed: 1300, boostTime: 14, maxG: 35, range: 55000, minRange: 1000, pen: 0, explosive: 20, prox: 12, lockCone: 60, navN: 4 }, ['air'], 1.5);
M('iris', 'IRIS-T', { seeker: 'ir', speed: 900, boostTime: 5, maxG: 55, range: 10000, minRange: 300, pen: 0, explosive: 11, prox: 9, lockCone: 90, navN: 4 }, ['air'], 1.0, 127);
M('igla', '9K338 Igla-S', { seeker: 'ir', speed: 600, boostTime: 3, maxG: 22, range: 6000, minRange: 300, pen: 0, explosive: 2.5, prox: 4, lockCone: 45, navN: 4 }, ['air'], 1.0, 72);
M('stinger', 'AIM-92 Stinger', { seeker: 'ir', speed: 650, boostTime: 3, maxG: 25, range: 6000, minRange: 200, pen: 0, explosive: 3, prox: 4, lockCone: 45, navN: 4 }, ['air'], 1.0, 70);
// AGM / ASM
M('maverick', 'AGM-65G Maverick', { seeker: 'ir', speed: 320, boostTime: 3.5, maxG: 15, range: 15000, minRange: 600, pen: 900, explosive: 38, prox: 0, lockCone: 15, navN: 3 }, ['ground', 'naval'], 1.2, 300);
M('brimstone', 'Brimstone 2', { seeker: 'radar', speed: 450, boostTime: 3, maxG: 20, range: 20000, minRange: 500, pen: 1000, explosive: 6, prox: 0, topAttack: true, lockCone: 20, navN: 4, tandem: true }, ['ground', 'naval'], 0.5);
M('jsm', 'Joint Strike Missile', { seeker: 'ir', speed: 290, boostTime: 3, maxG: 10, range: 60000, minRange: 2000, pen: 200, explosive: 120, prox: 0, seaSkim: true, lockCone: 30, navN: 3 }, ['naval', 'ground'], 2);
M('aargm', 'AGM-88G AARGM-ER', { seeker: 'arm', speed: 1300, boostTime: 8, maxG: 25, range: 50000, minRange: 1500, pen: 150, explosive: 30, prox: 0, lockCone: 60, navN: 4 }, ['ground', 'naval'], 1.5, 290);
M('kh38', 'Kh-38MT', { seeker: 'ir', speed: 620, boostTime: 6, maxG: 15, range: 40000, minRange: 1500, pen: 400, explosive: 100, prox: 0, lockCone: 20, navN: 3 }, ['ground', 'naval'], 2);
M('kh59', 'Kh-59MK2', { seeker: 'ir', speed: 280, boostTime: 3, maxG: 10, range: 60000, minRange: 2000, pen: 200, explosive: 280, prox: 0, seaSkim: true, lockCone: 30, navN: 3 }, ['naval', 'ground'], 2);
// Ship-launched
M('sm6', 'RIM-174 SM-6', { seeker: 'active', speed: 1150, boostTime: 9, maxG: 35, range: 60000, minRange: 1500, pen: 0, explosive: 64, prox: 18, lockCone: 180, navN: 4, vls: true }, ['air'], 2, 340);
M('harpoon', 'RGM-84 Harpoon', { seeker: 'radar', speed: 270, boostTime: 3, maxG: 10, range: 60000, minRange: 2000, pen: 200, explosive: 220, prox: 0, seaSkim: true, lockCone: 45, navN: 3 }, ['naval', 'ground'], 2.5, 340);
M('lrasm', 'AGM-158C LRASM', { seeker: 'ir', speed: 280, boostTime: 3, maxG: 10, range: 60000, minRange: 2000, pen: 250, explosive: 450, prox: 0, seaSkim: true, lockCone: 45, navN: 3, vls: true }, ['naval', 'ground'], 3, 500);
M('hhq9', 'HHQ-9B SAM', { seeker: 'active', speed: 1300, boostTime: 9, maxG: 35, range: 60000, minRange: 1500, pen: 0, explosive: 70, prox: 18, lockCone: 180, navN: 4, vls: true }, ['air'], 2, 340);
M('yj18', 'YJ-18 Supersonic ASCM', { seeker: 'radar', speed: 700, boostTime: 4, maxG: 15, range: 60000, minRange: 2000, pen: 250, explosive: 300, prox: 0, seaSkim: true, lockCone: 45, navN: 3, vls: true }, ['naval', 'ground'], 3, 500);
M('rbs15', 'RBS15 Mk3', { seeker: 'radar', speed: 280, boostTime: 3, maxG: 12, range: 60000, minRange: 2000, pen: 200, explosive: 200, prox: 0, seaSkim: true, lockCone: 45, navN: 3 }, ['naval', 'ground'], 2.5, 500);
M('nsm', 'Naval Strike Missile', { seeker: 'ir', speed: 290, boostTime: 3, maxG: 12, range: 60000, minRange: 2000, pen: 200, explosive: 125, prox: 0, seaSkim: true, lockCone: 45, navN: 3 }, ['naval', 'ground'], 2.5, 400);
M('essm', 'RIM-162 ESSM Block 2', { seeker: 'active', speed: 1200, boostTime: 5, maxG: 50, range: 30000, minRange: 600, pen: 0, explosive: 39, prox: 10, lockCone: 180, navN: 4, vls: true }, ['air'], 1.2, 254);
M('mk48', 'Mk 48 ADCAP Torpedo', { seeker: 'active', speed: 28, boostTime: 999, maxG: 1.5, range: 9000, minRange: 300, pen: 0, explosive: 290, prox: 9, lockCone: 60, navN: 3, torpedo: true }, ['naval'], 8, 533);
M('mk54', 'Mk 54 Lightweight Torpedo', { seeker: 'active', speed: 23, boostTime: 999, maxG: 2, range: 7000, minRange: 300, pen: 0, explosive: 45, prox: 7, lockCone: 60, navN: 3, torpedo: true }, ['naval'], 12, 324);
M('yu7', 'Yu-7 Torpedo', { seeker: 'active', speed: 22, boostTime: 999, maxG: 2, range: 7000, minRange: 300, pen: 0, explosive: 45, prox: 7, lockCone: 60, navN: 3, torpedo: true }, ['naval'], 12, 324);
M('tomahawk', 'BGM-109 Tomahawk Blk V', { seeker: 'gps', speed: 245, boostTime: 3, maxG: 8, range: 60000, minRange: 3000, pen: 200, explosive: 450, prox: 0, seaSkim: true, lockCone: 180, navN: 3, vls: true }, ['ground', 'naval'], 4, 518);
// Rocket artillery
M('gmlrs', 'M31A2 GMLRS', { seeker: 'gps', speed: 700, boostTime: 6, maxG: 25, range: 60000, minRange: 1500, pen: 0, explosive: 90, prox: 0, lockCone: 180, navN: 3, vls: true, loft: true }, ['ground', 'naval'], 4, 227);
M('atacms', 'MGM-140 ATACMS', { seeker: 'gps', speed: 1000, boostTime: 8, maxG: 20, range: 60000, minRange: 3000, pen: 0, explosive: 230, prox: 0, lockCone: 180, navN: 3, vls: true, loft: true }, ['ground', 'naval'], 10, 610);
// Support call-ins (launched by the tactical support system, not carried on pylons)
// Switchblade 600: operator-flown loitering munition, Javelin-class tandem warhead for roof attacks
M('switchblade', 'Switchblade 600', { seeker: 'fpv', speed: 50, boostTime: 0.6, maxG: 20, range: 2000, minRange: 0, pen: 750, explosive: 3.5, prox: 0, lockCone: 180, navN: 3, tandem: true, endurance: 45 }, ['ground', 'naval'], 1, 150);
// M982 Excalibur: GPS-guided 155 mm shell glides onto its grid point
M('excalibur', 'M982 Excalibur 155mm', { seeker: 'gps', speed: 300, boostTime: 0, maxG: 6, range: 40000, minRange: 0, pen: 0, explosive: 11, prox: 0, lockCone: 180, navN: 3 }, ['ground', 'naval'], 1, 155);
W({ id: 'gbu12', name: 'GBU-12 Paveway II', kind: 'bomb', caliber: 273, reload: 1.0, bombGuided: true, spread: 0, targets: ['ground', 'naval'], range: 8000, sound: 'bomb', missile: { seeker: 'laser', speed: 0, boostTime: 0, maxG: 4, range: 8000, minRange: 300, pen: 200, explosive: 87, prox: 0, lockCone: 60, navN: 3 } });
M('ram', 'RIM-116 RAM', { seeker: 'ir', speed: 750, boostTime: 3, maxG: 40, range: 9000, minRange: 300, pen: 0, explosive: 11, prox: 6, lockCone: 180, navN: 4 }, ['air'], 1.5, 127);
M('57e6', '57E6 SAM', { seeker: 'saclos', speed: 1100, boostTime: 2, maxG: 35, range: 20000, minRange: 1000, pen: 0, explosive: 20, prox: 9, lockCone: 60, navN: 4 }, ['air'], 1.5, 170);
M('vshorad', 'Stinger Pod SAM', { seeker: 'ir', speed: 700, boostTime: 3, maxG: 30, range: 8000, minRange: 200, pen: 0, explosive: 3, prox: 5, lockCone: 50, navN: 4 }, ['air'], 1.5, 70);

// Bombs
W({ id: 'gbu39', name: 'GBU-39 SDB', kind: 'bomb', caliber: 190, reload: 0.8, bombGuided: true, spread: 0, targets: ['ground', 'naval'], range: 12000, sound: 'bomb', missile: { seeker: 'gps', speed: 0, boostTime: 0, maxG: 4, range: 12000, minRange: 300, pen: 400, explosive: 17, prox: 0, lockCone: 60, navN: 3 } });
W({ id: 'gbu38', name: 'GBU-38 JDAM', kind: 'bomb', caliber: 273, reload: 0.8, bombGuided: true, spread: 0, targets: ['ground', 'naval'], range: 9000, sound: 'bomb', missile: { seeker: 'gps', speed: 0, boostTime: 0, maxG: 3, range: 9000, minRange: 300, pen: 250, explosive: 89, prox: 0, lockCone: 60, navN: 3 } });
W({ id: 'jdam', name: 'GBU-31 JDAM', kind: 'bomb', caliber: 460, reload: 1.0, bombGuided: true, spread: 0, targets: ['ground', 'naval'], range: 10000, sound: 'bomb', missile: { seeker: 'gps', speed: 0, boostTime: 0, maxG: 3, range: 10000, minRange: 400, pen: 300, explosive: 430, prox: 0, lockCone: 60, navN: 3 } });

export function shellPenAt(s: ShellDef, dist: number) {
  return s.pen * Math.max(0.3, 1 - s.penLoss * (dist / 1000));
}
