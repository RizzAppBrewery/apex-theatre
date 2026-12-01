import type { Domain } from './weapons';

export type VehicleClass =
  | 'mbt' | 'ifv' | 'spaa' | 'artillery'
  | 'fighter' | 'attacker' | 'heli' | 'drone' | 'bomber'
  | 'destroyer' | 'corvette' | 'cruiser' | 'missileboat' | 'assaultboat' | 'submarine' | 'carrier';

export interface ArmorFace { ke: number; ce: number; slope: number; era?: boolean }
export interface ArmorSet { front: ArmorFace; side: ArmorFace; rear: ArmorFace; top: ArmorFace; bottom: ArmorFace }

export interface Mount {
  weapon: string;
  ammo: number;
  /** primary = main trigger, secondary = alt trigger (ATGM, missiles), coax/aa auto-managed */
  slot: 'primary' | 'secondary' | 'tertiary' | 'ciws';
}

export interface VehicleDef {
  id: string;
  name: string;
  short: string;
  faction: 'west' | 'east';
  branch: Domain;
  cls: VehicleClass;
  role: string;
  /** hitbox width, height, length (m) */
  dims: [number, number, number];
  maxSpeed: number; // m/s
  reverseSpeed: number;
  accel: number; // m/s^2
  turnRate: number; // rad/s at speed
  hp: number; // structural points (air/naval mainly)
  armor: ArmorSet;
  mounts: Mount[];
  turret?: { yawRate: number; pitchRate: number; minPitch: number; maxPitch: number; height: number };
  air?: {
    stall: number; thrust: number; abThrust: number; pitchRate: number; rollRate: number; yawRate: number; vectoring: 0 | 2 | 3; drag: number;
    heli?: boolean; maxClimb?: number;
    /** coaxial contra-rotating rotors (no tail rotor) */
    coaxial?: boolean;
    /** propeller-driven (pusher prop spins instead of afterburner flame) */
    prop?: boolean;
    /** catapult / arrested-landing capable: launches from a friendly carrier deck */
    carrier?: boolean;
  };
  naval?: { draft: number; displacement: number; compartments: number; rudder: number };
  radar: number; // radar detection range vs 1 m^2 RCS target (m); 0 = none
  /** self-protection jammer strength 0..1 (ECM pod / internal suite); 0 or absent = none */
  ecm?: number;
  thermal: 1 | 2 | 3; // optics generation
  rcs: number; // m^2 radar cross section
  ir: number; // relative IR signature
  aps: number; // APS hard-kill charges
  smoke: number; // smoke grenade salvos
  countermeasures: number; // flares/chaff/decoy salvos
  crew: number;
  blowout: boolean;
  autoloader: boolean;
  cost: number; // credits to unlock
  rank: number; // 1..5 tech tree tier
  desc: string;
}

const face = (ke: number, ce: number, slope = 0, era = false): ArmorFace => ({ ke, ce, slope, era });

