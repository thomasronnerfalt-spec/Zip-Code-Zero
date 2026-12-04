// Node: terrain relief for a place from the AWS Terrain Tiles, cached as PNG files.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ELEVATION_ZOOM, TERRARIUM_URL, elevationTiles, levelRelief, type RgbTile } from "../../src/mapgen/elevation";
import { decodePng } from "./png";

export async function reliefFor(lat: number, lon: number, sizeM: number, cacheDir = ".cache/elevation", userAgent = "zip-code-zero-tools/0.1") {
  mkdirSync(cacheDir, { recursive: true });
  const tiles = new Map<string, RgbTile>();
  for (const t of elevationTiles(lat, lon, sizeM, ELEVATION_ZOOM)) {
    const key = `${t.z}/${t.x}/${t.y}`, file = join(cacheDir, key.replace(/\//g, "_") + ".png");
    let bytes: Uint8Array;
    if (existsSync(file)) bytes = readFileSync(file);
    else {
      const res = await fetch(TERRARIUM_URL.replace("{z}", String(t.z)).replace("{x}", String(t.x)).replace("{y}", String(t.y)), { headers: { "User-Agent": userAgent } });
      if (!res.ok) throw new Error(`elevation HTTP ${res.status}`);
      bytes = new Uint8Array(await res.arrayBuffer());
      writeFileSync(file, bytes);
    }
    tiles.set(key, decodePng(bytes));
  }
  return levelRelief(tiles, lat, lon, sizeM);
}
