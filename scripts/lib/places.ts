// Places for the Node tools (batch + playtest): fixtures, or random points in a bbox (same picks as `npm run batch`
// with the same --rand-seed), loaded from the on-disk Overpass cache (fetched politely if missing).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { KVCache } from "../../src/mapgen/net/cache";
import { fetchOverpass, overpassCacheKey } from "../../src/mapgen/net/overpass";
import { mulberry32 } from "../../src/mapgen/rng";
import { trimOsm } from "../../src/mapgen/trim";
import type { OverpassResponse } from "../../src/mapgen/types";

export const UA = "zip-code-zero-batch/0.1 (map generator test; https://github.com/thomasronnerfalt-spec/Zip-Code-Zero)";

export interface PlaceRef { name: string; lat: number; lon: number; fixture?: string }

export function fixturePlaces(): PlaceRef[] {
  return readdirSync("fixtures").filter((x) => x.endsWith(".json")).sort().map((f) => {
    const d = JSON.parse(readFileSync(join("fixtures", f), "utf8"));
    const name = f.replace(/\.json$/, "");
    return { name, fixture: name, lat: d.meta.lat, lon: d.meta.lon };
  });
}

export function randomPlaces(n: number, bbox: [number, number, number, number], randSeed: number): PlaceRef[] {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  const rnd = mulberry32(randSeed);
  const out: PlaceRef[] = [];
  for (let i = 0; i < n; i++) {
    const lat = minLat + rnd() * (maxLat - minLat), lon = minLon + rnd() * (maxLon - minLon);
    out.push({ lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5, name: `random ${i + 1}` });
  }
  return out;
}

export const fileCache = (cacheDir: string, sub: string): KVCache => {
  const dir = join(cacheDir, sub);
  mkdirSync(dir, { recursive: true });
  const file = (k: string) => join(dir, k.replace(/[^\w.-]+/g, "_") + ".json");
  return {
    async get(k) { return existsSync(file(k)) ? readFileSync(file(k), "utf8") : undefined; },
    async set(k, v) { writeFileSync(file(k), v); },
  };
};

let lastRequest = 0;
/** OSM data for a place: the fixture file, or Overpass via the disk cache (one request per `delayS` at most). */
export async function loadOsm(p: PlaceRef, sizeM = 400, cacheDir = ".cache", delayS = 12): Promise<OverpassResponse> {
  if (p.fixture) return JSON.parse(readFileSync(join("fixtures", `${p.fixture}.json`), "utf8"));
  const cache = fileCache(cacheDir, "overpass");
  if (!(await cache.get(overpassCacheKey(p.lat, p.lon, sizeM)))) {
    const wait = lastRequest + delayS * 1000 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequest = Date.now();
  }
  const r = await fetchOverpass(p.lat, p.lon, sizeM, { cache, headers: { "User-Agent": UA }, maxParallel: 1, postProcess: (d) => trimOsm(d, p.lat, p.lon, sizeM) });
  return r.data;
}
