import { wrapAngle } from '../core/math';
import type { Domain } from '../data/weapons';
import type { Unit } from '../sim/world/Unit';
import { TELEGRAPH_LABELS } from '../sim/vehicles/naval/naval';
import { audio } from '../audio/AudioEngine';
import type { Game } from './Game';

export interface TutorialStep {
  id: string;
  title: string;
  text: string;
  /** the domain the player must be commanding for this step (otherwise the step asks to swap) */
  domain?: Domain;
  /** HUD control ids to pulse while the step is active */
  highlight: (g: Game) => string[];
  done: (g: Game, b: BootCamp) => boolean;
}

const FULL_AHEAD = TELEGRAPH_LABELS.indexOf('FULL AHEAD');

/** Fire button id for whichever slot holds the weapon a lock will be used with. */
function lockFireButton(g: Game): string {
  const w = g.lockWeapon();
  if (!w) return 'fire3';
  return w.mount.slot === 'primary' ? 'fire' : w.mount.slot === 'secondary' ? 'fire2' : 'fire3';
}

export const BOOTCAMP_STEPS: TutorialStep[] = [
  {
    id: 'look', title: 'Look around', domain: 'ground',
    text: 'Drag anywhere on the right half of the screen to turn the turret and camera.',
    highlight: () => [], done: (_g, b) => b.yawTravel > 1.2,
  },
  {
    id: 'drive', title: 'Drive', domain: 'ground',
    text: 'Push the left stick forward to drive. Move 30 metres. Swipe up on the stick for cruise.',
    highlight: () => [], done: (_g, b) => b.driven > 30,
  },
  {
    id: 'zoom', title: 'Gunner sight', domain: 'ground',
    text: 'Tap ZOOM to look through the gunner sight. Tap again for higher magnification.',
    highlight: () => ['zoom'], done: (g) => g.rig.zoom > 0,
  },
  {
    id: 'thermal', title: 'Thermal imaging', domain: 'ground',
    text: 'Tap IR to switch the sight to thermal. Hot engines glow even through haze and at night.',
    highlight: () => ['sensor'], done: (g) => g.sensor !== 'day' || !g.player?.def.thermal,
  },
  {
    id: 'hit', title: 'Engage', domain: 'ground',
    text: 'Put the crosshair on a target downrange and press FIRE. The ballistic computer ranges for you.',
    highlight: () => ['fire'], done: (_g, b) => b.hits > 0,
  },
  {
    id: 'swap-air', title: 'Hot-swap', domain: 'ground',
    text: 'Tap ⇄, then AIR, to jump into your aircraft. Your tank stays on station under AI control.',
    highlight: () => ['swap', 'slot-air'], done: (g) => g.player?.domain === 'air',
  },
  {
    id: 'lock', title: 'Lock on', domain: 'air',
    text: 'Point the nose at a target, then press LOCK. You can also tap a target marker to lock it.',
    highlight: () => ['lock'], done: (g) => !!g.player?.lock,
  },
  {
    id: 'launch', title: 'Launch', domain: 'air',
    text: 'Fire the locked missile with the highlighted weapon button.',
    highlight: (g) => [lockFireButton(g)], done: (_g, b) => b.launches > 0,
  },
  {
    id: 'cm', title: 'Countermeasures', domain: 'air',
    text: 'When the warning sounds, tap CM to release flares and chaff.',
    highlight: () => ['cm'], done: (_g, b) => b.countermeasures > 0,
  },
  {
    id: 'swap-naval', title: 'Take the helm', domain: 'air',
    text: 'Tap ⇄, then NAVAL, to take command of your warship.',
    highlight: () => ['swap', 'slot-naval'], done: (g) => g.player?.domain === 'naval',
  },
  {
    id: 'telegraph', title: 'Engine telegraph', domain: 'naval',
    text: 'Flick the left stick up, or drag the slider, to ring up FULL AHEAD.',
    highlight: () => [], done: (g) => g.telegraph >= FULL_AHEAD,
  },
  {
    id: 'naval-fire', title: 'Naval gunnery', domain: 'naval',
    text: 'Aim at the ships on the horizon and FIRE the main gun.',
    highlight: () => ['fire'], done: (_g, b) => b.navalShots > 0,
  },
];

