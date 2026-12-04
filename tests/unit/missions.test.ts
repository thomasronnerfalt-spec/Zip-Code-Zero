import { describe, expect, it } from "vitest";
import { MISSION_TYPES, autoMission, planMission, type MissionType } from "../../src/game/missions";
import { GameSession } from "../../src/game/session";
import type { SquadInput } from "../../src/game/squad";
import { tuning } from "../../src/game/tuning";
import { generateLevel } from "../../src/mapgen/generate";
import { bfsDistance } from "../../src/mapgen/grid";
import { walkableLine } from "../../src/mapgen/pathfind";
import { loadFixture } from "./fixtures";

const idle: SquadInput = { moveX: 0, moveZ: 0, aim: null, fire: false };
const MS = tuning.missions;
const run = (seconds: number, f: (dt: number) => void, dt = 1 / 30) => { for (let t = 0; t < seconds; t += dt) f(dt); };
const gen = (name: string, seed = 1) => {
  const f = loadFixture(name);
  return generateLevel(f, { lat: f.meta.lat, lon: f.meta.lon, sizeM: 400, seed, generated: "x" });
};
const session = (type: MissionType, name = "city-block") => {
  const { level, grid } = gen(name);
  const gs = new GameSession(level, grid, undefined, type);
  return gs;
};
/** No aliens in the way (they are dead, not dormant). */
const clear = (gs: GameSession) => gs.aliens.forEach((a) => { if (!a.dormant) { a.alive = false; a.deadFor = 99; } });
const placeSquad = (gs: GameSession, p: { x: number; z: number }, dx = -1) => gs.squad.members.forEach((m, i) => { m.pos.x = p.x + dx + i * 0.3; m.pos.z = p.z; });

describe("M10 – terrain profile and hedges", () => {
  it("tags the fixtures with a sensible profile", () => {
    expect(gen("city-block").level.profile?.kind).toBe("dense");
    expect(gen("real-stockholm-gamla-stan").level.profile?.kind).toBe("dense");
    expect(gen("suburb").level.profile?.kind).toBe("residential");
    expect(gen("real-us-suburb").level.profile?.kind).toBe("residential");
    expect(gen("park-water").level.profile?.kind).toBe("water");
  });

  it("plants hedges along residential plots (with gates) and keeps everything reachable", () => {
    const { level, grid } = gen("suburb");
    const hedges = level.props.filter((p) => p.kind === "hedge");
    expect(hedges.length).toBeGreaterThan(50);
    expect(gen("city-block").level.props.filter((p) => p.kind === "hedge").length).toBe(0);
    const cell = (q: [number, number]) => grid.idx(grid.cellX(q[0]), grid.cellZ(q[1]));
    const d = bfsDistance(grid, cell(level.spawns.player));
    for (const q of [level.spawns.objective, level.spawns.extraction, ...level.spawns.aliens]) expect(d[cell(q)]!).toBeGreaterThanOrEqual(0);
  });

  it("aliens react to the place: more brutes in dense cores, sharper drones on open ground", () => {
    const dense = session("beacon", "city-block");
    const brutes = dense.aliens.filter((a) => a.kind === "brute").length;
    expect(brutes).toBe(Math.round(dense.aliens.length * tuning.profiles.dense.bruteShare));
    const open = session("beacon", "real-paris-eiffel");
    expect(open.level.profile?.kind).toBe("open");
    expect(open.aliens.find((a) => a.kind === "drone")!.visionFactor).toBe(tuning.profiles.open.droneVision);
  });

  it("Auto picks a mission that fits the profile, the same one every time", () => {
    const { level } = gen("suburb");
    const m = autoMission(level);
    expect(tuning.profiles.residential.missions).toContain(m);
    expect(autoMission(level)).toBe(m);
  });
});

