---
name: procedural-modern-vehicles-3d
description: Building Apex Theater's procedural PBR vehicle models (tanks, IFVs, SPAA, jets, helicopters, warships) with articulated turrets, guns, rotors and radars, camo and thermal heat channels. Use when adding or editing anything in src/render/models or UnitViews.
---

# Procedural vehicles

All vehicles are generated in code, with no external model files. Each one must have **≥ 15 parts** and articulated nodes, and must read as the real vehicle at 50 m.

## Kit (src/render/models/kit.ts)
- `Kit.add(geo, paint, heat, pos?, rot?, scale?)` bakes vertex color and a `heat` attribute (0 to 1, used by FLIR) into the geometry. `build()` merges everything into one BufferGeometry, so one draw call per articulated node.
- Paint values: a number (hex), `'camo'`/`'camo2'` (procedural per-vertex camo from `CAMOS`), `'dark'`, `'metal'`, `'rubber'`, `'glass'`, `'keep'`, or a function `(x,y,z,camoAt) => Color`.
- Shape helpers: `box`, `cyl(r0,r1,len,seg,axis)`, `sphere`, `cone`, `profileX` (side profile extruded across), `profileY` (plan view extruded up), `lathe` (fuselages, missiles), `loftHull` (ship hulls from sections), `boxGrid` (VLS, ERA bricks).

## Articulation contract (`Articulated` in ground.ts)
- `hull` plus optional `turret`/`gun` geometries with `turretPivot`/`gunPivot`.
- Optional `rotor`, `tailRotor`, `radar`, `ciws` and `stab` nodes, each with its own pivot.
- Optional `flames` (nozzle positions) with `flameRadius`.
- Optional `canopy` (glass material).
- `partCount`.
- `getModel(def, camo)` caches by id:camo and also builds `merged` (rest pose). The merged mesh feeds LOD instancing (> 750 m), the hangar showroom and the X-ray ghost.

## Heat
Engine decks, exhausts and nozzles get heat 0.8 to 1.0. Barrels get 0.5 (they heat further when firing in the shader). Tracks and wheels get 0.4. Everything else stays at 0.1 to 0.2. Wrecks switch to the char material.

## Checklist for a new vehicle
1. Add the `VehicleDef` (data/vehicles.ts) with `dims` [w,h,l] that match the model.
2. Add a builder branch keyed on `def.id` or `cls`.
3. Run `node scripts/preview-models.cjs` against the dev server and look at the screenshots in test-results/.
4. Check the hangar X-RAY view: the damage-layout boxes must sit inside the hull.
5. Keep the draw-call budget: fewer than 120 total in battle. Merge static parts and articulate only what moves.
