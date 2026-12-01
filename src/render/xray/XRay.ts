import * as THREE from 'three';
import type { VehicleDef } from '../../data/vehicles';
import { getLayout, type ModuleKind } from '../../sim/damage/layout';
import type { ImpactReport } from '../../sim/damage/DamageModel';
import { getModel } from '../models';

/** Module tint by kind (healthy state). */
const KIND_COLOR: Partial<Record<ModuleKind, number>> = {
  crew: 0x4fb3ff, pilot: 0x4fb3ff, ammo: 0xffd34a, magazine: 0xffd34a, vls: 0xffb020, fuel: 0xff8a3d,
  engine: 0x9aa7b0, engineRoom: 0x9aa7b0, transmission: 0x7d8a94, breech: 0xc7cfd6, barrel: 0xc7cfd6, mainGun: 0xc7cfd6,
  autoloader: 0xd8b26a, fcs: 0x6be3c7, avionics: 0x6be3c7, cic: 0x6be3c7, radar: 0x6be3c7, power: 0x8f9bff,
  track: 0x5c666e, wing: 0x8996a0, tail: 0x8996a0, rotor: 0x8996a0, aps: 0xb8f04a, ciws: 0xb8f04a, rudder: 0x7d8a94,
  driverCtrl: 0x8f9bff, compartment: 0x6f7c86,
};

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

/**
 * Armor protection shader: colors every hull face by the selected round's chance to defeat it
 * along the current view direction (same face/slope/obliquity model as the damage sim).
 * Green = round fails, amber = marginal, red = penetrates.
 */
function makeArmorMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uKE: { value: new Float32Array(5) },
      uCE: { value: new Float32Array(5) },
      uSlope: { value: new Float32Array(5) },
      uERA: { value: new Float32Array(5) },
      uPen: { value: 600 },
      uKind: { value: 0 }, // 0 KE, 1 CE
      uOpacity: { value: 0.55 },
      uEnabled: { value: 1 },
    },
    vertexShader: /* glsl */ `
      attribute float part;
      varying vec3 vN; varying vec3 vView; varying float vPart;
      void main(){
        vN = normal;
        vec4 wp = modelMatrix * vec4(position,1.0);
        // view direction in object space
        vec3 camObj = (inverse(modelMatrix) * vec4(cameraPosition,1.0)).xyz;
        vView = normalize(position - camObj);
        vPart = part;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uKE[5]; uniform float uCE[5]; uniform float uSlope[5]; uniform float uERA[5];
      uniform float uPen; uniform float uKind; uniform float uOpacity; uniform float uEnabled;
      varying vec3 vN; varying vec3 vView; varying float vPart;
      void main(){
        vec3 n = normalize(vN);
        vec3 a = abs(n);
        int face; vec3 fn = n;
        // face order: front, side, rear, top, bottom
        if (a.z >= a.x && a.z >= a.y) { face = n.z > 0.0 ? 0 : 2; }
        else if (a.y >= a.x) { face = n.y > 0.0 ? 3 : 4; }
        else { face = 1; }
        float s = radians(uSlope[face]);
        if (face == 0 && uSlope[0] > 0.0) fn = vec3(0.0, sin(s), cos(s));
        if (face == 1 && uSlope[1] > 0.0) fn = vec3(cos(s) * sign(n.x), sin(s), 0.0);
        float t = uKind < 0.5 ? uKE[face] : uCE[face];
        if (vPart > 0.5 && face == 0) t *= 1.1;
        if (uERA[face] > 0.5) t += uKind < 0.5 ? uPen * 0.25 : uPen * 0.72;
        float c = max(abs(dot(-vView, fn)), 0.12);
        float eff = t / c;
        float ratio = uPen / eff;
        vec3 col = ratio > 1.15 ? vec3(1.0, 0.23, 0.3) : ratio > 0.85 ? vec3(1.0, 0.69, 0.13) : vec3(0.22, 0.95, 0.48);
        if (uEnabled < 0.5) col = vec3(0.55, 0.65, 0.72);
        float rim = pow(1.0 - abs(dot(normalize(vView), n)), 2.0);
        gl_FragColor = vec4(col, uOpacity * (0.55 + 0.45 * rim));
      }`,
  });
}

