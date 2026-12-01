# Progress

Live log of what is built, verified and still open. Newest first.

## Base game (brief 1 + brief 2 Part A)

### Done
- **Simulation core.** This layer is headless and unit-tested.
  - Fixed 60 Hz loop, spatial hash and object pools.
  - Armor and penetration: obliquity, ricochet, ERA tiles, spall cones, module and crew damage, ammo detonation and blowout.
  - Missiles: PN, SACLOS, top-attack, VLS and sea-skim guidance, segment proximity fuses, flares/chaff/decoys, APS, CIWS and anti-missile SAMs.
  - Ships: Gerstner buoyancy, flooding and list.
  - AI: tiered update rates (60/30/10 Hz) and three skill levels.
  - Battle Director: per-domain quotas, reserves and tickets, capture bleed and radio callouts.
- **Content.**
  - 19 vehicles:

    | Branch | Count | Vehicles |
    | --- | --- | --- |
    | Ground | 8 | M1A2 SEPv3, Leopard 2A8, T-90M, K2, CV90/40, M2A4, Pantsir, Skyranger |
    | Air | 6 | F-35A, F-22A, Su-57, Typhoon, A-10C, AH-64E |
    | Naval | 5 | Arleigh Burke Flight III, Visby, Type 055, Skjold, CB90 |

  - 4 maps: Strait Littoral, Granite Fjords, Harbor Metropolis, Alpine Valley. Each has 5 times of day and weather.
  - 13 campaign missions with objective tracking and stars.
- **Rendering.**
  - Procedural articulated PBR models with procedural camo and a per-vertex heat channel.
  - PMREM sky lighting and ACES tone mapping.
  - Gerstner ocean shader that shares wave parameters with the CPU buoyancy.
  - A real WebGL FLIR pass: thermal material swap plus a post shader with WHOT/BHOT, noise, halo and scanlines.
  - Pooled particle effects and tracers.
  - Instanced LOD beyond 750 m.
  - Adaptive DPR to hold 60 FPS.
- **X-ray.** A 3D hit/kill cam rendered in a scissor viewport: ghost hull, shell path, spall, and modules that turn amber/red/black. The hangar adds an X-ray view and a Protection Analysis armor shader, where tapping the model test-fires a round.
- **Game.**
  - Combined Arms Ops with a hot-swap strike group: one ground, one air and one naval unit, with a command wheel.
  - Campaign, Skirmish and Firing Range modes.
  - Respawn from reserve tickets.
  - Rewards, ranks, 24 medals, daily challenges and vehicle mastery.
- **HUD.**
  - Markers, lead indicator and lock box, with tap-to-lock.
  - Heading-up radar with an RWR ring.
  - Damage diagram, gunner scope with stadia, and a jet HUD with pitch ladder and flight-path marker.
  - Telegraph and throttle sliders.
  - Kill feed, radio feed and warnings.
  - Tactical map, pause menu and an in-battle HUD layout editor.
- **Input.** pointerId-isolated touch (floating stick, right-side aim, buttons), non-linear aim curve, aim assist, gyro fine aim, keyboard/mouse with pointer lock, and gamepad.
- **Audio.** 100 % procedural: guns, rotary cannons, missiles, explosions with speed-of-sound delay, engines, RWR and seeker tones, voice alerts and adaptive music.
- **Platform.**
  - PWA with manifest, service worker and original icons.
  - Capacitor Android project: immersive, sensorLandscape, GLES 3.
  - `build-android-apk.yml` produces the `apex-theater-modern-arms-debug.apk` artifact.
  - `deploy-pages.yml` deploys to GitHub Pages.

### Verification
- Vitest: armor, guidance, waves and combat scenarios (SPAA vs A-10, MPAT vs heli, DDG intercepting NSMs, 28-unit director battle).
- Playwright E2E (`tests/e2e/e2e.cjs`) covers:
  - WebGL pixels.
  - Touch stick, aim drag and the FIRE button.
  - Range firing: projectile, armor report, module damage and X-ray.
  - Cross-domain locks: jet to ground, surface SAM to air.
  - HUD overlap at 915×412, 844×390 and 1080×480 for every branch.
  - Boot camp: card visible and clear of every control, every step completed by real actions, completion saved.
  - Zero console and WebGL errors.

## Expansion (brief 2 Part B)
| Phase | Status |
|---|---|
| 1. Controls / camera / UI overhaul | **done**: every touch target is now ≥ 52 px (HUD buttons, top bar, sliders, menus), the ticket strip centres in the free gap, and a 12-step Boot Camp tutorial (look, drive, sight, thermal, engage, hot-swap, lock, launch, CM, helm, telegraph, naval gunnery) watches real game state, pulses the relevant control, can skip a step, and pays 1,500 CR once. E2E drives the whole tutorial through real taps. |
| 2. New units (HIMARS, Challenger 3, Leclerc, Stryker M-SHORAD, F/A-18E, Ka-52, MQ-9, B-21, Virginia SSN, Ford CVN) | pending |
| 3. Call-ins (FPV/Switchblade, 155 mm barrage, AWACS, laser airstrike, ECM, LWR auto-smoke) | pending |
| 4. Weather, persistent wrecks/destruction, cinematic kill cam, spectator free cam | pending |
| 5. Dynamic Conquest, career/medals (done), challenges (done), callsigns (done), audio/haptics polish | partly done |
| 6. QA, perf audit, leak checks, MORNING_REPORT.md | pending |
