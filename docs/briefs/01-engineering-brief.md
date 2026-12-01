# AUTONOMOUS ENGINEERING BRIEF: APEX THEATER — MODERN ARMS (ANDROID SOLO COMBINED-ARMS COMBAT SIM)

## 0. OPERATING DIRECTIVE, USER CONTEXT & FULL AUTONOMY
You are the lead game director, graphics programmer, physics/ballistics engineer, UI/UX designer, audio designer, and mobile DevOps engineer for **APEX THEATER: MODERN ARMS** — a solo (100% single-player, offline-capable) modern combined-arms military vehicle combat game for Android inspired by *War Thunder* and *War Thunder Mobile*, featuring **Modern Aviation**, **Modern Armor (Tanks/IFVs/SPAAGs)**, and **Modern Naval (Warships & Fast Attack Craft)** fighting together in the same live battlespace.

**USER ENVIRONMENT CONSTRAINT:** The user is running you from an **Android phone with no computer and no local Android Studio**. Everything you build must be testable directly on an Android phone (via GitHub Pages mobile PWA) and compiled into a downloadable `.apk` automatically in the cloud via GitHub Actions.

**CRITICAL AUTONOMY RULES:**
1. **Do NOT stop at a prototype, MVP, or Phase 1.** You have full freedom and ownership over the entire project. Plan, architect, build, test, polish, refactor, and ship the complete, well-rounded game end-to-end.
2. **You decide task order and technical trade-offs.** Whenever a design or engineering decision arises, make the highest-craft choice that maximizes visual fidelity, tactile gameplay smoothness, large-scale battle intensity, simulation depth, and rock-solid 60 FPS performance on Android.
3. **Maintain persistent project state.** Create `CLAUDE.md` (engineering rules, architecture map, build/test commands) and `PROGRESS.md` (living checklist of systems, vehicles, maps, audio, polish passes, and known issues) at the repo root. Update `PROGRESS.md` continuously as you complete work so every session continues cleanly without losing momentum.
4. **Zero broken assets, zero placeholder boxes.** Every 3D vehicle, map, shader, explosion, HUD element, and sound effect must be cleanly engineered procedurally (TypeScript/Three.js `BufferGeometry` + PBR materials + GLSL shaders + Web Audio API synthesis) so the project compiles and runs offline with zero external CDN dependencies or missing textures.
5. **Strict 100% Modern Era Rule.** ZERO WWII vehicles, ZERO Cold War relics, ZERO historical props. Every playable vehicle, AI unit, weapon, sensor, HUD reticle, and theater of operations must be strictly **modern (2000s–2026+)**.

---

## 1. STEP ZERO: AUTONOMOUS SKILL ACQUISITION (ASK PERMISSION IF NEEDED)
Before writing game code, equip your workspace with the appropriate Agent Skills inside `.claude/skills/`:

### 1.1 Acquire Recommended & Additional Skills
You have full authority to install the recommended skills below **and** search for (`npx skills find <topic>`) or install any additional skills you determine will elevate the game's 3D graphics, shaders, AI, audio, mobile touch UX, or Android build pipeline.
- **Permission Rule:** If installing a skill, enabling network access, or executing a command requires user approval or any manual action on the user's phone, **explicitly pause and ask the user for permission**, listing the exact skill(s) and why you need them. If a command runs cleanly without needing approval, proceed automatically.

Recommended baseline installs:
```bash
npx -y skills add anthropics/skills --skill frontend-design -y || true
npx -y skills add anthropics/skills --skill webapp-testing -y || true
npx -y skills add CloudAI-X/threejs-skills -y || true
npx -y skills add mengto/skills/threejs --agent claude-code -y || true
npx -y skills add gamedev-skills/awesome-gamedev-agent-skills -y || true
npx -y skills add android/skills -y || true
```

### 1.2 Always Author These 4 Custom Project Skills Locally
Regardless of external registry access, write these 4 domain-specific `SKILL.md` files into `.claude/skills/` so project standards stay active across all sessions:

1. **`.claude/skills/war-thunder-ballistics-and-dm/SKILL.md`**
   - YAML frontmatter: `name: war-thunder-ballistics-and-dm`, `description: Use when implementing weapon ballistics, sloped/composite/ERA armor penetration, cross-domain damage, internal module & crew X-ray damage models, or hit/killcam replays.`
   - Rules: Effective armor thickness `T_eff = T_base / max(cos(theta), 0.12)`; ricochet probability at extreme impact angles (`>72°` for APFSDS, `>68°` for HEAT-FS); ERA tiles consume on hit and reduce HEAT/ATGM penetration by 65–80%; internal hitboxes for Breech, Barrel, Autoloader, FCS, Power System, Driver Controls, Engine, Transmission, Ammo Rack (with blowout panel flag), Tracks, APS Scanners, Aircraft Wings/Engines/Avionics, Ship Hull Compartments/CIC/VLS, and Crew; spall cone raycasting on penetration; real-time picture-in-picture X-ray Hit Cam and Kill Cam.

