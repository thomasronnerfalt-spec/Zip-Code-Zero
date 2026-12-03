import { PerspectiveCamera, Vector3 } from "three";
import { tuning } from "../game/tuning";

const T = tuning.camera;
const DEG = Math.PI / 180;
const damp = (sharpness: number, dt: number) => 1 - Math.exp(-sharpness * dt);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Angled top-down camera: smooth follow, limited zoom, free mouse orbit plus 90° snap steps. */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  /** Point the camera wants to look at (usually the active squad member). */
  readonly target = new Vector3();
  private readonly focus = new Vector3();
  private yawGoal = 0;
  private yaw = 0; // smoothed radians
  private pitchGoal = T.pitchDeg * DEG;
  private pitch = T.pitchDeg * DEG;
  private distance: number = T.zoomStart;
  private distanceGoal: number = T.zoomStart;

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(T.fovDeg, aspect, 1, 3000);
  }

  /** Q/E: turn to the next 90° step from wherever the camera points now. */
  rotate(dir: 1 | -1) {
    const q = Math.PI / 2;
    const k = dir > 0 ? Math.floor(this.yawGoal / q + 1e-3) + 1 : Math.ceil(this.yawGoal / q - 1e-3) - 1;
    this.yawGoal = k * q;
  }

  /** Mouse orbit (right-drag): dx turns, dy tilts. Applied directly for a responsive feel. */
  orbit(dxPx: number, dyPx: number) {
    this.yawGoal -= dxPx * T.mouseYawPerPx;
    this.yaw = this.yawGoal;
    this.pitchGoal = clamp(this.pitchGoal + dyPx * T.mousePitchPerPx * DEG, T.pitchMinDeg * DEG, T.pitchMaxDeg * DEG);
    this.pitch = this.pitchGoal;
  }

  zoom(notches: number) {
    this.distanceGoal = clamp(this.distanceGoal * Math.pow(T.zoomStep, notches), T.zoomMin, T.zoomMax);
  }

  snapTo(p: Vector3) {
    this.target.copy(p);
    this.focus.copy(p);
  }

  /** Smoothed point the camera looks at. */
  get focusPoint() { return this.focus; }
  get currentDistance() { return this.distance; }

  /** Debug/intro: set the distance directly, ignoring zoom limits. */
  setDistance(d: number, instant = false) {
    this.distanceGoal = d;
    if (instant) this.distance = d;
  }

  /** Back to the default view (after the dive lands). */
  reset() {
    this.yaw = this.yawGoal = 0;
    this.pitch = this.pitchGoal = T.pitchDeg * DEG;
    this.distance = this.distanceGoal = T.zoomStart;
  }

  get pitchRad() { return this.pitch; }

  /** Current yaw in radians (for camera-relative movement). 0 = looking north. */
  get yawRad() {
    return this.yaw;
  }

  update(dt: number) {
    this.focus.lerp(this.target, damp(T.followSharpness, dt));
    this.yaw += (this.yawGoal - this.yaw) * damp(T.rotateSharpness, dt);
    this.pitch += (this.pitchGoal - this.pitch) * damp(T.rotateSharpness, dt);
    this.distance += (this.distanceGoal - this.distance) * damp(T.rotateSharpness, dt);

    const horiz = Math.cos(this.pitch) * this.distance;
    // yaw 0: camera sits south of the target (+z) looking north (-z).
    this.camera.position.set(
      this.focus.x + Math.sin(this.yaw) * horiz,
      this.focus.y + Math.sin(this.pitch) * this.distance,
      this.focus.z + Math.cos(this.yaw) * horiz,
    );
    this.camera.lookAt(this.focus);
  }
}
