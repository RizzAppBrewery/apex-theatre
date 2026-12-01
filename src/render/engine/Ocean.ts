import * as THREE from 'three';
import type { WaveField } from '../../sim/vehicles/naval/waves';
import type { AtmosphereSettings } from './Atmosphere';

/**
 * GPU Gerstner ocean using the exact wave set the CPU buoyancy samples, so hulls ride the visible swell.
 * Near grid follows the camera (snapped to cell size to avoid swimming); amplitude fades with distance.
 * Shoreline depth & foam come from the terrain heightmap texture.
 */
export class Ocean {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private cell: number;

  constructor(waves: WaveField, atm: AtmosphereSettings, heightTex: THREE.DataTexture, extent: number, quality: number) {
    const res = quality >= 3 ? 256 : quality >= 2 ? 192 : 128;
    const size = 5000;
    this.cell = size / res;
    // concentric: dense centre grid + coarse far ring merged as one mesh via vertex density warp
    const geo = new THREE.PlaneGeometry(1, 1, res, res);
    geo.rotateX(-Math.PI / 2);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      // warp: uniform near centre, exponential to the horizon at the edges
      const x = p.getX(i) * 2, z = p.getZ(i) * 2; // -1..1
      const warp = (v: number) => Math.sign(v) * (Math.abs(v) < 0.6 ? Math.abs(v) * size * 0.5 : size * 0.3 + Math.pow((Math.abs(v) - 0.6) / 0.4, 3) * 40000);
      p.setX(i, warp(x));
      p.setZ(i, warp(z));
    }
    geo.computeBoundingSphere();
    geo.boundingSphere!.radius = 1e6;
    const w = waves.waves;
    const uWaves = w.map((x) => new THREE.Vector4(Math.cos(x.dir), Math.sin(x.dir), x.amp, x.len));
    const uSteep = w.map((x) => x.steep);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uWaves: { value: uWaves }, uSteep: { value: uSteep }, uCount: { value: w.length },
        uSunDir: { value: atm.sunDir }, uSunColor: { value: atm.sunColor }, uZenith: { value: atm.zenith }, uHorizon: { value: atm.horizon },
        uDeep: { value: atm.waterDeep }, uShallow: { value: atm.waterShallow }, uFogColor: { value: atm.fogColor }, uFogDensity: { value: atm.fogDensity },
        uHeight: { value: heightTex }, uExtent: { value: extent }, uThermal: { value: 0 }, uCam: { value: new THREE.Vector3() },
      },
      vertexShader: /* glsl */ `
        uniform float uTime; uniform vec4 uWaves[4]; uniform float uSteep[4]; uniform int uCount; uniform vec3 uCam;
        varying vec3 vWPos; varying vec3 vNormal; varying float vFoam;
        void main() {
          vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
          float fade = 1.0 - smoothstep(1500.0, 6000.0, length(p.xz - uCam.xz));
          vec3 d = vec3(0.0); vec3 n = vec3(0.0, 1.0, 0.0);
          float jac = 0.0;
          for (int i = 0; i < 4; i++) {
            if (i >= uCount) break;
            vec4 wv = uWaves[i];
            float k = 6.2831853 / wv.w;
            float c = sqrt(9.81 / k);
            float f = k * (wv.x * p.x + wv.y * p.z - c * uTime);
            float q = uSteep[i] / (k * wv.z * float(uCount));
            float A = wv.z * fade;
            d.x += q * A * wv.x * cos(f);
            d.z += q * A * wv.y * cos(f);
            d.y += A * sin(f);
            n.x -= wv.x * k * A * cos(f);
            n.z -= wv.y * k * A * cos(f);
            n.y -= q * k * A * sin(f);
            jac += q * k * A * sin(f);
          }
          p += d;
          vWPos = p;
          vNormal = normalize(n);
          vFoam = clamp(jac * 1.6 - 0.35, 0.0, 1.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uDeep, uShallow, uFogColor, uCam;
        uniform float uFogDensity, uExtent, uThermal, uTime;
        uniform sampler2D uHeight;
        varying vec3 vWPos; varying vec3 vNormal; varying float vFoam;
        float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n2(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
          return mix(mix(h2(i), h2(i+vec2(1,0)), u.x), mix(h2(i+vec2(0,1)), h2(i+vec2(1,1)), u.x), u.y); }
        void main() {
          vec3 V = normalize(uCam - vWPos);
          float dist = length(uCam - vWPos);
          // micro-normal ripples
          vec2 rp = vWPos.xz * 0.35 + vec2(uTime * 0.6, uTime * 0.4);
          vec3 N = normalize(vNormal + vec3(n2(rp) - 0.5, 0.0, n2(rp + 17.3) - 0.5) * 0.25 * (1.0 - smoothstep(50.0, 600.0, dist)));
          vec2 huv = (vWPos.xz + uExtent) / (2.0 * uExtent);
          float ground = (huv.x > 0.0 && huv.x < 1.0 && huv.y > 0.0 && huv.y < 1.0) ? texture2D(uHeight, huv).r : -40.0;
          float depth = max(vWPos.y - ground, 0.0);
          float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
          vec3 R = reflect(-V, N);
          vec3 sky = mix(uHorizon, uZenith, pow(max(R.y, 0.0), 0.5));
          vec3 water = mix(uShallow, uDeep, smoothstep(0.5, 18.0, depth));
          vec3 col = mix(water, sky, fres);
          float spec = pow(max(dot(R, normalize(uSunDir)), 0.0), 220.0);
          col += uSunColor * spec * 3.0;
          float shore = 1.0 - smoothstep(0.0, 1.6, depth);
          float foam = max(vFoam, shore * (0.6 + 0.4 * n2(vWPos.xz * 0.2 + uTime)));
          col = mix(col, vec3(0.92, 0.95, 0.97), clamp(foam, 0.0, 1.0) * 0.75);
          float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
          col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));
          if (uThermal > 0.5) col = vec3(0.04 + foam * 0.05 + fres * 0.05);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  update(time: number, cam: THREE.Vector3) {
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uCam.value.copy(cam);
    this.mesh.position.set(Math.round(cam.x / this.cell) * this.cell, 0, Math.round(cam.z / this.cell) * this.cell);
  }
}
