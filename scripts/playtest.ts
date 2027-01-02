// Playtest bot runner (design update §6e) – plays missions headless with bot profiles and reports balance.
//
//   npm run playtest -- --levels fixtures --runs 20 --profiles all --missions all
//   npm run playtest -- --levels fixtures,random:20 --bbox 17.85,59.25,18.20,59.40 --rand-seed 42
//   npm run playtest:sweep -- --param stealth.detectRate --range 0.6:1.4:0.1 [--levels fixtures --runs 5]
//
// Options: --runs N (level seeds 1..N per place)  --profiles stealth,novice|all  --missions beacon,rescue|all
//          --threads N (default: cores − 1)  --out playtest-report  --max-minutes 15  --set path=value (repeatable)
//          --difficulty easy|normal|hard (default normal)
//          --cache .cache  --replays 24 (replays worth watching to save)  --rel (sweep values multiply the base value)
// Writes <out>/results.csv, summary.json, index.html, replays/*.json (and sweep-<param>.json/.html for sweeps).
// Every run is deterministic (level seed + mission + profile), so any run can be replayed exactly.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { DIFFICULTIES, isDifficulty, type Difficulty } from "../src/game/difficulty";
import { MISSION_TYPES, type MissionType } from "../src/game/missions";
import { tuning } from "../src/game/tuning";
import { generateLevel } from "../src/mapgen/generate";
import { roundCoord } from "../src/mapgen/net/overpass";
import type { Level } from "../src/mapgen/types";
import { BOT_PROFILES, type BotProfile } from "../src/sim/bot";
import { runBot, type RunMetrics } from "../src/sim/playtest";
import { makeReplay, type LevelRef } from "../src/sim/replay";
import { fixturePlaces, loadOsm, randomPlaces, type PlaceRef } from "./lib/places";
import { renderReport, renderSweep, type Row, type SweepResult } from "./lib/report";

interface Job { place: PlaceRef; seed: number; missions: MissionType[]; profiles: BotProfile[]; maxMinutes: number; difficulty: Difficulty }

/** Set tuning values by dotted path (sweeps / --set). Never written back to tuning.ts. */
function applyOverrides(o: Record<string, number>) {
  for (const [path, v] of Object.entries(o)) {
    const keys = path.split(".");
    let t: Record<string, unknown> = tuning as unknown as Record<string, unknown>;
    for (const k of keys.slice(0, -1)) {
      if (typeof t[k] !== "object" || t[k] === null) throw new Error(`unknown tuning path ${path}`);
      t = t[k] as Record<string, unknown>;
    }
    const last = keys[keys.length - 1]!;
    if (typeof t[last] !== "number") throw new Error(`tuning ${path} is not a number`);
    t[last] = v;
  }
}
const getTuning = (path: string) => path.split(".").reduce<unknown>((t, k) => (t as Record<string, unknown>)?.[k], tuning) as number;

const genLevel = (data: Awaited<ReturnType<typeof loadOsm>>, p: PlaceRef, seed: number) =>
  generateLevel(data, { lat: roundCoord(p.lat), lon: roundCoord(p.lon), sizeM: 400, seed, name: p.name, generated: "playtest" });

const levelRef = (p: PlaceRef, seed: number): LevelRef => p.fixture ? { fixture: p.fixture, seed } : { lat: roundCoord(p.lat), lon: roundCoord(p.lon), sizeM: 400, name: p.name, seed };

