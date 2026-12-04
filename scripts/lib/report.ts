// Static HTML report for the playtest bot (no libraries; inline SVG charts with hover titles).
import { tuning } from "../../src/game/tuning";
import type { MissionType } from "../../src/game/missions";
import type { BotProfile } from "../../src/sim/bot";
import type { RunMetrics } from "../../src/sim/playtest";

export type Row = Partial<Omit<RunMetrics, "usage">> & {
  place: string; fixture: boolean; lat: number; lon: number; seed: number; mission: MissionType; profile: BotProfile;
  terrain?: string; aliens?: number; takedowns?: number; distractions?: number; charges?: number; orders?: number; waits?: number;
  deaths?: RunMetrics["deaths"]; error?: string;
};

export interface SweepResult {
  params: string[]; rel: boolean; base: number[]; runsPerLevel: number; levels: string[]; profiles: BotProfile[]; missions: MissionType[];
  points: { value: number; actual: number[]; rows: { profile: BotProfile; mission: MissionType; success: boolean; timeSeconds: number; alerts: number; lost: number }[] }[];
}

const PROFILES: BotProfile[] = ["novice", "aggressive", "stealth", "tactical"];
const COLOR: Record<BotProfile, [string, string]> = { novice: ["#257de0", "#338ced"], aggressive: ["#f47230", "#e76624"], stealth: ["#00b894", "#00a888"], tactical: ["#f2a600", "#d28e05"] };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (v: number) => `${Math.round(v * 100)} %`;
const median = (a: number[]) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2; };
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const winRate = (rs: { success?: boolean }[]) => (rs.length ? rs.filter((r) => r.success).length / rs.length : NaN);
const badge = (ok: boolean) => ok ? `<span class="pass">✔ pass</span>` : `<span class="fail">✖ fail</span>`;

const STYLE = `
.viz-root{color-scheme:light;--surface-1:#ffffff;--surface-2:#f6f5f1;--text-primary:#191919;--text-secondary:#666666;--grid:#e4e2dc;--band:#e9f3ea;
--novice:${COLOR.novice[0]};--aggressive:${COLOR.aggressive[0]};--stealth:${COLOR.stealth[0]};--tactical:${COLOR.tactical[0]};--good:#0a7d2a;--bad:#c62828}
@media (prefers-color-scheme:dark){:root:where(:not([data-theme="light"])) .viz-root{color-scheme:dark;--surface-1:#191919;--surface-2:#222;--text-primary:#efefef;--text-secondary:#9c9c9c;--grid:#333;--band:#1f3324;
--novice:${COLOR.novice[1]};--aggressive:${COLOR.aggressive[1]};--stealth:${COLOR.stealth[1]};--tactical:${COLOR.tactical[1]};--good:#4cc46a;--bad:#ef6b6b}}
body{margin:0;font:14px/1.45 system-ui,sans-serif}
.viz-root{background:var(--surface-1);color:var(--text-primary);padding:24px 32px;min-height:100vh}
h1{margin:0 0 4px}h2{margin:32px 0 8px;border-bottom:1px solid var(--grid);padding-bottom:4px}
.muted{color:var(--text-secondary)}
table{border-collapse:collapse;margin:8px 0}td,th{padding:4px 10px;border-bottom:1px solid var(--grid);text-align:right}th{font-weight:600}td:first-child,th:first-child{text-align:left}
.pass{color:var(--good);font-weight:600}.fail{color:var(--bad);font-weight:600}
.grid{display:flex;flex-wrap:wrap;gap:16px}.card{background:var(--surface-2);border-radius:10px;padding:12px}
svg text{fill:var(--text-secondary);font-size:11px}svg .lbl{fill:var(--text-primary)}
.legend span{display:inline-flex;align-items:center;gap:6px;margin-right:14px}.legend i{width:12px;height:12px;border-radius:3px;display:inline-block}
a{color:inherit}
`;

const legend = () => `<div class="legend">${PROFILES.map((p) => `<span><i style="background:var(--${p})"></i>${p}</span>`).join("")}</div>`;

