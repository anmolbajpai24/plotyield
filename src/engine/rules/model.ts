/**
 * Per-case evaluation model (owner: rules). Builds the plot at each tolerance bound and the
 * separate legal area measures for each interpretation reading. Geometry primitives come from
 * src/engine/geom; legal meaning (what each measure includes) lives here.
 */
import type {
  AreaMeasureId,
  Basement,
  DesignInput,
  FloorPlate,
  GeometryError,
  InputCase,
  Polygon,
  SiteInput,
} from "../../contracts/engine";
import { EndType, JoinType, inflatePathsD, type PathsD } from "clipper2-ts";
import { difference, frameFor, gridArea, intersection, MAX_VERTICES, MIN_AREA_M2, plotBounds, ringProblems, union, type XY } from "../geom";

export type Ring = XY[];
export const ring = (p: Polygon): Ring => p.outer.map(([x, y]) => [x, y] as XY);
/**
 * Area of a clipper result. Clipper returns outer rings and holes with opposite orientation,
 * so the signed sum (not the sum of absolute areas) is the area of the region.
 */
export function areaOf(rings: readonly Ring[]): number {
  let s = 0;
  for (const r of rings) {
    let a = 0;
    for (let i = 0; i < r.length; i++) {
      const p = r[i]!, q = r[(i + 1) % r.length]!;
      a += p[0] * q[1] - q[0] * p[1];
    }
    s += a / 2;
  }
  return Math.abs(s);
}

/* ------------------------------------------------------------ plot checks */

const KIND: Record<string, GeometryError["kind"]> = {
  DUPLICATE_VERTEX: "duplicate-vertex",
  SPIKE: "spike",
  SELF_INTERSECTION: "self-intersection",
  SELF_TOUCH: "self-touch",
  DEGENERATE_AREA: "zero-area",
  OFFSET_COLLAPSED: "offset-collapsed",
};

/** Strict check of the local plot ring. Every problem is reported; nothing is repaired. */
export function plotErrors(p: Polygon): GeometryError[] {
  const v = p.outer;
  if (v.length < 3) return [{ kind: "too-few-vertices", message: `The plot has ${v.length} corners; at least 3 are needed.` }];
  if (v.length > MAX_VERTICES) return [{ kind: "too-many-vertices", message: `The plot has ${v.length} corners; the limit is ${MAX_VERTICES}.` }];
  const bad = v.flatMap(([x, y], i) => (Number.isFinite(x) && Number.isFinite(y) ? [] : [i]));
  if (bad.length) return [{ kind: "non-finite-coordinate", message: `Corner(s) ${bad.map((i) => i + 1).join(", ")} have a non-finite coordinate.`, vertices: bad }];
  const o = v[0]!;
  const shifted = v.map(([x, y]) => [x - o[0], y - o[1]] as const);
  const probs = ringProblems(shifted);
  if (probs.length)
    return probs.map((e) => ({
      kind: KIND[e.code] ?? "unsupported-shape",
      message: e.message,
      ...(e.vertices ? { vertices: e.vertices } : {}),
      ...(e.edges ? { edges: e.edges } : {}),
      ...(e.location ? { location: [e.location[0] + o[0], e.location[1] + o[1]] as [number, number] } : {}),
    }));
  if (gridArea(ring(p)) < MIN_AREA_M2) return [{ kind: "zero-area", message: `The plot encloses less than ${MIN_AREA_M2} m².` }];
  return [];
}

/* ---------------------------------------------------------- plot bounds */

/**
 * A plot at one input case (v4 shape). `ring` is the single ring, or the largest piece when the
 * bound has several; `pieces.length > 1` means boundary-geometry rules cannot be evaluated here
 * (see `needsSinglePiece`). `edgeSource[p][k]` is the drawn plot edge that edge k of piece p comes
 * from (null: a corner arc or join). `edgeParts[i]` lists where drawn edge i ended up at this bound
 * (empty: the edge has no counterpart).
 */
