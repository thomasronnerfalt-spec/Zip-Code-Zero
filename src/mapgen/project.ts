import type { Vec2 } from "./types";

const R = 6378137; // WGS84 equatorial radius, meters
const DEG = Math.PI / 180;

/** Equirectangular projection around a centre. Accurate to well under 0.1 % over 1 km. */
export function makeProjection(lat0: number, lon0: number) {
  const kx = Math.cos(lat0 * DEG) * R * DEG;
  const kz = R * DEG;
  return {
    toLocal(lat: number, lon: number): Vec2 {
      return [(lon - lon0) * kx + 0, (lat0 - lat) * kz + 0]; // +0 normalises -0
    },
    toLatLon(x: number, z: number): { lat: number; lon: number } {
      return { lat: lat0 - z / kz, lon: lon0 + x / kx };
    },
  };
}

/** Bounding box (south, west, north, east) of a square of side sizeM centred on lat/lon. */
export function bboxAround(lat: number, lon: number, sizeM: number) {
  const p = makeProjection(lat, lon);
  const h = sizeM / 2;
  const sw = p.toLatLon(-h, h);
  const ne = p.toLatLon(h, -h);
  return { south: sw.lat, west: sw.lon, north: ne.lat, east: ne.lon };
}
