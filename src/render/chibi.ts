// Chibi characters at real scale (section 6d + "same scale as the houses"): big heads and stubby limbs for charm,
// but a soldier is ~1.8 m tall and ~0.6 m wide, so a storey (3.2 m) is almost two soldiers high and a door is
// taller than them. The squad is a neighbourhood resistance: hoodies, work gear and bike helmets in muted colours,
// with team accents in safety orange and teal. Aliens use the alien palette only (purple, acid, magenta).
// Used by SquadView / AlienView; also shown on lineup.html. Same contract as the old models.ts placeholders:
// faces +Z, origin at the feet, userData.gun = the gun (recoil / reload animation).
import {
  BoxGeometry, CanvasTexture, CapsuleGeometry, CircleGeometry, ConeGeometry, CylinderGeometry, DataTexture, Group,
  Mesh, MeshBasicMaterial, MeshToonMaterial, NearestFilter, RedFormat, SphereGeometry, TorusGeometry,
  type BufferGeometry, type ColorRepresentation, type MeshToonMaterialParameters,
} from "three";
import { outlined, type SoldierLook } from "./models";
import { PALETTE } from "./palette";

const gradient = (() => {
  const t = new DataTexture(new Uint8Array([120, 190, 255]), 3, 1, RedFormat);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
})();
const toon = (color: ColorRepresentation, extra: MeshToonMaterialParameters = {}) => new MeshToonMaterial({ color, gradientMap: gradient, ...extra });

/** Overall soldier height (top of the head gear), meters. */
export const CHIBI_SOLDIER_HEIGHT = 1.8;

const SKIN = [0xf2c9a0, 0xd9a47c, 0x9c6b4a];
const INK = 0x1d1d26;

function part(g: Group, geo: BufferGeometry, color: ColorRepresentation, x: number, y: number, z: number, extra?: MeshToonMaterialParameters) {
  const m = new Mesh(geo, toon(color, extra));
  m.position.set(x, y, z);
  m.castShadow = true;
  g.add(m);
  return m;
}

/** Soft dark disc under a character (cheap contact shadow that reads at any camera angle). */
export function blobShadow(radius: number): Mesh {
  const mat = new MeshBasicMaterial({ color: 0x141028, transparent: true, opacity: 0.35, depthWrite: false });
  const m = new Mesh(new CircleGeometry(radius, 24), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.03;
  m.name = "blob-shadow";
  m.renderOrder = 1;
  if (typeof document === "undefined") return m; // unit tests (Node): flat disc is fine
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  const gr = ctx.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, "rgba(20,16,40,0.55)");
  gr.addColorStop(1, "rgba(20,16,40,0)");
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, 64, 64);
  mat.map = new CanvasTexture(c);
  mat.color.setHex(0xffffff);
  mat.opacity = 1;
  return m;
}

/** Face: two dot eyes and a hint of cheeks on the front of a head of radius r centred at (0, y, 0). */
function face(g: Group, y: number, r: number) {
  const eyeGeo = new SphereGeometry(r * 0.13, 10, 8);
  for (const s of [-1, 1]) {
    const e = part(g, eyeGeo, INK, s * r * 0.36, y + r * 0.02, r * 0.9);
    e.scale.set(0.8, 1.15, 0.5);
    const shine = part(g, new SphereGeometry(r * 0.045, 6, 4), 0xffffff, s * r * 0.33, y + r * 0.08, r * 0.96);
    shine.castShadow = false;
    const cheek = part(g, new SphereGeometry(r * 0.12, 8, 6), 0xf08a8a, s * r * 0.58, y - r * 0.2, r * 0.76);
    cheek.scale.set(1, 0.6, 0.3);
    cheek.castShadow = false;
  }
}

/**
 * Squad member, chibi style, ~1.8 m. Hawk = sniper (teal beanie, scarf, long scoped rifle), Brick = assault
 * (orange hard hat, hi-vis vest, RK-7 "Rowhouse" assault rifle), Ghost = infiltrator (dark hood, teal visor,
 * suppressed pistol). `accent` is the per-soldier colour used for the shoulder patch (selection ring colour).
 */
