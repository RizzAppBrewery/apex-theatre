import * as THREE from 'three';

/**
 * Pooled GPU point-sprite particle system (one draw call per blend mode, zero allocations per frame).
 * Procedural soft sprites, size/colour/alpha over life, drag, buoyancy and a thermal output mode.
 */
export class ParticleLayer {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  private cap: number;
  private n = 0;
  private pos: Float32Array; private vel: Float32Array; private life: Float32Array; private max: Float32Array;
  private s0: Float32Array; private s1: Float32Array; private c0: Float32Array; private c1: Float32Array;
  private a0: Float32Array; private drag: Float32Array; private grav: Float32Array; private heat: Float32Array;
  private gPos: Float32Array; private gCol: Float32Array; private gSize: Float32Array; private gHeat: Float32Array;
  private geo: THREE.BufferGeometry;

  constructor(cap: number, additive: boolean) {
    this.cap = cap;
    const f = (k: number) => new Float32Array(cap * k);
    this.pos = f(3); this.vel = f(3); this.life = f(1); this.max = f(1); this.s0 = f(1); this.s1 = f(1);
    this.c0 = f(3); this.c1 = f(3); this.a0 = f(1); this.drag = f(1); this.grav = f(1); this.heat = f(1);
    this.gPos = f(3); this.gCol = f(4); this.gSize = f(1); this.gHeat = f(1);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.gPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('pcolor', new THREE.BufferAttribute(this.gCol, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('psize', new THREE.BufferAttribute(this.gSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('pheat', new THREE.BufferAttribute(this.gHeat, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 600 }, uThermal: { value: 0 }, uFogColor: { value: new THREE.Color() }, uFogDensity: { value: 0.0001 } },
      vertexShader: /* glsl */ `
        attribute vec4 pcolor; attribute float psize; attribute float pheat;
        uniform float uScale;
        varying vec4 vCol; varying float vHeat; varying float vDist;
        void main() {
          vCol = pcolor; vHeat = pheat;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vDist = -mv.z;
          gl_PointSize = clamp(psize * uScale / max(-mv.z, 0.5), 1.0, 512.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uThermal; uniform vec3 uFogColor; uniform float uFogDensity;
        varying vec4 vCol; varying float vHeat; varying float vDist;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float r = length(q) * 2.0;
          if (r > 1.0) discard;
          float soft = pow(1.0 - r, 1.6);
          vec3 c = vCol.rgb;
          ${additive ? '' : 'float fog = 1.0 - exp(-uFogDensity * uFogDensity * vDist * vDist); c = mix(c, uFogColor, clamp(fog, 0.0, 1.0));'}
          if (uThermal > 0.5) c = vec3(clamp(vHeat, 0.0, 1.2));
          gl_FragColor = vec4(c, vCol.a * soft);
        }`,
    });
    this.points = new THREE.Points(this.geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size0: number, size1: number,
    col0: number, col1: number, alpha: number, drag = 0.5, grav = 0, heat = 0) {
    let i = this.n;
    if (i >= this.cap) {
      // recycle the oldest-ish slot
      i = (Math.random() * this.cap) | 0;
    } else this.n++;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.life[i] = 0; this.max[i] = life; this.s0[i] = size0; this.s1[i] = size1;
    this.c0[i3] = ((col0 >> 16) & 255) / 255; this.c0[i3 + 1] = ((col0 >> 8) & 255) / 255; this.c0[i3 + 2] = (col0 & 255) / 255;
    this.c1[i3] = ((col1 >> 16) & 255) / 255; this.c1[i3 + 1] = ((col1 >> 8) & 255) / 255; this.c1[i3 + 2] = (col1 & 255) / 255;
    this.a0[i] = alpha; this.drag[i] = drag; this.grav[i] = grav; this.heat[i] = heat;
  }

  update(dt: number) {
    let n = this.n;
    for (let i = 0; i < n; i++) {
      this.life[i] += dt;
      if (this.life[i] >= this.max[i]) {
        // swap-remove
        const last = --n;
        if (i !== last) this.copy(last, i);
        i--;
        continue;
      }
      const i3 = i * 3;
      const d = 1 - this.drag[i] * dt;
      this.vel[i3] *= d; this.vel[i3 + 1] = this.vel[i3 + 1] * d + this.grav[i] * dt; this.vel[i3 + 2] *= d;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const t = this.life[i] / this.max[i];
      this.gPos[i3] = this.pos[i3]; this.gPos[i3 + 1] = this.pos[i3 + 1]; this.gPos[i3 + 2] = this.pos[i3 + 2];
      const i4 = i * 4;
      this.gCol[i4] = this.c0[i3] + (this.c1[i3] - this.c0[i3]) * t;
      this.gCol[i4 + 1] = this.c0[i3 + 1] + (this.c1[i3 + 1] - this.c0[i3 + 1]) * t;
      this.gCol[i4 + 2] = this.c0[i3 + 2] + (this.c1[i3 + 2] - this.c0[i3 + 2]) * t;
      // fade in fast, fade out over the last 60 %
      this.gCol[i4 + 3] = this.a0[i] * Math.min(1, t * 12) * (t > 0.4 ? 1 - (t - 0.4) / 0.6 : 1);
      this.gSize[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t);
      this.gHeat[i] = this.heat[i] * (1 - t * 0.7);
    }
    this.n = n;
    this.geo.setDrawRange(0, n);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.pcolor as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.psize as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.pheat as THREE.BufferAttribute).needsUpdate = true;
  }

  private copy(from: number, to: number) {
    const f3 = from * 3, t3 = to * 3;
    for (let k = 0; k < 3; k++) {
      this.pos[t3 + k] = this.pos[f3 + k]; this.vel[t3 + k] = this.vel[f3 + k];
      this.c0[t3 + k] = this.c0[f3 + k]; this.c1[t3 + k] = this.c1[f3 + k];
    }
    this.life[to] = this.life[from]; this.max[to] = this.max[from]; this.s0[to] = this.s0[from]; this.s1[to] = this.s1[from];
    this.a0[to] = this.a0[from]; this.drag[to] = this.drag[from]; this.grav[to] = this.grav[from]; this.heat[to] = this.heat[from];
  }

  get count() { return this.n; }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
}

/** Tracer line segments rebuilt from the live projectile pool each frame. */
export class Tracers {
  readonly lines: THREE.LineSegments;
  private pos: Float32Array;
  private col: Float32Array;
  private geo: THREE.BufferGeometry;
  readonly material: THREE.ShaderMaterial;
  constructor(readonly cap = 1400) {
    this.pos = new Float32Array(cap * 6);
    this.col = new Float32Array(cap * 8);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('tcolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uThermal: { value: 0 } },
      vertexShader: `attribute vec4 tcolor; varying vec4 vC; void main(){ vC = tcolor; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform float uThermal; varying vec4 vC; void main(){ vec3 c = uThermal > 0.5 ? vec3(1.0) : vC.rgb; gl_FragColor = vec4(c, vC.a); }`,
    });
    this.lines = new THREE.LineSegments(this.geo, this.material);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 4;
  }
  begin() { this.n = 0; }
  private n = 0;
  push(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: number, alpha: number) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    const p = i * 6;
    this.pos[p] = ax; this.pos[p + 1] = ay; this.pos[p + 2] = az; this.pos[p + 3] = bx; this.pos[p + 4] = by; this.pos[p + 5] = bz;
    const r = ((color >> 16) & 255) / 255 * 2.2, g = ((color >> 8) & 255) / 255 * 2.0, b = (color & 255) / 255 * 1.6;
    const c = i * 8;
    this.col[c] = r * 0.4; this.col[c + 1] = g * 0.4; this.col[c + 2] = b * 0.4; this.col[c + 3] = 0;
    this.col[c + 4] = r; this.col[c + 5] = g; this.col[c + 6] = b; this.col[c + 7] = alpha;
  }
  end() {
    this.geo.setDrawRange(0, this.n * 2);
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.tcolor as THREE.BufferAttribute).needsUpdate = true;
  }
}
