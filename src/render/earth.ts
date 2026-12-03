import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, CanvasTexture, Color, Mesh, PerspectiveCamera, Points,
  PointsMaterial, Raycaster, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, Vector2, Vector3,
} from "three";
import { latToTileY, MERC_MAX_LAT } from "../mapgen/tilemath";
import { tuning } from "../game/tuning";
import type { TileProvider } from "./tiles";

const DEG = Math.PI / 180;
export const EARTH_RADIUS_M = 6_371_000;
const SPACE = 0x0b1430;

/** Unit vector for lat/lon (lon 0 faces +z, north = +y, east = +x). */
export function latLonToDir(lat: number, lon: number, out = new Vector3()) {
  const c = Math.cos(lat * DEG);
  return out.set(c * Math.sin(lon * DEG), Math.sin(lat * DEG), c * Math.cos(lon * DEG));
}

/** Sphere whose UVs follow Web Mercator, so map tiles can be drawn straight into its texture. */
function mercatorSphere(rows = 90, cols = 180) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const lat = 90 - (180 * r) / rows;
    const v = 1 - latToTileY(Math.max(-MERC_MAX_LAT, Math.min(MERC_MAX_LAT, lat)), 0);
    for (let c = 0; c <= cols; c++) {
      const lon = -180 + (360 * c) / cols;
      const d = latLonToDir(lat, lon);
      pos.push(d.x, d.y, d.z);
      uv.push(c / cols, v);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c, b = a + cols + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  return g;
}

