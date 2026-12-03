import "./ui/style.css";
import { Group, Plane, Raycaster, Vector2, Vector3 } from "three";
import { Stage } from "./render/stage";
import { buildLevelView, type LevelView } from "./render/levelScene";
import { makeSoldier } from "./render/models";
import { showStartScreen, type LocationChoice } from "./ui/startScreen";
import { showLoadingScreen } from "./ui/loadingScreen";
import { showHud, type Hud } from "./ui/hud";
import { showMinimap, type Minimap } from "./ui/minimap";
import { tuning } from "./game/tuning";
import { moveWithCollision } from "./game/explore";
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
let closeStart: (() => void) | null = null;
const player = makeSoldier(0x2f80ed);
const world = new Group();
const keys = new Set<string>();
let playing = false;

debug.setCameraDistance = (d) => stage.rig.setDistance(d, true);
debug.cameraYaw = () => stage.rig.yawRad;
debug.teleport = (x, z) => { player.position.set(x, 0, z); stage.rig.snapTo(player.position); };

// ---------------------------------------------------------------- flow
function toStart() {
  playing = false;
  keys.clear();
  hud?.remove();
  hud = null;
  minimap?.remove();
  minimap = null;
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
  world.clear();
  level = gen.level;
  grid = gen.grid;
  view = buildLevelView(level, grid);
  world.add(view.group, player);
  stage.setWorld(world);
  player.position.set(level.spawns.player[0], 0, level.spawns.player[1]);
  const o2 = level.spawns.objective;
  player.rotation.y = Math.atan2(o2[0] - player.position.x, o2[1] - player.position.z);
  stage.rig.snapTo(player.position);
  debug.level = { name: level.meta.name, stats: gen.stats, ...view.stats };
  step(3);
  await nextFrame();

  const lv = level;
  hud = showHud(ui, {
    name: lv.meta.name,
    onMenu: toStart,
    reportText: () => `Not on my street: Alien Invasion – bad map report\nPlace: ${lv.meta.name}\nlat=${lv.meta.lat} lon=${lv.meta.lon} size=${lv.meta.sizeM} seed=${lv.meta.seed}\nAt: x=${player.position.x.toFixed(1)} z=${player.position.z.toFixed(1)}\nURL: ${location.href}`,
  });
  minimap?.remove();
  minimap = showMinimap(ui, lv, tuning.minimap.sizePx);
  playing = true;
  debug.state = "playing";
}

// ---------------------------------------------------------------- input
window.addEventListener("keydown", (e) => {
  if (!playing) return;
  if (e.target instanceof HTMLInputElement) return;
  keys.add(e.code);
  if (e.code === "KeyQ") stage.rig.rotate(-1);
  if (e.code === "KeyE") stage.rig.rotate(1);
  if (e.code === "Escape") toStart();
});
window.addEventListener("keyup", (e) => keys.delete(e.code));

// Mouse: right- or middle-drag orbits the camera; the soldier turns to face the cursor while standing still.
const canvas = stage.renderer.domElement;
const pointer = new Vector2();
let pointerOnCanvas = false;
let dragging: { id: number; x: number; y: number } | null = null;
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointerdown", (e) => {
  if (!playing || (e.button !== 2 && e.button !== 1)) return;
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
const endDrag = (e: PointerEvent) => {
  if (!dragging || e.pointerId !== dragging.id) return;
  dragging = null;
  canvas.style.cursor = "";
};
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);
canvas.addEventListener("pointerleave", () => (pointerOnCanvas = false));
window.addEventListener("blur", () => keys.clear());
stage.renderer.domElement.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (playing) stage.rig.zoom(Math.sign(e.deltaY));
}, { passive: false });

// ---------------------------------------------------------------- loop
const move = new Vector3();
const raycaster = new Raycaster();
const groundPlane = new Plane(new Vector3(0, 1, 0), 0);
const aim = new Vector3();
const turnToward = (cur: number, goal: number, t: number) => {
  let d = goal - cur;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return cur + d * t;
};
let last = performance.now();
let fpsAcc = 0, fpsFrames = 0, time = 0;

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;

  if (playing && grid) {
    const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
    const r = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
    const yaw = stage.rig.yawRad;
    move.set(r * Math.cos(yaw) - f * Math.sin(yaw), 0, -r * Math.sin(yaw) - f * Math.cos(yaw));
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(tuning.squad.walkSpeed * dt);
      moveWithCollision(grid, player.position, move.x, move.z, 0.45);
      player.rotation.y = turnToward(player.rotation.y, Math.atan2(move.x, move.z), 1 - Math.exp(-tuning.squad.turnSharpness * 1.5 * dt));
      player.position.y = Math.abs(Math.sin(time * 12)) * 0.06;
    } else {
      player.position.y = 0;
      if (pointerOnCanvas && !dragging) {
        raycaster.setFromCamera(pointer, stage.rig.camera);
        if (raycaster.ray.intersectPlane(groundPlane, aim) && Math.hypot(aim.x - player.position.x, aim.z - player.position.z) > 0.6) {
          const goal = Math.atan2(aim.x - player.position.x, aim.z - player.position.z);
          player.rotation.y = turnToward(player.rotation.y, goal, 1 - Math.exp(-tuning.squad.turnSharpness * dt));
        }
      }
    }
    stage.rig.target.copy(player.position);
  } else if (!level) {
    stage.rig.target.set(Math.sin(time * 0.1) * 30, 0, Math.cos(time * 0.1) * 30);
  }

  view?.update(time, dt);
  stage.render(dt);
  if (view && playing) view.fade.update(player.position, stage.rig.camera.position, dt);
  if (minimap && playing) minimap.update(player.position, player.rotation.y, stage.rig.camera);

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
