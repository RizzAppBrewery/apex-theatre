import * as THREE from 'three';
import { clamp, smooth, wrapAngle } from '../../core/math';
import type { Unit } from '../../sim/world/Unit';
import type { World, Missile } from '../../sim/world/World';

export type CamMode = 'chase' | 'scope' | 'orbit' | 'free' | 'track' | 'fpv';
const _v = new THREE.Vector3(), _e2 = new THREE.Vector3(), _f = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();

/**
 * Third-person / gunner-sight camera. The player's aim is a world-space yaw/pitch owned by the rig;
 * the vehicle (turret, jet instructor, ship guns) chases it. Includes zoom levels, spring lag,
 * terrain collision, shake and a horizon-stabilised gunnery optic for ships.
 */
export class CameraRig {
  yaw = 0;
  pitch = -0.05;
  mode: CamMode = 'chase';
  zoom = 0; // 0 = third person, 1..2 = sight magnification steps
  fov = 60;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  readonly aimPoint = new THREE.Vector3();
  aimDist = 1000;
  orbitT = 0;
  bankLag = 0;
  constructor(readonly cam: THREE.PerspectiveCamera) {}

  reset(u: Unit) {
    this.yaw = u.domain === 'air' ? Math.atan2(_f.set(0, 0, 1).applyQuaternion(u.quat).x, _f.z) : u.heading;
    this.pitch = u.domain === 'air' ? 0 : -0.04;
    this.zoom = 0;
    this.mode = 'chase';
    this.pos.copy(u.pos);
    this.snap = true;
  }
  private snap = true;

