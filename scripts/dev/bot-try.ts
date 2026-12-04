// Dev helper: one bot run per profile × mission on a fixture, with timing.
import { readFileSync } from "node:fs";
import { generateLevel } from "../../src/mapgen/generate";
import { MISSION_TYPES } from "../../src/game/missions";
import { BOT_PROFILES } from "../../src/sim/bot";
import { runBot } from "../../src/sim/playtest";
const name = process.argv[2] ?? "city-block", seed = Number(process.argv[3] ?? 1);
const d = JSON.parse(readFileSync(`fixtures/${name}.json`, "utf8"));
for (const mission of MISSION_TYPES) for (const profile of BOT_PROFILES) {
  const { level, grid } = generateLevel(d, { lat: d.meta.lat, lon: d.meta.lon, sizeM: 400, seed, name });
  const t0 = performance.now();
  const { metrics: m } = runBot({ level, grid, mission, profile });
  const ms = performance.now() - t0;
  console.log(`${mission.padEnd(7)} ${profile.padEnd(10)} ${m.success ? "WIN " : "lose"} ${m.reason.padEnd(10)} t=${(m.timeSeconds / 60).toFixed(1)}min lost=${m.lost} det=${m.detections} alerts=${m.alerts} shots=${m.shotsFired}/${m.shotsHit} kills=${m.killsDrone}+${m.killsBrute} dmg=${m.dmgDrone}/${m.dmgBrute}/${m.dmgExplosion} use=${JSON.stringify(m.usage)} prog=${m.objectiveProgress.toFixed(2)} ${ms.toFixed(0)}ms`);
}
