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
  - 29 vehicles:

    | Branch | Count | Vehicles |
    | --- | --- | --- |
    | Ground | 12 | M1A2 SEPv3, Leopard 2A8, T-90M, K2, Challenger 3, Leclerc XLR, CV90/40, M2A4, Pantsir, Skyranger, Stryker M-SHORAD, M142 HIMARS |
    | Air | 10 | F-35A, F-22A, Su-57, Typhoon, F/A-18E (carrier), A-10C, B-21 Raider, MQ-9 Reaper, AH-64E, Ka-52 |
    | Naval | 7 | Arleigh Burke Flight III, Visby, Type 055, Skjold, CB90, Virginia SSN, Ford CVN |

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
| 2. New units (HIMARS, Challenger 3, Leclerc, Stryker M-SHORAD, F/A-18E, Ka-52, MQ-9, B-21, Virginia SSN, Ford CVN) | **done**: ten new vehicles with 24–95-part procedural models and full module layouts. New weapons: GMLRS/ATACMS with lofted arcs and a near-vertical terminal dive, AARGM-ER anti-radiation seeker (locks only radar emitters with line of sight), Mk 48 / Mk 54 / Yu-7 torpedoes (underwater run, keel-break flooding), Tomahawk, Vikhr, Igla, ESSM, JDAM. Team sensor picture lets artillery fire on anything a friendly unit spots. Submarine depth control (DIVE/SURF), sonar-only detection when deep, launch transients that give the boat away. Ford carrier with EMALS catapult launches, arrested landings on the angled deck, rearm/refuel and relaunch; carrier jets RTB when out of ordnance. Coaxial Ka-52 rotors, MQ-9 pusher prop. Seabeds now shelve into deep basins offshore on all three sea maps so submarines have room. New unit tests (models, torpedo kill, sub detection, ARM lock, HIMARS fire mission, catapult/trap) and E2E checks (catapult launch, submarine helm controls). |
| 3. Call-ins (FPV/Switchblade, 155 mm barrage, AWACS, laser airstrike, ECM, LWR auto-smoke) | **done**: Tactical Score earned from your own kills, penetrating hits and captures buys four call-ins from the command wheel. Switchblade 600 flown in a grainy first-person nose camera with telemetry (link, altitude, battery), FIRE detonates, roof/mast attacks penetrate. 155 mm Excalibur barrage placed by tapping a grid on the tactical map, with whistles before each splash; the enemy commander barrages spotted clusters too. AWACS sweep shows every contact for 30 s, stealth and submerged included. Laser airstrike: an A-10C (or F-35A when SAMs cover the target) flies a scripted run and drops a GBU-12 that homes only while you keep the target in sight; smoke or terrain breaks the laser. ECM pods on 12 aircraft/ships: deny radar range, break radar-missile tracks, show static and jam audio on the victim, but let anti-radiation missiles home on the jammer. Laser warning receiver with a direction chevron, voice and haptic, AI tanks pop smoke when lased, and the existing auto-smoke setting now actually works. Also fixed: on real phones, touches on the open battlefield never reached the stick or aim (the E2E had been injecting events straight into the HUD); taps and drags now use event timestamps so slow frames can't swallow them. |
| 4. Weather, persistent wrecks/destruction, cinematic kill cam, spectator free cam | pending |
| 5. Dynamic Conquest, career/medals (done), challenges (done), callsigns (done), audio/haptics polish | partly done |
| 6. QA, perf audit, leak checks, MORNING_REPORT.md | pending |
