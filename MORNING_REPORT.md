# Morning report: overnight expansion

Everything from the overnight brief (Part B, Phases 1–6) is built, tested and pushed to `main`. Each phase is its own commit.

## Getting it on your phone

- **APK:** open the repo's **Actions** tab, then the latest green **Build Android APK** run. Download `apex-theater-modern-arms-debug.apk` from the bottom of the page and install it. Every push builds a new one, and every run so far has passed.
- **Web version:** https://rizzappbrewery.github.io/apex-theatre/
  - This only goes live after you switch Pages on once: repo **Settings → Pages → Source: GitHub Actions**.
  - Until you do, the "Deploy to GitHub Pages" run fails at its first step. GitHub doesn't let the workflow switch Pages on for you.
  - After you switch it on, re-run the latest deploy (or push anything) and the site appears.

## What was built

| Phase | Highlights |
|---|---|
| 1. Controls and UI | Every touch target is at least 52 px. The ticket strip is re-centred. A 12-step **Boot Camp** watches what you actually do and pays 1,500 CR once. |
| 2. New units | Ten new vehicles: HIMARS, Challenger 3, Leclerc, Stryker M-SHORAD, F/A-18E, Ka-52, MQ-9, B-21, Virginia SSN and the Ford carrier (29 in total). Also new: GMLRS/ATACMS, torpedoes that break keels, submarines that dive and are found by sonar, and carrier catapult launches and wire traps. |
| 3. Call-ins | Tactical Score buys four call-ins: a Switchblade drone flown from its nose camera, a 155 mm barrage placed on the map, an AWACS sweep, and a laser-guided airstrike. Also ECM jammers and a laser warning receiver with auto-smoke. **Real-phone touch fix:** touches on the open battlefield were not reaching the stick or aim on actual phones. They do now. |
| 4. Battlefield | Live weather fronts (squall, sandstorm, blizzard) that cut sight, thermal and seeker range. Knocked-out tanks stay as hard cover. Sunk ships leave burning oil slicks. Each side has a radar site and a fuel depot you can destroy. A slow-motion kill cam, and a **Spectate** mode with five cameras. |
| 5. Conquest and polish | **Dynamic Conquest:** a six-sector theatre map with perks, enemy counter-attacks and a campaign that saves and resumes. AI callsigns appear in the kill feed. Your **hull number is painted on your vehicles**. There are 30 medals and 13 daily challenges. Each vehicle class has its own engine sound (electric sub, carrier, waterjet, drone, FPV), nearby AI engines are heard in stereo, jets make sonic booms, and new voice callouts come with haptics: pull up, torpedo, flooding, radar lock, Winchester and others. |
| 6. QA | Wider unit tests, three phone sizes in the end-to-end suite, a leak fix and a performance audit (details below). |

## What was fixed

- **In-battle Pause and "vehicle lost" menus ignored taps on phones.** After the Phase 3 touch fix, taps on these menus went through to the battlefield underneath. That meant you couldn't Resume, Quit, Edit HUD or pick your next vehicle by touch. Both menus take taps again, and the new HUD-editor test taps the real button.
- The HUD editor's SIZE, RESET and DONE bar now sits at the top. At the bottom it covered the FIX and SMOKE buttons, so you couldn't move them.
- **GPU leak between battles.** Every battle left a texture and some GPU buffers behind (the sky reflection map and the instanced meshes). After about 20 battles in one session this would have used up phone memory. The battle teardown now releases them. Six battles in a row now stay flat: 5 textures and the same heap after every battle.
- A stats line that did nothing (fleet intercepts) was removed and replaced by a real "Fleet intercept" callout.
- On the conquest map, report lines and the Attack button no longer run off the bottom of short screens.
- An end-to-end touch-aim check that sometimes failed now drags far enough to measure reliably.

## How it was verified

All results below come from the final build.

- **TypeScript:** `npx tsc --noEmit` reports 0 errors.
- **Unit tests:** 117 pass across 12 files. New tests cover:
  - the non-linear aim curve
  - multi-touch (stick and aim at once, floating stick, taps, buttons not stealing touches)
  - cross-domain damage on all 29 vehicles from the domains that threaten them
  - Dynamic Conquest rules and save persistence
  - callsigns, medals and challenges

  Earlier suites still cover submarine sonar and torpedoes, FPV, HIMARS arcs, ECM, weather, wrecks and installations.
- **End-to-end:** 84 checks pass (Playwright, real touches through Chrome's touch protocol), at 915×412, 844×390 and 1080×480. They cover:
  - menu and battle rendering
  - stick and aim touches
  - every HUD branch, including the submarine
  - hot-swap, boot camp, range and X-ray
  - call-ins, weather, the depot chain, the kill cam and spectator mode
  - the full conquest flow (attack, capture, debrief, map, reload)
  - callsigns and hull-number paint
  - the hangar and HUD editor (drag and save) at all three sizes
  - zero console or WebGL errors
- **Draw calls** (`scripts/drawcall-audit.cjs`): 32-unit combined-arms battle in a squall, at all four quality presets and five camera setups. The worst case is **79 draw calls** (High/Ultra with thermal on), against the 120 budget. Low and Medium stay at 70 or below.
- **Leaks** (`scripts/leak-check.cjs`): six battles back to back across all four theatres. Textures, DOM and heap stay flat; geometry settles once each vehicle model has been cached.
- **Build and CI:** `npm run build` passes. Both workflow files parse and run on every push. The APK build is green. Pages is waiting on the one setting above.

## Worth knowing

- These numbers come from a software-rendered GPU in CI, not a phone. Draw calls and memory carry over to a phone; frame rate does not. Check the FPS counter on your phone (Settings → show FPS).
- The narrator voice is your phone's built-in text-to-speech, so it sounds different on different phones.
