import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { VehicleDef } from '../../data/vehicles';
import { CAMOS, type CamoScheme } from './kit';
import { buildGround, type Articulated } from './ground';
import { buildAir, type AirArticulated } from './air';
import { buildNaval } from './naval';

export interface ModelAsset extends AirArticulated {
  /** whole vehicle merged in rest pose: used for LOD instancing and X-ray ghost */
  merged: THREE.BufferGeometry;
  camo: CamoScheme;
}

const cache = new Map<string, ModelAsset>();

export function getModel(def: VehicleDef, camoIdx: number): ModelAsset {
  const key = `${def.id}:${camoIdx}`;
  const c = cache.get(key);
  if (c) return c;
  const camo = CAMOS[camoIdx % CAMOS.length];
  const a: Articulated & Partial<AirArticulated> =
    def.branch === 'ground' ? buildGround(def, camo) : def.branch === 'air' ? buildAir(def, camo) : buildNaval(def, camo);
  const parts: THREE.BufferGeometry[] = [a.hull];
  const tm = new THREE.Matrix4().makeTranslation(a.turretPivot.x, a.turretPivot.y, a.turretPivot.z);
  if (a.turret) parts.push(a.turret.clone().applyMatrix4(tm));
  if (a.gun) parts.push(a.gun.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(a.gunPivot.x, a.gunPivot.y, a.gunPivot.z).premultiply(tm)));
  if (a.radar && a.radarPivot) {
    const rm = new THREE.Matrix4().makeTranslation(a.radarPivot.x, a.radarPivot.y, a.radarPivot.z);
    if (def.branch === 'ground') rm.premultiply(tm);
    parts.push(a.radar.clone().applyMatrix4(rm));
  }
  if (a.ciws && a.ciwsPivot) parts.push(a.ciws.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(a.ciwsPivot.x, a.ciwsPivot.y, a.ciwsPivot.z)));
  if (a.rotor && a.rotorPivot) parts.push(a.rotor.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(a.rotorPivot.x, a.rotorPivot.y, a.rotorPivot.z)));
  if (a.tailRotor && a.tailRotorPivot) parts.push(a.tailRotor.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(a.tailRotorPivot.x, a.tailRotorPivot.y, a.tailRotorPivot.z)));
  if (a.rotor2 && a.rotor2Pivot) parts.push(a.rotor2.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(a.rotor2Pivot.x, a.rotor2Pivot.y, a.rotor2Pivot.z)));
  if (a.prop && a.propPivot) parts.push(a.prop.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(a.propPivot.x, a.propPivot.y, a.propPivot.z)));
  if (a.stab && a.stabPivot) parts.push(a.stab.clone().applyMatrix4(new THREE.Matrix4().makeTranslation(a.stabPivot.x, a.stabPivot.y, a.stabPivot.z)));
  if (a.canopy && a.canopy.getAttribute('position')) parts.push(a.canopy.clone());
  const merged = mergeGeometries(parts.filter((p) => p.getAttribute('position')), false)!;
  merged.computeBoundingSphere();
  const asset: ModelAsset = { ...(a as AirArticulated), merged, camo };
  cache.set(key, asset);
  return asset;
}

export { CAMOS };
export { BRANCH_CAMOS } from './kit';