/** Horizontal bars per profile with the target band shaded. */
function winBars(rates: Record<string, number>, targets: Record<string, readonly number[]>) {
  const W = 520, rowH = 30, x0 = 90, w = W - x0 - 60;
  const rows = PROFILES.map((p, i) => {
    const y = 10 + i * rowH, r = rates[p] ?? 0, t = targets[p]!;
    return `<rect x="${x0 + t[0]! * w}" y="${y - 3}" width="${(t[1]! - t[0]!) * w}" height="${rowH - 4}" fill="var(--band)"><title>target ${pct(t[0]!)}–${pct(t[1]!)}</title></rect>
<text x="${x0 - 8}" y="${y + 13}" text-anchor="end" class="lbl">${p}</text>
<rect x="${x0}" y="${y + 3}" width="${Math.max(2, r * w)}" height="14" rx="4" fill="var(--${p})"><title>${p}: ${pct(r)} wins (target ${pct(t[0]!)}–${pct(t[1]!)})</title></rect>
<text x="${x0 + r * w + 6}" y="${y + 14}" class="lbl">${pct(r)}</text>`;
  }).join("");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((v) => `<line x1="${x0 + v * w}" x2="${x0 + v * w}" y1="4" y2="${10 + PROFILES.length * rowH}" stroke="var(--grid)"/><text x="${x0 + v * w}" y="${22 + PROFILES.length * rowH}" text-anchor="middle">${pct(v)}</text>`).join("");
  return `<svg width="${W}" height="${30 + PROFILES.length * rowH}" role="img" aria-label="Win rate per profile">${ticks}${rows}</svg>`;
}

/** Small histogram of mission minutes for one profile. */
function histogram(mins: number[], p: BotProfile, maxMin: number) {
  const W = 220, H = 90, bins = 15, bw = (W - 20) / bins, counts = new Array(bins).fill(0) as number[];
  for (const m of mins) counts[Math.min(bins - 1, Math.floor((m / maxMin) * bins))]!++;
  const top = Math.max(1, ...counts);
  const [lo, hi] = tuning.playtest.medianMinutes;
  const bars = counts.map((c, i) => `<rect x="${10 + i * bw + 1}" y="${H - 18 - (c / top) * (H - 30)}" width="${bw - 2}" height="${(c / top) * (H - 30)}" rx="2" fill="var(--${p})"><title>${(i * maxMin / bins).toFixed(1)}–${((i + 1) * maxMin / bins).toFixed(1)} min: ${c} runs</title></rect>`).join("");
  const band = `<rect x="${10 + (lo / maxMin) * (W - 20)}" y="4" width="${((hi - lo) / maxMin) * (W - 20)}" height="${H - 22}" fill="var(--band)"><title>target median ${lo}–${hi} min</title></rect>`;
  return `<svg width="${W}" height="${H}" role="img" aria-label="${p} mission time distribution">${band}${bars}<line x1="10" x2="${W - 10}" y1="${H - 18}" y2="${H - 18}" stroke="var(--grid)"/><text x="10" y="${H - 4}">0</text><text x="${W - 10}" y="${H - 4}" text-anchor="end">${maxMin} min</text></svg>`;
}

function heatmap(map: { buildings: [number, number][][]; water: [number, number][][]; size: number }, deaths: { x: number; z: number; id: string; profile: string }[], title: string) {
  const S = 230, k = S / map.size, h = map.size / 2;
  const poly = (r: [number, number][]) => r.map(([x, z]) => `${((x + h) * k).toFixed(1)},${((z + h) * k).toFixed(1)}`).join(" ");
  return `<div class="card"><b>${esc(title)}</b> <span class="muted">${deaths.length} deaths</span><br><svg width="${S}" height="${S}" style="background:var(--surface-1);border-radius:6px" role="img" aria-label="Deaths on ${esc(title)}">
${map.water.map((r) => `<polygon points="${poly(r)}" fill="#7fc1d9" opacity=".5"/>`).join("")}
${map.buildings.map((r) => `<polygon points="${poly(r)}" fill="var(--grid)"/>`).join("")}
${deaths.map((d) => `<circle cx="${((d.x + h) * k).toFixed(1)}" cy="${((d.z + h) * k).toFixed(1)}" r="4" fill="var(--${d.profile})" fill-opacity=".55" stroke="var(--surface-1)" stroke-width="1"><title>${d.id} (${d.profile})</title></circle>`).join("")}
</svg></div>`;
}

