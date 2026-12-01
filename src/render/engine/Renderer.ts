import * as THREE from 'three';
import type { World } from '../../sim/world/World';
import { atmosphereFor, makeSky, type AtmosphereSettings } from './Atmosphere';
import { TerrainView } from './TerrainView';
import { Ocean } from './Ocean';
import { UnitViews } from './UnitViews';
import { Effects } from '../vfx/Effects';
import { WeatherView } from './WeatherView';
import { StructureViews } from './StructureViews';
import { MissileViews } from './MissileViews';
import { makeThermalMaterial, makeFlirPost } from '../shaders/thermal';
import type { Unit } from '../../sim/world/Unit';

export type QualityName = 'low' | 'medium' | 'high' | 'ultra';
export const QUALITY: Record<QualityName, { dpr: number; shadows: number; level: number; aa: boolean }> = {
  low: { dpr: 0.75, shadows: 0, level: 1, aa: false },
  medium: { dpr: 1.0, shadows: 0, level: 2, aa: false },
  high: { dpr: 1.25, shadows: 1024, level: 2, aa: true },
  ultra: { dpr: 1.5, shadows: 2048, level: 3, aa: true },
};

export type SensorMode = 'day' | 'whot' | 'bhot';

/** Owns the WebGL renderer (one per app) — battle scenes attach/detach to it. */
export class GfxCore {
  readonly renderer: THREE.WebGLRenderer;
  quality: QualityName;
  dpr: number;
  private fpsLow = 0;
  private fpsHigh = 0;
  constructor(readonly canvas: HTMLCanvasElement, quality: QualityName) {
    this.quality = quality;
    const q = QUALITY[quality];
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: q.aa, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.dpr = Math.min(q.dpr, window.devicePixelRatio || 1);
    this.resize();
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
  }
  setQuality(q: QualityName) {
    this.quality = q;
    this.dpr = Math.min(QUALITY[q].dpr, window.devicePixelRatio || 1);
    this.resize();
  }
  /** adaptive resolution: hold 60 FPS by trimming DPR within the preset's band */
  adapt(fps: number, dt: number) {
    const max = Math.min(QUALITY[this.quality].dpr, window.devicePixelRatio || 1);
    const min = Math.max(0.6, max * 0.6);
    if (fps < 48) { this.fpsLow += dt; this.fpsHigh = 0; } else if (fps > 58) { this.fpsHigh += dt; this.fpsLow = 0; } else { this.fpsLow = this.fpsHigh = 0; }
    if (this.fpsLow > 1.5 && this.dpr > min) { this.dpr = Math.max(min, this.dpr - 0.1); this.fpsLow = 0; this.resize(); }
    if (this.fpsHigh > 4 && this.dpr < max) { this.dpr = Math.min(max, this.dpr + 0.05); this.fpsHigh = 0; this.resize(); }
  }
}

/** A rendered battle: scene graph for one World. */
export class BattleScene {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly atm: AtmosphereSettings;
  readonly sky: THREE.Mesh;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly terrain: TerrainView;
  readonly ocean: Ocean | null;
  readonly units: UnitViews;
  readonly fx: Effects;
  readonly vehicleMat: THREE.MeshStandardMaterial;
  readonly thermalMat: THREE.ShaderMaterial;
  readonly thermalTerrain: THREE.ShaderMaterial;
  private flir = makeFlirPost();
  private rt: THREE.WebGLRenderTarget | null = null;
  sensor: SensorMode = 'day';
  flirTint = new THREE.Color(0xffffff);
  private envRT: THREE.WebGLRenderTarget | null = null;
  readonly weather: WeatherView;
  readonly structures: StructureViews;
  readonly missiles: MissileViews;

