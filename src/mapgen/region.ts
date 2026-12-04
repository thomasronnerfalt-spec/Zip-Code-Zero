// Coarse region lookup from lat/lon (no network, no geocoder): enough to pick a regional style pack.
// Deliberately rough boxes – a wrong pick only changes the look, never gameplay.
export type Region = "nordic";

/** Sweden, Norway, Finland (Denmark is left to a later `danish-brick` pack). */
export function regionOf(lat: number, lon: number): Region | undefined {
  const denmark = lat >= 54.5 && lat <= 57.8 && lon >= 8 && lon <= 12.75 || (lat >= 54.95 && lat <= 55.35 && lon >= 14.6 && lon <= 15.25);
  if (denmark) return undefined;
  if (lat >= 55.3 && lat <= 71.3 && lon >= 4.5 && lon <= 31.6) return "nordic";
  return undefined;
}