export function makeChibiSoldier(look: SoldierLook, accent: ColorRepresentation = PALETTE.teamOrange): Group {
  const g = new Group();
  const stocky = look === "brick" ? 1.14 : look === "ghost" ? 0.94 : 1;
  const skin = SKIN[look === "brick" ? 1 : look === "ghost" ? 2 : 0]!;
  const jacket = look === "hawk" ? 0x5f7a6a : look === "brick" ? 0x2f3e5c : 0x3a3550;
  const pants = look === "brick" ? 0x46505e : 0x353b48;

  // legs + boots + knee pads
  for (const s of [-1, 1]) {
    const leg = part(g, new CapsuleGeometry(0.085, 0.3, 4, 10), pants, s * 0.11 * stocky, 0.36, 0);
    leg.scale.x = stocky;
    part(g, new BoxGeometry(0.16 * stocky, 0.12, 0.26), look === "ghost" ? PALETTE.teamTeal : 0x3b2f2a, s * 0.11 * stocky, 0.06, 0.04);
    if (look !== "ghost") part(g, new SphereGeometry(0.075, 8, 6), 0x2a2a30, s * 0.11 * stocky, 0.38, 0.07).scale.set(1, 1, 0.6);
  }
  // torso (hoodie / jacket)
  const torso = part(g, new CapsuleGeometry(0.2, 0.24, 6, 14), jacket, 0, 0.9, 0);
  torso.scale.set(stocky * 1.05, 1, stocky * 0.82);
  // belt with team-teal buckle
  part(g, new CylinderGeometry(0.205 * stocky, 0.205 * stocky, 0.06, 14), 0x2a2a30, 0, 0.66, 0).scale.z = 0.82;
  part(g, new BoxGeometry(0.07, 0.05, 0.03), PALETTE.teamTeal, 0, 0.66, 0.17 * stocky);
  // arms: reach forward to hold the gun
  for (const s of [-1, 1]) {
    const arm = part(g, new CapsuleGeometry(0.065, 0.26, 4, 8), jacket, s * 0.27 * stocky, 0.98, 0.1);
    arm.rotation.x = -1.0;
    arm.rotation.z = s * 0.15;
    part(g, new SphereGeometry(0.065, 8, 6), look === "brick" ? 0xc79a3a : 0x2a2a30, s * 0.2, 0.9, 0.3); // gloves
  }
  // team armband (left) + role patch (right)
  part(g, new CylinderGeometry(0.075, 0.075, 0.07, 10), PALETTE.teamOrange, -0.28 * stocky, 1.05, 0.03).rotation.x = -1.0;
  part(g, new BoxGeometry(0.02, 0.08, 0.08), accent, 0.31 * stocky, 1.08, 0);
  // backpack
  part(g, new BoxGeometry(0.34 * stocky, 0.4, 0.18), look === "ghost" ? 0x2b2840 : 0x56603f, 0, 0.95, -0.21 * stocky);
  part(g, new BoxGeometry(0.36 * stocky, 0.05, 0.19), PALETTE.teamTeal, 0, 0.88, -0.21 * stocky);

  // head
  const headY = 1.47, headR = 0.27;
  part(g, new SphereGeometry(headR, 20, 16), skin, 0, headY, 0);
  face(g, headY, headR);
  if (look === "hawk") {
    // beanie + goggles on the forehead + scarf
    const beanie = part(g, new SphereGeometry(headR * 1.06, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), PALETTE.teamTeal, 0, headY + 0.04, -0.01);
    beanie.scale.y = 1.1;
    part(g, new TorusGeometry(headR * 1.02, 0.035, 6, 20), 0x1f8f86, 0, headY + 0.05, 0).rotation.x = Math.PI / 2;
    part(g, new SphereGeometry(0.06, 8, 6), PALETTE.offWhite, 0, headY + 0.36, -0.02); // pompom
    for (const s of [-1, 1]) part(g, new CylinderGeometry(0.06, 0.06, 0.04, 10), 0x2f80ed, s * 0.1, headY + 0.13, headR * 0.92).rotation.x = Math.PI / 2;
    part(g, new TorusGeometry(0.17, 0.06, 8, 16), PALETTE.teamOrange, 0, 1.2, 0).rotation.x = Math.PI / 2;
  } else if (look === "brick") {
    // hard hat with brim + hi-vis vest stripes
    part(g, new SphereGeometry(headR * 1.1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), PALETTE.teamOrange, 0, headY + 0.06, 0);
    part(g, new CylinderGeometry(headR * 1.32, headR * 1.32, 0.03, 20), PALETTE.teamOrange, 0, headY + 0.07, 0.03);
    part(g, new BoxGeometry(0.04, 0.1, headR * 1.8), 0xe06a1c, 0, headY + 0.3, 0); // ridge
    const vest = part(g, new CylinderGeometry(0.23 * stocky, 0.24 * stocky, 0.42, 14, 1, true), PALETTE.teamOrange, 0, 0.92, 0);
    vest.scale.z = 0.84;
    (vest.material as MeshToonMaterial).side = 2;
    for (const y of [0.82, 0.98]) part(g, new CylinderGeometry(0.236 * stocky, 0.236 * stocky, 0.035, 14, 1, true), 0xf3f3e8, 0, y, 0).scale.z = 0.84;
  } else {
    // hood (bigger shell behind the head with a soft point) + teal visor band
    const hood = part(g, new SphereGeometry(headR * 1.16, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), jacket, 0, headY + 0.02, -0.04);
    hood.rotation.x = -0.35;
    part(g, new ConeGeometry(0.1, 0.18, 8), jacket, 0, headY + 0.24, -0.22).rotation.x = -1.1;
    part(g, new BoxGeometry(headR * 1.7, 0.07, 0.06), PALETTE.teamTeal, 0, headY + 0.07, headR * 0.86, { emissive: PALETTE.teamTeal, emissiveIntensity: 0.4 });
  }

  // guns (fictional): held in front, slightly to the right, pointing +Z
  const gun = new Group();
  const dark = 0x23262e;
  if (look === "hawk") {
    // LB-9 Longbow: long barrel, big scope, wooden stock
    part(gun, new BoxGeometry(0.06, 0.09, 0.62), dark, 0, 0, 0.15);
    part(gun, new CylinderGeometry(0.022, 0.022, 0.55, 8), dark, 0, 0.02, 0.72).rotation.x = Math.PI / 2;
    part(gun, new BoxGeometry(0.06, 0.12, 0.28), 0x9a6b45, 0, -0.03, -0.25);
    part(gun, new CylinderGeometry(0.035, 0.035, 0.24, 10), 0x2f80ed, 0, 0.08, 0.15).rotation.x = Math.PI / 2;
  } else if (look === "brick") {
    // RK-7 "Rowhouse" assault rifle: receiver, curved mag, stock, handguard with teal tape, short barrel
    part(gun, new BoxGeometry(0.08, 0.12, 0.42), dark, 0, 0, 0.1);
    part(gun, new BoxGeometry(0.07, 0.09, 0.2), 0x3c4250, 0, 0.01, 0.4);
    part(gun, new CylinderGeometry(0.075, 0.075, 0.04, 10), PALETTE.teamTeal, 0, 0.01, 0.36).rotation.x = Math.PI / 2;
    part(gun, new CylinderGeometry(0.02, 0.02, 0.18, 8), dark, 0, 0.02, 0.58).rotation.x = Math.PI / 2;
    const mag = part(gun, new BoxGeometry(0.05, 0.18, 0.08), 0x3c4250, 0, -0.13, 0.17);
    mag.rotation.x = 0.3;
    part(gun, new BoxGeometry(0.06, 0.1, 0.2), dark, 0, -0.02, -0.2);
    part(gun, new BoxGeometry(0.03, 0.04, 0.12), dark, 0, 0.09, 0.1); // sight rail
  } else {
    // Hush pistol with a long suppressor
    part(gun, new BoxGeometry(0.05, 0.08, 0.16), dark, 0, 0, 0.05);
    part(gun, new CylinderGeometry(0.03, 0.03, 0.2, 10), 0x3c4250, 0, 0.01, 0.23).rotation.x = Math.PI / 2;
    part(gun, new BoxGeometry(0.045, 0.1, 0.05), dark, 0, -0.07, -0.01).rotation.x = 0.25;
  }
  gun.position.set(0.13, 0.95, 0.33);
  g.add(gun);
  g.userData.gun = gun;

  outlined(g, 0.018);
  g.add(blobShadow(0.42 * stocky));
  return g;
}

