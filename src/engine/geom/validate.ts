/**
 * Strict plot-boundary validation.
 *
 * Contract with the rest of the engine (GEOMETRY-DECISIONS.md, G-3):
 *   - Input is a GeoJSON Polygon geometry, or a Feature whose geometry is one, in WGS84 lng/lat.
 *   - Output is either a ValidPlot carrying the input vertices unchanged, in the original
 *     order and orientation, or a list of every problem found. Nothing in between.
 *   - This module NEVER repairs anything: it does not close rings, drop duplicate or
 *     collinear vertices, reverse orientation, snap, buffer(0), or make polygons valid.
 *     If a plot would need any of those, it is rejected and the error says why.
 *   - The rules here are a strict superset of OGC/GEOS validity. Some rings that Shapely
 *     calls valid are rejected here (e.g. a vertex within 1 mm of another edge). Each such
 *     case is listed as `stricterThanOgc` in tests/fixtures/plots/invalid-cases.json.
 *
 * Geometry carries no regulatory meaning: minimum plot sizes etc. belong to rules.
 */
import { PROJECTION, fromUtm, isInProjectionZone, toUtm, type LngLat, type XY } from './projection';

/** Two features closer than this (metres, grid) are treated as touching. */
export const TOUCH_TOLERANCE_M = 0.001;
/** A ring enclosing less than this (m², grid) is degenerate, not a plot. Not a legal minimum. */
export const MIN_AREA_M2 = 1;
export const MAX_VERTICES = 2000;

export type GeomErrorCode =
  | 'NOT_A_POLYGON'
  | 'MULTIPOLYGON_UNSUPPORTED'
  | 'HOLES_UNSUPPORTED'
  | 'BAD_POSITION'
  | 'NON_FINITE_COORDINATE'
  | 'OUTSIDE_PROJECTION_ZONE'
  | 'RING_NOT_CLOSED'
  | 'TOO_FEW_VERTICES'
  | 'TOO_MANY_VERTICES'
  | 'DUPLICATE_VERTEX'
  | 'SPIKE'
  | 'SELF_INTERSECTION'
  | 'SELF_TOUCH'
  | 'DEGENERATE_AREA'
  /** Only from offsetPlotEdges: a tolerance bound would split, flip or erase the plot. */
  | 'OFFSET_COLLAPSED';

export interface GeomError {
  code: GeomErrorCode;
  /** Human-readable, names the vertex/edge numbers (1-based, as a user would count them). */
  message: string;
  /** 0-based vertex indices involved, into the open ring (closing vertex excluded). */
  vertices?: number[];
  /** 0-based edge indices involved; edge i runs from vertex i to vertex i+1 (wrapping). */
  edges?: number[];
  /** Where the problem is, when it is a point. */
  at?: LngLat;
}

export interface ValidPlot {
  /** Open ring exactly as supplied (closing vertex dropped only because GeoJSON repeats it). */
  ringLngLat: LngLat[];
  /** Same vertices, same order, projected to EPSG:32647. */
  ringUtm: XY[];
  /** Orientation as supplied. Not changed. */
  orientation: 'ccw' | 'cw';
  projection: typeof PROJECTION.id;
}

export type ValidationResult = { ok: true; plot: ValidPlot } | { ok: false; errors: GeomError[] };

export class InvalidGeometryError extends Error {
  constructor(public readonly errors: GeomError[]) {
    super(`Invalid plot geometry: ${errors.map((e) => `${e.code}: ${e.message}`).join('; ')}`);
    this.name = 'InvalidGeometryError';
  }
}

/** Throwing variant for callers that prefer exceptions. */
export function assertValidPlot(input: unknown): ValidPlot {
  const r = validatePlot(input);
  if (!r.ok) throw new InvalidGeometryError(r.errors);
  return r.plot;
}

