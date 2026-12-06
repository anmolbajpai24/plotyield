/**
 * Phase 1 zones: setback zone, boundary band (fire ring), road height-plane cuts.
 * Pure plane geometry in EPSG:32647(-local) metres. All distances arrive from rules
 * (EnvelopeSpec); nothing here knows what a setback is for. (GEOMETRY-DECISIONS.md, G-7.)
 *
 * Distance convention (G-7): "at least d from edge i" means Euclidean distance from the edge
 * SEGMENT, i.e. strips with round ends. Near a reflex corner this keeps a quarter-circle
 * rather than a square notch. A squared-corner reading would be more restrictive there; if
 * rules wants it as an interpretation option, geometry can add it.
 *
 * Discretisation is conservative: arcs are polygons, so every strip is grown by
 * ARC_TOLERANCE_M. A point left in a setback zone is never closer than d to the boundary;
 * the zone is at most ARC_TOLERANCE_M smaller than the exact one.
 */
import { EndType, FillRule, JoinType, differenceD, inflatePathsD, intersectD, unionD, type PathD, type PathsD } from 'clipper2-ts';
import { PRECISION_DECIMALS } from './clip';
import { gridArea } from './measure';
import { offsetPlotEdges } from './offset';
import type { XY } from './projection';
import type { GeomError } from './validate';

/** Maximum chord sagitta on corner discs, metres. Discs (only) are grown by this amount. */
export const ARC_TOLERANCE_M = 5e-4;

export type Ring = XY[];

export interface EdgeDistance {
  /** Edge i runs from corner i to corner i+1 of the plot ring as drawn. */
  edgeIndex: number;
  distanceM: number;
}

export type ZoneResult = { ok: true; pieces: Ring[] } | { ok: false; error: GeomError };

// ---- local frame helpers ------------------------------------------------------------
interface Frame { o: XY }
const frameOf = (ring: readonly XY[]): Frame => ({ o: ring[0]! });
const toPath = (r: readonly XY[], f: Frame): PathD => r.map(([x, y]) => ({ x: x - f.o[0], y: y - f.o[1] }));
const fromPath = (p: PathD, f: Frame): Ring => p.map((q) => [q.x + f.o[0], q.y + f.o[1]] as XY);
const pathArea2 = (p: PathD) => {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!, b = p[(i + 1) % p.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s;
};

/**
 * Output vertices closer than this are Clipper micrometre-grid noise and are merged. Applies to
 * ENGINE OUTPUT only (never to the user's plot). Area effect < 1e-9 m² per vertex.
 */
export const OUTPUT_MIN_GAP_M = 1e-5;

const segDistD = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => {
  const abx = b.x - a.x, aby = b.y - a.y, L2 = abx * abx + aby * aby;
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / L2));
  return Math.hypot(p.x - a.x - t * abx, p.y - a.y - t * aby);
};

/** Drop boolean-op residue: near-duplicate vertices and zero-width retraces (spikes). */
function tidy(p: PathD): PathD {
  let q = p.slice();
  for (let changed = true; changed && q.length > 3; ) {
    changed = false;
    const out: PathD = [];
    for (let i = 0; i < q.length; i++) {
      const v = q[i]!;
      const prev = out.length ? out[out.length - 1]! : q[q.length - 1]!;
      if (Math.hypot(v.x - prev.x, v.y - prev.y) < OUTPUT_MIN_GAP_M) { changed = true; continue; }
      out.push(v);
    }
    const res: PathD = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length]!, v = out[i]!, b = out[(i + 1) % out.length]!;
      // Same spike rule as the validator: the path doubles back at v and one leg lies along
      // the other. Such a retrace encloses (almost) no area; it is boolean-op residue.
      const back = (v.x - a.x) * (b.x - v.x) + (v.y - a.y) * (b.y - v.y) < 0;
      if (back && (segDistD(b, a, v) < OUTPUT_MIN_GAP_M || segDistD(a, v, b) < OUTPUT_MIN_GAP_M)) { changed = true; continue; }
      res.push(v);
    }
    q = res;
  }
  return q;
}

