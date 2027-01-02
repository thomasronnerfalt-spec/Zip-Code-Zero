import { makeTerrain, type Relief } from "./mapgen/elevation";
import { isDifficulty, type Difficulty } from "./game/difficulty";
import { ROAD } from "./mapgen/grid";
import { loadRelief } from "./platform/terrainLoader";
import "./ui/style.css";
import { Group, PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from "three";
import { Stage } from "./render/stage";
import { buildLevelView, type LevelView } from "./render/levelScene";
import { pickMood } from "./render/mood";
import { SquadView } from "./render/squadView";
import { AlienView } from "./render/alienView";
import { VisionCones } from "./render/visionCones";
import { Effects } from "./render/effects";
import { OrderView } from "./render/orderView";
import { MissionView } from "./render/missionView";
import { MISSIONS, autoMission, isMissionType, type MissionType } from "./game/missions";
import { SIM_DT, Sim, type Command } from "./sim/sim";
import { ReplayPlayer, makeReplay, type Replay } from "./sim/replay";
import { showEndScreen, type EndCampaign } from "./ui/endScreen";
import { loadCampaign, newCampaign, playable, recordWin, saveCampaign, unlock, unlockChoices, type CampaignState } from "./game/campaign";
import { showCampaignMap } from "./ui/campaignMap";
import { parseTileId, type WorldTile } from "./mapgen/worldTiles";
import { FEATURED, showStartScreen, type LocationChoice, type StartScreen } from "./ui/startScreen";
import { showFlightStatus, type FlightStatus } from "./ui/flightStatus";
import { Earth } from "./render/earth";
import { MapLayer } from "./render/mapLayer";
import { pickTileProvider } from "./render/tiles";
import { GlobeControls } from "./intro/globeControls";
import { Flight, poseCamera } from "./intro/flight";
import { AudioEngine } from "./audio/engine";
import { GameAudio } from "./audio/gameAudio";
import { showAudioPanel } from "./ui/audioPanel";
import { showLoadingScreen } from "./ui/loadingScreen";
import { showHud, type Hud } from "./ui/hud";
import { showMinimap, type Minimap } from "./ui/minimap";
import { showSquadPanel, type SquadPanel } from "./ui/squadPanel";
import { tuning } from "./game/tuning";
import { GameSession, type GameEvent } from "./game/session";
import type { Squad } from "./game/squad";
import { generateLevel, type GenerateStats } from "./mapgen/generate";
import { ENRICH_BASE, enrichmentCredit, loadEnrichment, MIN_CONFIDENCE, type Enrichment } from "./mapgen/enrich";
import { fetchOverpass, roundCoord } from "./mapgen/net/overpass";
import { searchPlaces } from "./mapgen/net/nominatim";
import { trimOsm } from "./mapgen/trim";
import type { Level, OverpassResponse } from "./mapgen/types";
import { IdbCache } from "./platform/idbCache";

type P = { x: number; z: number };
type DebugInfo = {
  /** Buildings drawn with realism-pipeline data (render only). */
  enriched?: number;
  /** Measured green share of the level (realism enrichment), if any. */
  green?: number;
  state: "start" | "loading" | "flying" | "playing" | "ended" | "error";
  replay?: () => Replay | null;
  replayState?: () => { tick: number; ticks: number; speed: number; done: boolean } | null;
  startReplay?: (r: Replay) => void;
  fps: number;
  frames: number;
  level?: { name: string; stats: GenerateStats; drawCalls: number; triangles: number };
  setCameraDistance?: (d: number) => void;
  teleport?: (x: number, z: number) => void;
  packSpot?: (id: string) => { x: number; z: number; count: number } | null;
  campaign?: () => { state: CampaignState | null; tile: string | null; here: string | null; homeTile: WorldTile | null };
  forceWin?: () => void;
  cameraYaw?: () => number;
  squad?: () => ReturnType<Squad["snapshot"]> | null;
  aliens?: () => {
    alive: number; total: number; nearest: P | null; alertLevel: string;
    list: { id: number; kind: string; x: number; z: number; facing: number; state: string; awareness: number; visible: boolean; alive: boolean }[];
  };
  damage?: (i: number, hp: number) => void;
  /** Test hook: aim the active soldier at a world point and hold the trigger (null = release). */
  fireAt?: (p: P | null) => void;
  /** Test hook: move/turn an alien (and make it stand still there). */
  placeAlien?: (id: number, x: number, z: number, facing: number) => void;
  stats?: () => GameSession["stats"] | null;
  /** Test hook: a walkable point near (x, z) with a clear straight line of `len` m in some direction, and that direction. */
  openSpot?: (len: number) => { x: number; z: number; dx: number; dz: number } | null;
  mission?: () => { type: string; freed: number; pods: P[]; wave: number; planted: boolean; carrying: boolean; phase: string; beaconProgress: number; extractProgress: number; time: number; paused: boolean; result: unknown; objective: P; extraction: P } | null;
  /** Test hook: remove every alien (to test the mission flow on its own). */
  clearAliens?: () => void;
  /** Test hook: tactical-pause orders (same as right-click / clicking an alien while paused). */
  orderMove?: (i: number, x: number, z: number, append?: boolean) => boolean;
  orderTarget?: (i: number, alienId: number | null) => void;
  /** Test hook: put soldier i at (x, z). */
  placeSoldier?: (i: number, x: number, z: number) => void;
  /** Test hook: bridges in the level (line, deck height) and the drawn height of soldier i. */
  bridges?: () => { line: [number, number][]; deckM: number; kind: string }[];
  soldierY?: (i: number) => number;
  /** Test hook: tilt the camera like a right-drag of `dyPx` pixels (negative = toward the horizon). */
  tilt?: (dyPx: number) => void;
  /** Test hook: audio engine state. */
  audio?: () => ReturnType<AudioEngine["debug"]>;
  /** Test hook: the current flight (null when not flying). */
  flight?: () => { phase: string; kind: string; ready: boolean } | null;
  /** Test hook: the globe's view. */
  globeView?: () => { lat: number; lon: number; altM: number };
  /** Test hook: the share link for the current level. */
  shareLink?: () => string;
  /** Dev hook: static scene budget (meshes ≈ draw calls before culling, triangles incl. instances). */
  /** Lighting mood of the current level (render only). */
  mood?: string;
  difficulty?: string;
  sceneBudget?: () => { meshes: number; triangles: number; instances: number };
  /** Dev hook: a walkable point on the bank next to water (for water screenshots), or null. */
  waterSpot?: () => { x: number; z: number } | null;
};
declare global {
  interface Window { __zcz: DebugInfo }
}

const debug: DebugInfo = (window.__zcz = { state: "start", fps: 0, frames: 0 });
const ui = document.getElementById("ui")!;
const stage = new Stage(document.getElementById("viewport")!);
const cache = new IdbCache();

// ---------------------------------------------------------------- audio
// Nothing plays before the first click/key (autoplay rules); after that the engine runs for the whole session.
const audio = new AudioEngine();
const sound = new GameAudio(audio);
const audioUi = showAudioPanel(document.getElementById("ui")!, audio, { get: () => stage.post.settings, set: (s) => stage.post.apply(s) });
const unlockAudio = () => { audio.unlock(); };
window.addEventListener("pointerdown", unlockAudio, { capture: true });
window.addEventListener("keydown", unlockAudio, { capture: true });
window.addEventListener("keydown", (e) => {
  if (e.code !== "KeyM" || e.repeat || e.target instanceof HTMLInputElement) return;
  audio.toggleMute();
  audioUi.refresh();
});
document.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest?.("button")) sound.ui("ui.click"); });

