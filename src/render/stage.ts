import {
  type Camera,
  AmbientLight, Color, DirectionalLight, Fog, HemisphereLight, PCFShadowMap, Scene, WebGLRenderer, type Object3D,
} from "three";
import { CameraRig } from "./cameraRig";
import { Post, loadGfx } from "./post";

export const SKY = 0xbfe3f2;

/** Renderer + scene + lights + camera. The level is swapped in with setWorld(). */
export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly rig: CameraRig;
  readonly sun: DirectionalLight;
  private world: Object3D | null = null;
  readonly post: Post;

  constructor(container: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new Color(SKY);
    this.scene.fog = new Fog(SKY, 220, 700);

    this.rig = new CameraRig(1);
    this.post = new Post(this.renderer, this.scene, this.rig.camera, loadGfx());

    this.scene.add(new HemisphereLight(0xffffff, 0x8a9a6a, 0.95));
    this.scene.add(new AmbientLight(0xffffff, 0.25));
    this.sun = new DirectionalLight(0xfff4e0, 1.7);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 400;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  setWorld(obj: Object3D | null) {
    if (this.world) this.scene.remove(this.world);
    this.world = obj;
    if (obj) this.scene.add(obj);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
    this.post?.setSize(w, h);
  }

  /** Shadow camera follows what the player looks at and is sized to the current zoom, not the whole level. */
  private updateSun() {
    const f = this.rig.viewPoint;
    const ext = Math.min(180, Math.max(30, this.rig.currentDistance * (1.25 + this.rig.lowK * 1.2)));
    const cam = this.sun.shadow.camera;
    if (cam.right !== ext) {
      cam.left = cam.bottom = -ext;
      cam.right = cam.top = ext;
      cam.updateProjectionMatrix();
    }
    this.sun.position.set(f.x + 60, 120, f.z + 35);
    this.sun.target.position.copy(f);
  }

  /**
   * Dive rendering: the globe scene (if any) first, then this scene on top with its own camera and without sky/fog,
   * so the flat map and the rising level are drawn over the Earth.
   */
  renderLayered(under: { scene: Scene; camera: Camera } | null, camera: Camera) {
    this.updateSun();
    const r = this.renderer;
    r.autoClear = false;
    r.clear();
    if (under) r.render(under.scene, under.camera);
    r.clearDepth();
    const bg = this.scene.background, fog = this.scene.fog;
    this.scene.background = null;
    this.scene.fog = null;
    r.render(this.scene, camera);
    this.scene.background = bg;
    this.scene.fog = fog;
    r.autoClear = true;
  }

  render(dt: number) {
    this.rig.update(dt);
    this.updateSun();
    if (this.post.enabled) this.post.render(dt);
    else this.renderer.render(this.scene, this.rig.camera);
  }
}
