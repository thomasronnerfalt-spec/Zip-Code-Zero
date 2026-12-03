import "./ui/style.css";
import { Group, Plane, Raycaster, Vector2, Vector3 } from "three";
import { Stage } from "./render/stage";
import { buildLevelView, type LevelView } from "./render/levelScene";
import { SquadView } from "./render/squadView";
import { AlienView } from "./render/alienView";
import { VisionCones } from "./render/visionCones";
import { Effects } from "./render/effects";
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
  state: "start" | "loading" | "playing" | "error";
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

// ---------------------------------------------------------------- flow
function toStart() {
  playing = false;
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

async function loadLocation(c: LocationChoice) {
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
    await enterLevel(data, { lat, lon, sizeM: c.sizeM, name: c.name }, ls.step);
    ls.remove();
  } catch (e) {
    debug.state = "error";
    console.warn(e);
    ls.fail((e as Error).message, () => { ls.remove(); loadLocation(c); }, () => { ls.remove(); toStart(); });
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

async function enterLevel(data: OverpassResponse, o: { lat: number; lon: number; sizeM: number; name: string }, step: (i: number, d?: string) => void) {
  const gen = generateLevel(data, { ...o, seed: 1 });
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
  world.add(view.group, cones.group, squadView.group, alienView.group, effects.group);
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
  playing = true;
  debug.state = "playing";
}

// ---------------------------------------------------------------- input
const aimPoint = (): P | null => {
  if (debugAim) return debugAim;
  if (!pointerOnCanvas) return null;
  raycaster.setFromCamera(pointer, stage.rig.camera);
  return raycaster.ray.intersectPlane(groundPlane, aimHit) ? { x: aimHit.x, z: aimHit.z } : null;
};

window.addEventListener("keydown", (e) => {
  if (!playing || !game) return;
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === "Tab") { e.preventDefault(); game.squad.cycle(e.shiftKey ? -1 : 1); return; }
  keys.add(e.code);
  if (e.repeat) return;
  const sq = game.squad;
  switch (e.code) {
    case "KeyQ": stage.rig.rotate(-1); break;
    case "KeyE": stage.rig.rotate(1); break;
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
let dragging: { id: number; x: number; y: number } | null = null;
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointerdown", (e) => {
  if (!playing) return;
  if (e.button === 0) { firing = true; return; }
  if (e.button !== 2 && e.button !== 1) return;
  e.preventDefault();
  dragging = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
  canvas.style.cursor = "grabbing";
});
canvas.addEventListener("pointermove", (e) => {
  const r = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  pointerOnCanvas = true;
  if (dragging && e.pointerId === dragging.id) {
    stage.rig.orbit(e.clientX - dragging.x, e.clientY - dragging.y);
    dragging.x = e.clientX;
    dragging.y = e.clientY;
  }
});
canvas.addEventListener("pointerup", (e) => {
  if (e.button === 0) firing = false;
  if (dragging && e.pointerId === dragging.id) {
    dragging = null;
    canvas.style.cursor = "";
  }
});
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
    default: break;
  }
}

// ---------------------------------------------------------------- loop
const raycaster = new Raycaster();
const groundPlane = new Plane(new Vector3(0, 1, 0), -tuning.combat.muzzleHeight); // aim at chest height
const aimHit = new Vector3();
const focus = new Vector3();
let last = performance.now();
let fpsAcc = 0, fpsFrames = 0, time = 0;

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;

  if (playing && game) {
    const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const r = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    const yaw = stage.rig.yawRad;
    const events = game.update(dt, {
      moveX: r * Math.cos(yaw) - f * Math.sin(yaw),
      moveZ: -r * Math.sin(yaw) - f * Math.cos(yaw),
      aim: dragging ? null : aimPoint(),
      fire: (firing && !dragging) || !!debugAim,
    });
    for (const ev of events) present(ev);
    const L = game.squad.leader;
    stage.rig.target.set(L.pos.x, 0, L.pos.z);
    hud?.setAlert(game.alertLevel());
    const td = game.takedownTarget();
    hud?.setPrompt(td ? (L.id === "ghost" ? "F – silent takedown" : "F – takedown") : null);
  } else if (!level) {
    stage.rig.target.set(Math.sin(time * 0.1) * 30, 0, Math.cos(time * 0.1) * 30);
  }

  view?.update(time, dt);
  squadView?.update(dt, time);
  alienView?.update(time);
  cones?.update();
  effects?.update(dt);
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
requestAnimationFrame(frame);
toStart();
