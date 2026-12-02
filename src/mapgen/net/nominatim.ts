import type { KVCache } from "./cache";

export interface Place { name: string; displayName: string; lat: number; lon: number; type: string }

const ENDPOINT = "https://nominatim.openstreetmap.org/search";
let lastRequest = 0;

/**
 * Geocode a free-text query. Call on submit only (Nominatim policy: no autocomplete, ≤ 1 req/s).
 * Results are cached; requests are spaced at least 1.1 s apart.
 */
export async function searchPlaces(q: string, o: { cache?: KVCache; headers?: Record<string, string>; fetchImpl?: typeof fetch; limit?: number } = {}): Promise<Place[]> {
  const query = q.trim().replace(/\s+/g, " ");
  if (!query) return [];
  const key = `nominatim:v1:${query.toLowerCase()}`;
  const cached = await o.cache?.get(key).catch(() => undefined);
  if (cached) return JSON.parse(cached) as Place[];

  const wait = lastRequest + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequest = Date.now();

  const url = `${ENDPOINT}?format=jsonv2&limit=${o.limit ?? 6}&q=${encodeURIComponent(query)}`;
  const res = await (o.fetchImpl ?? fetch)(url, { headers: { Accept: "application/json", ...o.headers } });
  if (!res.ok) throw new Error(`Search failed (HTTP ${res.status})`);
  const raw = (await res.json()) as { name?: string; display_name: string; lat: string; lon: string; type?: string }[];
  const seen = new Set<string>();
  const places = raw.map((r) => ({
    name: r.name || r.display_name.split(",")[0]!,
    displayName: r.display_name,
    lat: Number(r.lat),
    lon: Number(r.lon),
    type: r.type ?? "",
  })).filter((p) => !seen.has(p.displayName) && !!seen.add(p.displayName)); // OSM splits streets into many ways
  await o.cache?.set(key, JSON.stringify(places)).catch(() => undefined);
  return places;
}
