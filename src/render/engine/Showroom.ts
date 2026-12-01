import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { VehicleDef } from '../../data/vehicles';
import { getModel } from '../models';
import { XRayView } from '../xray/XRay';
import { getLayout } from '../../sim/damage/layout';
import type { GfxCore } from './Renderer';

/**
 * Menu / hangar 3D stage: a lit turntable with the selected vehicle, PBR reflections from a
 * studio environment, soft shadow, drag-to-orbit, and an X-ray / Protection Analysis mode.
 */
export class Showroom {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.5, 2000);
  readonly xray = new XRayView();
  private mat: THREE.MeshStandardMaterial;
  private mesh: THREE.Mesh | null = null;
  private floor: THREE.Mesh;
  private env: THREE.WebGLRenderTarget;
  private key: THREE.DirectionalLight;
  def: VehicleDef | null = null;
  yaw = 0.7;
  pitch = 0.22;
  dist = 1;
  autoSpin = true;
  mode: 'model' | 'xray' | 'armor' = 'model';
  /** horizontal framing offset (fraction of width the subject is shifted right) */
  offsetX = 0.18;
  private radius = 8;
  private center = new THREE.Vector3();
  private dragId = -1;
  private last = { x: 0, y: 0 };
  private moved = 0;
  onTap: ((ndcX: number, ndcY: number) => void) | null = null;

  constructor(readonly gfx: GfxCore) {
    const r = gfx.renderer;
    const pm = new THREE.PMREMGenerator(r);
    this.env = pm.fromScene(new RoomEnvironment(), 0.04);
    pm.dispose();
    this.scene.environment = this.env.texture;
    this.scene.background = new THREE.Color(0x0b0f14);
    this.scene.fog = new THREE.Fog(0x0b0f14, 60, 220);
    this.scene.add(new THREE.HemisphereLight(0xbfd6ff, 0x20262c, 0.6));
    this.key = new THREE.DirectionalLight(0xfff2e0, 2.2);
    this.key.position.set(18, 30, 14);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    const sc = this.key.shadow.camera as THREE.OrthographicCamera;
    sc.left = sc.bottom = -40; sc.right = sc.top = 40; sc.near = 1; sc.far = 120;
    this.key.shadow.bias = -0.0004;
    this.scene.add(this.key, this.key.target);
    const rim = new THREE.DirectionalLight(0x4adede, 0.8);
    rim.position.set(-20, 8, -18);
    this.scene.add(rim);
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35, envMapIntensity: 0.9 });
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(120, 96).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0x1a232d) }, uGrid: { value: new THREE.Color(0x38f27a) }, uScale: { value: 1 } },
      vertexShader: `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 uColor, uGrid; uniform float uScale; varying vec2 vP;
        void main(){
          float r = length(vP);
          vec2 g = abs(fract(vP / (4.0 * uScale) - 0.5) - 0.5) / fwidth(vP / (4.0 * uScale));
          float line = 1.0 - min(min(g.x, g.y), 1.0);
          float ring = smoothstep(0.6, 0.0, abs(r - 14.0 * uScale)) * 0.6;
          float fade = smoothstep(70.0 * uScale, 6.0 * uScale, r);
          vec3 c = uColor * (0.55 + 0.45 * fade) + uGrid * (line * 0.08 + ring * 0.25) * fade;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    this.floor.receiveShadow = true;
    const shadowCatcher = new THREE.Mesh(new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45 }));
    shadowCatcher.position.y = 0.01;
    shadowCatcher.receiveShadow = true;
    this.scene.add(this.floor, shadowCatcher);
  }

  show(def: VehicleDef, camo: number) {
    if (this.mesh) { this.scene.remove(this.mesh); }
    this.def = def;
    const asset = getModel(def, camo);
    this.mesh = new THREE.Mesh(asset.merged, this.mat);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    asset.merged.computeBoundingBox();
    const bb = asset.merged.boundingBox!;
    // ground/naval models sit on the floor; aircraft float slightly
    const lift = def.branch === 'air' ? Math.max(1.5, -bb.min.y + 1.2) : def.branch === 'naval' ? -bb.min.y * 0.35 : 0;
    this.mesh.position.y = lift;
    this.scene.add(this.mesh);
    bb.getCenter(this.center);
    this.center.y += lift;
    this.radius = bb.getSize(new THREE.Vector3()).length() * 0.5;
    const s = Math.max(1, this.radius / 8);
    (this.floor.material as THREE.ShaderMaterial).uniforms.uScale.value = s;
    this.scene.fog = new THREE.Fog(0x0b0f14, this.radius * 5, this.radius * 18);
    const sc = this.key.shadow.camera as THREE.OrthographicCamera;
    sc.left = sc.bottom = -this.radius * 1.6; sc.right = sc.top = this.radius * 1.6; sc.far = this.radius * 12;
    sc.updateProjectionMatrix();
    this.key.position.set(this.radius * 2, this.radius * 3.5, this.radius * 1.6);
    this.xray.setVehicle(def, camo);
    this.xray.setModuleHealth(new Float32Array(getLayout(def).modules.length).fill(1));
  }

  /** Attach orbit/tap handling to an element. */
  bind(el: HTMLElement) {
    el.addEventListener('pointerdown', this.onDown);
    addEventListener('pointermove', this.onMove);
    addEventListener('pointerup', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: true });
    return () => {
      el.removeEventListener('pointerdown', this.onDown);
      removeEventListener('pointermove', this.onMove);
      removeEventListener('pointerup', this.onUp);
      el.removeEventListener('wheel', this.onWheel);
    };
  }
  private onDown = (e: PointerEvent) => {
    if (this.dragId >= 0) return;
    this.dragId = e.pointerId;
    this.last = { x: e.clientX, y: e.clientY };
    this.moved = 0;
    this.autoSpin = false;
  };
  private onMove = (e: PointerEvent) => {
    if (e.pointerId !== this.dragId) return;
    const dx = e.clientX - this.last.x, dy = e.clientY - this.last.y;
    this.moved += Math.abs(dx) + Math.abs(dy);
    this.yaw -= dx * 0.008;
    this.pitch = Math.max(-0.1, Math.min(1.2, this.pitch + dy * 0.005));
    this.last = { x: e.clientX, y: e.clientY };
  };
  private onUp = (e: PointerEvent) => {
    if (e.pointerId !== this.dragId) return;
    this.dragId = -1;
    if (this.moved < 8 && this.onTap) {
      const W = innerWidth, H = innerHeight;
      this.onTap(((e.clientX - this.offsetPx()) / W) * 2 - 1, -(e.clientY / H) * 2 + 1);
    }
  };
  private onWheel = (e: WheelEvent) => { this.dist = Math.max(0.55, Math.min(1.8, this.dist * (e.deltaY > 0 ? 1.08 : 0.93))); };

  private offsetPx() { return innerWidth * this.offsetX; }

  render(dt: number) {
    const r = this.gfx.renderer;
    const W = innerWidth, H = innerHeight;
    if (this.autoSpin) this.yaw += dt * 0.18;
    const R = this.radius * 3.0 * this.dist;
    const cam = this.mode === 'model' ? this.camera : this.xray.camera;
    cam.aspect = W / H;
    // shift the subject to the right of the menu panel
    cam.setViewOffset(W, H, -this.offsetPx(), 0, W, H);
    cam.updateProjectionMatrix();
    if (this.mode === 'model') {
      this.camera.position.set(this.center.x + Math.sin(this.yaw) * Math.cos(this.pitch) * R, this.center.y + Math.sin(this.pitch) * R + 0.5, this.center.z + Math.cos(this.yaw) * Math.cos(this.pitch) * R);
      this.camera.lookAt(this.center);
      r.toneMappingExposure = 1.0;
      r.shadowMap.enabled = true;
      r.setRenderTarget(null);
      r.render(this.scene, this.camera);
    } else {
      this.xray.orbit(this.yaw, this.pitch, this.dist * 1.1);
      this.xray.render(r, 0, 0, W, H, 0x070b0f, 1);
      cam.clearViewOffset();
    }
  }

  dispose() { this.env.dispose(); this.xray.dispose(); }
}
