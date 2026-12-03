import { tuning } from "../game/tuning";

// The dive from orbit onto the street (and back up). Pure timeline math – the renderer just applies each frame.

const F = tuning.flight;
const DEG = Math.PI / 180;

/** Camera above the level in local meters (same parameters as the gameplay CameraRig). */
export interface LocalPose { fx: number; fz: number; dist: number; pitch: number; yaw: number }

export type FlightPhase = "turn" | "dive" | "hover" | "land" | "lift" | "climb" | "done";

export interface FlightFrame {
  phase: FlightPhase;
  /** Camera altitude above ground, meters (drives the globe camera and the map fade). */
  altM: number;
  /** Point on the globe under the camera. */
  viewLat: number;
  viewLon: number;
  /** Opacity of the flat map layer (0 = globe only). */
  mapAlpha: number;
  /** Camera over the level (used once the map layer is visible). */
  local: LocalPose;
  /** Buildings 0 = flat in the map, 1 = fully risen. */
  rise: number;
  /** 1 = globe pushed aside for the start-screen panel, 0 = centred. */
  globeOffset: number;
  done: boolean;
}

export interface FlightOptions {
  kind: "dive" | "short" | "ascend";
  target: { lat: number; lon: number };
  /** Globe view at the start (dive). */
  from?: { lat: number; lon: number; altM: number };
  /** Where the active soldier spawns (dive / short). */
  spawn?: { x: number; z: number };
  /** Current gameplay camera (ascend). */
  fromPose?: LocalPose;
  /** < 1 = faster (phones). */
  timeFactor?: number;
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const smoothstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const logLerp = (a: number, b: number, t: number) => Math.exp(lerp(Math.log(a), Math.log(b), t));
const wrapDeg = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const wrapRad = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export const mapAlphaAt = (altM: number) => 1 - smoothstep(F.mapFadeEndM, F.mapFadeStartM, altM);
export const nadir = (altM: number): LocalPose => ({ fx: 0, fz: 0, dist: altM, pitch: 90 * DEG, yaw: 0 });
export const gameplayPose = (spawn: { x: number; z: number }): LocalPose =>
  ({ fx: spawn.x, fz: spawn.z, dist: tuning.camera.zoomStart, pitch: tuning.camera.pitchDeg * DEG, yaw: 0 });

export function lerpPose(a: LocalPose, b: LocalPose, t: number): LocalPose {
  return {
    fx: lerp(a.fx, b.fx, t), fz: lerp(a.fz, b.fz, t), dist: logLerp(a.dist, b.dist, t),
    pitch: lerp(a.pitch, b.pitch, t), yaw: a.yaw + wrapRad(b.yaw - a.yaw) * t,
  };
}

/** Camera position, look-at point and up vector for a local pose (up keeps the view's "forward" at the top). */
export function poseCamera(p: LocalPose) {
  const h = Math.cos(p.pitch) * p.dist;
  return {
    pos: { x: p.fx + Math.sin(p.yaw) * h, y: Math.sin(p.pitch) * p.dist, z: p.fz + Math.cos(p.yaw) * h },
    target: { x: p.fx, y: 0, z: p.fz },
    up: { x: -Math.sin(p.yaw), y: 0, z: -Math.cos(p.yaw) },
  };
}

interface Step { phase: FlightPhase; seconds: number }

export class Flight {
  private readonly steps: Step[];
  private i = 0;
  private t = 0;
  private hoverTime = 0;
  private last: FlightFrame;

  constructor(private readonly o: FlightOptions) {
    const k = o.timeFactor ?? 1;
    if (o.kind === "dive") this.steps = [{ phase: "turn", seconds: F.turnSeconds * k }, { phase: "dive", seconds: F.diveSeconds * k }, { phase: "hover", seconds: 0 }, { phase: "land", seconds: F.landSeconds * k }];
    else if (o.kind === "short") this.steps = [{ phase: "dive", seconds: F.shortDiveSeconds * k }, { phase: "hover", seconds: 0 }, { phase: "land", seconds: F.landSeconds * k }];
    else this.steps = [{ phase: "lift", seconds: F.ascendLiftSeconds * k }, { phase: "climb", seconds: F.ascendSeconds * k }];
    this.last = this.frame(this.steps[0]!.phase, 0);
  }

  /** The spawn is only known once the level is generated (during the flight). */
  setSpawn(spawn: { x: number; z: number }) { this.o.spawn = spawn; }

  get phase(): FlightPhase { return this.i < this.steps.length ? this.steps[this.i]!.phase : "done"; }
  /** Seconds spent waiting for the level at hover height. */
  get waited() { return this.hoverTime; }

  /** Advance; `ready` = the level is built (the flight hovers until it is). */
  update(dt: number, ready: boolean): FlightFrame {
    if (this.i >= this.steps.length) return { ...this.last, phase: "done", done: true };
    let step = this.steps[this.i]!;
    if (step.phase === "hover") {
      if (!ready) { this.hoverTime += dt; return (this.last = this.frame("hover", 0)); }
      this.i++;
      step = this.steps[this.i]!;
    }
    this.t += dt;
    if (this.t >= step.seconds) {
      this.t = 0;
      this.i++;
      this.last = this.frame(step.phase, 1);
      if (this.i >= this.steps.length) return { ...this.last, phase: "done", done: true };
      return this.last;
    }
    return (this.last = this.frame(step.phase, this.t / step.seconds));
  }

  private frame(phase: FlightPhase, s: number): FlightFrame {
    const o = this.o, tgt = o.target, e = easeInOut(s);
    const base = { phase, viewLat: tgt.lat, viewLon: tgt.lon, rise: 0, globeOffset: 0, done: false };
    const startAlt = o.kind === "short" ? F.shortStartAltM : o.from?.altM ?? F.globeAltM;
    switch (phase) {
      case "turn": {
        const from = o.from ?? { lat: tgt.lat, lon: tgt.lon, altM: startAlt };
        return { ...base, altM: startAlt, viewLat: lerp(from.lat, tgt.lat, e), viewLon: from.lon + wrapDeg(tgt.lon - from.lon) * e, mapAlpha: 0, local: nadir(startAlt), globeOffset: 1 - e };
      }
      case "dive": {
        const alt = logLerp(startAlt, F.hoverAltM, e);
        return { ...base, altM: alt, mapAlpha: mapAlphaAt(alt), local: nadir(alt) };
      }
      case "hover": {
        const alt = F.hoverAltM * (1 + 0.03 * Math.sin(this.hoverTime * 2)); // a gentle bob while scanning
        return { ...base, altM: alt, mapAlpha: 1, local: nadir(alt) };
      }
      case "land": {
        const pose = lerpPose(nadir(F.hoverAltM), gameplayPose(o.spawn ?? { x: 0, z: 0 }), e);
        return { ...base, altM: poseCamera(pose).pos.y, mapAlpha: 1, local: pose, rise: smoothstep(F.riseFrom, F.riseTo, s) };
      }
      case "lift": {
        const pose = lerpPose(o.fromPose ?? gameplayPose({ x: 0, z: 0 }), nadir(F.hoverAltM), e);
        return { ...base, altM: poseCamera(pose).pos.y, mapAlpha: 1, local: pose, rise: 1 - smoothstep(0.2, 0.85, s) };
      }
      case "climb": {
        const alt = logLerp(F.hoverAltM, o.from?.altM ?? F.globeAltM, e);
        return { ...base, altM: alt, mapAlpha: mapAlphaAt(alt), local: nadir(alt), globeOffset: smoothstep(0.6, 1, s) };
      }
      default:
        return { ...this.last, phase: "done", done: true };
    }
  }
}
