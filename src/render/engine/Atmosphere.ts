import * as THREE from 'three';
import type { TimeOfDay } from '../../data/maps';

export interface AtmosphereSettings {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  exposure: number;
  stars: number;
  cloudCover: number;
  waterDeep: THREE.Color;
  waterShallow: THREE.Color;
}

const dir = (elev: number, az: number) => new THREE.Vector3(Math.cos(elev) * Math.sin(az), Math.sin(elev), Math.cos(elev) * Math.cos(az)).normalize();
const C = (h: number) => new THREE.Color(h);

export function atmosphereFor(tod: TimeOfDay): AtmosphereSettings {
  switch (tod) {
    case 'dawn':
      return { sunDir: dir(0.12, 1.9), sunColor: C(0xffb27a), sunIntensity: 2.2, hemiSky: C(0x9fb0d0), hemiGround: C(0x4a3c34), hemiIntensity: 0.7,
        zenith: C(0x3b5a8a), horizon: C(0xf2b48a), fogColor: C(0xd9b3a0), fogDensity: 0.00011, exposure: 0.95, stars: 0.15, cloudCover: 0.35,
        waterDeep: C(0x1b3346), waterShallow: C(0x3d6a74) };
    case 'dusk':
      return { sunDir: dir(0.09, -2.2), sunColor: C(0xff9157), sunIntensity: 2.0, hemiSky: C(0x8a8fc0), hemiGround: C(0x40302a), hemiIntensity: 0.6,
        zenith: C(0x2a3f78), horizon: C(0xf08a5a), fogColor: C(0xc68e7a), fogDensity: 0.00012, exposure: 0.95, stars: 0.25, cloudCover: 0.4,
        waterDeep: C(0x182a40), waterShallow: C(0x37586a) };
    case 'storm':
      return { sunDir: dir(0.7, 0.6), sunColor: C(0xb8c2cc), sunIntensity: 0.9, hemiSky: C(0x8a949e), hemiGround: C(0x3a3c3c), hemiIntensity: 1.0,
        zenith: C(0x4a545e), horizon: C(0x8a949c), fogColor: C(0x7d878f), fogDensity: 0.00032, exposure: 1.0, stars: 0, cloudCover: 0.95,
        waterDeep: C(0x1d2a30), waterShallow: C(0x3c4e52) };
    case 'night':
      return { sunDir: dir(0.55, 2.6), sunColor: C(0x8fa6d6), sunIntensity: 0.32, hemiSky: C(0x2a3550), hemiGround: C(0x0c0d10), hemiIntensity: 0.35,
        zenith: C(0x050913), horizon: C(0x1a2236), fogColor: C(0x10151f), fogDensity: 0.00016, exposure: 1.25, stars: 1, cloudCover: 0.2,
        waterDeep: C(0x050a12), waterShallow: C(0x0e1a24) };
    case 'noon':
    default:
      return { sunDir: dir(1.05, 0.7), sunColor: C(0xfff3e0), sunIntensity: 3.0, hemiSky: C(0xbfd6f2), hemiGround: C(0x6b5a44), hemiIntensity: 0.9,
        zenith: C(0x2f6db5), horizon: C(0xc4d8e8), fogColor: C(0xbcd0de), fogDensity: 0.000085, exposure: 0.9, stars: 0, cloudCover: 0.3,
        waterDeep: C(0x0d3a52), waterShallow: C(0x2a8a8c) };
  }
}

/** Procedural sky dome: gradient + sun disc + Mie glow + fbm clouds + stars. */
export function makeSky(a: AtmosphereSettings) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: a.zenith }, uHorizon: { value: a.horizon }, uSunDir: { value: a.sunDir }, uSunColor: { value: a.sunColor },
      uStars: { value: a.stars }, uCloud: { value: a.cloudCover }, uTime: { value: 0 }, uThermal: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith, uHorizon, uSunDir, uSunColor;
      uniform float uStars, uCloud, uTime, uThermal;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(max(h, 0.0), 0.55));
        col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.2, h));
        float sd = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * (pow(sd, 900.0) * 18.0 + pow(sd, 12.0) * 0.35 + pow(sd, 3.0) * 0.08);
        // clouds on a virtual plane
        if (d.y > 0.01) {
          vec2 uv = d.xz / (d.y + 0.08) * 1.6 + vec2(uTime * 0.004, uTime * 0.002);
          float c = fbm(uv);
          float cov = smoothstep(1.0 - uCloud, 1.15 - uCloud * 0.5, c);
          vec3 cc = mix(uHorizon * 1.05, vec3(1.0), 0.55) * (0.6 + 0.6 * sd) + uSunColor * pow(sd, 6.0) * 0.3;
          col = mix(col, cc * (0.75 + 0.25 * uCloud) * (1.0 - uCloud * 0.35), cov * smoothstep(0.01, 0.15, d.y) * 0.9);
          // stars
          vec2 sp = floor(d.xz / (d.y + 0.3) * 260.0);
          float st = step(0.997, hash(sp)) * uStars * (1.0 - cov);
          col += vec3(st);
        }
        if (uThermal > 0.5) { float t = 0.08 + 0.05 * (1.0 - h); col = vec3(t); }
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}
