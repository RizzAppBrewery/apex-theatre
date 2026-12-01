import * as THREE from 'three';
import type { World } from '../../sim/world/World';
import { ParticleLayer, Tracers } from './Particles';
import type { UnitViews } from '../engine/UnitViews';

const R = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * Battlefield VFX director: subscribes to sim events and per-frame state to drive pooled particles,
 * tracers and a small pool of muzzle/explosion point lights.
 */
export class Effects {
  readonly smoke: ParticleLayer;
  readonly glow: ParticleLayer;
  readonly tracers: Tracers;
  readonly group = new THREE.Group();
  private lights: THREE.PointLight[] = [];
  private lightLife: number[] = [];
  private unsub: (() => void)[] = [];
  private _v = new THREE.Vector3();
  private _f = new THREE.Vector3();
  shake = 0;
  focus = new THREE.Vector3();
  scale: number;

  constructor(readonly world: World, readonly views: UnitViews, quality: number) {
    this.scale = quality >= 2 ? 1 : 0.6;
    this.smoke = new ParticleLayer(quality >= 2 ? 6000 : 3000, false);
    this.glow = new ParticleLayer(quality >= 2 ? 3000 : 1500, true);
    this.tracers = new Tracers(1400);
    this.group.add(this.smoke.points, this.glow.points, this.tracers.lines);
    const nl = quality >= 2 ? 4 : 2;
    for (let i = 0; i < nl; i++) {
      const l = new THREE.PointLight(0xffa860, 0, 60, 2);
      this.lights.push(l); this.lightLife.push(0);
      this.group.add(l);
    }
    const bus = world.bus;
    this.unsub.push(bus.on('shot', ({ unit, weapon, pos, dir }) => {
      const big = weapon.caliber >= 76;
      const mp = this.views.muzzleWorld(unit, this._v) ? this._v : pos;
      const s = Math.min(3, weapon.caliber / 40);
      this.glow.emit(mp.x, mp.y, mp.z, dir.x * 20, dir.y * 20, dir.z * 20, 0.08, 1.5 * s, 3.5 * s, 0xffd08a, 0xff7a30, 1, 2, 0, 1.2);
      if (big || weapon.kind === 'gun') {
        for (let i = 0; i < 6 * this.scale; i++) this.smoke.emit(mp.x, mp.y, mp.z, dir.x * R(8, 30) + R(-3, 3), dir.y * R(8, 30) + R(0, 2), dir.z * R(8, 30) + R(-3, 3), R(1.5, 3), 1.2 * s, 6 * s, 0xc9c2b4, 0xa49c90, 0.45, 1.6, 0.6, 0.3);
        if (unit.domain === 'ground') for (let i = 0; i < 10 * this.scale; i++) {
          const a = Math.random() * Math.PI * 2;
          this.smoke.emit(unit.pos.x + Math.cos(a) * 3, unit.pos.y + 0.5, unit.pos.z + Math.sin(a) * 3, Math.cos(a) * R(4, 10), R(0.5, 2), Math.sin(a) * R(4, 10), R(1.5, 3), 2, 7, 0xb9a98a, 0x9c8e74, 0.35, 1.2, 0.2, 0.1);
        }
        this.flash(mp, 2.5 * s, 0.07);
        if (unit.isPlayer) this.shake = Math.max(this.shake, big ? 0.5 : 0.25);
      }
    }));
    this.unsub.push(bus.on('impact', ({ pos, kind, caliber }) => {
      const s = Math.max(0.4, Math.min(3, caliber / 40));
      if (kind === 'water') {
        for (let i = 0; i < 10 * s * this.scale; i++) this.smoke.emit(pos.x + R(-1, 1) * s, 0.3, pos.z + R(-1, 1) * s, R(-2, 2), R(8, 22) * Math.sqrt(s), R(-2, 2), R(1, 2.2), 0.8 * s, 3 * s, 0xf2f6f8, 0xdfe7ea, 0.7, 0.4, -9.8, 0);
      } else if (kind === 'ground' || kind === 'building') {
        for (let i = 0; i < 6 * s * this.scale; i++) this.smoke.emit(pos.x, pos.y + 0.3, pos.z, R(-4, 4), R(3, 10), R(-4, 4), R(1, 2.5), 0.7 * s, 4 * s, 0x8a7a62, 0x6d6252, 0.55, 1.2, -3, 0.05);
        this.glow.emit(pos.x, pos.y + 0.3, pos.z, 0, 2, 0, 0.1, 1.2 * s, 2 * s, 0xffc070, 0xff6020, 0.8, 1, 0, 0.8);
      } else {
        for (let i = 0; i < 8 * this.scale; i++) this.glow.emit(pos.x, pos.y, pos.z, R(-14, 14), R(-6, 14), R(-14, 14), R(0.2, 0.5), 0.35, 0.1, 0xfff0b0, 0xff8030, 1, 1, -9.8, 1);
        if (kind === 'armor') this.flash(pos, 1.2, 0.05);
      }
    }));
    this.unsub.push(bus.on('explosion', ({ pos, kg, water, air }) => {
      const s = Math.min(6, 0.8 + Math.cbrt(kg) * 1.4);
      this.flash(pos, s * 3, 0.15);
      if (water) {
        for (let i = 0; i < 26 * this.scale; i++) this.smoke.emit(pos.x + R(-2, 2) * s, 0.5, pos.z + R(-2, 2) * s, R(-3, 3) * s, R(10, 32) * Math.sqrt(s), R(-3, 3) * s, R(1.5, 3.5), s, s * 4, 0xf4f7f9, 0xd4dde2, 0.8, 0.3, -9.8, 0);
        for (let i = 0; i < 12 * this.scale; i++) this.glow.emit(pos.x, 1, pos.z, R(-6, 6), R(4, 14), R(-6, 6), 0.25, s * 1.2, s * 2.5, 0xffd090, 0xff6a20, 0.9, 1, 0, 1);
        return;
      }
      // fireball
      for (let i = 0; i < 18 * this.scale; i++) this.glow.emit(pos.x, pos.y, pos.z, R(-1, 1) * s * 6, R(-0.5, 1.5) * s * 6, R(-1, 1) * s * 6, R(0.25, 0.6), s * 1.2, s * 3, 0xffe2a0, 0xff4a10, 1, 3, 2, 1.2);
      // smoke column
      const dark = air ? 0x2a2622 : 0x3a332c;
      for (let i = 0; i < 22 * this.scale; i++) this.smoke.emit(pos.x + R(-1, 1) * s, pos.y + R(0, 1) * s, pos.z + R(-1, 1) * s, R(-1, 1) * s * 2.5, R(0.5, 3) * s, R(-1, 1) * s * 2.5, R(2.5, 6), s * 1.2, s * 5, dark, 0x58524c, 0.75, 1.1, air ? 0 : 1.2, 0.5);
      // debris sparks
      for (let i = 0; i < 14 * this.scale; i++) this.glow.emit(pos.x, pos.y, pos.z, R(-1, 1) * 30, R(5, 30), R(-1, 1) * 30, R(0.6, 1.4), 0.4, 0.2, 0xffc060, 0xff5010, 1, 0.3, -9.8, 1);
      if (!air) for (let i = 0; i < 10 * this.scale; i++) this.smoke.emit(pos.x, pos.y, pos.z, R(-1, 1) * s * 5, R(1, 3), R(-1, 1) * s * 5, R(2, 4), s, s * 4, 0x9a8a70, 0x7f7462, 0.5, 1.5, 0, 0.1);
      if (pos.distanceTo(this.focus) < 120) this.shake = Math.max(this.shake, Math.min(1.5, kg / 10));
    }));
    this.unsub.push(bus.on('missileLaunch', ({ m }) => {
      for (let i = 0; i < 12 * this.scale; i++) this.smoke.emit(m.pos.x, m.pos.y, m.pos.z, R(-5, 5), R(-2, 5), R(-5, 5), R(1.5, 3), 1.5, 6, 0xd8d4cc, 0xb8b4ac, 0.6, 1.2, 0.5, 0.4);
      this.flash(m.pos, 3, 0.1);
    }));
    this.unsub.push(bus.on('intercept', ({ pos }) => {
      this.flash(pos, 6, 0.12);
      for (let i = 0; i < 10; i++) this.glow.emit(pos.x, pos.y, pos.z, R(-20, 20), R(-20, 20), R(-20, 20), 0.4, 2, 5, 0xffe0a0, 0xff6020, 1, 2, 0, 1);
      for (let i = 0; i < 8; i++) this.smoke.emit(pos.x, pos.y, pos.z, R(-4, 4), R(-4, 4), R(-4, 4), 3, 2, 8, 0x3a3632, 0x5a5550, 0.6, 1, 0, 0.3);
    }));
    this.unsub.push(bus.on('aps', ({ pos }) => {
      this.flash(pos, 4, 0.08);
      for (let i = 0; i < 16; i++) this.glow.emit(pos.x, pos.y, pos.z, R(-25, 25), R(-5, 20), R(-25, 25), 0.25, 0.4, 0.2, 0xfff0c0, 0xff7020, 1, 1, -9.8, 1);
    }));
    this.unsub.push(bus.on('smoke', ({ cloud }) => {
      for (let i = 0; i < 40; i++) this.smoke.emit(cloud.pos.x + R(-6, 6), cloud.pos.y + R(-2, 4), cloud.pos.z + R(-6, 6), R(-3, 3), R(0, 1.5), R(-3, 3), R(18, 28), 6, cloud.r * 0.9, 0xd0d2d0, 0xbcbfbd, 0.85, 0.4, 0, 0.35);
    }));
  }