export interface Summary {
  winRate: Record<string, number>;
  winPass: Record<string, boolean>;
  medianMinutes: number;
  medianPass: boolean;
  alertsStealth: number;
  alertsAggressive: number;
  stealthPass: boolean;
  byMission: Record<string, Record<string, number>>;
  outliers: { place: string; issue: string; detail: string }[];
  runs: number;
  errors: number;
  timeouts: number;
}

export function summarize(rows: Row[]): Summary {
  const ok = rows.filter((r) => !r.error);
  const T = tuning.playtest;
  const wr: Record<string, number> = {}, pass: Record<string, boolean> = {};
  for (const p of PROFILES) { const rs = ok.filter((r) => r.profile === p); wr[p] = winRate(rs); const t = T.winRate[p]; pass[p] = wr[p]! >= t[0] && wr[p]! <= t[1]; }
  const med = median(ok.map((r) => r.timeSeconds! / 60));
  const aS = mean(ok.filter((r) => r.profile === "stealth").map((r) => r.alerts!)), aA = mean(ok.filter((r) => r.profile === "aggressive").map((r) => r.alerts!));
  const byMission: Summary["byMission"] = {};
  for (const m of new Set(ok.map((r) => r.mission))) { byMission[m] = {}; for (const p of PROFILES) byMission[m]![p] = winRate(ok.filter((r) => r.mission === m && r.profile === p)); }
  const outliers: Summary["outliers"] = [];
  for (const place of new Set(rows.map((r) => r.place))) {
    const rs = ok.filter((r) => r.place === place), errs = rows.filter((r) => r.place === place && r.error);
    if (errs.length) outliers.push({ place, issue: "spawn/generation problem", detail: `${errs.length} level seeds failed: ${esc(errs[0]!.error!)}` });
    if (!rs.length) continue;
    const w = winRate(rs), nov = winRate(rs.filter((r) => r.profile === "novice")), tac = winRate(rs.filter((r) => r.profile === "tactical"));
    const to = rs.filter((r) => r.reason === "timeout").length / rs.length;
    if (w === 0) outliers.push({ place, issue: "unwinnable", detail: "no bot won a single run" });
    else if (tac < 0.5) outliers.push({ place, issue: "too hard", detail: `tactical wins ${pct(tac)}, all ${pct(w)}` });
    if (nov >= 0.95) outliers.push({ place, issue: "too easy", detail: `even novice wins ${pct(nov)}` });
    if (to > 0.1) outliers.push({ place, issue: "timeouts", detail: `${pct(to)} of runs hit the ${T.maxMissionMinutes} min cap (stuck bots / unreachable objective?)` });
  }
  return {
    winRate: wr, winPass: pass, medianMinutes: med, medianPass: med >= T.medianMinutes[0] && med <= T.medianMinutes[1],
    alertsStealth: aS, alertsAggressive: aA, stealthPass: aS <= aA * T.stealthAlertsVsAggressive, byMission, outliers,
    runs: ok.length, errors: rows.length - ok.length, timeouts: ok.filter((r) => r.reason === "timeout").length,
  };
}

