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
| 4. Weather, persistent wrecks/destruction, cinematic kill cam, spectator free cam | **done**: live weather fronts (clear, tropical squall, sandstorm, blizzard, picked per theatre) roll in every few minutes and blend over 40 s, or can be pinned on the setup screen. They cut optical and thermal sight range and IR seeker range, raise the wind and roughen the sea (ship motion follows), and the renderer draws wind-driven rain, sand or snow (two draw calls, all in the vertex shader), darker fog and sky, lightning flashes, with rain, gusting wind and rolling thunder audio and a VIS/WIND/IR readout on the HUD. Knocked-out armour stays on the field as hard cover (newest 24): hulks stop shells and missiles, block sight lines and movement, and AI tanks and IFVs take up firing positions behind them. Sunk ships leave a spreading, burning oil slick drawn in the ocean shader. Each side has a coastal radar site (spots aircraft and ships out to 24 km, ground units to 6 km, from the mast top) and a three-tank fuel depot; tanks burn and then detonate, and the fireball chains through the farm. Losing them costs tickets, and a side with no depot bleeds a ticket every 20 s; AI guns and the enemy artillery commander go after them, the player is paid for them. A slow-motion letterboxed kill cam plays on flagship or > 2 km kills (FIRE skips; tied to the Cinematic setting). New Spectate mode: AI vs AI with track, cockpit, missile (rides the missile, holds on the impact), deck/bridge and free-fly cameras, an auto director, unit browsing and quarter-speed slow motion. Missiles and bombs now have visible bodies (one instanced draw). New unit tests (weather fronts and effects, wrecks blocking LOS and rounds, wreck cap, depot chain reaction and ticket drain, radar spotting) and E2E checks (squall, depot chain, wreck, kill cam and skip, spectator cameras/browse/slow-mo/layout). |
| 5. Dynamic Conquest, career/medals, challenges, callsigns and hull numbers, audio/haptics polish | **done**: Dynamic Conquest is a six-sector theatre (Kestrel FOB, Strait Littoral, Granite Fjords, Harbor Metropolis, Al-Saqr Airbase, Red Command) on a strategic map, fought one battle at a time. Each sector gives whoever holds it a perk in battle (+150 Tactical Score, AWACS opening sweep, +4 reserve vehicles, −40 % barrage or airstrike/FPV cooldown, +25 % reserve). You attack enemy sectors next to yours; after every battle the enemy may counter-attack one of yours (likelier when it is strong or you just took ground), which must be defended next. The defender starts dug in on half the capture points, attackers get a bigger reserve, enemy skill rises with its war strength and the turn count. Take Red Command to win (+5,000 CR and the Theater Liberated medal), lose Kestrel FOB and it is over; the campaign saves after every battle and resumes after a reload. Every AI unit now has a callsign (fighter pairs like HAWK 1-2, platoons like BRAVO 2-1, ship pennants like DDG-64) used on markers and in the kill feed; your callsign and hull number from Settings are painted on your strike group's vehicles (ray-cast onto the real hull surface: tank skirts, ship bows, aircraft fins) and ships carry their pennants. Six new medals (30 total: installations, call-in kills, storm victories, conquest breakthrough and counter-attack defence) and three new daily challenges, with career records for each. Engine sound per drive class: electric submarine with cavitation at speed, carrier steam turbines, waterjet assault craft, turboprop drone, FPV prop whine, plus the three nearest AI vehicles in stereo. New voice callouts with haptics: pull up, torpedo in the water, Winchester, heavy damage, fleet intercept, airstrike hits, reinforcements low, enemy breaking, weather fronts, conquest briefings. Removed a no-op stats line. New unit tests (conquest rules, perks and reserves, counter-attacks, save validation, callsigns, new medals and career records) and E2E checks (full conquest attack, capture, debrief, map and reload; callsigns, hull number paint, kill feed names, Winchester). |
| 6. QA, perf audit, leak checks, MORNING_REPORT.md | **done**: unit tests now 117 (non-linear aim curve, multi-touch isolation, floating stick, tap timing, cross-domain damage on all 29 vehicles); E2E adds the conquest map, career, hangar and HUD editor (real touch drag, saved) at 915×412, 844×390 and 1080×480. Draw-call audit script (32 units, all presets, five cameras): worst 79 of the 120 budget. Leak-check script (six battles back to back) found and fixed a GPU leak: the sky reflection map's source mesh and every battle's instanced-mesh buffers and textures were never freed; now flat. Fixed the in-battle Pause and respawn menus being transparent to touch since the Phase 3 touch change (taps fell through to the battlefield); the HUD-editor E2E now taps the real menu button. Added radar-lock and flooding callouts and sonic booms (cockpit and fly-by). Workflows validated; the APK build is green; Pages needs the one-time Settings switch. MORNING_REPORT.md written. |
