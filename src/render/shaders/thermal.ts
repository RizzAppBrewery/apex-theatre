import * as THREE from 'three';

/**
 * Thermal (FLIR) surface material. Reads the per-vertex `heat` attribute baked into every procedural
 * model (engines, exhausts, barrels hot) and terrain (sun-soaked slopes warm, water cold).
 * Supports InstancedMesh via three's instancing chunks.
 */
export function makeThermalMaterial(base = 0.1) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uBase: { value: base }, uTime: { value: 0 }, uFogDensity: { value: 0.0001 } },
    defaultAttributeValues: { heat: 0 } as any,
    vertexShader: /* glsl */ `
      #include <common>
      attribute float heat;
      varying float vHeat;
      varying float vFacing;
      varying float vDist;
      void main() {
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        #include <project_vertex>
        vHeat = heat;
        vec3 n = normalize(transformedNormal);
        vFacing = abs(n.z);
        vDist = -mvPosition.z;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uBase, uFogDensity;
      varying float vHeat;
      varying float vFacing;
      varying float vDist;
      void main() {
        float t = uBase + vHeat * 0.85 + vFacing * 0.06;
        // atmospheric attenuation of IR toward ambient
        float att = 1.0 - exp(-uFogDensity * 0.6 * vDist);
        t = mix(t, 0.12, clamp(att, 0.0, 0.85));
        gl_FragColor = vec4(vec3(clamp(t, 0.0, 1.2)), 1.0);
      }`,
  });
  // geometry without a per-vertex heat attribute (terrain props, buildings) reads as ambient
  (m as any).defaultAttributeValues = { ...(m as any).defaultAttributeValues, heat: [0] };
  return m;
}

/** Full-screen FLIR post pass: polarity, gain, sensor noise, bloom-ish halo, scanlines, vignette, tint. */
export function makeFlirPost() {
  const mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tDiffuse: { value: null as THREE.Texture | null },
      uPolarity: { value: 0 }, // 0 white-hot, 1 black-hot
      uTint: { value: new THREE.Color(0xffffff) },
      uTime: { value: 0 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uGain: { value: 1.15 },
    },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform float uPolarity, uTime, uGain; uniform vec3 uTint; uniform vec2 uRes;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec2 px = 1.0 / uRes;
        float c = texture2D(tDiffuse, vUv).r;
        // cheap 4-tap blur for detector softness + halo around hot spots
        float b = (texture2D(tDiffuse, vUv + vec2(px.x * 1.5, 0.0)).r + texture2D(tDiffuse, vUv - vec2(px.x * 1.5, 0.0)).r
                 + texture2D(tDiffuse, vUv + vec2(0.0, px.y * 1.5)).r + texture2D(tDiffuse, vUv - vec2(0.0, px.y * 1.5)).r) * 0.25;
        float halo = max(b - 0.7, 0.0) * 0.8;
        float v = mix(c, b, 0.35) + halo;
        v = (v - 0.12) * uGain + 0.12;
        float n = hash(vUv * uRes + fract(uTime * 37.0) * 91.0) - 0.5;
        v += n * 0.06;
        v += sin(vUv.y * uRes.y * 1.5) * 0.012;
        v = mix(v, 1.0 - v, uPolarity);
        vec2 q = vUv - 0.5;
        v *= 1.0 - dot(q, q) * 0.9;
        gl_FragColor = vec4(clamp(v, 0.0, 1.0) * uTint, 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return { mat, scene, cam };
}
