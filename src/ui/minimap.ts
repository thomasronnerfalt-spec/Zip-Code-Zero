import { Vector3, type PerspectiveCamera } from "three";
import type { Level, Ring, Vec2 } from "../mapgen/types";

export interface MinimapUnit {
  x: number;
  z: number;
  /** Radians about +Y (Three.js rotation.y, 0 = facing +z/south). */
  heading: number;
  color: number;
  active: boolean;
  alive: boolean;
}

export interface Minimap {
  update(units: MinimapUnit[], camera: PerspectiveCamera): void;
  remove(): void;
}

const AREA_FILL: Record<string, string> = {
  grass: "#a9d77e", park: "#93cc6a", forest: "#6fae55", water: "#5fb6e8", parking: "#c4c6cb", plaza: "#e6dcc8",
};

/**
 * North-up overview of the whole level in a HUD corner. The static map (buildings, streets, water, parks) is drawn
 * once to an offscreen canvas; each frame only the player arrow, the camera's view on the ground and the
 * objective/extraction markers are drawn on top. Aliens are deliberately not shown – scouting is the game.
 */
export function showMinimap(root: HTMLElement, level: Level, sizePx: number, objectives: { pos: [number, number]; label: string }[] = [{ pos: level.spawns.objective, label: "BEACON" }]): Minimap {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const px = Math.round(sizePx * dpr);
  const half = level.meta.sizeM / 2;
  const k = px / level.meta.sizeM;
  const mx = (x: number) => (x + half) * k;
  const mz = (z: number) => (z + half) * k;

  // ---- static layer ----
  const base = document.createElement("canvas");
  base.width = base.height = px;
  const b = base.getContext("2d")!;
  b.fillStyle = "#e4e8cc";
  b.fillRect(0, 0, px, px);
  const ringPath = (r: Ring) => {
    r.forEach(([x, z], i) => (i ? b.lineTo(mx(x), mz(z)) : b.moveTo(mx(x), mz(z))));
    b.closePath();
  };
  const fillPoly = (outer: Ring, holes: Ring[] | undefined, fill: string) => {
    b.beginPath();
    ringPath(outer);
    holes?.forEach(ringPath);
    b.fillStyle = fill;
    b.fill("evenodd");
  };
  for (const a of level.areas) fillPoly(a.polygon, a.holes, AREA_FILL[a.kind] ?? "#ccc");
  b.lineCap = b.lineJoin = "round";
  const stroke = (line: Vec2[], width: number, color: string) => {
    b.beginPath();
    line.forEach(([x, z], i) => (i ? b.lineTo(mx(x), mz(z)) : b.moveTo(mx(x), mz(z))));
    b.strokeStyle = color;
    b.lineWidth = Math.max(1, width * k);
    b.stroke();
  };
  const foot = new Set(["footway", "path", "cycleway", "steps", "pedestrian", "track"]);
  for (const r of level.roads) if (foot.has(r.kind)) stroke(r.line, r.widthM, "#f3efe4");
  for (const r of level.roads) if (!foot.has(r.kind) && r.kind !== "rail") stroke(r.line, r.widthM, "#8a909c");
  for (const r of level.roads) if (r.kind === "rail") stroke(r.line, 1.5, "#8a7563");
  for (const bd of level.buildings) {
    fillPoly(bd.polygon, bd.holes, "#7a7480");
    b.strokeStyle = "#4a4550";
    b.lineWidth = 1;
    b.stroke();
  }

  // ---- DOM ----
  const wrap = document.createElement("div");
  wrap.className = "minimap";
  wrap.style.width = wrap.style.height = `${sizePx}px`;
  const cv = document.createElement("canvas");
  cv.width = cv.height = px;
  cv.style.width = cv.style.height = `${sizePx}px`;
  wrap.appendChild(cv);
  const north = document.createElement("span");
  north.className = "minimap-n";
  north.textContent = "N";
  wrap.appendChild(north);
  root.appendChild(wrap);
  const g = cv.getContext("2d")!;

  const ndc: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const v = new Vector3(), dir = new Vector3();
  const footprint = (cam: PerspectiveCamera): Vec2[] =>
    ndc.map(([x, y]) => {
      v.set(x, y, 0.5).unproject(cam);
      dir.copy(v).sub(cam.position).normalize();
      // Rays at/above the horizon get a far point instead of an intersection.
      const t = dir.y < -0.02 ? Math.min(-cam.position.y / dir.y, 900) : 900;
      return [cam.position.x + dir.x * t, cam.position.z + dir.z * t];
    });

  const marker = (p: Vec2, color: string, shape: "diamond" | "square", label: string) => {
    const x = mx(p[0]), y = mz(p[1]), s = 5 * dpr;
    g.beginPath();
    if (shape === "diamond") { g.moveTo(x, y - s); g.lineTo(x + s, y); g.lineTo(x, y + s); g.lineTo(x - s, y); }
    else g.rect(x - s * 0.8, y - s * 0.8, s * 1.6, s * 1.6);
    g.closePath();
    g.fillStyle = color;
    g.fill();
    g.lineWidth = 1.5 * dpr;
    g.strokeStyle = "#1d1d26";
    g.stroke();
    g.font = `700 ${9 * dpr}px system-ui, sans-serif`;
    g.fillStyle = "#1d1d26";
    g.textAlign = "center";
    g.fillText(label, x, y - s - 3 * dpr);
  };

  return {
    update(units, camera) {
      g.drawImage(base, 0, 0);
      // camera view on the ground
      const fp = footprint(camera);
      g.beginPath();
      fp.forEach(([x, z], i) => (i ? g.lineTo(mx(x), mz(z)) : g.moveTo(mx(x), mz(z))));
      g.closePath();
      g.fillStyle = "rgba(255,255,255,0.22)";
      g.fill();
      g.lineWidth = 1.5 * dpr;
      g.strokeStyle = "rgba(255,255,255,0.9)";
      g.stroke();

      for (const o of objectives) marker(o.pos, "#ffd23f", "diamond", o.label);
      marker(level.spawns.extraction, "#5fd17a", "square", "EXIT");

      // squad: inactive first so the active arrow is drawn on top
      for (const u of [...units].sort((p, q) => Number(p.active) - Number(q.active))) {
        const x = mx(u.x), y = mz(u.z), s = (u.active ? 7 : 5) * dpr;
        const col = `#${u.color.toString(16).padStart(6, "0")}`;
        if (!u.alive) {
          g.strokeStyle = "#d64545";
          g.lineWidth = 2 * dpr;
          g.beginPath();
          g.moveTo(x - s * 0.6, y - s * 0.6); g.lineTo(x + s * 0.6, y + s * 0.6);
          g.moveTo(x + s * 0.6, y - s * 0.6); g.lineTo(x - s * 0.6, y + s * 0.6);
          g.stroke();
          continue;
        }
        const fx = Math.sin(u.heading), fz = Math.cos(u.heading); // facing in world x/z
        g.beginPath();
        g.moveTo(x + fx * s, y + fz * s);
        g.lineTo(x - fx * s * 0.6 + fz * s * 0.6, y - fz * s * 0.6 - fx * s * 0.6);
        g.lineTo(x - fx * s * 0.25, y - fz * s * 0.25);
        g.lineTo(x - fx * s * 0.6 - fz * s * 0.6, y - fz * s * 0.6 + fx * s * 0.6);
        g.closePath();
        g.fillStyle = col;
        g.fill();
        g.strokeStyle = u.active ? "#fff" : "#1d1d26";
        g.lineWidth = (u.active ? 2 : 1) * dpr;
        g.stroke();
      }
    },
    remove: () => wrap.remove(),
  };
}
