import * as THREE from 'three';
import type { Unit } from '../../sim/world/Unit';
import type { World } from '../../sim/world/World';
import { getModel, type ModelAsset } from '../models';
import { makeMarking } from './Markings';

export interface UnitView {
  unit: Unit;
  asset: ModelAsset;
  root: THREE.Group;
  hull: THREE.Mesh;
  /** painted hull / tail number */
  marking?: THREE.Mesh;
  /** the number the marking shows ('' = none tried yet) */
  markText?: string;
  turret?: THREE.Group;
  gun?: THREE.Group;
  rotor?: THREE.Group;
  tail?: THREE.Group;
  rotor2?: THREE.Group;
  prop?: THREE.Group;
  radar?: THREE.Group;
  ciws?: THREE.Group;
  stab?: THREE.Group;
  flames: THREE.Mesh[];
  meshes: THREE.Mesh[];
  wreck: boolean;
}

export const NEAR_DIST = 750;

/** Visual representation of all units: articulated near models + per-type InstancedMesh LOD for the rest. */
export class UnitViews {
  readonly group = new THREE.Group();
  private views = new Map<number, UnitView>();
  private inst = new Map<string, THREE.InstancedMesh>();
  private instCount = new Map<string, number>();
  private flameGeo: THREE.ConeGeometry;
  readonly flameMat: THREE.ShaderMaterial;
  private _m = new THREE.Matrix4();
  private _p = new THREE.Vector3();
  private _q = new THREE.Quaternion();
  private _s = new THREE.Vector3(1, 1, 1);
  private _c = new THREE.Color();
  thermal = false;
  drawnNear = 0;
  /** unit hidden from view (player's own vehicle while looking through the gunner sight) */
  hideId = -1;

