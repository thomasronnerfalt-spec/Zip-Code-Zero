import { MISSIONS, type MissionPlan, type MissionType } from "./missions";
import type { Squad } from "./squad";
import { tuning } from "./tuning";

type P = { x: number; z: number };

/** Work on the objective (type-specific), then get the squad out at the extraction zone. */
export type MissionPhase = "objective" | "extract" | "success" | "fail";

export type MissionEvent =
  | { type: "beaconHum"; at: P; radius: number } // working on an alien object makes it hum (a noise)
  | { type: "beaconDisabled"; at: P } // Beacon: the tense moment – nearby aliens are alerted
  | { type: "podOpened"; at: P; index: number } // Rescue: a neighbor is free and follows the squad
  | { type: "spirePlanted"; at: P; fuse: number } // Spire: charges set, get clear
  | { type: "spireDestroyed"; at: P } // Spire: the loud finale
  | { type: "waveStart"; wave: number; at: P } // Hold the Line
  | { type: "deviceTaken"; at: P } // Steal the Tech
  | { type: "objectiveDone"; at: P } // any type: extraction is open now
  | { type: "missionEnd"; success: boolean };

export interface Interaction { kind: "beacon" | "pod" | "spire" | "device" | "extract"; label: string; progress: number }

export interface MissionResult {
  type: MissionType;
  success: boolean;
  timeSeconds: number;
  survived: number; // soldiers who made it out (0 on fail)
  squadSize: number;
  /** Rescue: neighbors brought out. */
  rescued: number;
  /** Steal the Tech: never detected (no alien went on alert). */
  stealthBonus: boolean;
}

export interface Pod { pos: P; freed: boolean; progress: number }
/** A freed neighbor following the squad (Rescue). Never a target: aliens ignore them, the squad can't hit them. */
export interface Rescuee { pos: P; facing: number; path: [number, number][] | null; repathIn: number; moving: boolean; podIndex: number }

const M = tuning.mission, MS = tuning.missions;
const dist = (a: P, b: P) => Math.hypot(b.x - a.x, b.z - a.z);

/** Pure mission state machine. The session feeds it the squad and the E key and turns its events into noise/alerts. */
export class Mission {
  readonly type: MissionType;
  readonly objective: P;
  readonly extraction: P;
  phase: MissionPhase = "objective";
  /** Progress of the current hold-E objective (beacon, spire charges, device) 0..1. */
  progress = 0;
  extractProgress = 0; // 0..1 (only when leaving without everyone)
  time = 0;
  working = false; // E held on an objective this frame
  result: MissionResult | null = null;
  // Rescue
  readonly pods: Pod[];
  readonly rescued: Rescuee[] = [];
  // Spire
  planted = false;
  fuse = 0;
  // Hold the Line
  wave = 0; // 1-based once started
  waveTime = 0;
  breakTime = 0;
  /** Set by the session every tick: wave aliens still alive. */
  waveAlive = 0;
  // Steal
  carrying = false;
  /** Set by the session: an alien went on alert at some point. */
  detected = false;
  private humIn = 0;

  constructor(readonly plan: MissionPlan) {
    this.type = plan.type;
    this.objective = { ...plan.objective };
    this.extraction = { ...plan.extraction };
    this.pods = plan.pods.map((p) => ({ pos: { ...p }, freed: false, progress: 0 }));
  }

  get over() { return this.phase === "success" || this.phase === "fail"; }
  /** Old name (M6), still used by the HUD/beacon view. */
  get beaconProgress() { return this.progress; }
  get freedCount() { return this.pods.filter((p) => p.freed).length; }
  get def() { return MISSIONS[this.type]; }

  /** What the objective arrow points at. */
  get target(): P | null {
    if (this.phase === "extract") return this.extraction;
    if (this.phase !== "objective") return null;
    if (this.type === "rescue") return this.pods.find((p) => !p.freed)?.pos ?? this.extraction;
    return this.objective;
  }
  get targetLabel(): string { return this.phase === "extract" ? "EXTRACTION" : this.def.targetLabel; }