export const VEHICLES: VehicleDef[] = [
  // ======================= GROUND =======================
  {
    id: 'm1a2sep3', name: 'M1A2 SEPv3 Abrams', short: 'M1A2', faction: 'west', branch: 'ground', cls: 'mbt', role: 'Main Battle Tank',
    dims: [3.7, 2.45, 7.9], maxSpeed: 18.6, reverseSpeed: 11, accel: 3.2, turnRate: 0.75, hp: 1000,
    armor: { front: face(800, 1300, 30), side: face(120, 300, 0), rear: face(50, 80, 0), top: face(40, 70, 0), bottom: face(30, 40, 0) },
    mounts: [{ weapon: 'm256', ammo: 40, slot: 'primary' }, { weapon: 'm2hb', ammo: 900, slot: 'tertiary' }],
    turret: { yawRate: 0.7, pitchRate: 0.3, minPitch: -10, maxPitch: 20, height: 2.1 },
    radar: 0, thermal: 3, rcs: 20, ir: 1.4, aps: 4, smoke: 3, countermeasures: 0, crew: 4, blowout: true, autoloader: false, cost: 0, rank: 1,
    desc: 'Heavy, well-protected MBT. M830A1 MPAT air-bursts near helicopters and low jets. Trophy APS defeats incoming ATGMs; blowout panels vent ammo fires.',
  },
  {
    id: 'leo2a8', name: 'Leopard 2A8', short: 'Leo 2A8', faction: 'west', branch: 'ground', cls: 'mbt', role: 'Main Battle Tank',
    dims: [3.75, 2.6, 7.7], maxSpeed: 19.4, reverseSpeed: 9, accel: 3.4, turnRate: 0.8, hp: 1000,
    armor: { front: face(780, 1200, 32), side: face(110, 280, 0), rear: face(50, 80, 0), top: face(40, 70, 0), bottom: face(30, 40, 0) },
    mounts: [{ weapon: 'l55a1', ammo: 42, slot: 'primary' }, { weapon: 'm2hb', ammo: 900, slot: 'tertiary' }],
    turret: { yawRate: 0.75, pitchRate: 0.35, minPitch: -9, maxPitch: 20, height: 2.2 },
    radar: 0, thermal: 3, rcs: 20, ir: 1.3, aps: 4, smoke: 3, countermeasures: 0, crew: 4, blowout: true, autoloader: false, cost: 3500, rank: 2,
    desc: 'High-velocity L/55A1 gun, -9° depression and quick reverse for hull-down sniping. Wedge turret armor with EuroTrophy APS.',
  },
  {
    id: 't90m', name: 'T-90M Proryv', short: 'T-90M', faction: 'east', branch: 'ground', cls: 'mbt', role: 'Main Battle Tank',
    dims: [3.5, 2.25, 7.0], maxSpeed: 16.7, reverseSpeed: 4.5, accel: 3.0, turnRate: 0.8, hp: 1000,
    armor: { front: face(620, 950, 30, true), side: face(90, 250, 0, true), rear: face(45, 70, 0), top: face(40, 60, 0, true), bottom: face(25, 35, 0) },
    mounts: [{ weapon: '2a46m5', ammo: 43, slot: 'primary' }, { weapon: 'refleks', ammo: 4, slot: 'secondary' }, { weapon: 'm2hb', ammo: 300, slot: 'tertiary' }],
    turret: { yawRate: 0.65, pitchRate: 0.3, minPitch: -6, maxPitch: 14, height: 1.95 },
    radar: 0, thermal: 2, rcs: 15, ir: 1.2, aps: 0, smoke: 4, countermeasures: 0, crew: 3, blowout: false, autoloader: true, cost: 3500, rank: 2,
    desc: 'Compact low-profile tank wrapped in Relikt ERA. Autoloaded 125 mm fires the Refleks tandem ATGM through the barrel, deadly to helicopters.',
  },
  {
    id: 'k2', name: 'K2 Black Panther', short: 'K2', faction: 'west', branch: 'ground', cls: 'mbt', role: 'Main Battle Tank',
    dims: [3.6, 2.4, 7.5], maxSpeed: 19.4, reverseSpeed: 11, accel: 3.6, turnRate: 0.85, hp: 1000,
    armor: { front: face(720, 1100, 30), side: face(100, 260, 0), rear: face(50, 80, 0), top: face(40, 70, 0), bottom: face(30, 40, 0) },
    mounts: [{ weapon: 'cn08', ammo: 40, slot: 'primary' }, { weapon: 'kstar', ammo: 4, slot: 'secondary' }, { weapon: 'm2hb', ammo: 900, slot: 'tertiary' }],
    turret: { yawRate: 0.8, pitchRate: 0.35, minPitch: -10, maxPitch: 20, height: 2.05 },
    radar: 0, thermal: 3, rcs: 18, ir: 1.3, aps: 2, smoke: 3, countermeasures: 0, crew: 3, blowout: true, autoloader: true, cost: 6000, rank: 3,
    desc: '4-second autoloader and hydropneumatic suspension that kneels for extra gun depression. KSTAR smart rounds strike tank roofs.',
  },
  {
    id: 'chally3', name: 'Challenger 3', short: 'CR3', faction: 'west', branch: 'ground', cls: 'mbt', role: 'Main Battle Tank',
    dims: [3.55, 2.5, 8.3], maxSpeed: 16.1, reverseSpeed: 10, accel: 3.0, turnRate: 0.7, hp: 1000,
    armor: { front: face(860, 1350, 25), side: face(140, 330, 0), rear: face(55, 85, 0), top: face(45, 75, 0), bottom: face(35, 40, 0) },
    mounts: [{ weapon: 'l55a1', ammo: 32, slot: 'primary' }, { weapon: 'm2hb', ammo: 900, slot: 'tertiary' }],
    turret: { yawRate: 0.65, pitchRate: 0.3, minPitch: -10, maxPitch: 20, height: 2.15 },
    radar: 0, thermal: 3, rcs: 21, ir: 1.4, aps: 4, smoke: 3, countermeasures: 0, crew: 4, blowout: true, autoloader: false, cost: 8000, rank: 4,
    desc: 'The heaviest-armoured tank in the theater. Farnborough 3 modular armour, the 120 mm L55A1 smoothbore and Trophy APS. Slow, but nearly unkillable from the front.',
  },
  {
    id: 'leclerc', name: 'Leclerc XLR', short: 'Leclerc', faction: 'west', branch: 'ground', cls: 'mbt', role: 'Main Battle Tank',
    dims: [3.6, 2.53, 6.9], maxSpeed: 19.4, reverseSpeed: 10, accel: 4.0, turnRate: 0.9, hp: 1000,
    armor: { front: face(700, 1100, 32), side: face(110, 270, 0), rear: face(45, 75, 0), top: face(40, 70, 0), bottom: face(30, 40, 0) },
    mounts: [{ weapon: 'cn120', ammo: 40, slot: 'primary' }, { weapon: 'm2hb', ammo: 900, slot: 'tertiary' }],
    turret: { yawRate: 0.95, pitchRate: 0.4, minPitch: -8, maxPitch: 20, height: 2.05 },
    radar: 0, thermal: 3, rcs: 17, ir: 1.3, aps: 0, smoke: 4, countermeasures: 0, crew: 3, blowout: true, autoloader: true, cost: 6000, rank: 3,
    desc: 'Fast hunter-killer with a bustle autoloader (5 s reload), the quickest turret traverse of any MBT and stabilised fire on the move.',
  },
  {
    id: 'cv9040', name: 'CV9040 Mk IV', short: 'CV90', faction: 'west', branch: 'ground', cls: 'ifv', role: 'Infantry Fighting Vehicle',
    dims: [3.2, 2.7, 6.6], maxSpeed: 19.4, reverseSpeed: 9, accel: 4.2, turnRate: 1.0, hp: 700,
    armor: { front: face(120, 160, 45), side: face(40, 60, 0), rear: face(30, 40, 0), top: face(20, 25, 0), bottom: face(15, 20, 0) },
    mounts: [{ weapon: 'bofors40', ammo: 240, slot: 'primary' }, { weapon: 'tow2b', ammo: 4, slot: 'secondary' }],
    turret: { yawRate: 1.2, pitchRate: 0.8, minPitch: -8, maxPitch: 50, height: 2.4 },
    radar: 0, thermal: 3, rcs: 12, ir: 1.0, aps: 0, smoke: 2, countermeasures: 0, crew: 3, blowout: false, autoloader: true, cost: 2500, rank: 1,
    desc: 'Agile IFV. The 40 mm autocannon shreds helicopters, boats and light armor; TOW-2B top-attack missiles crack MBT roofs.',
  },
  {
    id: 'm2a4', name: 'M2A4 Bradley', short: 'M2A4', faction: 'west', branch: 'ground', cls: 'ifv', role: 'Infantry Fighting Vehicle',
    dims: [3.6, 3.0, 6.5], maxSpeed: 15.6, reverseSpeed: 7, accel: 3.6, turnRate: 0.95, hp: 700,
    armor: { front: face(90, 140, 40), side: face(35, 55, 0), rear: face(30, 40, 0), top: face(20, 25, 0), bottom: face(15, 20, 0) },
    mounts: [{ weapon: 'm242', ammo: 900, slot: 'primary' }, { weapon: 'tow2b', ammo: 4, slot: 'secondary' }],
    turret: { yawRate: 1.0, pitchRate: 0.8, minPitch: -9, maxPitch: 59, height: 2.6 },
    radar: 0, thermal: 3, rcs: 12, ir: 1.0, aps: 0, smoke: 2, countermeasures: 0, crew: 3, blowout: false, autoloader: true, cost: 1800, rank: 1,
    desc: 'Rapid-fire 25 mm Bushmaster with twin TOW-2B launchers. Excellent at killing helicopters and fast boats.',
  },
  {
    id: 'pantsir', name: 'Pantsir-S1', short: 'Pantsir', faction: 'east', branch: 'ground', cls: 'spaa', role: 'SPAAG / SAM',
    dims: [3.2, 3.6, 9.5], maxSpeed: 25, reverseSpeed: 6, accel: 2.5, turnRate: 0.6, hp: 650,
    armor: { front: face(25, 30, 0), side: face(15, 20, 0), rear: face(10, 15, 0), top: face(10, 10, 0), bottom: face(10, 10, 0) },
    mounts: [{ weapon: '2a38m', ammo: 1400, slot: 'primary' }, { weapon: '57e6', ammo: 12, slot: 'secondary' }],
    turret: { yawRate: 2.0, pitchRate: 1.5, minPitch: -5, maxPitch: 82, height: 3.0 },
    radar: 32000, thermal: 2, rcs: 25, ir: 1.2, aps: 0, smoke: 1, countermeasures: 0, crew: 3, blowout: false, autoloader: true, cost: 4500, rank: 2,
    desc: '360° search and tracking radar, twin 30 mm cannons and twelve Mach-3 SAMs. Shoots down jets, helicopters and even incoming missiles.',
  },
  {
    id: 'skyranger', name: 'Skyranger 35', short: 'Skyranger', faction: 'west', branch: 'ground', cls: 'spaa', role: 'SPAAG / SHORAD',
    dims: [3.3, 3.4, 8.0], maxSpeed: 22, reverseSpeed: 7, accel: 3, turnRate: 0.7, hp: 650,
    armor: { front: face(40, 50, 30), side: face(25, 30, 0), rear: face(15, 20, 0), top: face(10, 12, 0), bottom: face(10, 10, 0) },
    mounts: [{ weapon: 'kdg35', ammo: 600, slot: 'primary' }, { weapon: 'vshorad', ammo: 8, slot: 'secondary' }],
    turret: { yawRate: 2.2, pitchRate: 1.6, minPitch: -10, maxPitch: 85, height: 2.9 },
    radar: 20000, thermal: 3, rcs: 18, ir: 1.1, aps: 0, smoke: 2, countermeasures: 0, crew: 3, blowout: false, autoloader: true, cost: 4500, rank: 3,
    desc: 'Revolver 35 mm firing programmable AHEAD airburst rounds, plus IR SAM pods. Built to kill drones, helicopters and cruise missiles.',
  },
  {
    id: 'mshorad', name: 'Stryker M-SHORAD', short: 'M-SHORAD', faction: 'west', branch: 'ground', cls: 'spaa', role: 'Wheeled SHORAD',
    dims: [2.72, 3.4, 6.95], maxSpeed: 27, reverseSpeed: 8, accel: 3.4, turnRate: 0.75, hp: 650,
    armor: { front: face(45, 60, 30), side: face(25, 35, 0), rear: face(15, 20, 0), top: face(10, 12, 0), bottom: face(12, 12, 0) },
    mounts: [{ weapon: 'xm914', ammo: 300, slot: 'primary' }, { weapon: 'stinger', ammo: 4, slot: 'secondary' }, { weapon: 'hellfire', ammo: 2, slot: 'tertiary' }],
    turret: { yawRate: 2.0, pitchRate: 1.5, minPitch: -10, maxPitch: 60, height: 2.75 },
    radar: 16000, thermal: 3, rcs: 14, ir: 1.1, aps: 0, smoke: 2, countermeasures: 0, crew: 4, blowout: false, autoloader: true, cost: 5000, rank: 3,
    desc: '8x8 Stryker with a Reconfigurable Integrated-weapons Platform: proximity-fused 30 mm, Stinger pods and Hellfire for armour. Fast on roads, fragile under fire.',
  },
  {
    id: 'himars', name: 'M142 HIMARS', short: 'HIMARS', faction: 'west', branch: 'ground', cls: 'artillery', role: 'Rocket Artillery',
    dims: [2.4, 3.2, 7.0], maxSpeed: 23.6, reverseSpeed: 6, accel: 2.6, turnRate: 0.6, hp: 550,
    armor: { front: face(20, 25, 20), side: face(12, 15, 0), rear: face(10, 12, 0), top: face(8, 10, 0), bottom: face(8, 8, 0) },
    mounts: [{ weapon: 'gmlrs', ammo: 6, slot: 'primary' }, { weapon: 'atacms', ammo: 1, slot: 'secondary' }],
    turret: { yawRate: 0.6, pitchRate: 0.3, minPitch: 0, maxPitch: 60, height: 2.4 },
    radar: 0, thermal: 2, rcs: 16, ir: 1.2, aps: 0, smoke: 0, countermeasures: 0, crew: 3, blowout: false, autoloader: true, cost: 6500, rank: 3,
    desc: 'Shoot-and-scoot rocket artillery. LOCK takes any enemy your team has spotted, anywhere on the map; GPS rockets climb, arc and dive onto the grid. Stay far back: one hit kills it.',
  },
  // ======================= AIR =======================
  {
    id: 'f35a', name: 'F-35A Lightning II', short: 'F-35A', faction: 'west', branch: 'air', cls: 'fighter', role: '5th-Gen Multirole Stealth',
    dims: [10.7, 4.4, 15.7], maxSpeed: 540, reverseSpeed: 0, accel: 0, turnRate: 0, hp: 320,
    armor: { front: face(10, 10), side: face(8, 8), rear: face(8, 8), top: face(8, 8), bottom: face(8, 8) },
    mounts: [{ weapon: 'gau22', ammo: 180, slot: 'primary' }, { weapon: 'aim120d', ammo: 4, slot: 'secondary' }, { weapon: 'gbu39', ammo: 4, slot: 'tertiary' }],
    air: { stall: 70, thrust: 11, abThrust: 19, pitchRate: 1.3, rollRate: 3.2, yawRate: 0.4, vectoring: 0, drag: 0.00022 },
    ecm: 0.6, radar: 70000, thermal: 3, rcs: 0.005, ir: 1.0, aps: 0, smoke: 0, countermeasures: 24, crew: 1, blowout: false, autoloader: false, cost: 9000, rank: 3,
    desc: 'Stealth multirole with an internal bay: AIM-120D for BVR and GBU-39 small diameter bombs for precision strikes. Hard to lock on radar.',
  },
  {
    id: 'f22a', name: 'F-22A Raptor', short: 'F-22A', faction: 'west', branch: 'air', cls: 'fighter', role: '5th-Gen Air Dominance',
    dims: [13.6, 5.1, 18.9], maxSpeed: 600, reverseSpeed: 0, accel: 0, turnRate: 0, hp: 340,
    armor: { front: face(10, 10), side: face(8, 8), rear: face(8, 8), top: face(8, 8), bottom: face(8, 8) },
    mounts: [{ weapon: 'm61', ammo: 480, slot: 'primary' }, { weapon: 'aim120d', ammo: 6, slot: 'secondary' }, { weapon: 'aim9x', ammo: 2, slot: 'tertiary' }],
    air: { stall: 65, thrust: 14, abThrust: 24, pitchRate: 1.6, rollRate: 3.5, yawRate: 0.5, vectoring: 2, drag: 0.0002 },
    ecm: 0.5, radar: 80000, thermal: 3, rcs: 0.0002, ir: 1.0, aps: 0, smoke: 0, countermeasures: 24, crew: 1, blowout: false, autoloader: false, cost: 14000, rank: 4,
    desc: 'Supercruising air-superiority fighter with 2D thrust vectoring. Six AMRAAMs and two high off-boresight AIM-9X.',
  },
  {
    id: 'su57', name: 'Su-57 Felon', short: 'Su-57', faction: 'east', branch: 'air', cls: 'fighter', role: '5th-Gen Heavy Fighter',
    dims: [14.1, 4.6, 20.1], maxSpeed: 580, reverseSpeed: 0, accel: 0, turnRate: 0, hp: 360,
    armor: { front: face(10, 10), side: face(8, 8), rear: face(8, 8), top: face(8, 8), bottom: face(8, 8) },
    mounts: [{ weapon: 'gsh301', ammo: 150, slot: 'primary' }, { weapon: 'r77m', ammo: 4, slot: 'secondary' }, { weapon: 'r74m2', ammo: 2, slot: 'tertiary' }, { weapon: 'kh38', ammo: 2, slot: 'tertiary' }],
    air: { stall: 60, thrust: 14, abThrust: 23, pitchRate: 1.7, rollRate: 3.4, yawRate: 0.7, vectoring: 3, drag: 0.00021 },
    ecm: 0.65, radar: 75000, thermal: 3, rcs: 0.1, ir: 1.2, aps: 0, smoke: 0, countermeasures: 24, crew: 1, blowout: false, autoloader: false, cost: 12000, rank: 4,
    desc: '3D thrust vectoring for post-stall turns. R-77M BVR, R-74M2 dogfight missiles and Kh-38 standoff strike.',
  },
  {
    id: 'typhoon', name: 'Eurofighter Typhoon', short: 'Typhoon', faction: 'west', branch: 'air', cls: 'fighter', role: '4.5-Gen Agile Multirole',
    dims: [10.95, 5.3, 15.96], maxSpeed: 560, reverseSpeed: 0, accel: 0, turnRate: 0, hp: 300,
    armor: { front: face(10, 10), side: face(8, 8), rear: face(8, 8), top: face(8, 8), bottom: face(8, 8) },
    mounts: [{ weapon: 'bk27', ammo: 150, slot: 'primary' }, { weapon: 'meteor', ammo: 4, slot: 'secondary' }, { weapon: 'brimstone', ammo: 6, slot: 'tertiary' }, { weapon: 'iris', ammo: 2, slot: 'tertiary' }],
    air: { stall: 62, thrust: 13, abThrust: 22, pitchRate: 1.6, rollRate: 3.8, yawRate: 0.45, vectoring: 0, drag: 0.00021 },
    ecm: 0.7, radar: 70000, thermal: 2, rcs: 0.5, ir: 1.1, aps: 0, smoke: 0, countermeasures: 24, crew: 1, blowout: false, autoloader: false, cost: 7000, rank: 2,
    desc: 'Canard-delta with superb sustained turn. Meteor ramjet BVR missiles and Brimstone fire-and-forget anti-armor salvos.',
  },
  {
    id: 'a10c', name: 'A-10C Thunderbolt II', short: 'A-10C', faction: 'west', branch: 'air', cls: 'attacker', role: 'Close Air Support',
    dims: [17.5, 4.5, 16.3], maxSpeed: 200, reverseSpeed: 0, accel: 0, turnRate: 0, hp: 600,
    armor: { front: face(25, 25), side: face(15, 15), rear: face(10, 10), top: face(10, 10), bottom: face(30, 30) },
    mounts: [{ weapon: 'gau8', ammo: 1150, slot: 'primary' }, { weapon: 'maverick', ammo: 4, slot: 'secondary' }, { weapon: 'jdam', ammo: 2, slot: 'tertiary' }, { weapon: 'aim9x', ammo: 2, slot: 'tertiary' }],
    air: { stall: 45, thrust: 5, abThrust: 5, pitchRate: 1.1, rollRate: 2.2, yawRate: 0.5, vectoring: 0, drag: 0.0004 },
    ecm: 0.45, radar: 0, thermal: 3, rcs: 15, ir: 0.8, aps: 0, smoke: 0, countermeasures: 30, crew: 1, blowout: false, autoloader: false, cost: 4000, rank: 1,
    desc: 'Titanium-tubbed tank hunter. The GAU-8 punches through tank roofs and shreds boats. Mavericks and JDAMs for everything else.',
  },
  {
    id: 'ah64e', name: 'AH-64E Apache Guardian', short: 'AH-64E', faction: 'west', branch: 'air', cls: 'heli', role: 'Attack Helicopter',
    dims: [5.2, 4.6, 17.7], maxSpeed: 80, reverseSpeed: 20, accel: 8, turnRate: 1.2, hp: 420,
    armor: { front: face(15, 15), side: face(12, 12), rear: face(8, 8), top: face(8, 8), bottom: face(15, 15) },
    mounts: [{ weapon: 'm230', ammo: 1200, slot: 'primary' }, { weapon: 'hellfire', ammo: 16, slot: 'secondary' }, { weapon: 'stinger', ammo: 4, slot: 'tertiary' }],
    turret: { yawRate: 2.0, pitchRate: 1.5, minPitch: -60, maxPitch: 11, height: -1.2 },
    air: { stall: 0, thrust: 0, abThrust: 0, pitchRate: 1.0, rollRate: 1.4, yawRate: 1.3, vectoring: 0, drag: 0.004, heli: true, maxClimb: 12 },
    ecm: 0.35, radar: 8000, thermal: 3, rcs: 6, ir: 0.9, aps: 0, smoke: 0, countermeasures: 30, crew: 2, blowout: false, autoloader: false, cost: 5000, rank: 2,
    desc: 'Mast-mounted Longbow radar lets you peek over ridges. Chin 30 mm slaved to your sight and sixteen fire-and-forget Hellfires.',
  },
  {
    id: 'fa18e', name: 'F/A-18E Super Hornet', short: 'F/A-18E', faction: 'west', branch: 'air', cls: 'fighter', role: 'Carrier Strike Fighter',
    dims: [13.6, 4.9, 18.3], maxSpeed: 530, reverseSpeed: 0, accel: 0, turnRate: 0, hp: 340,
    armor: { front: face(10, 10), side: face(8, 8), rear: face(8, 8), top: face(8, 8), bottom: face(8, 8) },
    mounts: [{ weapon: 'm61', ammo: 412, slot: 'primary' }, { weapon: 'aim120d', ammo: 4, slot: 'secondary' }, { weapon: 'aargm', ammo: 2, slot: 'tertiary' }, { weapon: 'aim9x', ammo: 2, slot: 'tertiary' }],
    air: { stall: 58, thrust: 11, abThrust: 20, pitchRate: 1.5, rollRate: 3.3, yawRate: 0.5, vectoring: 0, drag: 0.00023, carrier: true },
    ecm: 0.75, radar: 75000, thermal: 2, rcs: 1, ir: 1.2, aps: 0, smoke: 0, countermeasures: 30, crew: 1, blowout: false, autoloader: false, cost: 8000, rank: 3,
    desc: 'Carrier-borne strike fighter. AARGM-ER homes on radar emitters, so SAM and SPAA radars become targets. Launches by catapult when a carrier is in the fleet.',
  },
  {
    id: 'mq9', name: 'MQ-9A Reaper', short: 'MQ-9', faction: 'west', branch: 'air', cls: 'drone', role: 'Armed Recon Drone',
    dims: [20.1, 3.8, 11], maxSpeed: 95, reverseSpeed: 0, accel: 0, turnRate: 0, hp: 240,
    armor: { front: face(4, 4), side: face(4, 4), rear: face(4, 4), top: face(4, 4), bottom: face(4, 4) },
    mounts: [{ weapon: 'hellfire', ammo: 4, slot: 'primary' }, { weapon: 'gbu38', ammo: 2, slot: 'secondary' }],
    air: { stall: 30, thrust: 3.2, abThrust: 3.2, pitchRate: 0.8, rollRate: 1.5, yawRate: 0.4, vectoring: 0, drag: 0.00036, prop: true },
    radar: 25000, thermal: 3, rcs: 1.2, ir: 0.25, aps: 0, smoke: 0, countermeasures: 0, crew: 2, blowout: false, autoloader: false, cost: 4500, rank: 2,
    desc: 'Slow, quiet and almost invisible to IR seekers. Loiters high above the fight with a stabilised FLIR turret, four Hellfires and two JDAMs.',
  },
  {
    id: 'b21', name: 'B-21 Raider', short: 'B-21', faction: 'west', branch: 'air', cls: 'bomber', role: 'Stealth Bomber',
    dims: [45, 5.5, 20], maxSpeed: 270, reverseSpeed: 0, accel: 0, turnRate: 0, hp: 900,
    armor: { front: face(8, 8), side: face(8, 8), rear: face(8, 8), top: face(8, 8), bottom: face(8, 8) },
    mounts: [{ weapon: 'jdam', ammo: 8, slot: 'primary' }, { weapon: 'gbu39', ammo: 16, slot: 'secondary' }],
    air: { stall: 70, thrust: 7, abThrust: 7, pitchRate: 0.55, rollRate: 1.1, yawRate: 0.25, vectoring: 0, drag: 0.00011 },
    ecm: 0.8, radar: 60000, thermal: 3, rcs: 0.0001, ir: 0.6, aps: 0, smoke: 0, countermeasures: 30, crew: 2, blowout: false, autoloader: false, cost: 16000, rank: 5,
    desc: 'Flying-wing penetrator with the smallest radar signature in the sky. Level-bombs from high altitude: eight 2,000 lb JDAMs and sixteen SDBs per sortie.',
  },
  {
    id: 'ka52', name: 'Ka-52 Alligator', short: 'Ka-52', faction: 'east', branch: 'air', cls: 'heli', role: 'Attack Helicopter',
    dims: [5.6, 4.95, 14.2], maxSpeed: 83, reverseSpeed: 20, accel: 8.5, turnRate: 1.3, hp: 460,
    armor: { front: face(18, 18), side: face(14, 14), rear: face(8, 8), top: face(8, 8), bottom: face(16, 16) },
    mounts: [{ weapon: '2a42', ammo: 460, slot: 'primary' }, { weapon: 'vikhr', ammo: 12, slot: 'secondary' }, { weapon: 'igla', ammo: 4, slot: 'tertiary' }],
    turret: { yawRate: 0.6, pitchRate: 0.8, minPitch: -37, maxPitch: 3, height: -0.9 },
    air: { stall: 0, thrust: 0, abThrust: 0, pitchRate: 1.0, rollRate: 1.5, yawRate: 1.6, vectoring: 0, drag: 0.004, heli: true, maxClimb: 15, coaxial: true },
    ecm: 0.4, radar: 15000, thermal: 3, rcs: 7, ir: 1.0, aps: 0, smoke: 0, countermeasures: 32, crew: 2, blowout: false, autoloader: false, cost: 5500, rank: 3,
    desc: 'Coaxial rotors give it no tail rotor to lose and a flat, fast turn. Twelve laser-beam-riding Vikhr missiles reach out to 8 km; armoured side-by-side cockpit.',
  },
  // ======================= NAVAL =======================
  {
    id: 'ddg3', name: 'Arleigh Burke Flight III', short: 'DDG Flt III', faction: 'west', branch: 'naval', cls: 'destroyer', role: 'Guided-Missile Destroyer',
    dims: [20, 18, 155], maxSpeed: 15.4, reverseSpeed: 5, accel: 0.18, turnRate: 0.06, hp: 9000,
    armor: { front: face(25, 25), side: face(25, 25), rear: face(25, 25), top: face(20, 20), bottom: face(25, 25) },
    mounts: [{ weapon: 'mk45', ammo: 600, slot: 'primary' }, { weapon: 'harpoon', ammo: 8, slot: 'secondary' }, { weapon: 'sm6', ammo: 24, slot: 'tertiary' }, { weapon: 'mk54', ammo: 6, slot: 'tertiary' }, { weapon: 'phalanx', ammo: 3000, slot: 'ciws' }],
    turret: { yawRate: 0.5, pitchRate: 0.35, minPitch: -10, maxPitch: 65, height: 6 },
    naval: { draft: 9.3, displacement: 9700, compartments: 6, rudder: 0.06 },
    ecm: 0.6, radar: 160000, thermal: 3, rcs: 400, ir: 2.5, aps: 0, smoke: 0, countermeasures: 12, crew: 300, blowout: false, autoloader: true, cost: 10000, rank: 3,
    desc: 'AEGIS with SPY-6 radar: an SM-6 umbrella against aircraft and missiles, Harpoons for surface warfare, 5-inch gun and dual Phalanx.',
  },
  {
    id: 'visby', name: 'Visby-class Corvette', short: 'Visby', faction: 'west', branch: 'naval', cls: 'corvette', role: 'Stealth Corvette',
    dims: [10.4, 10, 73], maxSpeed: 18, reverseSpeed: 5, accel: 0.5, turnRate: 0.12, hp: 3200,
    armor: { front: face(15, 15), side: face(15, 15), rear: face(15, 15), top: face(10, 10), bottom: face(15, 15) },
    mounts: [{ weapon: 'bofors57', ammo: 1000, slot: 'primary' }, { weapon: 'rbs15', ammo: 8, slot: 'secondary' }],
    turret: { yawRate: 1.2, pitchRate: 0.8, minPitch: -10, maxPitch: 75, height: 4 },
    naval: { draft: 2.4, displacement: 640, compartments: 4, rudder: 0.14 },
    radar: 60000, thermal: 3, rcs: 15, ir: 1.5, aps: 0, smoke: 0, countermeasures: 10, crew: 43, blowout: false, autoloader: true, cost: 5000, rank: 1,
    desc: 'Faceted carbon-fibre stealth hull drastically cuts enemy lock range. Concealed 57 mm gun, RBS15 sea-skimmers and agile waterjets.',
  },
  {
    id: 'type055', name: 'Type 055 Renhai', short: 'Type 055', faction: 'east', branch: 'naval', cls: 'cruiser', role: 'Heavy Guided-Missile Cruiser',
    dims: [23, 20, 180], maxSpeed: 15.4, reverseSpeed: 5, accel: 0.15, turnRate: 0.05, hp: 12000,
    armor: { front: face(25, 25), side: face(25, 25), rear: face(25, 25), top: face(20, 20), bottom: face(25, 25) },
    mounts: [{ weapon: 'h130', ammo: 600, slot: 'primary' }, { weapon: 'yj18', ammo: 16, slot: 'secondary' }, { weapon: 'hhq9', ammo: 32, slot: 'tertiary' }, { weapon: 'yu7', ammo: 6, slot: 'tertiary' }, { weapon: 'ciws30', ammo: 3000, slot: 'ciws' }],
    turret: { yawRate: 0.5, pitchRate: 0.35, minPitch: -10, maxPitch: 65, height: 7 },
    naval: { draft: 6.6, displacement: 13000, compartments: 7, rudder: 0.05 },
    ecm: 0.6, radar: 170000, thermal: 3, rcs: 500, ir: 2.8, aps: 0, smoke: 0, countermeasures: 12, crew: 300, blowout: false, autoloader: true, cost: 15000, rank: 4,
    desc: '112 VLS cells: massive supersonic anti-ship salvos and a long-range fleet SAM umbrella, backed by a 130 mm gun.',
  },
  {
    id: 'skjold', name: 'Skjold-class', short: 'Skjold', faction: 'west', branch: 'naval', cls: 'missileboat', role: 'Surface-Effect Missile Boat',
    dims: [13.5, 8, 47.5], maxSpeed: 30, reverseSpeed: 5, accel: 1.2, turnRate: 0.2, hp: 1600,
    armor: { front: face(8, 8), side: face(8, 8), rear: face(8, 8), top: face(6, 6), bottom: face(8, 8) },
    mounts: [{ weapon: 'oto76', ammo: 600, slot: 'primary' }, { weapon: 'nsm', ammo: 8, slot: 'secondary' }],
    turret: { yawRate: 1.4, pitchRate: 0.9, minPitch: -10, maxPitch: 80, height: 3.5 },
    naval: { draft: 1, displacement: 274, compartments: 3, rudder: 0.22 },
    radar: 40000, thermal: 3, rcs: 8, ir: 1.2, aps: 0, smoke: 0, countermeasures: 8, crew: 21, blowout: false, autoloader: true, cost: 4000, rank: 2,
    desc: '60-knot air-cushion catamaran. 76 mm Super Rapido and Naval Strike Missiles for hit-and-run island ambushes.',
  },
  {
    id: 'cb90', name: 'CB90-HSM', short: 'CB90', faction: 'west', branch: 'naval', cls: 'assaultboat', role: 'Coastal Assault Boat',
    dims: [3.8, 3.5, 15.9], maxSpeed: 22, reverseSpeed: 6, accel: 3.0, turnRate: 0.6, hp: 500,
    armor: { front: face(12, 12), side: face(10, 10), rear: face(8, 8), top: face(6, 6), bottom: face(8, 8) },
    mounts: [{ weapon: 'mk44', ammo: 600, slot: 'primary' }, { weapon: 'spikenlos', ammo: 4, slot: 'secondary' }],
    turret: { yawRate: 1.8, pitchRate: 1.2, minPitch: -15, maxPitch: 60, height: 2.6 },
    naval: { draft: 0.8, displacement: 20, compartments: 2, rudder: 0.6 },
    radar: 15000, thermal: 3, rcs: 3, ir: 0.8, aps: 0, smoke: 2, countermeasures: 2, crew: 3, blowout: false, autoloader: true, cost: 1500, rank: 1,
    desc: 'Ultra-nimble littoral raider with a stabilised 30 mm turret and Spike NLOS missiles that hit coastal tanks and boats.',
  },
  {
    id: 'ssn774', name: 'Virginia-class SSN', short: 'Virginia', faction: 'west', branch: 'naval', cls: 'submarine', role: 'Attack Submarine',
    dims: [10.4, 15, 115], maxSpeed: 12.9, reverseSpeed: 4, accel: 0.14, turnRate: 0.055, hp: 7000,
    armor: { front: face(35, 35), side: face(35, 35), rear: face(35, 35), top: face(30, 30), bottom: face(35, 35) },
    mounts: [{ weapon: 'mk48', ammo: 26, slot: 'primary' }, { weapon: 'tomahawk', ammo: 12, slot: 'secondary' }],
    naval: { draft: 9.4, displacement: 7900, compartments: 5, rudder: 0.05 },
    radar: 0, thermal: 2, rcs: 0.5, ir: 0.4, aps: 0, smoke: 0, countermeasures: 8, crew: 135, blowout: false, autoloader: true, cost: 14000, rank: 4,
    desc: 'Invisible below periscope depth: only sonar finds it. Mk 48 wire-guided torpedoes break keels; twelve Tomahawks strike any spotted target from the VLS. DIVE and SURFACE set depth.',
  },
  {
    id: 'cvn78', name: 'Gerald R. Ford CVN', short: 'Ford CVN', faction: 'west', branch: 'naval', cls: 'carrier', role: 'Nuclear Aircraft Carrier',
    dims: [78, 56, 333], maxSpeed: 15.4, reverseSpeed: 4, accel: 0.06, turnRate: 0.022, hp: 40000,
    armor: { front: face(40, 40), side: face(40, 40), rear: face(40, 40), top: face(35, 35), bottom: face(40, 40) },
    mounts: [{ weapon: 'ram', ammo: 21, slot: 'primary' }, { weapon: 'essm', ammo: 32, slot: 'secondary' }, { weapon: 'phalanx', ammo: 3000, slot: 'ciws' }],
    naval: { draft: 12, displacement: 100000, compartments: 10, rudder: 0.02 },
    ecm: 0.5, radar: 150000, thermal: 3, rcs: 3000, ir: 4, aps: 0, smoke: 0, countermeasures: 16, crew: 4500, blowout: false, autoloader: true, cost: 20000, rank: 5,
    desc: 'A floating airbase. While it sails, friendly carrier jets launch from its EMALS catapults and trap on its arresting wires to rearm. ESSM, RAM and Phalanx defend it.',
  },
];

export const VEHICLE_BY_ID: Record<string, VehicleDef> = Object.fromEntries(VEHICLES.map((v) => [v.id, v]));
export const byBranch = (b: Domain) => VEHICLES.filter((v) => v.branch === b);
