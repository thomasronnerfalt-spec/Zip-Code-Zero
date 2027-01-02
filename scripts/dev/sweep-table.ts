// Per-profile win rates for every point of the sweeps in a folder: npx tsx scripts/dev/sweep-table.ts playtest-report/<dir>
import { readFileSync, readdirSync } from "node:fs";
import type { SweepResult } from "../lib/report";
const dir = process.argv[2] ?? "playtest-report";
const P = ["novice", "aggressive", "stealth", "tactical"];
for (const f of readdirSync(dir).filter((f) => /^sweep-.*\.json$/.test(f))) {
  const w = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as SweepResult;
  console.log(`== ${w.params.join(", ")} (base ${w.base.join(" / ")})   nov / agg / ste / tac   min`);
  for (const pt of w.points) {
    const wr = P.map((p) => { const rs = pt.rows.filter((r) => r.profile === p); return `${Math.round(100 * rs.filter((r) => r.success).length / Math.max(1, rs.length))}%`.padStart(4); });
    const t = pt.rows.map((r) => r.timeSeconds / 60).sort((a, b) => a - b);
    console.log(`  ${pt.actual.join(" / ").padEnd(14)} ${wr.join("  ")}   ${t[t.length >> 1]!.toFixed(1)}`);
  }
}
