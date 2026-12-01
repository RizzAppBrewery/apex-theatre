import type { MapKind, TimeOfDay } from '../../data/maps';
import { clamp, type Rng } from '../../core/math';

/**
 * Dynamic live weather. A battle starts in a state set by its time of day and then drifts between fronts every
 * few minutes, blending over ~40 s. Pure sim: it scales optical/IR detection, sea state and wind; the renderer reads
 * the same numbers for rain, sand, snow, fog, cloud and lightning.
 */
export type WeatherKind = 'clear' | 'squall' | 'sandstorm' | 'blizzard';

export interface WeatherProfile {
  label: string;
  /** optical (day sight) detection range multiplier */
  optics: number;
  /** thermal sight / IR seeker range multiplier */
  thermal: number;
  /** sea-state amplitude multiplier on the calm swell */
  sea: number;
  /** wind speed (m/s) */
  wind: number;
  rain: number;
  sand: number;
  snow: number;
  /** cloud cover 0..1 for the sky */
  cloud: number;
  /** fog density multiplier */
  fog: number;
  lightning: boolean;
}

export const WEATHER: Record<WeatherKind, WeatherProfile> = {
  clear: { label: 'CLEAR', optics: 1, thermal: 1, sea: 1, wind: 3, rain: 0, sand: 0, snow: 0, cloud: 0.3, fog: 1, lightning: false },
  squall: { label: 'TROPICAL SQUALL', optics: 0.4, thermal: 0.72, sea: 2.4, wind: 14, rain: 1, sand: 0, snow: 0, cloud: 0.97, fog: 3.2, lightning: true },
  sandstorm: { label: 'SANDSTORM', optics: 0.3, thermal: 0.55, sea: 1.5, wind: 18, rain: 0, sand: 1, snow: 0, cloud: 0.6, fog: 4.5, lightning: false },
  blizzard: { label: 'BLIZZARD', optics: 0.35, thermal: 0.65, sea: 1.9, wind: 15, rain: 0, sand: 0, snow: 1, cloud: 0.95, fog: 3.6, lightning: false },
};

/** Which fronts a theatre can see. */
export const CLIMATE: Record<MapKind, WeatherKind[]> = {
  littoral: ['clear', 'squall', 'sandstorm'],
  metro: ['clear', 'squall'],
  fjord: ['clear', 'squall', 'blizzard'],
  alpine: ['clear', 'blizzard'],
};

const BLEND_S = 40;

export class Weather {
  from: WeatherKind;
  to: WeatherKind;
  /** 0..1 progress of the current transition */
  blend = 1;
  /** seconds until the next front */
  next: number;
  /** blended profile (updated every step) */
  readonly cur: WeatherProfile = { ...WEATHER.clear };
  /** lightning flash brightness 0..1 (decays); `strikes` counts flashes for thunder */
  flash = 0;
  strikes = 0;
  /** dynamic fronts on/off (off in practice ranges and when a test pins the weather) */
  dynamic = true;

  constructor(readonly kind: MapKind, tod: TimeOfDay, private rng: Rng) {
    const start: WeatherKind = tod === 'storm' ? (kind === 'alpine' ? 'blizzard' : 'squall') : 'clear';
    this.from = this.to = start;
    this.next = rng.range(150, 260);
    this.apply();
  }

  get state(): WeatherKind { return this.blend < 0.5 ? this.from : this.to; }

  /** Force a front in (blend over `seconds`, 0 = instant). */
  set(k: WeatherKind, seconds = BLEND_S) {
    this.from = this.blend >= 0.5 ? this.to : this.from;
    this.to = k;
    this.blend = seconds <= 0 ? 1 : 0;
    this.blendRate = seconds <= 0 ? 1 : 1 / seconds;
    this.apply();
  }
  private blendRate = 1 / BLEND_S;

  /** Returns the kind that just started moving in, if a new front began this step. */
  step(dt: number): WeatherKind | null {
    let started: WeatherKind | null = null;
    if (this.dynamic) {
      this.next -= dt;
      if (this.next <= 0 && this.blend >= 1) {
        const opts = CLIMATE[this.kind].filter((k) => k !== this.to);
        // fronts pass: after bad weather it usually clears
        const k = this.to !== 'clear' && this.rng.chance(0.7) ? 'clear' : opts[Math.floor(this.rng.next() * opts.length)];
        this.set(k);
        started = k;
        this.next = this.rng.range(180, 320);
      }
    }
    if (this.blend < 1) this.blend = Math.min(1, this.blend + dt * this.blendRate);
    this.apply();
    // lightning in squalls
    this.flash = Math.max(0, this.flash - dt * 3.5);
    if (this.cur.lightning && this.rng.chance(dt * 0.07 * this.cur.rain)) { this.flash = 1; this.strikes++; }
    return started;
  }

  private apply() {
    const a = WEATHER[this.from], b = WEATHER[this.to];
    const t = smooth01(this.blend);
    const c = this.cur;
    for (const k of ['optics', 'thermal', 'sea', 'wind', 'rain', 'sand', 'snow', 'cloud', 'fog'] as const) c[k] = a[k] + (b[k] - a[k]) * t;
    c.lightning = (t < 0.5 ? a : b).lightning;
    c.label = (t < 0.5 ? a : b).label;
  }

  /** Optical visibility in metres (for the HUD readout). */
  visibility(base = 9000) { return clamp(base * this.cur.optics, 300, base); }
}

const smooth01 = (t: number) => t * t * (3 - 2 * t);
