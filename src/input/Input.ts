import { clamp } from '../core/math';

const smoothstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * Non-linear touch aim response: slow drags map nearly 1:1 for pixel-accurate sniping,
 * fast swipes accelerate for snap turns. Returns radians for a pixel delta at the given speed (px/s).
 */
export function aimCurve(px: number, speedPxPerSec: number, sensitivity = 1): number {
  const base = 0.0042 * sensitivity;
  const precise = 0.55 + 0.45 * smoothstep(120, 1600, speedPxPerSec);
  const boost = 1 + 1.3 * smoothstep(900, 3200, speedPxPerSec);
  return px * base * precise * boost;
}

export interface Stick { active: boolean; id: number; ox: number; oy: number; x: number; y: number }

export interface InputSettings { sensitivity: number; invertY: boolean; gyro: boolean; aimAssist: boolean }

/**
 * Unified input: multi-touch (strict pointerId isolation: floating left stick, right-side aim drag,
 * DOM buttons), keyboard + mouse (pointer lock), Gamepad API and optional gyroscope fine-aim.
 */
export class Input {
  readonly stick: Stick = { active: false, id: -1, ox: 0, oy: 0, x: 0, y: 0 };
  private aimId = -1;
  private aimLast = { x: 0, y: 0, t: 0 };
  aimYaw = 0; // accumulated radians this frame
  aimPitch = 0;
  readonly held = new Set<string>();
  private pressed = new Set<string>();
  private keys = new Set<string>();
  private btnPointers = new Map<number, string>();
  touchMode = false;
  settings: InputSettings = { sensitivity: 1, invertY: false, gyro: false, aimAssist: true };
  private gyroBase: { b: number; g: number } | null = null;
  gyroEnabled = false;
  swipeUp = false;
  private stickStart = 0;
  private mouseLocked = false;
  enabled = true;
  /** taps on the 3D view (for tap-to-lock markers) */
  taps: { x: number; y: number }[] = [];
  private tapStart = new Map<number, { x: number; y: number; t: number }>();

  constructor(readonly surface: HTMLElement) {
    surface.style.touchAction = 'none';
    surface.addEventListener('pointerdown', this.onDown, { passive: false });
    // the HUD root is pointer-transparent, so touches on open battlefield land on the WebGL canvas underneath
    window.addEventListener('pointerdown', this.onViewDown, { passive: false });
    window.addEventListener('pointermove', this.onMove, { passive: false });
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    window.addEventListener('blur', this.releaseAll);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('pointerlockchange', () => { this.mouseLocked = document.pointerLockElement === surface; });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    surface.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
  }
  wheel = 0;

  dispose() {
    this.surface.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointerdown', this.onViewDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    window.removeEventListener('blur', this.releaseAll);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('deviceorientation', this.onGyro);
  }