// ------------------------------------------------------------ worker
if (!isMainThread) {
  applyOverrides((workerData as { overrides: Record<string, number> }).overrides);
  const osm = new Map<string, Awaited<ReturnType<typeof loadOsm>>>();
  parentPort!.on("message", async (job: Job) => {
    const rows: Row[] = [];
    try {
      if (!osm.has(job.place.name)) osm.set(job.place.name, await loadOsm(job.place));
      let gen: ReturnType<typeof genLevel>;
      try { gen = genLevel(osm.get(job.place.name)!, job.place, job.seed); }
      catch (e) { rows.push(errorRow(job, `generation: ${(e as Error).message}`)); parentPort!.postMessage(rows); return; }
      for (const mission of job.missions) for (const profile of job.profiles) {
        // a fresh level per run (the session mutates nothing in it, but the grid is cheap to trust this way)
        const { level, grid } = mission === job.missions[0] && profile === job.profiles[0] ? gen : genLevel(osm.get(job.place.name)!, job.place, job.seed);
        const { metrics } = runBot({ level, grid, mission, profile, maxMinutes: job.maxMinutes, difficulty: job.difficulty });
        rows.push(toRow(job, level, mission, profile, metrics));
      }
    } catch (e) {
      rows.push(errorRow(job, (e as Error).message.slice(0, 160)));
    }
    parentPort!.postMessage(rows);
  });
}

function toRow(job: Job, level: Level, mission: MissionType, profile: BotProfile, m: RunMetrics): Row {
  const { usage, deaths, ...rest } = m;
  return {
    place: job.place.name, fixture: !!job.place.fixture, lat: job.place.lat, lon: job.place.lon, seed: job.seed, mission, profile,
    terrain: level.profile?.kind ?? "", aliens: level.spawns.aliens.length, ...rest,
    takedowns: usage.takedowns, distractions: usage.distractions, charges: usage.charges, orders: usage.orders, waits: usage.waits, deaths,
  };
}
function errorRow(job: Job, error: string): Row {
  return { place: job.place.name, fixture: !!job.place.fixture, lat: job.place.lat, lon: job.place.lon, seed: job.seed, mission: "beacon", profile: "novice", error } as Row;
}

// ------------------------------------------------------------ main
async function runAll(jobs: Job[], threads: number, overrides: Record<string, number>, label: string): Promise<Row[]> {
  const rows: Row[] = [];
  let next = 0, done = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: Math.min(threads, jobs.length) }, () => new Promise<void>((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { execArgv: ["--import", "tsx"], workerData: { overrides } });
    const feed = () => {
      if (next >= jobs.length) { void w.terminate(); resolve(); return; }
      w.postMessage(jobs[next++]);
    };
    w.on("message", (r: Row[]) => {
      rows.push(...r);
      done++;
      if (done % 10 === 0 || done === jobs.length) {
        const s = (Date.now() - t0) / 1000;
        process.stdout.write(`\r${label} ${done}/${jobs.length} levels · ${rows.length} runs · ${s.toFixed(0)} s · eta ${((s / done) * (jobs.length - done)).toFixed(0)} s   `);
      }
      feed();
    });
    w.on("error", reject);
    feed();
  })));
  process.stdout.write("\n");
  return rows;
}