function glowTexture(inner: string, outer: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.25, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

export type GlobePick = { kind: "pin"; index: number } | { kind: "globe"; lat: number; lon: number };

/**
 * The start-screen Earth: a sphere wearing low-zoom map tiles (same look as the map we dive into), soft lighting,
 * an atmosphere rim, stars, glowing pins for featured places and a pulsing marker for the chosen target.
 */
export class Earth {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(tuning.camera.fovDeg, 1, 0.001, 100);
  private readonly globe: Mesh;
  private readonly atmosphere: Mesh;
  private readonly texture: CanvasTexture;
  private readonly canvas: HTMLCanvasElement;
  private dirty = false;
  private readonly pins: Sprite[] = [];
  private readonly target: Sprite;
  private readonly raycaster = new Raycaster();
  private altU = 1;
  private width = 1;
  private height = 1;
  private offset = 1;

  constructor(provider: TileProvider, zoom: number) {
    this.scene.background = new Color(SPACE);
    // texture: one canvas, tiles drawn in as they arrive
    const size = 256 * 2 ** zoom;
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.canvas.height = size;
    const g = this.canvas.getContext("2d")!;
    g.fillStyle = "#aad3df";
    g.fillRect(0, 0, size, size);
    this.texture = new CanvasTexture(this.canvas);
    this.texture.anisotropy = 4;
    for (let y = 0; y < 2 ** zoom; y++) {
      for (let x = 0; x < 2 ** zoom; x++) {
        provider.load(zoom, x, y).then((img) => { g.drawImage(img, x * 256, y * 256, 256, 256); this.dirty = true; }, () => {});
      }
    }

    this.globe = new Mesh(mercatorSphere(), new ShaderMaterial({
      uniforms: { map: { value: this.texture } },
      vertexShader: `varying vec2 vUv; varying vec3 vN;
        void main() { vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 vN;
        void main() {
          vec3 c = texture2D(map, vUv).rgb;
          float l = dot(normalize(vN), normalize(vec3(-0.35, 0.45, 0.82)));
          float shade = 0.42 + 0.62 * smoothstep(-0.25, 0.85, l);
          float rim = pow(1.0 - max(normalize(vN).z, 0.0), 3.0);
          gl_FragColor = vec4(c * shade + vec3(0.35, 0.62, 1.0) * rim * 0.55, 1.0);
        }`,
    }));
    this.atmosphere = new Mesh(new SphereGeometry(1.07, 64, 32), new ShaderMaterial({
      uniforms: { strength: { value: 1 } },
      vertexShader: `varying vec3 vN; void main() { vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float strength; varying vec3 vN;
        void main() { float i = pow(max(0.0, 0.72 - dot(vN, vec3(0.0, 0.0, 1.0))), 3.0); gl_FragColor = vec4(0.45, 0.72, 1.0, 1.0) * i * strength; }`,
      side: BackSide, blending: AdditiveBlending, transparent: true, depthWrite: false,
    }));
    this.scene.add(this.globe, this.atmosphere, this.stars());

    const pinTex = glowTexture("rgba(255,210,63,0.95)", "rgba(255,160,0,0)");
    this.target = new Sprite(new SpriteMaterial({ map: glowTexture("rgba(200,110,255,0.95)", "rgba(150,60,255,0)"), blending: AdditiveBlending, depthWrite: false }));
    this.target.visible = false;
    this.scene.add(this.target);
    this.pinTexture = pinTex;
  }

  private readonly pinTexture: CanvasTexture;

  private stars() {
    const n = 1400, p = new Float32Array(n * 3);
    let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      p.set([r * Math.cos(a) * 40, u * 40, r * Math.sin(a) * 40], i * 3);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(p, 3));
    return new Points(g, new PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.8 }));
  }

  /** Glowing pins for featured places. */
  setPins(places: { lat: number; lon: number }[]) {
    for (const p of this.pins) this.scene.remove(p);
    this.pins.length = 0;
    for (const pl of places) {
      const s = new Sprite(new SpriteMaterial({ map: this.pinTexture, blending: AdditiveBlending, depthWrite: false }));
      s.position.copy(latLonToDir(pl.lat, pl.lon).multiplyScalar(1.004));
      this.pins.push(s);
      this.scene.add(s);
    }
  }

  setPinsVisible(on: boolean) { for (const p of this.pins) p.visible = on; }

  /** Pulsing invasion marker on the globe (null hides it). */
  setTarget(t: { lat: number; lon: number } | null) {
    this.target.visible = !!t;
    if (t) this.target.position.copy(latLonToDir(t.lat, t.lon).multiplyScalar(1.004));
  }

  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.camera.aspect = w / h;
    this.applyOffset();
  }

  /** offset 1 = globe pushed right to make room for the start panel (wide screens only), 0 = centred. */
  setView(lat: number, lon: number, altM: number, offset = 0) {
    this.altU = altM / EARTH_RADIUS_M;
    latLonToDir(lat, lon, this.camera.position).multiplyScalar(1 + this.altU);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, 0, 0);
    this.camera.near = Math.max(1e-7, this.altU * 0.25);
    this.camera.far = 60;
    if (offset !== this.offset) { this.offset = offset; }
    this.applyOffset();
  }

  private applyOffset() {
    const dx = this.width > 900 ? this.offset * this.width * 0.15 : 0;
    if (dx > 0.5) this.camera.setViewOffset(this.width, this.height, -dx, 0, this.width, this.height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  update(time: number) {
    if (this.dirty) { this.texture.needsUpdate = true; this.dirty = false; }
    // atmosphere fades out as we drop into it
    (this.atmosphere.material as ShaderMaterial).uniforms.strength!.value = Math.min(1, Math.max(0, (this.altU - 0.05) / 0.25));
    const pinScale = 0.05 * (this.altU + 0.15);
    this.pins.forEach((p, i) => p.scale.setScalar(pinScale * (1 + 0.15 * Math.sin(time * 3 + i))));
    if (this.target.visible) this.target.scale.setScalar(0.04 * (this.altU + 0.05) * (1 + 0.3 * Math.sin(time * 6)));
  }

  /** What is under a screen point (NDC): a pin, a spot on the globe, or space. */
  pick(ndc: Vector2): GlobePick | null {
    this.raycaster.setFromCamera(ndc, this.camera);
    const pinHits = this.raycaster.intersectObjects(this.pins.filter((p) => p.visible), false);
    const globeHit = this.raycaster.intersectObject(this.globe, false)[0];
    const pin = pinHits[0];
    if (pin && (!globeHit || pin.distance <= globeHit.distance + 0.02)) return { kind: "pin", index: this.pins.indexOf(pin.object as Sprite) };
    if (!globeHit) return null;
    const p = globeHit.point.clone().normalize();
    return { kind: "globe", lat: Math.asin(p.y) / DEG, lon: Math.atan2(p.x, p.z) / DEG };
  }

  get altitudeM() { return this.altU * EARTH_RADIUS_M; }
}
