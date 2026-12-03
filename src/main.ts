import "./ui/style.css";
import { Group, Plane, Raycaster, Vector2, Vector3 } from "three";
import { Stage } from "./render/stage";
import { buildLevelView, type LevelView } from "./render/levelScene";
import { SquadView } from "./render/squadView";
import { AlienView } from "./render/alienView";
import { Effects } from "./render/effects";
import { showStartScreen, type LocationChoice } from "./ui/startScreen";
import { showLoadingScreen } from "./ui/loadingScreen";
import { showHud, type Hud } from "./ui/hud";
import { showMinimap, type Minimap } from "./ui/minimap";
import { showSquadPanel, type SquadPanel } from "./ui/squadPanel";
import { tuning } from "./game/tuning";
import { Squad } from "./game/squad";
import { spawnAliens, updateAliens, type Alien } from "./game/aliens";
import { generateLevel, type GenerateStats } from "./mapgen/generate";
import { fetchOverpass, roundCoord } from "./mapgen/net/overpass";
import { searchPlaces } from "./mapgen/net/nominatim";
import { trimOsm } from "./mapgen/trim";
import type { Grid } from "./mapgen/grid";
import type { Level, OverpassResponse } from "./mapgen/types";
import { IdbCache } from "./platform/idbCache";

type DebugInfo = {
  state: "start" | "loading" | "playing" | "error";
  fps: number;
  frames: number;
  level?: { name: string; stats: GenerateStats; drawCalls: number; triangles: number };
  setCameraDistance?: (d: number) => void;
  teleport?: (x: number, z: number) => void;
  cameraYaw?: () => number;
  squad?: () => ReturnType<Squad["snapshot"]> | null;
  aliens?: () => { alive: number; total: number; nearest: { x: number; z: number } | null };
  damage?: (i: number, hp: number) => void;
  /** Test hook: aim the active soldier at a world point and hold the trigger (null = release). */
  fireAt?: (p: { x: number; z: number } | null) => void;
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
let grid: Grid | null = null;
let hud: Hud | null = null;
let minimap: Minimap | null = null;
let panel: SquadPanel | null = null;
let squad: Squad | null = null;
let squadView: SquadView | null = null;
let aliens: Alien[] = [];
let alienView: AlienView | null = null;
let effects: Effects | null = null;
let closeStart: (() => void) | null = null;
const world = new Group();
const keys = new Set<string>();
let firing = false;
let playing = false;

debug.setCameraDistance = (d) => stage.rig.setDistance(d, true);
debug.cameraYaw = () => stage.rig.yawRad;
debug.teleport = (x, z) => {
  if (!squad) return;
  squad.members.forEach((m, i) => { m.pos.x = x + (i ? (i === 1 ? -1.5 : 1.5) : 0); m.pos.z = z + (i ? 2 : 0); m.path = null; });
  stage.rig.snapTo(new Vector3(x, 0, z));
};
debug.squad = () => squad?.snapshot() ?? null;
debug.damage = (i, hp) => squad?.damage(i, hp);
let debugAim: { x: number; z: number } | null = null;
debug.fireAt = (p) => { debugAim = p; };
debug.aliens = () => {
  const L = squad?.leader;
  let nearest: { x: number; z: number } | null = null, best = Infinity;
  for (const a of aliens) {
    if (!a.alive || !L) continue;
    const d = Math.hypot(a.pos.x - L.pos.x, a.pos.z - L.pos.z);
    if (d < best) { best = d; nearest = { ...a.pos }; }
  }
  return { alive: aliens.filter((a) => a.alive).length, total: aliens.length, nearest };
};

function clearSession() {
  panel?.remove();
  panel = null;
  minimap?.remove();
  minimap = null;
  squadView?.dispose();
  alienView?.dispose();
  effects?.dispose();
  squadView = null;
  alienView = null;
  effects = null;
  squad = null;
  aliens = [];
}

// ---------------------------------------------------------------- flow
function toStart() {
  playing = false;
  keys.clear();
  firing = false;
  hud?.remove();
  hud = null;
  clearSession();
  debugAim = null;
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
  grid = gen.grid;
  view = buildLevelView(level, grid);

  const sp = level.spawns.player, ob = level.spawns.objective;
  squad = new Squad(grid, sp, Math.atan2(ob[0] - sp[0], ob[1] - sp[1]));
  squadView = new SquadView(squad);
  aliens = spawnAliens(level);
  alienView = new AlienView(aliens);
  effects = new Effects();
  world.add(view.group, squadView.group, alienView.group, effects.group);
  stage.setWorld(world);
  stage.rig.snapTo(new Vector3(sp[0], 0, sp[1]));
  debug.level = { name: level.meta.name, stats: gen.stats, ...view.stats };
  step(3);
  await nextFrame();

  const lv = level, sq = squad;
  hud?.remove();
  hud = showHud(ui, {
    name: lv.meta.name,
    onMenu: toStart,
    reportText: () => `Not on my street: Alien Invasion – bad map report\nPlace: ${lv.meta.name}\nlat=${lv.meta.lat} lon=${lv.meta.lon} size=${lv.meta.sizeM} seed=${lv.meta.seed}\nAt: x=${sq.leader.pos.x.toFixed(1)} z=${sq.leader.pos.z.toFixed(1)}\nURL: ${location.href}`,
  });
  minimap = showMinimap(ui, lv, tuning.minimap.sizePx);
  panel = showSquadPanel(ui, sq);
  playing = true;
  debug.state = "playing";
}

// ---------------------------------------------------------------- input
window.addEventListener("keydown", (e) => {
  if (!playing || !squad) return;
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === "Tab") { e.preventDefault(); squad.cycle(e.shiftKey ? -1 : 1); return; }
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  switch (e.code) {
    case "KeyQ": stage.rig.rotate(-1); break;
    case "KeyE": stage.rig.rotate(1); break;
    case "Digit1": squad.select(0); break;
    case "Digit2": squad.select(1); break;
    case "Digit3": squad.select(2); break;
    case "KeyH": squad.toggleMode(); break;
    case "KeyC": squad.toggleCrouch(); break;
    case "KeyR": squad.reload(); break;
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

// ---------------------------------------------------------------- loop
const raycaster = new Raycaster();
const aimPlane = new Plane(new Vector3(0, 1, 0), -tuning.combat.muzzleHeight); // aim at chest height
const aimHit = new Vector3();
const focus = new Vector3();
let last = performance.now();
let fpsAcc = 0, fpsFrames = 0, time = 0;

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;

  if (playing && squad) {
    const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const r = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    const yaw = stage.rig.yawRad;
    let aim: { x: number; z: number } | null = null;
    if (pointerOnCanvas && !dragging) {
      raycaster.setFromCamera(pointer, stage.rig.camera);
      if (raycaster.ray.intersectPlane(aimPlane, aimHit)) aim = { x: aimHit.x, z: aimHit.z };
    }
    if (debugAim) aim = debugAim;
    const shots = squad.update(dt, {
      moveX: r * Math.cos(yaw) - f * Math.sin(yaw),
      moveZ: -r * Math.sin(yaw) - f * Math.cos(yaw),
      aim,
      fire: (firing && !dragging) || !!debugAim,
    }, aliens);
    for (const s of shots) {
      effects?.shot(s.tracers);
      const i = squad.members.findIndex((m) => m.id === s.shooterId);
      if (i >= 0) squadView?.kick(i);
    }
    updateAliens(aliens, dt);
    const L = squad.leader;
    stage.rig.target.set(L.pos.x, 0, L.pos.z);
  } else if (!level) {
    stage.rig.target.set(Math.sin(time * 0.1) * 30, 0, Math.cos(time * 0.1) * 30);
  }

  view?.update(time, dt);
  squadView?.update(dt, time);
  alienView?.update(time);
  effects?.update(dt);
  stage.render(dt);
  if (view && playing && squad) {
    const L = squad.leader;
    view.fade.update(focus.set(L.pos.x, 0, L.pos.z), stage.rig.camera.position, dt);
    minimap?.update(squad.members.map((m, i) => ({ x: m.pos.x, z: m.pos.z, heading: m.facing, color: m.color, active: i === squad!.active, alive: m.alive })), stage.rig.camera);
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
