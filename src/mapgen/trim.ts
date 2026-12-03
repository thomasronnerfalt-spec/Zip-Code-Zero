import { clipRingToSquare } from "./geom";
import { indexOsm, relationRings } from "./osm";
import { makeProjection } from "./project";
import type { OsmElement, OsmNode, OsmRelation, OsmWay, OverpassResponse } from "./types";

/**
 * Shrink an Overpass response by clipping multipolygon relations (lakes, seas, big parks) to the play area plus a
 * margin. Huge relations like Mälaren carry ~100 000 nodes, almost all far outside the 400 m square; after this
 * they are a few synthetic closed ways (negative ids). Elements that are not multipolygon relations, and the
 * member ways those relations no longer need, are handled as follows: other ways/nodes are kept untouched; member
 * ways that are only used by trimmed relations (and have no tags of their own) are dropped with their nodes.
 * The result generates the same level as the input (clipping happens again, inside the margin, in generateLevel).
 */
export function trimOsm(osm: OverpassResponse, lat: number, lon: number, sizeM: number, marginM = 60, minNodes = 300): OverpassResponse {
  const idx = indexOsm(osm);
  const proj = makeProjection(lat, lon);
  const half = sizeM / 2 + marginM;
  let nextId = -1;
  const newNodes: OsmNode[] = [];
  const newWays: OsmWay[] = [];
  const newRels = new Map<number, OsmRelation>();
  const trimmedMemberWays = new Set<number>();

  for (const rel of idx.relations) {
    if (rel.tags?.type !== "multipolygon" && rel.tags?.type !== "building") continue;
    let size = 0;
    for (const m of rel.members) if (m.type === "way") size += idx.ways.get(m.ref)?.nodes.length ?? 0;
    if (size < minNodes) continue; // small relations are cheaper as they are
    const mp = relationRings(idx, rel);
    const members: OsmRelation["members"] = [];
    const emit = (ring: number[], role: string) => {
      const pts = ring.slice(0, -1).map((id) => idx.nodes.get(id)).filter((n): n is OsmNode => !!n);
      if (pts.length < 3) return;
      const clipped = clipRingToSquare(pts.map((n) => proj.toLocal(n.lat, n.lon)), half);
      if (clipped.length < 3) return;
      const ids = clipped.map(([x, z]) => {
        const ll = proj.toLatLon(x, z);
        const id = nextId--;
        newNodes.push({ type: "node", id, lat: Math.round(ll.lat * 1e7) / 1e7, lon: Math.round(ll.lon * 1e7) / 1e7 });
        return id;
      });
      ids.push(ids[0]!);
      const wid = nextId--;
      newWays.push({ type: "way", id: wid, nodes: ids });
      members.push({ type: "way", ref: wid, role });
    };
    mp.outers.forEach((r) => emit(r, "outer"));
    mp.inners.forEach((r) => emit(r, "inner"));
    for (const m of rel.members) if (m.type === "way") trimmedMemberWays.add(m.ref);
    newRels.set(rel.id, { ...rel, members });
  }

  // Ways still needed: tagged ones, and members of relations we did not rewrite.
  const keepWays = new Set<number>();
  for (const w of idx.ways.values()) if (w.tags || !trimmedMemberWays.has(w.id)) keepWays.add(w.id);
  for (const rel of idx.relations) {
    if (newRels.has(rel.id)) continue;
    for (const m of rel.members) if (m.type === "way") keepWays.add(m.ref);
  }
  const keepNodes = new Set<number>();
  for (const id of keepWays) for (const n of idx.ways.get(id)?.nodes ?? []) keepNodes.add(n);

  const out: OsmElement[] = [];
  for (const n of idx.nodes.values()) if (n.tags || keepNodes.has(n.id)) out.push(n);
  for (const id of keepWays) out.push(idx.ways.get(id)!);
  out.push(...newNodes, ...newWays);
  for (const rel of idx.relations) out.push(newRels.get(rel.id) ?? rel);
  const { elements: _e, ...rest } = osm;
  return { ...rest, elements: out };
}
