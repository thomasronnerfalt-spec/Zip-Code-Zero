import "./ui/style.css";
import { Group, Plane, Raycaster, Vector2, Vector3 } from "three";
import { Stage } from "./render/stage";
import { buildLevelView, type LevelView } from "./render/levelScene";
import { SquadView } from "./render/squadView";
import { AlienView } from "./render/alienView";
import { VisionCones } from "./render/visionCones";
import { Effects } from "./render/effects";
import { OrderView } from "./render/orderView";
import { showEndScreen } from "./ui/endScreen";
import { showStartScreen, type LocationChoice } from "./ui/startScreen";
import { showLoadingScreen } from "./ui/loadingScreen";
import { showHud, type Hud } from "./ui/hud";
import { showMinimap, type Minimap } from "./ui/minimap";
import { showSquadPanel, type SquadPanel } from "./ui/squadPanel";
import { tuning } from "./game/tuning";
import { GameSession, type GameEvent } from "./game/session";
import type { Squad } from "./game/squad";
import { generateLevel, type GenerateStats } from "./mapgen/generate";
import { fetchOverpass, roundCoord } from "./mapgen/net/overpass";
import { searchPlaces } from "./mapgen/net/nominatim";
import { trimOsm } from "./mapgen/trim";
import type { Level, OverpassResponse } from "./mapgen/types";
import { IdbCache } from "./platform/idbCache";

type P = { x: number; z: number };
type DebugInfo = {
  state: "start" | "loading" | "playing" | "ended" | "error";
  fps: number;
  frames: number;
  level?: { name: string; stats: GenerateStats; drawCalls: number; triangles: number };
  setCameraDistance?: (d: number) => void;
  teleport?: (x: number, z: number) => void;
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
  mission?: () => { phase: string; beaconProgress: number; extractProgress: number; time: number; paused: boolean; result: unknown; objective: P; extraction: P } | null;
  /** Test hook: remove every alien (to test the mission flow on its own). */
  clearAliens?: () => void;
  /** Test hook: tactical-pause orders (same as right-click / clicking an alien while paused). */
  orderMove?: (i: number, x: number, z: number, append?: boolean) => boolean;
  orderTarget?: (i: number, alienId: number | null) => void;
  /** Test hook: put soldier i at (x, z). */
  placeSoldier?: (i: number, x: number, z: number) => void;
  /** Test hook: the share link for the current level. */
  shareLink?: () => string;
};
declare global {
  interface Window { __zcz: DebugInfo }
}

const debug: DebugInfo = (window.__zcz = { state: "start", fps: 0, frames: 0 });
const ui = document.getElementById("ui")!;
const stage = new Stage(document.getElementById("viewport")!);
const cache = new IdbCache();

// Fixtures are bundled as lazy chunks for the dev menu.
const fixtureModules = import.meta.glob<{ default: OverpassResponse & { meta: { lat: number; lon: number; name?: string } } }>("/fixtures/*.json");
const fixtureNames = Object.keys(fixtureModules).map((p) => p.replace(/^.*\/(.*)\.json$/, "$1")).sort();

// ---------------------------------------------------------------- state
let view: LevelView | null = null;
let level: Level | null = null;
let game: GameSession | null = null;
let hud: Hud | null = null;
let minimap: Minimap | null = null;
let panel: SquadPanel | null = null;
let squadView: SquadView | null = null;
let alienView: AlienView | null = null;
let cones: VisionCones | null = null;
let effects: Effects | null = null;
let orders: OrderView | null = null;
let closeEnd: (() => void) | null = null;
let paused = false;
let endIn = -1; // seconds until the end screen shows (lets the last effects play)
/** What is on screen now – for Retry and the share link. */
let current: { data: OverpassResponse; o: { lat: number; lon: number; sizeM: number; name: string }; seed: number } | null = null;
let closeStart: (() => void) | null = null;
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
  phase: game.mission.phase, beaconProgress: +game.mission.beaconProgress.toFixed(3), extractProgress: +game.mission.extractProgress.toFixed(3),
  time: +game.mission.time.toFixed(2), paused, result: game.mission.result, objective: game.mission.objective, extraction: game.mission.extraction,
} : null;
debug.clearAliens = () => game?.aliens.forEach((a) => { a.alive = false; a.deadFor = 99; });
debug.orderMove = (i, x, z, append = false) => game?.squad.orderMove(i, { x, z }, append) ?? false;
debug.orderTarget = (i, id) => game?.squad.orderTarget(i, id);
debug.placeSoldier = (i, x, z) => {
  const m = game?.squad.members[i];
  if (!m) return;
  m.pos.x = x; m.pos.z = z; m.path = null; m.orders = [];
  if (m.holdPos) m.holdPos = { x, z };
};
debug.shareLink = () => shareLink();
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
function toStart() {
  playing = false;
  current = null;
  if (location.search) history.replaceState(null, "", location.pathname);
  keys.clear();
  firing = false;
  hud?.remove();
  hud = null;
  clearSession();
  debug.state = "start";
  closeStart?.();
  closeStart = showStartScreen(ui, {
    fixtures: fixtureNames,
    search: (q) => searchPlaces(q, { cache }),
    play: (c) => loadLocation(c),
    playFixture: (n) => loadFixture(n),
  });
}

