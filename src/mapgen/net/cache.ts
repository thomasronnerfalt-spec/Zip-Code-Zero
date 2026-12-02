/** Minimal async key/value cache. Browser uses IndexedDB (src/platform/idbCache.ts); Node uses files. */
export interface KVCache {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
}

export class MemoryCache implements KVCache {
  private m = new Map<string, string>();
  async get(key: string) { return this.m.get(key); }
  async set(key: string, value: string) { this.m.set(key, value); }
}
