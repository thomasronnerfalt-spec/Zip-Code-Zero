// Batch test for map generation, meant to run nightly on a home server.
//
//   npm run batch -- --random 100 --bbox 17.9,59.28,18.15,59.37      random places in a box (minLon,minLat,maxLon,maxLat)
//   npm run batch -- --fixtures                                      the files in fixtures/ (offline)
//   npm run batch -- --points places.csv                             "lat,lon[,name]" per line
//
// Options: --size 400  --seed 1  --delay 12 (seconds between Overpass requests)  --out batch-results
//          --cache .cache  --no-elevation  --rand-seed 42 (same random places every run)
// Writes batch-results/batch-<timestamp>.csv and prints a summary. Overpass answers and elevation tiles are cached
// on disk, so re-runs cost no requests. Exit code 0 even when levels fail – failures are data, not errors.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ELEVATION_ZOOM, TERRARIUM_URL, elevationTiles, levelRelief, type RgbTile } from "../src/mapgen/elevation";
import { generateLevel } from "../src/mapgen/generate";
import { bfsDistance } from "../src/mapgen/grid";
import type { KVCache } from "../src/mapgen/net/cache";
import { fetchOverpass, overpassCacheKey } from "../src/mapgen/net/overpass";
import { mulberry32 } from "../src/mapgen/rng";
import { trimOsm } from "../src/mapgen/trim";
import type { OverpassResponse } from "../src/mapgen/types";
import { decodePng } from "./lib/png";

const UA = "zip-code-zero-batch/0.1 (map generator test; https://github.com/thomasronnerfalt-spec/Zip-Code-Zero)";

