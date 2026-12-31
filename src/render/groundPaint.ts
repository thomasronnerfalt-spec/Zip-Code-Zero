// AA art pass, step 3 (docs/aa-art-plan.md): procedural ground surfaces and sunken water with quay walls.
// Still no image textures (spec §6c): patterns are computed from world position while the ground texture is painted
// top-down once per level (render/levelScene.ts paintGround), so they cost nothing per frame.
import {
  BoxGeometry, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshPhongMaterial, MeshToonMaterial, ShaderMaterial,
  Shape, ShapeGeometry, Vector2,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Area, Ring } from "../mapgen/types";
import { inRing } from "./cityRoof";
import { hash2 } from "./buildings";

export type Pattern = "none" | "asphalt" | "paving" | "cobble" | "grass" | "yard" | "gravel" | "forest";

const NOISE = `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.03 + 7.1) + 0.2 * vnoise(p * 4.11 + 3.7); }
`;
export const NOISE_GLSL = NOISE;

const CODE: Record<Pattern, number> = { none: 0, asphalt: 1, paving: 2, cobble: 3, grass: 4, yard: 5, gravel: 6, forest: 7 };

/**
 * Flat paint material for one ground layer. `alt` is a second colour (yard: the lawn tone patches blend toward),
 * `green` the measured green share (yard: more grass patches when lusher).
 */
export function patternMaterial(color: number, pattern: Pattern, alt = color, green = 0.3): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uAlt: { value: new Color(alt) }, uCode: { value: CODE[pattern] }, uGreen: { value: green } },
    vertexShader: `varying vec2 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uColor; uniform vec3 uAlt; uniform int uCode; uniform float uGreen; varying vec2 vP;
${NOISE}
void main() {
  vec3 c = uColor; vec2 p = vP;
  if (uCode == 1) {
    // asphalt: fine grain, soft lighter wear in the lanes, a few darker patch repairs
    c *= 0.95 + 0.07 * fbm(p * 1.3);
    c *= 1.0 - 0.06 * step(0.74, vnoise(p * 0.09 + 11.0));
  } else if (uCode == 2) {
    // pavement slabs (1.5 m) with joints and slab-to-slab tone shifts
    vec2 g = p / 1.5, f = fract(g);
    c *= 0.96 + 0.06 * h21(floor(g));
    if (f.x < 0.06 || f.y < 0.06) c *= 0.9;
  } else if (uCode == 3) {
    // cobbles: offset rows of small stones, dark joints, stone-to-stone tone
    float row = floor(p.y / 0.42);
    vec2 g = vec2(p.x / 0.5 + 0.5 * mod(row, 2.0), p.y / 0.42), f = fract(g);
    float s = h21(floor(g));
    c *= 0.86 + 0.2 * s;
    float e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    c = mix(c * 0.72, c, smoothstep(0.06, 0.2, e));
  } else if (uCode == 4 || uCode == 7) {
    // lawn / forest floor: soft mottling, darker clumps
    c *= 0.9 + 0.16 * fbm(p * 0.12);
    c *= 0.94 + 0.08 * vnoise(p * 0.9);
    if (uCode == 7) c *= 0.9 + 0.1 * fbm(p * 0.35 + 3.0);
  } else if (uCode == 5) {
    // unclassified open ground (yards, verges): grass patches and worn sandy ground, more grass where greener
    float n = fbm(p * 0.035) + 0.25 * fbm(p * 0.2);
    float k = smoothstep(0.55 - uGreen * 0.45, 0.8 - uGreen * 0.45, n);
    c = mix(uColor, uAlt, k);
    c *= 0.95 + 0.07 * vnoise(p * 0.7);
  } else if (uCode == 6) {
    c *= 0.9 + 0.16 * vnoise(p * 3.1);
  }
  gl_FragColor = vec4(c, 1.0);
}`,
  });
}

/** Paint for water areas: punches a hole (alpha 0) in the ground texture so the sunken water below shows. */
export function holeMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `void main() { gl_FragColor = vec4(0.36, 0.55, 0.62, 0.0); }`,
  });
}

