# TARGETED UPGRADE BRIEF: MASSIVE BATTLEFIELD DENSITY & AIR TARGETING OVERHAUL

Inspect the current codebase and apply the following targeted gameplay, AI, and targeting upgrades across all branches. Keep 60 FPS on Android (`< 120` draw calls via instancing/LOD), preserve all existing features, and verify with `npm run build`, Vitest, and Playwright before committing.

---

## 1. BATTLEFIELD DENSITY & ACTION PACING (MORE UNITS, ZERO DEAD LULLS)

### 1.1 Increase Active Unit Counts & Add High-Density Presets
- Raise default mission & Combined-Arms active unit scales from `16–22` up to **`32–44` simultaneous active units** (16–22 per team), with Skirmish / Settings Battle Scale options:
  - **Standard:** `32` active units (`16 vs 16`)
  - **Intense (Default for Combined Arms):** `44` active units (`22 vs 22`)
  - **Massive (Flagship):** `60` active units (`30 vs 30`, using aggressive Tier-2 LOD + `InstancedMesh` beyond 2.5 km)
- Increase mission & skirmish reserve pools (`60–120` total tickets/reserves per side) so battles feel like sustained, chaotic modern warfare.

### 1.2 Tighten Frontlines & Fix Slow Edge-Only Reinforcements
- **Forward Dynamic Spawn Staging:** Keep large 8 km × 8 km skies for jets, but pull **initial ground and naval combat spawns closer to the central contested sectors** (e.g., ~1.8–2.6 km apart instead of 5.8–6.6 km) so contact happens within 15–20 seconds of launch.
- **Forward Capture-Zone Reinforcements:** Allow reinforcing ground platoons and helicopters to spawn near **friendly-held capture points** (safely behind cover/out of direct enemy LOS) so fresh armor and air support arrive right in the fight instead of spending 2 minutes driving from the map edge.
- **Wave Spawning (Not 1-by-1 Trickling):** Update `BattleDirector` so reinforcements spawn in **coordinated 2–4 unit squads/flights** (e.g., a 3-tank armored platoon or a 2-ship fighter pair) instead of dripping in 1 unit every `1.6s`.

### 1.3 Lower-Altitude Air Action & Multi-Domain Presence
- Bring AI fixed-wing patrol/CAS engagement altitudes down from `1,800–3,200m` to a much more dramatic, visible **`350m–1,400m` band** (with high CAP fighters at `1,200–1,800m` and attack jets/helis diving down to `120–600m` on strafing/missile runs) so aircraft are clearly visible, roaring overhead, dropping flares, and actively engageable from tanks, SPAAGs, ships, and other jets.

---

## 2. AIRCRAFT TARGETING & LOCK-ON OVERHAUL (MAKE TARGETING ENEMY PLANES EFFORTLESS & SATISFYING)

### 2.1 Fix Aim-Assist to Track the Ballistic Lead Point (Not Behind the Plane!)
- Update `assistTarget()` so when tracking a moving aircraft (or fast boat/tank) with guns/autocannons, aim-assist pulls toward the **predicted ballistic intercept (lead) point** (`pos + vel * timeOfFlight`) rather than the plane's current `pos`.
- Expand the air aim-assist acquisition cone on touchscreens from `3.2°` (`1.2°` zoomed) to **`7.5°` unzoomed / `4.0°` zoomed** for aircraft targets, and keep gentle **tracking magnetism active while firing OR holding aim near a locked aircraft** (not only on frames when `aimYaw/aimPitch` is non-zero).

### 2.2 Effortless Mobile Target Locking (Tap-to-Lock + Quick-Lock Air)
- **Generous Touch Tap-to-Lock:** Increase `markerAt()` tap radius on mobile from `44px` to **`72px`** (prioritizing the closest enemy aircraft marker to the tap) and allow locking **any visible or radar-detected aircraft up to 12 km** with a single tap on its HUD diamond.
- **Dedicated One-Tap `LOCK` / `NEXT AIR` Smart Behavior:**
  - Tapping the `LOCK` button when unlocked automatically locks the **highest-priority enemy aircraft closest to your crosshair** (within a wide `35°` forward cone, falling back to nearest air threat in range if none is inside the cone).
  - Tapping `LOCK` again (or double-tapping) cycles smoothly through nearby hostile aircraft/targets, with a clear audio lock chirp + HUD bracket snap animation.
  - Add a **Target Padlock / Soft Track Camera** toggle button in Air & SPAAG modes that gently biases your camera toward your locked aircraft so you never lose sight of a fast jet in a turning dogfight!

### 2.3 Crystal-Clear Air HUD Markers, Off-Screen Arrows & Gun Lead Pip
- **High-Visibility Air Brackets:** Render crisp, high-contrast enemy aircraft markers (red/amber diamond + distance in `km` + speed/closure rate + aircraft short name like `Su-57` or `Ka-52`) visible from far away so planes never vanish into the skybox.
- **Edge-of-Screen Threat Arrows:** For your locked aircraft (and the 3 nearest hostile jets/missiles outside your field of view), draw sleek **directional edge arrows** around the screen perimeter pointing straight toward them with distance readouts.
- **War Thunder-Style Predictive Gun Lead Circle:** Whenever an enemy aircraft is locked (or within `2.5 km` of your crosshair), display a bright, pulsing **Lead Intercept Circle** connected to the plane by a thin dashed line. When your crosshair overlaps the lead circle, turn the reticle **bright green/amber ("IN SOLUTION")** and apply soft magnetic gun convergence so bursts land reliably!

### 2.4 Generous Seeker Lock & Cross-Domain Anti-Air Usability
- **Missile Seeker Usability:** Give player AAMs (`AIM-120D`, `AIM-9X`, `Meteor`, `R-77M`) and SAMs (`57E6`, `SM-6`, `Stinger`) a clear HUD seeker ring, fast lock-tone confirmation (`0.4s–0.8s`), and wider practical off-boresight lock cones (`AIM-9X` / `R-74M2` at `45°+`, radar AAMs/SAMs via radar lock up to `60°`).
- **Tank & Naval Anti-Air Polish:** Ensure SPAAGs (`Pantsir`, `M-SHORAD`), Destroyers (`Arleigh Burke`, `Type 055`), and MBTs firing `M830A1 MPAT` proximity shells automatically show the **Air Lead Circle** on locked helicopters and low-flying jets, with generous proximity-fuse detonation radii (`8–12m`) so shooting down aircraft feels rewarding.

---

## 3. VERIFICATION & APK BUILD
1. Add/update Vitest tests verifying:
   - `BattleDirector` maintains `32–44+` active units with coordinated squad wave spawns and forward sector spawning.
   - `assistTarget()` computes true ballistic lead points for moving aircraft (`vel != 0`) instead of lagging behind `pos`.
   - `markerAt()` uses the expanded `72px` mobile touch hit radius and smart `LOCK` prioritizes enemy aircraft.
2. Run Playwright E2E checks at Android landscape viewport (`915×412`) verifying `30+` active units render smoothly with zero console/WebGL errors, aircraft markers & lead circles render cleanly, and locking/firing at an enemy aircraft registers hits.
3. Run `npm run build`, sync Capacitor (`npx cap sync android` if applicable), and commit cleanly so GitHub Actions builds the updated APK automatically.
