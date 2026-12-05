// Optional realism enrichment (separate project: realism-pipeline). Per ~400 m world tile it gives real roof shapes,
// ridge directions and eave/ridge heights from open 3D data (pilot: 3DBAG in the Netherlands), keyed by OSM building id.
// Render only: the level, grid and simulation never read it, so gameplay and replays are identical with or without.
// Anything missing or failing → null, and the level looks exactly as before.
import { bboxAround } from "./project";
import { tileAt, tileByIndex } from "./worldTiles";

export interface BuildingEnrichment {
  roofShape: "flat" | "gabled" | "hipped" | "mansard" | "skillion" | "complex";
  /** Ridge direction, true bearing in degrees 0–180. */
  ridgeDir?: number;
  eaveHeightM?: number;
  ridgeHeightM?: number;
  yearBuilt?: number;
  /** Roof colour measured from aerial photos, already snapped to the toy roof palette ("#rrggbb"). */
  roofColor?: string;
  roofColorConfidence?: number;
  confidence: number;
}
export interface Enrichment {
  attribution: string[];
  buildings: Record<string, BuildingEnrichment>;
  /** Share (0–1) of open ground that is vegetation in aerial photos, averaged over the level's tiles. */
  green?: number;
}

export const ENRICH_BASE = "https://thomasronnerfalt-spec.github.io/realism-pipeline/v1/";
export const ENRICH_FORMAT = 1;
/** Records below this confidence are ignored (the style-pack rules decide instead). */
export const MIN_CONFIDENCE = 0.5;

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
const indexes = new Map<string, Promise<Set<string> | null>>();

/** World tiles overlapped by a level of side sizeM around lat/lon (+ a margin for buildings across the edge). */
export function tilesForLevel(lat: number, lon: number, sizeM: number): string[] {
  const b = bboxAround(lat, lon, sizeM + 80);
  const sw = tileAt(b.south, b.west), ne = tileAt(b.north, b.east);
  const ids: string[] = [];
  for (let row = sw.row; row <= ne.row; row++) {
    const rLat = tileByIndex(row, 0).lat;
    const w = tileAt(rLat, b.west), e = tileAt(rLat, b.east);
    for (let col = w.col; col <= e.col; col++) ids.push(tileByIndex(row, col).id);
  }
  return ids;
}

export async function loadEnrichment(lat: number, lon: number, sizeM: number, base = ENRICH_BASE, fetchFn: Fetch = fetch as unknown as Fetch, timeoutMs = 8000): Promise<Enrichment | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const get = async (u: string) => { const r = await fetchFn(base + u, { signal: ctl.signal }); return r.ok ? r.json() : null; };
    if (!indexes.has(base)) {
      indexes.set(base, get("index.json").then((j) => {
        const ix = j as { format?: number; tiles?: string[] } | null;
        return ix?.format === ENRICH_FORMAT && Array.isArray(ix.tiles) ? new Set(ix.tiles) : null;
      }).catch(() => { indexes.delete(base); return null; }));
    }
    const index = await indexes.get(base)!;
    const want = tilesForLevel(lat, lon, sizeM).filter((id) => index?.has(id));
    if (!want.length) return null;
    const out: Enrichment = { attribution: [], buildings: {} };
    const greens: number[] = [];
    const parts = await Promise.all(want.map((id) => get(`tiles/${id}.json`).catch(() => null)));
    for (const p of parts) {
      const t = p as { format?: number; attribution?: string[]; green?: number; buildings?: Record<string, BuildingEnrichment> } | null;
      if (t?.format !== ENRICH_FORMAT) continue;
      Object.assign(out.buildings, t.buildings ?? {});
      if (typeof t.green === "number" && t.green >= 0 && t.green <= 1) greens.push(t.green);
      for (const a of t.attribution ?? []) if (!out.attribution.includes(a)) out.attribution.push(a);
    }
    if (greens.length) out.green = Math.round((greens.reduce((a, b) => a + b, 0) / greens.length) * 100) / 100;
    return Object.keys(out.buildings).length || out.green !== undefined ? out : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Short credit line for the HUD (OSM is credited separately). */
export const enrichmentCredit = (e: Enrichment | null | undefined) =>
  e ? e.attribution.filter((a) => !/OpenStreetMap/i.test(a)).map((a) => a.replace(/\s*\(CC BY[^)]*\)/, "").replace(/^3D building data\s*/i, "")).join(" · ") : "";