  dir(out: THREE.Vector3) {
    return out.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  /** Apply aim deltas (radians) from input; sensitivity scales with zoom for fine sniping. */
  addAim(dYaw: number, dPitch: number, u: Unit | null) {
    const zs = this.zoom === 0 ? 1 : this.zoom === 1 ? 0.35 : 0.16;
    this.yaw = wrapAngle(this.yaw - dYaw * zs);
    const maxP = u?.domain === 'air' ? 1.45 : 1.2;
    this.pitch = clamp(this.pitch - dPitch * zs, -1.35, maxP);
  }

  zoomFov() {
    return this.zoom === 0 ? 60 : this.zoom === 1 ? 16 : 6;
  }

  update(u: Unit, w: World, dt: number, shake: number) {
    const cam = this.cam;
    const d = u.def;
    const T = w.terrain;
    const targetFov = this.mode === 'scope' ? this.zoomFov() : this.zoom === 1 ? 40 : 60;
    this.fov = smooth(this.fov, targetFov, 12, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    const aim = this.dir(_f);
    if (this.mode === 'orbit') {
      this.orbitT += dt * 0.25;
      const R = Math.max(18, d.dims[2] * 1.6);
      this.pos.set(u.pos.x + Math.sin(this.orbitT) * R, u.pos.y + R * 0.35 + 3, u.pos.z + Math.cos(this.orbitT) * R);
      this.look.copy(u.pos);
    } else if (this.mode === 'scope') {
      // gunner's sight: above the gun trunnion (ground/naval) or nose (air)
      if (u.domain === 'ground') { _v.set(0.5, (d.turret?.height ?? 2) + 0.55, d.dims[2] * 0.1).applyQuaternion(u.quat).add(u.pos); }
      else if (u.domain === 'naval') { _v.set(0, d.dims[1] * 0.7, d.dims[2] * 0.12).applyQuaternion(u.quat).add(u.pos); }
      else { _v.set(0, d.air?.heli ? -0.5 : 0.8, d.dims[2] * 0.42).applyQuaternion(u.quat).add(u.pos); }
      this.pos.copy(_v);
      this.look.copy(_v).addScaledVector(aim, 100);
    } else {
      // chase cam distance & height by domain
      let dist: number, hgt: number;
      if (u.domain === 'ground') { dist = 9 + d.dims[2] * 0.55; hgt = 3.2; }
      else if (u.domain === 'naval') { dist = d.dims[2] * 0.75 + 12; hgt = d.dims[1] * 0.75 + 4; }
      else if (d.air?.heli) { dist = 20; hgt = 4.5; }
      else { dist = 16 + d.dims[2] * 0.6; hgt = 3.5; }
      if (this.zoom === 1) dist *= 0.6;
      const focus = _v.copy(u.pos);
      if (u.domain === 'ground') focus.y += d.dims[1] * 0.8;
      if (u.domain === 'naval') focus.y += d.dims[1] * 0.35;
      const want = new THREE.Vector3().copy(focus).addScaledVector(aim, -dist);
      want.y += hgt;
      if (u.domain === 'air' && !d.air?.heli) {
        // banking lag: roll the camera up-vector slightly with the aircraft
        _q.copy(u.quat);
        _e.setFromQuaternion(_q, 'YXZ');
        this.bankLag = smooth(this.bankLag, _e.z * 0.25, 3, dt);
      } else this.bankLag = smooth(this.bankLag, 0, 4, dt);
      if (this.snap) { this.pos.copy(want); this.snap = false; }
      else this.pos.lerp(want, 1 - Math.exp(-(u.domain === 'air' ? 14 : 18) * dt));
      // camera forward == aim direction, so the screen-centre crosshair is exactly the aim ray
      this.look.copy(this.pos).addScaledVector(aim, 1000);
    }
    // terrain / water collision
    const minY = Math.max(T.heightAt(this.pos.x, this.pos.z), u.domain === 'naval' ? 1 : -50) + (this.mode === 'scope' ? 0.2 : 1.2);
    if (this.pos.y < minY) this.pos.y = minY;
    cam.position.copy(this.pos);
    if (shake > 0) cam.position.add(_v.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake).multiplyScalar(this.mode === 'scope' ? 0.08 : 0.4));
    cam.up.set(Math.sin(this.bankLag) * Math.cos(this.yaw), Math.cos(this.bankLag), -Math.sin(this.bankLag) * Math.sin(this.yaw));
    cam.lookAt(this.look);
    // compute aim point: march along the camera centre ray against terrain / buildings / units
    this.computeAimPoint(w, u);
  }

  /**
   * First-person view from a loitering munition's nose camera: wide lens, looking where the operator steers,
   * with a little airframe buffet.
   */
  updateFpv(m: Missile, w: World, owner: Unit, dt: number) {
    const cam = this.cam;
    this.mode = 'fpv';
    this.fov = smooth(this.fov, 74, 10, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    const aim = this.dir(_f);
    this.pos.copy(m.pos);
    const floor = w.terrain.surfaceAt(m.pos.x, m.pos.z) + 0.4;
    if (this.pos.y < floor) this.pos.y = floor;
    cam.position.copy(this.pos);
    const t = m.time;
    cam.position.x += Math.sin(t * 23.1) * 0.05;
    cam.position.y += Math.sin(t * 17.3) * 0.05;
    this.look.copy(this.pos).addScaledVector(aim, 100);
    // bank into turns: roll with the difference between commanded and actual heading
    const velYaw = Math.atan2(m.vel.x, m.vel.z);
    this.bankLag = smooth(this.bankLag, clamp(wrapAngle(this.yaw - velYaw) * 0.8, -0.6, 0.6), 4, dt);
    cam.up.set(Math.sin(this.bankLag) * Math.cos(this.yaw), Math.cos(this.bankLag), -Math.sin(this.bankLag) * Math.sin(this.yaw));
    cam.lookAt(this.look);
    this.computeAimPoint(w, owner);
  }

  /**
   * Director's camera: slow orbit around a point (kill cam, spectator showcase). Keeps clear of the terrain and
   * eases in from wherever the camera was.
   */
  updateCinematic(focus: THREE.Vector3, radius: number, angle: number, height: number, w: World, dt: number, fov = 50) {
    const cam = this.cam;
    this.fov = smooth(this.fov, fov, 4, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    _v.set(focus.x + Math.sin(angle) * radius, focus.y + height, focus.z + Math.cos(angle) * radius);
    const floor = w.terrain.surfaceAt(_v.x, _v.z) + 2;
    if (_v.y < floor) _v.y = floor;
    if (this.snap) { this.pos.copy(_v); this.snap = false; } else this.pos.lerp(_v, 1 - Math.exp(-5 * dt));
    this.look.lerp(focus, this.snapLook ? 1 : 1 - Math.exp(-8 * dt));
    this.snapLook = false;
    this.bankLag = smooth(this.bankLag, 0, 4, dt);
    cam.position.copy(this.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look);
  }
  private snapLook = false;

  /** Chase a moving point along its direction of travel (missile cam). The camera rides rigidly behind it; only the
   * direction is smoothed, so a 700 m/s missile stays in frame. */
  updateFollow(target: THREE.Vector3, dir: THREE.Vector3, back: number, up: number, w: World, dt: number, fov = 60) {
    const cam = this.cam;
    this.fov = smooth(this.fov, fov, 6, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    if (this.snap) { this.followDir.copy(dir); this.snap = false; }
    else this.followDir.lerp(dir, 1 - Math.exp(-6 * dt)).normalize();
    const fd = this.followDir;
    this.pos.copy(target).addScaledVector(fd, -back);
    this.pos.y += up;
    const floor = w.terrain.surfaceAt(this.pos.x, this.pos.z) + 0.6;
    if (this.pos.y < floor) this.pos.y = floor;
    this.look.copy(target).addScaledVector(fd, 50);
    this.yaw = Math.atan2(fd.x, fd.z);
    this.pitch = Math.asin(clamp(fd.y, -1, 1));
    cam.position.copy(this.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look);
  }
  private followDir = new THREE.Vector3(0, 0, 1);

  /** Camera fixed to a point in a unit's frame looking at another (deck / bridge cam). Rides the ship's motion. */
  updateMounted(u: Unit, offset: THREE.Vector3, lookAt: THREE.Vector3, _w: World, dt: number, fov = 60) {
    const cam = this.cam;
    this.fov = smooth(this.fov, fov, 6, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    this.pos.copy(offset).applyQuaternion(u.quat).add(u.pos);
    this.look.copy(lookAt).applyQuaternion(u.quat).add(u.pos);
    cam.position.copy(this.pos);
    // the horizon stays level-ish: only half the ship's roll reaches the camera
    _v.set(0, 1, 0).applyQuaternion(u.quat).lerp(_e2.set(0, 1, 0), 0.5).normalize();
    cam.up.copy(_v);
    cam.lookAt(this.look);
    this.snap = false;
  }

  /** Free-flying camera at `pos`, looking along the rig's yaw/pitch. */
  updateFree(pos: THREE.Vector3, _w: World, dt: number, fov = 60) {
    const cam = this.cam;
    this.fov = smooth(this.fov, fov, 6, dt);
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    this.pos.copy(pos);
    cam.position.copy(pos);
    cam.up.set(0, 1, 0);
    this.look.copy(pos).addScaledVector(this.dir(_f), 100);
    cam.lookAt(this.look);
    this.snap = false;
  }
  /** Cut (no easing) on the next camera update. */
  cut() { this.snap = true; this.snapLook = true; }

  private computeAimPoint(w: World, u: Unit) {
    const o = this.cam.position;
    const dir = _f.set(0, 0, -1).applyQuaternion(this.cam.quaternion);
    let hit = 5000;
    let t = 2;
    while (t < 5000) {
      _v.copy(o).addScaledVector(dir, t);
      const g = w.terrain.surfaceAt(_v.x, _v.z);
      if (_v.y < g || (w.terrain.buildings.length && _v.y < 150 && _v.y < w.terrain.buildingTopAt(_v.x, _v.z))) { hit = t; break; }
      t += t < 200 ? 4 : t < 1000 ? 12 : 30;
    }
    // units along the ray
    for (const x of w.units) {
      if (x === u || !x.alive) continue;
      _v.subVectors(x.pos, o);
      const along = _v.dot(dir);
      if (along < 5 || along > hit) continue;
      const perp = _v.addScaledVector(dir, -along).length();
      if (perp < Math.max(x.def.dims[0], x.def.dims[1]) * 0.6) hit = along;
    }
    this.aimDist = hit;
    this.aimPoint.copy(o).addScaledVector(dir, hit);
  }
}