  constructor(readonly gfx: GfxCore, readonly world: World) {
    const q = QUALITY[gfx.quality];
    this.atm = atmosphereFor(world.tod);
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 30000);
    this.scene.fog = new THREE.FogExp2(this.atm.fogColor.getHex(), this.atm.fogDensity);
    this.scene.background = this.atm.fogColor.clone();
    this.sky = makeSky(this.atm);
    this.scene.add(this.sky);
    this.hemi = new THREE.HemisphereLight(this.atm.hemiSky, this.atm.hemiGround, this.atm.hemiIntensity);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(this.atm.sunColor, this.atm.sunIntensity);
    this.sun.position.copy(this.atm.sunDir).multiplyScalar(400);
    if (q.shadows) {
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(q.shadows, q.shadows);
      const s = this.sun.shadow.camera as THREE.OrthographicCamera;
      s.left = -120; s.right = 120; s.top = 120; s.bottom = -120; s.near = 10; s.far = 1200;
      this.sun.shadow.bias = -0.0005;
      this.sun.shadow.normalBias = 0.6;
      gfx.renderer.shadowMap.enabled = true;
    } else gfx.renderer.shadowMap.enabled = false;
    this.scene.add(this.sun, this.sun.target);
    gfx.renderer.toneMappingExposure = this.atm.exposure;

    // PMREM environment from the procedural sky for PBR reflections
    const pm = new THREE.PMREMGenerator(gfx.renderer);
    const envScene = new THREE.Scene();
    const envSky = makeSky(this.atm);
    envSky.scale.setScalar(0.5);
    envScene.add(envSky);
    this.envRT = pm.fromScene(envScene, 0.02, 0.1, 2000);
    this.scene.environment = this.envRT.texture;
    pm.dispose();
    envSky.geometry.dispose();
    (envSky.material as THREE.Material).dispose();

