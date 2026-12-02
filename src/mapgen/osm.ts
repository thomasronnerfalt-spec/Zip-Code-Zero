import type { OsmNode, OsmRelation, OsmWay, OverpassResponse } from "./types";

export interface OsmIndex {
  nodes: Map<number, OsmNode>;
  ways: Map<number, OsmWay>;
  wayList: OsmWay[];
  relations: OsmRelation[];
  taggedNodes: OsmNode[];
}

export function indexOsm(resp: OverpassResponse): OsmIndex {
  const idx: OsmIndex = { nodes: new Map(), ways: new Map(), wayList: [], relations: [], taggedNodes: [] };
  for (const el of resp.elements ?? []) {
    if (el.type === "node") {
      // Overpass may return the same node twice (body + skel); keep the tagged one.
      const prev = idx.nodes.get(el.id);
      if (!prev || (!prev.tags && el.tags)) idx.nodes.set(el.id, el);
    } else if (el.type === "way") {
      if (!idx.ways.has(el.id)) {
        idx.ways.set(el.id, el);
        idx.wayList.push(el);
      } else if (el.tags && !idx.ways.get(el.id)!.tags) {
        idx.ways.set(el.id, el);
      }
    } else if (el.type === "relation") {
      idx.relations.push(el);
    }
  }
  for (const n of idx.nodes.values()) if (n.tags) idx.taggedNodes.push(n);
  // Make wayList hold the tagged versions.
  idx.wayList = idx.wayList.map((w) => idx.ways.get(w.id)!);
  return idx;
}

export const isClosed = (w: OsmWay) => w.nodes.length >= 4 && w.nodes[0] === w.nodes[w.nodes.length - 1];

/** Join member ways (as node-id lists) into closed rings. Incomplete rings are dropped. */
export function assembleRings(idx: OsmIndex, wayIds: number[]): number[][] {
  const segs: number[][] = [];
  for (const id of wayIds) {
    const w = idx.ways.get(id);
    if (w && w.nodes.length >= 2) segs.push(w.nodes.slice());
  }
  const rings: number[][] = [];
  while (segs.length) {
    let cur = segs.pop()!;
    let guard = 0;
    while (cur[0] !== cur[cur.length - 1] && guard++ < 10000) {
      const end = cur[cur.length - 1];
      const i = segs.findIndex((s) => s[0] === end || s[s.length - 1] === end);
      if (i < 0) break;
      const s = segs.splice(i, 1)[0]!;
      cur = cur.concat((s[0] === end ? s : s.slice().reverse()).slice(1));
    }
    if (cur.length >= 4 && cur[0] === cur[cur.length - 1]) rings.push(cur);
  }
  return rings;
}

export interface MultiPolygon { outers: number[][]; inners: number[][] }

export function relationRings(idx: OsmIndex, rel: OsmRelation): MultiPolygon {
  const outerIds: number[] = [], innerIds: number[] = [];
  for (const m of rel.members) {
    if (m.type !== "way") continue;
    (m.role === "inner" ? innerIds : outerIds).push(m.ref);
  }
  return { outers: assembleRings(idx, outerIds), inners: assembleRings(idx, innerIds) };
}
