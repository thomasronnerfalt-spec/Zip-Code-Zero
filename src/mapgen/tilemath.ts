// Web Mercator ("slippy map") tile math. Pure, used by the globe texture and the flat map layer of the dive.

const DEG = Math.PI / 180;
export const MERC_MAX_LAT = 85.0511287798;
const EARTH_CIRCUMFERENCE_M = 40075016.686;

const clampLat = (lat: number) => Math.max(-MERC_MAX_LAT, Math.min(MERC_MAX_LAT, lat));

/** Fractional tile X at zoom z. */
export const lonToTileX = (lon: number, z: number) => ((lon + 180) / 360) * 2 ** z;

/** Fractional tile Y at zoom z (0 = north edge). */
export function latToTileY(lat: number, z: number) {
  const r = clampLat(lat) * DEG;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
}

export const tileXToLon = (x: number, z: number) => (x / 2 ** z) * 360 - 180;

export function tileYToLat(y: number, z: number) {
  const n = Math.PI - (2 * Math.PI * y) / 2 ** z;
  return Math.atan(Math.sinh(n)) / DEG;
}

/** Width of one tile on the ground at this latitude, meters. */
export const tileSizeM = (lat: number, z: number) => (EARTH_CIRCUMFERENCE_M * Math.cos(clampLat(lat) * DEG)) / 2 ** z;

export interface TileRef {
  z: number;
  /** Unwrapped x (may be < 0 or ≥ 2^z near the date line) – use for placement. */
  x: number;
  y: number;
  /** Wrapped x – use for the URL. */
  wx: number;
}

/**
 * An n×n block of tiles around a point, chosen so the point is as central as possible.
 * Also returns the radius (in tiles) around the point that is guaranteed to be covered.
 */
export function tilesAround(lat: number, lon: number, z: number, n: number): { tiles: TileRef[]; safeTiles: number } {
  const fx = lonToTileX(lon, z), fy = latToTileY(lat, z);
  const start = (f: number) => (n % 2 ? Math.floor(f) - (n - 1) / 2 : Math.round(f) - n / 2);
  const x0 = start(fx), y0 = start(fy), max = 2 ** z;
  const tiles: TileRef[] = [];
  for (let y = y0; y < y0 + n; y++) {
    if (y < 0 || y >= max) continue;
    for (let x = x0; x < x0 + n; x++) tiles.push({ z, x, y, wx: ((x % max) + max) % max });
  }
  return { tiles, safeTiles: n % 2 ? (n - 1) / 2 : n / 2 - 0.5 };
}
