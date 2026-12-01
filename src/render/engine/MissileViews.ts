import * as THREE from 'three';
import type { World } from '../../sim/world/World';
import { Kit, cyl, cone, box } from '../models/kit';

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _f = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);

/** Missile and bomb bodies in flight: one instanced draw, scaled to the weapon (a Javelin to a cruise missile). */
export class MissileViews {
  readonly mesh: THREE.InstancedMesh;
  constructor(mat: THREE.Material) {
    // unit body 1 m long, nose +Z
    const k = new Kit();
    k.add(cyl(0.05, 0.05, 0.72, 10, 'z'), 0xe6e6e0, 0.3, [0, 0, -0.04]);
    k.add(cone(0.05, 0.2, 10, 'z'), 0x2c3034, 0.2, [0, 0, 0.42]);
    k.add(cyl(0.052, 0.052, 0.05, 10, 'z'), 0x3a6d3a, 0, [0, 0, 0.2]);
    k.add(cyl(0.045, 0.035, 0.06, 10, 'z'), 0x26282a, 0.9, [0, 0, -0.43]);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      k.add(box(0.005, 0.11, 0.14), 0xcfcfc8, 0, [Math.cos(a) * 0.09, Math.sin(a) * 0.09, -0.32], [0, 0, -a]);
      k.add(box(0.004, 0.06, 0.08), 0xcfcfc8, 0, [Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0.12], [0, 0, -a]);
    }
    this.mesh = new THREE.InstancedMesh(k.build(), mat, 160);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
  }

  setMaterial(m: THREE.Material) { this.mesh.material = m; }

  update(world: World) {
    let n = 0;
    for (let i = 0; i < world.missiles.count && n < 160; i++) {
      const m = world.missiles.items[i];
      if (!m.alive) continue;
      _f.copy(m.vel);
      if (_f.lengthSq() < 1e-4) continue;
      _q.setFromUnitVectors(_z, _f.normalize());
      // length from the warhead class: ATGMs ~1.2 m, SAMs/AAMs ~3.7 m, anti-ship and cruise missiles ~6 m
      const kg = m.spec.explosive;
      const L = m.spec.torpedo ? 6 : kg < 10 ? 1.2 : kg < 40 ? 3.7 : kg < 120 ? 4.5 : 6.2;
      const r = m.weapon.kind === 'bomb' ? L * 2.2 : L;
      _s.set(r, r, L);
      _p.copy(m.pos);
      _m.compose(_p, _q, _s);
      this.mesh.setMatrixAt(n++, _m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() { this.mesh.geometry.dispose(); this.mesh.dispose(); }
}