/** Shared uniforms for the water surface (time drives the ripples). */
export const waterUniforms = { uTime: { value: 0 } };

type Ground = (x: number, z: number) => number;

/**
 * Sunken water: the surface sits below the bank, with walls from the bank down past the surface – granite quays in
 * dense cities, earth banks elsewhere. Edges on the level boundary get no wall.
 */
export function buildWater(areas: Area[], ground: Ground, half: number, quays: boolean, waterColor: number): { meshes: Mesh[]; dispose(): void } | null {
  const water = areas.filter((a) => a.kind === "water");
  if (!water.length) return null;
  const surf: BufferGeometry[] = [], wall: number[] = [], boats: BufferGeometry[] = [];
  const onEdge = (x: number, z: number) => Math.abs(Math.abs(x) - half) < 0.6 || Math.abs(Math.abs(z) - half) < 0.6;
  for (const a of water) {
    const rings = [a.polygon, ...(a.holes ?? [])];
    let lo = Infinity;
    for (const r of rings) for (const [x, z] of r) lo = Math.min(lo, ground(x, z));
    const y = lo - 0.55;
    const s = new Shape(a.polygon.map(([x, z]) => new Vector2(x, -z)));
    for (const h of a.holes ?? []) s.holes.push(new Shape(h.map(([x, z]) => new Vector2(x, -z))));
    const g = new ShapeGeometry(s);
    g.rotateX(-Math.PI / 2);
    g.translate(0, y, 0);
    for (const n of Object.keys(g.attributes)) if (n !== "position") g.deleteAttribute(n);
    surf.push(g.index ? g.toNonIndexed() : g);
    g.dispose();
    const wet = (x: number, z: number) => inRing(a.polygon, x, z) && !(a.holes ?? []).some((h: Ring) => inRing(h, x, z));
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        const p = r[i]!, q = r[(i + 1) % r.length]!;
        if (onEdge(p[0], p[1]) && onEdge(q[0], q[1])) continue;
        // boats moored along city quays
        const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (quays && len >= 14 && boats.length < 24) {
          const ux = (q[0] - p[0]) / len, uz = (q[1] - p[1]) / len;
          for (let d = 7; d < len - 5 && boats.length < 24; d += 18) {
            if (hash2(p[0] + d, p[1]) < 0.45) continue;
            for (const sg of [1, -1]) {
              const nx = -uz * sg, nz = ux * sg, bx = p[0] + ux * d + nx * 2.3, bz = p[1] + uz * d + nz * 2.3;
              if (!wet(bx, bz) || !wet(p[0] + ux * d + nx * 4.6, p[1] + uz * d + nz * 4.6) || onEdge(bx, bz)) continue;
              boats.push(boat(bx, y, bz, Math.atan2(-uz, ux), hash2(bx, bz)));
              break;
            }
          }
        }
        const yp = ground(p[0], p[1]) + 0.02, yq = ground(q[0], q[1]) + 0.02, b = y - 0.6;
        wall.push(p[0], yp, p[1], q[0], yq, q[1], q[0], b, q[1], p[0], yp, p[1], q[0], b, q[1], p[0], b, p[1]);
      }
    }
  }
  const meshes: Mesh[] = [];
  const dispose: { dispose(): void }[] = [];
  const sg = mergeGeometries(surf)!;
  surf.forEach((g) => g.dispose());
  sg.computeVertexNormals();
  const wmat = new MeshPhongMaterial({ color: waterColor, specular: 0x8899aa, shininess: 90 });
  wmat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = waterUniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWPos;\nuniform float uTime;\n${NOISE}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
