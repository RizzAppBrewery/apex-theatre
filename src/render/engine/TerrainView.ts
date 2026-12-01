import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Terrain } from '../../sim/world/Terrain';
import { Rng, clamp } from '../../core/math';

const _c = new THREE.Color(), _a = new THREE.Color(), _b = new THREE.Color();

/** Detail-noise injection shared by terrain (adds close-range texture variation without textures). */
function terrainDetail(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        float th(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
          return mix(mix(th(i), th(i+vec2(1,0)), u.x), mix(th(i+vec2(0,1)), th(i+vec2(1,1)), u.x), u.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float dn = tn(vWPos.xz * 0.35) * 0.5 + tn(vWPos.xz * 1.7) * 0.3 + tn(vWPos.xz * 0.05) * 0.4;
        diffuseColor.rgb *= 0.78 + dn * 0.38;`);
  };
}

export class TerrainView {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  readonly outer: THREE.Mesh;
  readonly buildings: THREE.InstancedMesh | null = null;
  readonly trees: THREE.InstancedMesh | null = null;
  readonly props: THREE.Mesh | null = null;
  readonly material: THREE.MeshStandardMaterial;
  readonly heightTex: THREE.DataTexture;

  constructor(readonly T: Terrain, quality: number) {
    const map = T.map;
    const step = quality >= 2 ? 2 : 3;
    const n = Math.floor((T.N - 1) / step) + 1;
    const size = T.extent * 2;
    const geo = new THREE.PlaneGeometry(size, size, n - 1, n - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const heat = new Float32Array(pos.count);
    const nrm = { x: 0, y: 1, z: 0 };
    const [cLow, cMid, cHigh, cCliff] = map.palette;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = T.heightAt(x, z);
      pos.setY(i, h);
      T.normalAt(x, z, nrm);
      const slope = 1 - nrm.y;
      const t = clamp(h / 180, 0, 1);
      _a.setHex(cLow).lerp(_b.setHex(cMid), clamp(t * 2, 0, 1));
      if (t > 0.5) _a.lerp(_b.setHex(cHigh), (t - 0.5) * 2);
      _c.copy(_a).lerp(_b.setHex(cCliff), clamp((slope - 0.12) * 4, 0, 1));
      // beaches / wet sand / seabed
      if (h < 3 && h > -1.5) _c.lerp(_b.setHex(map.kind === 'fjord' ? 0x6b6a5e : 0xd8c9a0), 0.55);
      if (h <= -1.5) _c.lerp(_b.setHex(0x8a8060), 0.5).multiplyScalar(0.8);
      if (h > map.snowLine + T.noise.noise(x / 120, z / 120) * 40 && slope < 0.5) _c.lerp(_b.setHex(0xeef2f5), 0.85);
      // road strips in littoral/metro (highway) and flattened capture zones
      for (const p of map.points) if (p.domain === 'ground' && Math.hypot(x - p.x, z - p.z) < p.r) _c.lerp(_b.setHex(0x6e675c), 0.35);
      cols[i * 3] = _c.r; cols[i * 3 + 1] = _c.g; cols[i * 3 + 2] = _c.b;
      heat[i] = h < 0 ? 0.0 : 0.08 + clamp(nrm.y * 0.08 + nrm.x * 0.06, 0, 0.2);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.setAttribute('heat', new THREE.BufferAttribute(heat, 1));
    geo.computeVertexNormals();
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    terrainDetail(this.material);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);

    // distant scenery skirt (raw noise beyond the grid, pushed under the inner mesh)
    const og = new THREE.PlaneGeometry(60000, 60000, 96, 96);
    og.rotateX(-Math.PI / 2);
    const op = og.getAttribute('position') as THREE.BufferAttribute;
    const oc = new Float32Array(op.count * 3);
    for (let i = 0; i < op.count; i++) {
      const x = op.getX(i), z = op.getZ(i);
      const inside = Math.abs(x) < T.extent - 200 && Math.abs(z) < T.extent - 200;
      let h = inside ? -60 : T.raw(x, z);
      if (!inside && map.kind === 'alpine') h = Math.max(h, 40 + Math.abs(z) * 0.08);
      op.setY(i, h);
      _c.setHex(h > map.snowLine ? 0xe8edf0 : cMid).multiplyScalar(0.85);
      oc[i * 3] = _c.r; oc[i * 3 + 1] = _c.g; oc[i * 3 + 2] = _c.b;
    }
    og.setAttribute('color', new THREE.BufferAttribute(oc, 3));
    og.computeVertexNormals();
    this.outer = new THREE.Mesh(og, this.material);
    this.group.add(this.outer);

    // heightmap texture for ocean depth/foam
    const hm = new Float32Array(T.N * T.N);
    hm.set(T.heights);
    this.heightTex = new THREE.DataTexture(hm, T.N, T.N, THREE.RedFormat, THREE.FloatType);
    this.heightTex.minFilter = this.heightTex.magFilter = THREE.LinearFilter;
    this.heightTex.needsUpdate = true;

    // buildings
    if (T.buildings.length) {
      const bg = new THREE.BoxGeometry(1, 1, 1);
      bg.translate(0, 0.5, 0);
      const bh = new Float32Array(bg.getAttribute('position').count).fill(0.25);
      bg.setAttribute('heat', new THREE.BufferAttribute(bh, 1));
      const bm = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.1 });
      bm.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP; varying vec3 vLN;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = position * vec3(instanceMatrix[0][0], instanceMatrix[1][1], instanceMatrix[2][2]); vLN = normal;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP; varying vec3 vLN; uniform float uNight;')
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            float side = 1.0 - abs(vLN.y);
            vec2 g = vec2(vLP.x + vLP.z, vLP.y);
            vec2 cell = fract(g / vec2(3.2, 3.4));
            float win = step(0.25, cell.x) * step(cell.x, 0.75) * step(0.3, cell.y) * step(cell.y, 0.8) * side * step(1.5, vLP.y);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45 + vec3(0.05, 0.08, 0.1), win * 0.8);
            float lit = step(0.55, fract(sin(dot(floor(g / vec2(3.2, 3.4)), vec2(12.9, 78.2))) * 43758.5));
            totalEmissiveRadiance += vec3(1.0, 0.75, 0.45) * win * lit * uNight * 0.9;`);
        sh.uniforms.uNight = { value: (bm as any).userData.night ?? 0 };
        (bm as any).userData.shader = sh;
      };
      const im = new THREE.InstancedMesh(bg, bm, T.buildings.length);
      const m = new THREE.Matrix4();
      const rng = new Rng(5);
      T.buildings.forEach((b, i) => {
        const y = T.heightAt(b.x, b.z) - 1;
        m.compose(new THREE.Vector3(b.x, y, b.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.rot), new THREE.Vector3(b.w, b.h + 1, b.d));
        im.setMatrixAt(i, m);
        im.setColorAt(i, _c.setHSL(0.08 + rng.range(-0.04, 0.05), rng.range(0.03, 0.12), rng.range(0.45, 0.75)));
      });
      im.castShadow = im.receiveShadow = true;
      this.buildings = im;
      this.group.add(im);
    }

    // vegetation
    if (map.kind !== 'littoral') {
      const trunk = new THREE.CylinderGeometry(0.25, 0.35, 3, 5).toNonIndexed(); trunk.translate(0, 1.5, 0);
      const crown = new THREE.ConeGeometry(2.4, 8, 6).toNonIndexed(); crown.translate(0, 6.5, 0);
      const paint = (g: THREE.BufferGeometry, hex: number, h: number) => {
        const n = g.getAttribute('position').count;
        const c = new Float32Array(n * 3); _c.setHex(hex);
        for (let i = 0; i < n; i++) { c[i * 3] = _c.r; c[i * 3 + 1] = _c.g; c[i * 3 + 2] = _c.b; }
        g.setAttribute('color', new THREE.BufferAttribute(c, 3));
        g.setAttribute('heat', new THREE.BufferAttribute(new Float32Array(n).fill(h), 1));
        g.deleteAttribute('uv');
      };
      paint(trunk, 0x3b2c20, 0.12); paint(crown, map.kind === 'metro' ? 0x3a5a2a : 0x26402a, 0.1);
      const tg = mergeGeometries([trunk, crown])!;
      const count = quality >= 2 ? 4000 : 1800;
      const im = new THREE.InstancedMesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), count);
      const rng = new Rng(map.seed + 11);
      const m = new THREE.Matrix4();
      let placed = 0;
      for (let tries = 0; tries < count * 6 && placed < count; tries++) {
        const x = rng.range(-T.extent * 0.9, T.extent * 0.9), z = rng.range(-T.extent * 0.9, T.extent * 0.9);
        const h = T.heightAt(x, z);
        if (h < 3 || h > map.snowLine - 20) continue;
        T.normalAt(x, z, nrm);
        if (nrm.y < 0.85) continue;
        if (T.noise.fbm(x / 600, z / 600, 3) < 0.05) continue; // forest clusters
        if (map.points.some((p) => Math.hypot(p.x - x, p.z - z) < p.r * 1.3)) continue;
        if (T.buildingTopAt(x, z) > -Infinity) continue;
        const s = rng.range(0.7, 1.4);
        m.compose(new THREE.Vector3(x, h - 0.3, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, 6.28)), new THREE.Vector3(s, s * rng.range(0.9, 1.3), s));
        im.setMatrixAt(placed++, m);
      }
      im.count = placed;
      im.castShadow = true;
      this.trees = im;
      this.group.add(im);
    }

    // harbor cranes / radar masts as landmark props
    const props: THREE.BufferGeometry[] = [];
    const addProp = (g: THREE.BufferGeometry, x: number, y: number, z: number, hex: number, ry = 0) => {
      g = g.index ? g.toNonIndexed() : g;
      g.deleteAttribute('uv');
      g.rotateY(ry); g.translate(x, y, z);
      const n = g.getAttribute('position').count;
      const c = new Float32Array(n * 3); _c.setHex(hex);
      for (let i = 0; i < n; i++) { c[i * 3] = _c.r; c[i * 3 + 1] = _c.g; c[i * 3 + 2] = _c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.setAttribute('heat', new THREE.BufferAttribute(new Float32Array(n).fill(0.2), 1));
      props.push(g);
    };
    const crane = (x: number, z: number, ry: number) => {
      const y = T.heightAt(x, z);
      for (const [dx, dz] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) addProp(new THREE.BoxGeometry(1.2, 38, 1.2), x + dx, y + 19, z + dz, 0xc0452c, 0);
      addProp(new THREE.BoxGeometry(14, 6, 14), x, y + 40, z, 0xc0452c);
      addProp(new THREE.BoxGeometry(3, 3, 70), x, y + 44, z + 20, 0xd05a2c, ry);
      addProp(new THREE.BoxGeometry(5, 5, 7), x, y + 46, z, 0x3c4248);
    };
    if (map.kind === 'metro') for (let i = 0; i < 6; i++) crane(-1400 + i * 260, 1130 + T.noise.noise(i, 3) * 40, 0);
    if (map.kind === 'littoral') { crane(-650, -1450, Math.PI / 2); crane(-650, -1250, Math.PI / 2); }
    for (const p of map.points) if (/Radar|Relay|SAM/.test(p.name)) {
      const y = T.heightAt(p.x, p.z);
      addProp(new THREE.CylinderGeometry(1.2, 2, 30, 8), p.x + 40, y + 15, p.z + 30, 0xb8bcbe);
      addProp(new THREE.SphereGeometry(7, 14, 10), p.x + 40, y + 34, p.z + 30, 0xeceeef);
    }
    if (props.length) {
      const pm = new THREE.Mesh(mergeGeometries(props)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 }));
      pm.castShadow = true;
      this.props = pm;
      this.group.add(pm);
    }
  }

  setNight(n: number) {
    const sh = (this.buildings?.material as any)?.userData?.shader;
    if (sh) sh.uniforms.uNight.value = n;
    if (this.buildings) ((this.buildings.material as any).userData.night = n);
  }
}
