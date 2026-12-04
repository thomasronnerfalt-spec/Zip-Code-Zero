import { ELEVATION_ZOOM, TERRARIUM_URL, elevationTiles, levelRelief, type Relief, type RgbTile } from "../mapgen/elevation";

const tileCache = new Map<string, Promise<RgbTile>>();

/** Off in tests (no network there; fixtures carry their own heights) unless ?terrain=on; ?terrain=off disables. */
export function terrainEnabled() {
  const q = new URLSearchParams(location.search).get("terrain");
  return q === "on" || (q !== "off" && !navigator.webdriver);
}

async function loadTile(z: number, x: number, y: number): Promise<RgbTile> {
  const url = TERRARIUM_URL.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`elevation HTTP ${res.status}`);
  const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const c = document.createElement("canvas");
  c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
  bmp.close();
  return { width: img.width, height: img.height, channels: 4, data: new Uint8Array(img.data.buffer) };
}

/** Terrain heights for a level from the free AWS Terrain Tiles. Never rejects: undefined = flat. */
export async function loadRelief(lat: number, lon: number, sizeM: number, timeoutMs = 6000): Promise<Relief | undefined> {
  if (!terrainEnabled()) return undefined;
  const work = (async () => {
    const tiles = new Map<string, RgbTile>();
    for (const t of elevationTiles(lat, lon, sizeM, ELEVATION_ZOOM)) {
      const key = `${t.z}/${t.x}/${t.y}`;
      if (!tileCache.has(key)) tileCache.set(key, loadTile(t.z, t.x, t.y));
      tiles.set(key, await tileCache.get(key)!);
    }
    return levelRelief(tiles, lat, lon, sizeM);
  })();
  const timeout = new Promise<undefined>((r) => setTimeout(() => r(undefined), timeoutMs));
  try { return await Promise.race([work, timeout]); } catch (e) { console.warn("[terrain]", e); return undefined; }
}
