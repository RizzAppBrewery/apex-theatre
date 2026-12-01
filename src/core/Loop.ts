/** Fixed-timestep loop (60 Hz sim) with interpolated rendering and a spiral-of-death guard. */
export class FixedLoop {
  readonly dt = 1 / 60;
  private acc = 0;
  private last = 0;
  private raf = 0;
  running = false;
  timeScale = 1;
  frameMs = 16.7;
  fps = 60;
  constructor(private step: (dt: number) => void, private render: (alpha: number, frameDt: number) => void) {}
  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(tick);
      let frame = (now - this.last) / 1000;
      this.last = now;
      if (frame > 0.25) frame = 0.25;
      this.frameMs = this.frameMs * 0.9 + frame * 1000 * 0.1;
      this.fps = 1000 / Math.max(1, this.frameMs);
      this.acc += frame * this.timeScale;
      let steps = 0;
      while (this.acc >= this.dt && steps < 5) { this.step(this.dt); this.acc -= this.dt; steps++; }
      if (steps === 5) this.acc = 0;
      this.render(this.acc / this.dt, frame);
    };
    this.raf = requestAnimationFrame(tick);
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf); }
}