const csvCell = (v: unknown) => { const s = v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

if (isMainThread) {
  const argv = process.argv.slice(2);
  const arg = (k: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined; };
  const args = (k: string) => argv.flatMap((a, i) => (a === `--${k}` && argv[i + 1] ? [argv[i + 1]!] : []));
  const flag = (k: string) => argv.includes(`--${k}`);
  const out = arg("out") ?? "playtest-report";
  const runs = Number(arg("runs") ?? 20);
  const threads = Number(arg("threads") ?? Math.max(1, cpus().length - 1));
  const maxMinutes = Number(arg("max-minutes") ?? tuning.playtest.maxMissionMinutes);
  const difficulty = arg("difficulty") ?? "normal";
  if (!isDifficulty(difficulty)) throw new Error(`--difficulty must be one of ${DIFFICULTIES.join(", ")}`);
  const list = <T extends string>(v: string | undefined, all: readonly T[]) => (!v || v === "all" ? [...all] : (v.split(",") as T[]).filter((x) => all.includes(x)));
  const profiles = list(arg("profiles"), BOT_PROFILES);
  const missions = list(arg("missions"), MISSION_TYPES);
  const overrides: Record<string, number> = {};
  for (const s of args("set")) { const [k, v] = s.split("="); if (k && v !== undefined) overrides[k] = Number(v); }

  const places: PlaceRef[] = [];
  for (const part of (arg("levels") ?? "fixtures").split(",")) {
    if (part === "fixtures") places.push(...fixturePlaces());
    else if (part.startsWith("random:")) {
      const box = (arg("bbox") ?? "17.85,59.25,18.20,59.40").split(",").map(Number) as [number, number, number, number];
      places.push(...randomPlaces(Number(part.slice(7)), box, Number(arg("rand-seed") ?? 42)));
    }
  }
  const only = arg("only")?.split(",");
  if (only) places.splice(0, places.length, ...places.filter((p) => only.includes(p.name)));
  // fetch missing places up front (politely, in this thread) so workers only read the cache
  for (const p of places) if (!p.fixture) { try { await loadOsm(p); } catch (e) { console.warn(`${p.name}: ${(e as Error).message.slice(0, 100)}`); } }

  const jobsFor = (n: number) => places.flatMap((place) => Array.from({ length: n }, (_, i) => ({ place, seed: i + 1, missions, profiles, maxMinutes, difficulty })));
  mkdirSync(out, { recursive: true });

  if (arg("param")) {
    // ---- tuning sweep ----
    const params = arg("param")!.split(",");
    const [a, b, step] = (arg("range") ?? "0.6:1.4:0.2").split(":").map(Number) as [number, number, number];
    const rel = flag("rel");
    const result: SweepResult = { params, rel, base: params.map(getTuning), points: [], runsPerLevel: runs, levels: places.map((p) => p.name), profiles, missions };
    for (let v = a; v <= b + 1e-9; v += step) {
      const val = Math.round(v * 1000) / 1000;
      const o = { ...overrides };
      params.forEach((p, i) => { o[p] = rel ? Math.round(result.base[i]! * val * 1000) / 1000 : val; });
      const rows = await runAll(jobsFor(runs), threads, o, `${params.join("+")}=${val}`);
      result.points.push({ value: val, actual: params.map((p) => o[p]!), rows: rows.filter((r) => !r.error).map((r) => ({ profile: r.profile, mission: r.mission, success: r.success!, timeSeconds: r.timeSeconds!, alerts: r.alerts!, lost: r.lost! })) });
    }
    const name = `sweep-${params.join("+")}`;
    writeFileSync(join(out, `${name}.json`), JSON.stringify(result));
    writeFileSync(join(out, `${name}.html`), renderSweep(result));
    console.log(`→ ${join(out, name + ".html")}`);
  } else {
    // ---- full run ----
    const t0 = Date.now();
    const rows = await runAll(jobsFor(runs), threads, overrides, "playtest");
    rows.sort((x, y) => x.place.localeCompare(y.place) || x.seed - y.seed || x.mission.localeCompare(y.mission) || x.profile.localeCompare(y.profile));
    const cols = Object.keys(rows.find((r) => !r.error) ?? rows[0] ?? {}).concat("error").filter((c, i, s) => s.indexOf(c) === i);
    writeFileSync(join(out, "results.csv"), [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell((r as unknown as Record<string, unknown>)[c])).join(","))].join("\n") + "\n");

    // maps for the death heatmaps (seed 1 of each place)
    const maps: Record<string, { buildings: [number, number][][]; water: [number, number][][]; size: number }> = {};
    for (const p of places) {
      try {
        const { level } = genLevel(await loadOsm(p), p, 1);
        maps[p.name] = {
          size: level.meta.sizeM,
          buildings: level.buildings.map((b) => b.polygon.map(([x, z]) => [Math.round(x), Math.round(z)] as [number, number])),
          water: level.areas.filter((a) => a.kind === "water").map((a) => a.polygon.map(([x, z]) => [Math.round(x), Math.round(z)] as [number, number])),
        };
      } catch { /* generation failed – shown as a broken level */ }
    }

    // replays worth watching: re-run the chosen runs (deterministic) and save their command logs
    const picks = pickReplays(rows, Number(arg("replays") ?? 24));
    mkdirSync(join(out, "replays"), { recursive: true });
    for (const f of readdirSync(join(out, "replays"))) if (f.endsWith(".json")) writeFileSync(join(out, "replays", f), ""); // stale files emptied
    applyOverrides(overrides);
    for (const pk of picks) {
      const p = places.find((x) => x.name === pk.row.place)!;
      const { level, grid } = genLevel(await loadOsm(p), p, pk.row.seed);
      const { sim, metrics } = runBot({ level, grid, mission: pk.row.mission, profile: pk.row.profile, maxMinutes, difficulty });
      const rep = makeReplay(sim, levelRef(p, pk.row.seed), { profile: pk.row.profile, result: { success: metrics.success, timeSeconds: metrics.timeSeconds, reason: metrics.reason } });
      pk.file = `replays/${pk.id}.json`;
      writeFileSync(join(out, pk.file), JSON.stringify(rep));
    }
    const meta = {
      generated: new Date().toISOString(), seconds: Math.round((Date.now() - t0) / 1000), runsPerLevel: runs, threads, maxMinutes, difficulty, overrides,
      places: places.map((p) => ({ name: p.name, fixture: !!p.fixture, lat: p.lat, lon: p.lon })), profiles, missions,
      targets: tuning.playtest,
    };
    const sweeps = readdirSync(out).filter((f) => /^sweep-.*\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(out, f), "utf8")) as SweepResult);
    const { html, summary } = renderReport(rows, meta, maps, picks.map((p) => ({ ...p.row, why: p.why, file: p.file!, id: p.id })), sweeps);
    writeFileSync(join(out, "index.html"), html.replaceAll("REPORT_DIR", out.replace(/\\/g, "/").split("/").filter(Boolean).pop()!));
    writeFileSync(join(out, "summary.json"), JSON.stringify({ meta, summary }, null, 1));
    console.log(`${rows.length} runs in ${meta.seconds} s → ${join(out, "index.html")}`);
  }
}