/** Drone: ~1.4 m purple blob on stubby feet, one big acid eye, antennae with glowing magenta tips. */
export function makeChibiDrone(): Group {
  const g = new Group();
  const body = part(g, new SphereGeometry(0.42, 20, 16), PALETTE.alienPurple, 0, 0.78, 0);
  body.scale.set(1, 1.05, 0.95);
  part(g, new SphereGeometry(0.3, 16, 12), 0xb79bff, 0, 0.66, 0.16).scale.set(1, 1, 0.7); // belly
  part(g, new SphereGeometry(0.19, 16, 12), 0xf6ffe8, 0, 0.92, 0.34);
  part(g, new SphereGeometry(0.1, 12, 8), PALETTE.acid, 0, 0.92, 0.5, { emissive: PALETTE.acid, emissiveIntensity: 0.8 });
  part(g, new SphereGeometry(0.045, 8, 6), INK, 0, 0.92, 0.585);
  for (const s of [-1, 1]) {
    part(g, new SphereGeometry(0.12, 10, 8), 0x5e2fc0, s * 0.18, 0.12, 0.05).scale.set(1, 0.7, 1.3); // feet
    const ant = part(g, new CylinderGeometry(0.02, 0.025, 0.36, 6), 0x5e2fc0, s * 0.16, 1.32, 0);
    ant.rotation.z = -s * 0.35;
    part(g, new SphereGeometry(0.06, 10, 8), PALETTE.magenta, s * 0.23, 1.5, 0, { emissive: PALETTE.magenta, emissiveIntensity: 0.9 });
  }
  outlined(g, 0.018);
  g.add(blobShadow(0.5));
  return g;
}

