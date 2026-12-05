// Dev: plot stats for a few places (from the Overpass cache).
import { generateLevel } from "../../src/mapgen/generate";
import { loadOsm } from "../lib/places";
const PLACES = [
  { name: "Slagrutevägen 15", lat: 59.4029, lon: 18.0267 },
  { name: "Enskede", lat: 59.2862, lon: 18.0745 },
  { name: "Djursholm", lat: 59.3985, lon: 18.0866 },
  { name: "suburb", lat: 41.7508, lon: -88.1535, fixture: "suburb" },
  { name: "Södermalm", lat: 59.3165, lon: 18.0718, fixture: "real-stockholm-sodermalm" },
];
for (const p of process.argv[2] ? PLACES.filter((x) => x.name.startsWith(process.argv[2]!)) : PLACES) {
  const osm = await loadOsm(p, 400, ".cache", 15);
  const t = performance.now();
  const { level, stats } = generateLevel(osm, { lat: p.lat, lon: p.lon, sizeM: 400, seed: 1, generated: "x", name: p.name });
  const pl = level.plots ?? [];
  console.log(p.name, "plots", pl.length, "with street", pl.filter((x) => x.front).length, "gardens", level.areas.filter((a) => a.kind === "garden").length,
    "drives", level.areas.filter((a) => a.kind === "driveway").length, "props", level.props.length, "trees", level.trees.length, "profile", level.profile?.kind, "ms", Math.round(performance.now() - t), "aliens", stats.counts.aliens);
}