/**
 * 3D X-ray scene of one vehicle: translucent model ghost, internal module boxes colored by state,
 * shell path, penetration point and spall cone. Used by the battle Hit/Kill cam (scissor viewport)
 * and full-screen by the hangar's Protection Analysis.
 */
export class XRayView {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 500);
  private ghost: THREE.Mesh;
  private ghostMat: THREE.MeshBasicMaterial;
  private edges: THREE.LineSegments;
  private modules: THREE.InstancedMesh | null = null;
  private armor: THREE.Mesh | null = null;
  readonly armorMat = makeArmorMaterial();
  private shell: THREE.Line;
  private spall: THREE.LineSegments;
  private hitDot: THREE.Mesh;
  private hitRing: THREE.Mesh;
  def: VehicleDef | null = null;
  radius = 10;
  center = new THREE.Vector3();
  showArmor = false;

  constructor() {
    this.scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x1a222a, 1.2));
    const d = new THREE.DirectionalLight(0xffffff, 1.2);
    d.position.set(5, 10, 7);
    this.scene.add(d);
    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.1, depthWrite: false });
    this.ghost = new THREE.Mesh(new THREE.BufferGeometry(), this.ghostMat);
    this.ghost.renderOrder = 3;
    this.edges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x8fd8ff, transparent: true, opacity: 0.28, depthWrite: false }));
    this.edges.renderOrder = 4;
    this.scene.add(this.ghost, this.edges);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
    this.shell = new THREE.Line(sg, new THREE.LineBasicMaterial({ color: 0xffe066, linewidth: 2, depthTest: false }));
    this.shell.renderOrder = 10;
    const sp = new THREE.BufferGeometry();
    sp.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(64 * 6), 3));
    this.spall = new THREE.LineSegments(sp, new THREE.LineBasicMaterial({ color: 0xff7a3d, transparent: true, opacity: 0.9, depthTest: false }));
    this.spall.renderOrder = 10;
    this.hitDot = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    this.hitDot.renderOrder = 11;
    this.hitRing = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.45, 32), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true, depthTest: false }));
    this.hitRing.renderOrder = 11;
    this.scene.add(this.shell, this.spall, this.hitDot, this.hitRing);
  }

  /** Load a vehicle (rest pose) into the X-ray scene. */
  setVehicle(def: VehicleDef, camo = 0) {
    if (this.def === def) return;
    this.def = def;
    const asset = getModel(def, camo);
    this.ghost.geometry = asset.merged;
    this.edges.geometry.dispose();
    this.edges.geometry = new THREE.EdgesGeometry(asset.merged, 35);
    const lay = getLayout(def);
    if (this.modules) { this.scene.remove(this.modules); this.modules.geometry.dispose(); }
    this.modules = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.1, transparent: true, opacity: 0.92 }), lay.modules.length);
    this.modules.renderOrder = 2;
    lay.modules.forEach((m, i) => {
      const sx = m.box.max[0] - m.box.min[0], sy = m.box.max[1] - m.box.min[1], sz = m.box.max[2] - m.box.min[2];
      _m.makeScale(Math.max(0.05, sx), Math.max(0.05, sy), Math.max(0.05, sz));
      _m.setPosition((m.box.max[0] + m.box.min[0]) / 2, (m.box.max[1] + m.box.min[1]) / 2, (m.box.max[2] + m.box.min[2]) / 2);
      this.modules!.setMatrixAt(i, _m);
      this.modules!.setColorAt(i, _c.setHex(KIND_COLOR[m.kind] ?? 0x8a9aa6));
    });
    this.scene.add(this.modules);
    // armor hull volumes for protection analysis
    if (this.armor) { this.scene.remove(this.armor); this.armor.geometry.dispose(); }
    const geos: THREE.BufferGeometry[] = [];
    lay.hull.forEach((b, i) => {
      const g = new THREE.BoxGeometry(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]).toNonIndexed();
      g.translate((b.max[0] + b.min[0]) / 2, (b.max[1] + b.min[1]) / 2, (b.max[2] + b.min[2]) / 2);
      const n = g.getAttribute('position').count;
      g.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(n).fill(i === 1 && def.branch === 'ground' ? 1 : 0), 1));
      g.deleteAttribute('uv');
      geos.push(g);
    });
    const merged = geos.length > 1 ? mergeSimple(geos) : geos[0];
    this.armor = new THREE.Mesh(merged, this.armorMat);
    this.armor.renderOrder = 5;
    this.armor.visible = this.showArmor;
    this.scene.add(this.armor);
    const faces = ['front', 'side', 'rear', 'top', 'bottom'] as const;
    faces.forEach((f, i) => {
      const a = def.armor[f];
      this.armorMat.uniforms.uKE.value[i] = a.ke;
      this.armorMat.uniforms.uCE.value[i] = a.ce;
      this.armorMat.uniforms.uSlope.value[i] = a.slope;
      this.armorMat.uniforms.uERA.value[i] = a.era ? 1 : 0;
    });
    asset.merged.computeBoundingBox();
    const bb = asset.merged.boundingBox!;
    bb.getCenter(this.center);
    this.radius = bb.getSize(_v).length() * 0.5;
    this.clearShot();
  }

  setArmorView(on: boolean, pen: number, kind: 'KE' | 'CE' | 'HE') {
    this.showArmor = on;
    if (this.armor) this.armor.visible = on;
    this.armorMat.uniforms.uPen.value = pen;
    this.armorMat.uniforms.uKind.value = kind === 'KE' ? 0 : 1;
    this.armorMat.uniforms.uEnabled.value = kind === 'HE' && pen < 5 ? 0 : 1;
    if (this.modules) this.modules.visible = !on;
  }

  /** Module colors from a health snapshot (fractions 0..1). */
  setModuleHealth(frac: ArrayLike<number>, highlight: Set<number> | null = null) {
    if (!this.modules || !this.def) return;
    const lay = getLayout(this.def);
    lay.modules.forEach((m, i) => {
      const f = frac[i];
      if (f <= 0) _c.setHex(0x1a1a1a).lerp(_c.clone().setHex(0xff3b4e), 0.25);
      else if (f < 0.35) _c.setHex(0xff3b4e);
      else if (f < 0.75) _c.setHex(0xffb020);
      else _c.setHex(KIND_COLOR[m.kind] ?? 0x8a9aa6);
      if (highlight?.has(i) && f > 0) _c.lerp(_c.clone().setHex(0xffffff), 0.25);
      this.modules!.setColorAt(i, _c);
    });
    this.modules.instanceColor!.needsUpdate = true;
  }

  clearShot() {
    this.shell.visible = this.spall.visible = this.hitDot.visible = this.hitRing.visible = false;
  }

  /** Draw a shot: progress 0..1 travel, then spall reveal. */
  showShot(rep: Pick<ImpactReport, 'localPoint' | 'localDir' | 'spall' | 'result'>, travel: number, spallT: number) {
    const p = rep.localPoint, d = rep.localDir;
    const start = new THREE.Vector3(p[0] - d[0] * 14, p[1] - d[1] * 14, p[2] - d[2] * 14);
    const end = new THREE.Vector3(...p);
    const cur = start.clone().lerp(end, Math.min(1, travel));
    const pos = this.shell.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, start.x, start.y, start.z);
    pos.setXYZ(1, cur.x, cur.y, cur.z);
    pos.needsUpdate = true;
    this.shell.visible = true;
    (this.shell.material as THREE.LineBasicMaterial).color.setHex(rep.result === 'ricochet' ? 0x4adede : rep.result === 'nonpen' ? 0x9aa7b0 : 0xffe066);
    const hit = travel >= 1;
    this.hitDot.visible = this.hitRing.visible = hit;
    if (hit) {
      this.hitDot.position.copy(end);
      this.hitRing.position.copy(end);
      this.hitRing.lookAt(start);
      const col = rep.result === 'pen' ? 0xff3b4e : rep.result === 'ricochet' ? 0x4adede : rep.result === 'nonpen' ? 0x38f27a : 0xffb020;
      (this.hitRing.material as THREE.MeshBasicMaterial).color.setHex(col);
      (this.hitDot.material as THREE.MeshBasicMaterial).color.setHex(col);
      this.hitRing.scale.setScalar(1 + spallT * 1.5);
      (this.hitRing.material as THREE.MeshBasicMaterial).opacity = 1 - spallT * 0.6;
    }
    // spall fragments grow outward from the entry point
    const sp = this.spall.geometry.getAttribute('position') as THREE.BufferAttribute;
    const n = Math.min(64, rep.spall.length);
    for (let i = 0; i < n; i++) {
      const s = rep.spall[i];
      const k = Math.min(1, spallT * (1.2 + (i % 5) * 0.12));
      sp.setXYZ(i * 2, s[0], s[1], s[2]);
      sp.setXYZ(i * 2 + 1, s[0] + (s[3] - s[0]) * k, s[1] + (s[4] - s[1]) * k, s[2] + (s[5] - s[2]) * k);
    }
    sp.needsUpdate = true;
    this.spall.geometry.setDrawRange(0, n * 2);
    this.spall.visible = hit && n > 0 && spallT > 0;
  }

  /** Orbit the camera around the vehicle. */
  orbit(yaw: number, pitch: number, distMul = 1, focus?: THREE.Vector3) {
    const R = this.radius * 2.7 * distMul;
    const f = focus ?? this.center;
    this.camera.position.set(f.x + Math.sin(yaw) * Math.cos(pitch) * R, f.y + Math.sin(pitch) * R, f.z + Math.cos(yaw) * Math.cos(pitch) * R);
    this.camera.lookAt(f);
  }

  /** Render into a pixel rect (CSS px, origin top-left) of the current framebuffer. */
  render(r: THREE.WebGLRenderer, x: number, y: number, w: number, h: number, bg = 0x070b0f, bgAlpha = 1) {
    const H = r.domElement.clientHeight || innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const prevAuto = r.autoClear;
    const prevTone = r.toneMapping;
    r.autoClear = false;
    r.toneMapping = THREE.NoToneMapping;
    r.setScissorTest(true);
    r.setScissor(x, H - y - h, w, h);
    r.setViewport(x, H - y - h, w, h);
    const old = r.getClearColor(new THREE.Color());
    const oldA = r.getClearAlpha();
    r.setClearColor(bg, bgAlpha);
    r.clear(true, true, false);
    r.render(this.scene, this.camera);
    r.setClearColor(old, oldA);
    r.setScissorTest(false);
    r.setViewport(0, 0, r.domElement.clientWidth || innerWidth, H);
    r.autoClear = prevAuto;
    r.toneMapping = prevTone;
  }

  /** Raycast a screen point (normalized device coords within the view) against the armor hull. */
  pick(ndcX: number, ndcY: number): { origin: THREE.Vector3; dir: THREE.Vector3 } {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    return { origin: ray.ray.origin.clone(), dir: ray.ray.direction.clone() };
  }

  dispose() {
    this.edges.geometry.dispose();
    this.modules?.geometry.dispose();
    this.armor?.geometry.dispose();
    this.armorMat.dispose();
  }
}

function mergeSimple(geos: THREE.BufferGeometry[]) {
  const names = ['position', 'normal', 'part'];
  const out = new THREE.BufferGeometry();
  for (const nm of names) {
    const size = geos[0].getAttribute(nm).itemSize;
    const total = geos.reduce((s, g) => s + g.getAttribute(nm).count, 0);
    const arr = new Float32Array(total * size);
    let o = 0;
    for (const g of geos) { const a = g.getAttribute(nm).array as Float32Array; arr.set(a, o); o += a.length; }
    out.setAttribute(nm, new THREE.BufferAttribute(arr, size));
  }
  return out;
}
