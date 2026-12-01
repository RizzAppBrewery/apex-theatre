import * as THREE from 'three';
import type { World } from '../../sim/world/World';
import type { AtmosphereSettings } from './Atmosphere';

/**
 * Renders the sim's live weather: wind-driven rain streaks (one line batch), sand or snow (one point batch), and
 * blends fog, sky, sun and ambient toward the front. Lightning flashes light the scene. Both precipitation batches
 * wrap a box around the camera entirely in the vertex shader, so they cost two draw calls and no CPU per particle.
 */
const BOX = new THREE.Vector3(90, 50, 90);
const SQUALL = new THREE.Color(0x6f7a83), SAND = new THREE.Color(0xb89566), SNOW = new THREE.Color(0xc9d2da);

export class WeatherView {
  readonly group = new THREE.Group();
  private rain: THREE.LineSegments;
  private dust: THREE.Points;
  private rainMat: THREE.ShaderMaterial;
  private dustMat: THREE.ShaderMaterial;
  private base: { fog: THREE.Color; density: number; zenith: THREE.Color; horizon: THREE.Color; sun: number; hemi: number; cloud: number; exposure: number };
  private tmp = new THREE.Color();

  constructor(
    readonly world: World,
    readonly atm: AtmosphereSettings,
    readonly scene: THREE.Scene,
    readonly sun: THREE.DirectionalLight,
    readonly hemi: THREE.HemisphereLight,
    readonly sky: THREE.Mesh,
    quality: number,
  ) {
    this.base = {
      fog: atm.fogColor.clone(), density: atm.fogDensity, zenith: atm.zenith.clone(), horizon: atm.horizon.clone(),
      sun: atm.sunIntensity, hemi: atm.hemiIntensity, cloud: atm.cloudCover, exposure: atm.exposure,
    };
    const n = quality >= 2 ? 5000 : 2600;
    // rain: each streak is two vertices sharing a random seed; `end` picks the tail
    const seeds = new Float32Array(n * 2 * 3), ends = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = Math.random(), y = Math.random(), z = Math.random();
      for (let k = 0; k < 2; k++) { seeds.set([x, y, z], (i * 2 + k) * 3); ends[i * 2 + k] = k; }
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    rg.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1));
    rg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.rainMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uVel: { value: new THREE.Vector3() }, uBox: { value: BOX }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color(0xc8d4de) } },
      vertexShader: /* glsl */ `
        attribute float aEnd;
        uniform vec3 uCam, uVel, uBox; uniform float uTime;
        varying float vA;
        void main() {
          vec3 p = position * uBox + uVel * uTime;
          vec3 local = mod(p - uCam, uBox) - uBox * 0.5;
          vec3 w = uCam + local - uVel * 0.035 * aEnd;
          vA = (1.0 - aEnd * 0.7) * (1.0 - smoothstep(20.0, 45.0, length(local)));
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAlpha; uniform vec3 uColor; varying float vA;
        void main() { gl_FragColor = vec4(uColor, uAlpha * vA * 0.55); }`,
    });
    this.rain = new THREE.LineSegments(rg, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 5;
    // sand / snow: soft points
    const m = quality >= 2 ? 4000 : 2200;
    const ds = new Float32Array(m * 3), ph = new Float32Array(m);
    for (let i = 0; i < m; i++) { ds.set([Math.random(), Math.random(), Math.random()], i * 3); ph[i] = Math.random() * 6.28; }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(ds, 3));
    dg.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
    dg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.dustMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uVel: { value: new THREE.Vector3() }, uBox: { value: BOX }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color() }, uSize: { value: 1 }, uScale: { value: innerHeight } },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform vec3 uCam, uVel, uBox; uniform float uTime, uSize, uScale;
        varying float vA;
        void main() {
          vec3 p = position * uBox + uVel * uTime + vec3(sin(uTime * 1.3 + aPhase), 0.0, cos(uTime * 1.1 + aPhase)) * 1.5;
          vec3 local = mod(p - uCam, uBox) - uBox * 0.5;
          vec4 mv = viewMatrix * vec4(uCam + local, 1.0);
          float r = length(local);
          // fade out far away and right at the lens so no flake ever fills the screen
          vA = (1.0 - smoothstep(18.0, 45.0, r)) * smoothstep(1.5, 4.0, r);
          gl_PointSize = clamp(uSize * uScale / max(2.0, -mv.z), 1.0, 14.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAlpha; uniform vec3 uColor; varying float vA;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.15, length(c));
          gl_FragColor = vec4(uColor, a * vA * uAlpha);
        }`,
    });
    this.dust = new THREE.Points(dg, this.dustMat);
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 5;
    this.group.add(this.rain, this.dust);
  }

  /** Blend the atmosphere toward the current front and move the precipitation. */
  update(cam: THREE.Vector3, thermal: boolean, renderer: THREE.WebGLRenderer) {
    const c = this.world.weather.cur;
    const w = this.world;
    const time = w.time;
    // precipitation
    const rainOn = c.rain > 0.02 && !thermal;
    this.rain.visible = rainOn;
    if (rainOn) {
      const u = this.rainMat.uniforms;
      u.uCam.value.copy(cam);
      u.uTime.value = time;
      u.uVel.value.set(w.windX * 0.8, -26, w.windZ * 0.8);
      u.uAlpha.value = c.rain;
    }
    const dustAmt = Math.max(c.sand, c.snow);
    this.dust.visible = dustAmt > 0.02 && !thermal;
    if (this.dust.visible) {
      const u = this.dustMat.uniforms;
      const sand = c.sand >= c.snow;
      u.uCam.value.copy(cam);
      u.uTime.value = time;
      u.uVel.value.set(w.windX * (sand ? 1.4 : 0.6), sand ? -0.6 : -2.2, w.windZ * (sand ? 1.4 : 0.6));
      u.uAlpha.value = dustAmt * (sand ? 0.5 : 0.9);
      u.uColor.value.copy(sand ? SAND : SNOW);
      u.uSize.value = sand ? 0.22 : 0.16;
      u.uScale.value = innerHeight;
    }
    // atmosphere: fog, sky and light pulled toward the front's colour
    const amt = Math.min(1, Math.max(c.rain, c.sand, c.snow, (c.cloud - this.base.cloud) / 0.7));
    const tint = c.sand >= Math.max(c.rain, c.snow) && c.sand > 0 ? SAND : c.snow > c.rain ? SNOW : SQUALL;
    const b = this.base;
    this.atm.fogColor.copy(b.fog).lerp(tint, amt * 0.85);
    this.atm.fogDensity = b.density * c.fog;
    this.atm.zenith.copy(b.zenith).lerp(tint, amt * 0.75);
    this.atm.horizon.copy(b.horizon).lerp(tint, amt * 0.8);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(this.atm.fogColor);
    fog.density = thermal ? this.atm.fogDensity * 0.35 : this.atm.fogDensity;
    (this.scene.background as THREE.Color).copy(this.atm.fogColor);
    const sky = (this.sky.material as THREE.ShaderMaterial).uniforms;
    sky.uCloud.value = Math.max(b.cloud, c.cloud);
    // lightning: a cold flash on sky and ambient
    const f = w.weather.flash;
    this.sun.intensity = b.sun * (1 - 0.7 * amt);
    this.hemi.intensity = b.hemi * (1 - 0.25 * amt) + f * 2.5;
    renderer.toneMappingExposure = b.exposure * (1 + 0.15 * amt) + f * 0.6;
    if (f > 0) this.atm.horizon.lerp(this.tmp.setRGB(0.85, 0.9, 1), f * 0.6);
  }

  /** Fog density the FLIR / particle materials should use right now. */
  get fogDensity() { return this.atm.fogDensity; }

  dispose() {
    this.rain.geometry.dispose();
    this.dust.geometry.dispose();
    this.rainMat.dispose();
    this.dustMat.dispose();
  }
}