2. **`.claude/skills/modern-combined-arms-controls/SKILL.md`**
   - YAML frontmatter: `name: modern-combined-arms-controls`, `description: Use when building mobile landscape touch controls, camera systems, HUD reticles, radar/RWR/FLIR optics, or gamepad support for tanks, jets, helicopters, and warships.`
   - Rules: Ergonomic landscape dual-thumb layout safe for punch-hole/curved Android screens (`env(safe-area-inset-*)`); pointer-ID multi-touch tracking (no single-touch conflicts); War Thunder-style virtual instructor aim for jets + smooth turret slew-to-reticle for tanks + helm/throttle & lead-indicator gunnery for ships; customizable HUD opacity/scale; Haptics via `@capacitor/haptics`; full HTML5 Gamepad API support.

3. **`.claude/skills/procedural-modern-vehicles-3d/SKILL.md`**
   - YAML frontmatter: `name: procedural-modern-vehicles-3d`, `description: Use when constructing procedural 3D PBR military vehicles, terrain, ocean shaders, volumetric smoke/explosions, or optimizing Three.js for 60 FPS on Android with 24-40 active units.`
   - Rules: Construct crisp, immediately recognizable modern military silhouettes from composed `BufferGeometry` sub-assemblies (sloped composite hulls, ERA bricks, barrel thermal sleeves, fume extractors, twin canted jet tails, stealth chines, phased-array radar masts, VLS cells, spinning CIWS domes); merge static sub-meshes per articulated part and use 3-tier visual/physics LOD + `InstancedMesh` so **24–40 active vehicles** stay under `< 120` draw calls per frame; object-pool all projectiles and particles to prevent GC frame drops; adaptive DPR (`0.75` to `1.5`) with 4 quality presets (Low / Medium / High / Ultra).

4. **`.claude/skills/android-capacitor-ci/SKILL.md`**
   - YAML frontmatter: `name: android-capacitor-ci`, `description: Use when configuring Vite, TypeScript, Capacitor Android packaging, fullscreen landscape lock, offline PWA support, or GitHub Actions APK/Pages CI workflows.`
   - Rules: TypeScript strict mode, Vite production bundle, Capacitor Android project (`android/`) configured for forced landscape, edge-to-edge immersive fullscreen, hardware WebGL acceleration, and offline service worker. Always include `.github/workflows/build-android-apk.yml` (JDK 21, Android SDK, `npx cap sync android`, `./gradlew assembleDebug`, upload APK artifact) and `.github/workflows/deploy-pages.yml` so the user can both play instantly in mobile Chrome and download a real `.apk` directly to their phone with zero PC.

---

## 2. TECHNICAL ARCHITECTURE & STACK

### 2.1 Core Stack
- **Language & Build:** TypeScript (strict) + Vite
- **3D Rendering:** Three.js (WebGL2, custom GLSL shaders, ACES Filmic tone mapping, PMREM procedural environment lighting, dynamic shadows with cascading/stabilized directional frustum)
- **Unified Physics & Simulation:** Fixed-timestep deterministic simulation (`60 Hz` tick with interpolated rendering) in a decoupled `src/sim/` layer where **all Ground, Air, and Naval entities share one world coordinate space, one spatial collision/BVH index, one sensor/radar signature table, and one unified ballistics & damage resolver**.
- **UI & HUD:** Crisp, ultra-responsive military-grade UI (keep in-battle HUD rendered via high-FPS Canvas 2D overlay or GPU-composited DOM so touch input has `<16ms` latency and zero re-render jank).
- **Audio:** 100% Procedural Web Audio API combat sound synthesizer (`src/audio/`) with spatial 3D panning, Doppler shift for passing jets/missiles, and dynamic combat mix.
- **Android Packaging:** Capacitor (`@capacitor/core`, `@capacitor/android`, `@capacitor/haptics`, `@capacitor/status-bar`, `@capacitor/screen-orientation`, `@capacitor/preferences`) + PWA manifest.
- **Persistence:** IndexedDB / LocalStorage save system with JSON export/import backup.
- **Automated Verification:** Vitest (unit tests for ballistics, cross-domain targeting, armor penetration, missile PN guidance, buoyancy, damage model) + Playwright headless browser verification (boot test, hangar render, launching Tank/Jet/Ship sorties, zero uncaught console errors).

