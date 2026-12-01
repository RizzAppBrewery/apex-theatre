import * as THREE from 'three';
import { clamp } from '../../core/math';
import type { Domain } from '../../data/weapons';
import { SHELLS } from '../../data/weapons';
import type { Unit, WeaponState } from '../../sim/world/Unit';
import { Missile } from '../../sim/world/World';
import { TELEGRAPH, TELEGRAPH_LABELS } from '../../sim/vehicles/naval/naval';
import type { HudButtonPos } from '../../core/SaveSystem';
import type { Game } from '../../game/Game';
import { h, clear } from '../dom';

const _v = new THREE.Vector3(), _u = new THREE.Vector3(), _q = new THREE.Quaternion();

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

/** Default touch layout. Positions are button centers measured from the anchor corner. */
export const BUTTONS: BtnSpec[] = [
  { id: 'fire', label: 'FIRE', dx: 72, dy: 84, anchor: 'br', size: 'big', when: () => true },
  { id: 'zoom', label: 'ZOOM', dx: 62, dy: 178, anchor: 'br', size: 'md', when: () => true },
  { id: 'fire2', label: 'GUN 2', dx: 168, dy: 46, anchor: 'br', size: 'md', when: hasSlot('secondary') },
  { id: 'fire3', label: 'WPN 3', dx: 168, dy: 126, anchor: 'br', size: 'md', when: hasSlot('tertiary') },
  { id: 'lock', label: 'LOCK', dx: 150, dy: 208, anchor: 'br', size: 'md', when: hasMissile },
  { id: 'cm', label: 'CM', dx: 250, dy: 150, anchor: 'br', size: 'md', when: (u) => u.def.countermeasures > 0 },
  { id: 'smoke', label: 'SMOKE', dx: 260, dy: 46, anchor: 'br', size: 'md', when: (u) => u.def.smoke > 0 },
  { id: 'boost', label: 'A/B', dx: 260, dy: 46, anchor: 'br', size: 'md', when: isJet },
  { id: 'shell', label: 'AMMO', dx: 250, dy: 226, anchor: 'br', size: 'sm', when: (u) => (u.weaponsInSlot('primary')[0]?.def.shells?.length ?? 0) > 1 },
  { id: 'cycle', label: 'NEXT', dx: 336, dy: 106, anchor: 'br', size: 'sm', when: (u) => u.weaponsInSlot('tertiary').length > 1 },
  { id: 'repair', label: 'FIX', dx: 336, dy: 40, anchor: 'br', size: 'sm', when: (u) => u.domain !== 'air' },
  { id: 'sensor', label: 'IR', dx: 56, dy: 262, anchor: 'br', size: 'sm', when: (u) => u.def.thermal > 0 },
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
  private markers: { u: Unit | Missile; x: number; y: number }[] = [];
  private hit: { text: string; color: string; t: number } | null = null;
  private banner: { title: string; sub: string; t: number } | null = null;
  private rewards: { text: string; t: number }[] = [];
  private kills: { text: string; t: number; good: boolean }[] = [];
  private flash: { text: string; color: string; t: number } | null = null;
  private dmgFlash = 0;
  private mapOpen = false;
  private mapImg: HTMLCanvasElement | null = null;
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
    set('lock', u.lock ? 'UNLOCK' : 'LOCK', '');
    set('zoom', this.game.rig.zoom ? `×${this.game.rig.zoom === 1 ? (u.domain === 'air' && !isHeli(u) ? 1.5 : 4) : 10}` : 'ZOOM', '');
    set('repair', u.controls.repair ? 'STOP' : 'FIX', '');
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
    const who = (u: Unit) => (u.isPlayer ? this.game.app.save.data.settings.callsign : u.def.short);
    this.kills.push({ text: `${who(killer)} ▸ ${victim.isPlayer ? 'YOU' : victim.def.short}`, t: 0, good });
    if (this.kills.length > 4) this.kills.shift();
  }

  /** Marker hit test for tap-to-lock. */
  markerAt(x: number, y: number): Unit | Missile | null {
    let best: Unit | Missile | null = null, bd = 44 * 44;
    for (const m of this.markers) {
      const d = (m.x - x) ** 2 + (m.y - y) ** 2;
      if (d < bd) { bd = d; best = m.u; }
    }
    return best;
  }

  hitcamRect() {
    const w = Math.min(260, this.W * 0.3), hh = Math.round(w * 0.58);
    return { x: Math.round(this.W / 2 - w / 2), y: 50, w: Math.round(w), h: hh };
  }

  // ------------------------------------------------------------------ overlays (DOM)
  toggleMap() { this.mapOpen = !this.mapOpen; }

  openWheel(mode: 'main' | 'swap' = 'main') {
    if (this.wheelEl) { this.closeWheel(); return; }
    const g = this.game;
    const items: { id?: string; label: string; sub: string; on?: boolean; act: () => void; disabled?: boolean }[] = [];
    const doms: Domain[] = ['ground', 'air', 'naval'];
    for (const d of doms) {
      const u = g.group[d];
      if (!g.setup.group[d] || (d === 'naval' && !g.world.map.hasSea)) continue;
      const alive = !!u && u.alive;
      items.push({ id: `slot-${d}`, label: `${d.toUpperCase()}`, sub: alive ? `${u!.def.short}${u === g.player ? ' · ACTIVE' : ''}` : 'Destroyed', on: u === g.player, disabled: !alive || u === g.player, act: () => g.swapTo(d) });
    }
    if (mode === 'main') {
      items.push({ label: 'CAMERA', sub: g.rig.mode, act: () => g.cycleCamera() });
      items.push({ label: 'SENSOR', sub: g.sensor.toUpperCase(), act: () => g.cycleSensor() });
      items.push({ label: 'MAP', sub: 'Tactical', act: () => this.toggleMap() });
      if (g.player?.lock) items.push({ label: 'UNLOCK', sub: 'Clear target', act: () => g.toggleLock() });
    }
    const ring = h('div', { class: 'ring' });
    const n = items.length;
    items.forEach((it, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const el = h('button', { class: `slot ${it.on ? 'on' : ''}`, 'data-id': it.id ?? it.label.toLowerCase(), disabled: !!it.disabled, style: { left: `${50 + Math.cos(a) * 38}%`, top: `${50 + Math.sin(a) * 38}%` } }, it.label, h('small', null, it.sub));
      el.addEventListener('click', (e) => { e.stopPropagation(); this.closeWheel(); it.act(); });
      ring.appendChild(el);
    });
    ring.appendChild(h('div', { class: 'center' }, mode === 'swap' ? 'HOT-SWAP' : 'COMMAND'));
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
    this.endText = outcome === 'victory' ? 'VICTORY' : outcome === 'defeat' ? 'DEFEAT' : outcome === 'draw' ? 'STALEMATE' : '';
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
    if (!p) return;
    if (Math.floor(this.time * 8) !== Math.floor((this.time - dt) * 8)) this.refreshLabels();
    const sat = 8;
    ctx.font = '600 12px "Roboto Condensed", "Arial Narrow", sans-serif';
    ctx.textBaseline = 'middle';
    if (g.rig.mode === 'scope' && p.alive) this.drawScope(ctx, W, H);
    this.drawMarkers(ctx, W, H);
    if (p.alive) {
      if (isJet(p) && g.rig.mode !== 'orbit') this.drawFlightHud(ctx, W, H, p);
      this.drawCrosshair(ctx, W, H, p);
    }
    this.drawTop(ctx, W, sat);
    this.drawMinimap(ctx, 10, sat + 2, 104, p);
    // with a throttle/telegraph slider on the left edge, the text column moves right of its labels
    const lx = this.slider ? 152 : 10;
    let y = this.drawDamage(ctx, lx, this.slider ? (g.bootcamp ? sat + 112 : sat + 8) : sat + 112, p);
    y = this.drawObjectives(ctx, lx, y + 6);
    this.drawFeed(ctx, lx, y + 6);
    this.drawWeapons(ctx, W, H, p);
    this.drawWarnings(ctx, W, H, p);
    this.drawEvents(ctx, W, H, dt);
    this.updateTutorial();
    if (g.hitcam.active && g.hitcam.info) this.drawHitcamFrame(ctx);
    if (this.mapOpen) this.drawMap(ctx, W, H);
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
    const lk = p.lock;
    if (lk && lk.alive) {
      const pt = { x: 0, y: 0 };
      if (this.project(lk.pos, pt)) {
        const s = 16 + Math.sin(this.time * 12) * (g.lockFlash > 0 ? 4 : 0);
        ctx.strokeStyle = '#ff3b4e';
        ctx.lineWidth = 2;
        ctx.strokeRect(pt.x - s, pt.y - s, s * 2, s * 2);
        ctx.fillStyle = '#ff3b4e';
        ctx.textAlign = 'center';
        ctx.fillText('LOCK', pt.x, pt.y - s - 8);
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
    const pt = { x: 0, y: 0 };
    const cam = g.scene.camera.position;
    for (const u of g.world.units) {
      if (!u.alive || u === p) continue;
      const enemy = u.team !== p.team;
      if (enemy && !g.visible.has(u) && !g.spotted.has(u)) continue;
      const d = u.pos.distanceTo(cam);
      if (!enemy && d > 3000) continue;
      _u.copy(u.pos);
      _u.y += u.domain === 'ground' ? u.def.dims[1] + 2.5 : u.domain === 'naval' ? u.def.dims[1] + 6 : 4;
      if (!this.project(_u, pt)) continue;
      if (pt.x < -20 || pt.x > W + 20 || pt.y < -20 || pt.y > H + 20) continue;
      const own = g.visible.has(u);
      const col = enemy ? (own ? '#ff3b4e' : 'rgba(255,59,78,0.55)') : (Object.values(g.group).includes(u) ? '#38f27a' : '#4adede');
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 1.5;
      const s = enemy ? 6 : 4;
      ctx.beginPath();
      if (u.domain === 'air') { ctx.moveTo(pt.x, pt.y + s); ctx.lineTo(pt.x - s, pt.y - s); ctx.lineTo(pt.x + s, pt.y - s); ctx.closePath(); }
      else if (u.domain === 'naval') { ctx.rect(pt.x - s, pt.y - s * 0.6, s * 2, s * 1.2); }
      else { ctx.moveTo(pt.x, pt.y - s); ctx.lineTo(pt.x + s, pt.y); ctx.lineTo(pt.x, pt.y + s); ctx.lineTo(pt.x - s, pt.y); ctx.closePath(); }
      enemy ? ctx.stroke() : ctx.fill();
      if (enemy && d < 6000) {
        ctx.textAlign = 'center';
        ctx.font = '600 10px "Roboto Condensed", sans-serif';
        ctx.fillText(`${u.def.short} ${d < 1000 ? Math.round(d) + 'm' : (d / 1000).toFixed(1) + 'km'}`, pt.x, pt.y - 12);
        this.markers.push({ u, x: pt.x, y: pt.y });
        // air target gun lead
        if (u.domain === 'air' && d < 2500 && (p.domain === 'air' || p.def.cls === 'spaa' || p.domain === 'naval')) {
          const gun = p.weapons.find((w) => w.def.kind === 'auto' || w.def.kind === 'gun');
          const sh = gun && p.currentShell(gun);
          if (sh) {
            const tof = d / sh.speed;
            _u.copy(u.pos).addScaledVector(u.vel, tof);
            _u.y += 0.5 * 9.81 * tof * tof * 0.6;
            const lp = { x: 0, y: 0 };
            if (this.project(_u, lp)) { ctx.beginPath(); ctx.arc(lp.x, lp.y, 5, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(pt.x, pt.y); ctx.lineTo(lp.x, lp.y); ctx.globalAlpha = 0.4; ctx.stroke(); ctx.globalAlpha = 1; }
          }
        }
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
      this.markers.push({ u: m, x: pt.x, y: pt.y });
    }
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
    if (r.laser > 0) warns.push(['LASER WARNING', '#ffb020']);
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
    for (const pt of g.world.points) {
      const [sx, sy] = toS(pt.x, pt.z);
      ctx.strokeStyle = pt.owner === 0 ? '#4fb3ff' : pt.owner === 1 ? '#ff3b4e' : '#dfe8ee';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, Math.max(6, (pt.r / (half * 2)) * S), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = ctx.strokeStyle; ctx.textAlign = 'center'; ctx.font = '700 11px sans-serif';
      ctx.fillText(`${pt.id} ${pt.name}`, sx, sy - 14);
    }
    const p = g.player!;
    for (const u of g.world.units) {
      if (!u.alive) continue;
      const enemy = u.team !== p.team;
      if (enemy && !g.spotted.has(u) && !g.visible.has(u)) continue;
      const [sx, sy] = toS(u.pos.x, u.pos.z);
      ctx.fillStyle = u === p ? '#fff' : enemy ? '#ff3b4e' : Object.values(g.group).includes(u) ? '#38f27a' : '#4fb3ff';
      const s = u === p ? 4 : 2.5;
      ctx.beginPath();
      if (u.domain === 'air') { ctx.moveTo(sx, sy - s); ctx.lineTo(sx - s, sy + s); ctx.lineTo(sx + s, sy + s); }
      else if (u.domain === 'naval') ctx.rect(sx - s * 1.4, sy - s * 0.7, s * 2.8, s * 1.4);
      else ctx.rect(sx - s, sy - s, s * 2, s * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#dfe8ee';
    ctx.textAlign = 'center';
    ctx.font = '600 12px "Roboto Condensed", sans-serif';
    ctx.fillText(`${g.world.map.name.toUpperCase()} · TAP MAP TO CLOSE`, W / 2, y - 12);
    _q.identity();
  }

  /** Closes the map on tap (the HUD canvas itself has no pointer events). */
  handleMapTap() { if (this.mapOpen) { this.mapOpen = false; return true; } return false; }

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
