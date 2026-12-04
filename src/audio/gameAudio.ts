import type { GameEvent, GameSession } from "../game/session";
import type { SoldierId } from "../game/squad";
import { BLOCK_SIGHT, ROAD } from "../mapgen/grid";
import { lineOfSight } from "../mapgen/pathfind";
import type { AudioEngine, Voice } from "./engine";
import { SOUNDS, type SoundDef, type SoundId } from "./manifest";
import { MusicDirector, spatial, type MusicScene, type Threat } from "./mix";

type P = { x: number; z: number };
const WEAPON_SOUND: Record<SoldierId, SoundId> = { hawk: "wpn.longbow", brick: "wpn.rk7", ghost: "wpn.hush" };

/**
 * Turns what happens in the game into sound: positional one-shots (muffled behind buildings), alien chatter and
 * footsteps even while the aliens are hidden (sound = early warning), squad state changes, mission loops,
 * place-based ambience and the adaptive music. Also the globe/dive sounds.
 */
export class GameAudio {
  private session: GameSession | null = null;
  private listener: P = { x: 0, z: 0 };
  private yaw = 0;
  private readonly music = new MusicDirector(10);
  private scene: MusicScene | "flight" = "menu";
  private threat: Threat = "hidden";
  private loops: Partial<Record<"wind" | "water" | "beacon" | "work" | "space" | "ship", Voice | null>> = {};
  private alienChatter: number[] = [];
  private alienStep: number[] = [];
  private squadStep: number[] = [];
  private prev: { hp: number; alive: boolean; reloading: boolean }[] = [];
  private ambIn = 8;
  private profile = { water: false, green: false };
  private muffleIn = 0;
  private flightPhase = "";
  private rnd = Math.random;

  constructor(private readonly engine: AudioEngine) {}

  // ------------------------------------------------------------ scenes
  setScene(scene: MusicScene | "flight") {
    this.scene = scene;
    if (scene === "menu" || scene === "flight") this.ensureLoop("space", "globe.space", 0.8);
    else this.stopLoop("space");
    if (scene !== "flight") this.stopLoop("ship");
  }

  attach(s: GameSession) {
    this.detach();
    this.session = s;
    this.alienChatter = s.aliens.map(() => 2 + this.rnd() * 8);
    this.alienStep = s.aliens.map(() => this.rnd() * 0.5);
    this.squadStep = s.squad.members.map(() => 0);
    this.prev = s.squad.members.map((m) => ({ hp: m.hp, alive: m.alive, reloading: m.reloadLeft > 0 }));
    // ambience from the place: water nearby? lots of green?
    const area = (k: string) => s.level.areas.filter((a) => a.kind === k).length;
    this.profile = { water: area("water") > 0, green: area("park") + area("grass") + area("forest") >= 3 };
    this.ambIn = 4 + this.rnd() * 6;
  }

  detach() {
    for (const k of ["wind", "water", "beacon", "work"] as const) this.stopLoop(k);
    this.session = null;
  }

  private ensureLoop(k: keyof GameAudio["loops"], id: SoundId, gain = 1) {
    if (this.loops[k]) return this.loops[k]!;
    const v = this.engine.loop(id, { gain });
    this.loops[k] = v;
    return v;
  }
  private stopLoop(k: keyof GameAudio["loops"]) {
    this.loops[k]?.stop(0.6);
    this.loops[k] = null;
  }

  // ------------------------------------------------------------ helpers
  private blocked(p: P) {
    const g = this.session?.grid;
    return !!g && !lineOfSight(g, [this.listener.x, this.listener.z], [p.x, p.z], BLOCK_SIGHT);
  }

  /** Positional one-shot at a world point. */
  at(id: SoundId, p: P, gain = 1) {
    const def = SOUNDS[id] as SoundDef;
    const s = spatial(this.listener, this.yaw, p, def.range ?? 60);
    if (s.gain < 0.02) return;
    this.engine.play(id, { gain: s.gain * gain, pan: s.pan, muffled: s.dist > 3 && this.blocked(p), rate: 0.94 + this.rnd() * 0.12 });
  }

  ui(id: SoundId) { this.engine.play(id); }

  // ------------------------------------------------------------ game events
  event(ev: GameEvent) {
    const s = this.session;
    if (!s) return;
    switch (ev.type) {
      case "squadShot": if (ev.shot.shooterId) this.at(WEAPON_SOUND[ev.shot.shooterId as SoldierId], ev.shot.origin); break;
      case "alienHit": this.at("alien.hit", ev.at); break;
      case "alienKilled": this.at("alien.death", ev.at); break;
      case "takedown": this.at("sq.takedown", ev.at, ev.silent ? 0.5 : 1); break;
      case "shot": this.at("drone.shot", ev.from); break;
      case "smash": this.at("brute.smash", ev.at); break;
      case "call": this.at(s.aliens[ev.alienId]?.kind === "brute" ? "brute.roar" : "drone.shriek", ev.at); break;
      case "suspicious": { const a = s.aliens[ev.alienId]; if (a) this.at(a.kind === "brute" ? "brute.grunt" : "drone.query", a.pos); break; }
      case "throw": this.at("sq.throw", ev.from); if (ev.kind === "charge") this.at("sq.arm", ev.from); break;
      case "beep": this.at("sq.beep", ev.at); break;
      case "explosion": this.at("sq.explosion", ev.at); break;
      case "beaconDisabled":
        this.at("mission.beaconDown", ev.at, 1.2);
        this.engine.play("sting.objective");
        this.stopLoop("beacon");
        break;
      case "objectiveDone": if (s.mission.type !== "beacon") this.engine.play("sting.objective"); break;
      case "podOpened": this.at("mission.beaconDown", ev.at, 0.6); break;
      case "spireDestroyed": this.at("sq.explosion", ev.at, 1.5); this.stopLoop("beacon"); break;
      case "waveStart": this.engine.play("sting.spotted"); break;
      case "missionEnd":
        this.engine.play(ev.success ? "sting.victory" : "sting.defeat");
        if (ev.success) this.engine.play("mission.extract");
        break;
      default: break;
    }
  }

