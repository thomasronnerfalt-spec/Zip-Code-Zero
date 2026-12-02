import { describe, expect, it } from "vitest";
import { clipPolyline, clipRingToSquare, polygonArea, ringArea, simplifyLine, simplifyRing } from "../../src/mapgen/geom";
import { bboxAround, makeProjection } from "../../src/mapgen/project";
import type { Ring } from "../../src/mapgen/types";

describe("projection", () => {
  it("maps the centre to the origin", () => {
    const p = makeProjection(59.3, 18.07);
    expect(p.toLocal(59.3, 18.07)).toEqual([0, 0]);
  });
  it("north is -z, east is +x, with ~111 km per degree latitude", () => {
    const p = makeProjection(59.3, 18.07);
    const [x, z] = p.toLocal(59.301, 18.07);
    expect(x).toBeCloseTo(0);
    expect(z).toBeCloseTo(-111.32, 1);
    const [ex] = p.toLocal(59.3, 18.071);
    expect(ex).toBeCloseTo(111.32 * Math.cos((59.3 * Math.PI) / 180), 1);
  });
  it("round-trips", () => {
    const p = makeProjection(48.8566, 2.2945);
    const ll = p.toLatLon(123.4, -56.7);
    const [x, z] = p.toLocal(ll.lat, ll.lon);
    expect(x).toBeCloseTo(123.4, 6);
    expect(z).toBeCloseTo(-56.7, 6);
  });
  it("bbox spans sizeM", () => {
    const b = bboxAround(40, -74, 400);
    const p = makeProjection(40, -74);
    const [x0, z0] = p.toLocal(b.north, b.west);
    expect(x0).toBeCloseTo(-200, 3);
    expect(z0).toBeCloseTo(-200, 3);
  });
});

describe("clipping", () => {
  const sq = (c: number, h: number): Ring => [[c - h, c - h], [c + h, c - h], [c + h, c + h], [c - h, c + h]];
  it("keeps rings fully inside", () => {
    expect(clipRingToSquare(sq(0, 10), 100)).toEqual(sq(0, 10));
  });
  it("clips rings that cross the edge", () => {
    const r = clipRingToSquare(sq(100, 20), 100); // 40×40 centred on the corner
    expect(ringArea(r)).toBeCloseTo(400);
  });
  it("drops rings fully outside", () => {
    expect(clipRingToSquare(sq(500, 10), 100)).toEqual([]);
  });
  it("splits polylines that leave and re-enter", () => {
    const parts = clipPolyline([[-150, 0], [0, 0], [0, 150], [50, 150], [50, 0]], 100);
    expect(parts.length).toBe(2);
    expect(parts[0]![0]).toEqual([-100, 0]);
    expect(parts[1]![parts[1]!.length - 1]).toEqual([50, 0]);
  });
});

describe("simplification", () => {
  it("removes nearly collinear points", () => {
    expect(simplifyLine([[0, 0], [5, 0.2], [10, 0]], 0.5)).toEqual([[0, 0], [10, 0]]);
    expect(simplifyLine([[0, 0], [5, 2], [10, 0]], 0.5)).toHaveLength(3);
  });
  it("keeps the shape of a ring", () => {
    const ring: Ring = [[0, 0], [5, 0.1], [10, 0], [10, 10], [0, 10]];
    const s = simplifyRing(ring, 0.5);
    expect(s).toHaveLength(4);
    expect(ringArea(s)).toBeCloseTo(100, 0);
  });
  it("polygon area subtracts holes", () => {
    expect(polygonArea([[0, 0], [10, 0], [10, 10], [0, 10]], [[[2, 2], [4, 2], [4, 4], [2, 4]]])).toBe(96);
  });
});
