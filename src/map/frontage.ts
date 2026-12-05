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
 * Continuity (evidence for rules, not a legal conclusion):
 *  - frontage road is itself a named main road ("ถนน…"): narrowest ROW among its matching records;
 *  - a soi whose BMA record runs from a named through-road (ROAD_START/ROAD_END): that record's ROW;
 *  - otherwise null (= not established).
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
const namesThroughRoad = (s?: string | null) => !!s && /ถนน|แยก|อนุสาวรีย์/.test(s) && !/สุดซอย/.test(s);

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
    const minRow = widths.length ? widths[0]! : null;
    const isMainRoad = /^ถนน/.test(name);
    const through = isMainRoad ? name : ([primary.start, primary.end].find(namesThroughRoad) ?? null);
    const contValue = isMainRoad ? minRow : through ? primary.rowM : null;
    const contEvidence = isMainRoad
      ? `Frontage is on ${name} itself (BMA road register); narrowest recorded ROW among matching records: ${ids}`
      : through
        ? `BMA segment ${primary.objectId} runs ${primary.start ?? '?'} → ${primary.end ?? '?'} with one recorded ROW`
        : `BMA segment ${primary.objectId} (${primary.start ?? '?'} → ${primary.end ?? '?'}) does not name a through-road; continuity not established`;
    out.push({
      id: `bma-${primary.layer}-${primary.objectId}-${n++}`,
      name,
      plotEdgeIndices: [...edgeSet].sort((x, y) => x - y),
      width,
      widthDefinition: 'right-of-way',
      ...(surf.length === 1 ? { carriagewayWidth: measured(surf[0]!, WIDTH_DEFAULT_TOL, `${ROAD_REF} ${ids} SURFACE_WIDTH`) } : {}),
      publicStatus: 'public',
      continuity: {
        ...measured(contValue, WIDTH_DEFAULT_TOL, `${ROAD_REF} ${isMainRoad ? ids : `layer ${primary.layer} OBJECTID ${primary.objectId}`}`),
        reachesRoadName: through ?? undefined,
        evidence: contEvidence,
      },
      edgeProvenance: {
        source: 'derived',
        ref: 'map frontage detection (src/map/frontage.ts)',
        note:
          ms
            .map((m) => {
              const gap = m.distM - (m.road.rowM ?? 10) / 2;
              const flag = gap > ABUTMENT_GAP_M ? ` — ${gap.toFixed(1)} m beyond the road reserve: ABUTMENT UNCERTAIN` : '';
              return `edge ${m.edge}: ${m.distM.toFixed(1)} m from centreline, ${m.angleDeg.toFixed(1)}° off parallel${flag}`;
            })
            .join('; ') + ` (rule: ≤ ROW/2 + ${SLACK_M} m, ≤ ${MAX_ANGLE_DEG}°)`,
      },
    });
  }
  return out;
}
