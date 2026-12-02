import type { Ring, Vec2 } from "./types";

export const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Signed shoelace area (positive = clockwise on screen when z points down/south… sign only matters relatively). */
export function signedArea(r: Ring): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += (r[j]![0] * r[i]![1]) - (r[i]![0] * r[j]![1]);
  return s / 2;
}

export const ringArea = (r: Ring) => Math.abs(signedArea(r));

export function polygonArea(outer: Ring, holes: Ring[] = []): number {
  return ringArea(outer) - holes.reduce((s, h) => s + ringArea(h), 0);
}

export function centroid(r: Ring): Vec2 {
  let x = 0, z = 0;
  for (const p of r) { x += p[0]; z += p[1]; }
  return [x / r.length, z / r.length];
}

/** Drop a repeated closing point and consecutive duplicates. */
export function openRing(r: Ring): Ring {
  const out: Ring = [];
  for (const p of r) {
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  const first = out[0], last = out[out.length - 1];
  if (out.length > 1 && first && last && first[0] === last[0] && first[1] === last[1]) out.pop();
  return out;
}

export function pointInRing(p: Vec2, r: Ring): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i]!, [xj, zj] = r[j]!;
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(p: Vec2, outer: Ring, holes: Ring[] = []): boolean {
  return pointInRing(p, outer) && !holes.some((h) => pointInRing(p, h));
}

/** Sutherland–Hodgman clip of a ring against the square [-half, half]². */
export function clipRingToSquare(ring: Ring, half: number): Ring {
  type Edge = (p: Vec2) => number; // >= 0 inside
  const edges: Edge[] = [(p) => p[0] + half, (p) => half - p[0], (p) => p[1] + half, (p) => half - p[1]];
  let out = ring;
  for (const e of edges) {
    if (out.length === 0) break;
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i]!, prev = input[(i + input.length - 1) % input.length]!;
      const dc = e(cur), dp = e(prev);
      if (dc >= 0) {
        if (dp < 0) out.push(lerp2(prev, cur, dp / (dp - dc)));
        out.push(cur);
      } else if (dp >= 0) {
        out.push(lerp2(prev, cur, dp / (dp - dc)));
      }
    }
  }
  return openRing(out);
}

const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Clip a polyline to the square; returns the inside pieces (Liang–Barsky per segment). */
export function clipPolyline(line: Vec2[], half: number): Vec2[][] {
  const parts: Vec2[][] = [];
  let cur: Vec2[] = [];
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!, b = line[i + 1]!;
    const seg = clipSegment(a, b, half);
    if (!seg) {
      if (cur.length > 1) parts.push(cur);
      cur = [];
      continue;
    }
    const [p, q] = seg;
    const last = cur[cur.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) {
      if (cur.length > 1) parts.push(cur);
      cur = [p];
    }
    cur.push(q);
    if (q[0] !== b[0] || q[1] !== b[1]) {
      parts.push(cur);
      cur = [];
    }
  }
  if (cur.length > 1) parts.push(cur);
  return parts;
}

function clipSegment(a: Vec2, b: Vec2, half: number): [Vec2, Vec2] | null {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const checks: [number, number][] = [[-dx, a[0] + half], [dx, half - a[0]], [-dz, a[1] + half], [dz, half - a[1]]];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const t = q / p;
      if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
      else { if (t < t0) return null; if (t < t1) t1 = t; }
    }
  }
  return [t0 === 0 ? a : lerp2(a, b, t0), t1 === 1 ? b : lerp2(a, b, t1)];
}

function perpDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  if (len2 === 0) return dist(p, a);
  return Math.abs(dx * (a[1] - p[1]) - dz * (a[0] - p[0])) / Math.sqrt(len2);
}

/** Douglas–Peucker for an open polyline (keeps endpoints). Iterative. */
export function simplifyLine(pts: Vec2[], tol: number): Vec2[] {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = 0, idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = perpDist(pts[i]!, pts[s]!, pts[e]!);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (idx >= 0 && maxD > tol) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Douglas–Peucker for a closed ring. Returns the original if simplification would degenerate it. */
export function simplifyRing(r: Ring, tol: number): Ring {
  if (r.length <= 4) return r;
  let far = 0, farD = -1;
  for (let i = 1; i < r.length; i++) {
    const d = dist(r[0]!, r[i]!);
    if (d > farD) { farD = d; far = i; }
  }
  const a = simplifyLine(r.slice(0, far + 1), tol);
  const b = simplifyLine([...r.slice(far), r[0]!], tol);
  const out = [...a.slice(0, -1), ...b.slice(0, -1)];
  return out.length >= 3 ? out : r;
}

export function polylineLength(line: Vec2[]): number {
  let s = 0;
  for (let i = 1; i < line.length; i++) s += dist(line[i - 1]!, line[i]!);
  return s;
}

export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dz * t));
}

/** Turn a polyline into one quad polygon per segment (used for rivers given only as lines). */
export function bufferSegments(line: Vec2[], width: number): Ring[] {
  const out: Ring[] = [];
  const h = width / 2;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!, b = line[i + 1]!;
    const len = dist(a, b);
    if (len === 0) continue;
    const nx = (-(b[1] - a[1]) / len) * h, nz = ((b[0] - a[0]) / len) * h;
    // extend a little along the segment so consecutive quads overlap at joints
    const ex = ((b[0] - a[0]) / len) * h * 0.5, ez = ((b[1] - a[1]) / len) * h * 0.5;
    out.push([
      [a[0] - ex + nx, a[1] - ez + nz], [b[0] + ex + nx, b[1] + ez + nz],
      [b[0] + ex - nx, b[1] + ez - nz], [a[0] - ex - nx, a[1] - ez - nz],
    ]);
  }
  return out;
}
