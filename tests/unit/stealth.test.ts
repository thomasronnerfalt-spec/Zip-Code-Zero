import { describe, expect, it } from "vitest";
import { AlienDirector, detectionRate, type Noise } from "../../src/game/alienAi";
import type { Alien } from "../../src/game/aliens";
import { GameSession } from "../../src/game/session";
import { Squad, type SquadInput } from "../../src/game/squad";
import { tuning } from "../../src/game/tuning";
import { generateLevel } from "../../src/mapgen/generate";
import type { Grid } from "../../src/mapgen/grid";
import { mulberry32 } from "../../src/mapgen/rng";
import { loadFixture } from "./fixtures";
import { addCover, makeAlien, openGrid, wallGrid } from "./helpers";

const idle: SquadInput = { moveX: 0, moveZ: 0, aim: null, fire: false };

/** Squad of three standing at (x, z), all in hold mode so they stay put. */
function squadAt(grid: Grid, x: number, z: number) {
  const s = new Squad(grid, [x, z], 0, () => 0.5);
  s.members.forEach((m, i) => { m.pos.x = x + i * 0.01; m.pos.z = z; });
  s.toggleMode();
  s.members.forEach((m) => (m.holdPos = { ...m.pos }));
  return s;
}
function tick(d: AlienDirector, s: Squad, seconds: number, noises: Noise[] = []) {
  const dt = 1 / 30;
  let first = true;
  const ev = [];
  for (let t = 0; t < seconds; t += dt) {
    ev.push(...d.update(dt, s, first ? noises : []));
    first = false;
  }
  return ev;
}

describe("detection", () => {
  it("sees a soldier in the cone, not behind it or behind a wall", () => {
    const g = openGrid();
    const s = squadAt(g, 0, 10);
    const a = makeAlien(0, 0, 0); // facing +z, toward the soldier
    expect(detectionRate(g, a, s.members[0]!)).toBeGreaterThan(0);
    a.facing = Math.PI; // looking away
    expect(detectionRate(g, a, s.members[0]!)).toBe(0);

    const w = wallGrid();
    const s2 = squadAt(w, 15, 0);
    const b = makeAlien(0, 0, Math.PI / 2); // facing +x, wall at x≈10
    expect(detectionRate(w, b, s2.members[0]!)).toBe(0);
  });

  it("fills slower when crouched and further away; low cover hides a crouched soldier", () => {
    const g = openGrid();
    const s = squadAt(g, 0, 6);
    const a = makeAlien(0, 0, 0);
    const standing = detectionRate(g, a, s.members[0]!);
    s.members[0]!.crouched = true;
    const crouched = detectionRate(g, a, s.members[0]!);
    expect(crouched).toBeLessThan(standing);
    s.members[0]!.pos.z = 15;
    expect(detectionRate(g, a, s.members[0]!)).toBeLessThan(crouched);
    addCover(g, 0, 14);
    expect(detectionRate(g, a, s.members[0]!)).toBe(0);
    s.members[0]!.crouched = false;
    expect(detectionRate(g, a, s.members[0]!)).toBeGreaterThan(0); // standing up shows you over the car
  });
});

describe("alien states", () => {
  it("patrol → suspicious → alert when watched, and calls nearby aliens", () => {
    const g = openGrid();
    const s = squadAt(g, 0, 8);
    const a = makeAlien(0, 0, 0, "drone", 0);
    const buddy = makeAlien(-20, -20, Math.PI, "drone", 1);
    const far = makeAlien(40, -45, Math.PI, "drone", 2);
    const d = new AlienDirector(g, [a, buddy, far], mulberry32(1));
    const ev = tick(d, s, 0.3);
    expect(a.state).toBe("suspicious");
    expect(ev.some((e) => e.type === "suspicious")).toBe(true);
    const ev2 = tick(d, s, 2);
    expect(a.state).toBe("alert");
    expect(ev2.some((e) => e.type === "call")).toBe(true);
    expect(buddy.state).toBe("alert");
    expect(far.state).toBe("patrol");
  });

  it("noise makes aliens investigate; a close gunshot alerts them", () => {
    const g = openGrid();
    const s = squadAt(g, 45, 45);
    const a = makeAlien(0, 0, Math.PI);
    const b = makeAlien(-30, 0, Math.PI, "drone", 1);
    const d = new AlienDirector(g, [a, b], mulberry32(2));
    tick(d, s, 0.1, [{ x: 5, z: 5, radius: 20, kind: "distraction" }]);
    expect(a.state).toBe("suspicious");
    expect(b.state).toBe("patrol");
    tick(d, s, 6);
    expect(Math.hypot(a.pos.x - 5, a.pos.z - 5)).toBeLessThan(3); // went to look
    tick(d, s, 0.1, [{ x: -28, z: 0, radius: 45, kind: "shot" }]);
    expect(b.state).toBe("alert");
  });

  it("loses the squad → search → back to patrol", () => {
    const g = openGrid();
    const s = squadAt(g, 45, 45);
    const a = makeAlien(0, 0, 0);
    const d = new AlienDirector(g, [a], mulberry32(3));
    d.goAlert(a, { x: 3, z: 3 }, null);
    tick(d, s, tuning.stealth.loseTargetSeconds + 0.5);
    expect(a.state).toBe("search");
    tick(d, s, tuning.stealth.searchSeconds + 1);
    expect(a.state).toBe("patrol");
  });

  it("alerted drones shoot and brutes smash the squad", () => {
    const g = openGrid();
    const s = squadAt(g, 0, 12);
    const drone = makeAlien(0, 0, 0);
    const d = new AlienDirector(g, [drone], mulberry32(4));
    d.goAlert(drone, s.members[0]!.pos, "hawk");
    const ev = tick(d, s, 6);
    expect(ev.some((e) => e.type === "shot")).toBe(true);
    expect(s.members.some((m) => m.hp < 100)).toBe(true);

    const s2 = squadAt(g, 20, 20);
    const brute = makeAlien(20, 30, Math.PI, "brute", 1);
    const d2 = new AlienDirector(g, [brute], mulberry32(5));
    d2.goAlert(brute, s2.members[0]!.pos, "hawk");
    const ev2 = tick(d2, s2, 8);
    expect(ev2.some((e) => e.type === "smash")).toBe(true);
  });
});