/** Split Clipper output into outer rings; a hole means the result is not a simple polygon. */
function piecesOrError(paths: PathsD, f: Frame, what: string): ZoneResult {
  const holes = paths.filter((p) => pathArea2(p) < 0);
  if (holes.length)
    return { ok: false, error: { code: 'OFFSET_COLLAPSED', message: `${what} would have ${holes.length} hole(s); it cannot be expressed as simple polygons.` } };
  return { ok: true, pieces: paths.map((p) => fromPath(tidy(p), f)).filter((r) => r.length >= 3) };
}

/** Straight strips are grown by the 1 µm coordinate grid (two roundings); discs also by the arc tolerance. */
const GRID_GROW_M = 2e-6;
const DISC_GROW_M = ARC_TOLERANCE_M + GRID_GROW_M;

/**
 * Union of round-ended strips, built as flat-ended rectangles plus ONE disc per corner whose
 * radius is the larger of its two edges' distances. That is the same set (the end discs of
 * neighbouring strips are concentric), without two out-of-phase arcs at every corner.
 */
function edgeStrips(ring: readonly XY[], distances: readonly EdgeDistance[], f: Frame): PathsD {
  const n = ring.length;
  const d = new Array<number>(n).fill(0);
  for (const { edgeIndex, distanceM } of distances) {
    if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= n) throw new RangeError(`edge ${edgeIndex} does not exist on a ${n}-corner plot`);
    if (!(distanceM >= 0) || !Number.isFinite(distanceM)) throw new RangeError(`edge ${edgeIndex}: distance must be a finite number ≥ 0`);
    d[edgeIndex] = Math.max(d[edgeIndex]!, distanceM);
  }
  const strips: PathsD = [];
  for (let i = 0; i < n; i++) {
    if (d[i]! > 0) {
      const seg = toPath([ring[i]!, ring[(i + 1) % n]!], f);
      strips.push(...inflatePathsD([seg], d[i]! + GRID_GROW_M, JoinType.Miter, EndType.Butt, 2, PRECISION_DECIMALS));
    }
    const r = Math.max(d[(i - 1 + n) % n]!, d[i]!);
    if (r > 0) strips.push(...inflatePathsD([toPath([ring[i]!], f)], r + DISC_GROW_M, JoinType.Round, EndType.Round, 2, PRECISION_DECIMALS, ARC_TOLERANCE_M));
  }
  return strips;
}

const copyRing = (ring: readonly XY[]): Ring => ring.map(([x, y]) => [x, y] as XY);

/**
 * The erosion's round join at a near-collinear plot corner leaves two tangent points well under
 * 1 mm apart (a plot ring would fail the 1 mm simplicity test with them). Drop such a vertex only
 * when that moves the boundary by under 1 µm, which the 2 µm grid growth already covers, so the
 * zone stays conservative; a genuine small feature is kept.
 */
function dropFlatClusters(p: PathD): PathD {
  let q = p;
  for (let changed = true; changed && q.length > 3; ) {
    changed = false;
    for (let i = 0; i < q.length && q.length > 3; i++) {
      const a = q[(i - 1 + q.length) % q.length]!, v = q[i]!, c = q[(i + 1) % q.length]!;
      if (Math.hypot(v.x - a.x, v.y - a.y) >= 1e-3 && Math.hypot(c.x - v.x, c.y - v.y) >= 1e-3) continue;
      if (segDistD(v, a, c) >= 1e-6) continue;
      q = [...q.slice(0, i), ...q.slice(i + 1)];
      changed = true;
      i--;
    }
  }
  return q;
}

/**
 * The part of the plot at least `distanceM` (Euclidean) from each listed edge. Several entries
 * for one edge are allowed; the largest governs (the strips are unioned). Unlisted edges impose
 * nothing. Result may be several pieces, or none if nothing is left.
 */