// Fixtures are bundled as lazy chunks for the dev menu.
const fixtureModules = import.meta.glob<{ default: OverpassResponse & { meta: { lat: number; lon: number; name?: string } } }>("/fixtures/*.json");
const fixtureNames = Object.keys(fixtureModules).map((p) => p.replace(/^.*\/(.*)\.json$/, "$1")).sort();

// ---------------------------------------------------------------- state
let view: LevelView | null = null;
let level: Level | null = null;
let game: GameSession | null = null;
/** The fixed-step simulation that owns `game` – every player action goes through sim.send(). */
let sim: Sim | null = null;
/** Watching a replay instead of playing (?replay=… or a dropped replay file). */
let replayPlayer: ReplayPlayer | null = null;
let pendingReplay: Replay | null = null;
let replaySpeed = 1, replayAcc = 0;
const send = (c: Command) => (sim && !replayPlayer ? sim.send(c) : false);
let hud: Hud | null = null;
let minimap: Minimap | null = null;
let panel: SquadPanel | null = null;
let squadView: SquadView | null = null;
let alienView: AlienView | null = null;
let cones: VisionCones | null = null;
let effects: Effects | null = null;
let orders: OrderView | null = null;
let missionView: MissionView | null = null;
/** Mission picked on the start screen or in the link (?mission=): "auto" = what fits the place. */
// realism enrichment: ?enrich=0 shows the plain level (for side-by-side checks); ?enrichBase=… points at another copy
const enrichOn = new URLSearchParams(location.search).get("enrich") !== "0";
const enrichBase = new URLSearchParams(location.search).get("enrichBase") ?? ENRICH_BASE;
/** Difficulty picked on the start screen or in the link (?diff=); remembered between visits. */
let difficulty: Difficulty = (() => {
  const d = new URLSearchParams(location.search).get("diff") ?? (() => { try { return localStorage.getItem("zcz.difficulty"); } catch { return null; } })();
  return isDifficulty(d) ? d : "normal";
})();
let missionChoice: string = (() => { const m = new URLSearchParams(location.search).get("mission"); return isMissionType(m) ? m : "auto"; })();
let closeEnd: (() => void) | null = null;
/** M11: the campaign (localStorage) and the tile the current level counts for (null = free play). */
let campaign: CampaignState | null = loadCampaign();
let campaignTile: string | null = null;
let paused = false;
let endIn = -1; // seconds until the end screen shows (lets the last effects play)
/** What is on screen now – for Retry and the share link. */
type TerrainRelief = Pick<Relief, "stepM" | "heights" | "reliefM">;
let current: { data: OverpassResponse; o: { lat: number; lon: number; sizeM: number; name: string }; seed: number; mission: MissionType; difficulty: Difficulty; ref: Replay["level"]; relief?: TerrainRelief; enrichment?: Enrichment } | null = null;
const world = new Group();
const keys = new Set<string>();
let firing = false;
let playing = false;
let conesOn = true;
let debugAim: P | null = null;

