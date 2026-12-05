import { describe, expect, it } from "vitest";
import { spawnAliens, type Alien } from "../../src/game/aliens";
import { fireWeapon } from "../../src/game/combat";
import { Squad, type SquadInput } from "../../src/game/squad";
import { tuning } from "../../src/game/tuning";
import { WEAPONS } from "../../src/game/weapons";
import { generateLevel } from "../../src/mapgen/generate";
import { BLOCK_MOVE, BLOCK_SIGHT, Grid } from "../../src/mapgen/grid";
import { raycast } from "../../src/mapgen/pathfind";
import { loadFixture } from "./fixtures";
import { makeAlien } from "./helpers";

const idle: SquadInput = { moveX: 0, moveZ: 0, aim: null, fire: false };
const fixed = () => 0.5; // "random" that gives zero spread and never triggers cover soak (0.5 < 0.5 is false)

function openGrid(size = 100) {
  return new Grid(size);
}
function wallGrid() {
  const g = new Grid(100);
  // A wall at x = 10..11 for all z.
  for (let iz = 0; iz < g.size; iz++) for (let ix = 60; ix < 62; ix++) g.flags[g.idx(ix, iz)] = BLOCK_MOVE | BLOCK_SIGHT;
  return g;
}
const alienAt = (x: number, z: number, id = 0): Alien => makeAlien(x, z, 0, "drone", id);
function run(s: Squad, seconds: number, input: SquadInput = idle, aliens: Alien[] = []) {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) s.update(dt, input, aliens);
}

describe("raycast", () => {
  it("stops at the first blocking cell", () => {
    const g = wallGrid();
    const r = raycast(g, [0, 0], 1, 0, 50);
    expect(r.dist).toBeGreaterThan(9.4);
    expect(r.dist).toBeLessThan(10.6);
    expect(raycast(g, [0, 0], -1, 0, 30).dist).toBe(30);
  });
});

describe("fireWeapon", () => {
  it("hits an alien in the open and is stopped by a wall", () => {
    const open = openGrid();
    const a = alienAt(0, 20);
    a.hp = 30; // wounded – one Longbow round finishes it (a fresh drone takes several since 2026-12-05)
    const r = fireWeapon(open, { x: 0, z: 0 }, 0, WEAPONS.longbow, 1, [a], fixed);
    expect(r.hits).toBe(1);
    expect(r.kills).toBe(1);
    expect(a.alive).toBe(false);

    const behind = alienAt(15, 0);
    const r2 = fireWeapon(wallGrid(), { x: 0, z: 0 }, Math.PI / 2, WEAPONS.longbow, 1, [behind], fixed);
    expect(r2.hits).toBe(0);
    expect(r2.tracers[0]!.hit).toBe("wall");
    expect(behind.alive).toBe(true);
  });

  it("shotgun fires all pellets and only reaches short range", () => {
    const near = alienAt(0, 5), far = alienAt(0, 30, 1);
    near.hp = near.maxHp = 1000;
    const r = fireWeapon(openGrid(), { x: 0, z: 0 }, 0, WEAPONS.breacher, 1, [near, far], fixed);
    expect(r.tracers).toHaveLength(WEAPONS.breacher.pellets);
    expect(r.hits).toBe(WEAPONS.breacher.pellets);
    expect(far.hp).toBe(far.maxHp);
  });
});