  objectiveText(): string {
    const pct = (v: number) => `${Math.round(v * 100)} %`;
    if (this.phase === "success") return "Mission complete";
    if (this.phase === "fail") return "Squad lost";
    if (this.phase === "extract") {
      if (this.type === "rescue") return `Get the neighbors to the extraction zone (${this.freedCount} freed)`;
      if (this.type === "steal") return this.detected ? "Device secured – get to the extraction zone" : "Device secured – get out unseen";
      return `${this.def.name}: done! Get to the extraction zone`;
    }
    switch (this.type) {
      case "beacon": return this.progress > 0 ? `Disable the alien beacon (${pct(this.progress)})` : "Disable the alien beacon";
      case "rescue": return `Free the trapped neighbors (${this.freedCount}/${MS.rescue.needed} needed, ${this.pods.length} pods)`;
      case "spire": return this.planted ? `Charges set – get clear! (${Math.ceil(this.fuse)} s)` : this.progress > 0 ? `Plant charges on the spire (${pct(this.progress)})` : "Plant charges on the alien spire";
      case "hold": {
        const waves = MS.hold.waves.length;
        if (!this.wave) return "Reach the marked position";
        if (this.breakTime > 0) return `Wave ${this.wave}/${waves} held – next wave in ${Math.ceil(this.breakTime)} s`;
        return `Hold the line – wave ${this.wave}/${waves} (${this.waveAlive} left, ${Math.max(0, Math.ceil(MS.hold.waveSeconds - this.waveTime))} s)`;
      }
      case "steal": return this.progress > 0 ? `Grab the alien device (${pct(this.progress)})` : "Grab the alien device – quietly";
    }
  }

  /** The E action available to the active soldier right now, if any. */
  interaction(squad: Squad): Interaction | null {
    const L = squad.leader;
    if (!L.alive || this.over) return null;
    const near = (p: P, r: number = MS.interactM) => dist(L.pos, p) <= r;
    if (this.phase === "extract" && near(this.extraction, M.extractRadiusM)) {
      const alive = squad.members.filter((m) => m.alive);
      const inside = alive.filter((m) => dist(m.pos, this.extraction) <= M.extractRadiusM).length;
      if (inside < alive.length) return { kind: "extract", label: `Hold E – extract now (${inside}/${alive.length} in zone)`, progress: this.extractProgress };
    }
    if (this.type === "rescue" && (this.phase === "objective" || this.phase === "extract")) {
      const pod = this.nearestPod(L.pos);
      if (pod && near(pod.pos)) return { kind: "pod", label: "Hold E – open the pod", progress: pod.progress };
    }
    if (this.phase !== "objective") return null;
    if (this.type === "beacon" && near(this.objective, M.beaconInteractM)) return { kind: "beacon", label: "Hold E – disable the beacon", progress: this.progress };
    if (this.type === "spire" && !this.planted && near(this.objective)) return { kind: "spire", label: "Hold E – plant charges on the spire", progress: this.progress };
    if (this.type === "steal" && near(this.objective)) return { kind: "device", label: "Hold E – grab the alien device", progress: this.progress };
    return null;
  }

  nearestPod(p: P): Pod | null {
    let best: Pod | null = null, bd = Infinity;
    for (const pod of this.pods) {
      if (pod.freed) continue;
      const d = dist(p, pod.pos);
      if (d < bd) { bd = d; best = pod; }
    }
    return best;
  }

