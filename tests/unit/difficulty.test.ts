import { describe, expect, it } from "vitest";
import { generateLevel } from "../../src/mapgen/generate";
import { DIFFICULTIES, difficultyMods, isDifficulty } from "../../src/game/difficulty";
import { ReplayPlayer, makeReplay } from "../../src/sim/replay";
import { Sim } from "../../src/sim/sim";
import { runBot } from "../../src/sim/playtest";
import { loadFixture } from "./fixtures";

const gen = (name: string, seed = 1) => {
  const f = loadFixture(name);
  return generateLevel(f, { lat: f.meta.lat, lon: f.meta.lon, sizeM: 400, seed, generated: "x" });
};

describe("difficulty", () => {
  it("is ordered: easy < normal < hard on every alien lever", () => {
    const [e, n, h] = DIFFICULTIES.map(difficultyMods);
    for (const k of ["alienHp", "alienDamage", "detect"] as const) {
      expect(e![k]).toBeLessThan(n![k]);
      expect(n![k]).toBe(1);
      expect(h![k]).toBeGreaterThan(n![k]);
    }
    expect(isDifficulty("hard")).toBe(true);
    expect(isDifficulty("nightmare")).toBe(false);
  });

  it("scales the aliens but not the map or the squad", () => {
    const { level, grid } = gen("city-block");
    const easy = new Sim(level, grid, { difficulty: "easy" }).game, normal = new Sim(level, grid).game;
    expect(easy.aliens.length).toBe(normal.aliens.length);
    easy.aliens.forEach((a, i) => {
      expect(a.pos).toEqual(normal.aliens[i]!.pos);
      expect(a.maxHp).toBeLessThan(normal.aliens[i]!.maxHp);
      expect(a.hp).toBe(a.maxHp);
    });
    expect(easy.squad.members.map((m) => m.hp)).toEqual(normal.squad.members.map((m) => m.hp));
  });

  it("is part of the replay: a hard bot run replays exactly, and normal replays carry no field", () => {
    const { level, grid } = gen("city-block", 2);
    const { sim } = runBot({ level, grid, mission: "beacon", profile: "aggressive", difficulty: "hard", maxMinutes: 3 });
    const rep = JSON.parse(JSON.stringify(makeReplay(sim, { fixture: "city-block", seed: 2 })));
    expect(rep.difficulty).toBe("hard");
    const again = gen("city-block", 2);
    expect(new ReplayPlayer(again.level, again.grid, rep).runToEnd()).toBe(rep.hash);
    const { sim: n } = runBot({ level: again.level, grid: again.grid, mission: "beacon", profile: "aggressive", maxMinutes: 3 });
    expect(makeReplay(n, { fixture: "city-block", seed: 2 }).difficulty).toBeUndefined();
    expect(makeReplay(n, { fixture: "city-block", seed: 2 }).hash).not.toBe(rep.hash);
  }, 60_000);
});