### 2.2 Clean Modular Directory Structure
```text
/
├── .claude/skills/                 # Installed + custom project skills
├── .github/workflows/
│   ├── build-android-apk.yml       # Auto-builds downloadable Android APK
│   └── deploy-pages.yml            # Auto-deploys playable mobile web PWA
├── CLAUDE.md                       # Living engineering rules & architecture
├── PROGRESS.md                     # Living roadmap & completion tracker
├── capacitor.config.ts
├── src/
│   ├── main.ts                     # Bootstrapping, Capacitor fullscreen/orientation
│   ├── core/                       # Fixed-timestep loop, EventBus, ObjectPool, SaveSystem
│   ├── sim/
│   │   ├── world/                  # Unified spatial hash/BVH, sensor/RCS/IR signatures, cross-domain targeting
│   │   ├── ballistics/             # APFSDS, HEAT-FS, MPAT proxy-fuse, ATGM, AAM/SAM/ASM PN guidance, bombs, naval shells
│   │   ├── damage/                 # Sloped/composite/ERA armor, internal modules, crew, X-ray replay data
│   │   ├── vehicles/
│   │   │   ├── ground/             # Tracked suspension, turret slew, FCS, APS, smoke
│   │   │   ├── air/                # FBW flight model, AoA/energy/G-load, radar, RWR, heli collective/cyclic
│   │   │   └── naval/              # Multi-point Gerstner buoyancy, flooding/list, VLS, CIWS
│   │   ├── ai/                     # Battle Director, reinforcement waves, AI-vs-AI squads, 3-tier AI LOD
│   │   └── missions/               # Combined-arms dynamic ops, branch campaigns, skirmish generator
│   ├── data/
│   │   ├── vehicles/               # All modern Tank, Jet, Heli, and Warship stat/armor/loadout definitions
│   │   ├── weapons/                # Ammunition, missiles, bombs, CIWS, radar specs
│   │   └── maps/                   # Theater heightmaps, sea zones, capture points, objectives
│   ├── render/
│   │   ├── engine/                 # Three.js renderer, adaptive DPR, post-processing (FLIR/NVG/Bloom)
│   │   ├── shaders/                # Gerstner ocean, Rayleigh sky/clouds, thermal FLIR, afterburner, explosions
│   │   ├── models/                 # Procedural high-detail 3D builders + LOD meshes for every modern vehicle
│   │   ├── vfx/                    # Pooled tracers, muzzle blast, contrails, wakes, cook-offs, chaff/flares
│   │   └── xray/                   # 3D Hangar Armor Inspector & in-battle Hit/Kill Cam renderer
│   ├── input/                      # Multi-touch mobile controls, HUD layout customizer, Gamepad API, Keyboard/Mouse fallback
│   ├── audio/                      # Procedural Web Audio combat SFX, RWR/seeker tones, engine/turbine synths
│   └── ui/
│       ├── hangar/                 # 3D interactive Modern Hangar, Tech Tree, Loadout, Protection Analysis
│       ├── hud/                    # Branch-specific tactical HUDs (Tank Optics, Jet HMD/Radar, Naval CIC)
│       ├── briefing/               # Tactical map, Hot-Swap wheel, Mission select, Debriefing stats
│       └── settings/               # Graphics presets, HUD editor, Audio, Controls sensitivity
└── tests/                          # Vitest simulation tests + Playwright E2E smoke tests
```

---

## 3. VISUAL DIRECTION & AESTHETIC IDENTITY

