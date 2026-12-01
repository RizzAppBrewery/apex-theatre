import * as THREE from 'three';
import { feedName } from '../../sim/callsigns';
import { clamp } from '../../core/math';
import type { Domain } from '../../data/weapons';
import { SHELLS } from '../../data/weapons';
import type { Unit, WeaponState } from '../../sim/world/Unit';
import { Missile } from '../../sim/world/World';
import { TELEGRAPH, TELEGRAPH_LABELS } from '../../sim/vehicles/naval/naval';
import type { HudButtonPos } from '../../core/SaveSystem';
import type { Game } from '../../game/Game';
import { h, clear } from '../dom';
import { CALL_INS, AWACS_SECONDS, gridRef } from '../../sim/support/Support';
import { RADAR_GROUND_RANGE } from '../../sim/world/Structures';
import { SPEC_LABEL } from '../../game/Spectator';
import { pickMarker, TAP_RADIUS, AIR_LOCK_RANGE, LOCK_ACQUIRE_S } from '../../game/targeting';

const _v = new THREE.Vector3(), _u = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Vector3();
/** Off-screen edge arrows: the locked target plus up to three nearest hostile aircraft or missiles. */
const EDGE_MAX = 3;
const _edge: { t: Unit | Missile | null; d: number }[] = Array.from({ length: EDGE_MAX }, () => ({ t: null, d: Infinity }));
const _dash = [5, 5], _solid: number[] = [];

interface BtnSpec {
  id: string;
  label: string;
  /** center offset from the anchor corner in px at HUD scale 1 */
  dx: number;
  dy: number;
  anchor: 'br' | 'bl';
  size: 'big' | 'md' | 'sm';
  when: (u: Unit) => boolean;
}

const isJet = (u: Unit) => u.domain === 'air' && !u.def.air?.heli;
const isHeli = (u: Unit) => !!u.def.air?.heli;
const isSub = (u: Unit) => u.def.cls === 'submarine';
const hasSlot = (slot: 'secondary' | 'tertiary') => (u: Unit) => u.weaponsInSlot(slot).length > 0;
const hasMissile = (u: Unit) => u.weapons.some((w) => w.def.kind === 'missile');
/** Vehicles that fight aircraft with guns: they get LOCK (track) and the TRACK camera even without missiles. */
const fightsAir = (u: Unit) => u.domain === 'air' || u.def.cls === 'spaa';

/** Default touch layout. Positions are button centers measured from the anchor corner. */
export const BUTTONS: BtnSpec[] = [
  { id: 'fire', label: 'FIRE', dx: 72, dy: 84, anchor: 'br', size: 'big', when: () => true },
  { id: 'zoom', label: 'ZOOM', dx: 62, dy: 178, anchor: 'br', size: 'md', when: () => true },
  { id: 'fire2', label: 'GUN 2', dx: 168, dy: 46, anchor: 'br', size: 'md', when: hasSlot('secondary') },
  { id: 'fire3', label: 'WPN 3', dx: 168, dy: 126, anchor: 'br', size: 'md', when: hasSlot('tertiary') },
  { id: 'lock', label: 'LOCK', dx: 150, dy: 208, anchor: 'br', size: 'md', when: (u) => hasMissile(u) || fightsAir(u) },
  { id: 'padlock', label: 'TRACK', dx: 150, dy: 278, anchor: 'br', size: 'sm', when: fightsAir },
  { id: 'cm', label: 'CM', dx: 250, dy: 150, anchor: 'br', size: 'md', when: (u) => u.def.countermeasures > 0 },
  { id: 'smoke', label: 'SMOKE', dx: 260, dy: 46, anchor: 'br', size: 'md', when: (u) => u.def.smoke > 0 },
  { id: 'boost', label: 'A/B', dx: 260, dy: 46, anchor: 'br', size: 'md', when: isJet },
  { id: 'shell', label: 'AMMO', dx: 250, dy: 226, anchor: 'br', size: 'sm', when: (u) => (u.weaponsInSlot('primary')[0]?.def.shells?.length ?? 0) > 1 },
  { id: 'cycle', label: 'NEXT', dx: 336, dy: 106, anchor: 'br', size: 'sm', when: (u) => u.weaponsInSlot('tertiary').length > 1 },
  { id: 'repair', label: 'FIX', dx: 336, dy: 40, anchor: 'br', size: 'sm', when: (u) => u.domain !== 'air' },
  { id: 'sensor', label: 'IR', dx: 56, dy: 262, anchor: 'br', size: 'sm', when: (u) => u.def.thermal > 0 },
  { id: 'ecm', label: 'ECM', dx: 336, dy: 180, anchor: 'br', size: 'sm', when: (u) => (u.def.ecm ?? 0) > 0 },
  { id: 'up', label: '▲', dx: 112, dy: 170, anchor: 'bl', size: 'sm', when: isHeli },
  { id: 'down', label: '▼', dx: 112, dy: 112, anchor: 'bl', size: 'sm', when: isHeli },
  // clear of the telegraph slider's order labels
  { id: 'surface', label: 'SURF', dx: 196, dy: 170, anchor: 'bl', size: 'sm', when: isSub },
  { id: 'dive', label: 'DIVE', dx: 196, dy: 112, anchor: 'bl', size: 'sm', when: isSub },
];

const SIZE = { big: 84, md: 60, sm: 52 };

export class Hud {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private btns = new Map<string, HTMLElement>();
  private layer: HTMLDivElement;
  private topRight: HTMLDivElement;
  private slider: { el: HTMLDivElement; knob: HTMLDivElement; kind: 'throttle' | 'telegraph'; notches: HTMLElement[] } | null = null;
  private W = 0;
  private H = 0;
  private dpr = 1;
  private markers: { u: Unit | Missile; x: number; y: number; air: boolean }[] = [];
  /** Label rectangles drawn this frame (x, y, w, h), so crowded marker labels drop out instead of piling up. */
  private labels = new Float32Array(4 * 128);
  private labelN = 0;
  private hit: { text: string; color: string; t: number } | null = null;
  private banner: { title: string; sub: string; t: number } | null = null;
  private rewards: { text: string; t: number }[] = [];
  private kills: { text: string; t: number; good: boolean }[] = [];
  private flash: { text: string; color: string; t: number } | null = null;
  private dmgFlash = 0;
  private mapOpen = false;
  private mapImg: HTMLCanvasElement | null = null;
  /** map tap places a call-in instead of closing the map */
  private mapTarget: 'barrage' | null = null;
  private mapRect = { x: 0, y: 0, S: 1 };
  private noiseImg: HTMLCanvasElement | null = null;
  /** right safe-area inset (px), cached at layout time */
  private sarPx = 0;
  private modal: HTMLElement | null = null;
  private wheelEl: HTMLElement | null = null;
  private editing = false;
  private editSel: string | null = null;
  private endText: string | null = null;
  abDetent = false;
  private branchKey = 'ground';
  private time = 0;
  /** left edge of the top-right button bar (measured lazily after each rebuild/resize) */
  private trLeft = 0;
  private tut: { el: HTMLElement; step: HTMLElement; title: HTMLElement; text: HTMLElement; bar: HTMLElement; key: string; lit: string[] } | null = null;

