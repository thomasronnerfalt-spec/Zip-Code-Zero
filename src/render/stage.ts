import {
  type Camera,
  AmbientLight, BackSide, Color, DirectionalLight, Fog, HemisphereLight, Mesh, PCFShadowMap, Scene, ShaderMaterial,
  SphereGeometry, WebGLRenderer, type Object3D,
} from "three";
import { facadeUniforms } from "./buildings";
import { MOODS, moodUniforms, type Mood } from "./mood";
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
  private readonly hemi: HemisphereLight;
  private readonly amb: AmbientLight;
  private sunOff: [number, number, number] = [60, 120, 35];
  /** Gradient sky dome (follows the camera; hidden during the dive). */
  private readonly sky: Mesh;
  private readonly skyMat: ShaderMaterial;
  mood: Mood = MOODS.day;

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

    this.hemi = new HemisphereLight(0xffffff, 0x8a9a6a, 0.95);
    this.amb = new AmbientLight(0xffffff, 0.25);
    this.scene.add(this.hemi, this.amb);
    this.skyMat = new ShaderMaterial({
      uniforms: { uZenith: { value: new Color(0x8ec9e8) }, uHorizon: { value: new Color(0xcfe9f3) } },
      vertexShader: "varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform vec3 uZenith; uniform vec3 uHorizon; varying vec3 vDir; void main() { float t = smoothstep(-0.05, 0.55, vDir.y); gl_FragColor = vec4(mix(uHorizon, uZenith, t), 1.0); }",
      side: BackSide, depthWrite: false, fog: false,
    });
    this.sky = new Mesh(new SphereGeometry(950, 24, 12), this.skyMat);
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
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

  /** Lighting mood (render only): sun, sky, fog, lit windows, lamp glow, cloud shadows. */
  setMood(m: Mood) {
    this.mood = m;
    this.sun.color.setHex(m.sun);
    this.sun.intensity = m.sunI;
    this.sunOff = m.sunOff;
    (this.sun.shadow as unknown as { intensity: number }).intensity = m.shadowStrength;
    this.hemi.color.setHex(m.hemiSky);
    this.hemi.groundColor.setHex(m.hemiGround);
    this.hemi.intensity = m.hemiI;
    this.amb.color.setHex(m.amb);
    this.amb.intensity = m.ambI;
    (this.scene.background as Color).setHex(m.horizon);
    const fog = this.scene.fog as Fog;
    fog.color.setHex(m.horizon); fog.near = m.fogNear; fog.far = m.fogFar;
    this.skyMat.uniforms.uZenith!.value.setHex(m.zenith);
    this.skyMat.uniforms.uHorizon!.value.setHex(m.horizon);
    facadeUniforms.uNight.value = m.night;
    moodUniforms.uLamp.value = m.night;
    moodUniforms.uCloud.value = m.clouds;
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
    this.sun.position.set(f.x + this.sunOff[0], this.sunOff[1], f.z + this.sunOff[2]);
    this.sky.position.copy(this.rig.camera.position);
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
    this.sky.visible = false;
    r.render(this.scene, camera);
    this.sky.visible = true;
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
