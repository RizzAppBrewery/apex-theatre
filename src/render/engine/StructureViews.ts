import * as THREE from 'three';
import type { World } from '../../sim/world/World';
import type { Structure } from '../../sim/world/Structures';
import { radarTower, fuelTank } from '../models/structures';

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _c = new THREE.Color(), _q2 = new THREE.Quaternion();

/**
 * Radar sites and fuel tanks: three instanced draws for the whole set (mast, spinning array, tanks). Destroyed
 * installations are charred; a felled mast leans over and its array stops, a burst tank slumps into its bund.
 */
export class StructureViews {
  readonly group = new THREE.Group();
  private mast: THREE.InstancedMesh;
  private array: THREE.InstancedMesh;
  private tanks: THREE.InstancedMesh;
  private antennaY: number;
  constructor(readonly world: World, mat: THREE.Material, shadows: boolean) {
    const r = radarTower();
    this.antennaY = r.antennaY;
    const n = Math.max(1, world.structures.list.length);
    this.mast = new THREE.InstancedMesh(r.base, mat, n);
    this.array = new THREE.InstancedMesh(r.antenna, mat, n);
    this.tanks = new THREE.InstancedMesh(fuelTank(), mat, n);
    for (const im of [this.mast, this.array, this.tanks]) {
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = im.receiveShadow = shadows;
      im.setColorAt(0, _c.setRGB(1, 1, 1));
      this.group.add(im);
    }
  }

  setMaterial(m: THREE.Material) { for (const im of [this.mast, this.array, this.tanks]) im.material = m; }

  /** Pose of a structure, including its collapse after it is destroyed. */
  private pose(s: Structure) {
    const t = s.alive ? 0 : Math.min(1, (this.world.time - s.destroyedAt) / 2.5);
    _p.copy(s.pos);
    if (s.kind === 'radar') {
      // the mast buckles over its downhill leg
      const fall = t * t * 0.55;
      _e.set(fall, s.heading, fall * 0.35, 'YXZ');
      _s.set(1, 1, 1);
    } else {
      _e.set(0, s.heading, 0);
      _s.set(1, 1 - 0.45 * t, 1);
    }
    _q.setFromEuler(_e);
    _m.compose(_p, _q, _s);
  }

  update() {
    const list = this.world.structures.list;
    let nm = 0, nt = 0;
    const time = this.world.time;
    for (const s of list) {
      const k = s.alive ? 1 : 0.17;
      _c.setRGB(k, k, k);
      this.pose(s);
      if (s.kind === 'radar') {
        this.mast.setMatrixAt(nm, _m);
        this.mast.setColorAt(nm, _c);
        // array on top of the cabin: spins while the site is alive (one turn every 6 s)
        const spin = s.alive ? time * ((Math.PI * 2) / 6) + s.id : s.id;
        _p.set(0, this.antennaY, 0).applyMatrix4(_m);
        _q.setFromEuler(_e.set(s.alive ? 0 : 0.6, spin, 0)).premultiply(_q2.setFromRotationMatrix(_m));
        _m.compose(_p, _q, _s.set(1, 1, 1));
        this.array.setMatrixAt(nm, _m);
        this.array.setColorAt(nm, _c);
        nm++;
      } else {
        this.tanks.setMatrixAt(nt, _m);
        this.tanks.setColorAt(nt, _c);
        nt++;
      }
    }
    this.mast.count = this.array.count = nm;
    this.tanks.count = nt;
    for (const im of [this.mast, this.array, this.tanks]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const im of [this.mast, this.array, this.tanks]) { im.geometry.dispose(); im.dispose(); }
  }
}