  constructor(readonly game: Game) {
    this.root = game.app.hudRoot;
    clear(this.root);
    this.root.classList.remove('killcam');
    this.root.style.display = 'block';
    this.canvas = h('canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.layer = h('div', { class: 'hud-layer' });
    this.topRight = h('div', { class: 'hud-top-right' });
    this.root.append(this.canvas, this.layer, this.topRight);
    const s = game.app.save.data.settings;
    document.documentElement.style.setProperty('--hud-scale', String(s.hudScale));
    document.documentElement.style.setProperty('--hud-opacity', String(s.hudOpacity));
    this.resize();
  }

  // ------------------------------------------------------------------ layout
  resize() {
    this.W = innerWidth;
    this.H = innerHeight;
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.mapImg = null;
    this.trLeft = 0;
    this.placeButtons();
  }

  private layoutKey(u: Unit) { return u.domain === 'air' ? (isHeli(u) ? 'heli' : 'jet') : u.domain; }

  build(u: Unit) {
    this.branchKey = this.layoutKey(u);
    clear(this.layer);
    this.btns.clear();
    const inp = this.game.input;
    for (const spec of BUTTONS) {
      if (!spec.when(u)) continue;
      const el = h('div', { class: `btn ${spec.size === 'big' ? 'big' : spec.size === 'sm' ? 'sm sq' : ''}`, 'data-id': spec.id }, h('span', { class: 'bl' }, spec.label), h('small', { class: 'bs' }, ''));
      inp.bindButton(el, spec.id);
      el.addEventListener('pointerdown', (e) => { if (this.editing) this.startDrag(e, spec.id); });
      this.layer.appendChild(el);
      this.btns.set(spec.id, el);
    }
    // throttle / telegraph slider
    this.slider = null;
    if (isJet(u) || u.domain === 'naval') this.buildSlider(isJet(u) ? 'throttle' : 'telegraph');
    // top-right bar
    clear(this.topRight);
    const tb = (id: string, label: string, title: string) => {
      const b = h('button', { 'data-id': id, title, 'aria-label': title }, label);
      b.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
      b.addEventListener('click', (e) => { e.stopPropagation(); this.topAction(id); });
      this.topRight.appendChild(b);
      return b;
    };
    tb('wheel', '◎', 'Command wheel');
    if (this.game.swapTargets().length || Object.keys(this.game.group).length > 1) tb('swap', '⇄', 'Hot-swap');
    tb('camera', 'CAM', 'Camera');
    tb('map', 'MAP', 'Tactical map');
    tb('pause', 'II', 'Pause');
    this.refreshLabels();
    this.placeButtons();
    this.trLeft = 0;
    if (this.tut) this.tut.lit = [];
  }

  /** Spectator controls: camera, unit browse, auto director, slow motion, map, pause. */
  buildSpectator() {
    clear(this.layer);
    this.btns.clear();
    clear(this.topRight);
    const sp = this.game.spectator!;
    const tb = (id: string, label: string, title: string, act: () => void) => {
      const b = h('button', { 'data-id': id, title, 'aria-label': title }, label);
      b.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
      b.addEventListener('click', (e) => { e.stopPropagation(); act(); this.refreshSpectator(); });
      this.topRight.appendChild(b);
      return b;
    };
    tb('spec-prev', '◀', 'Previous unit', () => sp.cycle(-1));
    tb('spec-next', '▶', 'Next unit', () => sp.cycle(1));
    tb('spec-cam', 'TRACK', 'Camera', () => sp.cycleMode());
    tb('spec-auto', 'AUTO', 'Auto director', () => sp.toggleAuto());
    tb('spec-slow', '×¼', 'Slow motion', () => sp.toggleSlow());
    tb('map', 'MAP', 'Tactical map', () => this.toggleMap());
    tb('pause', 'II', 'Pause', () => this.game.togglePause());
    this.trLeft = 0;
    this.refreshSpectator();
  }

  private refreshSpectator() {
    const sp = this.game.spectator;
    if (!sp) return;
    const q = (id: string) => this.topRight.querySelector(`[data-id="${id}"]`) as HTMLElement | null;
    const cam = q('spec-cam');
    if (cam) cam.textContent = SPEC_LABEL[sp.mode];
    q('spec-auto')?.classList.toggle('on', sp.auto);
    q('spec-slow')?.classList.toggle('on', sp.slow);
  }

  /** Spectator overlay: score strip, every unit marked in its side's colour, the focus card and the feeds. */
  private drawSpectator(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number) {
    const g = this.game;
    const sp = g.spectator!;
    if (Math.floor(this.time * 4) !== Math.floor((this.time - dt) * 4)) this.refreshSpectator();
    ctx.textBaseline = 'middle';
    if (g.killCam) { this.drawKillCam(ctx, W, H); return; }
    const cam = g.scene.camera.position;
    const pt = { x: 0, y: 0 };
    const deckShip = sp.mode === 'deck' ? sp.shown() : null;
    // unit markers
    for (const u of g.world.units) {
      if (!u.alive || (sp.mode === 'cockpit' && u === sp.focus) || (sp.mode === 'deck' && u === deckShip)) continue;
      const d = u.pos.distanceTo(cam);
      if (d > 6000) continue;
      _u.copy(u.pos);
      _u.y += u.domain === 'ground' ? u.def.dims[1] + 2.5 : u.domain === 'naval' ? u.def.dims[1] + 6 : 4;
      if (!this.project(_u, pt) || pt.x < -20 || pt.x > W + 20 || pt.y < -20 || pt.y > H + 20) continue;
      const col = u.team === 0 ? '#4fb3ff' : '#ff3b4e';
      ctx.strokeStyle = ctx.fillStyle = col;
      ctx.lineWidth = u === sp.focus ? 2 : 1.2;
      const s = u === sp.focus ? 7 : 4;
      ctx.beginPath();
      if (u.domain === 'air') { ctx.moveTo(pt.x, pt.y + s); ctx.lineTo(pt.x - s, pt.y - s); ctx.lineTo(pt.x + s, pt.y - s); ctx.closePath(); }
      else if (u.domain === 'naval') ctx.rect(pt.x - s, pt.y - s * 0.6, s * 2, s * 1.2);
      else { ctx.moveTo(pt.x, pt.y - s); ctx.lineTo(pt.x + s, pt.y); ctx.lineTo(pt.x, pt.y + s); ctx.lineTo(pt.x - s, pt.y); ctx.closePath(); }
      ctx.stroke();
      if (d < 2500 || u === sp.focus) {
        ctx.textAlign = 'center';
        ctx.font = '600 10px "Roboto Condensed", sans-serif';
        ctx.fillText(u.callsign ? `${u.def.short} · ${u.callsign}` : u.def.short, pt.x, pt.y - 12);
      }
    }
    for (const st of g.world.structures.list) {
      if (st.pos.distanceTo(cam) > 6000) continue;
      _u.copy(st.pos); _u.y += st.h + 4;
      if (!this.project(_u, pt)) continue;
      this.structureIcon(ctx, st.kind, pt.x, pt.y, 6, !st.alive ? 'rgba(170,180,186,0.7)' : st.team === 0 ? '#4fb3ff' : '#ff3b4e', st.alive);
    }
    this.drawTop(ctx, W, 8);
    // camera / director caption under the score strip (same centre line, clear of the button bar)
    const right = Math.min(W, (this.trLeft || W - 310) - 8);
    ctx.textAlign = 'center';
    ctx.font = '700 10px "Roboto Condensed", sans-serif';
    ctx.fillStyle = '#ffb020';
    ctx.fillText(`SPECTATING · ${SPEC_LABEL[sp.mode]}${sp.auto ? ' · AUTO' : ''}${sp.slow ? ' · ×¼' : ''}`, Math.min(W / 2, (124 + right) / 2), 52);
    // focus card
    const u = sp.mode === 'missile' && sp.missile ? null : sp.shown();
    const x = 12, y = H - 78;
    ctx.fillStyle = 'rgba(8,12,16,0.62)';
    ctx.fillRect(x, y, 230, 64);
    ctx.textAlign = 'left';
    if (u) {
      ctx.fillStyle = u.team === 0 ? '#4fb3ff' : '#ff3b4e';
      ctx.fillRect(x, y, 4, 64);
      ctx.font = '800 14px "Roboto Condensed", sans-serif';
      ctx.fillText(u.def.name, x + 12, y + 14);
      ctx.fillStyle = '#9fb7c8';
      ctx.font = '600 11px "Roboto Condensed", sans-serif';
      ctx.fillText(`${u.team === 0 ? 'BLUE' : 'RED'} · ${u.def.role}${u.callsign ? ` · ${u.callsign}` : ''}`, x + 12, y + 31);
      const hp = Math.round(u.totalModuleHealth() * 100);
      const spd = Math.round(Math.abs(u.domain === 'air' ? u.vel.length() : u.speed) * 3.6);
      ctx.fillStyle = '#dfe8ee';
      ctx.font = '600 11px "Roboto Mono", monospace';
      ctx.fillText(`${u.alive ? `HP ${hp}%` : 'DESTROYED'}  ${spd} km/h${u.domain === 'air' ? `  ${Math.round(u.pos.y)} m` : ''}  K ${u.kills}`, x + 12, y + 49);
    } else if (sp.missile) {
      const m = sp.missile;
      ctx.fillStyle = m.team === 0 ? '#4fb3ff' : '#ff3b4e';
      ctx.fillRect(x, y, 4, 64);
      ctx.font = '800 14px "Roboto Condensed", sans-serif';
      ctx.fillText(m.weapon.name, x + 12, y + 14);
      ctx.fillStyle = '#9fb7c8';
      ctx.font = '600 11px "Roboto Condensed", sans-serif';
      ctx.fillText(`from ${m.owner?.def.short ?? '—'}${m.target && 'def' in m.target ? ` → ${(m.target as Unit).def.short}` : ''}`, x + 12, y + 31);
      ctx.fillStyle = '#dfe8ee';
      ctx.font = '600 11px "Roboto Mono", monospace';
      ctx.fillText(m.alive ? `${Math.round(m.vel.length() * 3.6)} km/h  ${m.time.toFixed(1)} s` : 'IMPACT', x + 12, y + 49);
    }
    this.drawFeed(ctx, 12, 40);
    this.drawEvents(ctx, W, H, dt);
    if (this.mapOpen) this.drawMap(ctx, W, H);
    if (this.endText) {
      ctx.fillStyle = 'rgba(5,8,10,0.55)';
      ctx.fillRect(0, H * 0.35, W, H * 0.24);
      ctx.textAlign = 'center';
      ctx.font = '800 40px "Roboto Condensed", sans-serif';
      ctx.fillStyle = this.endText.startsWith('BLUE') ? '#4fb3ff' : this.endText.startsWith('RED') ? '#ff3b4e' : '#ffb020';
      ctx.fillText(this.endText, W / 2, H * 0.47);
    }
  }

  private topAction(id: string) {
    const g = this.game;
    if (id === 'pause') g.togglePause();
    else if (id === 'map') this.toggleMap();
    else if (id === 'camera') g.cycleCamera();
    else if (id === 'swap') this.openWheel('swap');
    else if (id === 'wheel') this.openWheel();
  }

  private posFor(id: string): HudButtonPos {
    const saved = this.game.app.save.data.hud[this.branchKey]?.[id];
    const spec = BUTTONS.find((b) => b.id === id)!;
    return saved ?? { x: spec.dx, y: spec.dy, s: 1 };
  }

  private placeButtons() {
    const sc = this.game.app.save.data.settings.hudScale;
    const sar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sar')) || 0;
    this.sarPx = sar;
    for (const [id, el] of this.btns) {
      const spec = BUTTONS.find((b) => b.id === id)!;
      const p = this.posFor(id);
      const size = SIZE[spec.size] * sc * p.s;
      const cx = spec.anchor === 'br' ? this.W - p.x * sc - sar : p.x * sc;
      const cy = this.H - p.y * sc;
      Object.assign(el.style, { left: `${cx - size / 2}px`, top: `${cy - size / 2}px`, width: `${size}px`, height: `${size}px` });
    }
    if (this.slider) {
      const top = Math.max(118, this.H * 0.3), bottom = 26;
      Object.assign(this.slider.el.style, { left: `${14 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sal')) || 0)}px`, top: `${top}px`, width: `${54 * sc}px`, height: `${this.H - top - bottom}px` });
      this.syncTelegraph();
    }
  }

  private buildSlider(kind: 'throttle' | 'telegraph') {
    const el = h('div', { class: 'slider', 'data-id': kind });
    const knob = h('div', { class: 'knob' });
    el.appendChild(knob);
    const notches: HTMLElement[] = [];
    if (kind === 'telegraph') {
      TELEGRAPH_LABELS.forEach((l) => { const n = h('div', { class: 'notch' }, l); notches.push(n); el.appendChild(n); });
    } else {
      ['A/B', '100', '75', '50', '25', '0'].forEach((l) => { const n = h('div', { class: 'notch' }, l); notches.push(n); el.appendChild(n); });
    }
    let id = -1;
    const set = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const f = clamp(1 - (e.clientY - r.top) / r.height, 0, 1);
      if (kind === 'telegraph') {
        const i = Math.round(f * (TELEGRAPH.length - 1));
        if (i !== this.game.telegraph) this.game.setTelegraph(i);
      } else {
        this.abDetent = f > 0.93;
        this.game.jetThrottle = clamp(f / 0.9, 0, 1);
      }
      this.syncTelegraph();
    };
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      if (this.editing) return;
      id = e.pointerId;
      try { el.setPointerCapture(id); } catch { /* synthetic */ }
      set(e);
    });
    el.addEventListener('pointermove', (e) => { if (e.pointerId === id) { e.stopPropagation(); set(e); } });
    const up = (e: PointerEvent) => { if (e.pointerId === id) id = -1; };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    this.layer.appendChild(el);
    this.slider = { el, knob, kind, notches };
  }

  /** Move slider knob to the current telegraph/throttle state. */
  syncTelegraph() {
    const s = this.slider;
    if (!s) return;
    const hgt = s.el.clientHeight || 200;
    let f: number;
    if (s.kind === 'telegraph') {
      f = this.game.telegraph / (TELEGRAPH.length - 1);
      s.notches.forEach((n, i) => {
        n.style.top = `${(1 - i / (TELEGRAPH.length - 1)) * hgt}px`;
        n.classList.toggle('on', i === this.game.telegraph);
      });
    } else {
      f = this.abDetent && this.game.jetThrottle >= 0.995 ? 0.97 : this.game.jetThrottle * 0.9;
      const marks = [0.97, 0.9, 0.675, 0.45, 0.225, 0];
      s.notches.forEach((n, i) => { n.style.top = `${(1 - marks[i]) * hgt}px`; n.classList.toggle('on', Math.abs(marks[i] - f) < 0.06); });
    }
    s.knob.style.top = `${(1 - f) * hgt - 11}px`;
  }

  refreshLabels() {
    const u = this.game.player;
    if (!u) return;
    const set = (id: string, label: string, sub: string) => {
      const b = this.btns.get(id);
      if (!b) return;
      const l = b.querySelector('.bl')!, s = b.querySelector('.bs')!;
      if (l.textContent !== label) l.textContent = label;
      if (s.textContent !== sub) s.textContent = sub;
    };
    const p = u.weaponsInSlot('primary')[0];
    if (p) set('fire', shortName(p), p.def.kind === 'gun' ? (u.currentShell(p)?.type ?? '') : String(p.ammo));
    const s2 = u.weaponsInSlot('secondary')[0];
    if (s2) set('fire2', shortName(s2), String(s2.ammo));
    const ter = u.weaponsInSlot('tertiary');
    if (ter.length) { const t = ter[u.terSel % ter.length]; set('fire3', shortName(t), String(t.ammo)); }
    set('cm', u.domain === 'naval' ? 'DECOY' : u.domain === 'air' ? 'FLARE' : 'CM', String(u.cm));
    set('smoke', 'SMOKE', String(u.smokeCharges));
    set('sensor', this.game.sensor === 'day' ? 'DAY' : this.game.sensor === 'whot' ? 'WHOT' : 'BHOT', '');
    const airLock = u.lock && !(u.lock instanceof Missile) && (u.lock as Unit).domain === 'air' ? (u.lock as Unit) : null;
    // on an aircraft LOCK walks to the next one (and unlocks after the last)
    set('lock', airLock ? 'NEXT' : u.lock ? 'UNLOCK' : 'LOCK', airLock ? airLock.def.short : '');
    set('padlock', 'TRACK', this.game.padlock ? 'ON' : 'OFF');
    this.btns.get('padlock')?.classList.toggle('active', this.game.padlock);
    set('zoom', this.game.rig.zoom ? `×${this.game.rig.zoom === 1 ? (u.domain === 'air' && !isHeli(u) ? 1.5 : 4) : 10}` : 'ZOOM', '');
    set('repair', u.controls.repair ? 'STOP' : 'FIX', '');
    set('ecm', 'ECM', u.ecmOn ? 'ON' : 'OFF');
    this.btns.get('ecm')?.classList.toggle('active', u.ecmOn);
    // flying the Switchblade: FIRE detonates
    if (this.game.fpv) set('fire', 'DET', 'FPV');
    const b = this.btns.get('repair');
    b?.classList.toggle('active', u.controls.repair);
    this.btns.get('lock')?.classList.toggle('active', !!u.lock);
  }

  // ------------------------------------------------------------------ feedback hooks
  hitMarker(result: string, killed: boolean) {
    const map: Record<string, [string, string]> = {
      pen: ['PENETRATION', '#ff3b4e'], ricochet: ['RICOCHET', '#4adede'], nonpen: ['NON-PEN', '#8a9aa6'], external: ['HIT', '#ffb020'], blast: ['HIT', '#ffb020'],
    };
    const m = map[result] ?? ['HIT', '#fff'];
    this.hit = { text: killed ? 'KILL' : m[0], color: killed ? '#38f27a' : m[1], t: 0 };
  }
  damageFlash() { this.dmgFlash = 0.5; }
  flashText(text: string, color: string) { this.flash = { text, color, t: 0 }; }
  reward(text: string) { this.rewards.push({ text, t: 0 }); if (this.rewards.length > 3) this.rewards.shift(); }
  killBanner(title: string, sub: string) { this.banner = { title, sub, t: 0 }; }
  killFeed(killer: Unit, victim: Unit) {
    const good = killer.team === 0;
    this.kills.push({ text: `${feedName(killer)} ▸ ${victim.isPlayer ? 'YOU' : feedName(victim)}`, t: 0, good });
    if (this.kills.length > 4) this.kills.shift();
  }

  /** Marker hit test for tap-to-lock. */
  markerAt(x: number, y: number): Unit | Missile | null {
    // a finger covers far more than a cursor; an enemy aircraft inside the radius wins over anything nearer
    const i = pickMarker(this.markers, x, y, this.game.input.touchMode ? TAP_RADIUS.touch : TAP_RADIUS.mouse);
    return i >= 0 ? this.markers[i].u : null;
  }

  hitcamRect() {
    const w = Math.min(260, this.W * 0.3), hh = Math.round(w * 0.58);
    return { x: Math.round(this.W / 2 - w / 2), y: 50, w: Math.round(w), h: hh };
  }

  // ------------------------------------------------------------------ overlays (DOM)
  toggleMap() { this.mapOpen = !this.mapOpen; this.mapTarget = null; }
  /** Open the tactical map to place a call-in with the next tap. */
  openMapTarget(kind: 'barrage') { this.mapOpen = true; this.mapTarget = kind; this.closeWheel(); }

  openWheel(mode: 'main' | 'swap' = 'main') {
    if (this.wheelEl) { this.closeWheel(); return; }
    const g = this.game;
    const items: { id?: string; label: string; sub: string; on?: boolean; act: () => void; disabled?: boolean; dim?: boolean }[] = [];
    const doms: Domain[] = ['ground', 'air', 'naval'];
    for (const d of doms) {
      if (mode === 'main') break; // the hot-swap slots live on the ⇄ wheel; the command wheel carries call-ins
      const u = g.group[d];
      if (!g.setup.group[d] || (d === 'naval' && !g.world.map.hasSea)) continue;
      const alive = !!u && u.alive;
      items.push({ id: `slot-${d}`, label: `${d.toUpperCase()}`, sub: alive ? `${u!.def.short}${u === g.player ? ' · ACTIVE' : ''}` : 'Destroyed', on: u === g.player, disabled: !alive || u === g.player, act: () => g.swapTo(d) });
    }
    if (mode === 'main') {
      const sup = g.world.support;
      for (const c of CALL_INS) {
        const cd = sup.cooldownLeft(0, c.id);
        const ok = sup.canCall(0, c.id) && !(c.id === 'fpv' && g.player?.domain === 'air');
        items.push({ id: `call-${c.id}`, label: c.short, sub: cd > 0 ? `${Math.ceil(cd)} s` : `${c.cost} TS`, dim: !ok, act: () => g.callIn(c.id) });
      }
      items.push({ label: 'CAMERA', sub: g.rig.mode, act: () => g.cycleCamera() });
      items.push({ label: 'SENSOR', sub: g.sensor.toUpperCase(), act: () => g.cycleSensor() });
      items.push({ label: 'MAP', sub: 'Tactical', act: () => this.toggleMap() });
      if (g.player?.lock) items.push({ label: 'UNLOCK', sub: 'Clear target', act: () => g.toggleLock() });
    }
    const ring = h('div', { class: 'ring' });
    if (items.length > 6) Object.assign(ring.style, { width: 'min(80vh, 340px)', height: 'min(80vh, 340px)' });
    const n = items.length;
    // a fuller ring spreads its slots wider so neighbours never overlap
    const rad = n > 6 ? 47 : 38;
    items.forEach((it, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const el = h('button', { class: `slot ${it.on ? 'on' : ''} ${it.dim ? 'dim' : ''}`, 'data-id': it.id ?? it.label.toLowerCase(), disabled: !!it.disabled, style: { left: `${50 + Math.cos(a) * rad}%`, top: `${50 + Math.sin(a) * rad}%` } }, it.label, h('small', null, it.sub));
      el.addEventListener('click', (e) => { e.stopPropagation(); this.closeWheel(); it.act(); });
      ring.appendChild(el);
    });
    ring.appendChild(h('div', { class: 'center' }, mode === 'swap' ? 'HOT-SWAP' : h('span', null, 'TACTICAL', h('b', { class: 'ts' }, `${Math.floor(g.world.support.score[0])} TS`))));
    this.wheelEl = h('div', { class: 'wheel' }, ring);
    this.wheelEl.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (e.target === this.wheelEl) this.closeWheel(); });
    this.root.appendChild(this.wheelEl);
    if (this.tut) this.tut.lit = [];
  }
  private closeWheel() { this.wheelEl?.remove(); this.wheelEl = null; }

  showRespawn() {
    const g = this.game;
    const doms: Domain[] = ['ground', 'air', 'naval'];
    const rows = doms.filter((d) => g.setup.group[d] && (d !== 'naval' || g.world.map.hasSea)).map((d) => {
      const u = g.group[d];
      const alive = !!u && u.alive;
      const can = alive || g.canRespawn();
      const id = g.setup.group[d]!;
      return h('button', { class: `mbtn ${alive ? 'alt' : ''}`, disabled: !can, on: { click: () => g.respawn(d) } },
        h('span', null, `${alive ? 'SWAP TO' : 'DEPLOY'} ${d.toUpperCase()}`), h('small', null, alive ? u!.def.name : `${id.toUpperCase()} from reserve`));
    });
    const tickets = g.director ? `Reserve tickets: ${g.director.tickets[0]}` : 'Range: unlimited';
    this.showModal(h('div', { class: 'panel col' },
      h('div', { class: 'label' }, 'VEHICLE LOST'),
      h('div', { class: 'row', style: 'justify-content:space-between' }, h('b', null, 'Choose your next asset'), h('span', { class: 'chip' }, tickets)),
      h('div', { class: 'col' }, rows),
      h('button', { class: 'back', on: { click: () => g.quit() } }, 'LEAVE BATTLE'),
    ), false);
  }
  hideRespawn() { this.closeModal(); }

  showPause() {
    const g = this.game;
    const s = g.app.save.data.settings;
    const sens = h('input', { type: 'range', min: '0.3', max: '2.5', step: '0.05', value: String(s.sensitivity), class: 'range' }) as HTMLInputElement;
    sens.addEventListener('input', () => { s.sensitivity = parseFloat(sens.value); g.input.settings.sensitivity = s.sensitivity; g.app.save.save(); });
    const obj = g.mission ? h('div', { class: 'col' }, h('div', { class: 'label' }, 'Objectives'),
      g.mission.states.map((st) => h('div', { class: 'kv' }, h('span', null, `${st.def.optional ? '(optional) ' : ''}${st.def.label}`), h('span', { class: 'num' }, st.failed ? 'FAILED' : st.done ? 'DONE' : `${Math.round(st.progress * 100)}%`)))) : null;
    this.showModal(h('div', { class: 'panel col' },
      h('div', { class: 'row', style: 'justify-content:space-between' }, h('b', { style: 'letter-spacing:3px' }, 'PAUSED'), h('span', { class: 'chip num' }, fmtTime(g.world.time))),
      obj,
      h('div', { class: 'setrow' }, h('span', { class: 'label' }, 'Aim sensitivity'), sens),
      h('div', { class: 'row', style: 'flex-wrap:wrap' },
        h('button', { class: 'big-cta', on: { click: () => g.togglePause(false) } }, 'Resume'),
        h('button', { class: 'back', on: { click: () => { g.togglePause(false); this.startEditor(); } } }, 'EDIT HUD'),
        h('button', { class: 'back', on: { click: () => g.quit() } }, 'QUIT BATTLE')),
    ), true);
  }
  hidePause() { this.closeModal(); }

  showEnd(outcome: string) {
    this.closeModal();
    this.closeWheel();
    this.endText = this.game.spectator
      ? (outcome === 'victory' ? 'BLUE FORCE WINS' : outcome === 'defeat' ? 'RED FORCE WINS' : outcome === 'draw' ? 'STALEMATE' : '')
      : outcome === 'victory' ? 'VICTORY' : outcome === 'defeat' ? 'DEFEAT' : outcome === 'draw' ? 'STALEMATE' : '';
  }

  private showModal(content: HTMLElement, dim: boolean) {
    this.closeModal();
    this.modal = h('div', { class: 'modal', style: dim ? '' : 'background: rgba(5,8,10,0.35)' }, content);
    this.modal.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.appendChild(this.modal);
  }
  private closeModal() { this.modal?.remove(); this.modal = null; }

  // ------------------------------------------------------------------ HUD layout editor
  startEditor() {
    this.editing = true;
    this.game.input.enabled = false;
    this.root.classList.add('editing');
    const sc = (d: number) => {
      if (!this.editSel) return;
      const p = { ...this.posFor(this.editSel) };
      p.s = clamp(p.s + d, 0.7, 1.6);
      this.storePos(this.editSel, p);
    };
    const bar = h('div', { class: 'editbar' },
      h('button', { class: 'back', on: { click: () => sc(-0.1) } }, 'SIZE −'),
      h('button', { class: 'back', on: { click: () => sc(0.1) } }, 'SIZE +'),
      h('button', { class: 'back', on: { click: () => { delete this.game.app.save.data.hud[this.branchKey]; this.game.app.save.save(); this.placeButtons(); } } }, 'RESET'),
      h('button', { class: 'big-cta', on: { click: () => this.stopEditor(bar) } }, 'Done'));
    bar.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.appendChild(bar);
    this.game.app.toast('Drag buttons to move them. Tap one, then use SIZE.');
  }
  private stopEditor(bar: HTMLElement) {
    this.editing = false;
    this.editSel = null;
    this.game.input.enabled = true;
    this.root.classList.remove('editing');
    bar.remove();
    this.layer.querySelectorAll('.btn.sel-edit').forEach((b) => b.classList.remove('sel-edit'));
  }
  private storePos(id: string, p: HudButtonPos) {
    const d = this.game.app.save.data;
    (d.hud[this.branchKey] ??= {})[id] = p;
    this.game.app.save.save();
    this.placeButtons();
  }
  private startDrag(e: PointerEvent, id: string) {
    e.stopPropagation();
    this.editSel = id;
    this.layer.querySelectorAll('.btn').forEach((b) => b.classList.toggle('sel-edit', (b as HTMLElement).dataset.id === id));
    const spec = BUTTONS.find((b) => b.id === id)!;
    const sc = this.game.app.save.data.settings.hudScale;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const p = { ...this.posFor(id) };
      p.x = clamp(spec.anchor === 'br' ? (this.W - ev.clientX) / sc : ev.clientX / sc, 24, this.W / sc - 24);
      p.y = clamp((this.H - ev.clientY) / sc, 24, this.H / sc - 24);
      this.storePos(id, p);
    };
    const up = (ev: PointerEvent) => { if (ev.pointerId !== e.pointerId) return; removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  // ------------------------------------------------------------------ per-frame draw
  update(dt: number) {
    this.time += dt;
    const ctx = this.ctx;
    const W = this.W, H = this.H;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const g = this.game;
    const p = g.player;
    if (!p) {
      if (g.spectator) this.drawSpectator(ctx, W, H, dt);
      return;
    }
    if (Math.floor(this.time * 8) !== Math.floor((this.time - dt) * 8)) this.refreshLabels();
    const sat = 8;
    ctx.font = '600 12px "Roboto Condensed", "Arial Narrow", sans-serif';
    ctx.textBaseline = 'middle';
    this.root.classList.toggle('killcam', !!g.killCam);
    if (g.killCam) { this.drawKillCam(ctx, W, H); return; }
    if (g.rig.mode === 'scope' && p.alive && !g.fpv) this.drawScope(ctx, W, H);
    this.drawMarkers(ctx, W, H);
    this.drawDesignation(ctx);
    if (g.fpv) this.drawFpv(ctx, W, H);
    else if (p.alive) {
      if (isJet(p) && g.rig.mode !== 'orbit') this.drawFlightHud(ctx, W, H, p);
      this.drawCrosshair(ctx, W, H, p);
    }
    if (p.alive && p.jammed > 0.05 && (p.def.radar > 0 || p.domain === 'air')) this.drawJamming(ctx, W, H, p.jammed);
    this.drawTop(ctx, W, sat);
    this.drawMinimap(ctx, 10, sat + 2, 104, p);
    // with a throttle/telegraph slider on the left edge, the text column moves right of its labels
    const lx = this.slider ? 152 : 10;
    let y = this.drawDamage(ctx, lx, this.slider ? (g.bootcamp ? sat + 112 : sat + 8) : sat + 112, p);
    y = this.drawObjectives(ctx, lx, y + 6);
    this.drawFeed(ctx, lx, y + 6);
    this.drawWeapons(ctx, W, H, p);
    this.drawWarnings(ctx, W, H, p);
    if (p.alive && p.shield > 0) {
      // spawn protection countdown, under the ticket strip
      ctx.textAlign = 'center';
      ctx.font = '700 12px "Roboto Condensed", sans-serif';
      ctx.fillStyle = `rgba(74,222,222,${0.6 + 0.4 * Math.sin(this.time * 6) ** 2})`;
      ctx.fillText(`SPAWN PROTECTION ${Math.ceil(p.shield)}s · ends when you fire`, W / 2, 62);
    }
    this.drawSupport(ctx, W);
    this.drawEvents(ctx, W, H, dt);
    this.updateTutorial();
    if (g.hitcam.active && g.hitcam.info) this.drawHitcamFrame(ctx);
    if (this.mapOpen) this.drawMap(ctx, W, H);
    if (g.fpvLost > 0) this.drawSignalLost(ctx, W, H, g.fpvLost);
    if (this.dmgFlash > 0) {
      this.dmgFlash -= dt;
      const gr = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.9);
      gr.addColorStop(0, 'rgba(255,40,40,0)');
      gr.addColorStop(1, `rgba(255,40,40,${this.dmgFlash * 0.7})`);
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, W, H);
    }
    if (!p.alive && !this.endText) {
      ctx.textAlign = 'center';
      ctx.font = '800 22px "Roboto Condensed", sans-serif';
      ctx.fillStyle = '#ff3b4e';
      ctx.fillText('VEHICLE DESTROYED', W / 2, H * 0.3);
    }
    if (this.endText) {
      ctx.fillStyle = 'rgba(5,8,10,0.55)';
      ctx.fillRect(0, H * 0.35, W, H * 0.24);
      ctx.textAlign = 'center';
      ctx.font = '800 46px "Roboto Condensed", sans-serif';
      ctx.fillStyle = this.endText === 'VICTORY' ? '#38f27a' : this.endText === 'DEFEAT' ? '#ff3b4e' : '#ffb020';
      ctx.fillText(this.endText, W / 2, H * 0.47);
    }
    if (g.app.save.data.settings.fps) {
      ctx.textAlign = 'right';
      ctx.font = '500 11px "Roboto Mono", monospace';
      ctx.fillStyle = '#8a9aa6';
      const info = g.app.gfx.renderer.info.render;
      ctx.fillText(`${g.loop.fps.toFixed(0)} FPS · ${info.calls} calls · DPR ${g.app.gfx.dpr.toFixed(2)} · ${g.world.units.filter((u) => u.alive).length} units`, W - 12, H - 8);
    }
  }

  private project(p: THREE.Vector3, out: { x: number; y: number }) {
    _v.copy(p).project(this.game.scene.camera);
    out.x = (_v.x * 0.5 + 0.5) * this.W;
    out.y = (-_v.y * 0.5 + 0.5) * this.H;
    return _v.z < 1 && _v.z > -1;
  }

  private drawCrosshair(ctx: CanvasRenderingContext2D, W: number, H: number, p: Unit) {
    const g = this.game;
    const cx = W / 2, cy = H / 2;
    const scope = g.rig.mode === 'scope';
    ctx.strokeStyle = 'rgba(223,232,238,0.9)';
    ctx.lineWidth = 1.5;
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 3;
    if (!scope) {
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy); ctx.lineTo(cx - 5, cy);
      ctx.moveTo(cx + 5, cy); ctx.lineTo(cx + 14, cy);
      ctx.moveTo(cx, cy + 5); ctx.lineTo(cx, cy + 14);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillRect(cx - 1, cy - 1, 2, 2);
    }
    // gun reticle: where the barrel actually points (turret/hull lag)
    const w = p.weaponsInSlot('primary')[0];
    if (w && w.def.kind !== 'missile' && !isJet(p)) {
      g.world.muzzle(p, w, _u, _v);
      const pt = { x: 0, y: 0 };
      _u.addScaledVector(_v, g.rig.aimDist);
      if (this.project(_u, pt)) {
        const ready = w.cooldown <= 0;
        ctx.strokeStyle = ready ? '#38f27a' : '#ffb020';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, scope ? 10 : 8, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // reload ring + range readout
    if (w) {
      const total = w.def.burst && w.burstLeft === w.def.burst && w.cooldown > w.def.reload ? (w.def.magReload ?? 2) : w.def.reload * p.reloadMul();
      const f = w.cooldown > 0 ? 1 - w.cooldown / Math.max(0.01, total) : 1;
      ctx.strokeStyle = f >= 1 ? 'rgba(56,242,122,0.75)' : 'rgba(255,176,32,0.9)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(f, 0, 1));
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.textAlign = 'left';
    ctx.font = '500 11px "Roboto Mono", monospace';
    ctx.fillStyle = 'rgba(223,232,238,0.85)';
    if (!isJet(p)) ctx.fillText(`${g.rig.aimDist >= 4990 ? '----' : Math.round(g.rig.aimDist)} m`, cx + 28, cy + 14);
    // lock box and missile flight
    this.drawGunLead(ctx, W, H);
    this.drawSeekerRing(ctx, W, H, p);
    const lk = p.lock;
    if (lk && lk.alive) {
      const pt = { x: 0, y: 0 };
      if (this.project(lk.pos, pt) && pt.x > -30 && pt.x < W + 30 && pt.y > -30 && pt.y < H + 30) {
        // the bracket closes in while the seeker settles, then snaps shut with the lock tone
        const acq = clamp(g.lockAcquire / LOCK_ACQUIRE_S, 0, 1);
        const s = 16 + acq * 26 + Math.sin(this.time * 12) * (g.lockFlash > 0 ? 4 : 0);
        const tracking = !(lk instanceof Missile) && !this.canMissile(p, lk as Unit);
        const col = acq > 0 ? '#ffb020' : tracking ? '#4adede' : '#ff3b4e';
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.5;
        const k = s * 0.45;
        ctx.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const bx = pt.x + sx * s, by = pt.y + sy * s;
          ctx.moveTo(bx - sx * k, by); ctx.lineTo(bx, by); ctx.lineTo(bx, by - sy * k);
        }
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.textAlign = 'center';
        ctx.font = '700 11px "Roboto Condensed", sans-serif';
        const name = lk instanceof Missile ? '' : ` ${(lk as Unit).def.short}`;
        ctx.fillText(`${acq > 0 ? 'LOCKING' : tracking ? 'TRACK' : 'LOCK'}${name}`, pt.x, pt.y - s - 8);
      }
    } else if (g.seekerTarget && g.seekerTarget.alive) {
      const pt = { x: 0, y: 0 };
      if (this.project(g.seekerTarget.pos, pt)) {
        ctx.strokeStyle = '#ffb020';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 18, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  private drawMarkers(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const g = this.game;
    const p = g.player!;
    this.markers.length = 0;
    this.labelN = 0;
    const pt = { x: 0, y: 0 };
    const cam = g.scene.camera.position;
    for (const u of g.world.units) {
      if (!u.alive || u === p) continue;
      const enemy = u.team !== p.team;
      if (enemy && !g.visible.has(u) && !g.spotted.has(u)) continue;
      const d = u.pos.distanceTo(cam);
      if (!enemy && d > 3000) continue;
      const air = u.domain === 'air';
      if (enemy && air && d > AIR_LOCK_RANGE + 2000) continue;
      _u.copy(u.pos);
      _u.y += u.domain === 'ground' ? u.def.dims[1] + 2.5 : u.domain === 'naval' ? u.def.dims[1] + 6 : 0;
      if (!this.project(_u, pt)) continue;
      if (pt.x < -20 || pt.x > W + 20 || pt.y < -20 || pt.y > H + 20) continue;
      const own = g.visible.has(u);
      const col = enemy ? (own ? '#ff3b4e' : 'rgba(255,59,78,0.55)') : (Object.values(g.group).includes(u) ? '#38f27a' : '#4adede');
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.5;
      if (enemy && air) {
        this.airMarker(ctx, u, pt.x, pt.y, d, own);
        if (d <= AIR_LOCK_RANGE) this.markers.push({ u, x: pt.x, y: pt.y, air: true });
        continue;
      }
      const s = enemy ? 6 : 4;
      ctx.beginPath();
      if (air) { ctx.moveTo(pt.x, pt.y + s); ctx.lineTo(pt.x - s, pt.y - s); ctx.lineTo(pt.x + s, pt.y - s); ctx.closePath(); }
      else if (u.domain === 'naval') { ctx.rect(pt.x - s, pt.y - s * 0.6, s * 2, s * 1.2); }
      else { ctx.moveTo(pt.x, pt.y - s); ctx.lineTo(pt.x + s, pt.y); ctx.lineTo(pt.x, pt.y + s); ctx.lineTo(pt.x - s, pt.y); ctx.closePath(); }
      enemy ? ctx.stroke() : ctx.fill();
      if (enemy && d < 6000) {
        ctx.textAlign = 'center';
        ctx.font = '600 10px "Roboto Condensed", sans-serif';
        if (this.labelFree(pt.x, pt.y - 12, 64, 12)) ctx.fillText(`${u.def.short} ${d < 1000 ? Math.round(d) + 'm' : (d / 1000).toFixed(1) + 'km'}`, pt.x, pt.y - 12);
        this.markers.push({ u, x: pt.x, y: pt.y, air: false });
      }
    }
    // installations: always known (fixed sites), labelled out to 8 km
    for (const st of g.world.structures.list) {
      const d = st.pos.distanceTo(cam);
      if (d > 8000) continue;
      _u.copy(st.pos);
      _u.y += st.h + 4;
      if (!this.project(_u, pt) || pt.x < -20 || pt.x > W + 20 || pt.y < -20 || pt.y > H + 20) continue;
      const enemy = st.team !== p.team;
      const col = !st.alive ? 'rgba(170,180,186,0.7)' : enemy ? '#ff3b4e' : '#4fb3ff';
      this.structureIcon(ctx, st.kind, pt.x, pt.y, 7, col, st.alive);
      if (d < 6000 && (st.alive || enemy)) {
        ctx.textAlign = 'center';
        ctx.font = '600 10px "Roboto Condensed", sans-serif';
        ctx.fillStyle = col;
        ctx.fillText(`${st.kind === 'radar' ? 'RADAR' : 'FUEL'} ${st.alive ? (d < 1000 ? Math.round(d) + 'm' : (d / 1000).toFixed(1) + 'km') : 'DESTROYED'}`, pt.x, pt.y - 12);
      }
    }
    // incoming missiles aimed at the player (and lockable missiles for naval SAM)
    for (let i = 0; i < g.world.missiles.count; i++) {
      const m = g.world.missiles.items[i];
      if (!m.alive || m.team === p.team) continue;
      const threat = m.target === p;
      if (!threat && !(p.domain === 'naval' && m.pos.distanceTo(p.pos) < 12000)) continue;
      if (!this.project(m.pos, pt)) continue;
      ctx.strokeStyle = threat ? '#ff3b4e' : '#ffb020';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
      ctx.moveTo(pt.x - 10, pt.y); ctx.lineTo(pt.x + 10, pt.y);
      ctx.stroke();
      this.markers.push({ u: m, x: pt.x, y: pt.y, air: false });
    }
    this.drawEdgeArrows(ctx, W, H);
  }

  /**
   * Reserve a centred label box for this frame. Returns false when it would overlap one already drawn, unless
   * `force` (aircraft labels always draw, and still claim their space so ground labels make way).
   */
  private labelFree(cx: number, cy: number, w: number, h: number, force = false) {
    const L = this.labels, x0 = cx - w / 2, y0 = cy - h / 2;
    if (!force) {
      for (let i = 0; i < this.labelN; i++) {
        const o = i * 4;
        if (x0 < L[o] + L[o + 2] && L[o] < x0 + w && y0 < L[o + 1] + L[o + 3] && L[o + 1] < y0 + h) return false;
      }
    }
    if (this.labelN < L.length / 4) { const o = this.labelN++ * 4; L[o] = x0; L[o + 1] = y0; L[o + 2] = w; L[o + 3] = h; }
    return true;
  }

  /** Whether the player carries a missile that can be fired at this target. */
  private canMissile(p: Unit, t: Unit) {
    return p.weapons.some((w) => w.def.kind === 'missile' && w.ammo > 0 && w.def.targets.includes(t.domain));
  }

  /**
   * High-visibility enemy aircraft marker: a diamond bracket that stays readable against sky and terrain, with the
   * type, range, speed and closure rate (+ closing, - opening) underneath.
   */
  private airMarker(ctx: CanvasRenderingContext2D, u: Unit, x: number, y: number, d: number, own: boolean) {
    const p = this.game.player!;
    const s = 11;
    ctx.save();
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(x, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s, y); ctx.closePath();
    ctx.stroke();
    ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    _e.subVectors(p.pos, u.pos);
    const closure = _e.lengthSq() > 1 ? (u.vel.dot(_e) - p.vel.dot(_e)) / _e.length() : 0;
    ctx.textAlign = 'center';
    // the locked aircraft is named by its lock bracket; the others carry the type above the diamond
    if (u !== p.lock && this.labelFree(x, y - s - 9, 56, 12, true)) {
      ctx.font = '700 11px "Roboto Condensed", sans-serif';
      ctx.fillText(u.def.short, x, y - s - 9);
    }
    // range and closure (km/h, + closing) on one line under the diamond
    if (this.labelFree(x, y + s + 9, 84, 11, true)) {
      ctx.font = '600 10px "Roboto Mono", monospace';
      ctx.globalAlpha = own ? 1 : 0.75;
      ctx.fillText(`${(d / 1000).toFixed(1)}km ${closure >= 0 ? '+' : '-'}${Math.abs(Math.round(closure * 3.6))}`, x, y + s + 9);
    }
    ctx.restore();
  }

  /**
   * Gun lead pip on an aircraft: a pulsing circle where the burst has to go, joined to the aircraft by a dashed line.
   * Green with IN SOLUTION when the sight covers it, amber while it does not.
   */
  private drawGunLead(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const sol = this.game.gunSol;
    if (!sol.target || !sol.target.alive) return;
    const lp = { x: 0, y: 0 }, tp = { x: 0, y: 0 };
    if (!this.project(sol.lead, lp) || lp.x < -40 || lp.x > W + 40 || lp.y < -40 || lp.y > H + 40) return;
    const col = sol.on ? '#38f27a' : '#ffb020';
    const r = 9 + Math.sin(this.time * 9) * 2.5;
    ctx.save();
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(0,0,0,0.7)';
    ctx.shadowBlur = 3;
    ctx.beginPath();
    ctx.arc(lp.x, lp.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillRect(lp.x - 1.5, lp.y - 1.5, 3, 3);
    if (this.project(sol.target.pos, tp)) {
      ctx.setLineDash(_dash);
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.moveTo(tp.x, tp.y);
      ctx.lineTo(lp.x, lp.y);
      ctx.stroke();
      ctx.setLineDash(_solid);
      ctx.globalAlpha = 1;
    }
    // the sight itself changes colour so the call is readable without looking away from the target
    const cx = W / 2, cy = H / 2;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '800 12px "Roboto Condensed", sans-serif';
    ctx.fillText(sol.on ? 'IN SOLUTION' : 'LEAD', cx, cy + 44);
    ctx.font = '600 10px "Roboto Mono", monospace';
    ctx.fillText(`${sol.tof.toFixed(1)}s`, cx, cy + 57);
    ctx.restore();
  }

  /** Missile seeker field of view: a ring at the lock weapon's cone, shown until a lock is held. */
  private drawSeekerRing(ctx: CanvasRenderingContext2D, W: number, H: number, p: Unit) {
    const g = this.game;
    if (p.lock && g.lockAcquire <= 0) return;
    const w = g.airMissile();
    if (!w || !w.def.missile) return;
    const cam = g.scene.camera as THREE.PerspectiveCamera;
    const half = (cam.fov * Math.PI) / 360;
    const cone = (w.def.missile.lockCone * Math.PI) / 180;
    const r = Math.min(Math.min(W, H) * 0.46, (Math.tan(Math.min(cone, 1.3)) / Math.tan(half)) * (H / 2));
    ctx.save();
    ctx.strokeStyle = g.lockAcquire > 0 ? 'rgba(255,176,32,0.8)' : 'rgba(223,232,238,0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash(_dash);
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash(_solid);
    ctx.restore();
  }

  /**
   * Edge arrows for what matters but is off screen: the locked target, then the three nearest hostile aircraft or
   * missiles inbound on the player. Each arrow points the way to turn and carries the range.
   */
  private drawEdgeArrows(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const g = this.game;
    const p = g.player!;
    for (const e of _edge) { e.t = null; e.d = Infinity; }
    const offer = (t: Unit | Missile, d: number) => {
      if (t === p.lock || this.onScreen(t.pos, W, H)) return;
      for (let i = 0; i < EDGE_MAX; i++) {
        if (d < _edge[i].d) {
          for (let j = EDGE_MAX - 1; j > i; j--) { _edge[j].t = _edge[j - 1].t; _edge[j].d = _edge[j - 1].d; }
          _edge[i].t = t; _edge[i].d = d;
          return;
        }
      }
    };
    for (const u of g.world.units) {
      if (!u.alive || u.team === p.team || u.domain !== 'air' || u.scripted) continue;
      if (!g.visible.has(u) && !g.spotted.has(u)) continue;
      const d = u.pos.distanceTo(p.pos);
      if (d < AIR_LOCK_RANGE) offer(u, d);
    }
    for (let i = 0; i < g.world.missiles.count; i++) {
      const m = g.world.missiles.items[i];
      if (m.alive && m.team !== p.team && m.target === p) offer(m, m.pos.distanceTo(p.pos));
    }
    const lk = p.lock;
    if (lk && lk.alive && !this.onScreen(lk.pos, W, H)) this.edgeArrow(ctx, W, H, lk.pos, '#ffb020', 'LOCK', lk.pos.distanceTo(p.pos));
    for (const e of _edge) {
      if (!e.t) continue;
      this.edgeArrow(ctx, W, H, e.t.pos, e.t instanceof Missile ? '#ff3b4e' : 'rgba(255,59,78,0.85)', e.t instanceof Missile ? 'MSL' : (e.t as Unit).def.short, e.d);
    }
  }

  private onScreen(pos: THREE.Vector3, W: number, H: number) {
    const pt = { x: 0, y: 0 };
    return this.project(pos, pt) && pt.x >= 0 && pt.x <= W && pt.y >= 0 && pt.y <= H;
  }

  private edgeArrow(ctx: CanvasRenderingContext2D, W: number, H: number, pos: THREE.Vector3, col: string, label: string, d: number) {
    const cam = this.game.scene.camera;
    _e.copy(pos).applyMatrix4(cam.matrixWorldInverse);
    // camera space: +x right, +y up, -z ahead; behind the camera the direction still reads as "turn this way"
    let ax = _e.x, ay = -_e.y;
    if (Math.abs(ax) + Math.abs(ay) < 1e-3) ax = 1;
    const a = Math.atan2(ay, ax);
    const mx = W / 2 - 64, my = H / 2 - 56;
    const k = Math.min(mx / Math.max(1e-3, Math.abs(Math.cos(a))), my / Math.max(1e-3, Math.abs(Math.sin(a))));
    const x = W / 2 + Math.cos(a) * k, y = H / 2 + Math.sin(a) * k;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = col;
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.shadowBlur = 4;
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(14, 0); ctx.lineTo(-6, -10); ctx.lineTo(-2, 0); ctx.lineTo(-6, 10); ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.font = '700 10px "Roboto Condensed", sans-serif';
    const ty = Math.sin(a) > 0.3 ? -20 : 22;
    ctx.fillText(label, 0, ty);
    ctx.font = '600 9px "Roboto Mono", monospace';
    ctx.fillText(d < 1000 ? `${Math.round(d)}m` : `${(d / 1000).toFixed(1)}km`, 0, ty + (ty < 0 ? -11 : 11));
    ctx.restore();
  }

  /** Letterbox and caption over the slow-motion kill cam. */
  private drawKillCam(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const k = this.game.killCam!;
    const ein = Math.min(1, k.t / 0.35), eout = Math.min(1, (k.dur - k.t) / 0.35);
    const e = Math.max(0, Math.min(ein, eout));
    const bar = H * 0.11 * e;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, bar);
    ctx.fillRect(0, H - bar, W, bar);
    ctx.globalAlpha = e;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb020';
    ctx.font = '800 20px "Roboto Condensed", sans-serif';
    ctx.fillText(k.title, W / 2, H - bar - 34);
    ctx.fillStyle = '#dfe8ee';
    ctx.font = '600 13px "Roboto Condensed", sans-serif';
    ctx.fillText(k.sub, W / 2, H - bar - 14);
    ctx.font = '600 10px "Roboto Condensed", sans-serif';
    ctx.fillStyle = 'rgba(223,232,238,0.6)';
    ctx.textAlign = 'left';
    ctx.fillText(this.game.spectator ? 'SLOW MOTION ×0.2' : 'SLOW MOTION ×0.2 · FIRE TO SKIP', 16, H - bar / 2);
    ctx.globalAlpha = 1;
  }

  /** Radar mast with a sweep arc, or a fuel tank; struck through when destroyed. */
  private structureIcon(ctx: CanvasRenderingContext2D, kind: 'radar' | 'fueltank', x: number, y: number, s: number, col: string, alive: boolean) {
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (kind === 'radar') {
      ctx.moveTo(x - s * 0.6, y + s); ctx.lineTo(x, y - s * 0.3); ctx.lineTo(x + s * 0.6, y + s);
      ctx.moveTo(x - s * 0.3, y + s * 0.35); ctx.lineTo(x + s * 0.3, y + s * 0.35);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y - s * 0.3, s * 0.8, -Math.PI * 0.85, -Math.PI * 0.15); ctx.stroke();
    } else {
      ctx.rect(x - s * 0.8, y - s * 0.5, s * 1.6, s * 1.3);
      ctx.stroke();
      ctx.beginPath(); ctx.ellipse(x, y - s * 0.5, s * 0.8, s * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (!alive) { ctx.beginPath(); ctx.moveTo(x - s, y - s); ctx.lineTo(x + s, y + s); ctx.moveTo(x + s, y - s); ctx.lineTo(x - s, y + s); ctx.stroke(); }
  }

  private drawFlightHud(ctx: CanvasRenderingContext2D, W: number, H: number, p: Unit) {
    const g = this.game;
    const cam = g.scene.camera;
    ctx.strokeStyle = 'rgba(56,242,122,0.75)';
    ctx.fillStyle = 'rgba(56,242,122,0.9)';
    ctx.lineWidth = 1.2;
    ctx.font = '500 10px "Roboto Mono", monospace';
    // pitch ladder around the camera heading
    const yaw = Math.atan2(_u.set(0, 0, -1).applyQuaternion(cam.quaternion).x, _u.z);
    const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
    for (let deg = -60; deg <= 60; deg += 10) {
      const pr = (deg * Math.PI) / 180;
      const mk = (dy: number, o: { x: number; y: number }) => {
        _v.set(Math.sin(yaw + dy) * Math.cos(pr), Math.sin(pr), Math.cos(yaw + dy) * Math.cos(pr)).multiplyScalar(1000).add(cam.position);
        return this.project(_v, o);
      };
      if (!mk(0.06, a) || !mk(-0.06, b)) continue;
      if (Math.abs((a.y + b.y) / 2 - H / 2) > H * 0.36) continue;
      ctx.setLineDash(deg < 0 ? [4, 4] : []);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.setLineDash([]);
      if (deg) { ctx.textAlign = 'left'; ctx.fillText(String(deg), b.x + 4, b.y); }
    }
    // flight path marker
    _v.copy(p.pos).addScaledVector(p.vel.lengthSq() > 1 ? _u.copy(p.vel).normalize() : p.forward(_u), 800);
    if (this.project(_v, a)) {
      ctx.beginPath(); ctx.arc(a.x, a.y, 6, 0, Math.PI * 2);
      ctx.moveTo(a.x - 14, a.y); ctx.lineTo(a.x - 6, a.y); ctx.moveTo(a.x + 6, a.y); ctx.lineTo(a.x + 14, a.y); ctx.moveTo(a.x, a.y - 6); ctx.lineTo(a.x, a.y - 11);
      ctx.stroke();
    }
    // nose (gun boresight)
    _v.copy(p.pos).addScaledVector(p.forward(_u), 1000);
    if (this.project(_v, a)) { ctx.beginPath(); ctx.moveTo(a.x - 8, a.y); ctx.lineTo(a.x + 8, a.y); ctx.moveTo(a.x, a.y - 8); ctx.lineTo(a.x, a.y + 8); ctx.stroke(); }
    // speed / altitude boxes
    const cx = W / 2, cy = H / 2;
    const kmh = Math.round(p.speed * 3.6);
    const alt = Math.round(p.pos.y);
    const agl = Math.round(p.pos.y - g.world.terrain.surfaceAt(p.pos.x, p.pos.z));
    const box = (x: number, label: string, val: string, sub: string) => {
      ctx.strokeRect(x - 34, cy - 12, 68, 24);
      ctx.textAlign = 'center';
      ctx.font = '600 14px "Roboto Mono", monospace';
      ctx.fillText(val, x, cy);
      ctx.font = '500 9px "Roboto Mono", monospace';
      ctx.fillText(label, x, cy - 30);
      ctx.fillText(sub, x, cy - 19);
    };
    const off = Math.min(160, W * 0.18);
    box(cx - off, 'SPD km/h', String(kmh), `G ${p.gLoad.toFixed(1)}`);
    box(cx + off, 'ALT m', String(alt), `AGL ${agl}`);
    ctx.textAlign = 'center';
    ctx.font = '500 10px "Roboto Mono", monospace';
    ctx.fillText(`THR ${Math.round(p.throttle * 100)}%${p.controls.afterburner ? ' A/B' : ''}  HDG ${String(Math.round(((Math.atan2(p.vel.x, p.vel.z) * 180) / Math.PI + 360) % 360)).padStart(3, '0')}`, cx, cy + Math.min(110, H * 0.28));
  }

  private drawScope(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const g = this.game;
    const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.46;
    ctx.fillStyle = 'rgba(0,0,0,0.88)';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.arc(cx, cy, R, 0, Math.PI * 2, true);
    ctx.fill('evenodd');
    const tint = g.sensor === 'day' ? 'rgba(20,20,20,0.95)' : 'rgba(180,255,200,0.9)';
    ctx.strokeStyle = tint;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - R, cy); ctx.lineTo(cx - 30, cy);
    ctx.moveTo(cx + 30, cy); ctx.lineTo(cx + R, cy);
    ctx.moveTo(cx, cy + 30); ctx.lineTo(cx, cy + R);
    ctx.stroke();
    // stadia / mil ticks
    ctx.fillStyle = tint;
    for (let i = 1; i <= 8; i++) {
      const s = i * R * 0.09;
      ctx.fillRect(cx - s - 0.5, cy - (i % 2 ? 3 : 6), 1, i % 2 ? 6 : 12);
      ctx.fillRect(cx + s - 0.5, cy - (i % 2 ? 3 : 6), 1, i % 2 ? 6 : 12);
      ctx.fillRect(cx - (i % 2 ? 3 : 6), cy + s - 0.5, i % 2 ? 6 : 12, 1);
    }
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy + 10); ctx.lineTo(cx, cy + 2); ctx.lineTo(cx + 8, cy + 10);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(120,150,170,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.font = '500 11px "Roboto Mono", monospace';
    ctx.fillStyle = '#dfe8ee';
    ctx.textAlign = 'left';
    const mag = g.rig.zoom === 1 ? '4×' : '10×';
    ctx.fillText(`${mag}  ${g.sensor === 'day' ? 'DAY TV' : g.sensor === 'whot' ? 'FLIR WHOT' : 'FLIR BHOT'}`, cx - R * 0.62, cy - R * 0.72);
    ctx.fillText(`RNG ${g.rig.aimDist >= 4990 ? '----' : Math.round(g.rig.aimDist)} m`, cx - R * 0.62, cy - R * 0.72 + 15);
  }

  private drawTop(ctx: CanvasRenderingContext2D, W: number, y0: number) {
    const g = this.game;
    if (g.bootcamp) return; // the tutorial card owns the top strip
    // centre the ticket strip in the gap between the minimap and the top-right button bar
    if (this.trLeft <= 0) this.trLeft = this.topRight.getBoundingClientRect().left || W - 310;
    const left = 124, right = Math.min(W, this.trLeft - 8);
    const cx = Math.min(W / 2, (left + right) / 2);
    const bw = Math.max(40, Math.min(110, (right - left) / 2 - 62));
    if (g.director) {
      const [a, b] = g.director.tickets;
      const max = Math.max(a, b, 1);
      ctx.fillStyle = 'rgba(12,18,24,0.6)';
      ctx.fillRect(cx - bw - 30, y0, bw * 2 + 60, 18);
      ctx.fillStyle = '#4fb3ff';
      ctx.fillRect(cx - 30 - bw * (a / max), y0 + 4, bw * (a / max), 6);
      ctx.fillStyle = '#ff3b4e';
      ctx.fillRect(cx + 30, y0 + 4, bw * (b / max), 6);
      ctx.font = '600 12px "Roboto Mono", monospace';
      ctx.textAlign = 'right'; ctx.fillStyle = '#4fb3ff'; ctx.fillText(String(a), cx - bw - 34, y0 + 8);
      ctx.textAlign = 'left'; ctx.fillStyle = '#ff3b4e'; ctx.fillText(String(b), cx + bw + 34, y0 + 8);
      ctx.textAlign = 'center'; ctx.fillStyle = '#dfe8ee';
      const tl = g.setup.timeLimit;
      ctx.fillText(fmtTime(tl ? Math.max(0, tl - g.world.time) : g.world.time), cx, y0 + 8);
    }
    // capture points
    const pts = g.world.points;
    const step = 22;
    let x = cx - ((pts.length - 1) * step) / 2;
    for (const p of pts) {
      ctx.fillStyle = p.owner === 0 ? '#4fb3ff' : p.owner === 1 ? '#ff3b4e' : 'rgba(223,232,238,0.5)';
      ctx.beginPath();
      ctx.arc(x, y0 + 30, 7, 0, Math.PI * 2);
      ctx.fill();
      if (Math.abs(p.progress) > 0.02 && Math.abs(p.progress) < 1) {
        ctx.strokeStyle = p.progress > 0 ? '#4fb3ff' : '#ff3b4e';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y0 + 30, 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.abs(p.progress)); ctx.stroke();
      }
      ctx.fillStyle = '#0b0f14';
      ctx.font = '700 9px "Roboto Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.id, x, y0 + 30.5);
      x += step;
    }
    // kill feed (right, under the top buttons)
    ctx.textAlign = 'right';
    ctx.font = '600 11px "Roboto Condensed", sans-serif';
    this.kills.forEach((k, i) => {
      ctx.fillStyle = k.good ? 'rgba(79,179,255,0.95)' : 'rgba(255,59,78,0.95)';
      ctx.fillText(k.text, W - 14, y0 + 60 + i * 14);
    });
  }

  private drawMinimap(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, p: Unit) {
    const g = this.game;
    const R = size / 2, cx = x + R, cy = y + R;
    const range = p.domain === 'air' ? 9000 : p.domain === 'naval' ? 9000 : 3000;
    const k = R / range;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(10,16,22,0.72)';
    ctx.fillRect(x, y, size, size);
    const head = g.rig.yaw;
    const rot = (dx: number, dz: number) => {
      // heading-up: forward is screen up, world +X (left of heading-0) is screen left
      const c = Math.cos(-head), s = Math.sin(-head);
      const rx = dx * c + dz * s, rz = -dx * s + dz * c;
      return [cx - rx * k, cy - rz * k];
    };
    ctx.strokeStyle = 'rgba(120,150,170,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, R * 0.5, 0, Math.PI * 2); ctx.stroke();
    for (const pt of g.world.points) {
      const [sx, sy] = rot(pt.x - p.pos.x, pt.z - p.pos.z);
      ctx.fillStyle = pt.owner === 0 ? '#4fb3ff' : pt.owner === 1 ? '#ff3b4e' : '#aab';
      ctx.font = '700 9px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(pt.id, sx, sy);
    }
    for (const st of g.world.structures.list) {
      const [sx, sy] = rot(st.pos.x - p.pos.x, st.pos.z - p.pos.z);
      this.structureIcon(ctx, st.kind, sx, sy, 3.5, !st.alive ? 'rgba(170,180,186,0.6)' : st.team !== p.team ? '#ff3b4e' : '#4fb3ff', st.alive);
    }
    for (const u of g.world.units) {
      if (!u.alive || u === p) continue;
      const enemy = u.team !== p.team;
      if (enemy && !g.spotted.has(u) && !g.visible.has(u)) continue;
      const [sx, sy] = rot(u.pos.x - p.pos.x, u.pos.z - p.pos.z);
      ctx.fillStyle = enemy ? '#ff3b4e' : Object.values(g.group).includes(u) ? '#38f27a' : '#4fb3ff';
      ctx.fillRect(sx - (u.domain === 'naval' ? 3 : 2), sy - 2, u.domain === 'naval' ? 6 : 4, 4);
    }
    for (let i = 0; i < g.world.missiles.count; i++) {
      const m = g.world.missiles.items[i];
      if (!m.alive) continue;
      const [sx, sy] = rot(m.pos.x - p.pos.x, m.pos.z - p.pos.z);
      ctx.fillStyle = m.team === p.team ? '#dfe8ee' : '#ffb020';
      ctx.fillRect(sx - 1, sy - 1, 2, 2);
    }
    ctx.restore();
    // RWR ring
    const r = p.rwr;
    if (r.search > 0 || r.lock > 0 || r.launch > 0) {
      const lvl = r.launch > 0 ? 2 : r.lock > 0 ? 1 : 0;
      const blink = lvl === 2 ? Math.sin(this.time * 20) > 0 : true;
      if (blink) {
        const brg = r.bearing - head;
        ctx.strokeStyle = lvl === 2 ? '#ff3b4e' : lvl === 1 ? '#ffb020' : '#dfe8ee';
        ctx.lineWidth = 4;
        ctx.beginPath();
        // bearing measured like heading: atan2(dx, dz); screen angle: up = 0
        const a0 = -Math.PI / 2 - brg;
        ctx.arc(cx, cy, R - 2, a0 - 0.3, a0 + 0.3);
        ctx.stroke();
      }
    }
    if (r.laser > 0) {
      ctx.strokeStyle = '#ffb020';
      ctx.lineWidth = 3;
      const a0 = -Math.PI / 2 - (r.laserBearing - head);
      ctx.beginPath(); ctx.arc(cx, cy, R - 6, a0 - 0.2, a0 + 0.2); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(120,150,170,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#38f27a';
    ctx.beginPath(); ctx.moveTo(cx, cy - 6); ctx.lineTo(cx - 4, cy + 4); ctx.lineTo(cx + 4, cy + 4); ctx.closePath(); ctx.fill();
  }

  /** Top-down module diagram + status bars. Returns the y below it. */
  private drawDamage(ctx: CanvasRenderingContext2D, x: number, y: number, p: Unit): number {
    const lay = p.layout;
    const [Wd, , L] = p.def.dims;
    const bw = 104, bh = 46;
    const s = Math.min(bw / (Wd * 1.15), bh / (L * 1.05));
    const cx = x + bw / 2, cy = y + bh / 2;
    ctx.fillStyle = 'rgba(10,16,22,0.6)';
    ctx.fillRect(x, y, bw, bh);
    // vehicle drawn nose-right for a compact strip
    lay.modules.forEach((m, i) => {
      const f = p.modHp[i] / p.modMax[i];
      ctx.fillStyle = f <= 0 ? '#3a1216' : f < 0.35 ? '#ff3b4e' : f < 0.75 ? '#ffb020' : m.kind === 'crew' || m.kind === 'pilot' ? 'rgba(79,179,255,0.7)' : 'rgba(138,154,166,0.45)';
      const x0 = cx + m.box.min[2] * s, x1 = cx + m.box.max[2] * s;
      const y0 = cy + m.box.min[0] * s, y1 = cy + m.box.max[0] * s;
      ctx.fillRect(x0, y0, Math.max(1.5, x1 - x0), Math.max(1.5, y1 - y0));
    });
    let yy = y + bh + 4;
    ctx.font = '600 10px "Roboto Condensed", sans-serif';
    ctx.textAlign = 'left';
    if (p.domain !== 'ground') {
      const f = clamp(p.hp / p.def.hp, 0, 1);
      ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(x, yy, bw, 4);
      ctx.fillStyle = f > 0.5 ? '#38f27a' : f > 0.25 ? '#ffb020' : '#ff3b4e'; ctx.fillRect(x, yy, bw * f, 4);
      yy += 8;
    }
    const tags: [string, string][] = [];
    if (p.fire > 0) tags.push(['FIRE', '#ff3b4e']);
    if (p.flooding > 0.02) tags.push([`FLOOD ${Math.round(p.flooding * 100)}%`, '#4adede']);
    if (p.controls.repair) tags.push([`REPAIR ${Math.max(0, 10 - p.repairTimer).toFixed(0)}s`, '#ffb020']);
    if (p.domain === 'ground') tags.push([`CREW ${p.crewAlive()}/${p.crewTotal()}`, '#8a9aa6']);
    if (p.aps > 0) tags.push([`APS ${p.aps}`, '#b8f04a']);
    tags.forEach(([t, c], i) => { ctx.fillStyle = c; ctx.fillText(t, x, yy + 5 + i * 12); });
    return yy + tags.length * 12;
  }

  private drawObjectives(ctx: CanvasRenderingContext2D, x: number, y: number) {
    const m = this.game.mission;
    if (!m) return y;
    ctx.font = '600 11px "Roboto Condensed", sans-serif';
    ctx.textAlign = 'left';
    for (const s of m.states) {
      ctx.fillStyle = s.failed ? '#ff3b4e' : s.done ? '#38f27a' : '#dfe8ee';
      const pct = s.def.kind === 'protect' ? '' : ` ${Math.round(s.progress * 100)}%`;
      ctx.fillText(`${s.done ? '✓' : s.failed ? '✗' : '○'} ${truncate(s.def.label, 28)}${s.done ? '' : pct}`, x, y + 6);
      y += 14;
    }
    return y;
  }

  private drawFeed(ctx: CanvasRenderingContext2D, x: number, y: number) {
    const g = this.game;
    ctx.font = '500 11px "Roboto Condensed", sans-serif';
    ctx.textAlign = 'left';
    const now = g.world.time;
    const maxW = Math.min(260, this.W * 0.34);
    const items = g.feed.filter((f) => now - f.t < 9).slice(-4);
    for (const f of items) {
      const a = clamp(9 - (now - f.t), 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = f.tone === 'good' ? '#38f27a' : f.tone === 'bad' ? '#ff3b4e' : f.tone === 'warn' ? '#ffb020' : '#c9d6df';
      ctx.fillText(truncate(f.text, Math.floor(maxW / 5.5)), x, y + 6);
      y += 14;
    }
    ctx.globalAlpha = 1;
  }

  private drawWeapons(ctx: CanvasRenderingContext2D, W: number, H: number, p: Unit) {
    const g = this.game;
    const cx = W * 0.44;
    const lines: [string, string, number][] = [];
    const slotLine = (w: WeaponState | undefined, tag: string) => {
      if (!w) return;
      const shell = w.def.shells ? SHELLS[w.def.shells[w.shellIdx % w.def.shells.length]] : null;
      const total = w.def.reload * (w.mount.slot === 'primary' ? p.reloadMul() : 1);
      lines.push([`${tag} ${w.def.name}${shell ? ` · ${shell.type}` : ''}`, `${w.ammo}`, w.cooldown > 0 ? 1 - w.cooldown / Math.max(total, w.def.magReload ?? 0, 0.01) : 1]);
    };
    slotLine(p.weaponsInSlot('primary')[0], '1');
    slotLine(p.weaponsInSlot('secondary')[0], '2');
    const ter = p.weaponsInSlot('tertiary');
    if (ter.length) slotLine(ter[p.terSel % ter.length], '3');
    ctx.font = '500 11px "Roboto Mono", monospace';
    let y = H - 14 - (lines.length - 1) * 14;
    // status line
    let status = '';
    if (p.domain === 'ground') status = `${Math.round(Math.abs(p.speed) * 3.6)} km/h${p.speed < -0.3 ? ' R' : ''}${g.cruise ? ' · CRUISE' : ''}`;
    if (p.domain === 'naval') status = `${(Math.abs(p.speed) * 1.944).toFixed(0)} kn · ${TELEGRAPH_LABELS[g.telegraph]}`;
    if (isSub(p)) status += ` · ${Math.round(p.depth)} m${p.depthCmd !== p.depth ? ` → ${Math.round(p.depthCmd)}` : ''} · ${p.submerged() ? 'DEEP' : p.depth > 2 ? 'PERISCOPE' : 'SURFACED'}`;
    if (isJet(p) && p.cat >= 0) status = 'CATAPULT · HOLD';
    else if (isJet(p) && p.trap >= 0) status = 'ON DECK · REARMING';
    else if (isJet(p) && p.landing) status = `FINAL APPROACH · ${Math.round(p.speed * 1.944)} kt`;
    if (isHeli(p)) status = `${Math.round(p.speed * 3.6)} km/h · AGL ${Math.round(p.pos.y - g.world.terrain.surfaceAt(p.pos.x, p.pos.z))} m`;
    ctx.textAlign = 'left';
    if (status) { ctx.fillStyle = '#dfe8ee'; ctx.fillText(status, cx - 110, y - 18); }
    for (const [label, ammo, f] of lines) {
      ctx.fillStyle = 'rgba(10,16,22,0.5)';
      ctx.fillRect(cx - 112, y - 7, 224, 13);
      ctx.fillStyle = f >= 1 ? 'rgba(56,242,122,0.35)' : 'rgba(255,176,32,0.35)';
      ctx.fillRect(cx - 112, y - 7, 224 * clamp(f, 0, 1), 13);
      ctx.fillStyle = '#dfe8ee';
      ctx.textAlign = 'left';
      ctx.fillText(truncate(label, 30), cx - 108, y);
      ctx.textAlign = 'right';
      ctx.fillText(ammo, cx + 108, y);
      y += 14;
    }
  }

  private drawWarnings(ctx: CanvasRenderingContext2D, W: number, H: number, p: Unit) {
    if (!p.alive) return;
    const g = this.game;
    const warns: [string, string][] = [];
    const r = p.rwr;
    if (r.launch > 0) warns.push([p.domain === 'naval' ? 'VAMPIRE · MISSILE INBOUND' : 'MISSILE LAUNCH', '#ff3b4e']);
    else if (r.lock > 0) warns.push(['RADAR LOCK', '#ffb020']);
    if (r.laser > 0) warns.push([p.domain === 'ground' && p.smokeCharges > 0 ? 'LASER WARNING · SMOKE' : 'LASER WARNING', '#ffb020']);
    for (const sh of g.world.support.shells) {
      if (sh.team !== p.team && sh.impact.distanceToSquared(p.pos) < 300 * 300) { warns.push(['INCOMING ARTILLERY · MOVE', '#ff3b4e']); break; }
    }
    if (isJet(p)) {
      if (p.stalled) warns.push(['STALL', '#ff3b4e']);
      const agl = p.pos.y - g.world.terrain.surfaceAt(p.pos.x, p.pos.z);
      if (agl < 160 && p.vel.y < -15) warns.push(['PULL UP', '#ff3b4e']);
    }
    if (p.fire > 0) warns.push(['FIRE', '#ff3b4e']);
    if (!p.canFirePrimary()) warns.push(['MAIN GUN DISABLED', '#ffb020']);
    if (p.domain === 'ground' && p.mobility() === 0) warns.push(['IMMOBILIZED', '#ffb020']);
    if (isSub(p) && p.transient > 0) warns.push(['TRANSIENT · POSITION EXPOSED', '#ffb020']);
    if (!warns.length) return;
    const blink = Math.sin(this.time * 9) > -0.3;
    if (!blink) return;
    ctx.textAlign = 'center';
    ctx.font = '800 15px "Roboto Condensed", sans-serif';
    warns.slice(0, 2).forEach(([t, c], i) => { ctx.fillStyle = c; ctx.fillText(t, W / 2, H * 0.64 + i * 18); });
    // laser warning receiver: chevron around the crosshair pointing at the emitter
    if (r.laser > 0) {
      const a = -(r.laserBearing - g.rig.yaw) - Math.PI / 2;
      const R = Math.min(W, H) * 0.2;
      const cx = W / 2 + Math.cos(a) * R, cy = H / 2 + Math.sin(a) * R;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillStyle = '#ffb020';
      ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(10, 6); ctx.lineTo(0, 1); ctx.lineTo(-10, 6); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.font = '700 10px "Roboto Condensed", sans-serif';
      ctx.fillStyle = '#ffb020';
      ctx.fillText('LWR', cx, cy + 16);
    }
  }

  /** Tactical Score and the state of running call-ins, under the top-right buttons. */
  private drawSupport(ctx: CanvasRenderingContext2D, W: number) {
    const g = this.game;
    const sup = g.world.support;
    const x = W - 14 - this.sarPx;
    let y = 74;
    ctx.save();
    // readable over bright snow / sand skies
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 3;
    ctx.textAlign = 'right';
    ctx.font = '700 13px "Roboto Mono", monospace';
    const ready = CALL_INS.some((c) => sup.canCall(0, c.id));
    ctx.fillStyle = ready ? '#38f27a' : '#dfe8ee';
    ctx.fillText(`TS ${Math.floor(sup.score[0])}`, x, y);
    ctx.font = '600 11px "Roboto Condensed", sans-serif';
    const line = (t: string, c: string) => { y += 15; ctx.fillStyle = c; ctx.fillText(t, x, y); };
    const w = g.world;
    if (w.awacsActive(0)) line(`AWACS ${Math.ceil(w.awacsUntil[0] - w.time)} s / ${AWACS_SECONDS}`, '#4fb3ff');
    if (w.awacsActive(1)) line('ENEMY AWACS · EXPOSED', '#ff3b4e');
    for (const r of sup.strikes) {
      if (r.team !== 0) continue;
      const d = r.jet.alive ? Math.hypot(r.jet.pos.x - r.point.x, r.jet.pos.z - r.point.z) : 0;
      line(r.phase === 'ingress' ? `${r.jet.def.short} INBOUND ${(d / 1000).toFixed(1)} km · LASE` : r.bomb?.alive ? 'BOMB AWAY · HOLD LASER' : `${r.jet.def.short} EGRESS`, '#ffb020');
    }
    const ours = sup.shells.filter((s) => s.team === 0);
    if (ours.length) line(`ARTY ${ours.length} RDS · ${gridRef(w, ours[0].impact.x, ours[0].impact.z)}`, '#4fb3ff');
    if (g.player?.ecmOn) line('ECM RADIATING', '#ffb020');
    // weather: shown once it starts to bite, with the optical visibility the sights now get
    const wx = w.weather;
    if (wx.cur.optics < 0.97) {
      const clearing = wx.blend < 1 && wx.to === 'clear';
      line(`${clearing ? 'CLEARING' : wx.cur.label} · VIS ${(wx.visibility() / 1000).toFixed(1)} km`, '#c9dbe8');
      line(`WIND ${Math.round(wx.cur.wind)} m/s${wx.cur.thermal < 0.9 ? ` · IR ${Math.round(wx.cur.thermal * 100)}%` : ''}`, '#c9dbe8');
    }
    ctx.restore();
  }

  /** Box on the target an airstrike is lased onto. */
  private drawDesignation(ctx: CanvasRenderingContext2D) {
    const g = this.game;
    const pt = { x: 0, y: 0 };
    for (const r of g.world.support.strikes) {
      if (r.team !== 0) continue;
      _v.copy(r.target?.alive ? r.target.pos : r.point);
      if (!this.project(_v, pt)) continue;
      const s = 14 + Math.sin(this.time * 8) * 2;
      ctx.strokeStyle = '#ffb020';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y - s); ctx.lineTo(pt.x + s, pt.y); ctx.lineTo(pt.x, pt.y + s); ctx.lineTo(pt.x - s, pt.y); ctx.closePath();
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = '700 10px "Roboto Condensed", sans-serif';
      ctx.fillStyle = '#ffb020';
      ctx.fillText('LASER', pt.x, pt.y - s - 8);
    }
  }

  /** Cached 128 px tile of grey noise for video static. */
  private noise() {
    if (!this.noiseImg) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const x = c.getContext('2d')!;
      const img = x.createImageData(128, 128);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() * 255;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      x.putImageData(img, 0, 0);
      this.noiseImg = c;
    }
    return this.noiseImg;
  }

  private staticFill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, alpha: number) {
    const pat = ctx.createPattern(this.noise(), 'repeat');
    if (!pat) return;
    const ox = Math.floor(Math.random() * 128), oy = Math.floor(Math.random() * 128);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(-ox, -oy);
    ctx.fillStyle = pat;
    ctx.fillRect(x + ox, y + oy, w, h);
    ctx.restore();
  }

  /** Switchblade nose-camera telemetry: grain, scanlines, reticle and flight data. */
  private drawFpv(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const g = this.game;
    const m = g.fpv!;
    const p = g.player!;
    // grainy low-bandwidth video: static grows with range from the operator (datalink margin)
    const range = m.pos.distanceTo(p.pos);
    const link = clamp(1 - range / 9000, 0.05, 1);
    this.staticFill(ctx, 0, 0, W, H, 0.1 + (1 - link) * 0.25);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let yy = (this.time * 40) % 4; yy < H; yy += 4) ctx.fillRect(0, yy, W, 1);
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.85);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    // reticle
    const cx = W / 2, cy = H / 2;
    ctx.strokeStyle = 'rgba(230,255,230,0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy); ctx.lineTo(cx - 8, cy); ctx.moveTo(cx + 8, cy); ctx.lineTo(cx + 26, cy);
    ctx.moveTo(cx, cy - 26); ctx.lineTo(cx, cy - 8); ctx.moveTo(cx, cy + 8); ctx.lineTo(cx, cy + 26);
    ctx.stroke();
    ctx.strokeRect(cx - 40, cy - 30, 80, 60);
    // telemetry
    const agl = m.pos.y - g.world.terrain.surfaceAt(m.pos.x, m.pos.z);
    const left = Math.max(0, (m.spec.endurance ?? 45) - m.time);
    const tgtRange = g.rig.aimDist < 4999 ? `${Math.round(g.rig.aimDist)} m` : '----';
    ctx.font = '600 12px "Roboto Mono", monospace';
    ctx.fillStyle = 'rgba(230,255,230,0.92)';
    ctx.textAlign = 'left';
    const tx = 150, ty = H * 0.34;
    ctx.fillText('SWITCHBLADE 600', tx, ty);
    ctx.fillText(`LINK ${Math.round(link * 100)}%`, tx, ty + 16);
    ctx.fillText(`ALT  ${Math.round(agl)} m`, tx, ty + 32);
    ctx.fillText(`SPD  ${Math.round(m.vel.length())} m/s`, tx, ty + 48);
    ctx.fillText(`RNG  ${tgtRange}`, tx, ty + 64);
    ctx.fillStyle = left < 10 ? '#ff3b4e' : 'rgba(230,255,230,0.92)';
    ctx.fillText(`BATT ${left.toFixed(0)} s`, tx, ty + 80);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(230,255,230,0.8)';
    ctx.fillText('DRAG TO STEER · FIRE TO DETONATE · ⇄ TO ABORT', W / 2, 62);
    if (agl < 60 && m.vel.y < -8) { ctx.fillStyle = '#ffb020'; ctx.fillText('TERMINAL', cx, cy + 46); }
  }

  private drawSignalLost(ctx: CanvasRenderingContext2D, W: number, H: number, t: number) {
    const a = clamp(t / 0.9, 0, 1);
    this.staticFill(ctx, 0, 0, W, H, 0.85 * a);
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.font = '800 22px "Roboto Mono", monospace';
    ctx.fillStyle = '#e6ffe6';
    ctx.fillText('SIGNAL LOST', W / 2, H / 2);
    ctx.globalAlpha = 1;
  }

  /** Enemy jamming: noise bands across the display, stronger as the jammer closes. */
  private drawJamming(ctx: CanvasRenderingContext2D, W: number, H: number, level: number) {
    const bands = 2 + Math.floor(level * 4);
    for (let i = 0; i < bands; i++) {
      const y = ((this.time * 90 + i * 137) % (H + 40)) - 20;
      this.staticFill(ctx, 0, y, W, 6 + level * 18, 0.12 + level * 0.25);
    }
    ctx.textAlign = 'center';
    ctx.font = '700 11px "Roboto Condensed", sans-serif';
    ctx.fillStyle = '#ffb020';
    if (Math.sin(this.time * 7) > 0) ctx.fillText(`JAMMED ${Math.round(level * 100)}% · RADAR RANGE DEGRADED`, W / 2, H * 0.64 + 40);
  }

  private drawEvents(ctx: CanvasRenderingContext2D, W: number, H: number, dt: number) {
    const cx = W / 2, cy = H / 2;
    ctx.textAlign = 'center';
    if (this.hit) {
      this.hit.t += dt;
      const a = clamp(1.3 - this.hit.t, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = this.hit.color;
      ctx.font = '800 13px "Roboto Condensed", sans-serif';
      ctx.fillText(this.hit.text, cx, cy - 34);
      ctx.strokeStyle = this.hit.color;
      ctx.lineWidth = 2;
      const s = 8 + this.hit.t * 10;
      ctx.beginPath();
      ctx.moveTo(cx - s, cy - s); ctx.lineTo(cx - s + 5, cy - s + 5);
      ctx.moveTo(cx + s, cy - s); ctx.lineTo(cx + s - 5, cy - s + 5);
      ctx.moveTo(cx - s, cy + s); ctx.lineTo(cx - s + 5, cy + s - 5);
      ctx.moveTo(cx + s, cy + s); ctx.lineTo(cx + s - 5, cy + s - 5);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (this.hit.t > 1.3) this.hit = null;
    }
    if (this.banner) {
      this.banner.t += dt;
      const a = clamp(Math.min(this.banner.t * 4, 3.2 - this.banner.t), 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(10,16,22,0.7)';
      ctx.fillRect(cx - 160, H * 0.72 - 20, 320, 40);
      ctx.fillStyle = '#38f27a';
      ctx.font = '800 15px "Roboto Condensed", sans-serif';
      ctx.fillText(`DESTROYED · ${this.banner.title.toUpperCase()}`, cx, H * 0.72 - 6);
      ctx.fillStyle = '#c9d6df';
      ctx.font = '500 11px "Roboto Condensed", sans-serif';
      ctx.fillText(this.banner.sub, cx, H * 0.72 + 10);
      ctx.globalAlpha = 1;
      if (this.banner.t > 3.2) this.banner = null;
    }
    this.rewards.forEach((r, i) => {
      r.t += dt;
      ctx.globalAlpha = clamp(2.6 - r.t, 0, 1);
      ctx.fillStyle = '#ffd34a';
      ctx.font = '700 12px "Roboto Condensed", sans-serif';
      ctx.fillText(r.text, cx, H * 0.72 + 36 + i * 14 - r.t * 6);
    });
    ctx.globalAlpha = 1;
    this.rewards = this.rewards.filter((r) => r.t < 2.6);
    if (this.flash) {
      this.flash.t += dt;
      ctx.globalAlpha = clamp(1.6 - this.flash.t, 0, 1);
      ctx.fillStyle = this.flash.color;
      ctx.font = '800 16px "Roboto Condensed", sans-serif';
      ctx.fillText(this.flash.text, cx, cy + 46);
      ctx.globalAlpha = 1;
      if (this.flash.t > 1.6) this.flash = null;
    }
    this.kills.forEach((k) => (k.t += dt));
    this.kills = this.kills.filter((k) => k.t < 7);
  }

  private drawHitcamFrame(ctx: CanvasRenderingContext2D) {
    const info = this.game.hitcam.info!;
    const r = this.hitcamRect();
    const col = info.killed ? (info.incoming ? '#ff3b4e' : '#38f27a') : info.result === 'pen' ? '#ff3b4e' : info.result === 'ricochet' ? '#4adede' : info.result === 'nonpen' ? '#8a9aa6' : '#ffb020';
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(r.x - 0.5, r.y - 0.5, r.w + 1, r.h + 1);
    ctx.fillStyle = 'rgba(5,8,11,0.85)';
    const lh = 12;
    const tH = 16 + info.lines.length * lh;
    ctx.fillRect(r.x, r.y + r.h, r.w, tH);
    ctx.textAlign = 'left';
    ctx.font = '800 12px "Roboto Condensed", sans-serif';
    ctx.fillStyle = col;
    ctx.fillText(info.verdict, r.x + 6, r.y + r.h + 9);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#8a9aa6';
    ctx.font = '600 10px "Roboto Condensed", sans-serif';
    ctx.fillText(`X-RAY · ${truncate(info.title, 22)}`, r.x + r.w - 6, r.y + r.h + 9);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#c9d6df';
    ctx.font = '500 10px "Roboto Condensed", sans-serif';
    info.lines.forEach((l, i) => ctx.fillText(truncate(l, Math.floor(r.w / 4.6)), r.x + 6, r.y + r.h + 22 + i * lh));
  }

  private buildMapImage(): HTMLCanvasElement {
    const T = this.game.world.terrain;
    const N = 200;
    const c = h('canvas');
    c.width = c.height = N;
    const x2 = c.getContext('2d')!;
    const img = x2.createImageData(N, N);
    const half = this.game.world.map.half;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const wx = half - (i / (N - 1)) * half * 2; // +X (west/left when facing +Z) on the left of the map
      const wz = half - (j / (N - 1)) * half * 2; // +Z (north) at the top
      const ht = T.heightAt(wx, wz);
      const k = (j * N + i) * 4;
      if (ht < 0) { const d = clamp(-ht / 60, 0, 1); img.data[k] = 20 - d * 10; img.data[k + 1] = 50 - d * 20; img.data[k + 2] = 70 - d * 20; }
      else { const v = clamp(60 + ht * 0.25, 60, 200); img.data[k] = v * 0.62; img.data[k + 1] = v * 0.66; img.data[k + 2] = v * 0.55; }
      img.data[k + 3] = 255;
    }
    x2.putImageData(img, 0, 0);
    return c;
  }

  private drawMap(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const g = this.game;
    this.mapImg ??= this.buildMapImage();
    const S = Math.min(H - 70, W * 0.6);
    const x = (W - S) / 2, y = (H - S) / 2 + 10;
    this.mapRect = { x, y, S };
    ctx.fillStyle = 'rgba(5,8,10,0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.mapImg, x, y, S, S);
    ctx.strokeStyle = 'rgba(120,150,170,0.6)';
    ctx.strokeRect(x, y, S, S);
    const half = g.world.map.half;
    const toS = (wx: number, wz: number) => [x + ((half - wx) / (half * 2)) * S, y + ((half - wz) / (half * 2)) * S];
    // grid
    ctx.strokeStyle = 'rgba(223,232,238,0.08)';
    for (let i = 1; i < 8; i++) { ctx.beginPath(); ctx.moveTo(x + (S * i) / 8, y); ctx.lineTo(x + (S * i) / 8, y + S); ctx.moveTo(x, y + (S * i) / 8); ctx.lineTo(x + S, y + (S * i) / 8); ctx.stroke(); }
    // grid references (used in radio calls)
    ctx.fillStyle = 'rgba(223,232,238,0.45)';
    ctx.font = '600 10px "Roboto Mono", monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < 8; i++) {
      ctx.fillText('ABCDEFGH'[i], x + (S * (i + 0.5)) / 8, y + 7);
      ctx.fillText(String(i + 1), x + 6, y + (S * (i + 0.5)) / 8);
    }
    // artillery on the way: our rounds in blue, enemy rounds in red
    const shells = g.world.support.shells;
    for (const sh of shells) {
      const [sx, sy] = toS(sh.impact.x, sh.impact.z);
      ctx.strokeStyle = sh.team === 0 ? 'rgba(79,179,255,0.8)' : 'rgba(255,59,78,0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(sx, sy, 3, 0, Math.PI * 2); ctx.stroke();
    }
    for (const pt of g.world.points) {
      const [sx, sy] = toS(pt.x, pt.z);
      ctx.strokeStyle = pt.owner === 0 ? '#4fb3ff' : pt.owner === 1 ? '#ff3b4e' : '#dfe8ee';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(6, (pt.r / (half * 2)) * S), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.textAlign = 'center'; ctx.font = '700 11px sans-serif';
      ctx.fillText(`${pt.id} ${pt.name}`, sx, sy - 14);
    }
    const p = g.player;
    const myTeam = p?.team ?? 0;
    const focus = g.spectator?.focus ?? p;
    // installations; radar coverage rings for the sites still up
    for (const st of g.world.structures.list) {
      const [sx, sy] = toS(st.pos.x, st.pos.z);
      const col = !st.alive ? 'rgba(170,180,186,0.7)' : st.team !== myTeam ? '#ff3b4e' : '#4fb3ff';
      this.structureIcon(ctx, st.kind, sx, sy, 5, col, st.alive);
      if (st.kind === 'radar' && st.alive) {
        ctx.strokeStyle = st.team !== myTeam ? 'rgba(255,59,78,0.18)' : 'rgba(79,179,255,0.18)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.arc(sx, sy, (RADAR_GROUND_RANGE / (half * 2)) * S, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    for (const u of g.world.units) {
      if (!u.alive) continue;
      const enemy = u.team !== myTeam;
      if (enemy && !g.spotted.has(u) && !g.visible.has(u)) continue;
      const [sx, sy] = toS(u.pos.x, u.pos.z);
      ctx.fillStyle = u === focus ? '#fff' : enemy ? '#ff3b4e' : Object.values(g.group).includes(u) ? '#38f27a' : '#4fb3ff';
      const s = u === focus ? 4 : 2.5;
      ctx.beginPath();
      if (u.domain === 'air') { ctx.moveTo(sx, sy - s); ctx.lineTo(sx - s, sy + s); ctx.lineTo(sx + s, sy + s); }
      else if (u.domain === 'naval') ctx.rect(sx - s * 1.4, sy - s * 0.7, s * 2.8, s * 1.4);
      else ctx.rect(sx - s, sy - s, s * 2, s * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#dfe8ee';
    ctx.textAlign = 'center';
    ctx.font = '600 12px "Roboto Condensed", sans-serif';
    if (this.mapTarget) {
      // inside the map's top edge: the strip above it is shared with the top-right buttons on narrow phones
      ctx.fillStyle = 'rgba(5,8,10,0.75)';
      ctx.fillRect(x, y + 14, S, 22);
      ctx.fillStyle = Math.sin(this.time * 6) > 0 ? '#ffb020' : '#dfe8ee';
      ctx.font = '800 12px "Roboto Condensed", sans-serif';
      ctx.fillText('TAP A GRID: 155 mm BARRAGE · TAP OUTSIDE TO CANCEL', W / 2, y + 25);
    } else ctx.fillText(`${g.world.map.name.toUpperCase()} · TAP MAP TO CLOSE`, W / 2, y - 12);
    _q.identity();
  }

  /**
   * A tap while the map is open (the HUD canvas itself has no pointer events): places a pending call-in when the
   * tap lands on the map, otherwise closes the map.
   */
  handleMapTap(x: number, y: number) {
    if (!this.mapOpen) return false;
    const r = this.mapRect;
    if (this.mapTarget && x >= r.x && x <= r.x + r.S && y >= r.y && y <= r.y + r.S) {
      const half = this.game.world.map.half;
      const wx = half - ((x - r.x) / r.S) * half * 2;
      const wz = half - ((y - r.y) / r.S) * half * 2;
      this.game.placeBarrage(wx, wz);
    } else if (this.mapTarget) this.game.app.toast('Barrage cancelled');
    this.mapOpen = false;
    this.mapTarget = null;
    return true;
  }

  // ------------------------------------------------------------------ boot camp card
  private updateTutorial() {
    const bc = this.game.bootcamp;
    if (!bc) return;
    if (!this.tut) {
      const step = h('div', { class: 'tut-step' });
      const title = h('div', { class: 'tut-title' });
      const text = h('div', { class: 'tut-text' });
      const bar = h('i');
      const skip = h('button', { class: 'tut-skip', 'data-id': 'tut-skip', 'aria-label': 'Skip step' }, 'SKIP');
      skip.addEventListener('click', (e) => { e.stopPropagation(); bc.skip(); });
      const el = h('div', { class: 'tut-card' }, h('div', { class: 'tut-body' }, step, title, text, h('div', { class: 'bar' }, bar)), skip);
      // the card must not start camera drags or count as taps on the battlefield
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.root.appendChild(el);
      this.tut = { el, step, title, text, bar, key: '', lit: [] };
    }
    const t = this.tut;
    const cur = bc.current;
    const doneNow = bc.doneTimer > 0;
    const key = bc.finished ? 'fin' : `${bc.index}:${doneNow}`;
    if (key !== t.key) {
      t.key = key;
      t.el.classList.toggle('ok', doneNow || bc.finished);
      if (bc.finished || !cur) {
        t.step.textContent = 'BOOT CAMP';
        t.title.textContent = 'Training complete';
        t.text.textContent = 'You are cleared for combined arms operations.';
      } else {
        t.step.textContent = `STEP ${bc.index + 1} / ${bc.steps.length}`;
        t.title.textContent = doneNow ? `✓ ${cur.title}` : cur.title;
        t.text.textContent = cur.text;
      }
      t.bar.style.width = `${(bc.finished ? 1 : (bc.index + (doneNow ? 1 : 0)) / bc.steps.length) * 100}%`;
    }
    // pulse the controls the current step is about
    const lit = bc.highlights();
    if (lit.join() !== t.lit.join()) {
      for (const id of t.lit) this.controlEl(id)?.classList.remove('hint');
      for (const id of lit) this.controlEl(id)?.classList.add('hint');
      t.lit = lit;
    }
  }

  private controlEl(id: string): HTMLElement | null {
    return this.btns.get(id) ?? (this.root.querySelector(`.hud-top-right [data-id="${id}"], .wheel [data-id="${id}"]`) as HTMLElement | null);
  }

  dispose() {
    this.closeModal();
    this.closeWheel();
    clear(this.root);
    this.root.classList.remove('editing');
    this.root.style.display = 'none';
  }
}

function shortName(w: WeaponState) {
  const n = w.def.name;
  if (w.def.kind === 'gun' || w.def.kind === 'auto') return `${w.def.caliber}mm`;
  return n.replace(/^(AGM|AIM|RIM|GBU|BGM)-/, '').split(' ')[0].slice(0, 9);
}
function truncate(s: string, n: number) { return s.length > n ? s.slice(0, n - 1) + '…' : s; }
export function fmtTime(t: number) { const m = Math.floor(t / 60), s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; }
