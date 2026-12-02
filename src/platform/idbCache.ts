import type { KVCache } from "../mapgen/net/cache";

/** IndexedDB-backed KVCache for the browser. Falls back to memory if IndexedDB is unavailable. */
export class IdbCache implements KVCache {
  private db: Promise<IDBDatabase | null>;
  private mem = new Map<string, string>();

  constructor(name = "zip-code-zero", store = "kv") {
    this.db = new Promise((resolve) => {
      try {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    this.store = store;
  }
  private store: string;

  async get(key: string): Promise<string | undefined> {
    if (this.mem.has(key)) return this.mem.get(key);
    const db = await this.db;
    if (!db) return undefined;
    return new Promise((resolve) => {
      const req = db.transaction(this.store, "readonly").objectStore(this.store).get(key);
      req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : undefined);
      req.onerror = () => resolve(undefined);
    });
  }

  async set(key: string, value: string): Promise<void> {
    this.mem.set(key, value);
    const db = await this.db;
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(this.store, "readwrite");
      tx.objectStore(this.store).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
}