const STEPS = ["Fetching map", "Building streets", "Deploying aliens", "Ready"];
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(null)));

async function loadLocation(c: LocationChoice, seed = 1) {
  closeStart?.();
  closeStart = null;
  debug.state = "loading";
  const lat = roundCoord(c.lat), lon = roundCoord(c.lon);
  const ls = showLoadingScreen(ui, c.name, STEPS);
  try {
    ls.step(0);
    const { data, fromCache } = await fetchOverpass(lat, lon, c.sizeM, {
      cache, onStatus: (m) => ls.step(0, m), postProcess: (d) => trimOsm(d, lat, lon, c.sizeM),
    });
    ls.step(1, fromCache ? "(cached map)" : `${data.elements.length} map elements`);
    await nextFrame();
    await enterLevel(data, { lat, lon, sizeM: c.sizeM, name: c.name }, ls.step, seed);
    ls.remove();
  } catch (e) {
    debug.state = "error";
    console.warn(e);
    ls.fail((e as Error).message, () => { ls.remove(); loadLocation(c, seed); }, () => { ls.remove(); toStart(); });
  }
}

async function loadFixture(name: string) {
  closeStart?.();
  closeStart = null;
  debug.state = "loading";
  const ls = showLoadingScreen(ui, `Fixture: ${name}`, STEPS);
  try {
    ls.step(0, "(bundled fixture)");
    const mod = await fixtureModules[`/fixtures/${name}.json`]!();
    const data = mod.default;
    ls.step(1);
    await nextFrame();
    await enterLevel(data, { lat: data.meta.lat, lon: data.meta.lon, sizeM: 400, name: `Fixture: ${name}` }, ls.step);
    ls.remove();
  } catch (e) {
    debug.state = "error";
    console.error(e);
    ls.fail((e as Error).message, () => { ls.remove(); loadFixture(name); }, () => { ls.remove(); toStart(); });
  }
}

async function enterLevel(data: OverpassResponse, o: { lat: number; lon: number; sizeM: number; name: string }, step: (i: number, d?: string) => void, seed = 1) {
  const gen = generateLevel(data, { ...o, seed });
  current = { data, o, seed };
  console.info("[mapgen]", gen.stats.counts, gen.stats.timingsMs);
  step(2, `${gen.stats.counts.buildings} buildings, ${gen.stats.counts.aliens} aliens`);
  await nextFrame();

  view?.dispose();
  clearSession();
  world.clear();
  level = gen.level;
  view = buildLevelView(level, gen.grid);
  game = new GameSession(level, gen.grid);
  squadView = new SquadView(game.squad);
  alienView = new AlienView(game.aliens);
  cones = new VisionCones(gen.grid, game.aliens);
  cones.enabled = conesOn;
  effects = new Effects();
  orders = new OrderView(game.squad, game.aliens);
  world.add(view.group, cones.group, orders.group, squadView.group, alienView.group, effects.group);
  stage.setWorld(world);
  const sp = level.spawns.player;
  stage.rig.snapTo(new Vector3(sp[0], 0, sp[1]));
  debug.level = { name: level.meta.name, stats: gen.stats, ...view.stats };
  step(3);
  await nextFrame();

  const lv = level, g = game;
  hud?.remove();
  hud = showHud(ui, {
    name: lv.meta.name,
    onMenu: toStart,
    reportText: () => `Not on my street: Alien Invasion – bad map report\nPlace: ${lv.meta.name}\nlat=${lv.meta.lat} lon=${lv.meta.lon} size=${lv.meta.sizeM} seed=${lv.meta.seed}\nAt: x=${g.squad.leader.pos.x.toFixed(1)} z=${g.squad.leader.pos.z.toFixed(1)}\nURL: ${location.href}`,
  });
  minimap = showMinimap(ui, lv, tuning.minimap.sizePx);
  panel = showSquadPanel(ui, g.squad, (i) => {
    const m = g.squad.members[i]!;
    return `G×${g.distractions[m.id]}` + (m.id === "brick" ? ` X×${g.charges}` : "");
  });
  hud.banner("Disable the alien beacon", "Sneak in, hold E at the beacon, then get the squad to the extraction zone");
  if (!/^Fixture/.test(lv.meta.name)) history.replaceState(null, "", shareLink());
  playing = true;
  debug.state = "playing";
}

