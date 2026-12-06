/**
 * Road-frontage detection for any plot (hand-drawn or edited): match plot edges to BMA road
 * centrelines (ROAD_BMA) and build contract RoadFrontage[] with honest provenance.
 *
 * Matching rule (map heuristic, disclosed in each frontage's edgeProvenance.note):
 *  - edge length ≥ MIN_EDGE_M;
 *  - edge midpoint within ROW/2 + SLACK_M of a centreline segment (SLACK covers footpath + trace error);
 *  - edge within MAX_ANGLE_DEG of parallel to that segment;
 *  - the centreline lies on the OUTSIDE of the plot at that edge (a point 1 m from the edge midpoint
 *    toward the road is outside the polygon).
 * Width: BMA ROAD_WIDTH (right-of-way). Several matched segments of the same road with different
 * widths -> midpoint ± half-range, basis "source-stated", naming every segment, so rules test both ends.
 * Otherwise ± the rules.json default (WIDTH_DEFAULT_TOL), basis "rule-default".
 * Continuity (gm-rules ruling on MR33 cl.2 / MR50; the value is evidence, the test is rules'):
 *  value = max over junctions J of min(narrowest ROW of the fronting road's BMA records in the
 *  search area, ROW of the OTHER public road met at J). A junction = another BMA-registered road
 *  whose centreline comes within JUNCTION_M of the fronting road's centreline. Using the narrowest
 *  record of the whole fronting road in the area is conservative (true bottleneck can only be wider).
 *  Every road here is in the BMA public road register, so the route is public; any unknown width
 *  on the route, or no junction found, gives value null (= not established), never 0.
 */
import type { Measured, RoadFrontage, Tolerance } from '../contracts/engine';
import { toLocalGrid } from '../engine/geom';
import type { LngLatPair } from './plotInput';

export const MIN_EDGE_M = 3;
export const SLACK_M = 8;
export const MAX_ANGLE_DEG = 20;
/** Gap beyond half the ROW that a footpath/trace error plausibly explains; more is flagged. */
export const ABUTMENT_GAP_M = 4;
const ROAD_REF = 'https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/FeatureServer';
const LICENCE = 'licence not stated by BMA (risk R-1); attribution: สำนักผังเมืองกรุงเทพมหานคร';

/** rules.json toleranceDefaults["roads.*.width"] (contract v1 8c67f3b1). */
export const WIDTH_DEFAULT_TOL: Tolerance = {
  kind: 'absolute',
  value: 1,
  unit: 'm',
  basis: 'rule-default',
  note: 'rules.json toleranceDefaults roads.*.width: BMA states no accuracy and records whole metres',
};

export interface BmaRoad {
  layer: 0 | 1 | 2;
  objectId: number;
  name: string;
  rowM: number | null;
  surfaceM: number | null;
  start?: string | null;
  end?: string | null;
  /** WGS84 polyline paths. */
  paths: LngLatPair[][];
}

interface Match {
  edge: number;
  road: BmaRoad;
  distM: number;
  angleDeg: number;
}

type V = [number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1]];
const len = (a: V) => Math.hypot(a[0], a[1]);

function segDist(p: V, a: V, b: V): { d: number; q: V } {
  const ab = sub(b, a);
  const L2 = ab[0] * ab[0] + ab[1] * ab[1];
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / L2));
  const q: V = [a[0] + t * ab[0], a[1] + t * ab[1]];
  return { d: len(sub(p, q)), q };
}

