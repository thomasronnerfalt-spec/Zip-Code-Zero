import { bboxAround } from "../project";
import type { OverpassResponse } from "../types";
import type { KVCache } from "./cache";

export const OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
];

/** Round the centre so re-playing "the same place" hits the same cache key (~11 m). */
export const roundCoord = (v: number) => Math.round(v * 1e4) / 1e4;

export function overpassCacheKey(lat: number, lon: number, sizeM: number) {
  return `overpass:v1:${roundCoord(lat).toFixed(4)},${roundCoord(lon).toFixed(4)}:${sizeM}`;
}

/** Overpass QL for everything mapgen uses. A small margin is fetched so clipped shapes are complete. */
export function buildOverpassQuery(lat: number, lon: number, sizeM: number, timeoutS = 25): string {
  const b = bboxAround(lat, lon, sizeM + 40);
  const bb = `${b.south.toFixed(6)},${b.west.toFixed(6)},${b.north.toFixed(6)},${b.east.toFixed(6)}`;
  return `[out:json][timeout:${timeoutS}][bbox:${bb}];
(
  way["building"];
  relation["building"];
  relation["type"="multipolygon"]["building"];
  way["highway"];
  way["railway"~"^(rail|light_rail|tram)$"];
  way["landuse"~"^(grass|meadow|recreation_ground|village_green|forest|cemetery|allotments|reservoir|basin)$"];
  relation["type"="multipolygon"]["landuse"~"^(grass|meadow|recreation_ground|village_green|forest|cemetery|reservoir|basin)$"];
  way["leisure"~"^(park|garden|playground|dog_park|pitch|golf_course|swimming_pool)$"];
  relation["type"="multipolygon"]["leisure"~"^(park|garden|pitch)$"];
  way["natural"~"^(water|wood|scrub|grassland|heath|tree_row)$"];
  relation["type"="multipolygon"]["natural"~"^(water|wood|scrub)$"];
  way["water"];
  way["waterway"~"^(river|canal|stream|riverbank|dock)$"];
  relation["type"="multipolygon"]["waterway"="riverbank"];
  way["amenity"~"^(parking|marketplace)$"];
  way["place"="square"];
  way["barrier"~"^(fence|wall|hedge)$"];
  node["natural"="tree"];
  node["highway"="bus_stop"];
);
out body;
>;
out skel qt;`;
}

export class OverpassError extends Error {
  constructor(message: string, readonly retryable = true) { super(message); }
}

export interface FetchOverpassOptions {
  cache?: KVCache;
  mirrors?: string[];
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  headers?: Record<string, string>;
  onStatus?: (msg: string) => void;
}

/** Fetch map data for a square around lat/lon, using the cache first and falling back across mirrors. */
export async function fetchOverpass(lat: number, lon: number, sizeM: number, o: FetchOverpassOptions = {}): Promise<{ data: OverpassResponse; fromCache: boolean }> {
  const key = overpassCacheKey(lat, lon, sizeM);
  const cached = await o.cache?.get(key).catch(() => undefined);
  if (cached) return { data: JSON.parse(cached) as OverpassResponse, fromCache: true };

  const query = buildOverpassQuery(roundCoord(lat), roundCoord(lon), sizeM);
  const doFetch = o.fetchImpl ?? fetch;
  const errors: string[] = [];
  const mirrors = o.mirrors ?? OVERPASS_MIRRORS;
  // Two passes over the mirrors; busy servers (429/502/503/504) get a short back-off.
  const attempts = [...mirrors, ...mirrors];
  for (let a = 0; a < attempts.length; a++) {
    const url = attempts[a]!;
    if (a === mirrors.length) await sleep(3000);
    const host = new URL(url).host;
    o.onStatus?.(`Fetching map from ${host}…`);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 30_000);
    try {
      const res = await doFetch(url, {
        method: "POST",
        body: "data=" + encodeURIComponent(query),
        headers: { "Content-Type": "application/x-www-form-urlencoded", ...o.headers },
        signal: ctrl.signal,
      });
      if (!res.ok) {
        errors.push(`${host}${host}: HTTP ${res.status}`);
        if (res.status === 429 || res.status >= 500) await sleep(1000);
        continue;
      }
      const text = await res.text();
      const data = JSON.parse(text) as OverpassResponse;
      if (!Array.isArray(data.elements)) { errors.push(`${host}: bad response`); continue; }
      const remark = typeof data.remark === "string" ? data.remark : "";
      if (remark.includes("runtime error")) { errors.push(`${host}: ${remark.slice(0, 80)}`); continue; }
      await o.cache?.set(key, text).catch(() => undefined);
      return { data, fromCache: false };
    } catch (e) {
      errors.push(`${host}: ${(e as Error).name === "AbortError" ? "timeout" : (e as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new OverpassError(`Could not fetch map data (${errors.join("; ")})`);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