function retry() {
  if (!current) return toStart();
  const c = current;
  const ls = showLoadingScreen(ui, c.o.name, STEPS);
  debug.state = "loading";
  playing = false;
  enterLevel(c.data, c.o, ls.step, c.seed).then(() => ls.remove(), (e) => {
    debug.state = "error";
    console.error(e);
    ls.fail((e as Error).message, () => { ls.remove(); retry(); }, () => { ls.remove(); toStart(); });
  });
}

function showEnd() {
  if (!game?.mission.result || !level) return;
  playing = false;
  firing = false;
  keys.clear();
  debug.state = "ended";
  hud?.setPrompt(null);
  const g = game;
  closeEnd = showEndScreen(ui, {
    ...g.mission.result!, kills: g.stats.kills, aliensTotal: g.aliens.length, takedowns: g.stats.takedowns, place: level.meta.name,
  }, { retry, newLocation: toStart, link: shareLink });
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
  paused = on;
  firing = false;
  hud?.setPaused(on);
}

window.addEventListener("keydown", (e) => {
  if (!playing || !game) return;
  if (e.code === "Space") e.preventDefault();
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === "Tab") { e.preventDefault(); game.squad.cycle(e.shiftKey ? -1 : 1); return; }
  keys.add(e.code);
  if (e.repeat) return;
  const sq = game.squad;
  switch (e.code) {
    case "KeyQ": stage.rig.rotate(-1); break;
    case "KeyE": if (!game.mission.interaction(sq)) stage.rig.rotate(1); break; // E = interact when possible
    case "Space": e.preventDefault(); setPaused(!paused); break;
    case "Delete": case "Backspace": if (paused) sq.clearOrders(sq.active); break;
    case "Digit1": sq.select(0); break;
    case "Digit2": sq.select(1); break;
    case "Digit3": sq.select(2); break;
    case "KeyH": sq.toggleMode(); break;
    case "KeyC": sq.toggleCrouch(); break;
    case "KeyR": sq.reload(); break;
    case "KeyF": game.takedown(); break;
    case "KeyG": game.throwItem("distraction", aimPoint()); break;
    case "KeyX": game.throwItem("charge", aimPoint()); break;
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
      if (p) game.squad.orderMove(game.squad.active, p, e.shiftKey);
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
  if (soldier >= 0) { sq.select(soldier); return; }
  let alien = -1;
  best = 2.5;
  for (const a of game.aliens) {
    if (!a.alive) continue;
    const at = a.visible ? a.pos : a.lastSeenFor < tuning.stealth.lastKnownSeconds ? a.lastSeenPos : null;
    if (!at) continue;
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    if (d < best) { best = d; alien = a.id; }
  }
  if (alien >= 0) sq.orderTarget(sq.active, sq.leader.targetId === alien ? null : alien);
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
    default: break;
  }
}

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
  if (running && game) {
    const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const r = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    const yaw = stage.rig.yawRad;
    const events = game.update(dt, {
      moveX: r * Math.cos(yaw) - f * Math.sin(yaw),
      moveZ: -r * Math.sin(yaw) - f * Math.cos(yaw),
      aim: dragging ? null : aimPoint(),
      fire: (firing && !dragging) || !!debugAim,
      interact: keys.has("KeyE"),
    });
    for (const ev of events) present(ev);
    const L = game.squad.leader;
    stage.rig.target.set(L.pos.x, 0, L.pos.z);
    if (game.mission.over && endIn < 0) endIn = 1.4;
  }
  if (endIn >= 0) {
    endIn -= dt;
    if (endIn < 0 && !closeEnd) showEnd();
  }
  if (playing && game) updateMissionHud(game); else if (!level) {
    stage.rig.target.set(Math.sin(time * 0.1) * 30, 0, Math.cos(time * 0.1) * 30);
  }

  view?.update(time, dt);
  squadView?.update(simDt, time);
  alienView?.update(simTime);
  cones?.update();
  orders?.update(time, paused);
  effects?.update(simDt);
  stage.render(dt);
  if (view && playing && game) {
    const L = game.squad.leader;
    view.fade.update(focus.set(L.pos.x, 0, L.pos.z), stage.rig.camera.position, dt);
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
  view?.setMission(M.beaconProgress, M.working, M.phase !== "beacon");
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
  hud?.setCompass(ang, Math.hypot(t.x - L.pos.x, t.z - L.pos.z), M.phase === "beacon" ? "BEACON" : "EXTRACTION");
}

requestAnimationFrame(frame);
const linked = linkFromUrl();
if (linked) loadLocation(linked, linked.seed);
else toStart();
