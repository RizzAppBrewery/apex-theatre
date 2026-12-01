# OVERNIGHT AUTONOMOUS EXPANSION & ZERO-SHORTCUT DIRECTIVE (APEX THEATER: MODERN ARMS)

Apply the **Hard Quality Rules** below immediately to everything currently being built, and once the base game passes full verification, **do NOT stop**. The user is asleep—continue autonomously through all 6 Expansion Phases to turn **APEX THEATER: MODERN ARMS** into a polished, deeply replayable, console-grade Android mil-sim.

---

## PART A: NON-NEGOTIABLE QUALITY & ZERO-SHORTCUT RULES (APPLY IMMEDIATELY)

1. **No Stalling, No Silent Skipping:**
   - Do NOT pause to wait for user input between phases while the user is asleep.
   - Actively follow all installed `.claude/skills/` throughout every phase. Never silently swallow failed commands with `|| true`—if anything fails, fix the root cause or log the exact error and implement a full, uncompromised solution.
   - Leave zero stubs, zero `TODO` placeholders, and zero half-wired UI buttons.

2. **Real 3D Craft & WebGL Shaders — Zero Fakes:**
   - **3D Vehicles:** Every Tank, IFV, SPAAG, Jet, Helicopter, Warship, and Submarine must be unmistakably recognizable with **15+ composed PBR sub-parts** (sloped hulls, ERA tiles, barrel thermal sleeves, canted twin tails, intakes, coaxial/main rotors, phased-array masts, VLS cells, CIWS domes) and real articulated moving parts (turrets, barrels, control surfaces, rotors, radar dishes). No blocky 5-box placeholders.
   - **Real Shaders Only:** Never fake FLIR/NVG with CSS `filter: grayscale/contrast`. Implement a real WebGL/Three.js shader pass where engines, gun barrels, jet exhausts, fires, and missiles emit bright thermal heat signatures against cooler terrain. Implement real Gerstner wave vertex/fragment shaders synchronized with CPU multi-point hull buoyancy.
   - **Real 3D X-Ray Hit & Kill Cam:** Render the actual 3D cutaway/wireframe target vehicle, incoming shell trajectory, impact point, spall cone, and live internal module damage states—never a static 2D icon or text-only popup.

3. **Real Cross-Domain Simulation & Battle Density:**
   - Every weapon, sensor, and countermeasure must be functionally wired end-to-end: sloped/composite/ERA armor math, APS interception, smoke blocking LOS/locks, Pulse-Doppler radar + RWR alerts, PN-guided Fox-2/Fox-3/SAM/ASM missiles, Chaff/Flares/notching, CIWS intercepting live incoming missiles, and ship flooding/list.
   - **Air ↔ Ground ↔ Sea** must share one live world simulation and actively detect, lock, shoot, and destroy each other with **24–36+ simultaneous active AI units** (scaling up to 40 on Ultra), reinforcement reserves, AI-vs-AI combat, and 3-tier LOD holding **60 FPS** (`< 120` draw calls, pooled projectiles/particles).
   - **Strict 100% Modern Era Rule:** Every unit, weapon, drone, ship, submarine, and call-in must be strictly **modern (2000s–2026+)**.

4. **Real Verification & Green Checkpoints:**
   - Playwright E2E tests must verify: (1) non-blank rendered WebGL canvas pixels, (2) touch/input actually moves and steers the vehicle, (3) firing spawns live projectiles and registers damage/X-ray hits, (4) cross-domain target lock works, (5) zero overlapping UI at Android landscape viewports (`915×412`, `844×390`, `1080×480`), and (6) zero uncaught console or WebGL errors. Visually inspect Playwright screenshots of the Hangar and combat before marking visual passes done.
   - After **every phase**, verify `npm run build`, Vitest, and Playwright pass cleanly, update `PROGRESS.md`, and commit a clean Git checkpoint.

---

## PART B: OVERNIGHT EXPANSION PHASES (START IMMEDIATELY AFTER BASE GAME PASSES)

