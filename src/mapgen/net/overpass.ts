import { bboxAround } from "../project";
import type { OverpassResponse } from "../types";
import type { KVCache } from "./cache";

export const OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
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
  /** Per-request timeout. */
  timeoutMs?: number;
  /** Start the next mirror in parallel if the current ones haven't answered after this long. */
  hedgeMs?: number;
  /** Max simultaneous requests. */
  maxParallel?: number;
  fetchImpl?: typeof fetch;
  headers?: Record<string, string>;
  onStatus?: (msg: string) => void;
  /** Applied to fresh responses before caching (e.g. trimOsm to drop far-away geometry). */
  postProcess?: (data: OverpassResponse) => OverpassResponse;
}

/**
 * Fetch map data for a square around lat/lon. Cache first; otherwise ask the mirrors in order, starting the
 * next one early (hedged request) when a server is slow and moving on at once when one fails.
 * The first valid answer wins and the other requests are aborted. Two rounds before giving up.
 */
export async function fetchOverpass(
  lat: number, lon: number, sizeM: number, o: FetchOverpassOptions = {},
): Promise<{ data: OverpassResponse; fromCache: boolean; host?: string }> {
  const key = overpassCacheKey(lat, lon, sizeM);
  const cached = await o.cache?.get(key).catch(() => undefined);
  if (cached) return { data: JSON.parse(cached) as OverpassResponse, fromCache: true };

  const query = buildOverpassQuery(roundCoord(lat), roundCoord(lon), sizeM);
  const mirrors = o.mirrors ?? OVERPASS_MIRRORS;
  const errors: string[] = [];
  for (let round = 0; round < 2; round++) {
    if (round > 0) {
      o.onStatus?.("All map servers busy – retrying…");
      await sleep(2500);
    }
    try {
      const { text, host } = await hedged(mirrors, query, o, errors);
      let data = JSON.parse(text) as OverpassResponse;
      if (o.postProcess) data = o.postProcess(data);
      await o.cache?.set(key, o.postProcess ? JSON.stringify(data) : text).catch(() => undefined);
      return { data, fromCache: false, host };
    } catch {
      // every mirror failed this round
    }
  }
  throw new OverpassError(`Could not fetch map data – the OpenStreetMap servers are busy right now. (${errors.slice(-4).join("; ")})`);
}

function hedged(mirrors: string[], query: string, o: FetchOverpassOptions, errors: string[]): Promise<{ text: string; host: string }> {
  const doFetch = o.fetchImpl ?? fetch;
  const hedgeMs = o.hedgeMs ?? 3500;
  const maxParallel = o.maxParallel ?? 3;

  const attempt = async (url: string, signal: AbortSignal) => {
    const host = new URL(url).host;
    const res = await doFetch(url, {
      method: "POST",
      body: "data=" + encodeURIComponent(query),
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...o.headers },
      signal,
    });
    if (!res.ok) throw new Error(`${host}: HTTP ${res.status}`);
    const text = await res.text();
    const data = JSON.parse(text) as OverpassResponse;
    if (!Array.isArray(data.elements)) throw new Error(`${host}: bad response`);
    const remark = typeof data.remark === "string" ? data.remark : "";
    if (remark.includes("runtime error")) throw new Error(`${host}: ${remark.slice(0, 80)}`);
    return { text, host };
  };

  return new Promise((resolve, reject) => {
    let next = 0, inFlight = 0, done = false;
    let hedgeTimer: ReturnType<typeof setTimeout> | undefined;
    const ctrls: AbortController[] = [];
    const finish = () => { done = true; clearTimeout(hedgeTimer); ctrls.forEach((c) => c.abort()); };

    const launch = () => {
      clearTimeout(hedgeTimer);
      if (done || next >= mirrors.length) return;
      if (inFlight >= maxParallel) { hedgeTimer = setTimeout(launch, hedgeMs); return; }
      const url = mirrors[next++]!;
      const host = new URL(url).host;
      inFlight++;
      o.onStatus?.(inFlight > 1 ? `Asking ${inFlight} map servers…` : `Fetching map from ${host}…`);
      const ctrl = new AbortController();
      ctrls.push(ctrl);
      const timeout = setTimeout(() => ctrl.abort(), o.timeoutMs ?? 40_000);
      attempt(url, ctrl.signal)
        .then((r) => { if (!done) { finish(); resolve(r); } })
        .catch((e: Error) => { if (!done) errors.push(e.name === "AbortError" ? `${host}: timeout` : e.message); })
        .finally(() => {
          clearTimeout(timeout);
          inFlight--;
          if (done) return;
          if (next < mirrors.length) launch(); // failed → try the next mirror right away
          else if (inFlight === 0) { finish(); reject(new OverpassError("all mirrors failed")); }
        });
      hedgeTimer = setTimeout(launch, hedgeMs);
    };
    launch();
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