/** Failed and extreme runs worth watching: a fail per profile×mission, the slowest wins, the bloodiest wins, timeouts. */
function pickReplays(rows: Row[], max: number) {
  const ok = rows.filter((r) => !r.error);
  const picks: { row: Row; why: string; id: string; file?: string }[] = [];
  const add = (row: Row | undefined, why: string) => {
    if (!row || picks.length >= max || picks.some((p) => p.row === row)) return;
    picks.push({ row, why, id: `${row.place.replace(/\W+/g, "-")}-s${row.seed}-${row.mission}-${row.profile}` });
  };
  // timeouts first (possible stuck bots or unwinnable layouts), then fails of the "good" profiles, then extremes
  for (const r of ok.filter((r) => r.reason === "timeout").slice(0, 4)) add(r, "timeout – stuck or unwinnable?");
  for (const p of ["tactical", "stealth", "aggressive", "novice"] as BotProfile[]) {
    for (const m of MISSION_TYPES) add(ok.find((r) => r.profile === p && r.mission === m && !r.success && r.reason !== "timeout"), `${p} lost a ${m} mission`);
  }
  const wins = ok.filter((r) => r.success);
  add([...wins].sort((a, b) => b.timeSeconds! - a.timeSeconds!)[0], "slowest win");
  add([...wins].sort((a, b) => a.timeSeconds! - b.timeSeconds!)[0], "fastest win");
  add([...wins].sort((a, b) => b.lost! - a.lost! || b.dmgDrone! + b.dmgBrute! - a.dmgDrone! - a.dmgBrute!)[0], "closest call (most damage in a win)");
  add([...ok].filter((r) => r.profile === "stealth" && r.success).sort((a, b) => a.alerts! - b.alerts!)[0], "cleanest stealth run");
  return picks;
}
