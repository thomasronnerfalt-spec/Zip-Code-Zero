import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Group, LineBasicMaterial,
  LineLoop, Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, SphereGeometry, Texture, TorusGeometry, type IUniform,
} from "three";
import { makeProjection } from "../mapgen/project";
import { tileSizeM, tileXToLon, tileYToLat, tilesAround } from "../mapgen/tilemath";
import type { TileProvider } from "./tiles";

const Y = -0.12; // just under the level's ground, so the level covers the map where it exists

/** Zoom levels stacked for the dive (coarse → fine) and how many tiles across each one is. */
const LEVELS: [zoom: number, n: number][] = [[5, 3], [7, 3], [9, 3], [11, 3], [13, 3], [15, 4], [16, 4]];

const tileVertex = `varying vec2 vUv; varying vec2 vXZ;
  void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vXZ = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const tileFragment = `uniform sampler2D map; uniform float opacity; uniform float ready; uniform float inner; uniform float outer;
  varying vec2 vUv; varying vec2 vXZ;
  void main() {
    vec4 c = texture2D(map, vUv);
    float grey = dot(c.rgb, vec3(0.3, 0.59, 0.11));
    vec3 col = mix(c.rgb, vec3(grey), 0.12) * 0.97;
    float a = opacity * ready * (1.0 - smoothstep(inner, outer, length(vXZ)));
    gl_FragColor = vec4(col, a);
  }`;

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(220,140,255,0.9)");
  grad.addColorStop(0.45, "rgba(170,80,255,0.45)");
  grad.addColorStop(1, "rgba(140,40,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

function makeShip() {
  const g = new Group();
  const hull = new Mesh(new CylinderGeometry(1, 0.55, 0.28, 20), new MeshBasicMaterial({ color: 0x6a5a8e }));
  const dome = new Mesh(new SphereGeometry(0.42, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), new MeshBasicMaterial({ color: 0x9bff6a }));
  dome.position.y = 0.12;
  const rim = new Mesh(new TorusGeometry(0.98, 0.07, 6, 28), new MeshBasicMaterial({ color: 0xd28bff }));
  rim.rotation.x = Math.PI / 2;
  const beam = new Mesh(new CylinderGeometry(0.3, 1.4, 6, 16, 1, true), new MeshBasicMaterial({ color: 0xc06bff, transparent: true, opacity: 0.18, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }));
  beam.position.y = -3.1;
  g.add(hull, dome, rim, beam);
  return g;
}

/**
 * The flat map we dive through: stacked tile pyramids around the level (each finer level fades out at its edge so
 * the coarser one shows through), the invasion zone glowing on it, and alien ships circling over the target.
 * Lives in the level's local meters (x east, z south, origin = level centre).
 */
export class MapLayer {
  readonly group = new Group();
  private readonly opacity: IUniform<number> = { value: 0 };
  private readonly tiles: { mat: ShaderMaterial; ready: number; loaded: boolean }[] = [];
  private readonly ships: Group[] = [];
  private readonly zoneGlow: Mesh;
  private readonly zoneLine: LineLoop;
  private readonly zoneFill: Mesh;
  private readonly glowTex = glowTexture();
  private disposed = false;

  constructor(provider: TileProvider, lat: number, lon: number, private readonly sizeM: number) {
    const proj = makeProjection(lat, lon);
    LEVELS.forEach(([z, n], li) => {
      if (z > provider.maxZoom) return;
      const { tiles, safeTiles } = tilesAround(lat, lon, z, n);
      const safe = safeTiles * tileSizeM(lat, z);
      for (const t of tiles) {
        const [x0, z0] = proj.toLocal(tileYToLat(t.y, z), tileXToLon(t.x, z));
        const [x1, z1] = proj.toLocal(tileYToLat(t.y + 1, z), tileXToLon(t.x + 1, z));
        const geo = new BufferGeometry();
        geo.setAttribute("position", new BufferAttribute(new Float32Array([x0, Y, z0, x1, Y, z0, x0, Y, z1, x1, Y, z1]), 3));
        geo.setAttribute("uv", new BufferAttribute(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), 2));
        geo.setIndex([0, 2, 1, 2, 3, 1]);
        const mat = new ShaderMaterial({
          uniforms: { map: { value: null as Texture | null }, opacity: this.opacity, ready: { value: 0 }, inner: { value: safe * 0.6 }, outer: { value: safe } },
          vertexShader: tileVertex, fragmentShader: tileFragment, transparent: true, depthWrite: false, side: DoubleSide,
        });
        const mesh = new Mesh(geo, mat);
        mesh.renderOrder = -10 + li; // finer on top
        mesh.frustumCulled = false;
        this.group.add(mesh);
        const entry = { mat, ready: 0, loaded: false };
        this.tiles.push(entry);
        provider.load(z, t.wx, t.y).then((img) => {
          if (this.disposed) return;
          const tex = new Texture(img as HTMLImageElement);
          tex.needsUpdate = true;
          tex.anisotropy = 4;
          mat.uniforms.map!.value = tex;
          entry.loaded = true;
        }, () => {});
      }
    });

    // invasion zone: purple glow you can see from far up, plus the exact square of the level
    const half = sizeM / 2;
    this.zoneGlow = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: this.glowTex, transparent: true, depthWrite: false, blending: AdditiveBlending }));
    this.zoneGlow.rotation.x = -Math.PI / 2;
    this.zoneGlow.position.y = Y + 0.05;
    this.zoneGlow.renderOrder = 5;
    this.zoneFill = new Mesh(new PlaneGeometry(sizeM, sizeM), new MeshBasicMaterial({ color: 0xa04dff, transparent: true, opacity: 0.18, depthWrite: false }));
    this.zoneFill.rotation.x = -Math.PI / 2;
    this.zoneFill.position.y = Y + 0.06;
    this.zoneFill.renderOrder = 6;
    const sq = new BufferGeometry();
    sq.setAttribute("position", new BufferAttribute(new Float32Array([-half, 0.4, -half, half, 0.4, -half, half, 0.4, half, -half, 0.4, half]), 3));
    this.zoneLine = new LineLoop(sq, new LineBasicMaterial({ color: 0xc06bff, transparent: true }));
    this.group.add(this.zoneGlow, this.zoneFill, this.zoneLine);

    for (let i = 0; i < 3; i++) {
      const s = makeShip();
      s.scale.setScalar(20 + i * 4);
      this.ships.push(s);
      this.group.add(s);
    }
  }

  /** alpha = map opacity from the flight; altM = camera altitude (for the glow size and ships). */
  update(time: number, dt: number, alpha: number, altM: number) {
    this.opacity.value = alpha;
    for (const t of this.tiles) {
      if (!t.loaded || t.ready >= 1) continue;
      t.ready = Math.min(1, t.ready + dt * 3);
      t.mat.uniforms.ready!.value = t.ready;
    }
    const glow = Math.max(this.sizeM * 2.2, altM * 0.09) * (1 + 0.12 * Math.sin(time * 4));
    this.zoneGlow.scale.set(glow, glow, 1);
    (this.zoneGlow.material as MeshBasicMaterial).opacity = alpha * Math.min(1, altM / 3000);
    (this.zoneFill.material as MeshBasicMaterial).opacity = alpha * 0.18 * Math.min(1, altM / 1500);
    (this.zoneLine.material as LineBasicMaterial).opacity = alpha * (0.6 + 0.4 * Math.sin(time * 5));
    this.zoneGlow.visible = this.zoneFill.visible = this.zoneLine.visible = alpha > 0.01;
    const showShips = alpha > 0.01 && altM < 40_000;
    this.ships.forEach((s, i) => {
      s.visible = showShips;
      const a = time * (0.12 + i * 0.03) + (i * Math.PI * 2) / 3;
      const r = this.sizeM * (0.45 + i * 0.2);
      s.position.set(Math.sin(a) * r, 240 + i * 90 + Math.sin(time * 1.3 + i) * 12, Math.cos(a) * r);
      s.rotation.y = time * 0.8 + i;
    });
  }

  dispose() {
    this.disposed = true;
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh && !(o as LineLoop).isLine) return;
      m.geometry.dispose();
      const mat = m.material as ShaderMaterial | MeshBasicMaterial;
      (mat as ShaderMaterial).uniforms?.map?.value?.dispose?.();
      mat.dispose();
    });
    this.glowTex.dispose();
  }
}
