// Sanity check: does an alert drone actually hurt a squad member that stands still in the open (headless sim)?
import { readFileSync } from "node:fs";
import { generateLevel } from "../../src/mapgen/generate";
import { Sim } from "../../src/sim/sim";
const f = JSON.parse(readFileSync("fixtures/city-block.json", "utf8"));
const { level, grid } = generateLevel(f, { lat: f.meta.lat, lon: f.meta.lon, sizeM: 400, seed: 1, generated: "x" });
const sim = new Sim(level, grid, { mission: "beacon", seed: 1 });
const g = sim.game;
const L = g.squad.leader;
const d = g.aliens.find((a) => a.kind === "drone" && a.alive)!;
// put the drone 10 m from the leader on an open line
const spot = { x: L.pos.x + 10, z: L.pos.z };
console.log("walkable", grid.walkableAt(spot.x, spot.z));
d.pos = { ...spot }; d.home = { ...spot }; d.route = [{ ...spot }]; (d as any).waitFor = 999;
d.facing = Math.atan2(L.pos.x - spot.x, L.pos.z - spot.z);
const hp0 = g.squad.members.map((m) => m.hp);
let shots = 0, hits = 0;
for (let t = 0; t < 60 * 10; t++) {
  sim.send({ c: "input", moveX: 0, moveZ: 0, aim: null, fire: false, interact: false });
  for (const e of sim.step()) { if (e.type === "shot") { shots++; if ((e as any).hit) hits++; } }
}
console.log("drone state", d.state, "alive", d.alive, "shots", shots, "hits", hits, "hp", hp0, "→", g.squad.members.map((m) => m.hp), "kills", g.stats.kills);