**Design Ethos:** *Tactical Modern Mil-Sim Precision* — inspired by real 5th-gen fighter HMDs, Abrams CITV thermal displays, and AEGIS CIC consoles. Never look like a bright, cluttered cartoon mobile game.
- **Color Palette:** Carbon Slate (`#0B0F14`), Gunmetal Panel (`#141B24` with subtle translucent glass blur), Tactical Phosphor Green (`#38F27A`) for friendly/HUD symbology, Amber Caution (`#FFB020`) for radar locks & damaged modules, Threat Crimson (`#FF3B4E`) for missile launch / critical hits, Ice Cyan (`#4ADEDE`) for naval/radar sweeps.
- **Typography:** Clean condensed military sans-serif + crisp monospace numerals (`tabular-nums`) for airspeed, altitude, rangefinder meters, reload timers, and armor thickness readouts.
- **Lighting & Atmosphere:** Procedural physically inspired sky dome, dynamic sun angle by time-of-day (Dawn, High Noon, Overcast Storm, Dusk, Night), atmospheric horizon fog/haze, real-time directional shadows, specular ocean reflections, and crisp PBR metallic/roughness contrast on matte composite armor vs. polished optics and hot exhausts.
- **Signature Visual Features:**
  - **3D Interactive Hangar:** Camera smoothly orbits the selected Tank (in a modern reinforced motor pool), Jet/Heli (on an illuminated airbase/carrier flight deck), or Warship (moored at a naval pier with live gentle waves).
  - **True Thermal / FLIR Optics:** Custom shader pass rendering heat signatures (engines, gun barrels, jet exhausts, active vehicles glow bright white-hot or black-hot against cool terrain).
  - **War Thunder-Style X-Ray Hit & Kill Cam:** Picture-in-picture cutaway window in the top-right corner showing shells penetrating armor, spall fragments scattering inside the enemy vehicle, and damaged modules flashing yellow/orange/red/black.

---

## 4. COMPLETE GAMEPLAY DESIGN — ALL 3 MODERN BRANCHES & CROSS-DOMAIN COMBAT

### 4.1 Branch 1: Modern Armor (Ground Forces)

#### Playable Vehicle Roster (Minimum 6 Distinct Modern Vehicles)
| Vehicle | Class | Signature Systems & Role |
| :--- | :--- | :--- |
| **M1A2 SEPv3 Abrams** | Main Battle Tank | 120mm M829A4 APFSDS + M830A1 MPAT (air-burst proximity fuse against helicopters/low jets), Trophy APS, 3rd-gen Thermal, ammo blowout panels |
| **Leopard 2A8** | Main Battle Tank | High-velocity 120mm L/55A1, EuroTrophy APS, exceptional gun depression (-9°) and fast reverse speed for hull-down sniping |
| **T-90M Proryv** | Main Battle Tank | Relikt ERA coverage, compact low-profile hull, 125mm with autoloader & 9M119M1 Refleks barrel-launched tandem ATGM (anti-tank & anti-heli) |
| **K2 Black Panther** | Main Battle Tank | Rapid 4-second autoloader, active hydropneumatic suspension (hull tilt for extra gun depression), smart top-attack munitions |
| **M2A4 Bradley (or CV9040)** | Infantry Fighting Vehicle | Rapid-fire 25mm/40mm APFSDS-T autocannon (shreds helicopters, light armor, and fast patrol boats), dual TOW-2B top-attack ATGMs, recon drone |
| **Pantsir-S1 (or Skyranger 35)** | Modern SPAAG / SAM | 360° Search & Track Radar, radar-guided 30mm/35mm twin autocannons with lead indicator + 8–12 Mach-3 SAMs to shred enemy jets, helis, and incoming missiles |