// ------------------------------------------------------------ args
const argv = process.argv.slice(2);
const arg = (k: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
const flag = (k: string) => argv.includes(`--${k}`);
const sizeM = Number(arg("size") ?? 400);
const seed = Number(arg("seed") ?? 1);
const delayS = Number(arg("delay") ?? 12);
const outDir = arg("out") ?? "batch-results";
const cacheDir = arg("cache") ?? ".cache";
const useElevation = !flag("no-elevation");

interface Place { name: string; lat: number; lon: number; data?: OverpassResponse }
const places: Place[] = [];
if (flag("fixtures")) {
  for (const f of readdirSync("fixtures").filter((x) => x.endsWith(".json")).sort()) {
    const d = JSON.parse(readFileSync(join("fixtures", f), "utf8"));
    places.push({ name: f.replace(/\.json$/, ""), lat: d.meta.lat, lon: d.meta.lon, data: d });
  }
} else if (arg("points")) {
  for (const line of readFileSync(arg("points")!, "utf8").split(/\r?\n/)) {
    const [lat, lon, ...name] = line.split(",");
    if (lat && lon && Number.isFinite(Number(lat))) places.push({ lat: Number(lat), lon: Number(lon), name: name.join(",").trim() || `${lat},${lon}` });
  }
} else if (arg("random")) {
  const box = (arg("bbox") ?? "").split(",").map(Number);
  if (box.length !== 4 || box.some((v) => !Number.isFinite(v))) throw new Error("--bbox minLon,minLat,maxLon,maxLat is required with --random");
  const [minLon, minLat, maxLon, maxLat] = box as [number, number, number, number];
  const rnd = mulberry32(Number(arg("rand-seed") ?? Date.now() % 1e9));
  for (let i = 0; i < Number(arg("random")); i++) {
    const lat = minLat + rnd() * (maxLat - minLat), lon = minLon + rnd() * (maxLon - minLon);
    places.push({ lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5, name: `random ${i + 1}` });
  }
} else {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").filter((l) => l.startsWith("//")).join("\n"));
  process.exit(1);
}

// ------------------------------------------------------------ disk cache
const fileCache = (sub: string): KVCache => {
  const dir = join(cacheDir, sub);
  mkdirSync(dir, { recursive: true });
  const file = (k: string) => join(dir, k.replace(/[^\w.-]+/g, "_") + ".json");
  return {
    async get(k) { return existsSync(file(k)) ? readFileSync(file(k), "utf8") : undefined; },
    async set(k, v) { writeFileSync(file(k), v); },
  };
};
const overpassCache = fileCache("overpass");
const elevDir = join(cacheDir, "elevation");
mkdirSync(elevDir, { recursive: true });

let lastRequest = 0;
const politeWait = async () => {
  const wait = lastRequest + delayS * 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastRequest = Date.now();
};

async function elevation(lat: number, lon: number) {
  const tiles = new Map<string, RgbTile>();
  for (const t of elevationTiles(lat, lon, sizeM, ELEVATION_ZOOM)) {
    const key = `${t.z}/${t.x}/${t.y}`, file = join(elevDir, key.replace(/\//g, "_") + ".png");
    let bytes: Uint8Array;
    if (existsSync(file)) bytes = readFileSync(file);
    else {
      const res = await fetch(TERRARIUM_URL.replace("{z}", String(t.z)).replace("{x}", String(t.x)).replace("{y}", String(t.y)), { headers: { "User-Agent": UA } });
      if (!res.ok) throw new Error(`elevation HTTP ${res.status}`);
      bytes = new Uint8Array(await res.arrayBuffer());
      writeFileSync(file, bytes);
    }
    tiles.set(key, decodePng(bytes));
  }
  return levelRelief(tiles, lat, lon, sizeM);
}

// ------------------------------------------------------------ run
const COLS = ["name", "lat", "lon", "tileId", "ok", "reason", "flags", "genMs", "fetchMs", "cached", "elements", "buildings", "roads", "areas", "aliens",
  "bridges", "maxDeckM", "styledBuildings", "reliefM", "maxSlopePct", "minHeightM", "maxHeightM", "unreachable"] as const;
type Row = Partial<Record<(typeof COLS)[number], string | number | boolean>>;
const rows: Row[] = [];
const csvCell = (v: unknown) => { const s = v === undefined ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

for (const [n, p] of places.entries()) {
  const row: Row = { name: p.name, lat: p.lat, lon: p.lon, ok: false };
  const label = `[${n + 1}/${places.length}] ${p.name} (${p.lat}, ${p.lon})`;
  try {
    let data = p.data;
    const t0 = Date.now();
    if (!data) {
      const cached = await overpassCache.get(overpassCacheKey(p.lat, p.lon, sizeM));
      if (!cached) await politeWait();
      const r = await fetchOverpass(p.lat, p.lon, sizeM, { cache: overpassCache, headers: { "User-Agent": UA }, maxParallel: 1, postProcess: (d) => trimOsm(d, p.lat, p.lon, sizeM) });
      data = r.data;
      row.cached = r.fromCache;
    }
    row.fetchMs = Date.now() - t0;
    const { level, grid, stats } = generateLevel(data, { lat: p.lat, lon: p.lon, sizeM, seed, name: p.name });
    Object.assign(row, {
      tileId: level.meta.tileId, genMs: stats.timingsMs.total, elements: stats.counts.elements, buildings: level.buildings.length,
      roads: level.roads.length, areas: level.areas.length, aliens: level.spawns.aliens.length, bridges: stats.counts.bridges,
      maxDeckM: Math.max(0, ...level.roads.map((r) => r.bridge?.deckM ?? 0)), styledBuildings: stats.counts.styledBuildings,
    });
    // reachability: everything must be walkable-reachable from the player
    const cell = (q: [number, number]) => grid.idx(grid.cellX(q[0]), grid.cellZ(q[1]));
    const d = bfsDistance(grid, cell(level.spawns.player));
    const unreachable = [level.spawns.objective, level.spawns.extraction, ...level.spawns.aliens].filter((q) => d[cell(q)]! < 0).length;
    row.unreachable = unreachable;
    const flags: string[] = [];
    if (unreachable) flags.push("unreachable");
    if (level.buildings.length < 5) flags.push("few-buildings");
    if (stats.timingsMs.total! > 1000) flags.push("slow");
    if (stats.counts.bridges) flags.push("bridges");
    if (useElevation) {
      try {
        const rel = await elevation(p.lat, p.lon);
        if (rel) Object.assign(row, { reliefM: rel.reliefM, maxSlopePct: rel.maxSlopePct, minHeightM: rel.minM, maxHeightM: rel.maxM });
        if (rel && rel.reliefM >= 8) flags.push("hilly");
      } catch (e) { flags.push("no-elevation"); console.warn("  elevation:", (e as Error).message); }
    }
    row.flags = flags.join(";");
    row.ok = unreachable === 0; // few buildings / slow / hilly are warnings in `flags`, not failures
    if (!row.ok) row.reason = "unreachable";
    console.log(`${label}: ${row.ok ? "ok" : "FAIL " + row.reason} – ${row.buildings} buildings, ${row.aliens} aliens, ${row.genMs} ms${row.flags ? " [" + row.flags + "]" : ""}`);
  } catch (e) {
    row.reason = (e as Error).message.slice(0, 160);
    console.log(`${label}: FAIL ${row.reason}`);
  }
  rows.push(row);
}

mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const file = join(outDir, `batch-${stamp}.csv`);
writeFileSync(file, [COLS.join(","), ...rows.map((r) => COLS.map((c) => csvCell(r[c])).join(","))].join("\n") + "\n");
const ok = rows.filter((r) => r.ok).length;
const times = rows.map((r) => Number(r.genMs)).filter(Number.isFinite).sort((a, b) => a - b);
console.log(`\n${ok}/${rows.length} ok · median gen ${times[times.length >> 1] ?? "-"} ms · max ${times[times.length - 1] ?? "-"} ms · ` +
  `${rows.filter((r) => String(r.flags ?? "").includes("bridges")).length} with bridges · ${rows.filter((r) => String(r.flags ?? "").includes("hilly")).length} hilly\n→ ${file}`);