describe("Squad", () => {
  it("spawns three soldiers with their own weapons", () => {
    const s = new Squad(openGrid(), [0, 0], 0, fixed);
    expect(s.members.map((m) => m.name)).toEqual(["Hawk", "Brick", "Ghost"]);
    expect(s.members.map((m) => m.weapon.id)).toEqual(["longbow", "rk7", "hush"]);
    expect(s.leader.name).toBe("Hawk");
  });

  it("moves the active soldier, slower when crouched, Ghost fastest crouched", () => {
    const s = new Squad(openGrid(), [0, 0], 0, fixed);
    run(s, 1, { ...idle, moveX: 1 });
    expect(s.leader.pos.x).toBeCloseTo(tuning.squad.walkSpeed, 0);
    const x0 = s.leader.pos.x;
    s.toggleCrouch();
    run(s, 1, { ...idle, moveX: 1 });
    expect(s.leader.pos.x - x0).toBeCloseTo(tuning.squad.crouchSpeed, 0);
    s.select(2);
    if (!s.leader.crouched) s.toggleCrouch();
    const g0 = s.leader.pos.x;
    run(s, 1, { ...idle, moveX: 1 });
    expect(s.leader.pos.x - g0).toBeCloseTo(tuning.squad.ghostCrouchSpeed, 0);
  });

  it("Shift runs: faster than walking (even from a crouch), followers keep up, stops with the key", () => {
    const s = new Squad(openGrid(), [0, 0], 0, fixed);
    s.toggleCrouch();
    run(s, 1, { ...idle, moveX: 1, sprint: true });
    expect(s.leader.pos.x).toBeCloseTo(tuning.squad.sprintSpeed, 0);
    expect(s.members.filter((m) => m.sprinting).length).toBe(3);
    run(s, 2, { ...idle, moveX: 1, sprint: true });
    const lag = Math.min(...s.members.slice(1).map((m) => s.leader.pos.x - m.pos.x));
    expect(lag).toBeLessThan(6); // followers didn't fall behind
    run(s, 0.1, { ...idle, moveX: 1 });
    expect(s.leader.sprinting).toBe(false);
  });

  it("switching skips dead members", () => {
    const s = new Squad(openGrid(), [0, 0], 0, fixed);
    s.damage(1, 500);
    expect(s.members[1]!.alive).toBe(false);
    s.cycle();
    expect(s.leader.name).toBe("Ghost");
    s.select(1);
    expect(s.leader.name).toBe("Ghost");
    s.damage(2, 500);
    expect(s.leader.name).toBe("Hawk");
    s.damage(0, 500);
    expect(s.allDead).toBe(true);
  });

  it("followers keep up with the leader; holders stay put", () => {
    const s = new Squad(openGrid(200), [0, 0], 0, fixed);
    run(s, 6, { ...idle, moveZ: 1 });
    for (const m of s.members.slice(1)) expect(Math.hypot(m.pos.x - s.leader.pos.x, m.pos.z - s.leader.pos.z)).toBeLessThan(5);
    s.toggleMode();
    const held = { ...s.members[1]!.pos };
    run(s, 3, { ...idle, moveZ: -1 });
    expect(s.members[1]!.pos.x).toBeCloseTo(held.x, 1);
    expect(s.members[1]!.pos.z).toBeCloseTo(held.z, 1);
  });

  it("followers path around buildings on a real map", () => {
    const f = loadFixture("city-block");
    const { level, grid } = generateLevel(f, { lat: f.meta.lat, lon: f.meta.lon, sizeM: 400, seed: 1, generated: "x" });
    const s = new Squad(grid, level.spawns.player, 0, fixed);
    // Teleport the leader to the objective (reachable by construction) and let the others catch up.
    s.leader.pos.x = level.spawns.objective[0];
    s.leader.pos.z = level.spawns.objective[1];
    run(s, 90);
    for (const m of s.members.slice(1)) {
      expect(Math.hypot(m.pos.x - s.leader.pos.x, m.pos.z - s.leader.pos.z)).toBeLessThan(6);
      expect(grid.walkableAt(m.pos.x, m.pos.z)).toBe(true);
    }
  });

  it("fires, empties the magazine, reloads automatically", () => {
    const s = new Squad(openGrid(), [0, 0], 0, fixed);
    const hawk = s.leader;
    const shots: number[] = [];
    const dt = 1 / 60;
    for (let t = 0; t < 7; t += dt) shots.push(s.update(dt, { ...idle, aim: { x: 0, z: 30 }, fire: true }, []).length);
    const fired = shots.reduce((a, b) => a + b, 0);
    expect(fired).toBeGreaterThanOrEqual(WEAPONS.longbow.magSize);
    expect(hawk.mag).toBeLessThanOrEqual(WEAPONS.longbow.magSize);
    // never fires faster than the weapon allows
    expect(fired).toBeLessThanOrEqual(Math.ceil(7 / WEAPONS.longbow.fireInterval));
  });

  it("inactive members only return fire once the squad is fighting – and only when holding, not while following", () => {
    const s = new Squad(openGrid(200), [0, 0], 0, fixed);
    const a = alienAt(0, -12);
    run(s, 2, idle, [a]);
    expect(a.hp).toBe(a.maxHp); // stealth: nobody shoots on their own
    s.combatFor = 5;
    run(s, 2, idle, [a]);
    expect(a.hp).toBe(a.maxHp); // following: only the leader shoots
    s.toggleMode(); // hold
    s.combatFor = 5;
    run(s, 2, idle, [a]);
    expect(a.hp).toBeLessThan(a.maxHp);
  });

  it("spawnAliens uses the level spawns", () => {
    const f = loadFixture("suburb");
    const { level } = generateLevel(f, { lat: f.meta.lat, lon: f.meta.lon, sizeM: 400, seed: 1, generated: "x" });
    const aliens = spawnAliens(level);
    expect(aliens).toHaveLength(level.spawns.aliens.length);
    expect(aliens.every((x) => x.alive && x.hp === tuning.aliens[x.kind].hp)).toBe(true);
    expect(aliens.some((x) => x.kind === "brute")).toBe(true);
  });
});
