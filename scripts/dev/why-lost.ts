// Why did a run end early? Re-runs one playtest run and prints deaths, damage and nearby aliens at spawn.
import { generateLevel } from "../../src/mapgen/generate";
import { loadOsm, randomPlaces } from "../lib/places";
import { findPath } from "../../src/mapgen/pathfind";
import { runBot } from "../../src/sim/playtest";
const [n, seed, mission, profile] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 13), process.argv[4] ?? "beacon", process.argv[5] ?? "novice"];
const p = randomPlaces(20, [17.85, 59.25, 18.2, 59.4], 42)[n - 1]!;
const { level, grid } = generateLevel(await loadOsm(p), { lat: Math.round(p.lat * 1e4) / 1e4, lon: Math.round(p.lon * 1e4) / 1e4, sizeM: 400, seed, generated: "x", name: p.name });
const sp = level.spawns.player;
const XY = (a: unknown) => (Array.isArray(a) ? { x: a[0] as number, z: a[1] as number } : (a as { x: number; z: number }));
const P = XY(sp), O = XY(level.spawns.objective);
console.log("objective dist", Math.hypot(O.x - P.x, O.z - P.z).toFixed(0), "path", findPath(grid, [P.x, P.z], [O.x, O.z])?.length ?? "NONE");
const near = level.spawns.aliens.map((a) => { const q = XY(a); return Math.hypot(q.x - P.x, q.z - P.z); }).sort((a, b) => a - b).slice(0, 5).map((d) => d.toFixed(0));
const { metrics: m } = runBot({ level, grid, mission: mission as "beacon", profile: profile as "novice", maxMinutes: 15 });
console.log(p.name, "profile", level.profile?.kind, "player", sp, "nearest alien spawns m", near);
console.log(m.reason, m.timeSeconds, "deaths", m.deaths, "dmg drone/brute/expl", m.dmgDrone, m.dmgBrute, m.dmgExplosion.toFixed(0), "alerts", m.alerts);
