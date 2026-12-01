import type { Unit } from './Unit';

/**
 * Uniform XZ hash grid over all units (ground, air, naval share one index).
 * Rebuilt once per tick; queries are allocation-free via a reusable result array.
 */
export class SpatialGrid {
  private cells = new Map<number, Unit[]>();
  private spare: Unit[][] = [];
  readonly result: Unit[] = [];
  constructor(readonly cell = 250) {}

  private key(ix: number, iz: number) { return (ix + 32768) * 65536 + (iz + 32768); }

  rebuild(units: Unit[]) {
    for (const arr of this.cells.values()) { arr.length = 0; this.spare.push(arr); }
    this.cells.clear();
    for (const u of units) {
      const k = this.key(Math.floor(u.pos.x / this.cell), Math.floor(u.pos.z / this.cell));
      let a = this.cells.get(k);
      if (!a) { a = this.spare.pop() ?? []; this.cells.set(k, a); }
      a.push(u);
    }
  }

  /** Units whose cell intersects the circle; caller must still distance-check. */
  query(x: number, z: number, r: number): Unit[] {
    const out = this.result;
    out.length = 0;
    const x0 = Math.floor((x - r) / this.cell), x1 = Math.floor((x + r) / this.cell);
    const z0 = Math.floor((z - r) / this.cell), z1 = Math.floor((z + r) / this.cell);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const a = this.cells.get(this.key(i, j));
      if (a) for (const u of a) out.push(u);
    }
    return out;
  }
}