export function setbackZone(ring: readonly XY[], distances: readonly EdgeDistance[]): ZoneResult {
  const f = frameOf(ring);
  const n = ring.length;
  const d = new Array<number>(n).fill(0);
  for (const { edgeIndex, distanceM } of distances) {
    if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= n) throw new RangeError(`edge ${edgeIndex} does not exist on a ${n}-corner plot`);
    if (!(distanceM >= 0) || !Number.isFinite(distanceM)) throw new RangeError(`edge ${edgeIndex}: distance must be a finite number ≥ 0`);
    d[edgeIndex] = Math.max(d[edgeIndex]!, distanceM);
  }
  const dMin = Math.min(...d);
  const plot = [toPath(ring, f)];
  if (dMin <= 0) {
    const strips = edgeStrips(ring, distances, f);
    if (!strips.length) return { ok: true, pieces: [copyRing(ring)] };
    const cut = unionD(strips, [], FillRule.NonZero, PRECISION_DECIMALS);
    return piecesOrError(differenceD(plot, cut, FillRule.NonZero, PRECISION_DECIMALS), f, 'The setback zone');
  }
  // Every edge has a setback: the plot minus every edge's round strip at dMin IS the erosion of
  // the plot by a disc of radius dMin: one Clipper offset instead of n strips (seconds to
  // minutes on large plots). Grown like the strips: straight parts by the 1 µm grid; the arcs
  // (only around reflex corners) are made conservative by subtracting the same grown corner
  // disc the strips use. Only edges set back further than dMin need their own strips.
  const P0 = plot[0]!;
  const ccw = pathArea2(P0) > 0;
  const base = inflatePathsD([ccw ? P0 : [...P0].reverse()], -(dMin + GRID_GROW_M), JoinType.Round, EndType.Polygon, 2, PRECISION_DECIMALS, ARC_TOLERANCE_M);
  if (!base.length) return { ok: true, pieces: [] };
  const cutters: PathsD = [];
  for (let i = 0; i < n; i++) {
    const a = P0[(i - 1 + n) % n]!, v = P0[i]!, c = P0[(i + 1) % n]!;
    const turn = (v.x - a.x) * (c.y - v.y) - (v.y - a.y) * (c.x - v.x);
    if (ccw ? turn < 0 : turn > 0) cutters.push(...inflatePathsD([[v]], dMin + DISC_GROW_M, JoinType.Round, EndType.Round, 2, PRECISION_DECIMALS, ARC_TOLERANCE_M));
  }
  const extra = d.flatMap((x, edgeIndex) => (x > dMin ? [{ edgeIndex, distanceM: x }] : []));
  if (extra.length) cutters.push(...edgeStrips(ring, extra, f));
  const out = cutters.length ? differenceD(base, unionD(cutters, [], FillRule.NonZero, PRECISION_DECIMALS), FillRule.NonZero, PRECISION_DECIMALS) : base;
  return piecesOrError(out.map(dropFlatClusters), f, 'The setback zone');
}

/** Same distance from every edge. */
export const uniformSetbackZone = (ring: readonly XY[], distanceM: number): ZoneResult =>
  setbackZone(ring, ring.map((_, edgeIndex) => ({ edgeIndex, distanceM })));

/**
 * Band of the plot within `widthM` of the boundary (e.g. a fire-access ring), as simple pieces
 * that tile it exactly, so it fits the contract's simple Polygon[].
 *
 *   method "per-edge": one piece per plot edge, cut along the corner bisectors (the mitre lines
 *     of offsetPlotEdges); pieceEdge[k] names the edge of piece k. Used whenever it works.
 *   method "split": otherwise (a very short edge, a pinched plot), the band is split by one
 *     straight north-south cut through each enclosed inner area. Pieces carry no edge index.
 *   If the band covers the whole plot (nothing is further than widthM from the boundary), the
 *   single piece is the whole plot; the setback zone for the same width is then empty.
 * Never an error for a valid plot: the band always exists; only its cutting differs.
 */
export function boundaryBand(
  ring: readonly XY[],
  widthM: number,
): ZoneResult & { method?: 'per-edge' | 'split'; pieceEdge?: number[] } {
  const n = ring.length;
  const inner = uniformSetbackZone(ring, widthM);
  if (!inner.ok) return inner;
  const f = frameOf(ring);
  const band = differenceD([toPath(ring, f)], inner.pieces.map((p) => toPath(p, f)), FillRule.NonZero, PRECISION_DECIMALS);
  const real = (ps: PathsD) => ps.filter((p) => Math.abs(pathArea2(p)) / 2 > 1e-9);

  const mitre = offsetPlotEdges(ring, widthM, -1);
  if (mitre.ok) {
    const pieces: Ring[] = [];
    const pieceEdge: number[] = [];
    for (let i = 0; i < n; i++) {
      const quad = toPath([ring[i]!, ring[(i + 1) % n]!, mitre.ring[(i + 1) % n]!, mitre.ring[i]!], f);
      const part = real(intersectD(band, [quad], FillRule.NonZero, PRECISION_DECIMALS));
      if (part.length !== 1 || pathArea2(part[0]!) < 0) break;
      pieces.push(fromPath(tidy(part[0]!), f));
      pieceEdge.push(i);
    }
    if (pieces.length === n) return { ok: true, pieces, pieceEdge, method: 'per-edge' };
  }

  // Fallback: split every hole with north-south slab cuts.
  return { ...splitHoles(real(band), f, `The ${widthM} m band`), method: 'split' };
}