function inside(p: V, ring: V[]): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!, [xj, yj] = ring[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const bearing = (a: V, b: V) => ((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 360) % 180;

/** Throughroad heuristic: BMA start/end names a ถนน (road) rather than "สุดซอย" (soi end). */
export const JUNCTION_M = 3;
/** Search radius used by callers when fetching roads for continuity. */
export const CONTINUITY_SEARCH_M = 300;

const cross = (o: V, p: V, q: V) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
/** Proper or touching intersection of segments ab and cd. */
function segmentsCross(a: V, b: V, c: V, d: V): boolean {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function polylineGap(a: V[][], b: V[][]): number {
  let best = Infinity;
  for (const pa of a) for (const pb of b) {
    for (let i = 0; i + 1 < pa.length; i++)
      for (let k = 0; k + 1 < pb.length; k++) if (segmentsCross(pa[i]!, pa[i + 1]!, pb[k]!, pb[k + 1]!)) return 0;
    for (const v of pa) for (let k = 0; k + 1 < pb.length; k++) best = Math.min(best, segDist(v, pb[k]!, pb[k + 1]!).d);
    for (const v of pb) for (let k = 0; k + 1 < pa.length; k++) best = Math.min(best, segDist(v, pa[k]!, pa[k + 1]!).d);
    if (best <= JUNCTION_M) return best;
  }
  return best;
}

export interface ContinuityResult {
  value: number | null;
  reachesRoadName?: string;
  evidence: string;
  refs: string;
}

/** Bottleneck width from a fronting road to its best junction with another public road. */
export function continuityFor(frontName: string, roads: BmaRoad[], origin: LngLatPair): ContinuityResult {
  const toV = (r: BmaRoad) => r.paths.map((path) => path.map((p) => toLocalGrid(p, origin) as unknown as V));
  const front = roads.filter((r) => r.name === frontName);
  const frontIds = front.map((r) => `${r.objectId} (${r.rowM ?? '?'} m)`).join(', ');
  if (front.length === 0) return { value: null, evidence: 'Fronting road not found in the BMA register.', refs: ROAD_REF };
  if (front.some((r) => r.rowM == null))
    return { value: null, evidence: `A record of ${frontName} has no ROAD_WIDTH (records ${frontIds}); continuity not established.`, refs: ROAD_REF };
  const frontMin = Math.min(...front.map((r) => r.rowM!));
  const frontPaths = front.flatMap(toV);
  let best: { value: number; road: BmaRoad; gap: number } | null = null;
  for (const r of roads) {
    if (r.name === frontName || r.rowM == null) continue;
    const gap = polylineGap(frontPaths, toV(r));
    if (gap > JUNCTION_M) continue;
    const value = Math.min(frontMin, r.rowM);
    if (!best || value > best.value || (value === best.value && r.rowM > best.road.rowM!)) best = { value, road: r, gap };
  }
  if (!best)
    return {
      value: null,
      evidence: `No junction of ${frontName} with another BMA-registered road found within ${CONTINUITY_SEARCH_M} m of the plot; continuity not established.`,
      refs: ROAD_REF,
    };
  return {
    value: best.value,
    reachesRoadName: best.road.name,
    evidence:
      `${frontName}: narrowest BMA record in the area ${frontMin} m (records ${frontIds}); ` +
      `meets ${best.road.name} (layer ${best.road.layer} OBJECTID ${best.road.objectId}, ROW ${best.road.rowM} m; centrelines ${best.gap.toFixed(1)} m apart). ` +
      `Bottleneck = min(${frontMin}, ${best.road.rowM}) = ${best.value} m. All roads on the route are in the BMA public road register.`,
    refs: `${ROAD_REF} OBJECTIDs ${front.map((r) => r.objectId).join(', ')}, ${best.road.objectId}`,
  };
}

export function matchEdges(ringLngLat: LngLatPair[], roads: BmaRoad[]): Match[] {
  const origin = ringLngLat[0]!;
  const ring = ringLngLat.map((p) => toLocalGrid(p, origin) as unknown as V);
  const out: Match[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const edgeLen = len(sub(b, a));
    if (edgeLen < MIN_EDGE_M) continue;
    const mid: V = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let best: Match | null = null;
    for (const road of roads) {
      const half = (road.rowM ?? 10) / 2;
      for (const path of road.paths) {
        const P = path.map((p) => toLocalGrid(p, origin) as unknown as V);
        for (let k = 0; k + 1 < P.length; k++) {
          const { d, q } = segDist(mid, P[k]!, P[k + 1]!);
          if (d > half + SLACK_M) continue;
          let ang = Math.abs(bearing(a, b) - bearing(P[k]!, P[k + 1]!));
          ang = Math.min(ang, 180 - ang);
          if (ang > MAX_ANGLE_DEG) continue;
          const dir = sub(q, mid);
          const n = len(dir);
          if (n > 0.5 && inside([mid[0] + dir[0] / n, mid[1] + dir[1] / n], ring)) continue; // road is inside the plot
          if (!best || d < best.distM) best = { edge: i, road, distM: d, angleDeg: ang };
        }
      }
    }
    if (best) out.push(best);
  }
  return out;
}

const measured = (value: number | null, tolerance: Tolerance, ref: string, note?: string): Measured => ({
  value,
  unit: 'm',
  tolerance,
  provenance: { source: 'bma-gis', ref, licence: LICENCE, capturedAt: new Date().toISOString(), note },
});

/**
 * Group matches by road name. `allSegments` are all BMA segments near the plot (used to detect
 * overlapping records of the same road with different widths, as at candidate B).
 */
export function detectFrontage(ringLngLat: LngLatPair[], roads: BmaRoad[]): RoadFrontage[] {
  const matches = matchEdges(ringLngLat, roads);
  const byName = new Map<string, Match[]>();
  for (const m of matches) byName.set(m.road.name, [...(byName.get(m.road.name) ?? []), m]);
  const out: RoadFrontage[] = [];
  let n = 0;
  for (const [name, ms] of byName) {
    // Every same-name segment that also passes the geometric test for these edges counts as a
    // candidate record for the width (overlapping BMA records).
    const edgeSet = new Set(ms.map((m) => m.edge));
    const sameName = roads.filter((r) => r.name === name);
    const records = sameName.filter((r) => matchEdges(ringLngLat, [r]).some((m) => edgeSet.has(m.edge)));
    const widths = [...new Set(records.map((r) => r.rowM).filter((w): w is number => w != null))].sort((x, y) => x - y);
    const ids = records.map((r) => `layer ${r.layer} OBJECTID ${r.objectId} (ROW ${r.rowM ?? '?'} m)`).join('; ');
    let width: Measured;
    if (widths.length === 0) {
      width = measured(null, WIDTH_DEFAULT_TOL, ROAD_REF, `No ROAD_WIDTH recorded for ${ids}`);
    } else if (widths.length === 1) {
      width = measured(widths[0]!, WIDTH_DEFAULT_TOL, `${ROAD_REF} ${ids} ROAD_WIDTH`);
    } else {
      const lo = widths[0]!, hi = widths[widths.length - 1]!;
      const half = (hi - lo) / 2;
      const tol: Tolerance =
        half > WIDTH_DEFAULT_TOL.value
          ? { kind: 'absolute', value: half, unit: 'm', basis: 'source-stated', note: `Overlapping BMA records: ${ids}` }
          : { ...WIDTH_DEFAULT_TOL, note: `${WIDTH_DEFAULT_TOL.note}; records ${ids}` };
      width = measured((lo + hi) / 2, tol, `${ROAD_REF} ${ids} ROAD_WIDTH`, `BMA records disagree (${lo}–${hi} m); rules test both ends`);
    }
    const primary = ms.reduce((a, b) => (a.distM <= b.distM ? a : b)).road;
    const surf = [...new Set(records.map((r) => r.surfaceM).filter((w): w is number => w != null))];
    const cont = continuityFor(name, roads, ringLngLat[0]!);
    out.push({
      id: `bma-${primary.layer}-${primary.objectId}-${n++}`,
      name,
      plotEdgeIndices: [...edgeSet].sort((x, y) => x - y),
      width,
      widthDefinition: 'right-of-way',
      ...(surf.length === 1 ? { carriagewayWidth: measured(surf[0]!, WIDTH_DEFAULT_TOL, `${ROAD_REF} ${ids} SURFACE_WIDTH`) } : {}),
      publicStatus: 'public',
      continuity: {
        ...measured(cont.value, WIDTH_DEFAULT_TOL, cont.refs),
        reachesRoadName: cont.reachesRoadName,
        evidence: cont.evidence,
      },
      edgeProvenance: {
        source: 'derived',
        ref: 'map frontage detection (src/map/frontage.ts)',
        note: (() => {
          const uncertain = ms.filter((m) => m.distM - (m.road.rowM ?? 10) / 2 > ABUTMENT_GAP_M);
          const detail =
            ms.map((m) => `edge ${m.edge + 1}: ${m.distM.toFixed(1)} m from centreline, ${m.angleDeg.toFixed(1)}° off parallel`).join('; ') +
            ` (rule: ≤ ROW/2 + ${SLACK_M} m, ≤ ${MAX_ANGLE_DEG}°)`;
          // Exact prefix read by gm-rules: frontage checks become Unknown, never Pass.
          return uncertain.length
            ? `ABUTMENT UNCERTAIN: edge ${uncertain.map((m) => m.edge + 1).join(', ')} lies ${uncertain
                .map((m) => (m.distM - (m.road.rowM ?? 10) / 2).toFixed(1))
                .join(', ')} m beyond the BMA road reserve (> ${ABUTMENT_GAP_M} m footpath/trace allowance); land between plot and road may belong to others. ${detail}`
            : detail;
        })(),
      },
    });
  }
  return out;
}