#### Ground Mechanics & Simulation Depth
- **Ballistics & Armor Model:** Gravity drop, air drag, velocity retention over distance, penetration drop-off, composite armor modifiers (KE vs. CE), sloped effective armor (`T / cos(θ)`), destructible ERA tiles, and ricochet angles.
- **Internal Module & Crew Damage Model** (modeled after [War Thunder's detailed internal module system](https://warthunder.com/en/news/8960-roadmap-following-the-roadmap-additions-in-the-second-major-update-of-2024-en)):
  - **Gun Breech / Barrel:** Damaged breech risks misfire; destroyed barrel prevents firing until field-repaired.
  - **Autoloader:** Destroyed autoloader halts reloading (can still fire the round already chambered).
  - **Fire Control System (FCS):** Disables laser rangefinder, thermal sights, and 2-axis stabilizer.
  - **Power System / Electronics:** Disables radar, LWR (Laser Warning Receiver), and turret power drive (falls back to slow hand-crank).
  - **Engine / Transmission / Tracks:** Mobility kill or reduced top speed; engine fire requires FPE (Fire Prevention Equipment).
  - **Ammo Rack:** High-risk catastrophic detonation unless protected by blowout panels.
  - **Crew:** Commander, Gunner, Driver, Loader (auto-replacement with brief transfer delay; vehicle knocked out when crew drops below 2).
- **Modern Tactical Systems:** 2-axis gun stabilizer, Laser Rangefinder (auto-zeros sight), Day / White-Hot FLIR / Black-Hot FLIR & Commander Binoculars, Active Protection System (APS hard-kill interceptors), volumetric thermal-blocking Smoke Grenades, Field Repair & FPE.

---

### 4.2 Branch 2: Modern Aviation (Fixed-Wing Jets & Attack Helicopters)

#### Playable Aircraft Roster (Minimum 6 Distinct Modern Aircraft)
| Aircraft | Class | Signature Systems & Role |
| :--- | :--- | :--- |
| **F-35A Lightning II** | 5th-Gen Multirole Stealth | Reduced radar cross-section, internal bay (AIM-120D AMRAAM + GBU-39 SDB / JDAM / JSM anti-ship), EOTS FLIR targeting pod |
| **F-22A Raptor** | 5th-Gen Air Dominance | Supercruise, 2D thrust-vectoring supermaneuverability, 6× AIM-120D + 2× AIM-9X HOBS, 20mm Vulcan |
| **Su-57 Felon** | 5th-Gen Heavy Fighter | 3D thrust vectoring (extreme AoA post-stall turns), R-77M BVR + R-74M2 IR missiles, Kh-59/Kh-38 standoff anti-ground/anti-ship strike |
| **Eurofighter Typhoon** | 4.5-Gen Agile Multirole | Canard-delta sustained turn rate, Meteor ramjet BVR missiles, Brimstone fire-and-forget anti-armor salvos |
| **A-10C Thunderbolt II** | Modern CAS Attacker | Iconic GAU-8/A 30mm rotary cannon (shreds MBTs & coastal boats with BRRRT audio), AGM-65 Maverick, JDAMs, titanium bathtub survivability |
| **AH-64E Apache Guardian** | Modern Attack Helicopter | Mast-mounted Longbow radar (peek over ridges), chin-mounted 30mm M230 slaved to sight, 16× AGM-114L Hellfires, AIM-92 Stingers |

#### Aviation Mechanics & Simulation Depth
- **Smooth Mobile Flight Model:** War Thunder-style Instructor-Assisted Touch Aim (default) + Advanced/Ace direct-stick toggle; energy/airspeed management, stall warning, afterburner & Mach vapor cone, airbrakes, G-load blackout/redout vignette, and dedicated smooth Apache collective/cyclic + Auto-Hover.
- **Modern Avionics & Electronic Warfare:** Pulse-Doppler Radar (SRC / TWS / ACM Dogfight), RWR directional threat ring & audio warnings (Search / Lock / Missile Launch), Proportional Navigation (`PN`) Fox-2 IR & Fox-3 Active Radar missiles, Chaff & Flares, notching & terrain masking, and FLIR Air-to-Ground / Air-to-Surface Targeting Pod.

---

### 4.3 Branch 3: Modern Naval (Warships & Fast Attack Craft)

#### Playable Vessel Roster (Minimum 5 Distinct Modern Vessels)
| Vessel | Class | Signature Systems & Role |
| :--- | :--- | :--- |
| **Arleigh Burke-class (Flight III)** | Guided-Missile Destroyer | AEGIS SPY-6 360° radar, 5-inch Mk 45 deck gun (anti-ship & coastal bombardment), Mk 41 VLS (SM-6 SAMs + Harpoon/LRASM anti-ship/land-attack), dual Phalanx CIWS |
| **Visby-class** | Stealth Corvette | Faceted stealth hull (drastically reduced enemy radar lock range), concealed 57mm rapid-fire turret, RBS-15 sea-skimming missiles, ultra-agile waterjets |
| **Type 055 / Zumwalt-class** | Heavy Guided-Missile Cruiser | Massive VLS salvo capacity, heavy long-range naval artillery, fleet area air-defense umbrella |
| **Skjold-class** | Surface Effect Missile Boat | 60-knot high-speed catamaran/air-cushion hull, 76mm rapid cannon, Naval Strike Missiles (NSM) for hit-and-run island ambushes |
| **CB90-HSM** | Coastal Combat Assault Boat | Ultra-nimble littoral raider, stabilized 30mm remote turret, Spike-NLOS missiles (hits coastal tanks & boats), shallow-water island infiltration |

#### Naval Mechanics & Simulation Depth
- **Ocean Physics:** Custom GLSL Gerstner wave shader synchronized with CPU multi-point hull buoyancy (pitch, roll, heave, foamy Kelvin wakes, bow spray).
- **Layered Weapons & Defense:** Main deck artillery with ballistic lead & water-column splashes (SAP/AP, HE-VT airburst anti-air, HE coastal bombardment), sea-skimming VLS Anti-Ship & Land-Attack Cruise Missiles, SM-6 SAM umbrella, automated/manual **CIWS** shooting down incoming missiles and low jets, Chaff/Nulka decoys, and Compartment Flooding/List + Damage Control.

---

### 4.4 Mandatory Cross-Domain Targeting & Damage Matrix (Air ↔ Ground ↔ Sea)
**CRITICAL REQUIREMENT:** Every vehicle branch MUST share the same live 3D simulation world, sensor model (Radar Cross-Section `RCS` + Infrared `IR` heat signature + Visual line-of-sight), and unified damage pipeline so **every vehicle type can detect, lock, shoot, and destroy every other vehicle type**:

| Attacker Branch | Target: Ground (Tanks/IFVs/SPAAG) | Target: Air (Jets/Helicopters) | Target: Naval (Warships/Boats) |
| :--- | :--- | :--- | :--- |
| **Ground Forces** | Full sloped/composite/ERA + X-ray module/crew damage via APFSDS, HEAT-FS, ATGMs, autocannons | **Full Anti-Air Capability:** SPAAGs (Pantsir/Skyranger) lock & destroy jets/helis with radar guns + SAMs; MBTs destroy helis & low jets with M830A1 MPAT proximity-fuse rounds, ATGMs, & roof HMGs; IFVs shred helis with autocannons | **Coastal Fire Support:** MBTs & IFVs can shell and cripple littoral craft (CB90, Skjold, Visby) and damage Destroyer deck turrets/radar masts with APFSDS, HE, & ATGMs |
| **Aviation** | **Full CAS & Precision Strike:** FLIR targeting pod locks tanks for Mavericks, Hellfires, Brimstones, JDAMs, SDBs, and A-10C GAU-8 top-armor strafing (penetrates thin roof armor) | **BVR & WVR Air Combat:** Fox-3 AMRAAM/R-77M/Meteor, Fox-2 AIM-9X/Stinger, 20mm/30mm dogfight cannons | **Anti-Ship Strike:** Launch JSM/Kh-59/Mavericks/JDAMs at warships (must saturate or evade enemy SM-6 SAMs & CIWS), strafe fast attack craft with cannons |
| **Naval Forces** | **Shore Bombardment & Land Attack:** 5-inch/76mm/57mm deck guns + land-attack VLS missiles & Spike-NLOS lock and destroy coastal tank columns, SAM sites, and shore radar batteries | **Fleet Air Defense Umbrella:** AEGIS/SPY-6 locks enemy jets & helis at long range with SM-6 SAMs, HE-VT airburst deck shells, and automated Phalanx/SeaRAM CIWS | **Surface Warfare:** Sea-skimming anti-ship cruise missiles (Harpoon/LRASM/NSM/RBS-15), deck artillery duels, and compartment flooding/magazine detonations |

---

## 5. LARGE-SCALE SOLO BATTLEFIELD, MODES & PROGRESSION

### 5.1 Living Battlefield Scale & NPC Density (Must Feel Like a Real War)
Never ship an empty map with 3–4 lonely bots. Build a dedicated **Battle Director (`src/sim/ai/BattleDirector.ts`)** that orchestrates intense, living combined-arms warfare around the player at 60 FPS:
- **Combined-Arms Dynamic Operations (Flagship Mode):**
  - **24 to 36 simultaneous active AI units** on the battlefield (12–18 Allied + 12–18 Enemy distributed across Armor platoons, Air CAP/CAS squadrons, and Naval task groups), backed by a **reinforcement wave reserve pool of 60–100+ total vehicles per battle** so destroyed units are replaced by fresh advancing columns, scrambling jets, and reinforcing ships until one side breaks.
  - **Configurable Battle Scale in Skirmish & Settings:** Small (16 active), Standard (28 active), Massive (40 active for flagship Android devices).
- **True AI-vs-AI Living War:**
  - Friendly and enemy AI units actively fight **each other** across all three domains — friendly jets dogfight enemy jets leaving contrails and flare bursts overhead, allied warships fire CIWS tracer curtains at incoming cruise missiles offshore, and allied tanks push and defend capture sectors alongside the player.
  - **Tactical Radio & Battle Feed:** Crisp synthesized radio callouts/HUD ticker ("Allied F-35 Fox-3 on hostile Su-57", "Enemy Armored Column spotted Sector Bravo", "Destroyer engaging incoming sea-skimmers").
- **3-Tier AI & Render LOD for 60 FPS:**
  - *Tier 0 (Near / Targeted / Player Squad):* Full 60 Hz physics, articulated turrets/control surfaces, detailed PBR geometry, full X-ray hitboxes.
  - *Tier 1 (Mid-Range):* 30 Hz kinematic movement + full ballistic hitboxes & sensor locks + merged low-poly LOD mesh.
  - *Tier 2 (Far Horizon):* 10 Hz tactical movement + instanced silhouette + full tracer/missile/explosion VFX so distant battles remain visually dramatic without costing frame time.

### 5.2 Four Solo Game Modes (100% Offline Playable)
1. **Combined-Arms Dynamic Operations (Flagship Mode):** Multi-domain theaters with simultaneous Air, Sea, and Ground objectives. Bring a 3-unit Strike Group (1 Tank + 1 Jet/Heli + 1 Warship) and use **Tactical Hot-Swap** at any moment to jump straight into another unit while smart AI commands the player's other units.
2. **Branch-Focused Solo Campaigns (12+ Handcrafted Missions):**
   - *Armor Campaign:* Urban Spearhead, Ridge Hull-Down Defense, Night FLIR Ambush, Anti-Air Umbrella.
   - *Aviation Campaign:* BVR Intercept, SEAD (Suppress Enemy Air Defenses), Close Air Support Danger-Close, Carrier Strike.
   - *Naval Campaign:* Strait Escort, Stealth Littoral Raid, Missile Saturation Defense, Amphibious Beachhead Support.
3. **Instant Action Skirmish (Custom Battle Generator):** Choose Branch (Tanks / Aviation / Naval / Combined Arms), Map, Battle Scale (16 / 28 / 40 active units), Time of Day (Dawn / Noon / Storm / Night), and AI Skill (Recruit / Veteran / Ace) — launch in under 3 seconds.
4. **Hangar Protection Analysis & Live Firing Range:** Rotate any vehicle in 3D, toggle **X-Ray Mode** to inspect internal modules, pick any shell/missile and tap any point on the hull to simulate real-time penetration probability and spall cone, or launch straight into a live Test Drive / Firing Range with respawning air, ground, and sea targets.

### 5.3 Four Richly Designed Modern Theaters (Maps)
1. **Strait of Hormuz / Red Sea Littoral:** Arid coastal cliffs, shipping lanes, radar islands, port industrial complex, desert tank highway (prime Combined Arms — Naval + Air + Armor).
2. **Nordic Fjord Archipelago:** Deep-water glacial fjords, steep snow-dusted granite islands, coastal airbase, bridges and mountain passes (ideal for stealth corvettes, Apache ridge-peeking, and valley dogfights).
3. **Black Sea / Coastal Metropolis:** Modern port city with destructible cover/props, concrete seawalls, harbor cranes, rolling hills inland, and offshore naval battleground.
4. **High-Altitude Alpine Valley:** Air & Armor paradise with terraced ridges, river crossings, SAM sites, and high-altitude contrail dogfight skies.

### 5.4 Rewarding Solo Progression (Zero Pay-to-Win Grind)
- Earn **Tactical Credits** and **Mastery XP** from every sortie (kills, assists, captures, missile intercepts, survival bonuses).
- Unlock all 17+ modern vehicles at a crisp, fun single-player pace — plus include a **Sandbox Unlock-All Toggle** in Settings so the player can test any vehicle immediately.
- Customize **Weapon Loadouts** (ammo mix for tanks, missile/bomb pylons for jets, VLS salvo mix for ships) and **Modern Camouflages** (NATO 3-Tone, Digital Desert, Arctic Splinter, Naval Haze Gray, Stealth Charcoal).

---

## 6. MOBILE UX, TOUCH CONTROLS & PERFORMANCE STANDARDS

### 6.1 Ergonomic Landscape Touch Controls
- **Universal Rules:** Forced landscape orientation, edge-to-edge fullscreen, respect display cutouts (`safe-area-inset`), zero accidental browser gestures (`touch-action: none`, `user-select: none`).
- **Tank Layout:** Left thumb floating virtual joystick (drive/steer + cruise control lock); Right half drag-to-aim turret; dedicated ergonomic thumb cluster for **FIRE**, **SNIPER/FLIR ZOOM**, **LASER RANGE**, **SMOKE**, **SECONDARY/ATGM**, and **REPAIR/FPE**.
- **Jet / Heli Layout:** Left thumb throttle/afterburner slider (or collective for Heli) + airbrake; Right thumb smooth FBW target reticle drag (or virtual stick in Ace mode); quick-tap buttons for **GUN**, **FIRE MISSILE**, **SWITCH WEAPON**, **RADAR LOCK**, **CHAFF/FLARES**, and **TARGETING POD**.
- **Naval Layout:** Left thumb engine telegraph (`FULL ASTERN` to `FLANK AHEAD`) + rudder slider; Right drag to aim guns/designate VLS targets; buttons for **MAIN SALVO**, **LAUNCH VLS MISSILE**, **CIWS OVERRIDE**, **CHAFF/DECOY**, and **DAMAGE CONTROL**.
- **In-Game HUD Customizer:** Adjust button scale, opacity, aim sensitivity, auto-lead indicator, and invert Y-axis.
- **Full Desktop & Gamepad Support:** Also bind WASD/Mouse and standard Bluetooth Gamepads (Xbox/PS/Backbone).

### 6.2 Mobile 60 FPS Performance Budget
- Target **60 FPS** on modern Android phones even during 28–40 unit combined-arms battles.
- Keep draw calls `< 120` in active combat via geometry merging, 3-tier LOD, and `InstancedMesh`.
- Object-pool all shells, missiles, tracers, smoke puffs, water splashes, and explosion sparks (zero per-frame allocations in the hot loop).
- Adaptive Resolution Scaling (DPR clamped per preset: Low `0.75`, Medium `1.0`, High `1.25`, Ultra `1.5`), toggleable shadows/bloom/water reflections, and optional live FPS & frame-time counter.

---

## 7. ANDROID PACKAGING & ZERO-PC CI/CD PIPELINE

Configure the repository so the user can both play immediately on their phone AND install a native Android `.apk` with zero computer:

1. **Capacitor Android Setup:**
   - Initialize Capacitor (`capacitor.config.ts`) and commit the configured `android/` Gradle project with `screenOrientation="sensorLandscape"`, immersive fullscreen, hardware acceleration, clean app name (`Apex Theater: Modern Arms`), adaptive app icon PNGs, and splash screen.
2. **GitHub Actions — Automated Android APK Builder (`.github/workflows/build-android-apk.yml`):**
   - Triggers on push to `main` and `workflow_dispatch`.
   - Installs Node 22, JDK 21, runs `npm ci && npm run build`, runs `npx cap sync android`, builds `./gradlew assembleDebug` (and optional signed release if keystore secrets are present), and uploads `apex-theater-modern-arms-debug.apk` as a downloadable GitHub Actions artifact.
3. **GitHub Actions — Instant Playable Mobile PWA (`.github/workflows/deploy-pages.yml`):**
   - Deploys `dist/` to GitHub Pages on push to `main` so the user can test every update instantly in Chrome on their Android phone.

---

## 8. QUALITY BAR, VERIFICATION & AUTONOMOUS EXECUTION LOOP

Do not consider the project complete until ALL of the following are built, verified, and passing:
- [ ] Skills acquired/created in `.claude/skills/` (asking user permission if any external install requires it) and `CLAUDE.md` + `PROGRESS.md` maintained.
- [ ] All 3 modern branches (6+ Ground vehicles, 6+ Aircraft, 5+ Naval vessels) built with distinct procedural 3D PBR models, authentic weapons, and tailored mobile HUDs/controls.
- [ ] Unified Cross-Domain Targeting & Damage Matrix verified (Air ↔ Ground ↔ Sea all detect, lock, engage, and destroy each other seamlessly).
- [ ] Battle Director spawning **24–36+ simultaneous active AI units** (with reinforcement waves, AI-vs-AI combat, and 3-tier LOD holding 60 FPS).
- [ ] Sloped/composite/ERA armor, internal module/crew damage model, X-Ray Hit/Kill Cam, and Hangar Protection Analysis fully functional.
- [ ] Radar (SRC/TWS/ACM), RWR audio/visual alerts, FLIR thermal shader, BVR/WVR PN missiles, Chaff/Flares/APS, CIWS point defense, and Gerstner ocean buoyancy fully functional.
- [ ] Combined-Arms Dynamic Operations with Tactical Hot-Swap, 12+ Solo Campaign missions across 4 modern maps, Instant Action Skirmish, and Firing Range fully playable.
- [ ] Procedural Web Audio combat SFX suite (cannons, BRRRT, afterburners, RWR/seeker tones, explosions, impacts) with mute/volume controls.
- [ ] Vitest unit test suite passing for ballistics, cross-domain targeting, armor penetration, damage model, missile guidance, and buoyancy.
- [ ] Playwright automated smoke tests verifying clean boot, hangar rendering, launching a Tank, Jet, and Warship mission, and zero runtime console errors.
- [ ] `npm run build` succeeds cleanly with zero TypeScript errors, Capacitor `android/` project configured, and GitHub Actions APK + Pages workflows committed and syntax-validated.

**Begin immediately. Acquire/create the skills (asking for permission if needed), write `CLAUDE.md` and `PROGRESS.md`, architect the codebase, and build the complete game autonomously without stopping.**
