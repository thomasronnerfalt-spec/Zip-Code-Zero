import "./ui/style.css";
import { Vector3 } from "three";
import { Stage, buildTestRange } from "./render/stage";
import { showStartScreen } from "./ui/startScreen";
import { showHud } from "./ui/hud";
import { tuning } from "./game/tuning";

type DebugInfo = { state: "start" | "playing"; fps: number; frames: number };
declare global {
  interface Window { __zcz: DebugInfo }
}

const debug: DebugInfo = (window.__zcz = { state: "start", fps: 0, frames: 0 });
const ui = document.getElementById("ui")!;
const stage = new Stage(document.getElementById("viewport")!);
const { player } = buildTestRange(stage.scene);
stage.rig.snapTo(player.position);

// --- input ---------------------------------------------------------------
const keys = new Set<string>();
let playing = false;
window.addEventListener("keydown", (e) => {
  if (!playing) return;
  keys.add(e.code);
  if (e.code === "KeyQ") stage.rig.rotate(-1);
  if (e.code === "KeyE") stage.rig.rotate(1);
  if (e.code === "Escape") backToMenu();
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => keys.clear());
stage.renderer.domElement.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    stage.rig.zoom(Math.sign(e.deltaY));
  },
  { passive: false },
);

// --- screens -------------------------------------------------------------
let hud: ReturnType<typeof showHud> | null = null;
let closeStart = showStartScreen(ui, start);

function start() {
  closeStart();
  hud = showHud(ui);
  playing = true;
  debug.state = "playing";
}

function backToMenu() {
  playing = false;
  keys.clear();
  hud?.remove();
  hud = null;
  debug.state = "start";
  closeStart = showStartScreen(ui, start);
}

// --- loop ----------------------------------------------------------------
const move = new Vector3();
let last = performance.now();
let fpsAcc = 0;
let fpsFrames = 0;
let idleSpin = 0;

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (playing) {
    // Camera-relative WASD: "up" on screen is away from the camera.
    const f = (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0);
    const r = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    const yaw = stage.rig.yawRad;
    move.set(r * Math.cos(yaw) - f * Math.sin(yaw), 0, -r * Math.sin(yaw) - f * Math.cos(yaw));
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(tuning.squad.walkSpeed * dt);
      player.position.add(move);
      player.rotation.y = Math.atan2(move.x, move.z);
    }
    stage.rig.target.copy(player.position);
  } else {
    // Slow orbit behind the start screen.
    idleSpin += dt * 0.15;
    stage.rig.target.set(Math.sin(idleSpin) * 20, 0, Math.cos(idleSpin) * 20);
  }

  stage.render(dt);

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
