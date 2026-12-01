type Handler<T> = (payload: T) => void;

/** Minimal typed pub/sub used to decouple sim from render/audio/UI. */
export class EventBus<Events extends Record<string, unknown>> {
  private map = new Map<keyof Events, Set<Handler<any>>>();
  on<K extends keyof Events>(k: K, h: Handler<Events[K]>) {
    let s = this.map.get(k);
    if (!s) this.map.set(k, (s = new Set()));
    s.add(h);
    return () => s!.delete(h);
  }
  emit<K extends keyof Events>(k: K, p: Events[K]) {
    const s = this.map.get(k);
    if (s) for (const h of s) h(p);
  }
  clear() { this.map.clear(); }
}