/** Brute: ~2.6 m hulking magenta-purple bruiser, small head, acid eyes, long arms, glowing back spikes. */
export function makeChibiBrute(): Group {
  const g = new Group();
  const body = part(g, new SphereGeometry(0.75, 20, 16), 0x7a3fd6, 0, 1.35, 0);
  body.scale.set(1.1, 1.05, 0.88);
  part(g, new SphereGeometry(0.55, 16, 12), 0xd2a8ff, 0, 1.18, 0.36).scale.set(1, 0.95, 0.55);
  const headY = 2.25;
  part(g, new SphereGeometry(0.34, 16, 12), 0x5e2fc0, 0, headY, 0.22);
  for (const s of [-1, 1]) {
    part(g, new SphereGeometry(0.075, 10, 8), PALETTE.acid, s * 0.13, headY + 0.05, 0.5, { emissive: PALETTE.acid, emissiveIntensity: 0.9 });
    const arm = part(g, new CapsuleGeometry(0.17, 0.75, 4, 10), 0x5e2fc0, s * 0.85, 1.15, 0.2);
    arm.rotation.z = s * 0.25;
    part(g, new SphereGeometry(0.27, 12, 10), 0x4a2496, s * 1.0, 0.45, 0.28); // fists
    part(g, new CapsuleGeometry(0.2, 0.3, 4, 10), 0x4a2496, s * 0.35, 0.35, 0); // legs
  }
  for (let k = 0; k < 3; k++) {
    const spike = part(g, new ConeGeometry(0.13, 0.45, 6), PALETTE.acid, 0, 1.95 - k * 0.38, -0.6 + k * 0.05, { emissive: PALETTE.acid, emissiveIntensity: 0.5 });
    spike.rotation.x = -0.9;
  }
  outlined(g, 0.022);
  g.add(blobShadow(0.95));
  return g;
}