### EXPANSION PHASE 1 (TOP PRIORITY): PREEMPTIVE MOBILE CONTROLS, CAMERA FEEL & UI OVERHAUL
Assume first-pass touch controls, camera feel, and UI need major refinement. Rebuild them to flagship Android quality before adding new content:
- **Multi-Touch Isolation & Aim Curves:** Strictly isolate touches by `pointerId` across floating left joystick, right aim drag, and action buttons (zero stuck inputs on `pointercancel`). Use tuned non-linear aim response curves (pixel-accurate micro-aiming for 1.5 km sniping, fast snap-turns on quick swipes).
- **Branch-Specific Feel:**
  - *Tanks:* Damped turret inertia, hull-vs-turret alignment compass, swipe-up **Auto-Cruise Lock**, and snappy one-tap **Sniper / FLIR Zoom** with smooth FOV interpolation.
  - *Jets & Helis:* Jitter-free War Thunder-style FBW instructor aim, smooth banking camera lag, notched throttle (`IDLE / MIL / AB`), and **tap-directly-on-3D-marker** radar lock.
  - *Naval:* Horizon-stabilized gunnery optics (steady aim over rolling waves), detented Engine Telegraph (`FULL ASTERN` → `STOP` → `1/3` → `2/3` → `FULL` → `FLANK`), and tap-on-marker VLS target designation.
- **Assists & Customization:** Toggleable **Soft Touch Aim-Assist / Magnetic Lead Reticle**, optional **Gyroscope Fine-Aim** (`DeviceOrientationEvent`) when zoomed in, and a **Live Drag-and-Drop HUD Layout Editor** (position, scale, opacity saved per branch + Reset).
- **Zero-Clutter Military UI:** Keep `> 75%` of the center viewport unobstructed; consolidate Hot-Swap, Ammo/Weapon Switch, and Call-Ins into sleek **Radial Tactical Wheels**; enforce `>= 52px` primary thumb targets and `env(safe-area-inset-*)` clearance; use high-contrast vector SVG/Canvas reticles legible over bright sand, snow, sky, and dark water; add smooth Hangar camera fly-throughs and a skippable 60-second **Quick Controls Boot Camp**.

### EXPANSION PHASE 2: EXPANDED MODERN ARSENAL, SUBMARINES & CARRIER OPS
Add iconic modern platforms across all three branches (full 15+ part procedural PBR models, X-ray modules, and custom HUDs):
- **Ground:** **M142 HIMARS** (6× GPS-guided GMLRS rockets with tactical-map fire-mission targeting & ballistic arc camera), **Challenger 3 / Leclerc XLR** (heavy NATO MBT), **Stryker M-SHORAD** (wheeled mobile Stinger + 30mm + Hellfire air defense).
- **Aviation & UCAVs:** **F/A-18E Super Hornet** (carrier strike + Harpoon + AGM-88G AARGM-ER anti-radiation missiles that home onto active enemy radars), **Ka-52 Alligator** (coaxial dual-rotor attack heli with Vikhr ATGMs), **MQ-9 Reaper** (high-altitude FLIR strike UCAV), **B-21 Raider** (ultra-low-RCS stealth bomber).
- **Naval & Submarines:**
  - **Virginia-class Attack Submarine (Playable):** Surface / Periscope / Deep Dive control, Passive & Active Sonar waterfall display, wire-guided Mk 48 torpedoes, vertical-launch Tomahawk cruise missiles (hits warships & coastal tanks), acoustic decoys, and silent running against enemy ASW.
  - **Gerald R. Ford-class Aircraft Carrier (AI Flagship & Live Flight Deck):** Launches/recovers AI jets, fires heavy CIWS/SeaRAM defense, and supports interactive **Catapult Launch & Arresting-Wire Landing** for player carrier jets (`F/A-18E`, `F-35`).

### EXPANSION PHASE 3: TACTICAL SUPPORT CALL-INS, FPV DRONES & ELECTRONIC WARFARE
Earnable mid-battle via Tactical Score (launched from the Radial Tactical Wheel):
- **Switchblade / FPV Loitering Munition Drone:** Launch from Tank or Boat, fly in grainy first-person telemetry view, and dive-bomb tank roof armor or warship radar masts.
- **155mm Precision Artillery Barrage:** Tap a sector on the tactical map for whistling GPS-guided shell rain and shockwaves.
- **AWACS Full-Theater Radar Sweep:** Temporarily reveals all Air, Ground, and Sea threats (including stealth units).
- **Laser-Designated Allied Airstrike:** Paint a target with your laser designator to call in an allied F-35 or A-10 strike run.
- **Electronic Warfare (ECM & LWR):** Equipable ECM jamming pods that degrade enemy radar locks/inject static, plus directional **Laser Warning Receiver (LWR)** alerts on tanks with one-tap (or optional auto) **Thermal Smoke Pop**.