export function renderReport(
  rows: Row[], meta: { generated: string; seconds: number; runsPerLevel: number; maxMinutes: number; overrides: Record<string, number>; places: { name: string; fixture: boolean }[] },
  maps: Record<string, { buildings: [number, number][][]; water: [number, number][][]; size: number }>,
  replays: (Row & { why: string; file: string; id: string })[], sweeps: SweepResult[],
): { html: string; summary: Summary } {
  const s = summarize(rows);
  const ok = rows.filter((r) => !r.error);
  const T = tuning.playtest;
  const byP = (p: BotProfile) => ok.filter((r) => r.profile === p);
  const statRow = (label: string, f: (rs: Row[]) => string) => `<tr><td>${label}</td>${PROFILES.map((p) => `<td>${f(byP(p))}</td>`).join("")}</tr>`;
  const num = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : "–");
  const missions = Object.keys(s.byMission);
  const deathsBy = new Map<string, { x: number; z: number; id: string; profile: string }[]>();
  for (const r of ok) for (const d of r.deaths ?? []) { if (!deathsBy.has(r.place)) deathsBy.set(r.place, []); deathsBy.get(r.place)!.push({ ...d, profile: r.profile }); }
  const folder = "REPORT_DIR";
  const failPhase = (rs: Row[]) => { const f = rs.filter((r) => !r.success); return f.length ? `${pct(f.filter((r) => r.phaseAtEnd === "objective").length / f.length)} / ${pct(f.filter((r) => r.phaseAtEnd === "extract").length / f.length)}` : "–"; };

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Playtest report – Not on my street</title><meta name="viewport" content="width=device-width"><style>${STYLE}</style></head>
<body><div class="viz-root">
<h1>Playtest report</h1>
<p class="muted">${esc(meta.generated)} · ${s.runs} runs (${meta.places.length} levels × ${meta.runsPerLevel} level seeds × ${missions.length} missions × ${PROFILES.length} bot profiles) in ${Math.round(meta.seconds / 60)} min · cap ${meta.maxMinutes} min game time${Object.keys(meta.overrides).length ? ` · overrides ${esc(JSON.stringify(meta.overrides))}` : ""}${s.errors ? ` · ${s.errors} level seeds failed to generate` : ""}</p>

<h2>Balance targets</h2>
<table><tr><th>Target</th><th>Value</th><th>Goal</th><th></th></tr>
${PROFILES.map((p) => `<tr><td>${p} win rate</td><td>${pct(s.winRate[p]!)}</td><td>${pct(T.winRate[p][0])}–${pct(T.winRate[p][1])}</td><td>${badge(s.winPass[p]!)}</td></tr>`).join("")}
<tr><td>median mission time</td><td>${num(s.medianMinutes)} min</td><td>${T.medianMinutes[0]}–${T.medianMinutes[1]} min</td><td>${badge(s.medianPass)}</td></tr>
<tr><td>stealth quieter than aggressive (alerts per run)</td><td>${num(s.alertsStealth)} vs ${num(s.alertsAggressive)}</td><td>≤ ${pct(T.stealthAlertsVsAggressive)} of aggressive</td><td>${badge(s.stealthPass)}</td></tr>
</table>
<div class="grid"><div class="card"><b>Win rate per profile</b> <span class="muted">(shaded = target)</span>${winBars(s.winRate, T.winRate)}</div>
<div class="card"><b>Mission time (minutes of game time)</b> <span class="muted">(shaded = target median)</span>${legend()}<div class="grid">${PROFILES.map((p) => `<div>${p}<br>${histogram(byP(p).map((r) => r.timeSeconds! / 60), p, meta.maxMinutes)}</div>`).join("")}</div></div></div>

<h2>Win rate by mission</h2>
<table><tr><th>Mission</th>${PROFILES.map((p) => `<th>${p}</th>`).join("")}</tr>
${missions.map((m) => `<tr><td>${m}</td>${PROFILES.map((p) => `<td>${pct(s.byMission[m]![p]!)}</td>`).join("")}</tr>`).join("")}</table>

