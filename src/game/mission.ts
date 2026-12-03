import type { Squad } from "./squad";
import { tuning } from "./tuning";

type P = { x: number; z: number };

/** "Disable the Beacon": work on the beacon (hold E), then get the squad out at the extraction zone. */
export type MissionPhase = "beacon" | "extract" | "success" | "fail";

export type MissionEvent =
  | { type: "beaconHum"; at: P } // working on the beacon makes it hum (a noise)
  | { type: "beaconDisabled"; at: P } // the tense moment: nearby aliens are alerted
  | { type: "missionEnd"; success: boolean };

export interface Interaction { kind: "beacon" | "extract"; label: string; progress: number }

export interface MissionResult {
  success: boolean;
  timeSeconds: number;
  survived: number; // soldiers who made it out (0 on fail)
  squadSize: number;
}

const M = tuning.mission;
const dist = (a: P, b: P) => Math.hypot(b.x - a.x, b.z - a.z);

/** Pure mission state machine. The session feeds it the squad and the E key and turns its events into noise/alerts. */
export class Mission {
  phase: MissionPhase = "beacon";
  beaconProgress = 0; // 0..1
  extractProgress = 0; // 0..1 (only when leaving without everyone)
  time = 0;
  working = false; // E held at the beacon this frame
  result: MissionResult | null = null;
  private humIn = 0;

  constructor(readonly objective: P, readonly extraction: P) {}

  get over() { return this.phase === "success" || this.phase === "fail"; }

  /** What the objective arrow points at. */
  get target(): P | null {
    return this.phase === "beacon" ? this.objective : this.phase === "extract" ? this.extraction : null;
  }

  objectiveText(): string {
    switch (this.phase) {
      case "beacon": return this.beaconProgress > 0 ? `Disable the alien beacon (${Math.round(this.beaconProgress * 100)} %)` : "Disable the alien beacon";
      case "extract": return "Beacon down! Get to the extraction zone";
      case "success": return "Mission complete";
      case "fail": return "Squad lost";
    }
  }

  /** The E action available to the active soldier right now, if any. */
  interaction(squad: Squad): Interaction | null {
    const L = squad.leader;
    if (!L.alive || this.over) return null;
    if (this.phase === "beacon" && dist(L.pos, this.objective) <= M.beaconInteractM) {
      return { kind: "beacon", label: "Hold E – disable the beacon", progress: this.beaconProgress };
    }
    if (this.phase === "extract" && dist(L.pos, this.extraction) <= M.extractRadiusM) {
      const alive = squad.members.filter((m) => m.alive);
      const inside = alive.filter((m) => dist(m.pos, this.extraction) <= M.extractRadiusM).length;
      if (inside < alive.length) return { kind: "extract", label: `Hold E – extract now (${inside}/${alive.length} in zone)`, progress: this.extractProgress };
    }
    return null;
  }

  update(dt: number, squad: Squad, interact: boolean): MissionEvent[] {
    const events: MissionEvent[] = [];
    if (this.over) return events;
    this.time += dt;
    this.working = false;

    if (squad.allDead) return this.end(false, 0, squad, events);

    const act = interact ? this.interaction(squad) : null;
    if (this.phase === "beacon") {
      if (act?.kind === "beacon") {
        this.working = true;
        this.beaconProgress = Math.min(1, this.beaconProgress + dt / M.beaconHoldSeconds);
        this.humIn -= dt;
        if (this.humIn <= 0) {
          events.push({ type: "beaconHum", at: { ...this.objective } });
          this.humIn = M.beaconHumEverySeconds;
        }
        if (this.beaconProgress >= 1) {
          this.phase = "extract";
          events.push({ type: "beaconDisabled", at: { ...this.objective } });
        }
      } else {
        this.humIn = 0; // the next touch hums right away
      }
    } else if (this.phase === "extract") {
      const alive = squad.members.filter((m) => m.alive);
      const inside = alive.filter((m) => dist(m.pos, this.extraction) <= M.extractRadiusM).length;
      if (inside === alive.length) return this.end(true, inside, squad, events);
      if (act?.kind === "extract") {
        this.extractProgress = Math.min(1, this.extractProgress + dt / M.extractHoldSeconds);
        if (this.extractProgress >= 1) return this.end(true, inside, squad, events);
      } else {
        this.extractProgress = 0;
      }
    }
    return events;
  }

  private end(success: boolean, survived: number, squad: Squad, events: MissionEvent[]) {
    this.phase = success ? "success" : "fail";
    this.result = { success, timeSeconds: this.time, survived, squadSize: squad.members.length };
    events.push({ type: "missionEnd", success });
    return events;
  }
}
