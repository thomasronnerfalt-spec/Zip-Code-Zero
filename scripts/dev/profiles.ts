// Dev helper: print the terrain profile and hedge count of every fixture.
import { readFileSync, readdirSync } from "node:fs";
import { generateLevel } from "../../src/mapgen/generate";
for (const f of readdirSync("fixtures").filter((x) => x.endsWith(".json")).sort()) {
  const d = JSON.parse(readFileSync(`fixtures/${f}`, "utf8"));
  const { level } = generateLevel(d, { lat: d.meta.lat, lon: d.meta.lon, sizeM: 400, seed: 1, name: f });
  console.log(f.padEnd(34), JSON.stringify(level.profile), "hedges", level.props.filter((p) => p.kind === "hedge").length, "aliens", level.spawns.aliens.length);
}
