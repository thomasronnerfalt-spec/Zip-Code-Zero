import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, EdgesGeometry, ExtrudeGeometry, Float32BufferAttribute,
  InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshToonMaterial, Quaternion, Shape, Vector2, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Building, BuildingKind, Ring } from "../mapgen/types";
import type { BuildingFade } from "./fade";
import { FACADES, PALETTE, ROOFS } from "./palette";
import type { Region } from "../mapgen/region";
import { isLandmark, pickPack, type StylePack } from "./styles";
import { MIN_CONFIDENCE, type BuildingEnrichment } from "../mapgen/enrich";
import { villaEras, type EraLook } from "./villaEra";

type Ground = (x: number, z: number) => number;

/** Window styles (shader): 0 houses/flats, 1 shops/offices, 2 industrial strip, 3 church, 4 none,
 *  5 plastered block with white frames (nordic-stone-city), 6 timber panels with white trim (nordic-villa). */
const STYLE: Record<BuildingKind, number> = { residential: 0, commercial: 1, industrial: 2, school: 1, church: 3, other: 0 };
const PITCHED_TAGS = new Set(["gabled", "hipped", "pyramidal", "half-hipped", "gambrel", "mansard", "saltbox", "side_hipped", "round"]);

export const hash2 = (a: number, b: number) => {
  let h = Math.imul(Math.round(a * 100) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.round(b * 100), 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
};

export interface BuildingsView {
  meshes: (Mesh | LineSegments | InstancedMesh)[];
  /** Top of each building in world y (for the fade). */
  tops: number[];
  packs: (StylePack | null)[];
  dispose(): void;
}

/**
 * All buildings as one merged mesh: walls extruded from the lowest ground point under the footprint, pitched roofs
 * (gabled/hipped, from roof:shape or for small rectangular houses), flat roofs with rooftop boxes, chimneys.
 * Windows and the plinth are painted in the shader from a per-vertex `facade` attribute (no extra geometry).
 */
const FACADE_CODE: Record<import("./villaEra").FacadeKind, number> = { render: 5, wood: 6, brick: 7, siding: 8, stone: 9, shutters: 10, glass: 11, altbau: 12, timber: 13 };

export function buildBuildings(buildings: Building[], fade: BuildingFade | null, ground: Ground, region?: Region, fronts?: Map<number, [number, number]>, enrich?: Record<string, BuildingEnrichment>): BuildingsView {
  const geoms: BufferGeometry[] = [], edges: BufferGeometry[] = [];
  const tops: number[] = [];
  const chimneys: Matrix4[] = [], boxes: Matrix4[] = [];
  let dormerCount = 0;
  /** Which pack each building got (the street decor uses it). */
  const packs: (StylePack | null)[] = [];
  const wall = new Color(), roof = new Color(), tmp = new Color();
  const areaOf = buildings.map((b) => Math.abs(ringArea(b.polygon)));
  const packOf = buildings.map((b, i) => pickPack(region, b, areaOf[i]!));
  const eraOf = villaEras(buildings, packOf, areaOf, enrich ? buildings.map((b) => enrich[b.id]?.yearBuilt) : undefined);

  buildings.forEach((b, i) => {
    const pts = b.polygon;
    const gs = pts.map(([x, z]) => ground(x, z));
    const gMin = Math.min(...gs), gAvg = gs.reduce((s, v) => s + v, 0) / gs.length;
    const bottom = gMin - 0.4, top = gAvg + b.heightM;
    tops.push(top);

    // colours: palette pick, nudged toward OSM building:colour / roof:colour when tagged
    const v = hash2(pts[0]![0], pts[0]![1]);
    const area = areaOf[i]!;
    const pack = packOf[i]!;
    packs.push(pack);
    const era = eraOf[i];
    const look: EraLook | null = era && pack?.eras ? pack.eras[era] ?? null : null;
    // city packs with a high-rise look (US downtown glass towers)
    // … or, with a measured build year, the pack's post-war look
    const year = enrich?.[b.id]?.yearBuilt;
    const tall = !look && pack?.tall && b.heightM >= pack.tall.minHeightM && b.kind !== "church" ? pack.tall
      : !look && pack?.modern && year !== undefined && year >= pack.modern.fromYear && !isLandmark(b) ? pack.modern : null;
    if (look) wall.setStyle(look.facades[Math.floor(v * look.facades.length)]!);
    else if (tall) wall.setStyle(tall.facades[Math.floor(v * tall.facades.length)]!);
    else if (pack) wall.setStyle(pack.facades[Math.floor(v * pack.facades.length)]!);
    else { const facades = FACADES[b.kind]; wall.setHex(facades[Math.floor(v * facades.length)]!); }
    // explicit OSM colour wins in a style pack (kept slightly soft so it still sits in the toy palette)
    if (b.style?.colour && tryColor(tmp, b.style.colour)) wall.lerp(tmp, pack ? 0.85 : 0.45);
    wall.offsetHSL((v - 0.5) * 0.02, 0, (hash2(v, i) - 0.5) * 0.05);

    // roof shape
    let obb = orientedBox(pts);
    const rect = area / (obb.L * obb.W * 4) > (look ? (look.roof === "hipped" ? 0.66 : 0.7) : 0.82);
    const tag = b.style?.roofShape;
    const small = b.heightM <= 13 && area < 320 && (b.kind === "residential" || b.kind === "other" || b.kind === "church" || b.kind === "school");
    const villa = pack?.roofShape === "gabled";
    // Dutch canal houses: narrow, deep city buildings get a steep gable (ridge along the depth → gable to the street)
    const canal = !!pack?.cityGables && !look && !tall && !isLandmark(b) && b.heightM <= 22 && obb.W <= 4.5 && obb.L >= obb.W * 1.3 && area / (obb.L * obb.W * 4) > 0.8;
    let pitched = rect && obb.W > 1.6 && (tag ? PITCHED_TAGS.has(tag) : look ? look.roof !== "flat" && obb.W < (look.roof === "hipped" || look.roof === "low" ? 14 : 9) : villa ? obb.W < 9 : canal || (small && hash2(i, v) > 0.12));
    let gambrel = pitched && (tag === "gambrel" || tag === "mansard" || (!tag && look?.roof === "gambrel" && obb.W >= 3.2));
    let hipped = pitched && !gambrel && (tag === "hipped" || tag === "pyramidal" || tag === "half-hipped" || (!tag && !villa && !look && !canal && hash2(v, 7) < 0.35) || (!tag && (look?.roof === "gambrel" || look?.roof === "hipped")));
    let roofH = !pitched ? 0 : look ? Math.min(obb.W * look.pitch, look.maxRoofM) : canal ? Math.min(obb.W * 1.7, 6.5) : Math.min(obb.W * (hipped ? 0.8 : 0.9), 5);
    const levels = b.style?.levels;
    let eave = look ? gAvg + (levels !== undefined ? Math.max(1, levels) * 2.8 + 0.4 : look.eaveM) : Math.max(gAvg + 2.6, top - roofH * 0.7);
    // realism pipeline: measured roof shape, ridge direction and heights win over every guess above
    const en = enrich?.[b.id];
    const real = en && en.confidence >= MIN_CONFIDENCE && en.roofShape !== "complex" ? en : null;
    if (real) {
      if (real.ridgeDir !== undefined) {
        // ridge bearing → local direction (x east, z south); swap the box axes if the ridge runs along its short side
        const t = (real.ridgeDir * Math.PI) / 180, dx = Math.sin(t), dz = -Math.cos(t);
        if (Math.abs(dx * obb.vx + dz * obb.vz) > Math.abs(dx * obb.ux + dz * obb.uz)) obb = { ...obb, ux: obb.vx, uz: obb.vz, vx: obb.ux, vz: obb.uz, L: obb.W, W: obb.L };
      }
      const slopedShape = real.roofShape === "gabled" || real.roofShape === "hipped" || real.roofShape === "mansard";
      pitched = slopedShape && obb.W > 1.2 && area / (obb.L * obb.W * 4) > 0.6;
      gambrel = pitched && real.roofShape === "mansard" && obb.W >= 2.5;
      hipped = pitched && real.roofShape === "hipped";
      const ridge = real.ridgeHeightM ?? b.heightM, eaveM = Math.max(2.4, Math.min(real.eaveHeightM ?? ridge, ridge));
      eave = gAvg + (pitched ? eaveM : ridge);
      roofH = pitched ? Math.max(0.6, Math.min(ridge - eaveM, 14)) : 0;
    }
    const roofTop = eave + roofH;
    if (look || real) tops[tops.length - 1] = Math.max(roofTop, eave);

    if (pack) {
      const pal = look ? look.roofs : tall ? tall.roofs : isLandmark(b) ? pack.roofsLandmark : pitched ? pack.roofsPitched : pack.roofsFlat;
      roof.setStyle(pal[Math.floor(hash2(v, 3) * pal.length)]!);
      if (b.style?.roofColour && tryColor(tmp, b.style.roofColour)) roof.lerp(tmp, 0.85);
      const hsl = { h: 0, s: 0, l: 0 };
      roof.getHSL(hsl);
      if (hsl.l < 0.2) roof.setHSL(hsl.h, hsl.s, 0.2); // tagged "black" stays a soft toy charcoal
    } else {
      const pal = b.kind === "church" ? ROOFS.church : pitched ? ROOFS.pitched : ROOFS.flat;
      roof.setHex(pal[Math.floor(hash2(v, 3) * pal.length)]!);
      if (b.style?.roofColour && tryColor(tmp, b.style.roofColour)) roof.lerp(tmp, 0.4);
      if (!pitched) roof.copy(wall).lerp(roof, 0.75);
    }
    // realism pipeline: roof colour measured from aerial photos (already in toy-palette tones)
    if (en?.roofColor && (en.roofColorConfidence ?? 0) >= MIN_CONFIDENCE && tryColor(tmp, en.roofColor)) roof.copy(tmp);

    // walls (+ flat roof cap)
    const g = new ExtrudeGeometry(toShape(pts, b.holes), { depth: eave - bottom, bevelEnabled: false, curveSegments: 1 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, bottom, 0);
    const n = g.attributes.position!.count;
    const col = new Float32Array(n * 3), fac = new Float32Array(n * 4);
    const uv = g.attributes.uv!, pos = g.attributes.position!;
    const style = look ? FACADE_CODE[look.facadeStyle] : tall ? FACADE_CODE[tall.facadeStyle] : b.heightM < 4.2 ? 4 : pack && (b.kind === "residential" || b.kind === "other" || b.kind === "commercial") ? FACADE_CODE[pack.facadeStyle] : STYLE[b.kind];
    for (const grp of g.groups) {
      const side = grp.materialIndex === 1;
      const c = side ? wall : roof;
      for (let k = grp.start; k < grp.start + grp.count; k++) {
        col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
        fac[k * 4] = side ? uv.getX(k) : 0;
        fac[k * 4 + 1] = pos.getY(k) - gAvg;
        fac[k * 4 + 2] = eave - gAvg;
        fac[k * 4 + 3] = side ? style : -1;
      }
    }
    g.clearGroups();
    g.deleteAttribute("uv");
    g.setAttribute("color", new BufferAttribute(col, 3));
    g.setAttribute("facade", new BufferAttribute(fac, 4));
    const parts: BufferGeometry[] = [g];

    if (pitched) {
      const r = gambrel ? gambrelRoof(obb, eave, roofH, roof, wall) : pitchedRoof(obb, eave, roofH, hipped, roof, wall);
      parts.push(r);
      // farstukvist: a small gabled entrance porch on the street side
      const f = fronts?.get(i);
      if (look?.porch && f && obb.L >= 3) {
        const dirs = [[obb.vx, obb.vz, obb.W, obb.ux, obb.uz], [-obb.vx, -obb.vz, obb.W, obb.ux, obb.uz], [obb.ux, obb.uz, obb.L, obb.vx, obb.vz], [-obb.ux, -obb.uz, obb.L, obb.vx, obb.vz]] as const;
        const [dx, dz, h, sx, sz] = dirs.reduce((a, d) => (d[0] * f[0] + d[1] * f[1] > a[0] * f[0] + a[1] * f[1] ? d : a));
        const off = (hash2(v, 17) - 0.5) * 0.5 * (h === obb.W ? obb.L : obb.W);
        const cx = obb.cx + dx * (h + 0.85) + sx * off, cz = obb.cz + dz * (h + 0.85) + sz * off;
        const ph = 2.7;
        parts.push(porchBox(cx, gAvg - 0.3, cz, Math.atan2(-dz, dx), ph + 0.3, wall));
        const po = { cx, cz, ux: dx, uz: dz, vx: sx, vz: sz, L: 0.95, W: 1.3 };
        parts.push(pitchedRoof(po, gAvg + ph, 1.2, false, roof, wall));
      }
      if (hash2(v, 11) < 0.55) {
        const s = (hash2(v, 13) - 0.5) * obb.L;
        const cx = obb.cx + obb.ux * s + obb.vx * obb.W * 0.35, cz = obb.cz + obb.uz * s + obb.vz * obb.W * 0.35;
        chimneys.push(new Matrix4().compose(new Vector3(cx, roofTop - roofH * 0.2, cz), new Quaternion(), new Vector3(0.7, roofH * 0.6 + 1.2, 0.7)));
      }
    } else if (pack?.dormers && !tall && b.heightM > 9 && !isLandmark(b)) {
      // sheet-metal roof with dormers: small boxes standing on the roof just inside each long-ish edge
      const dc = roof.clone().offsetHSL(0, 0, 0.05);
      const front = new Color(0xf7f4ec);
      for (let e = 0; e < pts.length; e++) {
        const a = pts[e]!, c2 = pts[(e + 1) % pts.length]!;
        const len = Math.hypot(c2[0] - a[0], c2[1] - a[1]);
        if (len < 9) continue;
        const ux = (c2[0] - a[0]) / len, uz = (c2[1] - a[1]) / len;
        const n = Math.floor((len - 3) / 6);
        for (let k = 0; k < n; k++) {
          const d = 3 + k * 6 + (len - 3 - n * 6) / 2;
          // inward normal: test both sides
          let nx = -uz, nz = ux;
          const px = a[0] + ux * d, pz = a[1] + uz * d;
          if (!inside(pts, px + nx * 1.2, pz + nz * 1.2)) { nx = -nx; nz = -nz; }
          const x = px + nx * 0.9, z = pz + nz * 0.9;
          if (!inside(pts, x, z) || hash2(x, z) < 0.2) continue;
          parts.push(dormer(x, eave, z, Math.atan2(-uz, ux), -nx, -nz, dc, front));
          dormerCount++;
        }
        if (dormerCount > 1500) break;
      }
    } else if (area > 250 && b.heightM > 6) {
      // a few rooftop units on big flat roofs
      const count = Math.min(4, Math.floor(area / 400) + 1);
      for (let k = 0; k < count; k++) {
        const a = (hash2(v, 20 + k) - 0.5) * obb.L * 1.2, c = (hash2(v, 40 + k) - 0.5) * obb.W * 1.2;
        const x = obb.cx + obb.ux * a + obb.vx * c, z = obb.cz + obb.uz * a + obb.vz * c;
        if (!inside(pts, x, z)) continue;
        const w = 1.4 + hash2(v, 60 + k) * 1.6;
        boxes.push(new Matrix4().compose(new Vector3(x, eave + 0.55, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-obb.uz, obb.ux)), new Vector3(w, 1.1, w * 0.7)));
      }
    }

    const merged = parts.length > 1 ? mergeGeometries(parts)! : g;
    if (parts.length > 1) parts.forEach((p) => p.dispose());
    merged.setAttribute("bIndex", new BufferAttribute(new Float32Array(merged.attributes.position!.count).fill(i), 1));
    geoms.push(merged);
    const e = new EdgesGeometry(merged, 35);
    e.setAttribute("bIndex", new BufferAttribute(new Float32Array(e.attributes.position!.count).fill(i), 1));
    edges.push(e);
  });

  const meshes: BuildingsView["meshes"] = [];
  const disposables: { dispose(): void }[] = [];
  if (geoms.length) {
    const merged = mergeGeometries(geoms)!;
    geoms.forEach((g) => g.dispose());
    const mat = new MeshToonMaterial({ vertexColors: true });
    patchFacade(mat, fade);
    const mesh = new Mesh(merged, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = "buildings";
    const e = mergeGeometries(edges)!;
    edges.forEach((g) => g.dispose());
    const lmat = new LineBasicMaterial({ color: 0x3a3f4a, transparent: true, opacity: 0.4 });
    fade?.apply(lmat);
    meshes.push(mesh, new LineSegments(e, lmat));
    disposables.push(merged, mat, e, lmat);
  }
  const inst = (list: Matrix4[], color: number) => {
    if (!list.length) return;
    const geo = new BoxGeometry(1, 1, 1), mat = new MeshToonMaterial({ color });
    const m = new InstancedMesh(geo, mat, list.length);
    list.forEach((x, k) => m.setMatrixAt(k, x));
    m.castShadow = m.receiveShadow = true;
    meshes.push(m);
    disposables.push(geo, mat);
  };
  inst(chimneys, PALETTE.brick);

  inst(boxes, 0xc9ccd1);
  return { meshes, tops, packs, dispose: () => disposables.forEach((d) => d.dispose()) };
}

/** A small dormer on a flat sheet-metal roof: a roof-coloured box with a light window face toward the street. */
function dormer(x: number, y: number, z: number, rot: number, ox: number, oz: number, c: Color, win: Color): BufferGeometry {
  const g = new BoxGeometry(1.2, 0.9, 0.9).toNonIndexed();
  g.rotateY(rot);
  g.translate(x, y + 0.45, z);
  const n = g.attributes.position!.count, nor = g.attributes.normal!;
  const col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const face = nor.getX(k) * ox + nor.getZ(k) * oz > 0.7; // faces outward (toward the street)
    const cc = face ? win : c;
    col[k * 3] = cc.r; col[k * 3 + 1] = cc.g; col[k * 3 + 2] = cc.b;
  }
  g.setAttribute("color", new BufferAttribute(col, 3));
  g.setAttribute("facade", new BufferAttribute(new Float32Array(n * 4).map((_, k) => (k % 4 === 3 ? -1 : 0)), 4));
  g.deleteAttribute("uv");
  return g;
}

/** Building material: windows + plinth from the `facade` attribute, chained with the per-building fade. */
function patchFacade(mat: MeshToonMaterial, fade: BuildingFade | null) {
  const win = new Color(PALETTE.window);
  fade?.apply(mat, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 facade;\nvarying vec4 vFacade;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFacade = facade;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec4 vFacade;\nconst vec3 WINDOW = vec3(${win.r.toFixed(3)}, ${win.g.toFixed(3)}, ${win.b.toFixed(3)});
const vec3 TRIM = vec3(0.97, 0.96, 0.93);`)
      .replace("#include <color_fragment>", `#include <color_fragment>
if (vFacade.w > -0.5) {
  float u = vFacade.x, h = vFacade.y, eave = vFacade.z;
  int style = int(vFacade.w + 0.5);
  if (h < 0.6) diffuseColor.rgb *= 0.8; // plinth
  else if (h < 0.75) diffuseColor.rgb *= 0.92;
  else if (style == 11) {
    // glass curtain wall: mullion grid, darker spandrel band per floor, a light sheen toward the top
    float gy = fract((h - 0.2) / 3.6), gx = fract(u / 1.6);
    if (gy < 0.22) diffuseColor.rgb *= 0.8;
    if (gx < 0.05 || gy < 0.04) diffuseColor.rgb = vec3(0.62, 0.65, 0.68);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.95, 1.0), 0.12 * clamp(h / max(eave, 1.0), 0.0, 1.0));
    if (h > eave - 0.5) diffuseColor.rgb = vec3(0.55, 0.58, 0.62); // parapet
  }
  else if (style >= 5) {
    // style packs: white window frames; 6 vertical boards, 7 brick courses, 8 horizontal siding, 9 cut stone with
    // iron balconies, 10 render with shutters, 12 Altbau render with cornices + window heads, 13 half-timbering
    float fy = fract((h - 0.2) / 3.0), fl = floor((h - 0.2) / 3.0), top = floor((eave - 0.8) / 3.0);
    bool plain = style == 5 || style == 7 || style == 9 || style == 10 || style == 12 || style == 13;
    if (style == 12 && fl > 0.5 && fy < 0.06) diffuseColor.rgb *= 1.07; // cornice band per floor
    if (style == 12 && fl < 0.5) diffuseColor.rgb *= 0.93; // darker ground floor (shops)
    if (style == 13 && h > 0.75) {
      // half-timbering: posts, a sill and a head rail per floor, braces in every third bay
      float bay = fract(u / 0.9333), by = fract((h - 0.2) / 3.0);
      bool beam = bay < 0.09 || by < 0.06 || abs(by - 0.92) < 0.04 || (mod(floor(u / 0.9333), 3.0) > 1.5 && abs(bay - by) < 0.06);
      if (beam) diffuseColor.rgb = vec3(0.36, 0.25, 0.18);
    }
    float colW = plain ? 2.8 : 3.4;
    float fx = fract(u / colW);
    if (style == 6) diffuseColor.rgb *= 0.95 + 0.05 * step(0.14, fract(u / 0.32));
    if (style == 8) diffuseColor.rgb *= 0.93 + 0.07 * step(0.18, fract(h / 0.24));
    if (style == 7) {
      float row = floor(h / 0.22);
      bool mortar = fract(h / 0.22) < 0.14 || fract(u / 0.5 + 0.5 * mod(row, 2.0)) < 0.07;
      diffuseColor.rgb = mortar ? mix(diffuseColor.rgb, vec3(0.86, 0.83, 0.77), 0.45) : diffuseColor.rgb * (0.95 + 0.08 * fract(sin(row * 12.9 + floor(u / 0.5) * 78.2) * 437.5));
    }
    if (style == 9) {
      if (fl < 0.5 && fract(h / 0.5) < 0.1) diffuseColor.rgb *= 0.88; // rusticated ground floor
      if (fy < 0.05) diffuseColor.rgb *= 1.06; // string course
    }
    bool w = plain ? (fx > 0.33 && fx < 0.67 && fy > 0.3 && fy < 0.8) : (fx > 0.37 && fx < 0.63 && fy > 0.36 && fy < 0.76);
    bool f = plain ? (fx > 0.29 && fx < 0.71 && fy > 0.25 && fy < 0.85) : (fx > 0.33 && fx < 0.67 && fy > 0.31 && fy < 0.81);
    if (style == 12 && fx > 0.31 && fx < 0.69 && fy > 0.8 && fy < 0.88 && h < eave - 0.6) diffuseColor.rgb = TRIM; // window head
    if (style == 13) { w = fx > 0.38 && fx < 0.62 && fy > 0.36 && fy < 0.72; f = false; }
    if (style == 9) { w = fx > 0.34 && fx < 0.66 && fy > 0.16 && fy < 0.84; f = fx > 0.3 && fx < 0.7 && fy > 0.12 && fy < 0.88; }
    bool shutter = style == 10 && fy > 0.3 && fy < 0.8 && ((fx > 0.16 && fx < 0.29) || (fx > 0.71 && fx < 0.84));
    bool balcony = style == 9 && fl > 0.5 && (abs(fl - 2.0) < 0.5 || abs(fl - top) < 0.5) && fy > 0.12 && fy < 0.3 && fract(u / 0.18) < 0.5;
    if (h < eave - 0.6) {
      if (balcony) diffuseColor.rgb = vec3(0.2, 0.21, 0.23);
      else if (w) diffuseColor.rgb = mix(WINDOW, diffuseColor.rgb, 0.12);
      else if (shutter) diffuseColor.rgb = vec3(0.33, 0.5, 0.42) * (0.9 + 0.1 * step(0.3, fract(h / 0.12)));
      else if (f) diffuseColor.rgb = TRIM;
    }
    if (style == 9 && h > eave - 0.45) diffuseColor.rgb *= 1.08; // cornice
    if ((style == 6 || style == 8) && h > eave - 0.35) diffuseColor.rgb = TRIM; // eave trim board
  }
  else if (style < 4) {
    float fy = fract((h - 0.2) / 3.2), fl = floor((h - 0.2) / 3.2);
    float colW = style == 1 ? 3.0 : style == 3 ? 4.0 : 2.6;
    float fx = fract(u / colW);
    bool w = false;
    if (style == 0) w = fx > 0.3 && fx < 0.7 && fy > 0.34 && fy < 0.8;
    else if (style == 1) w = fl < 0.5 ? (fx > 0.07 && fx < 0.93 && fy > 0.18 && fy < 0.86) : (fx > 0.14 && fx < 0.86 && fy > 0.3 && fy < 0.82);
    else if (style == 2) w = fl > 0.5 && fy > 0.55 && fy < 0.78 && fx > 0.08 && fx < 0.92;
    else w = fx > 0.42 && fx < 0.58 && h > 2.4 && h < eave - 2.0;
    if (w && h < eave - 0.7) diffuseColor.rgb = mix(WINDOW, diffuseColor.rgb, 0.15);
    else if (style == 0 && fx > 0.27 && fx < 0.73 && fy > 0.3 && fy < 0.34 && h < eave - 0.7) diffuseColor.rgb *= 0.86; // sill
  }
}`);
  });
}

/** Box (2.6 wide across, 1.7 deep) standing on the ground, rotated so its local +x points outward. Walls only colour. */
function porchBox(x: number, y: number, z: number, rot: number, h: number, c: Color): BufferGeometry {
  const g = new BoxGeometry(1.7, h, 2.6).toNonIndexed();
  g.rotateY(rot);
  g.translate(x, y + h / 2, z);
  const n = g.attributes.position!.count;
  const col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) { col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b; }
  g.setAttribute("color", new BufferAttribute(col, 3));
  g.setAttribute("facade", new BufferAttribute(new Float32Array(n * 4).map((_, k) => (k % 4 === 3 ? -1 : 0)), 4));
  g.deleteAttribute("uv");
  return g;
}

/** Gambrel ("brutet tak"): a steep lower slope and a flatter upper slope on each long side, five-sided gable ends. */
function gambrelRoof(o: OBB, eave: number, h: number, roof: Color, wall: Color): BufferGeometry {
  const ov = 0.3;
  const L = o.L + ov, W = o.W + ov;
  const P = (a: number, c: number, y: number) => [o.cx + o.ux * a + o.vx * c, y, o.cz + o.uz * a + o.vz * c];
  const pos: number[] = [], col: number[] = [];
  const centre = [o.cx, eave + h / 3, o.cz];
  const tri = (a: number[], b: number[], c: number[], cc: Color) => {
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!, vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a[0]! + b[0]! + c[0]!) / 3 - centre[0]!, my = (a[1]! + b[1]! + c[1]!) / 3 - centre[1]!, mz = (a[2]! + b[2]! + c[2]!) / 3 - centre[2]!;
    if (nx * mx + ny * my + nz * mz < 0) [b, c] = [c, b];
    pos.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) col.push(cc.r, cc.g, cc.b);
  };
  const quad = (a: number[], b: number[], c: number[], d: number[], cc: Color) => { tri(a, b, c, cc); tri(a, c, d, cc); };
  const kW = W * 0.62, kY = eave + h * 0.68, y0 = eave - 0.15, y1 = eave + h; // knee and ridge
  for (const s of [1, -1]) {
    quad(P(-L, s * W, y0), P(L, s * W, y0), P(L, s * kW, kY), P(-L, s * kW, kY), roof);
    quad(P(-L, s * kW, kY), P(L, s * kW, kY), P(L, 0, y1), P(-L, 0, y1), roof);
  }
  for (const e of [1, -1]) {
    const x = e * o.L;
    const k = o.W * 0.62;
    tri(P(x, o.W, eave), P(x, -o.W, eave), P(x, k, kY), wall);
    tri(P(x, -o.W, eave), P(x, -k, kY), P(x, k, kY), wall);
    tri(P(x, k, kY), P(x, -k, kY), P(x, 0, y1 - 0.05), wall);
  }
  quad(P(L, W, y0), P(-L, W, y0), P(-L, -W, y0), P(L, -W, y0), roof.clone().multiplyScalar(0.7));
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setAttribute("facade", new Float32BufferAttribute(new Float32Array((pos.length / 3) * 4).map((_, k) => (k % 4 === 3 ? -1 : 0)), 4));
  g.computeVertexNormals();
  return g;
}

/** Gabled or hipped roof over an oriented box, with a small overhang. Gable ends get the wall colour. */
function pitchedRoof(o: OBB, eave: number, h: number, hipped: boolean, roof: Color, wall: Color): BufferGeometry {
  const ov = 0.35;
  const L = o.L + ov, W = o.W + ov;
  const P = (a: number, c: number, y: number) => [o.cx + o.ux * a + o.vx * c, y, o.cz + o.uz * a + o.vz * c];
  const pos: number[] = [], col: number[] = [];
  const centre = [o.cx, eave + h / 3, o.cz];
  const tri = (a: number[], b: number[], c: number[], cc: Color) => {
    // wind every triangle so it faces away from the roof's centre (outward / up, underside down)
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!, vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a[0]! + b[0]! + c[0]!) / 3 - centre[0]!, my = (a[1]! + b[1]! + c[1]!) / 3 - centre[1]!, mz = (a[2]! + b[2]! + c[2]!) / 3 - centre[2]!;
    if (nx * mx + ny * my + nz * mz < 0) [b, c] = [c, b];
    pos.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) col.push(cc.r, cc.g, cc.b);
  };
  const quad = (a: number[], b: number[], c: number[], d: number[], cc: Color) => { tri(a, b, c, cc); tri(a, c, d, cc); };
  const y0 = eave - ov * (h / W), y1 = eave + h;
  const r = hipped ? Math.max(0, L - W) : L; // ridge half length
  const ridgeA = P(-r, 0, y1), ridgeB = P(r, 0, y1);
  // two long slopes (normals up/outward: wind so cross product points up)
  quad(P(-L, W, y0), P(L, W, y0), ridgeB, ridgeA, roof);
  quad(P(L, -W, y0), P(-L, -W, y0), ridgeA, ridgeB, roof);
  if (hipped) {
    tri(P(L, W, y0), P(L, -W, y0), ridgeB, roof);
    tri(P(-L, -W, y0), P(-L, W, y0), ridgeA, roof);
  } else {
    // gable ends: wall-coloured triangles flush with the wall, roof edge over them
    const yW = eave;
    tri(P(o.L, o.W, yW), P(o.L, -o.W, yW), P(o.L, 0, y1 - (ov * h) / W), wall);
    tri(P(-o.L, -o.W, yW), P(-o.L, o.W, yW), P(-o.L, 0, y1 - (ov * h) / W), wall);
  }
  // underside of the overhang so it doesn't look paper-thin from low angles
  quad(P(L, W, y0), P(-L, W, y0), P(-L, -W, y0), P(L, -W, y0), roof.clone().multiplyScalar(0.7));
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setAttribute("facade", new Float32BufferAttribute(new Float32Array((pos.length / 3) * 4).map((_, k) => (k % 4 === 3 ? -1 : 0)), 4));
  g.computeVertexNormals();
  return g;
}

interface OBB { cx: number; cz: number; ux: number; uz: number; vx: number; vz: number; L: number; W: number }

/** Minimum-area oriented box over the polygon's edge directions. L ≥ W are half sizes; u = long axis. */
export function orientedBox(pts: Ring): OBB {
  let best: OBB | null = null, bestArea = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d < 0.5) continue;
    const ux = (b[0] - a[0]) / d, uz = (b[1] - a[1]) / d, vx = -uz, vz = ux;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of pts) {
      const u = p[0] * ux + p[1] * uz, v = p[0] * vx + p[1] * vz;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < bestArea) {
      bestArea = area;
      const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2, hu = (maxU - minU) / 2, hv = (maxV - minV) / 2;
      const cx = ux * cu + vx * cv, cz = uz * cu + vz * cv;
      best = hu >= hv ? { cx, cz, ux, uz, vx, vz, L: hu, W: hv } : { cx, cz, ux: vx, uz: vz, vx: -ux, vz: -uz, L: hv, W: hu };
    }
  }
  return best ?? { cx: pts[0]![0], cz: pts[0]![1], ux: 1, uz: 0, vx: 0, vz: 1, L: 0.5, W: 0.5 };
}

function ringArea(r: Ring) {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j]![0] - r[i]![0]) * (r[j]![1] + r[i]![1]);
  return s / 2;
}

function inside(r: Ring, x: number, z: number) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

/** OSM colour values: #hex, hex without #, or CSS colour names. False (colour untouched) for anything else. */
function tryColor(c: Color, v: string) {
  const s = v.trim().toLowerCase();
  if (/^#?([0-9a-f]{3}|[0-9a-f]{6})$/.test(s)) { c.setStyle(s.startsWith("#") ? s : "#" + s); return true; }
  const named = (Color as unknown as { NAMES: Record<string, number> }).NAMES[s.replace(/[\s_-]/g, "")];
  if (named === undefined) return false;
  c.setHex(named);
  return true;
}

const toShape = (outer: Ring, holes: Ring[] = []) => {
  const s = new Shape(outer.map(([x, z]) => new Vector2(x, -z)));
  for (const h of holes) s.holes.push(new Shape(h.map(([x, z]) => new Vector2(x, -z))));
  return s;
};
