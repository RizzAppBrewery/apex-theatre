---
name: war-thunder-ballistics-and-dm
description: Realistic armor penetration, ballistics and module/crew damage modeling for Apex Theater (simulation-grade combat in the style of hardcore vehicle combat games, with an original look). Use when touching src/sim/ballistics, src/sim/damage, shell/missile data, the X-ray hit cam or protection analysis.
---

# Ballistics and damage model

Apex Theater resolves every hit physically. Branding and art are original; only the realism level is borrowed from the genre.

## Where things live
- `src/data/weapons.ts`: `SHELLS` (pen in mm RHA at muzzle, `penLoss` per km, `drag`, explosive kg, dmg) and `WEAPONS` (gun/auto/missile/bomb/ciws). `shellPenAt(s, dist)` gives KE pen at range.
- `src/sim/ballistics/armor.ts`: `effectiveThickness(T, angle) = T / max(cos θ, 0.12)`, `penKind` (KE / CE / HE), `ricochetChance`, `resolvePenetration`, `hePen`.
- `src/sim/damage/layout.ts`: per-vehicle hull boxes and internal modules in **vehicle-local meters**. +Z forward, +Y up, **+X is the vehicle's left**. Origins: ground = hull bottom, air = centre of mass, naval = waterline.
- `src/sim/damage/DamageModel.ts`: `resolveImpact` → `ImpactReport` (localPoint, localDir, face, angle, effThickness, effPen, result, spall rays, damaged modules, killed, cause).
- `src/render/xray/XRay.ts` + `HitCam.ts`: 3D X-ray replay from an `ImpactReport`. `Showroom` reuses `XRayView` for Protection Analysis (armor shader colors plates by pen/eff ratio from the view direction).

## Rules that must stay true
1. External modules (barrel, tracks, APS, rotors, wings, radars) are tested before armor. KE continues at 75 % pen; CE/HE detonates on them (spaced armor).
2. Face normal includes `slope` for front (glacis) and side (skirts). Turret front of MBTs is ×1.1.
3. Ricochet: KE 0 % ≤60°, rising to 15 % at 72°, then sharply to 100 % at 80°. CE fails to fuse 68°→82°.
4. ERA: tiles on a 1.5 m grid per face, consumed on hit. CE loses 65–80 % (tandem only 10 %), KE 25 %.
5. Penetration spawns a spall cone (main fragment + 10–16 secondaries) raycast against internal modules. Ammo hit → detonation unless `blowout`, then the crew is spared.
6. Kill conditions live in `checkDeath`: crew below threshold, ammo/magazine detonation, engine fire burnout, structural HP for air/naval, flooding ≥ 1.0 for ships.
7. Every hit emits `report` on the world bus. The HUD, hit cam, missions and audio all listen to it. Never apply damage without a report.

## Adding a vehicle or round
- Give realistic `armor` values (KE/CE mm RHA-equivalent) per face, `slope` in degrees and `era` where fitted.
- Make sure `getLayout` places crew, ammo, engine and breech plausibly. Use the Hangar → X-RAY view to check the boxes sit inside the model.
- Add a unit test to `tests/armor.test.ts` or `tests/combat.test.ts` for any new rule.

## Verify
`npx vitest run tests/armor.test.ts tests/combat.test.ts`, then the Playwright E2E fire test (`node tests/e2e/e2e.cjs`).