    this.vehicleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.32, envMapIntensity: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x334a5a, roughness: 0.05, metalness: 0.9, envMapIntensity: 1.4 });
    const charMat = new THREE.MeshStandardMaterial({ color: 0x2a2624, roughness: 1, metalness: 0.1 });
    this.thermalMat = makeThermalMaterial(0.32);
    this.thermalTerrain = makeThermalMaterial(0.0);
    this.terrain = new TerrainView(world.terrain, q.level);
    this.scene.add(this.terrain.group);
    this.terrain.setNight(world.tod === 'night' ? 1 : world.tod === 'dusk' || world.tod === 'storm' ? 0.4 : 0);
    this.ocean = new Ocean(world.waves, this.atm, this.terrain.heightTex, world.terrain.extent, q.level);
    this.scene.add(this.ocean.mesh);
    this.units = new UnitViews(this.vehicleMat, glass, charMat, this.thermalMat, q.shadows > 0);
    this.scene.add(this.units.group);
    this.fx = new Effects(world, this.units, q.level);
    this.scene.add(this.fx.group);
    for (const l of [this.fx.smoke, this.fx.glow]) {
      l.material.uniforms.uFogColor.value.copy(this.atm.fogColor);
      l.material.uniforms.uFogDensity.value = this.atm.fogDensity;
      l.material.uniforms.uScale.value = innerHeight * 0.9;
    }
    this.thermalMat.uniforms.uFogDensity.value = this.atm.fogDensity;
    this.thermalTerrain.uniforms.uFogDensity.value = this.atm.fogDensity;
    this.weather = new WeatherView(world, this.atm, this.scene, this.sun, this.hemi, this.sky, q.level);
    this.scene.add(this.weather.group);
    this.structures = new StructureViews(world, this.vehicleMat, q.shadows > 0);
    this.scene.add(this.structures.group);
    this.missiles = new MissileViews(this.vehicleMat);
    this.scene.add(this.missiles.mesh);
  }

  /** Push the live (weather-blended) fog into every custom shader that does its own fog. */
  private syncFog() {
    const d = this.atm.fogDensity;
    for (const l of [this.fx.smoke, this.fx.glow]) {
      l.material.uniforms.uFogColor.value.copy(this.atm.fogColor);
      l.material.uniforms.uFogDensity.value = d;
    }
    this.thermalMat.uniforms.uFogDensity.value = d;
    this.thermalTerrain.uniforms.uFogDensity.value = d;
    if (this.ocean) this.ocean.material.uniforms.uFogDensity.value = d;
  }

  setSensor(mode: SensorMode, tint = 0xffffff) {
    this.sensor = mode;
    const on = mode !== 'day';
    this.flirTint.setHex(tint);
    this.units.setThermal(on);
    this.structures.setMaterial(on ? this.thermalMat : this.vehicleMat);
    this.missiles.setMaterial(on ? this.thermalMat : this.vehicleMat);
    this.fx.setThermal(on);
    const terrainMat = on ? this.thermalTerrain : this.terrain.material;
    this.terrain.mesh.material = terrainMat;
    this.terrain.outer.material = terrainMat;
    if (this.terrain.trees) this.terrain.trees.material = on ? this.thermalTerrain : (this.terrain.trees.userData.mat ??= this.terrain.trees.material);
    if (this.terrain.buildings) this.terrain.buildings.material = on ? this.thermalTerrain : (this.terrain.buildings.userData.mat ??= this.terrain.buildings.material);
    if (this.terrain.props) this.terrain.props.material = on ? this.thermalTerrain : (this.terrain.props.userData.mat ??= this.terrain.props.material);
    (this.sky.material as THREE.ShaderMaterial).uniforms.uThermal.value = on ? 1 : 0;
    if (this.ocean) this.ocean.material.uniforms.uThermal.value = on ? 1 : 0;
    (this.scene.fog as THREE.FogExp2).density = on ? this.atm.fogDensity * 0.35 : this.atm.fogDensity;
  }

  private _sunT = new THREE.Vector3();
  render(alpha: number, dt: number, player: Unit | null, timeScale = 1) {
    const r = this.gfx.renderer;
    const cam = this.camera;
    this.sky.position.copy(cam.position);
    (this.sky.material as THREE.ShaderMaterial).uniforms.uTime.value = this.world.time;
    this.weather.update(cam.position, this.sensor !== 'day', r);
    this.syncFog();
    this.ocean?.update(this.world.time, cam.position, this.world.slicks);
    this.units.sync(this.world, alpha, cam.position, player);
    this.structures.update();
    this.missiles.update(this.world);
    this.fx.focus.copy(player?.pos ?? cam.position);
    this.fx.update(dt * timeScale);
    // shadow frustum follows the camera focus
    const f = this._sunT.copy(player?.pos ?? cam.position);
    this.sun.target.position.copy(f);
    this.sun.position.copy(f).addScaledVector(this.atm.sunDir, 500);
    r.info.reset();
    if (this.sensor !== 'day') {
      const w = r.domElement.width, h = r.domElement.height;
      if (!this.rt || this.rt.width !== w || this.rt.height !== h) {
        this.rt?.dispose();
        this.rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true });
      }
      r.setRenderTarget(this.rt);
      r.render(this.scene, cam);
      r.setRenderTarget(null);
      const u = this.flir.mat.uniforms;
      u.tDiffuse.value = this.rt.texture;
      u.uPolarity.value = this.sensor === 'bhot' ? 1 : 0;
      u.uTint.value.copy(this.flirTint);
      u.uTime.value = this.world.time;
      u.uRes.value.set(w, h);
      r.render(this.flir.scene, this.flir.cam);
    } else {
      r.render(this.scene, cam);
    }
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    for (const l of [this.fx.smoke, this.fx.glow]) l.material.uniforms.uScale.value = innerHeight * 0.9 * (60 / this.camera.fov);
  }

  dispose() {
    this.fx.dispose();
    this.weather.dispose();
    this.structures.dispose();
    this.missiles.dispose();
    this.units.clear();
    this.rt?.dispose();
    this.envRT?.dispose();
    // free every GPU buffer and texture the battle uploaded. Materials are left alone so their compiled shader
    // programs stay cached for the next battle (no recompile stall on load); shared model and marking caches are
    // only evicted from the GPU here and re-upload on next use.
    const texs = new Set<THREE.Texture>();
    const free = (root: THREE.Object3D) => root.traverse((o) => {
      const m = o as THREE.Mesh;
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      m.geometry?.dispose?.();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) texs.add(v);
        const u = (mat as THREE.ShaderMaterial).uniforms;
        if (u) for (const x of Object.values(u)) if (x && x.value instanceof THREE.Texture) texs.add(x.value);
      }
    });
    free(this.scene);
    free(this.flir.scene);
    texs.forEach((t) => t.dispose());
  }
}
