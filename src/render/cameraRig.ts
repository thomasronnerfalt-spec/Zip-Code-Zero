import { PerspectiveCamera, Vector3 } from "three";
import { tuning } from "../game/tuning";

const T = tuning.camera;
const damp = (sharpness: number, dt: number) => 1 - Math.exp(-sharpness * dt);

/** Angled top-down camera: smooth follow, limited zoom, 90° rotation steps. */
export class CameraRig {
  readonly camera: PerspectiveCamera;
  /** Point the camera wants to look at (usually the active squad member). */
  readonly target = new Vector3();
  private readonly focus = new Vector3();
  private yawStep = 0; // integer, 90° each
  private yaw = 0; // smoothed radians
  private distance: number = T.zoomStart;
  private distanceGoal: number = T.zoomStart;

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(T.fovDeg, aspect, 1, 3000);
  }

  rotate(dir: 1 | -1) {
    this.yawStep += dir;
  }

  zoom(notches: number) {
    this.distanceGoal = Math.min(T.zoomMax, Math.max(T.zoomMin, this.distanceGoal * Math.pow(T.zoomStep, notches)));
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

  /** Current yaw in radians (for camera-relative movement). */
  get yawRad() {
    return this.yaw;
  }

  update(dt: number) {
    this.focus.lerp(this.target, damp(T.followSharpness, dt));
    this.yaw += (this.yawStep * (Math.PI / 2) - this.yaw) * damp(T.rotateSharpness, dt);
    this.distance += (this.distanceGoal - this.distance) * damp(T.rotateSharpness, dt);

    const pitch = (T.pitchDeg * Math.PI) / 180;
    const horiz = Math.cos(pitch) * this.distance;
    // yaw 0: camera sits south of the target (+z) looking north (-z).
    this.camera.position.set(
      this.focus.x + Math.sin(this.yaw) * horiz,
      this.focus.y + Math.sin(pitch) * this.distance,
      this.focus.z + Math.cos(this.yaw) * horiz,
    );
    this.camera.lookAt(this.focus);
  }
}