debug.setCameraDistance = (d) => stage.rig.setDistance(d, true);
debug.cameraYaw = () => stage.rig.yawRad;
debug.teleport = (x, z) => {
  if (!game) return;
  game.squad.members.forEach((m, i) => { m.pos.x = x + (i ? (i === 1 ? -1.5 : 1.5) : 0); m.pos.z = z + (i ? 2 : 0); m.path = null; if (m.holdPos) m.holdPos = { ...m.pos }; });
  stage.rig.snapTo(new Vector3(x, 0, z));
};
debug.squad = () => game?.squad.snapshot() ?? null;
debug.campaign = () => ({ state: campaign, tile: campaignTile, here: level?.meta.tileId ?? null, homeTile: campaign ? parseTileId(campaign.home) : null });
/** Test hook: end the current mission as a win (the end screen follows like a real win). */
debug.forceWin = () => {
  const M = game?.mission as unknown as { phase: string; result: unknown; type: string; time: number } | undefined;
  if (!M || !game) return;
  M.phase = "success";
  M.result = { type: M.type, success: true, timeSeconds: M.time, survived: game.squad.members.length, squadSize: game.squad.members.length, rescued: 0, stealthBonus: false };
};
/** A walkable spot next to the building cluster with the most buildings of a style pack (style screenshots). */
debug.packSpot = (id) => {
  if (!game || !view || !level) return null;
  const bs = level.buildings.map((b, i) => ({ b, i })).filter(({ i }) => view!.stylePacks[i] === id);
  let best: { x: number; z: number } | null = null, bestN = -1;
  for (const { b } of bs) {
    const c = b.polygon[0]!;
    if (Math.max(Math.abs(c[0]), Math.abs(c[1])) > level.meta.sizeM * 0.33) continue; // keep shots away from the barrier
    const n = bs.filter(({ b: o }) => Math.hypot(o.polygon[0]![0] - c[0], o.polygon[0]![1] - c[1]) < 45).length;
    if (n > bestN) { bestN = n; best = { x: c[0], z: c[1] }; }
  }
  if (!best) return null;
  // stand on the nearest street (not in a garden behind the houses, where they would fade out for the x-ray)
  for (const onRoad of [true, false]) for (let r = 0; r < 40; r += 1) for (let k = 0; k < 12; k++) {
    const x = best.x + Math.sin(k * 0.52) * r, z = best.z + Math.cos(k * 0.52) * r;
    if (game.grid.walkableAt(x, z) && (!onRoad || game.grid.flagsAt(x, z) & ROAD)) return { x, z, count: bs.length };
  }
  return null;
};
debug.damage = (i, hp) => game?.squad.damage(i, hp);
debug.fireAt = (p) => { debugAim = p; };
debug.stats = () => game?.stats ?? null;
debug.placeAlien = (id, x, z, facing) => {
  const a = game?.aliens[id];
  if (!a) return;
  a.pos = { x, z };
  a.home = { x, z };
  a.route = [{ x, z }];
  a.facing = facing;
  a.waitFor = 999;
  a.path = null;
};
debug.openSpot = (len) => {
  if (!game) return null;
  const g = game.grid, L = game.squad.leader;
  for (let r = 0; r < 120; r += 2) {
    for (let k = 0; k < 16; k++) {
      const ang = (k / 16) * Math.PI * 2;
      const x = L.pos.x + Math.sin(ang) * r, z = L.pos.z + Math.cos(ang) * r;
      for (let j = 0; j < 4; j++) {
        const dx = [1, -1, 0, 0][j]!, dz = [0, 0, 1, -1][j]!;
        let ok = true;
        for (let s = -1.5; s <= len + 1.5 && ok; s += 0.5) for (const o of [-1.2, 0, 1.2]) if (!g.walkableAt(x + dx * s + dz * o, z + dz * s + dx * o)) ok = false;
        if (ok) return { x, z, dx, dz };
      }
    }
  }
  return null;
};
debug.mission = () => game ? {
  type: game.mission.type, freed: game.mission.freedCount, pods: game.mission.pods.map((p) => p.pos), wave: game.mission.wave, planted: game.mission.planted, carrying: game.mission.carrying,
  phase: game.mission.phase, beaconProgress: +game.mission.beaconProgress.toFixed(3), extractProgress: +game.mission.extractProgress.toFixed(3),
  time: +game.mission.time.toFixed(2), paused, result: game.mission.result, objective: game.mission.objective, extraction: game.mission.extraction,
} : null;
debug.clearAliens = () => game?.aliens.forEach((a) => { a.alive = false; a.deadFor = 99; });
debug.orderMove = (i, x, z, append = false) => send({ c: "orderMove", i, x, z, append });
debug.orderTarget = (i, id) => { send({ c: "orderTarget", i, id }); };
/** The current run as a replay (level + seeds + mission + command log). */
debug.replay = () => sim && current ? makeReplay(sim, current.ref) : null;
debug.replayState = () => replayPlayer ? { tick: replayPlayer.sim.tick, ticks: replayPlayer.replay.ticks, speed: replaySpeed, done: replayPlayer.done } : null;
debug.placeSoldier = (i, x, z) => {
  const m = game?.squad.members[i];
  if (!m) return;
  m.pos.x = x; m.pos.z = z; m.path = null; m.orders = [];
  if (m.holdPos) m.holdPos = { x, z };
};
debug.shareLink = () => shareLink();
debug.waterSpot = () => {
  if (!level || !game) return null;
  const grid = game.grid;
  const half = level.meta.sizeM / 2 - 30;
  for (const a of level.areas) {
    if (a.kind !== "water") continue;
    const r = a.polygon;
    for (let i = 0; i < r.length; i++) {
      const p = r[i]!, q = r[(i + 1) % r.length]!, len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 12) continue;
      const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2, nx = -(q[1] - p[1]) / len, nz = (q[0] - p[0]) / len;
      if (Math.abs(mx) > half || Math.abs(mz) > half) continue;
      for (const sgn of [1, -1]) {
        const x = mx + nx * 5 * sgn, z = mz + nz * 5 * sgn, ix = grid.cellX(x), iz = grid.cellZ(z);
        if (grid.inBounds(ix, iz) && grid.flags[grid.idx(ix, iz)] === 0 && grid.buildingId[grid.idx(ix, iz)] === -1) return { x, z };
      }
    }
  }
  return null;
};
debug.sceneBudget = () => {
  let meshes = 0, triangles = 0, instances = 0;
  stage.scene.traverseVisible((o) => {
    const m = o as import("three").Mesh;
    if (!m.isMesh || !m.geometry) return;
    const n = (m as unknown as import("three").InstancedMesh).isInstancedMesh ? (m as unknown as import("three").InstancedMesh).count : 1;
    const g = m.geometry; const tri = (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3;
    meshes++; instances += n; triangles += tri * n;
  });
  return { meshes, triangles: Math.round(triangles), instances };
};
debug.bridges = () => (level?.roads ?? []).filter((r) => r.bridge).map((r) => ({ line: r.line, deckM: r.bridge!.deckM, kind: r.kind }));
// height above the ground under the soldier (deck height when on a bridge)
debug.soldierY = (i) => { const m = game?.squad.members[i]; return m && squadView && view ? squadView.stand.last(m) - view.ground(m.pos.x, m.pos.z) : 0; };
debug.tilt = (dy) => stage.rig.orbit(0, dy);
debug.aliens = () => {
  const aliens = game?.aliens ?? [];
  const L = game?.squad.leader;
  let nearest: P | null = null, best = Infinity;
  for (const a of aliens) {
    if (!a.alive || !L) continue;
    const d = Math.hypot(a.pos.x - L.pos.x, a.pos.z - L.pos.z);
    if (d < best) { best = d; nearest = { ...a.pos }; }
  }
  return {
    alive: aliens.filter((a) => a.alive).length, total: aliens.length, nearest, alertLevel: game?.alertLevel() ?? "hidden",
    list: aliens.map((a) => ({ id: a.id, kind: a.kind, x: a.pos.x, z: a.pos.z, facing: a.facing, state: a.state, awareness: +a.awareness.toFixed(2), visible: a.visible, alive: a.alive })),
  };
};

function clearSession() {
  closeEnd?.();
  closeEnd = null;
  paused = false;
  endIn = -1;
  hud?.setPaused(false);
  orders?.dispose();
  orders = null;
  missionView?.dispose();
  missionView = null;
  panel?.remove();
  panel = null;
  minimap?.remove();
  minimap = null;
  for (const v of [squadView, alienView, cones, effects]) v?.dispose();
  squadView = null;
  alienView = null;
  cones = null;
  effects = null;
  game = null;
  sim = null;
  replayPlayer = null;
  debugAim = null;
}

// ---------------------------------------------------------------- share links
/** ?lat=&lon=&size=&seed=&name= – opens straight into that level (the globe dive comes in M7). */
function shareLink(): string {
  const u = new URL(location.href);
  u.search = "";
  u.hash = "";
  if (current) {
    const { o, seed } = current;
    u.searchParams.set("lat", String(roundCoord(o.lat)));
    u.searchParams.set("lon", String(roundCoord(o.lon)));
    u.searchParams.set("size", String(o.sizeM));
    u.searchParams.set("seed", String(seed));
    u.searchParams.set("mission", current.mission);
    if (current.difficulty !== "normal") u.searchParams.set("diff", current.difficulty);
    u.searchParams.set("name", o.name.replace(/^Fixture: /, ""));
  }
  return u.toString();
}

function linkFromUrl(): (LocationChoice & { seed: number }) | null {
  const q = new URLSearchParams(location.search);
  const lat = Number(q.get("lat")), lon = Number(q.get("lon"));
  if (!q.has("lat") || !q.has("lon") || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) return null;
  const size = Number(q.get("size"));
  const seed = Math.floor(Number(q.get("seed")));
  return {
    lat, lon,
    sizeM: [400, 600].includes(size) ? size : 400,
    seed: Number.isFinite(seed) && seed > 0 ? seed : 1,
    name: (q.get("name") ?? "").slice(0, 120) || `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
  };
}

// ---------------------------------------------------------------- flow
// Three modes: the globe start screen, the flight (dive down / climb back up, loading hidden inside), and the game.
type Mode = "globe" | "flight" | "game";
type LevelOpts = { lat: number; lon: number; sizeM: number; name: string };
interface Trip {
  kind: "dive" | "short" | "ascend";
  flight: Flight;
  map: MapLayer;
  status: FlightStatus | null;
  o: LevelOpts;
  seed: number;
  load: () => Promise<OverpassResponse>;
  data: OverpassResponse | null;
  /** Terrain heights (undefined = flat); `terrainDone` once known (or given up). */
  relief?: TerrainRelief;
  terrainDone: boolean;
  dataAt: number;
  /** Realism enrichment for real places (render only); `enrichDone` once known or given up. */
  enrichment?: Enrichment | null;
  enrichDone: boolean;
  ready: boolean;
  failed: boolean;
}

let mode: Mode = "globe";
let trip: Trip | null = null;
let startUi: StartScreen | null = null;
const FL = tuning.flight;
const mobile = matchMedia("(pointer: coarse)").matches || window.innerWidth < 700;
const timeFactor = mobile ? FL.mobileTimeFactor : 1;
const tiles = pickTileProvider();
const earth = new Earth(tiles, mobile ? 2 : 3);
earth.setPins(FEATURED);
earth.resize(window.innerWidth, window.innerHeight);
const diveCam = new PerspectiveCamera(tuning.camera.fovDeg, window.innerWidth / window.innerHeight, 1, 1e7);
window.addEventListener("resize", () => {
  earth.resize(window.innerWidth, window.innerHeight);
  diveCam.aspect = window.innerWidth / window.innerHeight;
  diveCam.updateProjectionMatrix();
});
const globe = new GlobeControls(stage.renderer.domElement, earth, {
  pin: (i) => { const f = FEATURED[i]; if (f) fly({ lat: f.lat, lon: f.lon, name: f.label, sizeM: startUi?.size() ?? 400 }); },
  point: (lat, lon, x, y) => startUi?.showDrop(lat, lon, x, y),
  hover: (i, x, y) => startUi?.tip(i === null ? null : FEATURED[i]?.label ?? null, x, y),
});

debug.audio = () => audio.debug();
debug.flight = () => trip ? { phase: trip.flight.phase, kind: trip.kind, ready: trip.ready } : null;
debug.globeView = () => ({ lat: globe.lat, lon: globe.lon, altM: globe.altM });

function showGlobe() {
  mode = "globe";
  sound.setScene("menu");
  debug.state = "start";
  globe.enabled = true;
  earth.setPinsVisible(true);
  earth.setTarget(null);
  startUi?.close();
  startUi = showStartScreen(ui, {
    fixtures: fixtureNames,
    search: (q) => searchPlaces(q, { cache }),
    play: (c) => fly(c),
    playFixture: (n) => loadFixture(n),
    mission: missionChoice,
    setMission: (v) => { missionChoice = v; },
    difficulty,
    setDifficulty: (v) => { if (isDifficulty(v)) { difficulty = v; try { localStorage.setItem("zcz.difficulty", v); } catch { /* private mode */ } } },
    ...(campaign ? { campaign: { label: `Campaign: ${campaign.homeName} – ${campaign.freed.length} tile${campaign.freed.length === 1 ? "" : "s"} freed ▸ map`, open: openCampaignMap } } : {}),
  });
}

/** M11 campaign map (from the start screen or the end screen). */
function openCampaignMap() {
  if (!campaign) return;
  closeEnd?.();
  closeEnd = null;
  showCampaignMap(ui, campaign, {
    current: level?.meta.tileId,
    play: (t) => playTile(t),
    reset: () => { campaign = null; saveCampaign(null); toStart(); },
    close: () => { if (!playing && mode !== "flight") toStart(); },
  });
}

function playTile(t: WorldTile, dir?: string) {
  if (!campaign) return;
  const name = t.id === campaign.home ? campaign.homeName : `Near ${campaign.homeName}${dir ? ` (${dir})` : ""}`;
  closeEnd?.();
  closeEnd = null;
  fly({ lat: t.lat, lon: t.lon, name, sizeM: 400 }, 1, "short");
}

/** Remove the level and everything that belongs to it. */
function teardownLevel() {
  playing = false;
  sound.detach();
  keys.clear();
  firing = false;
  hud?.remove();
  hud = null;
  clearSession();
  view?.dispose();
  view = null;
  level = null;
  world.clear();
  world.scale.y = 1;
}

/** Menu / Esc / "New location": fly back up to the globe (or just show it if there is no level). */
function toStart() {
  if (location.search) history.replaceState(null, "", location.pathname);
  if (mode === "game" && level && view && current) {
    // keep the level on screen while it sinks back into the map; only the UI goes now
    playing = false;
    paused = false;
    keys.clear();
    firing = false;
    hud?.remove();
    hud = null;
    closeEnd?.();
    closeEnd = null;
    panel?.remove();
    panel = null;
    minimap?.remove();
    minimap = null;
    const { o, seed, data } = current;
    const rig = stage.rig, f = rig.focusPoint;
    const map = new MapLayer(tiles, o.lat, o.lon, o.sizeM);
    stage.scene.add(map.group);
    view.outside.visible = false;
    globe.lookAt(o.lat, o.lon);
    sound.detach();
    sound.setScene("flight");
    trip = {
      kind: "ascend", map, status: null, o, seed, data, ready: true, failed: false, terrainDone: true, enrichDone: true, dataAt: 0, load: () => Promise.resolve(data),
      flight: new Flight({ kind: "ascend", target: { lat: o.lat, lon: o.lon }, fromPose: { fx: f.x, fz: f.z, dist: rig.currentDistance, pitch: rig.pitchRad, yaw: rig.yawRad }, timeFactor }),
    };
    mode = "flight";
    debug.state = "flying";
    return;
  }
  abortTrip();
  teardownLevel();
  current = null;
  showGlobe();
}

function abortTrip() {
  if (!trip) return;
  stage.scene.remove(trip.map.group);
  trip.map.dispose();
  trip.status?.remove();
  trip = null;
}

/** Pick a place → the camera dives from wherever the globe is looking; the map loads during the flight. */
function fly(c: LocationChoice, seed = 1, kind: "dive" | "short" = "dive", load?: () => Promise<OverpassResponse>, relief?: TerrainRelief) {
  startUi?.close();
  startUi = null;
  globe.enabled = false;
  abortTrip();
  teardownLevel();
  const lat = roundCoord(c.lat), lon = roundCoord(c.lon);
  const o: LevelOpts = { lat, lon, sizeM: c.sizeM, name: c.name };
  const map = new MapLayer(tiles, lat, lon, c.sizeM);
  stage.scene.add(map.group);
  earth.setTarget({ lat, lon });
  earth.setPinsVisible(false);
  const status = showFlightStatus(ui, c.name);
  sound.setScene("flight");
  const t: Trip = {
    kind, map, status, o, seed, data: null, ready: false, failed: false, terrainDone: !!relief, dataAt: 0, ...(relief ? { relief } : {}),
    enrichDone: !!load || !enrichOn,
    load: load ?? (() => fetchOverpass(lat, lon, c.sizeM, {
      cache, onStatus: (m) => status.step(m), postProcess: (d) => trimOsm(d, lat, lon, c.sizeM),
    }).then((r) => r.data)),
    flight: new Flight({ kind, target: { lat, lon }, from: { lat: globe.lat, lon: globe.lon, altM: globe.altM }, timeFactor }),
  };
  trip = t;
  if (!t.enrichDone) loadEnrichment(lat, lon, c.sizeM, enrichBase).then((e) => { t.enrichment = e; t.enrichDone = true; });
  mode = "flight";
  debug.state = "flying";
  startFetch(t);
  if (!relief) loadRelief(lat, lon, c.sizeM).then((r) => { if (r) t.relief = r; t.terrainDone = true; });
}

function startFetch(t: Trip) {
  t.failed = false;
  t.status?.step("Fetching map…");
  t.load().then((data) => {
    if (trip !== t) return;
    t.data = data;
    t.dataAt = performance.now();
    t.status?.step(`${data.elements.length} map elements – building streets…`);
  }, (e) => fail(t, e as Error));
}

function fail(t: Trip, e: Error) {
  if (trip !== t || t.failed) return;
  t.failed = true;
  debug.state = "error";
  console.warn(e);
  const ls = showLoadingScreen(ui, t.o.name, ["Fetching map", "Building streets"]);
  ls.step(t.data ? 1 : 0);
  ls.fail(e.message, () => { ls.remove(); if (t.data) { t.failed = false; debug.state = "flying"; } else startFetch(t); }, () => { ls.remove(); toStart(); });
}

function loadFixture(name: string) {
  const mod = fixtureModules[`/fixtures/${name}.json`]!;
  mod().then((m) => {
    fly({ lat: m.default.meta.lat, lon: m.default.meta.lon, name: `Fixture: ${name}`, sizeM: 400 }, 1, "dive", () => Promise.resolve(m.default), (m.default as { relief?: TerrainRelief }).relief);
  });
}

/** Generate + build the level (hidden, flat). Called while hovering so the hitch happens over a still view. */
function prepareLevel(data: OverpassResponse, o: LevelOpts, seed: number, relief?: TerrainRelief, mission?: MissionType, enrichment?: Enrichment | null) {
  const gen = generateLevel(data, { ...o, seed });
  const type: MissionType = pendingReplay?.mission ?? mission ?? (isMissionType(missionChoice) ? missionChoice : autoMission(gen.level));
  const fixture = /^Fixture: (.*)$/.exec(o.name)?.[1];
  const ref: Replay["level"] = fixture ? { fixture, seed } : { lat: o.lat, lon: o.lon, sizeM: o.sizeM, name: o.name, seed };
  const diff: Difficulty = pendingReplay ? pendingReplay.difficulty ?? "normal" : difficulty;
  current = { data, o, seed, mission: type, difficulty: diff, ref, ...(relief ? { relief } : {}), ...(enrichment ? { enrichment } : {}) };
  if (enrichment) gen.level.enrichment = enrichment;
  debug.green = enrichment?.green;
  debug.enriched = enrichment ? gen.level.buildings.filter((b) => (enrichment.buildings[b.id]?.confidence ?? 0) >= MIN_CONFIDENCE).length : 0;
  // M11: real places belong to the campaign (the first one played becomes home); fixtures and replays never do
  campaignTile = null;
  if (!fixture && !pendingReplay && gen.level.meta.tileId) {
    if (!campaign) { campaign = newCampaign(o.lat, o.lon, o.name); saveCampaign(campaign); }
    if (playable(campaign, gen.level.meta.tileId)) campaignTile = gen.level.meta.tileId;
  }
  const terrain = relief ? makeTerrain(relief, gen.level.meta.sizeM, gen.level.spawns.player) : undefined;
  if (terrain) gen.level.terrain = terrain;
  console.info("[mapgen]", gen.stats.counts, gen.stats.timingsMs);
  clearSession();
  view?.dispose();
  world.clear();
  level = gen.level;
  view = buildLevelView(level, gen.grid, stage.renderer);
  stage.setMood(pickMood(current?.seed ?? 1, level.meta.lat, level.meta.lon, new URLSearchParams(location.search).get("mood")));
  debug.mood = stage.mood.id;
  debug.difficulty = diff;
  const ground = view.ground;
  if (pendingReplay) {
    replayPlayer = new ReplayPlayer(level, gen.grid, pendingReplay);
    sim = replayPlayer.sim;
    pendingReplay = null;
    replaySpeed = 1;
    replayAcc = 0;
  } else {
    sim = new Sim(level, gen.grid, { mission: type, difficulty: diff });
  }
  game = sim.game;
  view.showBeacon(type === "beacon");
  missionView = new MissionView(game.mission, game.squad, ground);
  squadView = new SquadView(game.squad, gen.grid, ground);
  alienView = new AlienView(game.aliens, gen.grid, ground);
  cones = new VisionCones(gen.grid, game.aliens, ground);
  cones.enabled = conesOn;
  effects = new Effects();
  effects.ground = ground;
  orders = new OrderView(game.squad, game.aliens, gen.grid, ground);
  world.add(view.group, missionView.group, cones.group, orders.group, squadView.group, alienView.group, effects.group);
  stage.post.clearGlow();
  for (const o of [...view.glow, ...missionView.glow]) stage.post.glow(o);
  stage.setWorld(world);
  const sp = level.spawns.player;
  stage.rig.snapTo(new Vector3(sp[0], 0, sp[1]));
  debug.level = { name: level.meta.name, stats: gen.stats, ...view.stats };
  return gen;
}

/** Level on screen and fully up → HUD on, controls on. */
function startPlaying() {
  if (!level || !game || !view) return;
  const lv = level, g = game;
  world.scale.y = 1;
  view.outside.visible = true;
  stage.rig.reset();
  const sp = lv.spawns.player;
  stage.rig.snapTo(new Vector3(sp[0], 0, sp[1]));
  hud?.remove();
  hud = showHud(ui, {
    name: lv.meta.name,
    credit: enrichmentCredit(lv.enrichment),
    onMenu: toStart,
    reportText: () => `Not on my street: Alien Invasion – bad map report\nPlace: ${lv.meta.name}\nlat=${lv.meta.lat} lon=${lv.meta.lon} size=${lv.meta.sizeM} seed=${lv.meta.seed}\nAt: x=${g.squad.leader.pos.x.toFixed(1)} z=${g.squad.leader.pos.z.toFixed(1)}\nURL: ${location.href}`,
  });
  const M = g.mission;
  minimap = showMinimap(ui, lv, tuning.minimap.sizePx, M.type === "rescue"
    ? M.pods.map((p) => ({ pos: [p.pos.x, p.pos.z] as [number, number], label: "POD" }))
    : [{ pos: [M.objective.x, M.objective.z], label: M.def.targetLabel }]);
  panel = showSquadPanel(ui, g.squad, (i) => {
    const m = g.squad.members[i]!;
    return `G×${g.distractions[m.id]}` + (m.id === "brick" ? ` X×${g.charges}` : "");
  });
  const def = MISSIONS[g.mission.type];
  if (replayPlayer) hud.banner(`Replay: ${def.name}`, `${replayPlayer.replay.profile ? replayPlayer.replay.profile + " bot · " : ""}+/− speed · Space pause · Esc leave`);
  else hud.banner(def.name, def.briefing);
  sound.attach(g);
  sound.setScene("game");
  if (!/^Fixture/.test(lv.meta.name)) history.replaceState(null, "", shareLink());
  mode = "game";
  playing = true;
  debug.state = "playing";
}

/** One frame of the flight. */
function updateTrip(t: Trip, dt: number) {
  // Build the level while hovering at scanning height (the frame hitch is hidden there).
  if (t.data && !t.ready && !t.failed && t.flight.phase === "hover" && ((t.terrainDone && t.enrichDone) || performance.now() - t.dataAt > 5000)) {
    try {
      const gen = prepareLevel(t.data, t.o, t.seed, t.relief, undefined, t.enrichment);
      const sp = gen.level.spawns.player;
      t.flight.setSpawn({ x: sp[0], z: sp[1] });
      world.scale.y = 0.001;
      view!.outside.visible = false;
      t.ready = true;
      t.status?.step(`${gen.stats.counts.buildings} buildings · ${gen.stats.counts.aliens} aliens deployed`);
    } catch (e) {
      fail(t, e as Error);
    }
  }
  const fr = t.flight.update(dt, t.ready);
  sound.flight(fr.phase, fr.altM);
  sound.update(dt, { x: 0, z: 0 }, 0, false);
  earth.setView(fr.viewLat, fr.viewLon, fr.altM, fr.globeOffset);
  earth.update(time);
  t.map.update(time, dt, fr.mapAlpha, fr.altM);
  const pc = poseCamera(fr.local);
  diveCam.position.set(pc.pos.x, pc.pos.y, pc.pos.z);
  diveCam.up.set(pc.up.x, pc.up.y, pc.up.z);
  diveCam.lookAt(pc.target.x, pc.target.y, pc.target.z);
  diveCam.near = Math.max(0.5, pc.pos.y * 0.02);
  diveCam.far = pc.pos.y * 40 + 3000;
  diveCam.updateProjectionMatrix();
  if (t.ready || t.kind === "ascend") world.scale.y = Math.max(0.001, fr.rise);
  view?.update(time, dt);
  t.status?.scanning(fr.phase === "hover");
  stage.renderLayered(earth, diveCam);
  if (!fr.done) return;
  stage.scene.remove(t.map.group);
  t.map.dispose();
  t.status?.remove();
  trip = null;
  earth.setTarget(null);
  if (t.kind === "ascend") {
    teardownLevel();
    current = null;
    showGlobe();
  } else {
    startPlaying();
  }
}

function retry() {
  if (!current) return toStart();
  const c = current;
  teardownLevel();
  prepareLevel(c.data, c.o, c.seed, c.relief, c.mission, c.enrichment);
  startPlaying();
}

function showEnd() {
  if (!game?.mission.result || !level) return;
  playing = false;
  firing = false;
  keys.clear();
  debug.state = "ended";
  hud?.setPrompt(null);
  const g = game;
  let camp: EndCampaign | undefined;
  const r = g.mission.result!;
  if (r.success && campaign && campaignTile) {
    const before = campaign, tile = campaignTile;
    campaign = recordWin(campaign, tile, { rescued: r.rescued ?? 0, stealthBonus: !!r.stealthBonus });
    saveCampaign(campaign);
    const now = campaign;
    camp = {
      resources: now.resources, recruits: now.recruits, gained: now.resources - before.resources, recruit: now.recruits > before.recruits,
      choices: unlockChoices(now, tile).map((x) => ({ dir: x.dir, status: x.status })),
      free: (dir) => {
        campaign = unlock(campaign!, tile, dir);
        saveCampaign(campaign);
        const t = unlockChoices(campaign, tile).find((x) => x.dir === dir)!.tile;
        playTile(t, dir);
      },
      map: openCampaignMap,
    };
  }
  closeEnd = showEndScreen(ui, {
    ...g.mission.result!, kills: g.stats.kills, aliensTotal: g.aliens.length, takedowns: g.stats.takedowns, place: level.meta.name,
  }, { retry, newLocation: toStart, link: shareLink, ...(camp ? { campaign: camp } : {}) });
}

// ---------------------------------------------------------------- input
const aimPoint = (): P | null => {
  if (debugAim) return debugAim;
  if (!pointerOnCanvas) return null;
  raycaster.setFromCamera(pointer, stage.rig.camera);
  return raycaster.ray.intersectPlane(groundPlane, aimHit) ? { x: aimHit.x, z: aimHit.z } : null;
};

function setPaused(on: boolean) {
  if (!game || game.mission.over) on = false;
  if (on !== paused) sound.ui(on ? "ui.pauseOn" : "ui.pauseOff");
  paused = on;
  firing = false;
  hud?.setPaused(on);
}

window.addEventListener("keydown", (e) => {
  if (!playing || !game) return;
  if (e.code === "Space") e.preventDefault();
  if (e.target instanceof HTMLInputElement) return;
  if (replayPlayer) { replayKey(e); return; }
  if (e.code === "Tab") { e.preventDefault(); send({ c: "cycle", dir: e.shiftKey ? -1 : 1 }); return; }
  keys.add(e.code);
  if (e.repeat) return;
  const sq = game.squad;
  switch (e.code) {
    case "KeyQ": stage.rig.rotate(-1); break;
    case "KeyE": if (!game.mission.interaction(sq)) stage.rig.rotate(1); break; // E = interact when possible
    case "Space": e.preventDefault(); setPaused(!paused); break;
    case "Delete": case "Backspace": if (paused) send({ c: "clearOrders", i: sq.active }); break;
    case "Digit1": send({ c: "select", i: 0 }); break;
    case "Digit2": send({ c: "select", i: 1 }); break;
    case "Digit3": send({ c: "select", i: 2 }); break;
    case "KeyH": send({ c: "mode" }); break;
    case "KeyC": send({ c: "crouch" }); break;
    case "KeyR": send({ c: "reload" }); break;
    case "KeyF": send({ c: "takedown" }); break;
    case "KeyG": send({ c: "throw", kind: "distraction", aim: aimPoint() }); break;
    case "KeyX": send({ c: "throw", kind: "charge", aim: aimPoint() }); break;
    case "KeyV": conesOn = !conesOn; if (cones) cones.enabled = conesOn; break;
    case "Escape": toStart(); break;
  }
});
window.addEventListener("keyup", (e) => keys.delete(e.code));

// Mouse: left = fire (hold to keep firing), right/middle-drag = look around; the active soldier faces the cursor.
const canvas = stage.renderer.domElement;
const pointer = new Vector2();
let pointerOnCanvas = false;
let dragging: { id: number; x: number; y: number; moved: number; button: number } | null = null;
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointerdown", (e) => {
  if (!playing) return;
  if (e.button === 0) {
    if (paused) pauseClick(e);
    else firing = true;
    return;
  }
  if (e.button !== 2 && e.button !== 1) return;
  e.preventDefault();
  dragging = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, button: e.button };
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = "grabbing";
});
canvas.addEventListener("pointermove", (e) => {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pointerOnCanvas = true;
  if (dragging && e.pointerId === dragging.id) {
    stage.rig.orbit(e.clientX - dragging.x, e.clientY - dragging.y);
    dragging.moved += Math.abs(e.clientX - dragging.x) + Math.abs(e.clientY - dragging.y);
    dragging.x = e.clientX;
    dragging.y = e.clientY;
  }
});
canvas.addEventListener("pointerup", (e) => {
  if (e.button === 0) firing = false;
  if (dragging && e.pointerId === dragging.id) {
    // A right-click that didn't drag = move order (tactical pause only).
    if (paused && dragging.button === 2 && dragging.moved < 6 && game) {
      const p = pickGround(e);
      if (p && send({ c: "orderMove", i: game.squad.active, x: p.x, z: p.z, append: e.shiftKey })) sound.ui("ui.order");
    }
    dragging = null;
    canvas.style.cursor = "";
  }
});

/** Ground point (y = 0) under a mouse event. */
function pickGround(e: { clientX: number; clientY: number }): P | null {
  const r = canvas.getBoundingClientRect();
  const v = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(v, stage.rig.camera);
  return raycaster.ray.intersectPlane(floorPlane, aimHit) ? { x: aimHit.x, z: aimHit.z } : null;
}

/** Left click while paused: pick a soldier (select) or an alien (focus fire for the selected soldier). */
function pauseClick(e: PointerEvent) {
  if (!game) return;
  const p = pickGround(e);
  if (!p) return;
  const sq = game.squad;
  let best = 1.6, soldier = -1;
  sq.members.forEach((m, i) => { const d = Math.hypot(m.pos.x - p.x, m.pos.z - p.z); if (m.alive && d < best) { best = d; soldier = i; } });
  if (soldier >= 0) { send({ c: "select", i: soldier }); return; }
  let alien = -1;
  best = 2.5;
  for (const a of game.aliens) {
    if (!a.alive) continue;
    const at = a.visible ? a.pos : a.lastSeenFor < tuning.stealth.lastKnownSeconds ? a.lastSeenPos : null;
    if (!at) continue;
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    if (d < best) { best = d; alien = a.id; }
  }
  if (alien >= 0) { send({ c: "orderTarget", i: sq.active, id: sq.leader.targetId === alien ? null : alien }); sound.ui("ui.order"); }
}
canvas.addEventListener("pointercancel", () => { dragging = null; firing = false; canvas.style.cursor = ""; });
canvas.addEventListener("pointerleave", () => { pointerOnCanvas = false; firing = false; });
window.addEventListener("blur", () => { keys.clear(); firing = false; });
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (playing) stage.rig.zoom(Math.sign(e.deltaY));
}, { passive: false });

// ---------------------------------------------------------------- events → effects
function present(ev: GameEvent) {
  if (!effects || !game) return;
  switch (ev.type) {
    case "squadShot": {
      effects.shot(ev.shot.tracers);
      const i = game.squad.members.findIndex((m) => m.id === ev.shot.shooterId);
      if (i >= 0) squadView?.kick(i);
      break;
    }
    case "alienHit": if (game.aliens[ev.alienId]!.visible) effects.goo(ev.at, 6); break;
    case "alienKilled": if (game.aliens[ev.alienId]!.visible || ev.by !== "shot") effects.goo(ev.at, 14, true); break;
    case "takedown": effects.takedown(ev.at); break;
    case "shot": if (game.aliens[ev.alienId]?.visible) effects.alienShot(ev.from, ev.to); break;
    case "smash": effects.smash(ev.at); break;
    case "noise": if (ev.fromSquad) effects.noise(ev.noise, ev.noise.radius, ev.noise.kind); break;
    case "throw": effects.throwable(ev.kind, ev.from, ev.to, ev.flight, ev.kind === "charge" ? tuning.throwables.chargeFuseSeconds : tuning.throwables.distractionBeeps); break;
    case "explosion": effects.explosion(ev.at, ev.radius); break;
    case "beaconDisabled":
      effects.explosion(ev.at, 3);
      hud?.banner("Beacon disabled!", "They know you're here – get to the extraction zone");
      break;
    case "missionEnd": hud?.banner(ev.success ? "Extracted!" : "Squad lost"); break;
    case "podOpened": effects.goo(ev.at, 10, true); hud?.banner("Neighbor freed!", game.mission.phase === "extract" ? "Bring them to the extraction zone" : "Free one more pod"); break;
    case "spirePlanted": hud?.banner("Charges set!", `Get clear – ${Math.round(ev.fuse)} seconds`); break;
    case "spireDestroyed": effects.explosion(ev.at, 6); hud?.banner("Spire destroyed!", "Every alien around heard that – get to the extraction zone"); break;
    case "waveStart": hud?.banner(`Wave ${ev.wave}`, "Here they come – hold the position"); break;
    case "deviceTaken": hud?.banner("Device secured", game.mission.detected ? "Get to the extraction zone" : "Still unseen – keep it that way for the bonus"); break;
    case "objectiveDone": if (game.mission.type === "hold") hud?.banner("Line held!", "Get to the extraction zone"); break;
    default: break;
  }
}

// ---------------------------------------------------------------- replays
/** Watch a replay: load its level (fixture or real place), then re-simulate its command log. */
async function startReplay(r: Replay) {
  if (r?.version !== 1 || !r.level || !Array.isArray(r.commands)) { console.warn("not a replay file"); return; }
  pendingReplay = r;
  const L = r.level;
  if ("fixture" in L) {
    const mod = fixtureModules[`/fixtures/${L.fixture}.json`];
    if (!mod) { console.warn("unknown fixture", L.fixture); pendingReplay = null; return; }
    const m = await mod();
    fly({ lat: m.default.meta.lat, lon: m.default.meta.lon, name: `Fixture: ${L.fixture}`, sizeM: 400 }, L.seed, "short", () => Promise.resolve(m.default), (m.default as { relief?: TerrainRelief }).relief);
  } else {
    fly({ lat: L.lat, lon: L.lon, name: L.name, sizeM: L.sizeM }, L.seed, "short");
  }
}
debug.startReplay = (r) => { void startReplay(r); };

function replayKey(e: KeyboardEvent) {
  if (e.repeat) return;
  switch (e.code) {
    case "Space": e.preventDefault(); setPaused(!paused); break;
    case "Equal": case "NumpadAdd": replaySpeed = Math.min(16, replaySpeed * 2); hud?.banner(`Replay ×${replaySpeed}`); break;
    case "Minus": case "NumpadSubtract": replaySpeed = Math.max(0.25, replaySpeed / 2); hud?.banner(`Replay ×${replaySpeed}`); break;
    case "KeyQ": stage.rig.rotate(-1); break;
    case "KeyE": stage.rig.rotate(1); break;
    case "KeyV": conesOn = !conesOn; if (cones) cones.enabled = conesOn; break;
    case "Escape": toStart(); break;
  }
}
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files?.[0];
  if (file && /.json$/i.test(file.name)) file.text().then((t) => startReplay(JSON.parse(t) as Replay)).catch((err) => console.warn(err));
});

// ---------------------------------------------------------------- loop
const raycaster = new Raycaster();
const groundPlane = new Plane(new Vector3(0, 1, 0), -tuning.combat.muzzleHeight); // aim at chest height
const floorPlane = new Plane(new Vector3(0, 1, 0), 0);
const aimHit = new Vector3();
const toNdc = new Vector3(), toNdc2 = new Vector3();
let simTime = 0;
const focus = new Vector3();
let last = performance.now();
let fpsAcc = 0, fpsFrames = 0, time = 0;

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;

  const running = playing && !!game && !paused;
  const simDt = running ? dt : 0;
  simTime += simDt;
  if (playing && game && paused) {
    // Paused: time stands still, WASD pans the camera so you can give orders further away.
    const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const r = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    const yaw = stage.rig.yawRad, sp = tuning.pause.panSpeed * dt;
    stage.rig.target.x += (r * Math.cos(yaw) - f * Math.sin(yaw)) * sp;
    stage.rig.target.z += (-r * Math.sin(yaw) - f * Math.cos(yaw)) * sp;
  }
  if (running && game && sim) {
    let events;
    if (replayPlayer) {
      // replays: re-simulate the logged commands at the chosen speed
      replayAcc = Math.min(replayAcc + dt * replaySpeed, SIM_DT * 4 * Math.max(1, replaySpeed));
      events = [];
      while (replayAcc >= SIM_DT && !replayPlayer.done) { replayAcc -= SIM_DT; events.push(...replayPlayer.step()); }
    } else {
      const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
      const r = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
      const yaw = stage.rig.yawRad;
      sim.send({
        c: "input",
        moveX: r * Math.cos(yaw) - f * Math.sin(yaw),
        moveZ: -r * Math.sin(yaw) - f * Math.cos(yaw),
        aim: dragging ? null : aimPoint(),
        fire: (firing && !dragging) || !!debugAim,
        interact: keys.has("KeyE"),
        sprint: keys.has("ShiftLeft") || keys.has("ShiftRight"),
      });
      events = sim.advance(dt);
    }
    for (const ev of events) { present(ev); sound.event(ev); }
    const L = game.squad.leader;
    stage.rig.target.set(L.pos.x, squadView ? squadView.stand.last(L) : 0, L.pos.z);
    if (game.mission.over && endIn < 0) endIn = 1.4;
  }
  if (endIn >= 0) {
    endIn -= dt;
    if (endIn < 0 && !closeEnd) showEnd();
  }
  if (playing && game) updateMissionHud(game);
  if (mode === "game" && game) sound.update(dt, game.squad.leader.pos, stage.rig.yawRad, paused);
  else if (mode === "globe") sound.update(dt, { x: 0, z: 0 }, 0, false);

  if (mode === "globe") {
    globe.update(dt);
    earth.update(time);
    stage.renderer.render(earth.scene, earth.camera);
  } else if (mode === "flight" && trip) {
    updateTrip(trip, dt);
  } else {
  view?.update(time, dt);
  squadView?.update(simDt, time);
  alienView?.update(simTime);
  cones?.update();
  orders?.update(time, paused);
  missionView?.update(time);
  effects?.update(simDt);
  stage.render(dt);
  }
  if (view && playing && game) {
    const L = game.squad.leader;
    view.fade.update(focus.set(L.pos.x, squadView ? squadView.stand.last(L) : 0, L.pos.z), stage.rig.camera.position, dt);
    minimap?.update(game.squad.members.map((m, i) => ({ x: m.pos.x, z: m.pos.z, heading: m.facing, color: m.color, active: i === game!.squad.active, alive: m.alive })), stage.rig.camera);
    panel?.update();
  }

  debug.frames++;
  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc >= 0.5) {
    debug.fps = fpsFrames / fpsAcc;
    hud?.setFps(debug.fps);
    fpsAcc = 0;
    fpsFrames = 0;
  }
  requestAnimationFrame(frame);
}
function updateMissionHud(g: GameSession) {
  const M = g.mission, L = g.squad.leader;
  view?.setMission(M.beaconProgress, M.working, M.phase !== "objective");
  hud?.setAlert(g.alertLevel());
  hud?.setObjective(M.objectiveText());
  const act = M.interaction(g.squad);
  if (act) hud?.setPrompt(act.label, act.progress);
  else {
    const td = g.takedownTarget();
    hud?.setPrompt(td ? (L.id === "ghost" ? "F – silent takedown" : "F – takedown") : null);
  }
  // Compass: screen direction from the active soldier to the current objective.
  const t = M.target;
  if (!t) return hud?.setCompass(null, 0, "");
  const cam = stage.rig.camera;
  toNdc.set(L.pos.x, 0, L.pos.z).project(cam);
  toNdc2.set(t.x, 0, t.z).project(cam);
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  const ang = Math.atan2((toNdc2.x - toNdc.x) * aspect, toNdc2.y - toNdc.y);
  hud?.setCompass(ang, Math.hypot(t.x - L.pos.x, t.z - L.pos.z), M.targetLabel);
}

requestAnimationFrame(frame);
const linked = linkFromUrl();
const replayUrl = new URLSearchParams(location.search).get("replay");
if (replayUrl) {
  showGlobe();
  fetch(replayUrl).then((r) => r.json()).then((r: Replay) => startReplay(r)).catch((e) => console.warn("replay", e));
} else if (linked) fly(linked, linked.seed, "short");
else showGlobe();