<h2>Per profile</h2>
<table><tr><th></th>${PROFILES.map((p) => `<th>${p}</th>`).join("")}</tr>
${statRow("median minutes", (rs) => num(median(rs.map((r) => r.timeSeconds! / 60))))}
${statRow("squad members lost / run", (rs) => num(mean(rs.map((r) => r.lost!)), 2))}
${statRow("times detected / run", (rs) => num(mean(rs.map((r) => r.detections!))))}
${statRow("aliens alerted / run", (rs) => num(mean(rs.map((r) => r.alerts!))))}
${statRow("shots fired / run", (rs) => num(mean(rs.map((r) => r.shotsFired!)), 0))}
${statRow("hit rate", (rs) => pct(rs.reduce((a, r) => a + r.shotsHit!, 0) / Math.max(1, rs.reduce((a, r) => a + r.shotsFired!, 0))))}
${statRow("kills drone / brute", (rs) => `${num(mean(rs.map((r) => r.killsDrone!)))} / ${num(mean(rs.map((r) => r.killsBrute!)))}`)}
${statRow("damage taken: drone / brute / explosion", (rs) => `${num(mean(rs.map((r) => r.dmgDrone!)), 0)} / ${num(mean(rs.map((r) => r.dmgBrute!)), 0)} / ${num(mean(rs.map((r) => r.dmgExplosion!)), 0)}`)}
${statRow("empty magazines / run", (rs) => num(mean(rs.map((r) => r.emptyMags!))))}
${statRow("takedowns · distractions · charges / run", (rs) => `${num(mean(rs.map((r) => r.takedowns!)))} · ${num(mean(rs.map((r) => r.distractions!)))} · ${num(mean(rs.map((r) => r.charges!)))}`)}
${statRow("fails: in objective / extract phase", failPhase)}
${statRow("timeouts", (rs) => String(rs.filter((r) => r.reason === "timeout").length))}
${statRow("steal: stealth bonus", (rs) => { const st = rs.filter((r) => r.mission === "steal" && r.success); return st.length ? pct(st.filter((r) => r.stealthBonus).length / st.length) : "–"; })}
</table>

<h2>Outlier levels</h2>
${s.outliers.length ? `<table><tr><th>Level</th><th>Issue</th><th>Detail</th></tr>${s.outliers.map((o) => `<tr><td>${esc(o.place)}</td><td>${o.issue}</td><td style="text-align:left">${o.detail}</td></tr>`).join("")}</table>` : `<p>None.</p>`}
<h3>Win rate per level</h3>
<table><tr><th>Level</th><th>terrain</th>${PROFILES.map((p) => `<th>${p}</th>`).join("")}<th>all</th></tr>
${[...new Set(ok.map((r) => r.place))].map((pl) => { const rs = ok.filter((r) => r.place === pl); return `<tr><td>${esc(pl)}</td><td>${rs[0]?.terrain ?? ""}</td>${PROFILES.map((p) => `<td>${pct(winRate(rs.filter((r) => r.profile === p)))}</td>`).join("")}<td>${pct(winRate(rs))}</td></tr>`; }).join("")}</table>

<h2>Where squad members die</h2>
${legend()}
<div class="grid">${[...deathsBy.entries()].sort((a, b) => b[1].length - a[1].length).map(([pl, d]) => maps[pl] ? heatmap(maps[pl]!, d, pl) : "").join("")}</div>

<h2>Replays worth watching</h2>
<p class="muted">Open a link while the game runs from this folder's parent (<code>npm run dev</code>, or the deployed site), or drop the .json file onto the game. In a replay: +/− speed, Space pause, Esc leave.</p>
<table><tr><th>Why</th><th>Level</th><th>Mission</th><th>Bot</th><th>Result</th><th></th></tr>
${replays.map((r) => `<tr><td>${esc(r.why)}</td><td>${esc(r.place)} #${r.seed}</td><td>${r.mission}</td><td>${r.profile}</td><td>${r.success ? "win" : r.reason} · ${num(r.timeSeconds! / 60)} min</td><td><a href="../?replay=${folder}/${r.file}">watch</a> · <a href="${r.file}" download>json</a></td></tr>`).join("")}</table>

