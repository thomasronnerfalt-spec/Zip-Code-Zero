import {
  AmbientLight, BoxGeometry, Color, CylinderGeometry, DirectionalLight, Fog, Group, HemisphereLight, Mesh,
  MeshToonMaterial, PCFSoftShadowMap, PlaneGeometry, Scene, SphereGeometry, WebGLRenderer,
} from "three";
import { CameraRig } from "./cameraRig";

export const palette = {
  sky: 0xbfe3f2,
  ground: 0xcfe3a8,
  road: 0x5b6270,
  squad: 0x2f80ed,
  alien: 0x8be04e,
  building: [0xf6d7a7, 0xf3b8a5, 0xc9d6ea, 0xe8e1c6],
};

/** Renderer + scene + lights + camera. Level content is added by later milestones. */
export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly rig: CameraRig;
  readonly sun: DirectionalLight;

  constructor(container: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new Color(palette.sky);
    this.scene.fog = new Fog(palette.sky, 180, 600);

    this.rig = new CameraRig(1);

    this.scene.add(new HemisphereLight(0xffffff, 0x8a9a6a, 0.9));
    this.scene.add(new AmbientLight(0xffffff, 0.25));
    this.sun = new DirectionalLight(0xffffff, 1.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -45;
    s.right = s.top = 45;
    s.near = 1;
    s.far = 250;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);

    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
  }

  /** Keep the shadow camera centred on what the player is looking at. */
  private updateSun() {
    const f = this.rig.target;
    this.sun.position.set(f.x + 40, 90, f.z + 25);
    this.sun.target.position.copy(f);
  }

  render(dt: number) {
    this.rig.update(dt);
    this.updateSun();
    this.renderer.render(this.scene, this.rig.camera);
  }
}

const toon = (color: number) => new MeshToonMaterial({ color });

/** Milestone-1 placeholder "test range": ground, a street cross, a few blocks, a squad marker, an alien. */
export function buildTestRange(scene: Scene): { player: Group } {
  const ground = new Mesh(new PlaneGeometry(400, 400), toon(palette.ground));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const roadMat = toon(palette.road);
  for (const [w, d] of [[400, 10], [10, 400]] as const) {
    const road = new Mesh(new PlaneGeometry(w, d), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.02;
    road.receiveShadow = true;
    scene.add(road);
  }

  let i = 0;
  for (const qx of [-1, 1]) {
    for (const qz of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const h = 6 + ((i * 7) % 13);
        const b = new Mesh(new BoxGeometry(14, h, 12), toon(palette.building[i % palette.building.length]!));
        b.position.set(qx * (18 + k * 20), h / 2, qz * (16 + (k % 2) * 18));
        b.castShadow = b.receiveShadow = true;
        scene.add(b);
        i++;
      }
    }
  }

  const player = new Group();
  const body = new Mesh(new CylinderGeometry(0.45, 0.55, 1.3, 10), toon(palette.squad));
  body.position.y = 0.65;
  const head = new Mesh(new SphereGeometry(0.38, 12, 10), toon(0xffd7b0));
  head.position.y = 1.6;
  for (const m of [body, head]) m.castShadow = true;
  player.add(body, head);
  scene.add(player);

  const alien = new Mesh(new SphereGeometry(0.7, 12, 10), toon(palette.alien));
  alien.position.set(6, 0.9, -24);
  alien.castShadow = true;
  scene.add(alien);

  return { player };
}
