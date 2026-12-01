# Apex Theater: Modern Arms

An original, single-player, offline-capable modern combined-arms combat game for Android phones. Tanks, IFVs, SPAA, jets, helicopters and warships fight in **one shared battlespace**.

The stack is TypeScript (strict), Vite, Three.js and Capacitor 7. The game ships as a GitHub Pages PWA and as a debug APK built by GitHub Actions.

## Owner constraints
- **The owner is phone-only, with no PC.** Every build, APK and deploy must come out of GitHub Actions. Explain results in plain language and link to the Actions run or the Pages URL.
- **Original game.** Its own name, UI, art and audio. Real-world vehicle and weapon names are fine. Never copy another game's branding, UI layout, icons or art.
- **Quality bar** (docs/briefs/02-overnight-expansion.md):
  - No stubs, TODOs, half-wired buttons or `|| true` silent failures.
  - Every system wired end to end.
  - 60 FPS target, fewer than 120 draw calls, 32–44 units by default and 60 on Massive (High/Ultra). Brief 3 (docs/briefs/03-battle-density-air-targeting.md) sets the density and air-targeting rules.

## Commands
| Task | Command |
|---|---|
| Dev server | `npm run dev` (http://localhost:5173) |
| Typecheck | `npx tsc --noEmit` |
| Unit tests | `npx vitest run` |
| Production build | `npm run build` (set `BASE_PATH=/apex-theatre/` for Pages) |
| E2E (Playwright + SwiftShader) | `node tests/e2e/e2e.cjs`, with the dev server running or `BASE=` pointing at a preview |
| Draw-call audit (32/44/60 units by preset) | `node scripts/drawcall-audit.cjs` with `BASE=` pointing at a preview |
| Leak check (six battles back to back) | `node scripts/leak-check.cjs` with `BASE=` pointing at a preview |
| Model screenshots | `node scripts/preview-models.cjs` |
| Ad-hoc screenshots | `STEPS="click:Combined Arms Ops\|click:Deploy\|wait:6000\|shot:x" node scripts/shot.cjs` |
| Icons and splash | `node scripts/make-icons.cjs` |
| Android sync | `npm run build && npx cap sync android` (CI does this) |

Playwright is preinstalled globally. Use `require('playwright')` from `.cjs` files and never run `playwright install`. Use the Chromium args `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`.

## Architecture
```
src/core/      math, EventBus, ObjectPool, FixedLoop (60 Hz sim + interpolated render), SaveSystem
src/data/      weapons (shells, missiles), vehicles (29 defs), maps (4 theaters)
src/sim/       world (World, Unit, Terrain, SpatialGrid), ballistics, damage, vehicles/{ground,air,naval}, ai (AI, BattleDirector), missions
src/render/    engine (Renderer/GfxCore, BattleScene, CameraRig, TerrainView, Ocean, UnitViews, Atmosphere, Showroom), models (procedural Kit), shaders (thermal/FLIR), vfx, xray (X-ray hit cam)
src/input/     Input (touch with pointerId isolation, keyboard, mouse, gamepad, gyro)
src/audio/     procedural Web Audio engine (singleton `audio`)
src/ui/        styles.css, dom helpers, hud/Hud.ts (canvas + DOM controls), screens.ts (menus, hangar, campaign, settings, career, debrief)
src/game/      App (shell, screen router, battle lifecycle), Game (one battle), targeting (pure lead/assist/lock maths), scale (battle-size presets), progression, types
```

- **Sim/render split.** `src/sim` has no DOM or WebGL. Unit tests run it headless in Node. Rendering reads `prevPos`/`pos` and interpolates.
- **Coordinates.**
  - Y is up, in meters, with sea level at y=0.
  - Heading θ gives forward `(sinθ, 0, cosθ)`.
  - Vehicle-local +Z is forward and **+X is the vehicle's left**. `heading -= steer`, so positive steer turns right.
- **World bus events** drive the HUD, audio, missions and effects: shot, impact, explosion, missileLaunch, intercept, kill, report, radio, countermeasure, smoke, aps, capture.
- **Game automation hooks** for E2E: `window.__apex.game.aimAt(pos)` and `.advance(seconds)`.

## Conventions
- Keep hot loops allocation-free (module-level scratch vectors, ObjectPool).
- Every new player-facing feature needs a HUD affordance, a save field if it persists, and an E2E or unit check.
- After each phase: run `tsc`, `vitest`, `npm run build` and the E2E suite, look at the screenshots, update PROGRESS.md, commit and push.
- Commit trailers come from the session instructions. Never put model identifiers in commits or code.

## Project skills (.claude/skills)
- `war-thunder-ballistics-and-dm`: armor, penetration, damage model, X-ray.
- `modern-combined-arms-controls`: input, HUD and hot-swap.
- `procedural-modern-vehicles-3d`: Kit and articulated models.
- `android-capacitor-ci`: APK and Pages pipelines.
