// Run mapgen on fixture files and print timings/counts. Usage: npx tsx scripts/gen-fixture.ts [file…]
import { readdirSync, readFileSync } from "node:fs";
import { generateLevel } from "../src/mapgen/generate";
import { findPath } from "../src/mapgen/pathfind";

const files = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync("fixtures").filter((f) => f.endsWith(".json")).map((f) => `fixtures/${f}`);
for (const f of files) {
  const raw = JSON.parse(readFileSync(f, "utf8"));
  try {
    const { level, grid, stats } = generateLevel(raw, { lat: raw.meta.lat, lon: raw.meta.lon, sizeM: 400, seed: 1 });
    const s = level.spawns;
    const reach = [s.objective, s.extraction, ...s.aliens].every((p) => findPath(grid, s.player, p));
    console.log(f, JSON.stringify(stats.counts), JSON.stringify(stats.timingsMs), "reachable:", reach, "json KB:", Math.round(JSON.stringify(level).length / 1024));
  } catch (e) {
    console.log(f, "FAIL", (e as Error).message);
  }
}