export function validatePlot(input: unknown): ValidationResult {
  const errors: GeomError[] = [];
  const fail = (e: GeomError): ValidationResult => ({ ok: false, errors: [...errors, e] });

  const geometry = isObj(input) && input.type === 'Feature' ? input.geometry : input;
  if (!isObj(geometry)) return fail({ code: 'NOT_A_POLYGON', message: 'Expected a GeoJSON Polygon or a Feature containing one.' });
  if (geometry.type === 'MultiPolygon')
    return fail({ code: 'MULTIPOLYGON_UNSUPPORTED', message: 'A plot must be one polygon; got a MultiPolygon. Split it into separate plots.' });
  if (geometry.type !== 'Polygon' || !Array.isArray(geometry.coordinates))
    return fail({ code: 'NOT_A_POLYGON', message: `Expected a GeoJSON Polygon; got type "${String(geometry.type)}".` });
  const rings = geometry.coordinates as unknown[];
  if (rings.length === 0 || !Array.isArray(rings[0]))
    return fail({ code: 'NOT_A_POLYGON', message: 'Polygon has no exterior ring.' });
  if (rings.length > 1)
    return fail({ code: 'HOLES_UNSUPPORTED', message: `Polygon has ${rings.length - 1} interior ring(s) (holes); plots with holes are not supported.` });

  // --- positions ---------------------------------------------------------------
  const raw = rings[0] as unknown[];
  const closedRing: LngLat[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'number' || typeof p[1] !== 'number') {
      errors.push({ code: 'BAD_POSITION', message: `Position ${i + 1} must be [longitude, latitude] (two numbers, no altitude).`, vertices: [i] });
      continue;
    }
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      errors.push({ code: 'NON_FINITE_COORDINATE', message: `Position ${i + 1} has a non-finite coordinate.`, vertices: [i] });
      continue;
    }
    if (!isInProjectionZone([p[0], p[1]])) {
      errors.push({
        code: 'OUTSIDE_PROJECTION_ZONE',
        message: `Position ${i + 1} (${p[0]}, ${p[1]}) is outside ${PROJECTION.name} (lng ${PROJECTION.validLngDeg.join('–')}°, lat ${PROJECTION.validLatDeg.join('–')}°). Coordinates must be WGS84 [lng, lat].`,
        vertices: [i],
        at: [p[0], p[1]],
      });
      continue;
    }
    closedRing.push([p[0], p[1]]);
  }
  if (errors.length) return { ok: false, errors };

  const first = closedRing[0];
  const last = closedRing[closedRing.length - 1];
  if (closedRing.length < 2 || !first || !last || first[0] !== last[0] || first[1] !== last[1])
    return fail({ code: 'RING_NOT_CLOSED', message: 'The exterior ring must end exactly at its first position (GeoJSON closed ring). It was not closed automatically.' });

  const ring = closedRing.slice(0, -1);
  const nv = ring.length;
  if (nv < 3) return fail({ code: 'TOO_FEW_VERTICES', message: `A plot needs at least 3 distinct corners; got ${nv}.` });
  if (nv > MAX_VERTICES) return fail({ code: 'TOO_MANY_VERTICES', message: `A plot may have at most ${MAX_VERTICES} corners; got ${nv}.` });

  // --- planar checks in local metres (origin at vertex 0 for precision) --------
  const utm = ring.map(toUtm);
  const o = utm[0]!;
  const P = utm.map(([x, y]) => [x - o[0], y - o[1]] as const);
  const planar = ringProblems(P);
  if (planar.length)
    return {
      ok: false,
      errors: planar.map(({ location, ...e }) => ({
        ...e,
        at: e.vertices?.length ? ring[e.vertices[0]!] : location ? backToLngLat(location, o) : undefined,
      })),
    };

  const area2 = signedArea2(P);
  if (Math.abs(area2) / 2 < MIN_AREA_M2)
    return fail({ code: 'DEGENERATE_AREA', message: `The ring encloses ${fmt(Math.abs(area2) / 2)} m², which is not a plot (minimum ${MIN_AREA_M2} m²).` });

  return { ok: true, plot: { ringLngLat: ring, ringUtm: utm, orientation: area2 > 0 ? 'ccw' : 'cw', projection: PROJECTION.id } };
}

/** A planar ring problem, located in the ring's own coordinates. */
export type RingProblem = Omit<GeomError, 'at'> & { location?: readonly [number, number] };

/**
 * Duplicate-vertex, spike, crossing and touch checks on an open ring in metres.
 * Shared by validatePlot and the tolerance offsets so both use one definition of "simple".
 * Pass coordinates near the origin (e.g. shifted by the first vertex) for precision.
 * Stops at the first failing stage, as validatePlot does. `tol` defaults to the 1 mm plot rule;
 * engine OUTPUT (dense arcs) is checked at the 1 µm coordinate grid instead.
 */