/**
 * Turn Clipper output that may contain holes into simple pieces tiling the same area: one
 * north-south cut through a point inside each hole. The region is intersected with each
 * vertical slab between consecutive cuts SEPARATELY (one boolean op would re-merge the pieces
 * along the cuts), so every hole straddles a cut and no piece keeps one.
 */
function splitHoles(paths: PathsD, f: Frame, what: string): ZoneResult {
  const holes = paths.filter((p) => pathArea2(p) < 0);
  if (!holes.length) return piecesOrError(paths, f, what);
  const xs: number[] = [];
  for (const h of holes) {
    const c = interiorPoint(h);
    if (!c) return { ok: false, error: { code: 'OFFSET_COLLAPSED', message: `${what}: could not cut a hole to make simple pieces.` } };
    xs.push(c.x);
  }
  xs.sort((a, b) => a - b);
  const big = 1e6;
  const bounds = [-big, ...xs, big];
  const parts: PathsD = [];
  for (let k = 0; k + 1 < bounds.length; k++) {
    const x0 = bounds[k]!, x1 = bounds[k + 1]!;
    if (x1 - x0 <= 0) continue;
    const slab: PathD = [{ x: x0, y: -big }, { x: x1, y: -big }, { x: x1, y: big }, { x: x0, y: big }];
    parts.push(...intersectD(paths, [slab], FillRule.NonZero, PRECISION_DECIMALS).filter((p) => Math.abs(pathArea2(p)) / 2 > 1e-9));
  }
  return piecesOrError(parts, f, what);
}

/** Simple pieces of a Clipper result (outers counter-clockwise, holes clockwise): each hole is split by vertical cuts; the pieces tile the region exactly. */
export function simplePieces(rings: readonly Ring[], what: string): ZoneResult {
  if (!rings.length) return { ok: true, pieces: [] };
  const f = frameOf(rings[0]!);
  return splitHoles(rings.map((r) => toPath(r, f)).filter((p) => Math.abs(pathArea2(p)) / 2 > 1e-9), f, what);
}

/** Simple pieces of a − b (holes split). For "what a constraint removes" geometry. */
export function differencePieces(a: readonly Ring[], b: readonly Ring[]): ZoneResult {
  if (!a.length) return { ok: true, pieces: [] };
  const f = frameOf(a[0]!);
  const out = b.length
    ? differenceD(a.map((r) => toPath(r, f)), b.map((r) => toPath(r, f)), FillRule.NonZero, PRECISION_DECIMALS)
    : unionD(a.map((r) => toPath(r, f)), [], FillRule.NonZero, PRECISION_DECIMALS);
  return splitHoles(out.filter((p) => Math.abs(pathArea2(p)) / 2 > 1e-9), f, 'The removed region');
}

/** A point strictly inside a simple path: centroid if inside, else a midpoint of a diagonal. */
function interiorPoint(p: PathD): { x: number; y: number } | null {
  const inside = (q: { x: number; y: number }) => {
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const a = p[i]!, b = p[j]!;
      if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  };
  let a2 = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!, b = p[(i + 1) % p.length]!;
    const k = a.x * b.y - b.x * a.y;
    a2 += k; cx += (a.x + b.x) * k; cy += (a.y + b.y) * k;
  }
  if (a2 !== 0) {
    const c = { x: cx / (3 * a2), y: cy / (3 * a2) };
    if (inside(c)) return c;
  }
  for (let i = 0; i < p.length; i++)
    for (let j = i + 2; j < p.length; j++) {
      const m = { x: (p[i]!.x + p[j]!.x) / 2, y: (p[i]!.y + p[j]!.y) / 2 };
      if (inside(m)) return m;
    }
  return null;
}