describe("GameSession", () => {
  const level = () => {
    const f = loadFixture("city-block");
    return generateLevel(f, { lat: f.meta.lat, lon: f.meta.lon, sizeM: 400, seed: 1, generated: "x" });
  };

  it("spawns drones with walkable patrol routes and brutes near the objective", () => {
    const { level: lv, grid } = level();
    const gs = new GameSession(lv, grid);
    const drones = gs.aliens.filter((a) => a.kind === "drone"), brutes = gs.aliens.filter((a) => a.kind === "brute");
    expect(brutes.length).toBeGreaterThan(0);
    for (const a of drones) for (const p of a.route) expect(grid.walkableAt(p.x, p.z)).toBe(true);
    const ob = lv.spawns.objective;
    const avg = (xs: Alien[]) => xs.reduce((s, a) => s + Math.hypot(a.pos.x - ob[0], a.pos.z - ob[1]), 0) / xs.length;
    expect(avg(brutes)).toBeLessThan(avg(drones));
  });

  it("takedown works from behind an unaware alien, not from the front, and Ghost is silent", () => {
    const { level: lv, grid } = level();
    const gs = new GameSession(lv, grid);
    const a = gs.aliens[0]!;
    const L = gs.squad.leader; // Hawk
    a.facing = 0; // looking +z
    L.pos.x = a.pos.x; L.pos.z = a.pos.z + 1.2; // in front
    expect(gs.takedownTarget()).toBeNull();
    L.pos.z = a.pos.z - 1.2; // behind
    expect(gs.takedownTarget()).toBe(a);
    expect(gs.takedown()).toBe(true);
    expect(a.alive).toBe(false);
    const ev = gs.update(1 / 60, idle);
    expect(ev.some((e) => e.type === "noise" && e.noise.kind === "takedown")).toBe(true);

    const b = gs.aliens[1]!;
    gs.squad.select(2); // Ghost
    const G = gs.squad.leader;
    b.facing = 0;
    G.pos.x = b.pos.x; G.pos.z = b.pos.z - 1.2;
    expect(gs.takedown()).toBe(true);
    const ev2 = gs.update(1 / 60, idle);
    expect(ev2.some((e) => e.type === "noise" && e.noise.kind === "takedown")).toBe(false);
    expect(gs.stats.takedowns).toBe(2);
  });

  it("distraction beeps pull aliens; Brick's charge explodes and hurts everything near it", () => {
    const { level: lv, grid } = level();
    const gs = new GameSession(lv, grid);
    expect(gs.throwItem("charge", null)).toBe(false); // Hawk has no charges
    expect(gs.throwItem("distraction", { x: gs.squad.leader.pos.x + 10, z: gs.squad.leader.pos.z })).toBe(true);
    const all: string[] = [];
    for (let t = 0; t < 3; t += 1 / 30) all.push(...gs.update(1 / 30, idle).map((e) => e.type));
    expect(all).toContain("beep");

    gs.squad.select(1); // Brick
    const B = gs.squad.leader;
    const a = gs.aliens.find((x) => x.alive)!;
    a.pos.x = B.pos.x + 0.5; a.pos.z = B.pos.z + 3;
    a.home = { ...a.pos };
    a.route = [{ ...a.pos }];
    expect(gs.throwItem("charge", { ...a.pos })).toBe(true);
    const ev: string[] = [];
    for (let t = 0; t < 3; t += 1 / 30) ev.push(...gs.update(1 / 30, idle).map((e) => e.type));
    expect(ev).toContain("explosion");
    expect(a.hp).toBeLessThan(a.maxHp);
  });

  it("fog of war: aliens are visible only with line of sight; Hawk's hits tag them", () => {
    const { level: lv, grid } = level();
    const gs = new GameSession(lv, grid);
    gs.update(1 / 60, idle);
    for (const a of gs.aliens) {
      const seenBySomeone = gs.squad.members.some((m) => Math.hypot(m.pos.x - a.pos.x, m.pos.z - a.pos.z) <= tuning.stealth.playerVisionM);
      if (!seenBySomeone) expect(a.visible).toBe(false);
    }
    const a = gs.aliens[0]!;
    a.taggedFor = 5;
    gs.update(1 / 60, idle);
    expect(a.visible).toBe(true);
  });

  it("is deterministic for the same seed", () => {
    const run = () => {
      const { level: lv, grid } = level();
      const gs = new GameSession(lv, grid, 7);
      for (let t = 0; t < 10; t += 1 / 30) gs.update(1 / 30, { ...idle, moveZ: -1 });
      return JSON.stringify(gs.aliens.map((a) => [a.pos.x.toFixed(3), a.pos.z.toFixed(3), a.state]));
    };
    expect(run()).toBe(run());
  });
});