export interface PlotBoundOk {
  ok: true;
  ring: Ring;
  area: number;
  pieces: Ring[];
  edgeSource: (number | null)[][];
  edgeParts: { piece: number; edge: number }[][];
}
export type PlotAtCase = PlotBoundOk | { ok: false; reason: string };

const identityTrace = (r: Ring): Pick<PlotBoundOk, "pieces" | "edgeSource" | "edgeParts"> => ({
  pieces: [r],
  edgeSource: [r.map((_, i) => i)],
  edgeParts: r.map((_, i) => [{ piece: 0, edge: i }]),
});

// One evaluation asks for the same plot bound once per rule and input case: compute it once per
// plot object (weakly held, so a new site frees it). Results are never mutated by callers.
const BOUND_CACHE = new WeakMap<object, Map<string, PlotAtCase>>();

/** Plot at an input case: plot perturbation -1/0/+1 bounds the plot by its tolerance. */
export function plotAt(site: SiteInput, ic: InputCase): PlotAtCase {
  const k = ic.perturbations["plot"] ?? 0;
  const t = site.plotTolerance;
  const key = `${k}|${t.kind}|${t.value}|${t.unit}`;
  let m = BOUND_CACHE.get(site.plot);
  if (!m) BOUND_CACHE.set(site.plot, (m = new Map()));
  const hit = m.get(key);
  if (hit) return hit;
  const r = plotAtUncached(site, ic);
  m.set(key, r);
  return r;
}

function plotAtUncached(site: SiteInput, ic: InputCase): PlotAtCase {
  const base = ring(site.plot);
  const k = ic.perturbations["plot"] ?? 0;
  if (k === 0) return { ok: true, ring: base, area: gridArea(base), ...identityTrace(base) };
  const t = site.plotTolerance;
  const d = t.kind === "absolute" ? t.value : null;
  if (d === null || t.unit !== "m") return { ok: false, reason: "Plot tolerance must be an absolute distance in metres" };
  const r = plotBounds(base, d, k === -1 ? -1 : 1);
  if (!r.ok) return { ok: false, reason: r.error.message };
  // The largest piece is `ring`; rules that need boundary geometry refuse a bound with several pieces.
  const big = r.pieces.reduce((a, b) => (Math.abs(gridArea(b)) > Math.abs(gridArea(a)) ? b : a));
  return {
    ok: true, ring: big as Ring, area: r.area_m2, pieces: r.pieces as Ring[], edgeSource: r.edgeSource,
    edgeParts: r.plotEdges.map((e) => e.parts),
  };
}

/** Segments of the given drawn plot edges at this bound (a gone edge contributes none). */
export function roadSegs(p: PlotBoundOk, edges: readonly number[]): [P, P][] {
  return edges.flatMap((i) => (p.edgeParts[i] ?? []).map(({ piece, edge: k }) => edge(p.pieces[piece]!, k)));
}
/** Length of a drawn edge at this bound (0 when gone). */
export const plotEdgeLenAt = (p: PlotBoundOk, i: number): number =>
  roadSegs(p, [i]).reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
/** A road whose frontage edges all vanish at this bound (the road's edge checks are Unknown there). */
export const roadGoneAt = (p: PlotBoundOk, edges: readonly number[]): boolean => edges.length > 0 && roadSegs(p, edges).length === 0;
/** True when boundary-geometry rules cannot be evaluated at this bound. */
export const needsSinglePiece = (p: PlotBoundOk): string | null =>
  p.pieces.length > 1 ? `the plot splits into ${p.pieces.length} pieces at this bound; boundary checks are not evaluated on a part of the plot` : null;

/* -------------------------------------------------------------- readings */

/** Parse "I-a=x;I-b=y" into a map; "default" -> {}. */
export function parseKey(key: string): Record<string, string> {
  if (key === "default") return {};
  return Object.fromEntries(key.split(";").map((kv) => kv.split("=") as [string, string]));
}