  // ------------------------------------------------------------ per frame
  /** listener = active soldier, yaw = camera yaw. While paused only loops are kept up to date. */
  update(dt: number, listener: P, yaw: number, paused: boolean) {
    this.listener = listener;
    this.yaw = yaw;
    const s = this.session;
    const threat: Threat = s && !s.mission.over ? s.alertLevel() : "hidden";
    if (s && threat === "alert" && this.threat !== "alert") this.engine.play("sting.spotted");
    this.threat = threat;
    const scene: MusicScene = this.scene === "flight" ? "off" : this.scene;
    this.engine.setMusic(this.music.update(dt, scene, threat));
    if (!s) return;

    // loops: wind (+ water), the beacon hum (positional), the hold-E work buzz
    this.ensureLoop("wind", "amb.wind");
    if (this.profile.water) this.ensureLoop("water", "amb.water", 0.7);
    const M = s.mission;
    this.muffleIn -= dt;
    if (M.phase === "objective" && (M.type === "beacon" || M.type === "spire")) {
      const sp = spatial(listener, yaw, M.objective, SOUNDS["alien.beaconHum"].range);
      const v = this.ensureLoop("beacon", "alien.beaconHum", 0);
      const muffled = this.muffleIn <= 0 ? this.blocked(M.objective) : undefined;
      v?.set({ gain: sp.gain * (M.working ? 1.6 : 1), pan: sp.pan, ...(muffled === undefined ? {} : { muffled }) });
    } else this.stopLoop("beacon");
    if (this.muffleIn <= 0) this.muffleIn = 0.3;
    if (M.working && !paused) this.ensureLoop("work", "mission.work");
    else this.stopLoop("work");
    if (paused) return;

    // squad: footsteps, hurt / downed, reload
    s.squad.members.forEach((m, i) => {
      const p = this.prev[i]!;
      if (m.hp < p.hp && m.alive) this.at("sq.hurt", m.pos);
      if (p.alive && !m.alive) { this.at("sq.downed", m.pos); this.engine.play("sting.down"); }
      const reloading = m.reloadLeft > 0;
      if (reloading && !p.reloading) this.at("wpn.reload", m.pos, 0.8);
      this.prev[i] = { hp: m.hp, alive: m.alive, reloading };
      if (!m.alive || !m.moving) { this.squadStep[i] = 0; return; }
      this.squadStep[i]! -= dt;
      if (this.squadStep[i]! > 0) return;
      this.squadStep[i] = m.crouched ? 0.6 : 0.42;
      const road = (s.grid.flagsAt(m.pos.x, m.pos.z) & ROAD) !== 0;
      this.at(m.crouched ? "sq.stepCrouch" : road ? "sq.step" : "sq.stepGrass", m.pos, i === s.squad.active ? 1 : 0.6);
    });

    // aliens: chatter and footsteps – audible even when you can't see them
    s.aliens.forEach((a, i) => {
      if (!a.alive) return;
      this.alienChatter[i]! -= dt;
      if (this.alienChatter[i]! <= 0) {
        this.alienChatter[i] = (a.kind === "brute" ? 6 : 4) + this.rnd() * 6;
        if (a.state !== "alert") this.at(a.kind === "brute" ? "brute.growl" : "drone.chirp", a.pos);
      }
      if (!a.moving) return;
      this.alienStep[i]! -= dt;
      if (this.alienStep[i]! <= 0) {
        this.alienStep[i] = a.kind === "brute" ? 0.62 : 0.36;
        this.at(a.kind === "brute" ? "brute.step" : "drone.step", a.pos);
      }
    });

    // distant city life (or the lack of it)
    this.ambIn -= dt;
    if (this.ambIn <= 0) {
      this.ambIn = 7 + this.rnd() * 10;
      const pool: SoundId[] = ["amb.alarm", "amb.siren", "amb.creak", "amb.radio"];
      if (this.profile.green) pool.push("amb.birds", "amb.birds");
      const id = pool[Math.floor(this.rnd() * pool.length)]!;
      if (id === "amb.creak" || id === "amb.radio") {
        const ang = this.rnd() * Math.PI * 2, d = 15 + this.rnd() * 25;
        this.at(id, { x: listener.x + Math.sin(ang) * d, z: listener.z + Math.cos(ang) * d });
      } else {
        this.engine.play(id, { pan: this.rnd() * 1.4 - 0.7, gain: 0.6 + this.rnd() * 0.4 });
      }
    }
  }

  // ------------------------------------------------------------ globe / dive
  flight(phase: string, altM: number) {
    if (phase !== this.flightPhase) {
      if (phase === "dive" || phase === "climb") this.engine.play("globe.whoosh", { gain: phase === "climb" ? 0.7 : 1 });
      if (phase === "land") this.engine.play("globe.land", { gain: 0.7 });
      this.flightPhase = phase;
    }
    const space = this.loops.space;
    space?.set({ gain: Math.min(1, Math.max(0, (altM - 50_000) / 500_000)) * 0.8 });
    const ship = altM < 40_000 ? this.ensureLoop("ship", "globe.shipHum", 0) : null;
    ship?.set({ gain: Math.max(0, 1 - Math.abs(Math.log10(Math.max(altM, 50)) - 2.8) / 1.6) * 0.9 });
    if (altM >= 40_000) this.stopLoop("ship");
  }
}