${sweeps.length ? `<h2>Tuning sweeps</h2><ul>${sweeps.map((w) => `<li><a href="sweep-${w.params.join("+")}.html">${esc(w.params.join(" + "))}</a> ${w.rel ? "×" : "="} ${w.points.map((p) => p.value).join(", ")}</li>`).join("")}</ul>` : ""}
<p class="muted">Raw data: <a href="results.csv">results.csv</a> · <a href="summary.json">summary.json</a></p>
</div></body></html>`;
  return { html, summary: s };
}

/** Line chart: one line per profile over the sweep values. */
function sweepChart(w: SweepResult, metric: (rs: SweepResult["points"][number]["rows"]) => number, label: string, fmt: (v: number) => string, band?: (p: BotProfile) => readonly number[] | null, maxY?: number) {
  const W = 560, H = 240, x0 = 50, y0 = 20, pw = W - x0 - 90, ph = H - y0 - 40;
  const xs = w.points.map((p) => p.value);
  const lines = PROFILES.filter((p) => w.profiles.includes(p)).map((p) => ({ p, ys: w.points.map((pt) => metric(pt.rows.filter((r) => r.profile === p))) }));
  const top = maxY ?? Math.max(1e-9, ...lines.flatMap((l) => l.ys.filter(Number.isFinite)));
  const X = (v: number) => x0 + ((v - xs[0]!) / Math.max(1e-9, xs[xs.length - 1]! - xs[0]!)) * pw, Y = (v: number) => y0 + ph - (v / top) * ph;
  const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${x0}" x2="${x0 + pw}" y1="${Y(f * top)}" y2="${Y(f * top)}" stroke="var(--grid)"/><text x="${x0 - 6}" y="${Y(f * top) + 4}" text-anchor="end">${fmt(f * top)}</text>`).join("");
  const xt = xs.map((v) => `<text x="${X(v)}" y="${y0 + ph + 16}" text-anchor="middle">${v}</text>`).join("");
  const paths = lines.map(({ p, ys }) => {
    const b = band?.(p);
    const bandRect = b ? `<rect x="${x0}" y="${Y(b[1]!)}" width="${pw}" height="${Y(b[0]!) - Y(b[1]!)}" fill="var(--${p})" opacity=".07"/>` : "";
    const d = ys.map((y, i) => `${i ? "L" : "M"}${X(xs[i]!)},${Y(y)}`).join("");
    const pts = ys.map((y, i) => `<circle cx="${X(xs[i]!)}" cy="${Y(y)}" r="4" fill="var(--${p})" stroke="var(--surface-1)" stroke-width="2"><title>${p} @ ${xs[i]}: ${fmt(y)}</title></circle>`).join("");
    return `${bandRect}<path d="${d}" fill="none" stroke="var(--${p})" stroke-width="2"/>${pts}<text x="${X(xs[xs.length - 1]!) + 8}" y="${Y(ys[ys.length - 1]!) + 4}" class="lbl">${p}</text>`;
  }).join("");
  return `<div class="card"><b>${label}</b>${legend()}<svg width="${W}" height="${H}" role="img" aria-label="${esc(label)}">${grid}${xt}${paths}</svg></div>`;
}

export function renderSweep(w: SweepResult): string {
  const T = tuning.playtest;
  const rowsTable = w.points.map((pt) => `<tr><td>${pt.value}${w.rel ? "×" : ""} (${pt.actual.join(", ")})</td>${PROFILES.map((p) => `<td>${pct(winRate(pt.rows.filter((r) => r.profile === p)))}</td>`).join("")}<td>${median(pt.rows.map((r) => r.timeSeconds / 60)).toFixed(1)}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sweep ${esc(w.params.join("+"))}</title><style>${STYLE}</style></head><body><div class="viz-root">
<h1>Tuning sweep: ${esc(w.params.join(" + "))}</h1>
<p class="muted">Base value ${w.base.join(", ")} · ${w.rel ? "values multiply the base" : "absolute values"} · ${w.levels.length} levels × ${w.runsPerLevel} seeds × ${w.missions.length} missions per point. tuning.ts is never changed by a sweep.</p>
<div class="grid">
${sweepChart(w, winRate, "Win rate (shaded = target band)", pct, (p) => T.winRate[p], 1)}
${sweepChart(w, (rs) => median(rs.map((r) => r.timeSeconds / 60)), "Median mission minutes", (v) => v.toFixed(1))}
${sweepChart(w, (rs) => mean(rs.map((r) => r.alerts)), "Aliens alerted per run", (v) => v.toFixed(1))}
</div>
<table><tr><th>Value</th>${PROFILES.map((p) => `<th>${p}</th>`).join("")}<th>median min</th></tr>${rowsTable}</table>
<p><a href="index.html">← report</a></p></div></body></html>`;
}