/* --------------------------------------------------------- area measures */

const aboveGround = (d: DesignInput) => d.plates.filter((p) => p.level >= 0);
const tagArea = (x: FloorPlate | Basement, tags: readonly string[]) =>
  (x.tagged ?? []).filter((t) => tags.includes(t.tag)).reduce((s, t) => s + t.area_m2, 0);

/** Coverage at grade: union of every above-ground plate projected to the ground. */
export function footprintRings(d: DesignInput): Ring[] {
  const plates = aboveGround(d).map((p) => ring(p.polygon));
  if (plates.length === 0) return [];
  return union(plates, frameFor(plates[0]!));
}

/**
 * planGFA under one reading. Counted: every above-ground plate incl. roof structures.
 * I-gfa-balcony=excluded removes "balcony-open"; I-gfa-parking=excluded removes parking-use
 * plates and "parking"/"ramp" tags; I-gfa-basement=counted adds basements (net of parking
 * when parking is excluded).
 */
export function planGFA(d: DesignInput, reading: Record<string, string>): number {
  const exclBalcony = reading["I-gfa-balcony"] === "excluded";
  const exclParking = reading["I-gfa-parking"] === "excluded";
  const inclBasement = reading["I-gfa-basement"] !== "excluded";
  const net = (x: FloorPlate | Basement, isParkingUse: boolean) => {
    if (exclParking && isParkingUse) return 0;
    let a = gridArea(ring(x.polygon));
    if (exclBalcony) a -= tagArea(x, ["balcony-open"]);
    if (exclParking) a -= tagArea(x, ["parking", "ramp"]);
    return a;
  };
  let s = aboveGround(d).reduce((acc, p) => acc + net(p, p.use === "parking"), 0);
  if (inclBasement) s += d.basements.reduce((acc, b) => acc + net(b, b.use === "parking"), 0);
  return s;
}

/** BCA floor area (bylaw cl. 5(62)): every floor incl. basements and balconies. */
export function bcaFloorArea(d: DesignInput, excludeParking = false): number {
  const all: (FloorPlate | Basement)[] = [...d.plates, ...d.basements];
  return all.reduce((s, x) => {
    const parkingUse = x.use === "parking";
    if (excludeParking && parkingUse) return s;
    return s + gridArea(ring(x.polygon)) - (excludeParking ? tagArea(x, ["parking", "ramp"]) : 0);
  }, 0);
}

/** Largest single floor (MR55 cl. 33): plates and basements. */
export const largestFloor = (d: DesignInput) =>
  Math.max(0, ...[...d.plates, ...d.basements].map((x) => gridArea(ring(x.polygon))));

/** Uncovered open space: plot at the case minus the ground coverage. */
export function openSpace(plot: Ring, foot: readonly Ring[]): number {
  if (foot.length === 0) return gridArea(plot);
  return areaOf(difference([plot], foot, frameFor(plot)));
}

/**
 * Permeable planted ground inside the plot at the case, not under the building, and (when
 * I-permeable-over-basement=no) not over a basement, and (when I-permeable-fire-road=no) not on the fire route.
 */
export function permeable(d: DesignInput, plot: Ring, foot: readonly Ring[], overBasementCounts: boolean, fireRoadCounts = false): number | null {
  if (d.permeableGround === null) return null;
  if (d.permeableGround.length === 0) return 0;
  const f = frameFor(plot);
  let g = intersection(union(d.permeableGround.map(ring), f), [plot], f);
  const remove = [...foot, ...(overBasementCounts ? [] : d.basements.map((b) => ring(b.polygon))), ...(fireRoadCounts ? [] : (d.fireRoute ?? []).map(ring))];
  if (remove.length) g = difference(g, remove, f);
  return areaOf(g);
}

