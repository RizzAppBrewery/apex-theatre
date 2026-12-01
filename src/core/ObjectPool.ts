/** Fixed-capacity pool with swap-remove; zero allocation after construction. */
export class ObjectPool<T> {
  readonly items: T[];
  count = 0;
  constructor(readonly capacity: number, factory: () => T) {
    this.items = new Array(capacity);
    for (let i = 0; i < capacity; i++) this.items[i] = factory();
  }
  /** Returns a free object or null when full. */
  acquire(): T | null {
    if (this.count >= this.capacity) return null;
    return this.items[this.count++];
  }
  /** Release by index (swap with last active). */
  releaseAt(i: number) {
    const last = --this.count;
    if (i !== last) { const t = this.items[i]; this.items[i] = this.items[last]; this.items[last] = t; }
  }
  clear() { this.count = 0; }
}
