// Reads playtest-report/<dir>/sweep-*.json and prints, per sweep, the value whose results sit closest to the balance
// targets (tuning.playtest), as a markdown table – the "recommended tuning" part of the night report.
// Also links the sweeps into the report's index.html (sweeps run after the main report was written).
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tuning } from "../../src/game/tuning";
import type { SweepResult } from "../lib/report";

const dir = process.argv[2] ?? "playtest-report/night";
const T = tuning.playtest;
const PROFILES = ["novice", "aggressive", "stealth", "tactical"] as const;
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
const outside = (v: number, [lo, hi]: readonly number[]) => (v < lo! ? lo! - v : v > hi! ? v - hi! : 0);
const pct = (v: number) => `${Math.round(v * 100)}%`;

const sweeps = readdirSync(dir).filter((f) => /^sweep-.*\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as SweepResult);
const lines = ["| Parameter(s) | Now | Best tested | Win rate nov / agg / ste / tac | Median min | Miss score now → best |", "|---|---|---|---|---|---|"];
for (const w of sweeps) {
  const scored = w.points.map((pt) => {
    const wr = Object.fromEntries(PROFILES.map((p) => { const rs = pt.rows.filter((r) => r.profile === p); return [p, rs.filter((r) => r.success).length / Math.max(1, rs.length)]; })) as Record<string, number>;
    const med = median(pt.rows.map((r) => r.timeSeconds / 60));
    const miss = PROFILES.reduce((a, p) => a + outside(wr[p]!, T.winRate[p]), 0) + outside(med, T.medianMinutes) / 10;
    return { pt, wr, med, miss };
  });
  const base = scored[0]!, best = [...scored].sort((a, b) => a.miss - b.miss)[0]!;
  lines.push(`| ${w.params.join(", ")} | ${w.base.join(" / ")} | ${best.pt.actual.join(" / ")} (×${best.pt.value}) | ${PROFILES.map((p) => pct(best.wr[p]!)).join(" / ")} | ${best.med.toFixed(1)} | ${base.miss.toFixed(2)} → ${best.miss.toFixed(2)} |`);
}
console.log(lines.join("\n"));

// link sweeps from the main report
const idx = join(dir, "index.html");
try {
  let html = readFileSync(idx, "utf8").replace(/<h2>Tuning sweeps<\/h2><ul>[\s\S]*?<\/ul>/, "");
  const list = `<h2>Tuning sweeps</h2><ul>${sweeps.map((w) => `<li><a href="sweep-${w.params.join("+")}.html">${w.params.join(" + ")}</a> ${w.rel ? "×" : "="} ${w.points.map((p) => p.value).join(", ")}</li>`).join("")}</ul>`;
  html = html.replace(`<p class="muted">Raw data:`, `${list}\n<p class="muted">Raw data:`);
  writeFileSync(idx, html);
} catch { /* no main report yet */ }
