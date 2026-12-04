import { describe, expect, it } from "vitest";
import { Mission } from "../../src/game/mission";
import { GameSession } from "../../src/game/session";
import { Squad, type SquadInput } from "../../src/game/squad";
import { tuning } from "../../src/game/tuning";
import { generateLevel } from "../../src/mapgen/generate";
import { mulberry32 } from "../../src/mapgen/rng";
import { loadFixture } from "./fixtures";
import { makeAlien, openGrid } from "./helpers";

const idle: SquadInput = { moveX: 0, moveZ: 0, aim: null, fire: false };
const M = tuning.mission;
const run = (seconds: number, f: (dt: number) => void, dt = 1 / 30) => { for (let t = 0; t < seconds; t += dt) f(dt); };

function setup() {
  const grid = openGrid(100);
  const squad = new Squad(grid, [0, 0], 0, mulberry32(1));
  const mission = new Mission({ type: "beacon", objective: { x: 20, z: 0 }, extraction: { x: -20, z: 0 }, pods: [], waveSpawns: [] });
  const place = (x: number, z: number) => squad.members.forEach((m, i) => { m.pos.x = x + i * 0.9; m.pos.z = z; });
  return { grid, squad, mission, place };
}

describe("Mission – Disable the Beacon", () => {
  it("E only works next to the beacon; 5 s of holding disables it (progress is kept when you let go)", () => {
    const { squad, mission, place } = setup();
    run(1, (dt) => mission.update(dt, squad, true)); // far away: nothing
    expect(mission.beaconProgress).toBe(0);
    expect(mission.interaction(squad)).toBeNull();

    place(20 - 1, 0);
    expect(mission.interaction(squad)?.kind).toBe("beacon");
    const ev: string[] = [];
    run(2, (dt) => ev.push(...mission.update(dt, squad, true).map((e) => e.type)));
    expect(ev).toContain("beaconHum");
    const kept = mission.beaconProgress;
    expect(kept).toBeGreaterThan(0.3);
    run(1, (dt) => mission.update(dt, squad, false));
    expect(mission.beaconProgress).toBe(kept);
    run(M.beaconHoldSeconds, (dt) => ev.push(...mission.update(dt, squad, true).map((e) => e.type)));
    expect(ev).toContain("beaconDisabled");
    expect(mission.phase).toBe("extract");
    expect(mission.target).toEqual({ x: -20, z: 0 });
  });

  it("extraction: everyone alive in the zone ends it; or hold E to leave the others behind", () => {
    const a = setup();
    a.mission.phase = "extract";
    a.place(-20.5, 0);
    a.mission.update(1 / 30, a.squad, false);
    expect(a.mission.phase).toBe("success");
    expect(a.mission.result).toMatchObject({ success: true, survived: 3, squadSize: 3 });

    const b = setup();
    b.mission.phase = "extract";
    b.place(0, 0);
    b.squad.leader.pos.x = -20;
    b.mission.update(1 / 30, b.squad, false);
    expect(b.mission.phase).toBe("extract");
    expect(b.mission.interaction(b.squad)?.label).toContain("1/3");
    run(M.extractHoldSeconds + 0.1, (dt) => b.mission.update(dt, b.squad, true));
    expect(b.mission.result).toMatchObject({ success: true, survived: 1 });
  });

  it("dead soldiers don't have to reach the zone; a wiped squad fails", () => {
    const a = setup();
    a.mission.phase = "extract";
    a.place(0, 0);
    a.squad.damage(1, 999);
    a.squad.damage(2, 999);
    a.squad.leader.pos.x = -20;
    a.mission.update(1 / 30, a.squad, false);
    expect(a.mission.result).toMatchObject({ success: true, survived: 1 });

    const b = setup();
    for (let i = 0; i < 3; i++) b.squad.damage(i, 999);
    const ev = b.mission.update(1 / 30, b.squad, false);
    expect(ev).toContainEqual({ type: "missionEnd", success: false });
    expect(b.mission.phase).toBe("fail");
    expect(b.mission.interaction(b.squad)).toBeNull();
  });
});

