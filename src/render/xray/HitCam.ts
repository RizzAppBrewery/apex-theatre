import type * as THREE from 'three';
import type { ImpactReport } from '../../sim/damage/DamageModel';
import { XRayView } from './XRay';

export interface HitCamInfo {
  title: string;
  result: ImpactReport['result'];
  verdict: string;
  lines: string[];
  killed: boolean;
  incoming: boolean;
  t: number;
}

const DURATION = 3.4;

/**
 * Battle X-ray Hit/Kill cam: replays the player's (or the player's killer's) shot in a small 3D
 * scissor viewport: ghost hull, shell path, spall cone and module damage turning amber/red/black.
 */
export class HitCam {
  readonly view = new XRayView();
  private rep: ImpactReport | null = null;
  private before = new Float32Array(0);
  private after = new Float32Array(0);
  private hl = new Set<number>();
  private t = 0;
  private yaw = 0;
  private lastStart = -99;
  info: HitCamInfo | null = null;
  enabled = true;

  /** Offer a new impact report. Returns true if it is shown. */
  offer(rep: ImpactReport, now: number, incoming = false): boolean {
    if (!this.enabled) return false;
    if (rep.result === 'blast' && !rep.killed) return false;
    const busy = this.rep && this.t < DURATION;
    const important = rep.killed || rep.result === 'pen';
    if (busy && !important && now - this.lastStart < 1.6) return false;
    if (busy && this.rep!.killed && !rep.killed) return false;
    this.rep = rep;
    this.t = 0;
    this.lastStart = now;
    const u = rep.unit;
    this.view.setVehicle(u.def, u.camo);
    const n = u.modHp.length;
    this.before = new Float32Array(n);
    this.after = new Float32Array(n);
    this.hl.clear();
    for (let i = 0; i < n; i++) this.before[i] = this.after[i] = u.modHp[i] / u.modMax[i];
    for (const d of rep.damaged) { this.before[d.idx] = d.before / u.modMax[d.idx]; this.after[d.idx] = d.after / u.modMax[d.idx]; this.hl.add(d.idx); }
    // camera from the shooter's side, slightly above
    const d = rep.localDir;
    this.yaw = Math.atan2(-d[0], -d[2]) + 0.6;
    const names = rep.damaged.filter((x) => x.after <= 0).map((x) => u.layout.modules[x.idx].name);
    const hurt = rep.damaged.filter((x) => x.after > 0).map((x) => u.layout.modules[x.idx].name);
    const verdict = rep.killed ? (incoming ? 'YOU WERE DESTROYED' : 'TARGET DESTROYED')
      : rep.result === 'pen' ? 'PENETRATION' : rep.result === 'ricochet' ? 'RICOCHET' : rep.result === 'nonpen' ? 'NON-PENETRATION' : rep.result === 'external' ? 'MODULE HIT' : 'BLAST DAMAGE';
    const lines: string[] = [];
    lines.push(`${rep.label}${rep.face !== 'external' ? ` · ${rep.part} ${rep.face}` : ''}`);
    if (rep.result !== 'external' && rep.result !== 'blast') lines.push(`Angle ${rep.angleDeg.toFixed(0)}° · Armor ${rep.effThickness.toFixed(0)} mm · Pen ${rep.effPen.toFixed(0)} mm`);
    if (rep.eraTriggered) lines.push('ERA tile triggered');
    if (names.length) lines.push(`Destroyed: ${dedupe(names).join(', ')}`);
    if (hurt.length) lines.push(`Damaged: ${dedupe(hurt).join(', ')}`);
    if (rep.killed && rep.cause) lines.push(rep.cause);
    this.info = { title: u.def.name, result: rep.result, verdict, lines: lines.slice(0, 5), killed: rep.killed, incoming, t: 0 };
    return true;
  }

  get active() { return !!this.rep && this.t < DURATION; }

  update(dt: number) {
    if (!this.rep) return;
    this.t += dt;
    if (this.info) this.info.t = this.t;
    if (this.t >= DURATION) { this.rep = null; this.info = null; }
  }

  render(r: THREE.WebGLRenderer, x: number, y: number, w: number, h: number) {
    if (!this.rep) return;
    const t = this.t;
    const travel = Math.min(1, t / 0.7);
    const spallT = Math.max(0, Math.min(1, (t - 0.7) / 0.8));
    this.view.showShot(this.rep, travel, spallT);
    const k = Math.max(0, Math.min(1, (t - 0.8) / 0.6));
    const mix = new Float32Array(this.before.length);
    for (let i = 0; i < mix.length; i++) mix[i] = this.before[i] + (this.after[i] - this.before[i]) * k;
    this.view.setModuleHealth(mix, this.hl);
    this.view.orbit(this.yaw + t * 0.35, 0.38, 0.9);
    this.view.render(r, x, y, w, h, 0x05080b, 1);
  }

  dispose() { this.view.dispose(); }
}

function dedupe(a: string[]) { return [...new Set(a)].slice(0, 4); }