/** One road's inclined height plane: height ≤ ratio × horizontal distance from the far road edge. */
export interface RoadPlane {
  /** Plot edges fronting the road; each edge's own line, moved out by the road width, is a far edge. */
  edgeIndices: number[];
  roadWidthM: number;
  ratio: number;
  /**
   * Height of the plane's zero above the height passed to heightPlaneZone, metres. The plane
   * applies at (h − heightOffsetM). Lets one call handle roads whose datums differ. Default 0.
   */
  heightOffsetM?: number;
}

/**
 * Footprint allowed at a given height by the road planes alone: the plot minus, for each fronting
 * edge, the band within (h / ratio − roadWidth) of that edge's line on the plot side. The far
 * road edge is taken as the full LINE (the road continues past the plot), which is the
 * conservative reading at the plot's ends. `heightM` must already be in the plane's datum.
 */
const REACH = new WeakMap<readonly XY[], number>();

export function heightPlaneZone(ring: readonly XY[], planes: readonly RoadPlane[], heightM: number): ZoneResult {
  const n = ring.length;
  const f = frameOf(ring);
  const P = ring.map(([x, y]) => [x - f.o[0], y - f.o[1]] as const);
  const area2 = P.reduce((s, p, i) => s + p[0] * P[(i + 1) % n]![1] - P[(i + 1) % n]![0] * p[1], 0);
  const orient = Math.sign(area2);
  // The plot's diameter is O(n²) and the envelope asks for many heights of the same ring: it is
  // computed once per ring object (same value, so the cut rectangles and results are unchanged).
  let reach = REACH.get(ring);
  if (reach === undefined) {
    reach = 0;
    for (const p of P) for (const q of P) reach = Math.max(reach, Math.hypot(p[0] - q[0], p[1] - q[1]));
    REACH.set(ring, reach);
  }
  const cuts: PathsD = [];
  for (const plane of planes) {
    if (!(plane.ratio > 0) || !(plane.roadWidthM >= 0)) throw new RangeError('road plane needs ratio > 0 and width ≥ 0');
    const s = (heightM - (plane.heightOffsetM ?? 0)) / plane.ratio - plane.roadWidthM; // reach inside the plot line
    if (s <= 0) continue;
    for (const e of plane.edgeIndices) {
      const a = P[e]!, b = P[(e + 1) % n]!;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L] as const;
      const nin = [-orient * u[1], orient * u[0]] as const; // inward normal
      const ext = reach + s + 1;
      const A = [a[0] - u[0] * ext, a[1] - u[1] * ext], B = [b[0] + u[0] * ext, b[1] + u[1] * ext];
      cuts.push([
        { x: A[0]! - nin[0] * ext, y: A[1]! - nin[1] * ext },
        { x: B[0]! - nin[0] * ext, y: B[1]! - nin[1] * ext },
        { x: B[0]! + nin[0] * s, y: B[1]! + nin[1] * s },
        { x: A[0]! + nin[0] * s, y: A[1]! + nin[1] * s },
      ]);
    }
  }
  const plot = [toPath(ring, f)];
  if (!cuts.length) return { ok: true, pieces: [copyRing(ring)] };
  return piecesOrError(differenceD(plot, unionD(cuts, [], FillRule.NonZero, PRECISION_DECIMALS), FillRule.NonZero, PRECISION_DECIMALS), f, 'The height-plane zone');
}

/** Intersection of two sets of simple pieces (e.g. setback zone ∩ height-plane zone). */
export function intersectPieces(a: readonly Ring[], b: readonly Ring[]): ZoneResult {
  if (!a.length || !b.length) return { ok: true, pieces: [] };
  const f = frameOf(a[0]!);
  return piecesOrError(intersectD(a.map((r) => toPath(r, f)), b.map((r) => toPath(r, f)), FillRule.NonZero, PRECISION_DECIMALS), f, 'The intersection');
}

/** Area of a ∩ b, m². Used for overlap checks (e.g. basement under a fire route). */
export function overlapArea(a: readonly Ring[], b: readonly Ring[]): number {
  if (!a.length || !b.length) return 0;
  const f = frameOf(a[0]!);
  return intersectD(a.map((r) => toPath(r, f)), b.map((r) => toPath(r, f)), FillRule.NonZero, PRECISION_DECIMALS)
    .reduce((s, p) => s + pathArea2(p) / 2, 0);
}

export const piecesArea = (pieces: readonly Ring[]) => pieces.reduce((s, r) => s + gridArea(r), 0);