### EXPANSION PHASE 4: DYNAMIC WEATHER, DESTRUCTION & CINEMATIC SPECTACLE
- **Dynamic Live Weather Engine:** Mid-battle transitions across Clear Skies, Tropical Squall/Rain (screen-space rain streaks, choppy Gerstner waves, low visibility making FLIR/Radar vital), Sandstorm/Blizzard, and Night Combat lit by tracers, flares, and burning wrecks.
- **Persistent Battlefield Scars & Destruction:** Persistent smoking tank wrecks (usable as hard cover), listing/sinking warships with oil slicks, destructible coastal radar towers & chain-reaction fuel depots, tank dust trails, helicopter rotor-wash dust/water rings, supersonic Mach vapor cones, wingtip vortices, and muzzle-flash point lights.
- **Cinematic Kill-Cam & Free-Cam Spectator Mode:** Optional slow-motion dramatic finish on flagship or >2 km sniper kills, plus a **Free-Cam / Tracking-Cam Spectator Mode** (missile-cam, cockpit-cam, deck-cam) to watch 36-unit AI-vs-AI battles unfold.

### EXPANSION PHASE 5: DYNAMIC CONQUEST THEATER, CAREER & PRO-GRADE AUDIO/HAPTICS
- **Dynamic Conquest War Mode:** Persistent 6-sector strategic theater map (Airbase, Naval Port, Coastal Highway, Radar Ridge, Refinery, Strait Chokepoint). Capturing sectors grants real combat perks (extra allied CAP jets, offshore Destroyer fire support, forward rearm); enemy AI launches counter-attacks between turns; full save/resume support.
- **Commander Career, Medals & Challenges:** Persistent career records (longest tank kill, BVR record, CIWS/APS intercepts, ships sunk, aircraft downed), 20+ military ribbons/medals, rotating Tactical Challenges, and customizable Callsigns & Tail/Hull Numbers.
- **Pro-Grade Web Audio & Haptics:** Distinct synthesized propulsion per vehicle class (Abrams gas turbine whine, Leopard/T-90 diesel rumble, Apache rotor slap, jet afterburner & sonic boom, warship turbine hum), synthesized cockpit voice alerts (`"MISSILE LAUNCH"`, `"PULL UP"`, `"RADAR LOCK"`, `"APS INTERCEPT"`, `"FLOODING"`, `"TARGET DESTROYED"`), optional adaptive tactical combat soundtrack, and distinct `@capacitor/haptics` recoil/impact patterns.

### EXPANSION PHASE 6: FINAL OVERNIGHT QA, PERFORMANCE AUDIT & APK READINESS
1. Expand Vitest tests to cover non-linear aim curves, multi-touch state, Submarine sonar/torpedoes, FPV drones, HIMARS arcs, ECM jamming, Dynamic Conquest persistence, and Cross-Domain damage across all new units.
2. Run full Playwright E2E + visual screenshot checks across `915×412`, `844×390`, and `1080×480` viewports covering Hangar, HUD Editor, Dynamic Conquest, Tank/Jet/Warship/Submarine sorties, and Combined-Arms Hot-Swap.
3. Audit for memory/geometry leaks across repeated sortie restarts and confirm `< 120` draw calls in a 32-unit combined-arms battle.
4. Confirm `npm run build` passes with zero TypeScript errors, Capacitor `android/` Gradle config is clean, and `.github/workflows/build-android-apk.yml` + `.github/workflows/deploy-pages.yml` are valid and ready for one-tap APK generation in the morning.
5. Write a concise `MORNING_REPORT.md` at the repo root summarizing everything built, fixed, tested, and verified overnight.

**Apply Part A immediately, then execute Part B Phases 1–6 autonomously without stopping.**
