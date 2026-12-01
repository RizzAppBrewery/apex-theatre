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

## Battle density and air targeting (brief 3)
**Done.**
- **Density.** Battle-size presets Standard 32, Intense 44 (the Combined Arms default) and Massive 60 (High and Ultra; Low caps at 32 and Medium at 44), with 60–102 reserve vehicles per side. Ground and naval forces stage about 2.2 and 2.6 km apart near the contested sectors instead of across the map, sliding back to dry land or deep water where needed. Reinforcements arrive as squads (armoured platoon of 3, fighter or helicopter pair, two-ship surface group; carriers, submarines and bombers alone) at the friendly-held capture point nearest the front when no enemy is within 1.2 km, else at the forward staging area, else at the rear. Campaign missions scale their authored sizes up to 32–44.
- **Lower air war.** Fighters on CAP orbit 1,200–1,800 m above the surface, strike and attack aircraft ingress at about 900 m and pull out at 150 m, bombers run in at 1,600 m above the target, and every jet has a terrain guard that looks 3 and 6 s ahead and pulls up below 140 m of clearance. Helicopters spawn at 60 m.
- **Aim assist and gun lead.** Pure, unit-tested targeting module (`src/game/targeting.ts`). The touch assist pulls toward each target's ballistic intercept point, with a 7.5° cone for aircraft (4° zoomed) and 3.2°/1.2° for surface targets. It also holds while firing or while the sight is near a tracked aircraft, and lets go as soon as a drag moves away from the target. The gun lead pip pulses where the burst has to go, joined to the aircraft by a dashed line. The sight reads IN SOLUTION (green) or LEAD (amber) with the time of flight, and in solution the gun converges softly (within 4° of the sight) on the intercept including drop.
- **Locking.** A tap within 72 px (44 px with a mouse) picks a marker, and an aircraft beats a nearer ground marker. Aircraft can be locked out to 12 km. LOCK walks enemy aircraft: those inside 35° of the crosshair first, nearest the crosshair first, then the rest by range, then unlocks. The lock bracket closes in over 0.5 s and snaps shut with a chirp, a haptic and the "Locked" call. Gun-only vehicles can track aircraft. A new TRACK button (P key) for aircraft and SPAA turns on a padlock camera that eases toward the locked aircraft, or its lead point inside gun range.
- **HUD.** Enemy aircraft get a high-visibility diamond with type, range and closure rate. Edge arrows show the locked target plus the three nearest hostile aircraft or inbound missiles when they are off screen. A seeker ring shows the air-to-air missile's lock cone until the lock settles. Crowded marker labels now drop out instead of piling up.
- **Anti-air.** Proximity fuses are now 8–11 m on SPAA, naval and MBT airburst rounds. IR MANPADS cones are 45°, VSHORAD 50°.
- **Fixed.** Aimed at open sky, an anti-air gun stood on its end. The rangefinder's 5 km "no return" range made the gun computer elevate for 5 km of drag-heavy flight. On open sky the gun now follows the sight line.
- **Verified.**
  - 129 unit tests: density, staging separation, squad waves, jet altitude bands, lead point, assist cones, 72 px tap priority, LOCK order and cycle, solution test.
  - The draw-call audit now runs each preset at its largest size: worst 75 of 120 at 60 units.
  - The E2E adds a 44-unit Skyranger battle at 915×412. It checks 30+ units in play, a real-tap LOCK on a crossing jet with the tone settling, aircraft markers and gun solution, a tap 50 px off the marker still locking, the TRACK toggle, IN SOLUTION on the lead pip, and hits on the jet.

## Beta build: spawn protection and unlock-all
- **Spawn protection.** Measured: a freshly spawned or swapped-in jet drew enemy missiles within 1–8 s. Now, for 6 s after spawning or swapping (`SPAWN_SHIELD_S`), the enemy AI will not launch missiles at that vehicle and ranks it far down its target list. Missiles already homing on it lose their track. The HUD shows a SPAWN PROTECTION countdown, and the protection ends as soon as the player fires. The AI no longer prefers the player over other targets.
- **Beta unlock.** `src/game/beta.ts` (`BETA_UNLOCK_ALL = true`): every vehicle is added to the save and every campaign mission is open. The menu reads "MODERN ARMS · BETA". Set it to false for a release build.
- **TRACK camera feed-forward.** The padlock aims ahead by the target's motion over its easing time, so a crossing jet stays on the lead circle (0.1–0.3° error, down from 0.7°).
- **Verified.** 130 unit tests, including the new check that a SAM holds fire on a shielded jet until protection ends (without protection it fires at 2 s). All 92 E2E checks pass.

## Forgiving difficulty (beta feedback: "still spawn killed by missiles")
- **Measured** (`scripts`-style 60 s simulation after a fresh spawn, 4 seeds, 44 units): on the old default a jet drew about 5 enemy missiles a minute and 3 of 4 died; tanks and ships were rarely threatened.
- **Player assist by enemy skill** (`src/game/difficulty.ts`). Recruit is now the default for battles and campaign missions:

  | Level | Spawn protection | Missile gap | Missiles at once | Damage taken | Flare effect |
  |---|---|---|---|---|---|
  | Recruit | 15 s | 18 s | 1 | ×0.45 | ×2.2 |
  | Veteran | 10 s | 9 s | 1 | ×0.7 | ×1.6 |
  | Ace | 6 s | none | 2 | ×1 | ×1 |

  - The missile gap is enforced in the AI fire decision (`Unit.launchGate`, `Unit.maxInbound`).
  - Damage taken scales every hit, blast and torpedo (`Unit.toughness`).
  - Flare, chaff and decoy chances are multiplied, capped at 95 % (`Unit.cmMul`).
  - Swapping out of a vehicle returns it to normal AI values.
- **Auto countermeasures** (Settings, on by default): flares, chaff or a decoy go out when a missile homing on you is about 3 s away.
- **Aim fix.** The hands-off aim magnetism now holds only on the aircraft you locked, and not within 1 s of a drag. Before, a helicopter near the crosshair pulled the sight back after every swipe.
- **Re-measured on Recruit.** A jet holding a straight course into enemy airspace survived the first minute in 3 of 4 runs; the one loss was at 56 s, after one hit from 2.5 enemy missiles a minute. Tanks and ships had no losses.
- **Verified.**
  - 133 unit tests: difficulty table, toughness scaling, SAM respects the launch gap and spawn protection.
  - All 92 E2E checks pass.
  - E2E robustness: the anti-air hit check fires two magazines, and the AWACS check counts living enemies.
