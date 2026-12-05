import { describe, expect, it } from "vitest";
import { generateLevel } from "../../src/mapgen/generate";
import { MISSION_TYPES } from "../../src/game/missions";
import { ReplayPlayer, makeReplay, type Replay } from "../../src/sim/replay";
import { SIM_DT, Sim, stateHash, type Command } from "../../src/sim/sim";
import { runBot } from "../../src/sim/playtest";
import { loadFixture } from "./fixtures";

const gen = (name: string, seed = 1) => {
  const f = loadFixture(name);
  return generateLevel(f, { lat: f.meta.lat, lon: f.meta.lon, sizeM: 400, seed, generated: "x" });
};

/** A scripted "player": walks toward the objective, fires, switches, throws – lots of different commands. */
function drive(sim: Sim, ticks: number) {
  const g = sim.game, ob = g.mission.objective;
  for (let t = 0; t < ticks && !sim.over; t++) {
    const L = g.squad.leader;
    const dx = ob.x - L.pos.x, dz = ob.z - L.pos.z;
    const cmds: Command[] = [{ c: "input", moveX: dx, moveZ: dz, aim: { x: L.pos.x + Math.sin(t / 30) * 10, z: L.pos.z + 10 }, fire: t % 90 < 20, interact: t % 200 > 150 }];
    if (t > 30 && t < 50) cmds[0] = { ...(cmds[0] as Command & { c: "input" }), sprint: true };
    if (t === 60) cmds.push({ c: "crouch" });
    if (t === 120) cmds.push({ c: "select", i: 1 });
    if (t === 180) cmds.push({ c: "throw", kind: "distraction", aim: { x: ob.x, z: ob.z } });
    if (t === 240) cmds.push({ c: "mode" });
    if (t === 300) cmds.push({ c: "orderMove", i: 2, x: ob.x, z: ob.z, append: false });
    if (t === 360) cmds.push({ c: "throw", kind: "charge", aim: { x: L.pos.x + 12, z: L.pos.z } });
    if (t === 420) cmds.push({ c: "takedown" }, { c: "reload" }, { c: "cycle", dir: -1 });
    for (const c of cmds) sim.send(c);
    sim.step();
  }
}

describe("P – deterministic simulation", () => {
  it("runs on a fixed timestep", () => {
    const { level, grid } = gen("city-block");
    const sim = new Sim(level, grid);
    for (let i = 0; i < 120; i++) sim.step();
    expect(sim.game.time).toBeCloseTo(120 * SIM_DT, 9);
    // real time in, fixed steps out: 0.06 s at 60 Hz = 3 steps (the rest carries over) …
    let t0 = sim.tick;
    sim.advance(0.06);
    expect(sim.tick - t0).toBe(3);
    // … and a long hitch is capped instead of spiralling
    t0 = sim.tick;
    sim.advance(1);
    expect(sim.tick - t0).toBe(4);
  });

  it("same level + seed + commands = identical game, for every mission type", () => {
    for (const mission of MISSION_TYPES) {
      const a = gen("city-block"), b = gen("city-block");
      const s1 = new Sim(a.level, a.grid, { mission, seed: 7 }), s2 = new Sim(b.level, b.grid, { mission, seed: 7 });
      drive(s1, 900);
      drive(s2, 900);
      expect(stateHash(s1.game)).toBe(stateHash(s2.game));
      expect(s1.game.stats).toEqual(s2.game.stats);
    }
  });

  it("a recorded run replays to the identical final state (also after a JSON round-trip)", () => {
    const { level, grid } = gen("suburb", 3);
    const sim = new Sim(level, grid, { mission: "rescue", seed: 11 });
    drive(sim, 1500);
    const replay: Replay = JSON.parse(JSON.stringify(makeReplay(sim, { fixture: "suburb", seed: 3 })));
    expect(replay.commands.length).toBeGreaterThan(20);
    const again = gen("suburb", 3);
    const player = new ReplayPlayer(again.level, again.grid, replay);
    expect(player.runToEnd()).toBe(replay.hash);
    expect(player.sim.tick).toBe(replay.ticks);
  });

  it("a full bot run replays to the identical result (the playtest replays)", () => {
    const { level, grid } = gen("city-block", 2);
    const { sim, metrics } = runBot({ level, grid, mission: "beacon", profile: "tactical", seed: 5, maxMinutes: 3 });
    const replay: Replay = JSON.parse(JSON.stringify(makeReplay(sim, { fixture: "city-block", seed: 2 })));
    const again = gen("city-block", 2);
    const player = new ReplayPlayer(again.level, again.grid, replay);
    expect(player.runToEnd()).toBe(replay.hash);
    expect(player.sim.tick).toBe(metrics.ticks);
    expect(!!player.sim.game.mission.result?.success).toBe(metrics.success);
  }, 30_000);

  it("a different seed gives a different game", () => {
    const a = gen("city-block"), b = gen("city-block");
    const s1 = new Sim(a.level, a.grid, { seed: 1 }), s2 = new Sim(b.level, b.grid, { seed: 2 });
    drive(s1, 600);
    drive(s2, 600);
    expect(stateHash(s1.game)).not.toBe(stateHash(s2.game));
  });
});
