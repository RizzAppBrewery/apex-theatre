import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { SaveSystem } from '../core/SaveSystem';
import { GfxCore } from '../render/engine/Renderer';
import { Showroom } from '../render/engine/Showroom';
import { VEHICLE_BY_ID } from '../data/vehicles';
import { applyBetaUnlocks } from './beta';
import { audio } from '../audio/AudioEngine';
import { Game } from './Game';
import { applyResult, MEDALS } from './progression';
import { applyConquest, loadConquest, type ConquestOutcome } from './conquest';
import type { AppLike, BattleResult, BattleSetup, HapticKind } from './types';
import { clear, h } from '../ui/dom';
import { mainMenu, debriefScreen } from '../ui/screens';

/**
 * Application shell: one WebGL context shared between the menu showroom and battles,
 * DOM screen router, save system, audio unlock and native integrations.
 */
export class App implements AppLike {
  readonly canvas: HTMLCanvasElement;
  readonly hudRoot: HTMLElement;
  readonly uiRoot: HTMLElement;
  readonly save = new SaveSystem();
  readonly gfx: GfxCore;
  readonly showroom: Showroom;
  game: Game | null = null;
  private last = performance.now();
  private toastEl: HTMLElement | null = null;
  private toastTimer = 0;
  private unbindShowroom: (() => void) | null = null;
  menuVisible = true;