export type AreaLedger = Partial<Record<AreaMeasureId, number | null>>;

/* ---------------------------------------------------------- distances */

type P = readonly [number, number];
const sub = (a: P, b: P): [number, number] => [a[0] - b[0], a[1] - b[1]];
const cross = (a: P, b: P) => a[0] * b[1] - a[1] * b[0];
const dot = (a: P, b: P) => a[0] * b[0] + a[1] * b[1];

/** Distance from point p to segment ab. */
export function pointSegDist(p: P, a: P, b: P): number {
  const ab = sub(b, a), ap = sub(p, a);
  const L2 = dot(ab, ab);
  const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, dot(ap, ab) / L2));
  return Math.hypot(ap[0] - t * ab[0], ap[1] - t * ab[1]);
}

/** Perpendicular distance from p to the infinite line through ab. */
export function pointLineDist(p: P, a: P, b: P): number {
  const ab = sub(b, a);
  return Math.abs(cross(ab, sub(p, a))) / Math.hypot(ab[0], ab[1]);
}

function segsIntersect(a: P, b: P, c: P, d: P): boolean {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c));
  return d1 * d2 <= 0 && d3 * d4 <= 0;
}

/** Minimum distance between a closed ring and segment ab (0 if they touch or cross). */
export function ringSegDist(r: readonly P[], a: P, b: P): number {
  let m = Infinity;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    if (segsIntersect(p, q, a, b)) return 0;
    m = Math.min(m, pointSegDist(p, a, b), pointSegDist(a, p, q), pointSegDist(b, p, q));
  }
  return m;
}

