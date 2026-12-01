import * as THREE from 'three';
import { clamp, wrapAngle } from '../core/math';
import { Unit } from '../sim/world/Unit';
import type { Missile } from '../sim/world/World';
import type { Input } from '../input/Input';
import type { Game } from './Game';

/**
 * Spectator for AI-vs-AI battles. Five cameras:
 *  - TRACK   chase camera on the focused unit (drag to swing round it)
 *  - COCKPIT the unit's own gunner sight / nose / bridge view
 *  - MISSILE rides the newest missile in flight, then holds on the impact
 *  - DECK    the carrier island (or the biggest ship's bridge) looking down the deck
 *  - FREE    fly anywhere: stick moves along the view, drag looks
 * The auto director picks the most active unit every few seconds, jumps onto big missile shots and cuts away
 * when the focus dies. Any manual camera or unit change hands control back to the viewer.
 */
export type SpecCam = 'track' | 'cockpit' | 'missile' | 'deck' | 'free';
export const SPEC_CAMS: SpecCam[] = ['track', 'cockpit', 'missile', 'deck', 'free'];
export const SPEC_LABEL: Record<SpecCam, string> = { track: 'TRACK', cockpit: 'COCKPIT', missile: 'MISSILE', deck: 'DECK', free: 'FREE' };

const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _o = new THREE.Vector3(), _l = new THREE.Vector3();

export class Spectator {
  mode: SpecCam = 'track';
  focus: Unit | null = null;
  missile: Missile | null = null;
  auto = true;
  slow = false;
  /** seconds the current shot has run (director pacing) */
  private shotT = 0;
  private holdUntil = 0;
  private impact = new THREE.Vector3();
  private missileDone = -1;
  readonly freePos = new THREE.Vector3();
  private unsub: (() => void)[] = [];

  constructor(readonly game: Game) {
    const w = game.world;
    this.unsub.push(w.bus.on('missileLaunch', ({ m }) => this.onLaunch(m)));
    this.unsub.push(w.bus.on('kill', ({ victim }) => {
      if (victim === this.focus) this.holdUntil = w.time + 2.2;
      // a flagship going down near the action gets the slow-motion treatment
      if (this.auto && ['carrier', 'cruiser', 'destroyer', 'bomber'].includes(victim.def.cls) && !game.killCam) game.showcaseKill(victim);
    }));
  }

  dispose() { this.unsub.forEach((f) => f()); }

  /** Units in a stable browse order: blue then red, by domain. */
  roster() {
    const order = { ground: 0, air: 1, naval: 2 } as const;
    return this.game.world.units.filter((u) => u.alive && !u.scripted).sort((a, b) => a.team - b.team || order[a.domain] - order[b.domain] || a.id - b.id);
  }

  cycle(dir: 1 | -1) {
    const r = this.roster();
    if (!r.length) return;
    const i = this.focus ? r.indexOf(this.focus) : -1;
    this.setFocus(r[(i + dir + r.length) % r.length]);
    this.auto = false;
  }

  setMode(m: SpecCam) {
    this.mode = m;
    if (m === 'free') {
      this.freePos.copy(this.game.scene.camera.position);
      this.game.rig.pitch = Math.min(this.game.rig.pitch, -0.15);
    }
    if (m === 'missile' && !this.missile) this.missile = this.newestMissile();
    this.game.rig.cut();
    this.shotT = 0;
  }

  cycleMode() { this.setMode(SPEC_CAMS[(SPEC_CAMS.indexOf(this.mode) + 1) % SPEC_CAMS.length]); this.auto = false; }
  toggleAuto() { this.auto = !this.auto; this.shotT = 99; }
  toggleSlow() { this.slow = !this.slow; }

  private setFocus(u: Unit) {
    if (u === this.focus) return;
    this.focus = u;
    const rig = this.game.rig;
    rig.reset(u);
    rig.cut();
    this.shotT = 0;
  }