export function ringProblems(P: readonly (readonly [number, number])[], tol: number = TOUCH_TOLERANCE_M): RingProblem[] {
  const errors: RingProblem[] = [];
  const nv = P.length;
  const pt = (i: number) => P[((i % nv) + nv) % nv]!;

  // Exact prefilters (same results, same order): two points further apart than tol on either
  // axis are not within tol; two edges whose boxes, grown by tol, are apart neither cross nor
  // come within tol. Keeps large rings (bounds, 2000 corners) from O(n²) distance work.
  const m = tol * (1 + 1e-9) + 1e-12;
  // Duplicate vertices (consecutive = zero-length edge; non-consecutive = ring touches itself).
  for (let i = 0; i < nv; i++)
    for (let j = i + 1; j < nv; j++)
      if (Math.abs(P[i]![0] - P[j]![0]) <= m && Math.abs(P[i]![1] - P[j]![1]) <= m && dist(pt(i), pt(j)) <= tol) {
        const consecutive = j === i + 1 || (i === 0 && j === nv - 1);
        errors.push({
          code: 'DUPLICATE_VERTEX',
          message: consecutive
            ? `Corners ${i + 1} and ${j + 1} are the same point (${fmt(dist(pt(i), pt(j)))} m apart), giving a zero-length edge.`
            : `Corners ${i + 1} and ${j + 1} are the same point (${fmt(dist(pt(i), pt(j)))} m apart); the boundary touches itself.`,
          vertices: [i, j],
          location: pt(i),
        });
      }
  if (errors.length) return errors;

  // Spikes: an edge that doubles back along the previous one.
  for (let i = 0; i < nv; i++) {
    const a = pt(i - 1), b = pt(i), c = pt(i + 1);
    const ab = sub(b, a), bc = sub(c, b);
    if (dot(ab, bc) < 0 && (distToSeg(c, a, b) <= tol || distToSeg(a, b, c) <= tol))
      errors.push({
        code: 'SPIKE',
        message: `The boundary doubles back on itself at corner ${i + 1}: edges ${idx(i - 1, nv)} and ${i + 1} overlap.`,
        vertices: [i],
        edges: [(i - 1 + nv) % nv, i],
        location: b,
      });
  }

  // Non-adjacent edges: crossing, or touching within tolerance.
  const bx0 = new Float64Array(nv), by0 = new Float64Array(nv), bx1 = new Float64Array(nv), by1 = new Float64Array(nv);
  for (let i = 0; i < nv; i++) {
    const a = pt(i), b = pt(i + 1);
    bx0[i] = Math.min(a[0], b[0]) - m; bx1[i] = Math.max(a[0], b[0]) + m;
    by0[i] = Math.min(a[1], b[1]) - m; by1[i] = Math.max(a[1], b[1]) + m;
  }
  for (let i = 0; i < nv; i++)
    for (let j = i + 1; j < nv; j++) {
      if (j === i + 1 || (i === 0 && j === nv - 1)) continue; // adjacent: share a vertex
      if (bx0[j]! > bx1[i]! || bx0[i]! > bx1[j]! || by0[j]! > by1[i]! || by0[i]! > by1[j]!) continue;
      const a = pt(i), b = pt(i + 1), c = pt(j), d = pt(j + 1);
      if (properCross(a, b, c, d)) {
        const x = crossPoint(a, b, c, d);
        errors.push({
          code: 'SELF_INTERSECTION',
          message: `Edge ${i + 1} (corner ${i + 1}→${idx(i + 1, nv)}) crosses edge ${j + 1} (corner ${j + 1}→${idx(j + 1, nv)}).`,
          edges: [i, j],
          location: x ?? undefined,
        });
      } else {
        const gap = segSegDist(a, b, c, d);
        if (gap <= tol)
          errors.push({
            code: 'SELF_TOUCH',
            message: `Edge ${i + 1} and edge ${j + 1} touch (${fmt(gap)} m apart) without being neighbours.`,
            edges: [i, j],
          });
      }
    }
  return errors;
}

// --- small planar helpers ----------------------------------------------------------
type V = readonly [number, number];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const sub = (p: V, q: V): V => [p[0] - q[0], p[1] - q[1]];
const dot = (p: V, q: V) => p[0] * q[0] + p[1] * q[1];
const cross = (p: V, q: V) => p[0] * q[1] - p[1] * q[0];
const dist = (p: V, q: V) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const fmt = (m: number) => (m < 0.01 ? m.toExponential(2) : m.toFixed(3));
const idx = (i: number, nv: number) => (((i % nv) + nv) % nv) + 1;

export function signedArea2(P: readonly V[]): number {
  let s = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i]!, q = P[(i + 1) % P.length]!;
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s;
}

function distToSeg(p: V, a: V, b: V): number {
  const ab = sub(b, a);
  const L2 = dot(ab, ab);
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / L2));
  return dist(p, [a[0] + t * ab[0], a[1] + t * ab[1]]);
}

function segSegDist(a: V, b: V, c: V, d: V): number {
  return Math.min(distToSeg(a, c, d), distToSeg(b, c, d), distToSeg(c, a, b), distToSeg(d, a, b));
}

/** Strict crossing: endpoints of each segment lie on opposite sides of the other. */
function properCross(a: V, b: V, c: V, d: V): boolean {
  const d1 = cross(sub(b, a), sub(c, a));
  const d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c));
  const d4 = cross(sub(d, c), sub(b, c));
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function crossPoint(a: V, b: V, c: V, d: V): V | null {
  const r = sub(b, a), s = sub(d, c);
  const den = cross(r, s);
  if (den === 0) return null;
  const t = cross(sub(c, a), s) / den;
  return [a[0] + t * r[0], a[1] + t * r[1]];
}

function backToLngLat(p: V, o: XY): LngLat {
  return fromUtm([p[0] + o[0], p[1] + o[1]]);
}
