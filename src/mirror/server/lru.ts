/** Least recently used map with an expiry per entry. Expired entries stay readable through `stale` until evicted. */
export class Lru<T> {
  private map = new Map<string, { value: T; expires: number; weight: number }>();
  private weight = 0;

  constructor(
    private maxEntries: number,
    private maxWeight = Infinity
  ) {}

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry || entry.expires < Date.now()) return undefined;
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  stale(key: string): T | undefined {
    return this.map.get(key)?.value;
  }

  set(key: string, value: T, ttlMs: number, weight = 1): void {
    this.delete(key);
    this.map.set(key, { value, expires: Date.now() + ttlMs, weight });
    this.weight += weight;
    for (const oldest of this.map.keys()) {
      if (this.map.size <= this.maxEntries && this.weight <= this.maxWeight) break;
      this.delete(oldest);
    }
  }

  delete(key: string): void {
    this.weight -= this.map.get(key)?.weight ?? 0;
    this.map.delete(key);
  }

  get size(): number {
    return this.map.size;
  }
}
