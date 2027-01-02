// Quick win-rate table from a playtest results.csv: npx tsx scripts/dev/pt-summary.ts playtest-report/<dir>
import { readFileSync } from "node:fs";
const dir = process.argv[2] ?? "playtest-report";
const L = readFileSync(`${dir}/results.csv`, "utf8").trim().split("\n");
const h = L[0]!.split(",");
const split = (l: string) => { const out: string[] = []; let cur = "", q = false; for (let i = 0; i < l.length; i++) { const ch = l[i]!; if (q) { if (ch === "\"" && l[i + 1] === "\"") { cur += ch; i++; } else if (ch === "\"") q = false; else cur += ch; } else if (ch === "\"") q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out; };
const all = L.slice(1).map((l) => Object.fromEntries(split(l).map((c, i) => [h[i], c])));
const rows = all.filter((r) => !r.error);
if (all.length > rows.length) console.log("errors:", all.length - rows.length);
const med = (a: number[]) => { a = a.filter((x) => !isNaN(x)).sort((x, y) => x - y); return a[Math.floor(a.length / 2)] ?? NaN; };
const stat = (rs: typeof rows) => {
  const n = rs.length, w = rs.filter((r) => r.success === "true").length;
  const reasons: Record<string, number> = {};
  for (const r of rs) if (r.success !== "true") reasons[r.reason!] = (reasons[r.reason!] ?? 0) + 1;
  return `n=${String(n).padStart(4)} win ${String(Math.round(100 * w / n)).padStart(3)}%  min ${(med(rs.map((r) => +r.timeSeconds!)) / 60).toFixed(1)}  lost ${(rs.reduce((a, r) => a + +r.lost!, 0) / n).toFixed(2)}  dmg ${Math.round(med(rs.map((r) => +r.dmgDrone! + +r.dmgBrute! + +r.dmgExplosion!)))}  fails ${JSON.stringify(reasons)}`;
};
for (const key of ["profile", "mission", "terrain"]) {
  console.log(`== ${key}`);
  const g: Record<string, typeof rows> = {};
  for (const r of rows) (g[r[key]!] ??= []).push(r);
  for (const [k, rs] of Object.entries(g)) console.log(k.padEnd(12), stat(rs));
}
console.log("== all".padEnd(13), stat(rows));