describe("GameSession + mission", () => {
  const level = () => {
    const f = loadFixture("city-block");
    return generateLevel(f, { lat: f.meta.lat, lon: f.meta.lon, sizeM: 400, seed: 1, generated: "x" });
  };

  it("the beacon hums while you work on it and alerts aliens nearby when it goes down", () => {
    const { level: lv, grid } = level();
    const gs = new GameSession(lv, grid);
    const ob = gs.mission.objective;
    gs.aliens.forEach((a) => { a.alive = false; });
    const near = gs.aliens[0]!, far = gs.aliens[1]!;
    for (const [a, d] of [[near, 30], [far, M.beaconAlarmRadiusM + 20]] as const) {
      a.alive = true;
      a.hp = a.maxHp;
      a.pos = { x: ob.x + d, z: ob.z };
      a.home = { ...a.pos };
      a.route = [{ ...a.pos }];
      a.waitFor = 999;
    }
    gs.squad.members.forEach((m) => { m.pos.x = ob.x - 1; m.pos.z = ob.z; });
    const events: string[] = [];
    run(M.beaconHoldSeconds + 0.3, (dt) => events.push(...gs.update(dt, { ...idle, interact: true }).map((e) => e.type === "noise" ? `noise:${e.noise.kind}` : e.type)));
    expect(events).toContain("noise:beacon");
    expect(events).toContain("beaconDisabled");
    expect(near.state).toBe("alert");
    expect(far.state).not.toBe("alert");
  });

  it("the session stops once the mission is over", () => {
    const { level: lv, grid } = level();
    const gs = new GameSession(lv, grid);
    for (let i = 0; i < 3; i++) gs.squad.damage(i, 999);
    expect(gs.update(1 / 30, idle).some((e) => e.type === "missionEnd")).toBe(true);
    const t = gs.time;
    expect(gs.update(1 / 30, idle)).toEqual([]);
    expect(gs.time).toBe(t);
  });
});

describe("Tactical pause orders", () => {
  it("a follower walks its queued waypoints, then holds there; H calls it back", () => {
    const grid = openGrid(100);
    const sq = new Squad(grid, [0, 0], 0, mulberry32(2));
    expect(sq.orderMove(1, { x: 10, z: 5 })).toBe(true);
    expect(sq.orderMove(1, { x: 10, z: -8 }, true)).toBe(true);
    expect(sq.members[1]!.orders).toHaveLength(2);
    run(12, (dt) => sq.update(dt, idle, []));
    const b = sq.members[1]!;
    expect(b.orders).toHaveLength(0);
    expect(Math.hypot(b.pos.x - 10, b.pos.z + 8)).toBeLessThan(1.2);
    run(3, (dt) => sq.update(dt, idle, [])); // still parked even in follow mode
    expect(Math.hypot(b.pos.x - 10, b.pos.z + 8)).toBeLessThan(1.2);
    sq.toggleMode(); // regroup, stays in follow
    expect(sq.mode).toBe("follow");
    run(8, (dt) => sq.update(dt, idle, []));
    expect(Math.hypot(b.pos.x - sq.leader.pos.x, b.pos.z - sq.leader.pos.z)).toBeLessThan(4);
  });

  it("the active soldier walks its orders until you take the controls", () => {
    const grid = openGrid(100);
    const sq = new Squad(grid, [0, 0], 0, mulberry32(3));
    sq.orderMove(0, { x: 0, z: 20 });
    run(1, (dt) => sq.update(dt, idle, []));
    expect(sq.leader.pos.z).toBeGreaterThan(2);
    sq.update(1 / 30, { ...idle, moveX: 1 }, []);
    expect(sq.leader.orders).toHaveLength(0);
  });

  it("an ordered target is shot even outside a fight; unwalkable move orders are refused", () => {
    const grid = openGrid(100);
    const sq = new Squad(grid, [0, 0], 0, mulberry32(4));
    const a = makeAlien(sq.members[1]!.pos.x, sq.members[1]!.pos.z + 12, Math.PI);
    a.hp = a.maxHp = 9999;
    let shots = 0;
    run(2, (dt) => { shots += sq.update(dt, idle, [a]).length; });
    expect(shots).toBe(0); // sneaking: followers hold their fire
    sq.orderTarget(1, a.id);
    run(2, (dt) => { shots += sq.update(dt, idle, [a]).length; });
    expect(shots).toBeGreaterThan(0);
    a.alive = false;
    sq.update(1 / 30, idle, [a]);
    expect(sq.members[1]!.targetId).toBeNull();
    expect(sq.orderMove(1, { x: 9999, z: 0 })).toBe(false);
  });
});