  private onLaunch(m: Missile) {
    if (!this.auto || this.mode === 'free') return;
    const w = this.game.world;
    // ride the heavy hitters and anything the focus fires
    const big = m.spec.explosive >= 40 || m.spec.seeker === 'gps' || m.spec.torpedo;
    if ((m.owner === this.focus || big) && this.mode !== 'missile' && this.shotT > 3 && w.time > this.holdUntil) {
      this.missile = m;
      this.setMode('missile');
    }
  }

  private newestMissile(): Missile | null {
    const ms = this.game.world.missiles;
    let best: Missile | null = null;
    for (let i = 0; i < ms.count; i++) { const m = ms.items[i]; if (m.alive && (!best || m.time < best.time)) best = m; }
    return best;
  }

  /** How worth watching a unit is right now: firing, close to the enemy, big. */
  private interest(u: Unit) {
    const w = this.game.world;
    let near = 1e9;
    for (const e of w.units) if (e.alive && e.team !== u.team) near = Math.min(near, e.pos.distanceToSquared(u.pos));
    const d = Math.sqrt(near);
    return (u.muzzleFlash > 0 ? 3 : 0) + (u.lock ? 1.5 : 0) + clamp(3 - d / 1500, 0, 3) + (u.domain === 'naval' ? 0.6 : u.domain === 'air' ? 0.8 : 0.4) + Math.random() * 1.5 - (u === this.focus ? 2 : 0);
  }

  private direct(dt: number) {
    const w = this.game.world;
    this.shotT += dt;
    const lost = !this.focus || (!this.focus.alive && w.time > this.holdUntil);
    if (this.mode === 'missile') {
      if (this.missile && !this.missile.alive && this.missileDone < 0) { this.missileDone = w.time; this.impact.copy(this.missile.pos); }
      // hold on the impact for a moment, then follow whatever it was shot at
      if (this.missileDone >= 0 && w.time - this.missileDone > 1.6) {
        const t = this.missile?.target;
        this.missile = null;
        this.missileDone = -1;
        if (t instanceof Unit && t.alive) this.setFocus(t);
        this.setMode('track');
      }
      return;
    }
    if (lost || this.shotT > 14) {
      const r = this.roster();
      if (!r.length) return;
      let best = r[0], bs = -1e9;
      for (const u of r) { const s = this.interest(u); if (s > bs) { bs = s; best = u; } }
      this.setFocus(best);
      const roll = Math.random();
      const hasDeck = best.domain === 'naval' && (best.def.cls === 'carrier' || best.def.dims[2] > 120);
      this.setMode(hasDeck && roll < 0.2 ? 'deck' : roll < 0.3 ? 'cockpit' : 'track');
    }
  }

  input(inp: Input, dt: number) {
    const rig = this.game.rig;
    if (inp.aimYaw || inp.aimPitch) {
      rig.addAim(inp.aimYaw, inp.aimPitch, null);
      this.lookTouched = 2.5;
    }
    if (this.mode === 'free') {
      const mv = inp.move();
      if (mv.x || mv.y) {
        rig.dir(_f);
        const speed = 40 + Math.max(0, this.freePos.y - this.game.world.terrain.surfaceAt(this.freePos.x, this.freePos.z)) * 0.6;
        this.freePos.addScaledVector(_f, mv.y * speed * dt);
        this.freePos.x += Math.cos(rig.yaw) * -mv.x * speed * dt;
        this.freePos.z += -Math.sin(rig.yaw) * -mv.x * speed * dt;
      }
    }
  }
  private lookTouched = 0;

