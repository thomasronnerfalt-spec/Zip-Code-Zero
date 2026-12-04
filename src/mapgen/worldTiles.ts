// Fixed global grid of ~400 × 400 m tiles with stable ids (for neighbouring tiles / the campaign later).
// Rows are 400 m bands of latitude; each row is split into columns of 400 m measured at the row's centre latitude,
// so ids never depend on where a player clicked. N/S neighbours are the column whose centre is nearest.

export const TILE_M = 400;
const M_PER_DEG_LAT = 111_320;
const ROW_DEG = TILE_M / M_PER_DEG_LAT;

export interface WorldTile {
  /** Stable id, e.g. "t22201_10215" (row_col). */
  id: string;
  row: number;
  col: number;
  /** Centre of the tile. */
  lat: number;
  lon: number;
  /** Bounds in degrees. */
  south: number; north: number; west: number; east: number;
}

export type TileDir = "N" | "E" | "S" | "W";

const colDeg = (row: number) => {
  const latC = (row + 0.5) * ROW_DEG - 90;
  return TILE_M / (M_PER_DEG_LAT * Math.max(0.01, Math.cos((latC * Math.PI) / 180)));
};
const cols = (row: number) => Math.max(1, Math.floor(360 / colDeg(row)));

export function tileByIndex(row: number, col: number): WorldTile {
  const n = cols(row);
  col = ((col % n) + n) % n; // wraps around the date line
  const w = 360 / n; // columns fill the circle exactly
  const south = row * ROW_DEG - 90, west = col * w - 180;
  return { id: `t${row}_${col}`, row, col, lat: south + ROW_DEG / 2, lon: west + w / 2, south, north: south + ROW_DEG, west, east: west + w };
}

export function tileAt(lat: number, lon: number): WorldTile {
  const row = Math.floor((Math.max(-89.99, Math.min(89.99, lat)) + 90) / ROW_DEG);
  const n = cols(row);
  const col = Math.floor((((lon + 180) % 360 + 360) % 360) / (360 / n));
  return tileByIndex(row, col);
}

export function parseTileId(id: string): WorldTile | null {
  const m = /^t(\d+)_(\d+)$/.exec(id);
  return m ? tileByIndex(Number(m[1]), Number(m[2])) : null;
}

export function neighbor(t: WorldTile, dir: TileDir): WorldTile {
  if (dir === "E") return tileByIndex(t.row, t.col + 1);
  if (dir === "W") return tileByIndex(t.row, t.col - 1);
  return tileAt(t.lat + (dir === "N" ? ROW_DEG : -ROW_DEG), t.lon);
}
