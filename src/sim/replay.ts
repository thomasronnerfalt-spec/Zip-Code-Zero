// Replays: level reference + seeds + mission + command log. Played back by re-simulating, so a replay of a 10-minute
// mission is a few kilobytes and can be watched at any speed in the browser (?replay=… or drop the file on the page).
import type { MissionType } from "../game/missions";
import type { Difficulty } from "../game/difficulty";
import type { Grid } from "../mapgen/grid";
import type { Level } from "../mapgen/types";
import { Sim, stateHash, type Command, type LoggedCommand } from "./sim";

export type LevelRef =
  | { fixture: string; seed: number }
  | { lat: number; lon: number; sizeM: number; name: string; seed: number };

export interface Replay {
  version: 1;
  level: LevelRef;
  mission: MissionType;
  /** Session seed (see SimOptions.seed). */
  seed: number;
  /** Difficulty (missing in replays from before it existed = normal). */
  difficulty?: Difficulty;
  /** Bot profile that played it, if any. */
  profile?: string;
  commands: LoggedCommand[];
  /** Ticks simulated and the final state hash – a replay must end exactly here. */
  ticks: number;
  hash: string;
  result?: { success: boolean; timeSeconds: number; reason?: string };
}

export function makeReplay(sim: Sim, level: LevelRef, extra: Partial<Replay> = {}): Replay {
  return {
    version: 1, level, mission: sim.game.mission.type, seed: sim.game.seed, ...(sim.game.difficulty !== "normal" ? { difficulty: sim.game.difficulty } : {}), commands: sim.log.slice(), ticks: sim.tick, hash: stateHash(sim.game), ...extra,
  };
}

/** Feeds a replay's commands into a sim tick by tick. */
export class ReplayPlayer {
  readonly sim: Sim;
  private next = 0;
  constructor(level: Level, grid: Grid, readonly replay: Replay) {
    this.sim = new Sim(level, grid, { mission: replay.mission, seed: replay.seed, record: false, difficulty: replay.difficulty ?? "normal" });
  }
  get done() { return this.sim.over || this.sim.tick >= this.replay.ticks; }
  /** Apply the commands due now, then step once. */
  step() {
    const cmds = this.replay.commands;
    while (this.next < cmds.length && cmds[this.next]![0] <= this.sim.tick) this.sim.send(cmds[this.next++]![1] as Command);
    return this.sim.step();
  }
  /** Run to the end; returns the final hash. */
  runToEnd(): string {
    while (!this.done) this.step();
    return stateHash(this.sim.game);
  }
}
