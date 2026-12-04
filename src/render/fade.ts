import { DataTexture, RGBAFormat, UnsignedByteType, type Material, type Vector3 } from "three";
import type { Grid } from "../mapgen/grid";

const TEX_W = 256;
const MIN_ALPHA = 0.22;

/**
 * Per-building fade for merged geometry. Each vertex carries a `bIndex` attribute; a small data texture
 * holds one alpha per building. Faded fragments are discarded with an ordered dither (no sorting issues).
 */
export class BuildingFade {
  readonly texture: DataTexture;
  private data: Uint8Array;
  private alpha: Float32Array;
  private target: Float32Array;
  private active = new Set<number>();
  private readonly texH: number;

  constructor(private grid: Grid, private heights: number[]) {
    const n = Math.max(1, heights.length);
    this.texH = Math.ceil(n / TEX_W);
    this.data = new Uint8Array(TEX_W * this.texH * 4).fill(255);
    this.alpha = new Float32Array(n).fill(1);
    this.target = new Float32Array(n).fill(1);
    this.texture = new DataTexture(this.data, TEX_W, this.texH, RGBAFormat, UnsignedByteType);
    this.texture.needsUpdate = true;
  }

  /** Patch a built-in material so it reads the fade texture. Geometry must have a `bIndex` attribute. */
  apply(material: Material, extra?: (shader: Parameters<Material["onBeforeCompile"]>[0]) => void) {
    const tex = this.texture, w = TEX_W, h = this.texH;
    material.onBeforeCompile = (shader) => {
      extra?.(shader);
      shader.uniforms.fadeTex = { value: tex };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>
attribute float bIndex;
uniform sampler2D fadeTex;
varying float vFade;`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>
vFade = texture2D(fadeTex, vec2((mod(bIndex, ${w}.0) + 0.5) / ${w}.0, (floor(bIndex / ${w}.0) + 0.5) / ${h}.0)).r;`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
varying float vFade;
float bayer4(vec2 p) {
  ivec2 i = ivec2(mod(p, 4.0));
  int idx = i.x + i.y * 4;
  float m[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return (m[idx] + 0.5) / 16.0;
}`)
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
if (vFade < 0.995 && vFade < bayer4(gl_FragCoord.xy)) discard;`);
    };
    material.customProgramCacheKey = () => (extra ? "building-fade-facade" : "building-fade");
  }

  /**
   * Mark buildings between `focus` (a character) and the camera. Samples a few rays from the character
   * toward the camera and checks the building height under each sample.
   */
  update(focus: Vector3, camera: Vector3, dt: number) {
    const g = this.grid;
    const newTargets = new Set<number>();
    const dx = camera.x - focus.x, dy = camera.y - focus.y, dz = camera.z - focus.z;
    const horiz = Math.hypot(dx, dz) || 1;
    const px = -dz / horiz, pz = dx / horiz; // perpendicular (horizontal)
    for (const side of [-1.3, 0, 1.3]) {
      for (const startY of [0.3, 1.6]) {
        for (let s = 0.8; s < 80; s += 0.7) {
          const t = s / horiz;
          const y = focus.y + startY + dy * t;
          if (y > 90) break;
          const x = focus.x + dx * t + px * side, z = focus.z + dz * t + pz * side;
          const ix = g.cellX(x), iz = g.cellZ(z);
          if (!g.inBounds(ix, iz)) break;
          const b = g.buildingId[g.idx(ix, iz)]!;
          if (b >= 0 && y < this.heights[b]! + 0.3) newTargets.add(b);
        }
      }
    }
    for (const b of this.active) if (!newTargets.has(b)) this.target[b] = 1;
    for (const b of newTargets) { this.target[b] = MIN_ALPHA; this.active.add(b); }

    let dirty = false;
    const k = 1 - Math.exp(-10 * dt);
    for (const b of this.active) {
      const a = this.alpha[b]! + (this.target[b]! - this.alpha[b]!) * k;
      const done = this.target[b] === 1 && a > 0.995;
      this.alpha[b] = done ? 1 : a;
      const v = Math.round(this.alpha[b]! * 255);
      if (this.data[b * 4] !== v) { this.data[b * 4] = v; dirty = true; }
      if (done) this.active.delete(b);
    }
    if (dirty) this.texture.needsUpdate = true;
  }

  /** Building tops in world y (set after the meshes are built on the terrain). */
  setHeights(tops: number[]) { this.heights = tops; }

  dispose() { this.texture.dispose(); }
}
