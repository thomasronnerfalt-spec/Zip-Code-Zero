// Coarse region lookup from lat/lon (no network, no geocoder): enough to pick a regional style pack and plot style.
// Deliberately rough boxes – a wrong pick only changes the look (and how villa plots are fenced), never the rules.
export type Region = "nordic" | "na" | "uk" | "med" | "eu";

/**
 * nordic: Sweden, Norway, Finland (Denmark is left to a later `danish-brick` pack).
 * na: USA + Canada suburbs. uk: Great Britain + Ireland. med: Mediterranean Europe (Iberia, south France, Italy,
 * Adriatic coast, Greece, Cyprus, Malta). eu: the rest of continental Europe (France, Benelux, Germany, the Alps,
 * Czechia, Poland …) – only a city pack so far; villa areas there keep the default look.
 */
export function regionOf(lat: number, lon: number): Region | undefined {
  const denmark = lat >= 54.5 && lat <= 57.8 && lon >= 8 && lon <= 12.75 || (lat >= 54.95 && lat <= 55.35 && lon >= 14.6 && lon <= 15.25);
  if (denmark) return undefined;
  if (lat >= 55.3 && lat <= 71.3 && lon >= 4.5 && lon <= 31.6) return "nordic";
  if (lat >= 49.8 && lat <= 60.9 && lon >= -10.7 && lon <= 1.8) return "uk";
  if (lat >= 24.5 && lat <= 62 && lon >= -130 && lon <= -52) {
    const mexico = (lat < 32.6 && lon < -114.7) || (lat < 31.33 && lon < -106.5) || (lat < 31.7 && lon < -104.5) || (lat < 29.8 && lon < -100.5) || (lat < 26 && lon < -97.1);
    const caribbean = lat < 25.1 && lon > -80;
    return mexico || caribbean ? undefined : "na";
  }
  if (lat >= 34.5 && lat <= 35.8 && lon >= 32 && lon <= 34.7) return "med"; // Cyprus
  if (lat >= 35.7 && lat <= 36.1 && lon >= 14.1 && lon <= 14.6) return "med"; // Malta
  if (lat >= 34.8 && lat <= 44.6 && lon >= -9.6 && lon <= 28.3) {
    const northAfrica = lat < 37.5 && lon >= -2.2 && lon <= 11.4;
    const morocco = lat < 35.95 && lon < -1.8;
    const balkansInland = lon > 19.6 && lat > 41.9;
    const crete = lat < 35.7 ? lon > 23.4 && lon < 26.4 : true;
    if (northAfrica || morocco || !crete) return undefined;
    if (!balkansInland) return "med";
  }
  if (lat >= 43 && lat <= 55.1 && lon >= -5 && lon <= 24.5) return "eu";
  return undefined;
}
