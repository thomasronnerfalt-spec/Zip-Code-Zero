// Mission definitions (M10, design update §5): one map, different objectives. Data-driven: a definition is a name,
// texts and a few numbers in tuning.missions; `planMission` places the mission's objects on a level.
import type { ProfileKind } from "../mapgen/profile";
import type { Level, Vec2 } from "../mapgen/types";
import { tuning } from "./tuning";

export type MissionType = "beacon" | "rescue" | "spire" | "hold" | "steal";
export const MISSION_TYPES: readonly MissionType[] = ["beacon", "rescue", "spire", "hold", "steal"];

export interface MissionDef {
  id: MissionType;
  name: string;
  /** Banner subtitle at mission start. */
  briefing: string;
  /** Compass label while the objective is open. */
  targetLabel: string;
}

export const MISSIONS: Record<MissionType, MissionDef> = {
  beacon: { id: "beacon", name: "Disable the Beacon", targetLabel: "BEACON", briefing: "Sneak in, hold E at the beacon, then get the squad to the extraction zone" },
  rescue: { id: "rescue", name: "Rescue", targetLabel: "PODS", briefing: "Neighbors are trapped in alien pods – hold E to free them and bring them to the extraction zone" },
  spire: { id: "spire", name: "Destroy the Spire", targetLabel: "SPIRE", briefing: "Plant charges on the alien spire (hold E), get clear before it blows, then extract" },
  hold: { id: "hold", name: "Hold the Line", targetLabel: "POSITION", briefing: "Reach the marked position and hold it against three alien waves" },
  steal: { id: "steal", name: "Steal the Tech", targetLabel: "DEVICE", briefing: "Grab the alien device (hold E) and get out – stay unseen for a stealth bonus" },
};

export const isMissionType = (s: unknown): s is MissionType => typeof s === "string" && (MISSION_TYPES as readonly string[]).includes(s);

type P = { x: number; z: number };
const toP = (v: Vec2): P => ({ x: v[0], z: v[1] });
const d2 = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** "Auto": the mission that fits the place (terrain profile), varied by seed. */
export function autoMission(level: Level): MissionType {
  const kind: ProfileKind = level.profile?.kind ?? "mixed";
  const list = tuning.profiles[kind].missions as readonly MissionType[];
  const h = Math.abs(Math.imul(level.meta.seed | 0, 2654435761) ^ Math.round(level.meta.lat * 1e4) ^ Math.round(level.meta.lon * 1e4));
  return list[h % list.length]!;
}

export interface MissionPlan {
  type: MissionType;
  objective: P;
  extraction: P;
  /** Rescue: pod positions (at alien nests, spread out). */
  pods: P[];
  /** Hold the Line: where the waves come from (the alien spawns farthest from the position). */
  waveSpawns: P[];
}

/** Place a mission's objects on a level. Deterministic (no RNG). */
export function planMission(level: Level, type: MissionType): MissionPlan {
  const { objective, extraction, aliens, player } = level.spawns;
  const plan: MissionPlan = { type, objective: toP(objective), extraction: toP(extraction), pods: [], waveSpawns: [] };
  if (type === "rescue") {
    // Farthest-point picks among the alien nests, starting next to the objective; not right at the player spawn.
    const cands = aliens.filter((a) => d2(a, player) >= 35);
    const pool = cands.length >= tuning.missions.rescue.pods ? cands : aliens;
    const picked: Vec2[] = [];
    const first = [...pool].sort((a, b) => d2(a, objective) - d2(b, objective))[0];
    if (first) picked.push(first);
    while (picked.length < tuning.missions.rescue.pods && picked.length < pool.length) {
      let best: Vec2 | null = null, bd = -1;
      for (const c of pool) {
        if (picked.includes(c)) continue;
        const m = Math.min(...picked.map((p) => d2(p, c)));
        if (m > bd) { bd = m; best = c; }
      }
      if (!best) break;
      picked.push(best);
    }
    plan.pods = picked.map(toP);
  }
  if (type === "hold") {
    plan.waveSpawns = [...aliens].sort((a, b) => d2(b, objective) - d2(a, objective)).slice(0, 6).map(toP);
    if (!plan.waveSpawns.length) plan.waveSpawns = [toP(extraction)];
  }
  return plan;
}
