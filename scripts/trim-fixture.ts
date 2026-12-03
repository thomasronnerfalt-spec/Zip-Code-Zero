// Shrink a fixture in place by clipping big multipolygons to the play area. Usage: npx tsx scripts/trim-fixture.ts <file…>
import { readFileSync, writeFileSync } from "node:fs";
import { trimOsm } from "../src/mapgen/trim";
for (const f of process.argv.slice(2)) {
  const raw = JSON.parse(readFileSync(f, "utf8"));
  const before = JSON.stringify(raw).length;
  const out = JSON.stringify(trimOsm(raw, raw.meta.lat, raw.meta.lon, raw.meta.sizeM ?? 400));
  writeFileSync(f, out);
  console.log(f, Math.round(before / 1024), "KB ->", Math.round(out.length / 1024), "KB");
}