/** Point-in-ring (even-odd). */
export function inRing(p: P, r: readonly P[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i]!, b = r[j]!;
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Edge i of a ring as a segment. */
export const edge = (r: readonly P[], i: number): [P, P] => [r[i]!, r[(i + 1) % r.length]!];

/* ------------------------------------------------- per-road input cases */

/** Expand wildcard approximate inputs ("roads.*.width") to one id per site road. */
export function expandApproximateInputs(list: readonly string[], site: SiteInput): string[] {
  return list.flatMap((k) =>
    k === "roads.*.public"
      ? site.roads.filter((r) => r.publicStatus === "unknown").map((r) => `roads.${r.id}.public`)
      : k.startsWith("roads.*.") ? site.roads.map((r) => k.replace("*", r.id)) : [k],
  );
}

const absTol = (m: { value: number | null; tolerance: { kind: string; value: number } }) =>
  m.value === null ? 0 : m.tolerance.kind === "absolute" ? m.tolerance.value : Math.abs(m.value) * m.tolerance.value;

/** Road width at an input case under the I-road-width reading; null = unknown. */
export function roadWidthAt(rd: SiteInput["roads"][number], ic: InputCase, reading: Record<string, string>): number | null {
  const m = reading["I-road-width"] === "carriageway" ? rd.carriagewayWidth : rd.width;
  if (!m || m.value === null) return null;
  const k = ic.perturbations[`roads.${rd.id}.width`] ?? 0;
  return m.value + k * absTol(m);
}

/**
 * Distance from the plot edge line to the road's FAR line, lower bound for the case: the v2
 * offset (contracted by its tolerance; centreline-referenced offsets lose half the width) plus
 * the width. Absent offset = abutting.
 */
export function farLineOffset(rd: SiteInput["roads"][number], W: number): number {
  const o = rd.offsetFromPlotEdge;
  if (!o || o.value === null) return W;
  const lo = Math.max(0, o.value - absTol(o));
  return rd.offsetReference === "centreline" ? Math.max(0, lo - W / 2) + W : lo + W;
}

/**
 * Assumed crown bounds (rules.json toleranceDefaults; nominal 0 = site grade, +/- the value) for a
 * road whose crown level is not given. Both are user-approved project assumptions, never surveys:
 *   "datums.roadCrown.unknownStatusRoad"  roads of unknown public status
 *   "datums.roadCrown.publicRoad"         public roads
 * A crown entered for the road (SiteInput.datums.roadCrownAboveSiteGrade) always overrides them.
 * Absent entry -> no assumption (the road-crown reading is Unknown).
 */
export const UNKNOWN_ROAD_CROWN_DEFAULT = "datums.roadCrown.unknownStatusRoad";
export const PUBLIC_ROAD_CROWN_DEFAULT = "datums.roadCrown.publicRoad";
type TolDefaults = { toleranceDefaults: { input: string; tolerance: { value: number } }[] };
const isRulesLike = (x: unknown): x is TolDefaults => typeof x === "object" && x !== null && "toleranceDefaults" in x;
/** Assumed crown tolerance for a road of this public status (default "unknown"); null = none approved. */
export function assumedCrownTol(rf: TolDefaults, publicStatus: SiteInput["roads"][number]["publicStatus"] = "unknown"): number | null {
  const key = publicStatus === "unknown" ? UNKNOWN_ROAD_CROWN_DEFAULT : publicStatus === "public" ? PUBLIC_ROAD_CROWN_DEFAULT : null;
  return key === null ? null : (rf.toleranceDefaults.find((d) => d.input === key)?.tolerance.value ?? null);
}
/** True when a road's crown comes from a rules.json default rather than a given value. */
export function crownIsAssumed(site: SiteInput, roadId: string, rf: TolDefaults): boolean {
  const m = site.datums.roadCrownAboveSiteGrade[roadId];
  const rd = site.roads.find((r) => r.id === roadId);
  return (!m || m.value === null) && !!rd && assumedCrownTol(rf, rd.publicStatus) !== null;
}

/**
 * Road crown above site grade at an input case; null = unknown.
 * `assumed`: pass the RulesFile to apply the per-status defaults; a bare number (legacy) applies
 * only to roads of unknown public status.
 */
export function crownAt(site: SiteInput, roadId: string, ic: InputCase, assumed: number | null | TolDefaults = null): number | null {
  const m = site.datums.roadCrownAboveSiteGrade[roadId];
  const rd = site.roads.find((r) => r.id === roadId);
  const k = ic.perturbations["datums.roadCrown"] ?? 0;
  if (!m || m.value === null) {
    if (!rd) return null;
    const tol = isRulesLike(assumed) ? assumedCrownTol(assumed, rd.publicStatus) : rd.publicStatus === "unknown" ? assumed : null;
    return tol === null ? null : k * tol;
  }
  return m.value + k * absTol(m);
}

/* --------------------------------------------- outward offsets and opening */


/**
 * Offset of a ring set by d metres (positive outward) with ROUND joins (Euclidean distance,
 * the project's setback convention). Rules-only helper; uses the same pinned clipper2-ts build
 * as geometry, shifted to a local origin for precision.
 */
export function offsetRound(rings: readonly Ring[], d: number): Ring[] {
  if (rings.length === 0) return [];
  const o = rings[0]![0]!;
  const paths: PathsD = rings.map((r) => r.map(([x, y]) => ({ x: x - o[0], y: y - o[1] })));
  const out = inflatePathsD(paths, d, JoinType.Round, EndType.Polygon, 2, 6, 0.01);
  return out.map((p) => p.map((q) => [q.x + o[0], q.y + o[1]] as XY));
}

/** Holes of a clipper region, as filled rings. */
export function holesOf(rings: readonly Ring[]): Ring[] {
  const sa = (r: Ring) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]!; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  if (rings.length === 0) return [];
  const outerSign = Math.sign(sa(rings.reduce((a, r) => (Math.abs(sa(r)) > Math.abs(sa(a)) ? r : a))));
  return rings.filter((r) => Math.sign(sa(r)) !== outerSign).map((r) => [...r].reverse());
}

export { difference, frameFor, intersection, union };