  private flash(p: THREE.Vector3, intensity: number, life: number) {
    // reuse the light with the least remaining life
    let k = 0;
    for (let i = 1; i < this.lights.length; i++) if (this.lightLife[i] < this.lightLife[k]) k = i;
    const l = this.lights[k];
    l.position.copy(p);
    l.intensity = intensity * 800;
    l.distance = 30 + intensity * 15;
    this.lightLife[k] = life;
  }

  private emitAcc = 0;
  update(dt: number) {
    const w = this.world;
    for (let i = 0; i < this.lights.length; i++) {
      this.lightLife[i] -= dt;
      if (this.lightLife[i] <= 0) this.lights[i].intensity = 0;
    }
    this.emitAcc += dt;
    const tick = this.emitAcc > 1 / 30;
    if (tick) this.emitAcc = 0;
    // missiles: smoke trail + motor glow
    for (let i = 0; i < w.missiles.count; i++) {
      const m = w.missiles.items[i];
      if (!m.alive) continue;
      const boost = m.time < m.spec.boostTime || m.spec.range < 12000 || m.spec.seaSkim;
      this.glow.emit(m.pos.x, m.pos.y, m.pos.z, 0, 0, 0, 0.06, m.weapon.kind === 'bomb' ? 0 : 1.6, 0.8, 0xfff2c0, 0xff8a30, boost ? 1 : 0.4, 0, 0, 1.2);
      if (tick && boost && m.weapon.kind !== 'bomb') this.smoke.emit(m.pos.x, m.pos.y, m.pos.z, R(-1, 1), R(-1, 1), R(-1, 1), R(2, 4) * this.scale + 1, 1, 5, 0xe8e6e2, 0xcac8c4, 0.5, 0.6, 0.3, 0.25);
    }
    // flares / decoys
    for (const f of w.flares) {
      if (f.kind === 'chaff') { if (tick) this.smoke.emit(f.pos.x, f.pos.y, f.pos.z, R(-3, 3), R(-1, 1), R(-3, 3), 1.5, 2, 6, 0x9a9ea2, 0x80868a, 0.35, 1, 0, 0); continue; }
      this.glow.emit(f.pos.x, f.pos.y, f.pos.z, 0, 0, 0, 0.05, f.kind === 'decoy' ? 3 : 2.2, 1.5, 0xffffff, 0xffc080, 1, 0, 0, 1.2);
      if (tick) this.smoke.emit(f.pos.x, f.pos.y, f.pos.z, 0, 1, 0, 2.5, 0.8, 3.5, 0xe0dcd6, 0xc8c4be, 0.45, 0.5, 0.5, 0.2);
    }
    // tracers
    this.tracers.begin();
    for (let i = 0; i < w.projectiles.count; i++) {
      const p = w.projectiles.items[i];
      if (!p.tracer) continue;
      const len = Math.min(p.dist, p.weapon.caliber >= 76 ? 14 : p.weapon.caliber > 35 ? 22 : 16);
      const sp = p.vel.length() || 1;
      this.tracers.push(p.pos.x - p.vel.x / sp * len, p.pos.y - p.vel.y / sp * len, p.pos.z - p.vel.z / sp * len, p.pos.x, p.pos.y, p.pos.z, p.shell.tracer, p.weapon.caliber >= 76 ? 0.7 : 1);
    }
    this.tracers.end();
    if (tick) {
      // burning installations: a ruptured tank burns for minutes with a towering black plume; a felled radar smoulders
      for (const st of w.structures.list) {
        if (st.alive) continue;
        const age = w.time - st.destroyedAt, life = st.kind === 'fueltank' ? 150 : 25;
        if (age > life || st.pos.distanceTo(this.focus) > 5000) continue;
        const k = 1 - age / life;
        const top = st.pos.y + (st.kind === 'fueltank' ? 6.5 : 2);
        const rr = st.kind === 'fueltank' ? 5.5 : 3;
        const a = Math.random() * Math.PI * 2;
        this.glow.emit(st.pos.x + Math.cos(a) * rr * Math.random(), top, st.pos.z + Math.sin(a) * rr * Math.random(), R(-1, 1), R(4, 8), R(-1, 1), R(0.5, 1.1), 3, 9 * k + 2, 0xffb050, 0xff3a10, 0.9 * k, 1, 3, 1.2);
        this.smoke.emit(st.pos.x, top + 4, st.pos.z, R(-1, 1) + w.windX * 0.7, R(6, 11), R(-1, 1) + w.windZ * 0.7, R(10, 18), 5, 26 * k + 6, 0x121110, 0x34312e, 0.75 * k, 0.3, 0.8, 0.6);
      }
      // burning fuel on the water: flame tongues and a black column scattered over the spreading slick
      for (const sl of w.slicks) {
        const age = w.time - sl.born;
        if (age > sl.burn || Math.hypot(sl.x - this.focus.x, sl.z - this.focus.z) > 4000) continue;
        const k = 1 - age / sl.burn;
        const r = sl.r * (1 - Math.exp(-age / 35)) * 0.6;
        for (let n = 0; n < 2; n++) {
          const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * r;
          const x = sl.x + Math.cos(a) * rr, z = sl.z + Math.sin(a) * rr;
          this.glow.emit(x, 0.4, z, R(-1, 1), R(2, 5), R(-1, 1), R(0.4, 0.9), 2, 5 * k + 1.5, 0xffb050, 0xff3a10, 0.85 * k, 1, 3, 1.2);
          if (n === 0) this.smoke.emit(x, 3, z, R(-1, 1) + w.windX * 0.6, R(4, 8), R(-1, 1) + w.windZ * 0.6, R(6, 11), 3, 16, 0x141210, 0x3a3734, 0.7 * k, 0.3, 0.8, 0.6);
        }
      }
      for (const u of w.units) {
        const d = u.pos.distanceTo(this.focus);
        if (d > 3500) continue;
        // fires & burning wrecks
        if (u.fire > 0 || (!u.alive && w.time - u.deathTime < 40)) {
          const y = u.pos.y + (u.domain === 'naval' ? u.def.dims[1] * 0.3 : u.domain === 'ground' ? u.def.dims[1] * 0.7 : 0);
          this.glow.emit(u.pos.x + R(-1, 1), y, u.pos.z + R(-1, 1), R(-1, 1), R(2, 5), R(-1, 1), R(0.3, 0.7), 1.5, 3.5, 0xffc060, 0xff3a10, 0.9, 1, 3, 1.2);
          this.smoke.emit(u.pos.x, y + 1, u.pos.z, R(-1, 1) + w.windX * 0.5, R(3, 6), R(-1, 1) + w.windZ * 0.5, R(4, 8), 2, 10, 0x1c1a18, 0x4a4642, 0.65, 0.3, 0.8, 0.6);
        }
        if (!u.alive) continue;
        if (u.domain === 'ground' && Math.abs(u.speed) > 3 && w.terrain.map.kind !== 'fjord') {
          this.smoke.emit(u.pos.x + R(-1.5, 1.5), u.pos.y + 0.4, u.pos.z + R(-1.5, 1.5), -u.vel.x * 0.2, R(0.5, 1.5), -u.vel.z * 0.2, R(1.5, 3), 1.5, 5, 0xbfae8c, 0xa89a80, 0.28, 1, 0, 0.15);
        }
        if (u.domain === 'naval' && Math.abs(u.speed) > 2) {
          u.forward(this._f);
          const L = u.def.dims[2] * 0.5;
          const s = Math.min(1, Math.abs(u.speed) / u.def.maxSpeed);
          // bow spray + stern wake foam
          this.smoke.emit(u.pos.x + this._f.x * L, 0.6, u.pos.z + this._f.z * L, this._f.x * u.speed * 0.3 + R(-2, 2), R(1, 4) * s, this._f.z * u.speed * 0.3 + R(-2, 2), 1.2, 1.5, 4 + u.def.dims[0] * 0.3, 0xf6f8fa, 0xe8eef0, 0.6 * s, 1, -4, 0);
          for (let k = 0; k < 2; k++) this.smoke.emit(u.pos.x - this._f.x * L + R(-1, 1) * u.def.dims[0] * 0.4, 0.25, u.pos.z - this._f.z * L + R(-1, 1) * u.def.dims[0] * 0.4, R(-0.5, 0.5), 0, R(-0.5, 0.5), R(6, 12), u.def.dims[0] * 0.4, u.def.dims[0] * 1.6, 0xf2f6f8, 0xdce6ea, 0.55 * s, 0.2, 0, 0);
        }
        if (u.domain === 'air') {
          if (u.def.air?.heli) {
            const agl = u.pos.y - w.terrain.surfaceAt(u.pos.x, u.pos.z);
            if (agl < 25) {
              const water = w.terrain.heightAt(u.pos.x, u.pos.z) < 0;
              const a = Math.random() * Math.PI * 2;
              this.smoke.emit(u.pos.x + Math.cos(a) * 6, u.pos.y - agl + 0.5, u.pos.z + Math.sin(a) * 6, Math.cos(a) * 14, 1, Math.sin(a) * 14, 1.5, 2, 7, water ? 0xf0f4f6 : 0xb9a98a, water ? 0xe0e8ec : 0xa49a86, 0.4 * (1 - agl / 25), 1.2, 0, 0);
            }
          } else {
            u.forward(this._f);
            const tail = u.def.dims[2] * 0.5;
            // contrails at altitude, wingtip vortices under high G, vapour cone near Mach 1
            if (u.pos.y > 2600) this.smoke.emit(u.pos.x - this._f.x * tail, u.pos.y, u.pos.z - this._f.z * tail, 0, 0, 0, 8, 1.5, 6, 0xffffff, 0xeef2f6, 0.5, 0, 0, 0.05);
            if (u.gLoad > 5) for (const s of [1, -1]) {
              this._v.set(s * u.def.dims[0] * 0.5, 0, -2).applyQuaternion(u.quat).add(u.pos);
              this.smoke.emit(this._v.x, this._v.y, this._v.z, 0, 0, 0, 0.8, 0.4, 1, 0xffffff, 0xf0f4f8, 0.45, 0, 0, 0);
            }
            if (u.speed > 320 && u.speed < 360) this.smoke.emit(u.pos.x, u.pos.y, u.pos.z, u.vel.x * 0.9, u.vel.y * 0.9, u.vel.z * 0.9, 0.15, 4, 7, 0xffffff, 0xffffff, 0.35, 0, 0, 0);
          }
        }
      }
    }
    for (const s of w.smoke) if (tick && Math.random() < 0.3) this.smoke.emit(s.pos.x + R(-s.r, s.r) * 0.6, s.pos.y + R(-2, 3), s.pos.z + R(-s.r, s.r) * 0.6, R(-1, 1), R(0, 0.6), R(-1, 1), 10, s.r * 0.5, s.r, 0xcfd1cf, 0xbec1bf, 0.6, 0.2, 0, 0.35);
    this.smoke.update(dt);
    this.glow.update(dt);
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }

  setThermal(on: boolean) {
    const v = on ? 1 : 0;
    this.smoke.material.uniforms.uThermal.value = v;
    this.glow.material.uniforms.uThermal.value = v;
    this.tracers.material.uniforms.uThermal.value = v;
  }

  dispose() { this.unsub.forEach((f) => f()); this.smoke.clear(); this.glow.clear(); }
}