// depth tint: slow large-scale variation, a little lighter in the sun-facing ripples
diffuseColor.rgb *= 0.9 + 0.14 * fbm(vWPos.xz * 0.02 + uTime * 0.01);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
{
  vec2 p = vWPos.xz;
  float t = uTime;
  // ripples: a few crossing wave trains (world space), tilted into the view-space normal
  vec2 g = vec2(0.0);
  g += 0.05 * cos(dot(p, vec2(0.9, 0.4)) * 1.3 + t * 1.6) * vec2(0.9, 0.4);
  g += 0.04 * cos(dot(p, vec2(-0.5, 0.85)) * 1.9 + t * 2.1) * vec2(-0.5, 0.85);
  g += 0.03 * cos(dot(p, vec2(0.2, -1.0)) * 3.3 + t * 2.9) * vec2(0.2, -1.0);
  g += 0.05 * (vec2(vnoise(p * 0.6 + t * 0.25), vnoise(p * 0.6 - t * 0.21 + 5.0)) - 0.5);
  normal = normalize(normal + (viewMatrix * vec4(g.x, 0.0, g.y, 0.0)).xyz);
}`)
      .replace("#include <dithering_fragment>", `#include <dithering_fragment>
{
  // fresnel toward the sky colour at grazing angles
  float fr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.78, 0.89, 0.95), fr * 0.55);
}`);
  };
  wmat.customProgramCacheKey = () => "aa-water";
  const sm = new Mesh(sg, wmat);
  sm.receiveShadow = true;
  sm.name = "water";
  meshes.push(sm);
  dispose.push(sg, wmat);
  if (boats.length) {
    const bg = mergeGeometries(boats)!;
    boats.forEach((g) => g.dispose());
    const bm = new MeshToonMaterial({ vertexColors: true });
    const m = new Mesh(bg, bm);
    m.castShadow = m.receiveShadow = true;
    m.name = "boats";
    meshes.push(m);
    dispose.push(bg, bm);
  }
  if (wall.length) {
    const wg = new BufferGeometry();
    wg.setAttribute("position", new Float32BufferAttribute(wall, 3));
    wg.computeVertexNormals();
    const mm = new MeshToonMaterial({ color: quays ? 0x9d988f : 0x8f7a5e, side: DoubleSide });
    const wm = new Mesh(wg, mm);
    wm.receiveShadow = true;
    wm.name = "quays";
    meshes.push(wm);
    dispose.push(wg, mm);
  }
  return { meshes, dispose: () => dispose.forEach((d) => d.dispose()) };
}

const HULLS = [0xf3eee3, 0x2e3f5a, 0x7a2e2e, 0xe9e3d6, 0x3f6a4e];
/** A small moored motorboat: hull, wooden deck, a white cabin with a dark windscreen. */
function boat(x: number, y: number, z: number, rot: number, v: number): BufferGeometry {
  const parts: [number, number, number, number, number, number, number][] = [
    // w, h, d, ox, oy, oz, colour
    [5.0, 0.55, 1.8, 0, 0.12, 0, HULLS[Math.floor(v * HULLS.length)]!],
    [1.0, 0.45, 1.3, 2.7, 0.12, 0, HULLS[Math.floor(v * HULLS.length)]!],
    [4.6, 0.06, 1.6, -0.1, 0.42, 0, 0xb08a5e],
    [1.5, 0.55, 1.3, 0.3, 0.72, 0, 0xf6f3ea],
    [0.08, 0.4, 1.2, 1.06, 0.8, 0, 0x34404c],
  ];
  const geos = parts.map(([w, h, d, ox, oy, oz, c]) => {
    const g = new BoxGeometry(w, h, d).toNonIndexed();
    g.deleteAttribute("uv");
    g.translate(ox, oy, oz);
    const col = new Color(c), n = g.attributes.position!.count, arr = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { arr[k * 3] = col.r; arr[k * 3 + 1] = col.g; arr[k * 3 + 2] = col.b; }
    g.setAttribute("color", new Float32BufferAttribute(arr, 3));
    return g;
  });
  const g = mergeGeometries(geos)!;
  geos.forEach((p) => p.dispose());
  g.rotateY(rot);
  g.translate(x, y, z);
  return g;
}