  /** Attach a DOM button: holds while its pointer is down, isolated per pointerId. */
  bindButton(el: HTMLElement, id: string) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.touchMode = e.pointerType === 'touch' || this.touchMode;
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
      this.btnPointers.set(e.pointerId, id);
      if (!this.held.has(id)) this.pressed.add(id);
      this.held.add(id);
      el.classList.add('down');
    });
    const up = (e: PointerEvent) => {
      if (this.btnPointers.get(e.pointerId) !== id) return;
      this.btnPointers.delete(e.pointerId);
      if (![...this.btnPointers.values()].includes(id)) { this.held.delete(id); el.classList.remove('down'); }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
  }

  press(id: string) { this.pressed.add(id); }
  wasPressed(id: string) { return this.pressed.has(id); }
  isHeld(id: string) { return this.held.has(id) || this.keyHeld(id); }

  /** Touches on the 3D view itself (a canvas outside the HUD root): stick, aim and taps. Buttons and menus are not canvases. */
  private onViewDown = (e: PointerEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && t.tagName === 'CANVAS' && !this.surface.contains(t)) this.onDown(e);
  };

  private onDown = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      this.touchMode = true;
      e.preventDefault();
      const w = window.innerWidth;
      // event timestamps, not handler time: a long frame between down and up must not turn a tap into a hold
      this.tapStart.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp });
      if (e.clientX < w * 0.42 && !this.stick.active) {
        Object.assign(this.stick, { active: true, id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 });
        this.stickStart = performance.now();
      } else if (this.aimId < 0) {
        this.aimId = e.pointerId;
        this.aimLast = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      }
    } else if (e.pointerType === 'mouse') {
      if (e.button === 0) { this.held.add('fire'); this.pressed.add('fire'); }
      if (e.button === 2) { this.pressed.add('zoom'); }
      if (!this.mouseLocked && !this.touchMode) this.surface.requestPointerLock?.()?.catch?.(() => {});
    }
  };

  private onMove = (e: PointerEvent) => {
    if (!this.enabled) return;
    if (e.pointerId === this.stick.id && this.stick.active) {
      const R = 60;
      let dx = e.clientX - this.stick.ox, dy = e.clientY - this.stick.oy;
      const l = Math.hypot(dx, dy);
      if (l > R) {
        // floating: drag origin along
        this.stick.ox += (dx / l) * (l - R);
        this.stick.oy += (dy / l) * (l - R);
        dx = (dx / l) * R; dy = (dy / l) * R;
      }
      this.stick.x = dx / R;
      this.stick.y = -dy / R;
      e.preventDefault();
    } else if (e.pointerId === this.aimId) {
      const now = e.timeStamp; // event time: a janky frame must not read as a slow drag
      const dx = e.clientX - this.aimLast.x, dy = e.clientY - this.aimLast.y;
      const dt = Math.max(1, now - this.aimLast.t) / 1000;
      const sp = Math.hypot(dx, dy) / dt;
      this.aimYaw += aimCurve(dx, sp, this.settings.sensitivity);
      this.aimPitch += aimCurve(dy, sp, this.settings.sensitivity) * (this.settings.invertY ? -1 : 1);
      this.aimLast = { x: e.clientX, y: e.clientY, t: now };
      e.preventDefault();
    } else if (e.pointerType === 'mouse' && this.mouseLocked) {
      this.aimYaw += e.movementX * 0.0022 * this.settings.sensitivity;
      this.aimPitch += e.movementY * 0.0022 * this.settings.sensitivity * (this.settings.invertY ? -1 : 1);
    }
  };

  private onUp = (e: PointerEvent) => {
    const ts = this.tapStart.get(e.pointerId);
    if (ts) {
      this.tapStart.delete(e.pointerId);
      if (e.timeStamp - ts.t < 260 && Math.hypot(e.clientX - ts.x, e.clientY - ts.y) < 14) this.taps.push({ x: e.clientX, y: e.clientY });
    }
    if (e.pointerId === this.stick.id) {
      // swipe up quickly on the stick = cruise lock
      if (performance.now() - this.stickStart < 300 && this.stick.y > 0.85) this.swipeUp = true;
      Object.assign(this.stick, { active: false, id: -1, x: 0, y: 0 });
    }
    if (e.pointerId === this.aimId) this.aimId = -1;
    if (e.pointerType === 'mouse') { if (e.button === 0) this.held.delete('fire'); }
  };

  private releaseAll = () => {
    this.held.clear();
    this.btnPointers.clear();
    this.keys.clear();
    Object.assign(this.stick, { active: false, id: -1, x: 0, y: 0 });
    this.aimId = -1;
    document.querySelectorAll('.btn.down').forEach((b) => b.classList.remove('down'));
  };

  private static KEYMAP: Record<string, string> = {
    Space: 'fire', KeyQ: 'fire2', KeyE: 'fire3', KeyF: 'cm', KeyG: 'smoke', KeyR: 'repair', KeyV: 'zoom', KeyT: 'sensor',
    KeyL: 'lock', KeyP: 'padlock', ShiftLeft: 'boost', ControlLeft: 'brake', KeyX: 'cycle', KeyH: 'swap', KeyC: 'camera', KeyB: 'shell', Escape: 'pause', KeyM: 'map', KeyZ: 'down', KeyY: 'wheel', KeyN: 'dive', KeyU: 'surface', KeyJ: 'ecm', Digit7: 'call-fpv', Digit8: 'call-awacs', Digit9: 'call-barrage', Digit0: 'call-strike',
  };
  private onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    this.keys.add(e.code);
    const id = Input.KEYMAP[e.code];
    if (id && !e.repeat) this.pressed.add(id);
    if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.code); };
  keyHeld(id: string) {
    for (const [code, v] of Object.entries(Input.KEYMAP)) if (v === id && this.keys.has(code)) return true;
    return false;
  }

  enableGyro(on: boolean) {
    this.gyroEnabled = on;
    this.gyroBase = null;
    if (on) {
      const D = (window as any).DeviceOrientationEvent;
      if (D?.requestPermission) D.requestPermission().catch(() => {});
      window.addEventListener('deviceorientation', this.onGyro);
    } else window.removeEventListener('deviceorientation', this.onGyro);
  }
  gyroActive = false; // set by game when zoomed
  private onGyro = (e: DeviceOrientationEvent) => {
    if (!this.gyroActive || e.beta == null || e.gamma == null) { this.gyroBase = null; return; }
    // landscape: gamma ~ pitch, beta ~ yaw
    if (!this.gyroBase) { this.gyroBase = { b: e.beta, g: e.gamma }; return; }
    const db = e.beta - this.gyroBase.b, dg = e.gamma - this.gyroBase.g;
    this.aimYaw += db * 0.0035;
    this.aimPitch += dg * 0.0035 * (this.settings.invertY ? -1 : 1);
    this.gyroBase = { b: e.beta, g: e.gamma };
  };

  /** Keyboard/gamepad movement vector merged with touch stick. */
  move() {
    let x = this.stick.x, y = this.stick.y;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y = 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y = -1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x = -1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x = 1;
    const gp = this.pad();
    if (gp) {
      const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
      if (dz(gp.axes[0]) || dz(gp.axes[1])) { x = dz(gp.axes[0]); y = -dz(gp.axes[1]); }
    }
    return { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
  }

  private padPrev: boolean[] = [];
  private pad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  /** Call once per frame before reading state. */
  poll(dt: number) {
    const gp = this.pad();
    if (gp) {
      const dz = (v: number) => (Math.abs(v) < 0.12 ? 0 : v * Math.abs(v));
      this.aimYaw += dz(gp.axes[2] ?? 0) * 2.6 * dt * this.settings.sensitivity;
      this.aimPitch += dz(gp.axes[3] ?? 0) * 2.0 * dt * this.settings.sensitivity * (this.settings.invertY ? -1 : 1);
      const map: [number, string][] = [[7, 'fire'], [6, 'zoom'], [5, 'fire2'], [4, 'cm'], [0, 'smoke'], [1, 'fire3'], [2, 'repair'], [3, 'swap'], [9, 'pause'], [12, 'sensor'], [13, 'cycle'], [14, 'shell'], [15, 'lock']];
      for (const [i, id] of map) {
        const v = !!gp.buttons[i]?.pressed;
        if (v && !this.padPrev[i]) this.pressed.add(id);
        if (v) this.held.add(id);
        else if (this.padPrev[i]) this.held.delete(id);
        this.padPrev[i] = v;
      }
    }
  }

  /** consume per-frame edge state */
  endFrame() {
    this.pressed.clear();
    this.aimYaw = 0;
    this.aimPitch = 0;
    this.swipeUp = false;
    this.taps.length = 0;
    this.wheel = 0;
  }
}