  update(real: number) {
    const g = this.game;
    const w = g.world;
    const rig = g.rig;
    g.loop.timeScale = g.paused ? 0 : g.killCam ? g.loop.timeScale : this.slow ? 0.25 : 1;
    if (this.auto) this.direct(real);
    else if (!this.focus || !this.focus.alive) { if (w.time > this.holdUntil) { const r = this.roster(); if (r.length) this.setFocus(r[0]); } }
    this.lookTouched = Math.max(0, this.lookTouched - real);
    const u = this.focus;
    g.scene.units.hideId = -1;
    switch (this.mode) {
      case 'free': {
        const floor = w.terrain.surfaceAt(this.freePos.x, this.freePos.z) + 3;
        if (this.freePos.y < floor) this.freePos.y = floor;
        rig.updateFree(this.freePos, w, real);
        break;
      }
      case 'missile': {
        const m = this.missile;
        if (m && m.alive) {
          _f.copy(m.vel);
          if (_f.lengthSq() < 1) _f.set(0, 0, 1);
          rig.updateFollow(m.pos, _f.normalize(), 9, 2.2, w, real, 62);
        } else if (this.missileDone >= 0 || this.missile) {
          rig.updateCinematic(this.impact, 60, rig.yaw, 22, w, real, 50);
        } else if (u) {
          // nothing in the air yet: wait on the focus
          rig.mode = 'chase';
          rig.update(u, w, real, 0);
        }
        break;
      }
      case 'deck': {
        const ship = this.deckShip();
        if (ship) {
          const d = ship.def;
          if (d.cls === 'carrier') { _o.set(-d.dims[0] * 0.32, d.dims[1] + 22, -d.dims[2] * 0.12); _l.set(0, d.dims[1] * 0.8, d.dims[2] * 0.55); }
          else { _o.set(0, d.dims[1] * 0.95 + 3, d.dims[2] * 0.12); _l.set(0, d.dims[1] * 0.6, d.dims[2] * 0.5 + 220); }
          rig.updateMounted(ship, _o, _l, w, real, 64);
          break;
        }
        this.mode = 'track';
        break;
      }
      case 'cockpit': {
        if (!u) break;
        if (u.domain === 'air') { _f.set(0, 0, 1).applyQuaternion(u.quat); }
        else _f.copy(u.controls.aim);
        if (this.lookTouched <= 0) {
          rig.yaw = Math.atan2(_f.x, _f.z);
          rig.pitch = Math.asin(clamp(_f.y, -1, 1));
        }
        rig.mode = 'scope';
        rig.zoom = 0;
        rig.update(u, w, real, 0);
        g.scene.units.hideId = u.alive ? u.id : -1;
        break;
      }
      default: {
        if (!u) break;
        // auto: swing behind the direction of travel unless the viewer is looking around
        if (this.auto && this.lookTouched <= 0) {
          _v.copy(u.domain === 'air' ? u.vel : _f.set(Math.sin(u.heading), 0, Math.cos(u.heading)));
          if (_v.lengthSq() > 1e-3) {
            const want = Math.atan2(_v.x, _v.z);
            rig.yaw = wrapAngle(rig.yaw + wrapAngle(want - rig.yaw) * Math.min(1, real * 1.5));
            rig.pitch += ((u.domain === 'air' ? -0.05 : -0.12) - rig.pitch) * Math.min(1, real * 1.5);
          }
        }
        rig.mode = !u.alive ? 'orbit' : 'chase';
        rig.zoom = 0;
        rig.update(u, w, real, 0);
      }
    }
    w.focus.copy(g.scene.camera.position);
  }

  /** The unit the info card describes: the ship under the deck cam, else the focus. */
  shown(): Unit | null { return this.mode === 'deck' ? this.deckShip() ?? this.focus : this.focus; }

  /** The focused ship, else the focus side's carrier, else any surviving big ship. */
  private deckShip(): Unit | null {
    const w = this.game.world;
    const u = this.focus;
    if (u && u.alive && u.domain === 'naval' && u.def.cls !== 'submarine' && u.def.dims[2] >= 60) return u;
    const c = w.carrierFor(u?.team ?? 0) ?? w.carrierFor(u?.team === 0 ? 1 : 0);
    if (c) return c;
    let best: Unit | null = null;
    for (const s of w.units) if (s.alive && s.domain === 'naval' && s.def.cls !== 'submarine' && (!best || s.def.dims[2] > best.def.dims[2])) best = s;
    return best;
  }
}
