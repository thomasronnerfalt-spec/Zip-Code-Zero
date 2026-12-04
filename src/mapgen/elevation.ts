// Terrain height from the free, key-less "Terrain Tiles" open dataset on AWS (Terrarium PNG encoding).
// Pure helpers only: the caller fetches and decodes the PNGs (browser: canvas, Node: scripts/lib/png.ts).
// Data sources and attribution: https://github.com/tilezen/joerd/blob/master/docs/attribution.md
import { makeProjection } from "./project";
import { latToTileY, lonToTileX } from "./tilemath";

export const TERRARIUM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
/** z14 ≈ 5–10 m per pixel – plenty for "is this street on a hill". */
export const ELEVATION_ZOOM = 14;

/** Terrarium: height = R·256 + G + B/256 − 32768 (meters). */
export const terrariumHeight = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768;

export interface RgbTile { width: number; height: number; channels: number; data: Uint8Array }

/** The z/x/y tiles covering a level square. */
export function elevationTiles(lat: number, lon: number, sizeM: number, z = ELEVATION_ZOOM) {
  const p = makeProjection(lat, lon), h = sizeM / 2;
  const nw = p.toLatLon(-h, -h), se = p.toLatLon(h, h);
  const out: { z: number; x: number; y: number }[] = [];
  for (let y = Math.floor(latToTileY(nw.lat, z)); y <= Math.floor(latToTileY(se.lat, z)); y++)
    for (let x = Math.floor(lonToTileX(nw.lon, z)); x <= Math.floor(lonToTileX(se.lon, z)); x++) out.push({ z, x, y });
  return out;
}

/** Height (m) at a lat/lon from already-loaded tiles (bilinear). Undefined when the tile is missing. */
export function sampleHeight(tiles: Map<string, RgbTile>, lat: number, lon: number, z = ELEVATION_ZOOM): number | undefined {
  const fx = lonToTileX(lon, z), fy = latToTileY(lat, z);
  const tx = Math.floor(fx), ty = Math.floor(fy);
  const t = tiles.get(`${z}/${tx}/${ty}`);
  if (!t) return undefined;
  const px = (fx - tx) * t.width - 0.5, py = (fy - ty) * t.height - 0.5;
  const x0 = Math.max(0, Math.min(t.width - 1, Math.floor(px))), y0 = Math.max(0, Math.min(t.height - 1, Math.floor(py)));
  const x1 = Math.min(t.width - 1, x0 + 1), y1 = Math.min(t.height - 1, y0 + 1);
  const ax = Math.max(0, Math.min(1, px - x0)), ay = Math.max(0, Math.min(1, py - y0));
  const at = (x: number, y: number) => { const i = (y * t.width + x) * t.channels; return terrariumHeight(t.data[i]!, t.data[i + 1]!, t.data[i + 2]!); };
  return (at(x0, y0) * (1 - ax) + at(x1, y0) * ax) * (1 - ay) + (at(x0, y1) * (1 - ax) + at(x1, y1) * ax) * ay;
}

export interface Relief {
  minM: number;
  maxM: number;
  /** p95 − p5 height inside the level (robust "how hilly"). */
  reliefM: number;
  /** Steepest slope between neighbouring samples, percent. */
  maxSlopePct: number;
  /** Heights on a regular grid over the level, row by row (z), `stepM` apart, starting at −size/2. */
  stepM: number;
  heights: number[];
}

/** Sample the level square every `stepM` meters and summarise how hilly it is. */
export function levelRelief(tiles: Map<string, RgbTile>, lat: number, lon: number, sizeM: number, stepM = 10): Relief | undefined {
  const p = makeProjection(lat, lon), n = Math.floor(sizeM / stepM) + 1, h = sizeM / 2;
  const heights: number[] = [];
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
    const ll = p.toLatLon(-h + ix * stepM, -h + iz * stepM);
    const v = sampleHeight(tiles, ll.lat, ll.lon);
    if (v === undefined) return undefined;
    heights.push(Math.round(v * 10) / 10);
  }
  const sorted = [...heights].sort((a, b) => a - b);
  const q = (f: number) => sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))]!;
  let maxSlope = 0;
  for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
    const v = heights[iz * n + ix]!;
    if (ix + 1 < n) maxSlope = Math.max(maxSlope, Math.abs(heights[iz * n + ix + 1]! - v) / stepM);
    if (iz + 1 < n) maxSlope = Math.max(maxSlope, Math.abs(heights[(iz + 1) * n + ix]! - v) / stepM);
  }
  return { minM: sorted[0]!, maxM: sorted[sorted.length - 1]!, reliefM: Math.round((q(0.95) - q(0.05)) * 10) / 10, maxSlopePct: Math.round(maxSlope * 1000) / 10, stepM, heights };
}
