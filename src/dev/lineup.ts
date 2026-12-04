// Character lineup for review (milestone G): the new chibi squad and aliens next to a three-storey facade, a door,
// a car and a 1 m ruler, in a straight-on view and in the gameplay camera angle. Open /lineup.html.
// Compare: the old placeholder soldier stands on the far left.
import {
  AmbientLight, BoxGeometry, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshToonMaterial,
  PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, Scene, Vector3, WebGLRenderer, type Object3D,
} from "three";
import { blobShadow, makeChibiBrute, makeChibiDrone, makeChibiSoldier } from "../render/chibi";
import { makeSoldier } from "../render/models";
import { PALETTE } from "../render/palette";

const root = document.getElementById("c")!;
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
renderer.setScissorTest(true);
root.appendChild(renderer.domElement);

const scene = new Scene();
scene.background = new Color(0xcfe3ee);
scene.add(new HemisphereLight(0xfff6e8, 0xb9b39f, 1.3), new AmbientLight(0xffffff, 0.25));
const sun = new DirectionalLight(0xfff1d6, 2.2);
sun.position.set(-8, 14, 10);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 14, bottom: -6, near: 1, far: 50 });
scene.add(sun);

const mat = (c: number) => new MeshToonMaterial({ color: c });
const box = (w: number, h: number, d: number, c: number, x: number, y: number, z: number, parent: Object3D = scene) => {
  const m = new Mesh(new BoxGeometry(w, h, d), mat(c));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
};

// ground: street, curb, sidewalk
const street = new Mesh(new PlaneGeometry(400, 400), mat(PALETTE.asphalt));
street.rotation.x = -Math.PI / 2;
street.receiveShadow = true;
scene.add(street);
box(40, 0.12, 6, PALETTE.pavement, 0, 0.06, -1);
box(40, 0.14, 0.25, PALETTE.curb, 0, 0.07, 2.1);

// facade: 3 storeys × 3.2 m, windows 1.2×1.5 m, a 2.1 m door
const STOREY = 3.2, W = 22;
const facade = new Group();
box(W, STOREY * 3, 1, PALETTE.cream, 0, STOREY * 1.5, -4.5, facade);
box(W, 0.6, 1.1, 0xd9cdb4, 0, 0.3, -4.45, facade); // plinth
for (let f = 0; f < 3; f++) for (let i = 0; i < 9; i++) {
  const x = -W / 2 + 1.4 + i * 2.4;
  if (f === 0 && i === 4) continue;
  box(1.2, 1.5, 0.1, PALETTE.window, x, f * STOREY + 1.1 + 0.75, -3.98, facade);
}
box(1.1, 2.1, 0.12, 0x6b4a3a, -W / 2 + 1.4 + 4 * 2.4, 0.12 + 1.05, -3.97, facade); // door
scene.add(facade);
// car (4.4 × 1.45 × 1.8)
const car = new Group();
box(4.4, 0.8, 1.8, 0x6e9fd6, 0, 0.55, 0, car);
box(2.4, 0.6, 1.6, 0x6e9fd6, -0.2, 1.15, 0, car);
car.position.set(8.5, 0, 3.8);
scene.add(car);
// 1 m ruler up to one storey
for (let m = 0; m < 4; m++) box(0.12, m === 3 ? 0.2 : 1, 0.12, m % 2 ? 0xffffff : 0xd64545, -10.5, m + (m === 3 ? 0.1 : 0.5), -1, scene);

// the cast
const cast: { o: Object3D; name: string }[] = [
  { o: (() => { const g = makeSoldier(0x2f80ed, "hawk"); g.add(blobShadow(0.6)); return g; })(), name: "old placeholder" },
  { o: makeChibiSoldier("hawk", 0x2f80ed), name: "Hawk · Sniper · LB-9 Longbow" },
  { o: makeChibiSoldier("brick", 0xe8743b), name: "Brick · Assault · RK-7 Rowhouse" },
  { o: makeChibiSoldier("ghost", 0x7d5ce0), name: "Ghost · Infiltrator · Hush" },
  { o: makeChibiDrone(), name: "Drone" },
  { o: makeChibiBrute(), name: "Brute" },
];
const X0 = -7.6, DX = 2.6;
// three-quarter turn so the guns read in profile
cast.forEach((c, i) => { c.o.position.set(X0 + i * DX, 0.12, 0); c.o.rotation.y = 0.75; scene.add(c.o); });

// two views: straight on (eye height ~1.6 m), and the gameplay angle (~50° down, as in the game)
const close = new PerspectiveCamera(30, 1, 0.1, 200);
close.position.set(-1.1, 1.5, 10.5);
close.lookAt(-1.1, 1.25, 0);
const front = new PerspectiveCamera(30, 1, 0.1, 200);
front.position.set(-1.5, 4.2, 34);
front.lookAt(-1.5, 4.0, -2);
const game = new PerspectiveCamera(45, 1, 0.1, 400);
game.position.set(0, 20, 18);
game.lookAt(0, 0.5, -0.5);

const labels = cast.map((c) => {
  const d = document.createElement("div");
  d.className = "label";
  d.textContent = c.name;
  document.body.appendChild(d);
  return d;
});
const titles = ["Close-up", "Scale – 3 storeys × 3.2 m, door 2.1 m, ruler in 1 m steps", "Gameplay camera angle"].map((t) => {
  const d = document.createElement("div");
  d.className = "title";
  d.textContent = t;
  document.body.appendChild(d);
  return d;
});

const v = new Vector3();
function frame() {
  const w = innerWidth, h = innerHeight, wide = w > h * 1.2;
  renderer.setSize(w, h);
  // viewport y is from the bottom
  const views = wide
    ? [{ cam: close, x: 0, y: h * 0.42, w, h: h * 0.58 }, { cam: front, x: 0, y: 0, w: w / 2, h: h * 0.42 }, { cam: game, x: w / 2, y: 0, w: w / 2, h: h * 0.42 }]
    : [{ cam: close, x: 0, y: h * 0.5, w, h: h * 0.5 }, { cam: front, x: 0, y: h * 0.25, w, h: h * 0.25 }, { cam: game, x: 0, y: 0, w, h: h * 0.25 }];
  views.forEach((vw, k) => {
    vw.cam.aspect = vw.w / vw.h;
    vw.cam.updateProjectionMatrix();
    renderer.setViewport(vw.x, vw.y, vw.w, vw.h);
    renderer.setScissor(vw.x, vw.y, vw.w, vw.h);
    renderer.render(scene, vw.cam);
    titles[k]!.style.left = `${vw.x + 8}px`;
    titles[k]!.style.top = `${h - vw.y - vw.h + 8}px`;
  });
  // labels under the characters in the close-up
  const f = views[0]!;
  cast.forEach((c, i) => {
    v.set(c.o.position.x, 0.1, 0.9).project(close);
    labels[i]!.style.left = `${f.x + (v.x * 0.5 + 0.5) * f.w}px`;
    labels[i]!.style.top = `${h - f.y - f.h + (-v.y * 0.5 + 0.5) * f.h + (i % 2) * 18}px`;
  });
  requestAnimationFrame(frame);
}
frame();
(window as unknown as { __lineupReady: boolean }).__lineupReady = true;
