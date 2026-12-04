// Store terrain heights in every fixture (so the game shows hills offline / in tests): npx tsx scripts/add-fixture-elevation.ts
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { reliefFor } from "./lib/elevation";

for (const f of readdirSync("fixtures").filter((x) => x.endsWith(".json"))) {
  const path = `fixtures/${f}`, d = JSON.parse(readFileSync(path, "utf8"));
  const r = await reliefFor(d.meta.lat, d.meta.lon, d.meta.sizeM ?? 400);
  if (!r) { console.log(f, "no data"); continue; }
  d.relief = { stepM: r.stepM, reliefM: r.reliefM, heights: r.heights };
  writeFileSync(path, JSON.stringify(d));
  console.log(f, `relief ${r.reliefM} m`);
}