/**
 * Boot camp: a guided tutorial running on the firing range. Each step watches real game state
 * (camera travel, distance driven, bus events), so it can only advance when the player has
 * actually performed the action.
 */
export class BootCamp {
  readonly steps: TutorialStep[];
  index = 0;
  yawTravel = 0;
  driven = 0;
  hits = 0;
  launches = 0;
  countermeasures = 0;
  navalShots = 0;
  /** seconds the current step has been complete (brief "done" flash before the next) */
  doneTimer = 0;
  finished = false;
  private lastYaw: number | null = null;
  private lastPos: { x: number; z: number; id: number } | null = null;
  private unsub: (() => void)[] = [];

  constructor(readonly game: Game, hasSea: boolean) {
    this.steps = BOOTCAMP_STEPS.filter((s) => hasSea || (s.domain !== 'naval' && s.id !== 'swap-naval'));
    const b = game.world.bus;
    const mine = (u: Unit | null | undefined) => !!u && u === game.player;
    this.unsub.push(
      b.on('report', (r) => { if (mine(r.attacker) && r.unit.team !== r.attacker?.team) this.hits++; }),
      b.on('missileLaunch', ({ m }) => { if (mine(m.owner)) this.launches++; }),
      b.on('countermeasure', ({ unit }) => { if (mine(unit)) this.countermeasures++; }),
      b.on('shot', ({ unit }) => { if (mine(unit) && unit.domain === 'naval') this.navalShots++; }),
    );
    this.announce();
  }

  get current(): TutorialStep | null { return this.steps[this.index] ?? null; }
  get progress() { return this.index / this.steps.length; }

  highlights(): string[] {
    const s = this.current;
    if (!s || this.doneTimer > 0) return [];
    return s.highlight(this.game);
  }

  /** Called once per sim step. */
  step(dt: number) {
    if (this.finished) return;
    const g = this.game;
    const p = g.player;
    if (p) {
      if (this.lastYaw !== null) this.yawTravel += Math.abs(wrapAngle(g.rig.yaw - this.lastYaw));
      this.lastYaw = g.rig.yaw;
      if (p.domain === 'ground' && p.alive) {
        if (this.lastPos && this.lastPos.id === p.id) this.driven += Math.hypot(p.pos.x - this.lastPos.x, p.pos.z - this.lastPos.z);
        this.lastPos = { x: p.pos.x, z: p.pos.z, id: p.id };
      }
    }
    const s = this.current;
    if (!s) return;
    if (this.doneTimer > 0) {
      this.doneTimer += dt;
      if (this.doneTimer > 1.1) this.next();
      return;
    }
    if (s.done(g, this)) {
      this.doneTimer = 1e-4;
      audio.beep(1046, 0.07, 0.18, 'triangle');
      audio.beep(1568, 0.1, 0.18, 'triangle');
      g.app.haptic('success');
    }
  }

  /** Skip the current step (the player is stuck or already knows it). */
  skip() {
    if (this.finished || !this.current) return;
    const s = this.current;
    // skipping a swap step still moves the player into the right vehicle so later steps work
    if (s.id === 'swap-air') this.game.swapTo('air');
    if (s.id === 'swap-naval') this.game.swapTo('naval');
    this.next();
  }

  private next() {
    this.index++;
    this.doneTimer = 0;
    const s = this.current;
    if (!s) {
      this.finished = true;
      this.game.pushFeed('Boot camp complete', 'good');
      audio.voice('Training complete. Good work', 0);
      setTimeout(() => this.game.finish('victory'), 1800);
      return;
    }
    // a step that needs another domain moves the player there if they somehow left it
    if (s.domain && this.game.player?.domain !== s.domain && !s.id.startsWith('swap')) this.game.swapTo(s.domain);
    this.announce();
  }

  private announce() {
    const s = this.current;
    if (s) audio.voice(s.title, 1);
  }

  dispose() { this.unsub.forEach((f) => f()); }
}
