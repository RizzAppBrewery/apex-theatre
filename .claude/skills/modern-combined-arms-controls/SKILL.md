---
name: modern-combined-arms-controls
description: Touch, keyboard, gamepad and gyro controls plus HUD layout for Apex Theater's tanks, jets, helicopters and ships, including hot-swap. Use when changing src/input, src/ui/hud, the camera rig or player control mapping in src/game/Game.ts.
---

# Combined-arms controls

## Input pipeline
`Input` (src/input/Input.ts) → `Game.applyInput` (src/game/Game.ts) → `Unit.controls` → vehicle step functions in `src/sim/vehicles/*`.

- **Pointer isolation**: every touch is owned by exactly one consumer, keyed by `pointerId`: floating left stick (x < 42 % width), right-side aim drag, DOM buttons (`bindButton`, pointer capture), or sliders. Never read `touches[0]`.
- **Aim curve**: `aimCurve(px, speed, sens)` is non-linear. Slow drags are 1:1 for sniping, fast swipes accelerate. Zoom scales sensitivity (`CameraRig.addAim`).
- **Aim assist (touch only)**: friction (×0.6) plus gentle magnetism when the crosshair is within 3.2° (1.2° zoomed) of a visible enemy.
- **Gyro**: fine aim only while zoomed (`input.gyroActive`).
- **Tap-to-lock**: taps on HUD markers call `Game.toggleLock(target)`.
- **LOCK button**: tries every guided weapon in priority order and locks what any of them can engage.

## Per-branch mapping
| Branch | Left stick | Right drag | Extra |
|---|---|---|---|
| Ground | throttle / steer, swipe up = cruise lock | turret aim (FCS auto-ranges to the crosshair) | ZOOM 4×/10× gunner sight, SMOKE, FIX, AMMO, IR |
| Jet (instructor) | Y trims throttle, X nudges heading | camera; the aircraft flies toward it | throttle slider with A/B detent, CM, LOCK |
| Jet (ace) | pitch / roll | free look | same |
| Heli | forward / strafe | heading + chin gun | ▲ ▼ collective |
| Naval | flick Y steps the telegraph, X = rudder | gun director | telegraph slider (FULL ASTERN…FLANK), DECOY |

## HUD rules
- Buttons ≥ 46 px (main ones 58 px, FIRE 84 px), scaled by `--hud-scale`. Menu buttons ≥ 52 px.
- Default positions are in `BUTTONS` (src/ui/hud/Hud.ts), anchored bottom-right or bottom-left. User overrides live in `save.hud[branchKey][id]` via the in-battle layout editor (Pause → EDIT HUD).
- With a left slider, the canvas text column shifts to x=140.
- No control may overlap another at 915×412, 844×390 or 1080×480. `tests/e2e/e2e.cjs` enforces this.

## Hot-swap
`Game.group` holds one unit per domain. `takeControl(u)` hands the previous unit to the AI (`playerControlled=false`, `ai=null`) and resets the camera, sensor, telegraph/throttle and HUD.