describe("M10 – mission types", () => {
  it("every type plans on every fixture", () => {
    for (const name of ["city-block", "suburb", "park-water", "real-stockholm-gamla-stan"]) {
      const { level } = gen(name);
      for (const t of MISSION_TYPES) {
        const p = planMission(level, t);
        if (t === "rescue") {
          expect(p.pods).toHaveLength(MS.rescue.pods);
          for (let i = 0; i < p.pods.length; i++) for (let j = i + 1; j < p.pods.length; j++) expect(Math.hypot(p.pods[i]!.x - p.pods[j]!.x, p.pods[i]!.z - p.pods[j]!.z)).toBeGreaterThan(10);
        }
        if (t === "hold") expect(p.waveSpawns.length).toBeGreaterThan(0);
      }
    }
  });

  it("Rescue: freeing pods (hold E) – neighbors follow, extraction opens after `needed` pods", () => {
    const gs = session("rescue");
    clear(gs);
    const M = gs.mission;
    expect(M.pods).toHaveLength(MS.rescue.pods);
    const types: string[] = [];
    for (let k = 0; k < MS.rescue.needed; k++) {
      expect(M.phase).toBe("objective");
      const pod = M.pods.find((p) => !p.freed)!;
      placeSquad(gs, pod.pos);
      run(MS.rescue.freeSeconds + 0.2, (dt) => types.push(...gs.update(dt, { ...idle, interact: true }).map((e) => e.type)));
    }
    expect(types.filter((t) => t === "podOpened")).toHaveLength(MS.rescue.needed);
    expect(M.phase).toBe("extract");
    expect(M.rescued).toHaveLength(MS.rescue.needed);
    // they follow the squad: walk the leader 12 m away in the open and the neighbors come along
    const r = M.rescued[0]!, L = gs.squad.leader;
    const spot = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ x: L.pos.x + Math.sin(k * Math.PI / 4) * 12, z: L.pos.z + Math.cos(k * Math.PI / 4) * 12 }))
      .find((p) => walkableLine(gs.grid, [L.pos.x, L.pos.z], [p.x, p.z]))!;
    placeSquad(gs, spot, 0);
    const before = Math.hypot(r.pos.x - spot.x, r.pos.z - spot.z);
    run(3, (dt) => gs.update(dt, idle));
    expect(Math.hypot(r.pos.x - spot.x, r.pos.z - spot.z)).toBeLessThan(before - 4);
    placeSquad(gs, M.extraction, 0);
    run(1, (dt) => gs.update(dt, idle));
    expect(M.result?.success).toBe(true);
    expect(M.result?.rescued).toBe(MS.rescue.needed);
  });

  it("Destroy the Spire: plant (hold E), fuse, a big blast that hurts whoever stayed and alerts aliens far away", () => {
    const gs = session("spire");
    const M = gs.mission, o = M.objective;
    clear(gs);
    const far = gs.aliens[0]!;
    far.alive = true; far.hp = far.maxHp; far.pos = { x: o.x + 45, z: o.z }; far.home = { ...far.pos }; far.route = [{ ...far.pos }]; far.waitFor = 999;
    placeSquad(gs, o, -2);
    const types: string[] = [];
    run(MS.spire.plantSeconds + 0.2, (dt) => types.push(...gs.update(dt, { ...idle, interact: true }).map((e) => e.type)));
    expect(types).toContain("spirePlanted");
    expect(M.planted).toBe(true);
    // two soldiers get clear, one stays
    gs.squad.members[1]!.pos.x = o.x - 30; gs.squad.members[2]!.pos.x = o.x - 32;
    gs.squad.select(1);
    gs.squad.toggleMode(); // hold: the one at the spire stays put
    run(MS.spire.fuseSeconds + 0.2, (dt) => types.push(...gs.update(dt, idle).map((e) => e.type)));
    expect(types).toContain("spireDestroyed");
    expect(M.phase).toBe("extract");
    expect(gs.squad.members[0]!.hp).toBeLessThan(tuning.squad.maxHp);
    expect(gs.squad.members[1]!.hp).toBe(tuning.squad.maxHp);
    expect(far.state).toBe("alert");
  });

  it("Hold the Line: three waves of dormant aliens wake up while the position is held", () => {
    const gs = session("hold");
    const M = gs.mission;
    clear(gs);
    const wave = gs.aliens.filter((a) => a.wave > 0);
    expect(wave).toHaveLength(MS.hold.waves.reduce((a, b) => a + b, 0));
    expect(wave.every((a) => a.dormant && !a.alive)).toBe(true);
    placeSquad(gs, M.objective);
    const starts: number[] = [];
    for (let w = 1; w <= MS.hold.waves.length; w++) {
      run(0.2, (dt) => gs.update(dt, idle).forEach((e) => { if (e.type === "waveStart") starts.push(e.wave); }));
      const live = gs.aliens.filter((a) => a.wave === w);
      expect(live.every((a) => a.alive && a.state === "alert")).toBe(true);
      live.forEach((a) => { a.alive = false; a.deadFor = 99; }); // beaten
      run(1.5 + MS.hold.breakSeconds, (dt) => gs.update(dt, idle).forEach((e) => { if (e.type === "waveStart") starts.push(e.wave); }));
    }
    expect(starts).toEqual([1, 2, 3]);
    expect(M.phase).toBe("extract");
  });

  it("Steal the Tech: grabbing is silent; the stealth bonus needs the whole run unseen", () => {
    for (const spotted of [false, true]) {
      const gs = session("steal");
      clear(gs);
      const M = gs.mission;
      placeSquad(gs, M.objective);
      const kinds: string[] = [];
      run(MS.steal.grabSeconds + 0.2, (dt) => kinds.push(...gs.update(dt, { ...idle, interact: true }).map((e) => e.type === "noise" ? `noise:${e.noise.kind}` : e.type)));
      expect(kinds).toContain("deviceTaken");
      expect(kinds).not.toContain("noise:beacon");
      expect(M.carrying).toBe(true);
      if (spotted) { const a = gs.aliens[0]!; a.alive = true; a.hp = a.maxHp; a.state = "alert"; a.pos = { x: 180, z: 180 }; }
      placeSquad(gs, M.extraction, 0);
      run(0.5, (dt) => gs.update(dt, idle));
      expect(M.result?.success).toBe(true);
      expect(M.result?.stealthBonus).toBe(!spotted);
    }
  });
});