  constructor() {
    this.canvas = document.getElementById('gl') as HTMLCanvasElement;
    this.hudRoot = document.getElementById('hud')!;
    this.uiRoot = document.getElementById('ui')!;
    if (applyBetaUnlocks(this.save.data)) this.save.save();
    this.gfx = new GfxCore(this.canvas, this.save.data.settings.quality);
    this.showroom = new Showroom(this.gfx);
    audio.applySettings(this.save.data.settings);
    const unlock = () => { audio.unlock(); audio.applySettings(this.save.data.settings); };
    addEventListener('pointerdown', unlock, { once: false, passive: true });
    addEventListener('keydown', unlock, { once: false });
    addEventListener('resize', () => { if (!this.game) this.gfx.resize(); });
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.toast('Graphics context lost: restoring…', 3000); });
    this.canvas.addEventListener('webglcontextrestored', () => location.reload());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.game && !this.game.paused && !this.game.ended) this.game.togglePause(true);
      if (document.hidden) audio.suspend(); else audio.resume();
    });
    this.save.onChange(() => audio.applySettings(this.save.data.settings));
    this.showMenu();
    this.menuLoop();
  }

  // ------------------------------------------------------------------ menu / showroom
  private menuLoop = () => {
    requestAnimationFrame(this.menuLoop);
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.game || !this.menuVisible) return;
    this.showroom.render(dt);
  };

  showVehicle(id: string) {
    const def = VEHICLE_BY_ID[id];
    if (def) this.showroom.show(def, this.save.data.camo[id] ?? defaultCamo(def.branch));
  }

  /** Swap the DOM screen. */
  setScreen(el: HTMLElement, showroomInteractive = false, offset = 0.18) {
    clear(this.uiRoot);
    this.uiRoot.appendChild(el);
    this.unbindShowroom?.();
    this.unbindShowroom = null;
    this.showroom.offsetX = offset;
    this.showroom.onTap = null;
    if (showroomInteractive) this.unbindShowroom = this.showroom.bind(this.uiRoot.querySelector('.stage') as HTMLElement ?? this.uiRoot);
  }

  showMenu() {
    this.menuVisible = true;
    this.showroom.mode = 'model';
    this.showroom.autoSpin = true;
    const sel = this.save.data.selected;
    this.showVehicle(sel.ground);
    this.setScreen(mainMenu(this));
  }

  // ------------------------------------------------------------------ battle
  startBattle(setup: BattleSetup) {
    clear(this.uiRoot);
    this.unbindShowroom?.();
    this.unbindShowroom = null;
    this.menuVisible = false;
    const loading = h('div', { class: 'screen solid', style: 'align-items:center;justify-content:center' },
      h('div', { class: 'brand' }, h('h1', null, 'APEX ', h('b', null, 'THEATER'))),
      h('div', { class: 'label', style: 'margin-top:12px' }, 'Deploying strike group…'));
    this.uiRoot.appendChild(loading);
    audio.unlock();
    // let the loading frame paint before heavy terrain/model generation
    requestAnimationFrame(() => setTimeout(() => {
      try {
        this.game = new Game(this, setup);
        clear(this.uiRoot);
        this.game.start();
        this.requestFullscreen();
      } catch (err) {
        console.error(err);
        this.game?.dispose();
        this.game = null;
        this.toast(`Battle failed to start: ${(err as Error).message}`, 5000);
        this.showMenu();
      }
    }, 30));
  }

  onBattleEnd(result: BattleResult) {
    const g = this.game;
    this.game = null;
    g?.dispose();
    this.gfx.renderer.setRenderTarget(null);
    this.gfx.resize();
    const applied = applyResult(this.save.data, result);
    // Dynamic Conquest: fold the battle into the campaign (a withdrawal counts as a loss)
    let cq: ConquestOutcome | undefined;
    const st = result.setup.mode === 'conquest' ? loadConquest(this.save.data.conquest) : null;
    if (st && result.setup.sector) {
      cq = applyConquest(st, result);
      this.save.data.conquest = st;
      this.save.data.credits += cq.bonus;
      if (cq.done === 0 && !this.save.data.career.medals.includes('conquest')) {
        this.save.data.career.medals.push('conquest');
        const m = MEDALS.find((x) => x.id === 'conquest');
        if (m) applied.newMedals.push(m);
      }
    }
    this.save.save();
    this.menuVisible = true;
    this.showroom.mode = 'model';
    const lastId = result.vehiclesUsed[result.vehiclesUsed.length - 1] ?? this.save.data.selected.ground;
    this.showVehicle(lastId);
    this.setScreen(debriefScreen(this, result, applied, cq), false, 0.26);
  }

  private requestFullscreen() {
    if (Capacitor.isNativePlatform()) return;
    const el = document.documentElement as any;
    if (!document.fullscreenElement && el.requestFullscreen && matchMedia('(pointer: coarse)').matches) {
      el.requestFullscreen({ navigationUI: 'hide' }).then(() => (screen.orientation as any)?.lock?.('landscape').catch(() => undefined)).catch(() => undefined);
    }
  }

  // ------------------------------------------------------------------ feedback
  haptic(kind: HapticKind) {
    if (!this.save.data.settings.haptics) return;
    try {
      if (Capacitor.isNativePlatform()) {
        if (kind === 'success') Haptics.notification({ type: NotificationType.Success });
        else if (kind === 'warning') Haptics.notification({ type: NotificationType.Warning });
        else Haptics.impact({ style: kind === 'heavy' ? ImpactStyle.Heavy : kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light });
      } else if (navigator.vibrate) {
        navigator.vibrate(kind === 'heavy' ? 40 : kind === 'medium' ? 22 : kind === 'success' ? [15, 40, 25] : kind === 'warning' ? [30, 50, 30] : 10);
      }
    } catch { /* haptics unavailable */ }
  }

  toast(msg: string, ms = 1600) {
    if (!this.toastEl) { this.toastEl = h('div', { class: 'toast', role: 'status' }); document.body.appendChild(this.toastEl); }
    this.toastEl.textContent = msg;
    this.toastEl.style.display = 'block';
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { if (this.toastEl) this.toastEl.style.display = 'none'; }, ms);
  }

  applyQuality() {
    this.gfx.setQuality(this.save.data.settings.quality);
  }
}

export function defaultCamo(branch: string) { return branch === 'air' ? 6 : branch === 'naval' ? 3 : 0; }