  constructor(readonly vehicleMat: THREE.MeshStandardMaterial, readonly glassMat: THREE.MeshStandardMaterial, readonly charMat: THREE.MeshStandardMaterial,
    readonly thermalMat: THREE.ShaderMaterial, readonly shadows: boolean) {
    this.flameGeo = new THREE.ConeGeometry(1, 1, 12, 1, true);
    this.flameGeo.rotateX(-Math.PI / 2);
    this.flameGeo.translate(0, 0, -0.5);
    this.flameMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uAB: { value: 0 }, uThermal: { value: 0 } },
      vertexShader: `varying float vT; void main(){ vT = -position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uAB, uThermal; varying float vT;
        void main(){ vec3 core = mix(vec3(0.6,0.75,1.0), vec3(1.0,0.55,0.2), vT); float a = (1.0 - vT) * (0.35 + uAB * 0.65);
          if (uThermal > 0.5) core = vec3(1.0); gl_FragColor = vec4(core * 1.6, a); }`,
    });
  }

  private matFor() { return this.thermal ? this.thermalMat : this.vehicleMat; }

  private makeView(u: Unit): UnitView {
    const asset = getModel(u.def, u.camo);
    const root = new THREE.Group();
    const meshes: THREE.Mesh[] = [];
    const mk = (g: THREE.BufferGeometry | undefined, parent: THREE.Object3D, pivot?: THREE.Vector3) => {
      const grp = new THREE.Group();
      if (pivot) grp.position.copy(pivot);
      parent.add(grp);
      if (g && g.getAttribute('position')) {
        const m = new THREE.Mesh(g, this.matFor());
        m.castShadow = this.shadows;
        m.receiveShadow = this.shadows;
        grp.add(m);
        meshes.push(m);
      }
      return grp;
    };
    const hullG = new THREE.Mesh(asset.hull, this.matFor());
    hullG.castShadow = hullG.receiveShadow = this.shadows;
    root.add(hullG);
    meshes.push(hullG);
    const v: UnitView = { unit: u, asset, root, hull: hullG, flames: [], meshes, wreck: false };
    if (asset.turret || asset.gun) {
      if (u.domain === 'air') {
        v.gun = mk(asset.gun, root, asset.turretPivot); // heli chin gun
      } else {
        v.turret = mk(asset.turret, root, asset.turretPivot);
        v.gun = mk(asset.gun, v.turret, asset.gunPivot);
      }
    }
    if (asset.rotor) v.rotor = mk(asset.rotor, root, asset.rotorPivot);
    if (asset.tailRotor) v.tail = mk(asset.tailRotor, root, asset.tailRotorPivot);
    if (asset.rotor2) v.rotor2 = mk(asset.rotor2, root, asset.rotor2Pivot);
    if (asset.prop) v.prop = mk(asset.prop, root, asset.propPivot);
    if (asset.radar) v.radar = mk(asset.radar, u.domain === 'ground' && v.turret ? v.turret : root, u.domain === 'ground' ? asset.radarPivot!.clone().sub(asset.turretPivot) : asset.radarPivot);
    if (asset.ciws) v.ciws = mk(asset.ciws, root, asset.ciwsPivot);
    if (asset.stab) v.stab = mk(asset.stab, root, asset.stabPivot);
    if (asset.canopy && asset.canopy.getAttribute('position')) {
      const c = new THREE.Mesh(asset.canopy, this.thermal ? this.thermalMat : this.glassMat);
      root.add(c);
      meshes.push(c);
      c.userData.glass = true;
    }
    for (const f of asset.flames ?? []) {
      const m = new THREE.Mesh(this.flameGeo, this.flameMat);
      m.position.copy(f);
      const r = asset.flameRadius ?? 0.45;
      m.scale.set(r, r, 4);
      root.add(m);
      v.flames.push(m);
    }
    this.group.add(root);
    this.views.set(u.id, v);
    return v;
  }

  private paint(v: UnitView, text: string) {
    v.markText = text;
    if (v.marking) { v.root.remove(v.marking); v.marking.geometry.dispose(); v.marking = undefined; }
    const m = makeMarking(v.unit.def, v.asset.hull, text);
    if (!m) return;
    m.visible = !this.thermal;
    v.root.add(m);
    v.marking = m;
  }

  setThermal(on: boolean) {
    this.thermal = on;
    for (const v of this.views.values()) for (const m of v.meshes) m.material = on ? this.thermalMat : m.userData.glass ? this.glassMat : v.wreck ? this.charMat : this.vehicleMat;
    for (const im of this.inst.values()) im.material = on ? this.thermalMat : this.vehicleMat;
    for (const v of this.views.values()) if (v.marking) v.marking.visible = !on && !v.wreck;
    this.flameMat.uniforms.uThermal.value = on ? 1 : 0;
  }

  private instFor(def: Unit['def'], camo: number) {
    const key = `${def.id}:${camo}`;
    let im = this.inst.get(key);
    if (!im) {
      const asset = getModel(def, camo);
      im = new THREE.InstancedMesh(asset.merged, this.matFor(), 64);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, this._c.setRGB(1, 1, 1));
      im.frustumCulled = false;
      im.count = 0;
      this.inst.set(key, im);
      this.group.add(im);
    }
    return im;
  }

  get(u: Unit) { return this.views.get(u.id); }

  /** Add one LOD instance at the scratch pose (_p, _q), tinted k (1 = clean, ~0.16 = burnt out). */
  private pushInstance(def: Unit['def'], camo: number, k: number) {
    const im = this.instFor(def, camo);
    const key = `${def.id}:${camo}`;
    const i = this.instCount.get(key) ?? 0;
    if (i >= 64) return;
    this._m.compose(this._p, this._q, this._s);
    im.setMatrixAt(i, this._m);
    im.setColorAt(i, this._c.setRGB(k, k, k));
    this.instCount.set(key, i + 1);
  }

  sync(world: World, alpha: number, cam: THREE.Vector3, player: Unit | null) {
    for (const k of this.inst.keys()) this.instCount.set(k, 0);
    const alive = new Set<number>();
    this.drawnNear = 0;
    for (const u of world.units) {
      alive.add(u.id);
      this._p.lerpVectors(u.prevPos, u.pos, alpha);
      this._q.slerpQuaternions(u.prevQuat, u.quat, alpha);
      const sinkY = u.domain === 'ground' && !u.alive ? -Math.min(0.3, (world.time - u.deathTime) * 0.02) : 0;
      this._p.y += sinkY;
      const d = this._p.distanceTo(cam);
      const near = d < NEAR_DIST || u === player || (u.domain === 'naval' && d < 2200);
      let v = this.views.get(u.id);
      if (near) {
        if (!v) v = this.makeView(u);
        v.root.visible = u.id !== this.hideId;
        // painted number: the player's own, and pennants on ships big enough to read them (added on hot-swap too)
        if (u.hull && v.markText !== u.hull && !v.wreck && (u.isPlayer || (u.domain === 'naval' && u.def.dims[2] >= 40))) this.paint(v, u.hull);
        v.root.position.copy(this._p);
        v.root.quaternion.copy(this._q);
        const ty = u.prevTurretYaw + (u.turretYaw - u.prevTurretYaw) * alpha;
        const gp = u.prevGunPitch + (u.gunPitch - u.prevGunPitch) * alpha;
        if (v.turret) v.turret.rotation.y = ty;
        if (v.gun) {
          if (u.domain === 'air') { v.gun.rotation.set(-gp, ty, 0, 'YXZ'); }
          else v.gun.rotation.x = -gp;
          // recoil
          v.gun.position.z = (u.domain === 'air' ? v.asset.turretPivot.z : v.asset.gunPivot.z) - (u.muzzleFlash > 0 && u.domain === 'ground' ? 0.35 : 0);
        }
        if (v.rotor) v.rotor.rotation.y = u.rotorSpin;
        if (v.tail) v.tail.rotation.x = u.rotorSpin * 2.2;
        if (v.rotor2) v.rotor2.rotation.y = -u.rotorSpin;
        if (v.prop) v.prop.rotation.z = u.rotorSpin;
        if (v.radar) v.radar.rotation.y = world.time * (u.domain === 'naval' ? 1.2 : 2.4);
        if (v.ciws) v.ciws.rotation.y = Math.sin(world.time * 0.3 + u.id) * 1.2;
        if (v.stab) v.stab.rotation.x = -(u.gLoad - 1) * 0.02;
        const ab = u.controls.afterburner && u.alive;
        for (const f of v.flames) {
          f.visible = u.alive && u.domain === 'air';
          const len = (ab ? 7 : 2.2 + u.throttle * 1.5) * (0.9 + Math.random() * 0.2);
          f.scale.z = len;
        }
        this.flameMat.uniforms.uAB.value = 1;
        if (!u.alive && !v.wreck) {
          v.wreck = true;
          if (v.marking) v.marking.visible = false;
          if (!this.thermal) for (const m of v.meshes) m.material = this.charMat;
          if (v.turret && u.domain === 'ground' && (u as any).deathCause === 'Ammunition detonation') {
            // turret toss
            v.turret.position.y += 1.2;
            v.turret.rotation.z = 0.5;
            v.turret.rotation.x = 0.3;
          }
        }
        this.drawnNear++;
      } else {
        if (v) v.root.visible = false;
        this.pushInstance(u.def, u.camo, u.alive ? 1 : 0.18);
      }
    }
    // settled wrecks (their units have left the list): charred hulks, one instanced draw per vehicle type
    for (const wk of world.wrecks.list) {
      if (!wk.solid) continue;
      this._p.copy(wk.pos);
      this._q.copy(wk.quat);
      this.pushInstance(wk.def, wk.camo, 0.16);
    }
    for (const [key, im] of this.inst) {
      im.count = this.instCount.get(key) ?? 0;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    // drop views for removed units
    for (const [id, v] of this.views) {
      if (!alive.has(id)) { this.group.remove(v.root); v.marking?.geometry.dispose(); this.views.delete(id); }
    }
  }

  /** World-space muzzle position of a unit's main gun from the articulated model, if visible. */
  muzzleWorld(u: Unit, out: THREE.Vector3): boolean {
    const v = this.views.get(u.id);
    if (!v || !v.gun || !v.root.visible) return false;
    out.set(0, 0, v.asset.barrelLength ?? 4);
    v.gun.updateWorldMatrix(true, false);
    out.applyMatrix4(v.gun.matrixWorld);
    return true;
  }

  clear() {
    for (const v of this.views.values()) { this.group.remove(v.root); v.marking?.geometry.dispose(); }
    this.views.clear();
    for (const im of this.inst.values()) { this.group.remove(im); im.dispose(); }
    this.inst.clear();
  }
}