  update(dt: number, squad: Squad, interact: boolean): MissionEvent[] {
    const events: MissionEvent[] = [];
    if (this.over) return events;
    this.time += dt;
    this.working = false;

    if (squad.allDead) return this.end(false, 0, squad, events);

    const act = interact ? this.interaction(squad) : null;
    const hum = (at: P, radius: number) => {
      this.humIn -= dt;
      if (this.humIn <= 0 && radius > 0) {
        events.push({ type: "beaconHum", at: { ...at }, radius });
        this.humIn = M.beaconHumEverySeconds;
      }
    };
    const done = () => { this.phase = "extract"; events.push({ type: "objectiveDone", at: { ...this.objective } }); };
    if (!act || act.kind === "extract") this.humIn = 0; // the next touch hums right away

    if (act?.kind === "pod") {
      const pod = this.nearestPod(squad.leader.pos)!;
      this.working = true;
      pod.progress = Math.min(1, pod.progress + dt / MS.rescue.freeSeconds);
      hum(pod.pos, MS.rescue.humNoiseM);
      if (pod.progress >= 1) {
        pod.freed = true;
        const index = this.pods.indexOf(pod);
        this.rescued.push({ pos: { ...pod.pos }, facing: 0, path: null, repathIn: 0, moving: false, podIndex: index });
        events.push({ type: "podOpened", at: { ...pod.pos }, index });
        if (this.phase === "objective" && this.freedCount >= Math.min(MS.rescue.needed, this.pods.length)) done();
      }
    }

    if (this.phase === "objective") {
      if (act?.kind === "beacon") {
        this.working = true;
        this.progress = Math.min(1, this.progress + dt / M.beaconHoldSeconds);
        hum(this.objective, M.beaconHumNoiseM);
        if (this.progress >= 1) {
          events.push({ type: "beaconDisabled", at: { ...this.objective } });
          done();
        }
      } else if (act?.kind === "spire") {
        this.working = true;
        this.progress = Math.min(1, this.progress + dt / MS.spire.plantSeconds);
        hum(this.objective, MS.spire.humNoiseM);
        if (this.progress >= 1) {
          this.planted = true;
          this.fuse = MS.spire.fuseSeconds;
          events.push({ type: "spirePlanted", at: { ...this.objective }, fuse: this.fuse });
        }
      } else if (act?.kind === "device") {
        this.working = true;
        this.progress = Math.min(1, this.progress + dt / MS.steal.grabSeconds);
        if (this.progress >= 1) {
          this.carrying = true;
          events.push({ type: "deviceTaken", at: { ...this.objective } });
          done();
        }
      }
      if (this.type === "spire" && this.planted) {
        this.fuse -= dt;
        if (this.fuse <= 0) {
          this.fuse = 0;
          events.push({ type: "spireDestroyed", at: { ...this.objective } });
          done();
        }
      }
      if (this.type === "hold") this.updateHold(dt, squad, events, done);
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

  /** Someone on the position? Waves only count down while the line is held. */
  holding(squad: Squad) {
    return squad.members.some((m) => m.alive && dist(m.pos, this.objective) <= MS.hold.radiusM);
  }

  private updateHold(dt: number, squad: Squad, events: MissionEvent[], done: () => void) {
    const H = MS.hold;
    const startWave = () => {
      this.wave++;
      this.waveTime = 0;
      this.breakTime = 0;
      events.push({ type: "waveStart", wave: this.wave, at: { ...this.objective } });
    };
    if (!this.wave) {
      if (this.holding(squad)) startWave();
      return;
    }
    if (this.breakTime > 0) {
      this.breakTime -= dt;
      if (this.breakTime <= 0) startWave();
      return;
    }
    if (this.holding(squad)) this.waveTime += dt;
    // a wave is over when it's beaten, or survived for waveSeconds on the position
    if ((this.waveAlive === 0 && this.waveTime > 1) || this.waveTime >= H.waveSeconds) {
      if (this.wave >= H.waves.length) done();
      else this.breakTime = H.breakSeconds;
    }
  }

  private end(success: boolean, survived: number, squad: Squad, events: MissionEvent[]) {
    this.phase = success ? "success" : "fail";
    this.result = {
      type: this.type, success, timeSeconds: this.time, survived, squadSize: squad.members.length,
      rescued: success ? this.rescued.length : 0, stealthBonus: success && this.type === "steal" && !this.detected,
    };
    events.push({ type: "missionEnd", success });
    return events;
  }
}
