/**
 * Concept design generators (owner: rules). Two materially different condominium concepts for one
 * site, built from the allowed envelope. This file carries design intent only: which form, how
 * tall, which unit mix. Legal meaning stays in rules.json / the evaluators; geometry supplies the
 * pure operations (sections, rectangle fitting, ramp placement, parking packing and validation).
 *
 * Nothing here decides compliance. Every design is a DesignInput that engine.evaluate() checks like
 * any other, and parking counts only through the geometry validator's record (countableStalls).
 *
 * Fixed design choices (not legal values; named so they can be changed in one place):
 *  - the building keeps an extra margin `MARGIN_M` inside the setback line, so a landscaped
 *    deep-soil strip surrounds the fire road (planting over a basement does not count as permeable
 *    under the default I-permeable-over-basement = no);
 *  - the fire-access road is a 6 m ring around the building and its ramp corridor;
 *  - parking is two basement levels reached by one two-way ramp from a side-street entrance.
 */
import type {
  Basement,
  DesignInput,
  FloorPlate,
  InputCase,
  InterpretationSelection,
  ParkingLayout,
  ParkingObstacle,
  ParkingRamp,
  PlateUse,
  Polygon,
  RuleDef,
  RulesFile,
  SiteInput,
} from "../../contracts/engine";
import { buildEnvelope, roadSetbackFromRoadLine, type EnvelopeRegime } from "../rules/envelope";
import { parkingDemand } from "./demand";
import { crownAt, needsSinglePiece, plotAt, plotErrors, pointSegDist, roadSegs, roadWidthAt, type PlotBoundOk } from "../rules/model";
import {
  differencePieces,
  difference,
  envelopeSectioner,
  fitRect,
  frameFor,
  insetUniform,
  intersection,
  netArea,
  outsetUniform,
  packParking,
  placeRamp,
  union,
  isInside,
  validateParkingLayout,
  type ParkingLimits,
  type Ring,
  type XY,
} from "../geom";


/** Extra distance between the setback line and the building (deep-soil planting strip). */
export const MARGIN_M = 6;
/** Margin inside the setback line for a building that needs no fire road. */
export const MARGIN_LOW_M = 1.5;
/** Design ramp slope (below the 15 % limit, so rounding cannot push it over). */
const RAMP_SLOPE = 0.14;
const BASEMENT_F2F_M = 2.9;
/** Distance the basement keeps short of the setback line when there is no fire road. */
const BASEMENT_EDGE_M = 8;
const BASEMENT_STRUCTURE_M = 0.6;
const ROOF_STRUCTURE_M = 3;
const NOM: InputCase = { id: "nominal", perturbations: {} };
const MINUS: InputCase = { id: "plot:-", perturbations: { plot: -1 } };
const PLUS: InputCase = { id: "plot:+", perturbations: { plot: 1 } };

const num = (r: RuleDef | undefined, k: string): number => {
  const v = r?.params[k]?.value;
  if (typeof v !== "number") throw new Error(`rules.json ${r?.id}.${k} is not a number`);
  return v;
};
const poly = (r: readonly XY[]): Polygon => ({ outer: r.map(([x, y]) => [x, y] as [number, number]) });
const outerRings = (rings: readonly Ring[]): Ring[] => rings.filter((r) => signed(r) > 0);
function signed(r: readonly XY[]): number {
  return r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]!; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
}
const norm = (v: XY): XY => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };
const centroidOf = (rs: readonly Ring[]): XY => {
  let a = 0, cx = 0, cy = 0;
  for (const r of rs) for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!, c = p[0] * q[1] - q[0] * p[1];
    a += c; cx += (p[0] + q[0]) * c; cy += (p[1] + q[1]) * c;
  }
  return a === 0 ? rs[0]![0]! : [cx / (3 * a), cy / (3 * a)];
};

/* ------------------------------------------------------------------ site context */

export interface SiteContext {
  site: SiteInput;
  rf: RulesFile;
  /** Which setback regime the generation envelope uses. Evaluation still classifies the design itself. */
  regime: EnvelopeRegime;
  /** Time budget: loops stop once this returns true (see generateConcepts). Default: never. */
  expired: () => boolean;
  /** Interpretation selection the designs are sized for (absent: every option applies, the strictest). */
  selection?: InterpretationSelection;
  contracted: Ring;
  expanded: Ring;
  /** The longest part of drawn plot edge i at the contracted bound (same direction), or null when the edge is gone there. */
  contractedEdge: (i: number) => [XY, XY] | null;
  /** Buildable footprint region at height z: setbacks from the contracted plot, planes from the expanded one. */
  section: (z: number) => Ring[];
  complete: boolean;
  unplaced: string[];
  limits: ParkingLimits;
}

export function siteContext(site: SiteInput, rf: RulesFile, selection?: InterpretationSelection, regime: EnvelopeRegime = 'highrise'): SiteContext {
  const problems = plotErrors(site.plot);
  if (problems.length) throw new Error(problems.map((p) => p.message).join('; '));
  const boundAt = (ic: InputCase): PlotBoundOk => {
    const p = plotAt(site, ic);
    if (!p.ok) throw new Error(`Plot ${ic.id}: ${p.reason}`);
    const split = needsSinglePiece(p);
    if (split) throw new Error(`Plot ${ic.id}: ${split}`);
    return p;
  };
  const pbLo = boundAt(MINUS), pbHi = boundAt(PLUS);
  const contracted = pbLo.ring.map(([x, y]) => [x, y] as XY), expanded = pbHi.ring.map(([x, y]) => [x, y] as XY);
  const contractedEdge = (i: number): [XY, XY] | null => {
    const segs = roadSegs(pbLo, [i]);
    if (!segs.length) return null;
    const best = segs.reduce((a, b) => (Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1]) > Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]) ? b : a));
    return [[best[0][0], best[0][1]], [best[1][0], best[1][1]]];
  };
  const spec = buildEnvelope(site, {}, rf, regime);
  const mk = (ic: InputCase, ring: Ring, pb: PlotBoundOk) =>
    envelopeSectioner({
      ring,
      // Setbacks, like roads, are indexed on the DRAWN ring. Offsetting can
      // remove collinear/short edges or rotate the output's starting vertex.
      // Trace every reference once at this boundary; never simplify user input.
      spec: { ...spec, edgeSetbacks: spec.edgeSetbacks.flatMap((s) => s.inputCase === ic.id
        ? (pb.edgeParts[s.edgeIndex] ?? []).map((part) => ({ ...s, edgeIndex: part.edge })) : []) },
      inputCase: ic.id,
      // Edge indices into the bound's ring, traced from the road's drawn edges (a gone edge contributes none).
      roads: site.roads.map((r) => ({ id: r.id, edgeIndices: r.plotEdgeIndices.flatMap((i) => (pb.edgeParts[i] ?? []).map((x) => x.edge)), width_m: roadWidthAt(r, NOM, {}), crownAboveSiteGrade_m: crownAt(site, r.id, NOM, rf) })),
      siteGradeAboveMSL_m: site.datums.siteGradeAboveMSL.value,
      planeDatum: "stricter",
    });
  const lo = mk(MINUS, contracted, pbLo), hi = mk(PLUS, expanded, pbHi);
  const memo = new Map<number, Ring[]>();
  const section = (z: number): Ring[] => {
    const k = Math.round(z * 1000);
    const hit = memo.get(k);
    if (hit) return hit;
    const a = lo.at(z), b = hi.at(z);
    if (!a.ok) throw new Error(a.error.message);
    if (!b.ok) throw new Error(b.error.message);
    const out = a.pieces.length && b.pieces.length ? intersection(a.pieces, b.pieces, frameFor(contracted)) : [];
    memo.set(k, out);
    return out;
  };
  const R21 = rf.rules.find((r) => r.id === "R21"), R22 = rf.rules.find((r) => r.id === "R22");
  const limits: ParkingLimits = {
    limitsRef: "rules.json R21,R22",
    stallW: num(R21, "stallW"), stallL90: num(R21, "stallL90"), stallL30plus: num(R21, "stallL30plus"), stallLparallel: num(R21, "stallLparallel"),
    aisleOver60: num(R21, "aisleOver60"), aisle30to60: num(R21, "aisle30to60"), aisleUnder30: num(R21, "aisleUnder30"),
    drivewayTwoWay: num(R21, "drivewayTwoWay"), drivewayOneWay: num(R21, "drivewayOneWay"),
    maxRampSlope: num(R22, "maxRampSlope"), maxRunRise: num(R22, "maxRunRise"), landingLength: num(R22, "landingLength"),
    curvedMinRadius: num(R22, "curvedMinRadius"), curvedMaxSlope: num(R22, "curvedMaxSlope"), minClearHeight: num(R22, "minClearHeight"),
  };
  return { site, rf, regime, expired: () => false, ...(selection ? { selection } : {}), contracted, expanded, contractedEdge, section, complete: lo.complete && hi.complete, unplaced: [...lo.unplaced, ...hi.unplaced].map((u) => `${u.key}: ${u.reason}`), limits };
}

/* ------------------------------------------------------------------ entrance and ramps */

export interface Access {
  roadId: string;
  /** Entrance centre on the (nominal) road frontage. */
  entrance: XY;
  /** Continuous straight road-facing frontage used for the entrance. It may span
   * collinear adjacent plot edges; edge identity remains in site.roads. */
  frontage: [XY, XY];
  /** Unit vector pointing into the plot. */
  inward: XY;
  /** Direction of the ramps: from the ramp top toward the middle of the buildable area. */
  rampDir: XY;
  /** Where the first ramp starts: on the setback line. */
  rampTop: XY;
  ramp1: { ring: Ring; foot: XY };
  ramp2: { ring: Ring; foot: XY };
  /** Ground-level corridor kept free of plates (the uncovered part of ramp 1). */
  corridor: Ring;
  /** Driveway across the setback strip, from the street to the ramp. */
  driveway: Ring;
  rampWidth_m: number;
  /** Clear distance from the entrance centre to the nearest junction / bridge-ramp point, less its tolerance and the minimum. */
  clearance_m: number;
  /** Optional B1 landing separating consecutive ramp runs. */
  landing?: Ring;
}

const RAMP_W = 6.2;

export function planAccess(ctx: SiteContext, retry?: { roadId: string; edge: number; t?: number }): Access {
  const { site, rf } = ctx;
  const nominal = plotAt(site, NOM);
  if (!nominal.ok) throw new Error(nominal.reason);
  const nomRing = nominal.ring.map(([x, y]) => [x, y] as XY);
  // Side street: the narrowest public road that abuts the plot and is at least a driveway wide.
  const R23 = rf.rules.find((r) => r.id === "R23");
  const fromJ = num(R23, "fromJunction"), fromB = num(R23, "fromBridgeRamp");
  const cand = site.roads
    .filter((r) => r.publicStatus === "public" && r.plotEdgeIndices.length > 0 && (r.width.value ?? 0) >= ctx.limits.drivewayTwoWay)
    .sort((a, b) => (a.width.value ?? 0) - (b.width.value ?? 0));
  const road = retry ? cand.find((r) => r.id === retry.roadId) : cand[0];
  if (!road) throw new Error("No public road frontage wide enough for a vehicle entrance");
  const edgeLen = (i: number) => { const a = nomRing[i]!, b = nomRing[(i + 1) % nomRing.length]!; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  const edgeDir = (i: number) => { const a = nomRing[i]!, b = nomRing[(i + 1) % nomRing.length]!; return norm([b[0] - a[0], b[1] - a[1]]); };
  const usable = new Set(road.plotEdgeIndices.filter((i) => i >= 0 && i < nomRing.length));
  // A surveyed plot may carry extra corners along one straight kerb. Entrance placement
  // uses the continuous collinear chain, while the input ring and edge ids stay untouched.
  const chains: number[][] = [];
  const starts = [...usable].filter((i) => {
    const prev = (i + nomRing.length - 1) % nomRing.length;
    if (!usable.has(prev)) return true;
    const u = edgeDir(prev), v = edgeDir(i);
    return Math.abs(u[0] * v[1] - u[1] * v[0]) > 1e-3 || u[0] * v[0] + u[1] * v[1] < 0;
  });
  for (const i of starts.length ? starts : [...usable].slice(0, 1)) {
    const chain = [i];
    for (;;) {
      const last = chain[chain.length - 1]!, next = (last + 1) % nomRing.length;
      if (!usable.has(next)) break;
      const u = edgeDir(last), v = edgeDir(next);
      if (Math.abs(u[0] * v[1] - u[1] * v[0]) > 1e-3 || u[0] * v[0] + u[1] * v[1] < 0) break;
      chain.push(next);
    }
    chains.push(chain);
  }
  const chainLen = (c: number[]) => c.reduce((sum, i) => sum + edgeLen(i), 0);
  // Preserve the established single-edge placement whenever that edge is wide enough;
  // collinear chains are a fallback for frontage subdivided into short survey edges.
  const directEdge = [...usable].filter((i) => (!retry || retry.edge === i) && ctx.contractedEdge(i)).sort((a, b) => edgeLen(b) - edgeLen(a))[0];
  const chain = directEdge !== undefined && edgeLen(directEdge) >= RAMP_W
    ? [directEdge]
    : chains.filter((c) => (!retry || c.includes(retry.edge)) && c.some((i) => ctx.contractedEdge(i))).sort((a, b) => chainLen(b) - chainLen(a))[0];
  if (!chain) throw new Error(`Road ${road.id}: its frontage edges have no counterpart at the contracted bound`);
  const ei = chain[0]!;
  const A = nomRing[ei]!, B = nomRing[(chain[chain.length - 1]! + 1) % nomRing.length]!;
  const frontageLength = chainLen(chain);
  if (frontageLength < RAMP_W) throw new Error(`Road ${road.id}: the road-facing frontage is shorter than a vehicle entrance`);
  const tf = site.trafficFeatures;
  const pts = tf && tf.state === "present"
    ? [...tf.junctionCurveStarts.map((p) => ({ at: p.at as XY, tol: p.tolerance.kind === "absolute" ? p.tolerance.value : 0, min: fromJ })),
       ...tf.bridgeRampFeet.map((p) => ({ at: p.at as XY, tol: p.tolerance.kind === "absolute" ? p.tolerance.value : 0, min: fromB }))]
    : [];
  let best = { t: 0.5, score: -Infinity };
  const margin = RAMP_W / (2 * frontageLength);
  for (let t = 0.08; t <= 0.92; t += 0.01) {
    if (t < margin || t > 1 - margin) continue;
    const c: XY = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
    const score = pts.length ? Math.min(...pts.map((p) => Math.hypot(c[0] - p.at[0], c[1] - p.at[1]) - p.tol - p.min)) : 1e6;
    // Prefer a clear spot, and among clear ones the middle third of the frontage.
    const adj = Math.min(score, 25) - Math.abs(t - (retry?.t ?? (retry ? 0.5 : 0.55))) * 10;
    if (adj > best.score) best = { t, score: adj };
  }
  const entrance: XY = [A[0] + (B[0] - A[0]) * best.t, A[1] + (B[1] - A[1]) * best.t];
  const clearance = pts.length ? Math.min(...pts.map((p) => Math.hypot(entrance[0] - p.at[0], entrance[1] - p.at[1]) - p.tol - p.min)) : Infinity;
  // Inward normal and the ramp top on the contracted setback line.
  const u = norm([B[0] - A[0], B[1] - A[1]]);
  const mid: XY = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
  const inside = (p: XY) => { let r = false; for (let i = 0, j = nomRing.length - 1; i < nomRing.length; j = i++) { const a = nomRing[i]!, b = nomRing[j]!; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) r = !r; } return r; };
  const n0: XY = [-u[1], u[0]];
  const inward: XY = inside([mid[0] + n0[0] * 0.01, mid[1] + n0[1] * 0.01]) ? n0 : [-n0[0], -n0[1]];
  const contractedParts = chain.map((i) => ctx.contractedEdge(i)).filter((x): x is [XY, XY] => x !== null);
  const ca = contractedParts[0]![0], cb = contractedParts[contractedParts.length - 1]![1];
  const cu = norm([cb[0] - ca[0], cb[1] - ca[1]]);
  const t = (entrance[0] - ca[0]) * cu[0] + (entrance[1] - ca[1]) * cu[1];
  const onC: XY = [ca[0] + cu[0] * t, ca[1] + cu[1] * t];
  const r9 = rf.rules.find((r) => r.id === "R9"), r10 = rf.rules.find((r) => r.id === "R10");
  let setback = ctx.regime === 'lowrise' ? num(r10, "aroundOver15m") : num(r10, "highRiseAllParts");
  if (ctx.regime === 'lowrise' && r9 && road.width.value !== null) {
    const W = road.width.value;
    const tolerance = road.width.tolerance.kind === "absolute" ? road.width.tolerance.value : W * road.width.tolerance.value;
    setback = Math.max(setback, ...[W - tolerance, W, W + tolerance].map((w) => roadSetbackFromRoadLine(r9, w) ?? Infinity));
  }
  // The envelope setback is measured inside the contracted plot; R22's entrance clearance is
  // measured from the entrance on the nominal boundary. Add only the missing part of that
  // clearance rather than charging the boundary tolerance against the ramp a second time.
  const rampFromEntrance = num(rf.rules.find((r) => r.id === "R22"), "rampFromEntrance");
  const nominalToContracted = Math.hypot(onC[0] - entrance[0], onC[1] - entrance[1]);
  setback = Math.max(setback, rampFromEntrance - nominalToContracted);
  let rampTop: XY = [onC[0] + inward[0] * (setback + 0.05), onC[1] + inward[1] * (setback + 0.05)];
  const L1 = Math.ceil(BASEMENT_F2F_M / RAMP_SLOPE), L2 = L1;
  const buildable = ctx.section(0).flatMap((r) => insetUniform(r, MARGIN_M));
  if (!buildable.length) throw new Error('the tolerance-and-setback buildable envelope is empty');
  const mid0 = centroidOf(buildable);
  const toMid = norm([mid0[0] - rampTop[0], mid0[1] - rampTop[1]]);
  // Blend toward the middle of the site but stay within ~50 degrees of the inward normal.
  const cosA = toMid[0] * inward[0] + toMid[1] * inward[1];
  const rampDir: XY = retry ? inward : cosA >= Math.cos((50 * Math.PI) / 180) ? toMid : norm([inward[0] * 0.64 + toMid[0] * 0.36, inward[1] * 0.64 + toMid[1] * 0.36]);
  let r1 = placeRamp(ctx.contracted, rampTop, rampDir, RAMP_W, L1);
  for (let k = 0; k < 3; k++) {
    const nearest = Math.min(...r1.ring.map((a, i) => pointSegDist(entrance, a, r1.ring[(i + 1) % r1.ring.length]!)));
    if (nearest >= rampFromEntrance) break;
    rampTop = [rampTop[0] + inward[0] * (rampFromEntrance - nearest + 0.05), rampTop[1] + inward[1] * (rampFromEntrance - nearest + 0.05)];
    r1 = placeRamp(ctx.contracted, rampTop, rampDir, RAMP_W, L1);
  }
  if (Math.min(...r1.ring.map((a, i) => pointSegDist(entrance, a, r1.ring[(i + 1) % r1.ring.length]!))) < rampFromEntrance)
    throw new Error(`Road ${road.id}: the ramp cannot keep the required entrance clearance`);
  const landingLength = Math.max(ctx.limits.landingLength, ctx.limits.drivewayTwoWay);
  const landing = retry ? placeRamp(ctx.contracted, r1.foot, rampDir, RAMP_W, landingLength) : null;
  if (landing && !landing.insidePlot) throw new Error(`Road ${road.id}: the ramp turning/landing area does not fit inside the contracted plot`);
  const r2 = placeRamp(ctx.contracted, landing?.foot ?? r1.foot, rampDir, RAMP_W, L2);
  const cor = placeRamp(ctx.contracted, rampTop, rampDir, RAMP_W + 1, L1);
  const drivewayLength = (rampTop[0] - onC[0]) * inward[0] + (rampTop[1] - onC[1]) * inward[1] + 4;
  const dw = placeRamp(ctx.contracted, [onC[0] - inward[0] * 4, onC[1] - inward[1] * 4], inward, RAMP_W + 1, drivewayLength);
  return { roadId: road.id, entrance, frontage: [A, B], inward, rampDir, rampTop, ramp1: { ring: r1.ring, foot: r1.foot }, ramp2: { ring: r2.ring, foot: r2.foot }, corridor: cor.ring, driveway: dw.ring, rampWidth_m: RAMP_W, clearance_m: clearance, ...(landing ? { landing: landing.ring } : {}) };
}

/* ------------------------------------------------------------------ shared assembly */

export interface Unit { area_m2: number; share: number }

export interface ConceptPlan {
  id: string;
  label: string;
  /** Ground-level plates: pieces allowed at each storey top, from the allowed region (inset + corridor removed). */
  levels: { use: PlateUse; f2f_m: number; pieces: Ring[] }[];
  roofCore: Ring | null;
  /** Share of a residential plate that is saleable unit area (cores, corridors, walls excluded). */
  saleableShare: number;
  unitMix: Unit[];
  /** Basement parking levels wanted (1 to 5); every lower ramp must fit inside the building body. */
  basementLevels: number;
  /** Keep the basement and fire-ring body to the tower footprint; access ramps remain open-cut approaches. */
  basementUnderFootprint?: boolean;
  notes: string[];
}

export interface Built {
  design: DesignInput;
  stalls: number;
  unitsCount: number;
  gfa: number;
  height_m: number;
  /** Stalls required under the selection the context was built for. */
  required: number;
  /** Floor area over all storeys and basements, as R12 measures it. */
  bcaAll_m2: number;
  needsFire: boolean;
  notes: string[];
}

/** How far from the ramp top the building may reach, m. */
export const REACH_M = 90;
/** A regular 16-gon of radius r round p (a disc for clipping). */
function reachAround(p: XY, r: number): Ring {
  return Array.from({ length: 16 }, (_, i) => { const a = (-2 * Math.PI * i) / 16; return [p[0] + r * Math.cos(a), p[1] + r * Math.sin(a)] as XY; });
}

/** Region the building may occupy at height z: inside the setback line by MARGIN_M, minus the ramp corridor. */
export function allowedAt(ctx: SiteContext, acc: Access | null, z: number, margin_m: number = MARGIN_M): Ring[] {
  const s = ctx.section(z);
  let inset = s.flatMap((r) => insetUniform(r, margin_m));
  if (!inset.length) return [];
  if (!acc) return inset;
  // Keep the building within reach of the ramp. On a large plot the body (plates + ramp corridor)
  // must stay one compact piece; it is never bridged across open land.
  const reach = reachAround(acc.rampTop, REACH_M);
  inset = intersection(inset, [reach], frameFor(ctx.contracted));
  if (!inset.length) return [];
  const d = differencePieces(inset, [acc.corridor]);
  return d.ok ? d.pieces : [];
}

const stamp = "2026-12-06T00:00:00.000Z";
type Pack = ReturnType<typeof packParking>;
const PACK_CACHE = new Map<string, Pack[]>();
const OUTLINE_CACHE = new Map<string, Ring | null>();

export function assemble(ctx: SiteContext, acc: Access, plan: ConceptPlan): Built {
  const { rf, limits } = ctx;
  const notes = [...plan.notes];
  // ---- plates
  const plates: FloorPlate[] = [];
  let z = 0, level = 0, gfa = 0;
  for (const lv of plan.levels) {
    lv.pieces.forEach((p, i) => {
      plates.push({ id: `L${level}${lv.pieces.length > 1 ? String.fromCharCode(97 + i) : ""}`, level, polygon: poly(p), bottom: { value_m: round(z), datum: "siteGrade" }, floorToFloor_m: lv.f2f_m, use: lv.use });
      gfa += netArea([p]);
    });
    z += lv.f2f_m;
    level++;
  }
  const roofDeck = z;
  if (plan.roofCore) {
    plates.push({ id: `R${level}`, level, polygon: poly(plan.roofCore), bottom: { value_m: round(roofDeck), datum: "siteGrade" }, floorToFloor_m: ROOF_STRUCTURE_M, use: "roof-structure" });
    gfa += netArea([plan.roofCore]);
  }
  const top = roofDeck + (plan.roofCore ? ROOF_STRUCTURE_M : 0);
  // ---- footprint, fire ring, basements
  const f = frameFor(ctx.contracted);
  const ground = union([...plates.filter((p) => p.use !== "roof-structure").map((p) => p.polygon.outer as Ring)], f);
  const basementCount = Math.max(1, Math.min(5, Math.floor(plan.basementLevels)));
  const rampLength = Math.ceil(BASEMENT_F2F_M / RAMP_SLOPE);
  let rampRuns = [acc.ramp1, acc.ramp2];
  for (let i = 3; i <= basementCount; i++) rampRuns.push(placeRamp(ctx.contracted, rampRuns[rampRuns.length - 1]!.foot, acc.rampDir, RAMP_W, rampLength));
  // Beyond the established two-level concepts, every lower ramp is part of the basement body.
  const bodyParts = [...ground, acc.corridor, ...(acc.landing ? [acc.landing] : []), ...(basementCount > 2 ? rampRuns.slice(1).map((r) => r.ring) : [])];
  const body = connectedBody(ctx, plan.basementUnderFootprint ? ground : bodyParts);
  const bodyOuter = outerRings(body);
  if (bodyOuter.length !== 1) throw new Error(`Building and ramp corridor form ${bodyOuter.length} pieces; expected one`);
  const bodyRing = tidy(bodyOuter[0]!);
  // High-rise (>= 23 m) or extra-large (>= 10,000 m2 over all floors incl. basements) buildings
  // need the fire road (R13/R14). Below both thresholds none is provided or needed.
  const R12 = rf.rules.find((r) => r.id === "R12");
  const bcaAll = gfa + 0; // basements added below once their outline is known
  // Without a fire road the basement may spread toward the setback line (BASEMENT_EDGE_M short of it).
  let outline = bodyRing;
  if (!plan.basementUnderFootprint && top < num(R12, "highRise_m")) {
    // Spread the basement toward the setback line, but only as far as extra-large (10,000 m²) allows:
    // try a few extensions round the building and its corridor, widest first.
    const base = [...ground, acc.corridor, ...(acc.landing ? [acc.landing] : [])];
    const r1 = (x: number) => Math.round(x * 10) / 10;
    for (const ext of [Infinity, 40, 25, 14, 7]) {
      const key = JSON.stringify([base.map((q) => q.map((p) => [r1(p[0]), r1(p[1])])), ext, ctx.regime, ctx.contracted]);
      let w = OUTLINE_CACHE.get(key);
      if (w === undefined) {
        // The 8 m design clearance is only meaningful on plots with room to spare. On a
        // low-rise envelope it would consume most of a small plot and is not a legal setback;
        // use the normal low-rise design margin there and let the rules evaluate the result.
        const roomy = ctx.section(0).flatMap((r) => insetUniform(r, ctx.regime === 'lowrise' ? MARGIN_LOW_M : BASEMENT_EDGE_M));
        const nearBody = Number.isFinite(ext) ? outsetUniform(outerRings(union(base, f))[0] ?? base[0]!, ext) : null;
        const wide = outerRings(connectedBody(ctx, [...base, ...(nearBody ? intersection(roomy, nearBody, f) : roomy)]));
        w = wide.length === 1 ? tidy(wide[0]!) : null;
        if (OUTLINE_CACHE.size >= 200) OUTLINE_CACHE.clear();
        OUTLINE_CACHE.set(key, w);
      }
      if (w && bcaAll + netArea([w]) * basementCount < num(R12, "extraLarge_m2")) { outline = w; break; }
    }
  }
  const needsFire = top >= num(R12, "highRise_m") || bcaAll + netArea([outline]) * basementCount >= num(R12, "extraLarge_m2");
  const ringOut = needsFire ? outsetUniform(bodyRing, num(rf.rules.find((r) => r.id === "R14"), "roadWidth")) : [];
  const fire = needsFire ? differencePieces(ringOut, body) : { ok: true as const, pieces: [] as Ring[] };
  if (!fire.ok) throw new Error(`Fire road: ${fire.error.message}`);
  const fireRoute = fire.pieces.map(poly);
  let accessInward = rampRuns.map(() => acc.rampDir);
  let levelLandings: (Ring | null)[] = rampRuns.map(() => null);
  if (plan.basementUnderFootprint) {
    // A compact switchback stack: parallel two-way ramp lanes reverse direction at 6 m landings.
    // Odd runs share one lane and even runs the other; runs two levels apart may overlap in plan
    // because they are vertically separated, while each level's landing stays clear of its openings.
    const u = acc.rampDir, v: XY = [-u[1], u[0]];
    const top: XY = [acc.ramp1.foot[0] - u[0] * rampLength, acc.ramp1.foot[1] - u[1] * rampLength];
    const pt = (x: number, y: number): XY => [top[0] + u[0] * x + v[0] * y, top[1] + u[1] * x + v[1] * y];
    const rect = (x0: number, x1: number, y0: number, y1: number): Ring => {
      const r: Ring = [pt(x0, y0), pt(x0, y1), pt(x1, y1), pt(x1, y0)];
      return signed(r) >= 0 ? r : [...r].reverse();
    };
    const make = (side: 1 | -1) => {
      const runs: { ring: Ring; foot: XY; inward: XY; insidePlot: boolean }[] = [];
      const landings: Ring[] = [];
      const turn = ctx.limits.landingLength;
      for (let i = 0; i < basementCount; i++) {
        const even = i % 2 === 0;
        const start = even ? 0 : rampLength;
        const end = even ? rampLength : 0;
        const lane = even ? 0 : side * RAMP_W;
        const ring = i === 0 ? acc.ramp1.ring : rect(Math.min(start, end), Math.max(start, end), lane - RAMP_W / 2, lane + RAMP_W / 2);
        const inward: XY = even ? u : [-u[0], -u[1]];
        runs.push({ ring, foot: pt(end, lane), inward, insidePlot: isInside([ring], [ctx.contracted]) });
        const xA = even ? end : -turn, xB = even ? end + turn : 0;
        const y0 = side === 1 ? -RAMP_W / 2 : -1.5 * RAMP_W, y1 = side === 1 ? 1.5 * RAMP_W : RAMP_W / 2;
        landings.push(rect(xA, xB, y0, y1));
      }
      return { runs, landings };
    };
    const plus = make(1), minus = make(-1);
    const maxX = rampLength + Math.ceil(basementCount / 2) * ctx.limits.landingLength + rampLength;
    const laneArea = (side: 1 | -1) => {
      const y0 = side === 1 ? RAMP_W / 2 : -1.5 * RAMP_W, y1 = side === 1 ? 1.5 * RAMP_W : -RAMP_W / 2;
      return netArea(intersection([rect(0, maxX, y0, y1)], [outline], f));
    };
    const chosen = laneArea(1) >= laneArea(-1) ? plus : minus;
    rampRuns = chosen.runs;
    accessInward = chosen.runs.map((r) => r.inward);
    levelLandings = chosen.landings;
  }
  const mkBasement = (n: number): Basement => ({
    id: `B${n}`, level: -n, polygon: poly(outline), floor: { value_m: -BASEMENT_F2F_M * n, datum: "siteGrade" },
    clearHeight_m: BASEMENT_F2F_M - BASEMENT_STRUCTURE_M, use: "parking",
  });
  if (!plan.basementUnderFootprint) for (let i = 1; i < basementCount; i++) {
    if (!isInside([rampRuns[i]!.ring], [outline])) throw new Error(`Ramp ${i + 1} does not fit inside the basement outline`);
  }
  const basements = Array.from({ length: basementCount }, (_, i) => mkBasement(i + 1));
  // ---- parking: pack each level, merge, validate once on the merged layout
  const rampObs = (id: string, ring: Ring, levelRef: string): ParkingObstacle => ({ id, levelRef, polygon: poly(ring), kind: "other" });
  const ramps: ParkingRamp[] = rampRuns.slice(0, basementCount).map((run, i) => ({
    id: `RP${i + 1}`, fromLevelRef: i === 0 ? "street" : `B${i}`, toLevelRef: `B${i + 1}`,
    polygon: poly(run.ring), length_m: len(run.ring), rise_m: BASEMENT_F2F_M, width_m: acc.rampWidth_m,
  }));
  const levels = basements.map((b, i) => {
    let shape = b.polygon.outer as Ring;
    if (plan.basementUnderFootprint) {
      // The legal basement wall stays under the tower. The parking floor used for circulation
      // additionally includes the open-cut ramp/landing trench touching this level, so the
      // validator sees the real driving surface without counting trenches as basement floor area.
      const orient = (r: Ring): Ring => signed(r) >= 0 ? r : [...r].reverse();
      const parts = [shape, rampRuns[i]!.ring, ...(levelLandings[i] ? [levelLandings[i]!] : []), ...(rampRuns[i + 1] ? [rampRuns[i + 1]!.ring] : [])].map(orient);
      const mergedShape = union(parts, f);
      const outer = outerRings(mergedShape);
      if (outer.length === 1) shape = tidy(outer[0]!);
    }
    return { ref: b.id, polygon: { outer: shape }, clearHeight_m: b.clearHeight_m, floorZ_m: b.floor.value_m, atGrade: false };
  });
  const packKey = JSON.stringify([basementCount, outline, ramps, acc.landing, limits]);
  const cached = PACK_CACHE.get(packKey);
  const packs = cached ?? levels.map((level, i) => {
    const incoming = ramps[i]!;
    const outgoing = ramps[i + 1];
    const preAisles = [
      ...(acc.landing && i === 0 ? [{ id: 'B1-landing', levelRef: 'B1', polygon: poly(acc.landing), width_m: ctx.limits.drivewayTwoWay, oneWay: false }] : []),
      ...(levelLandings[i] ? [{ id: `${level.ref}-turn`, levelRef: level.ref, polygon: poly(levelLandings[i]!), width_m: ctx.limits.drivewayTwoWay, oneWay: false }] : []),
    ];
    return packParking({
      level, limits, contextLevels: levels,
      access: { point: rampRuns[i]!.foot, inward: accessInward[i] ?? acc.rampDir, width_m: acc.rampWidth_m },
      ramp: incoming,
      ...(i > 0 ? { assumeConnected: [incoming.id] } : {}),
      ...(outgoing ? { obstacles: [rampObs(`${outgoing.id}-plan`, rampRuns[i + 1]!.ring, level.ref)] } : { obstacles: [] }),
      ...(preAisles.length ? { preAisles } : {}),
      validatedAt: stamp,
    });
  });
  if (PACK_CACHE.size >= 120) PACK_CACHE.clear(); // bounded: a long-lived worker sees many edits
  if (!cached) PACK_CACHE.set(packKey, packs);
  const keep = (o: ParkingObstacle) => !o.id.startsWith("RP");
  const merged: ParkingLayout = {
    stalls: packs.flatMap((p) => p.layout.stalls),
    aisles: packs.flatMap((p) => p.layout.aisles),
    ramps,
    obstacles: packs.flatMap((p) => p.layout.obstacles.filter(keep)),
    validation: null,
  };
  const entrance = { id: "E1", roadId: acc.roadId, centre: [acc.entrance[0], acc.entrance[1]] as [number, number], width_m: acc.rampWidth_m, twoWay: true };
  // Approach polygon joins the entrance CROSS-SECTION to the ramp's TOP cross-section.
  // A normal-aligned rectangle can meet an angled ramp at only half its width.
  const side: XY = [-acc.inward[1] * acc.rampWidth_m / 2, acc.inward[0] * acc.rampWidth_m / 2];
  const street: Ring = [[acc.entrance[0] - side[0], acc.entrance[1] - side[1]],
    [acc.entrance[0] + side[0], acc.entrance[1] + side[1]], acc.ramp1.ring[1]!, acc.ramp1.ring[0]!];
  const parkingValidationInput = { layout: merged, levels, limits, entrances: [entrance],
    streetConnections: [{ rampId: ramps[0]!.id, entranceId: entrance.id, frontage: acc.frontage, corridor: poly(street), plot: ctx.site.plot }],
    validatedAt: stamp };
  merged.validation = validateParkingLayout(parkingValidationInput);
  notes.push(`Parking: ${packs.map((p, i) => `${p.stalls} stalls on B${i + 1}`).join(", ")}; merged layout validated by ${merged.validation.validator} ${merged.validation.validatorVersion} (${merged.validation.issues.length} issues).`);
  // ---- planting: contracted plot minus fire ring, body, driveway and open-cut ramps (nothing over a basement)
  const keepOut = [...ringOut, ...(needsFire ? body : [outline]), acc.driveway, ...rampRuns.slice(0, basementCount).map((r) => r.ring), ...levelLandings.filter((x): x is Ring => x !== null)];
  // Planted up to the expanded plot bound; every input case clips it to its own plot, so the
  // boundary uncertainty never leaves unplanted ground inside a case.
  const planted = differencePieces([ctx.expanded], keepOut);
  const permeableGround = planted.ok ? planted.pieces.filter((p) => netArea([p]) > 4).map(poly) : [];
  // ---- fire access bays on the fire road
  const fireRegion = fire.pieces;
  const coreC = centroidOf(plan.roofCore ? [plan.roofCore] : [outline]);
  const app = fitRect(fireRegion, { depth_m: num(rf.rules.find((r) => r.id === "R14"), "fireBayW"), minLength_m: num(rf.rules.find((r) => r.id === "R14"), "fireBayL"), maxLength_m: num(rf.rules.find((r) => r.id === "R14"), "fireBayL"), near: coreC });
  const R14 = rf.rules.find((r) => r.id === "R14");
  const amb = fitRect(fireRegion, { depth_m: num(R14, "ambulanceW"), minLength_m: num(R14, "ambulanceL"), maxLength_m: num(R14, "ambulanceL"), near: coreC });
  let fireAccess: DesignInput["fireAccess"] = null;
  if (!needsFire) notes.push(`Below the high-rise (${num(R12, "highRise_m")} m) and extra-large (${num(R12, "extraLarge_m2")} m²) thresholds: no fire road or bays are provided or needed (R13/R14).`);
  else if (app && amb) {
    const walk = Math.round(Math.hypot(amb.centre[0] - coreC[0], amb.centre[1] - coreC[1]) * 1.3 * 10) / 10;
    fireAccess = { applianceBays: [poly(app.ring)], ambulanceBay: { polygon: poly(amb.ring), clearHeight_m: 10, walkToFireLift_m: walk } };
    notes.push(`Ambulance bay: open air; walking distance to the fire lift ${walk} m is a design-declared estimate (1.3 × straight line to the core).`);
  } else notes.push("No fire-appliance or ambulance bay fitted on the fire road.");
  // ---- units
  const resPlates = plates.filter((p) => p.use === "residential");
  const resArea = resPlates.reduce((s, p) => s + netArea([p.polygon.outer as Ring]), 0);
  const saleable = resArea * plan.saleableShare;
  const avg = plan.unitMix.reduce((s, u) => s + u.area_m2 * u.share, 0);
  const count = Math.floor(saleable / avg);
  let left = count;
  const mix = plan.unitMix.map((u, i) => { const c = i === plan.unitMix.length - 1 ? left : Math.floor(count * u.share); left -= c; return { area_m2: u.area_m2, count: c }; });
  const design: DesignInput = {
    contractVersion: rf.contractVersion,
    id: plan.id,
    label: plan.label,
    plates,
    basements,
    parking: merged,
    fireRoute,
    permeableGround,
    units: { count, minUnitArea_m2: Math.min(...plan.unitMix.map((u) => u.area_m2)), mix },
    top: { value_m: round(top), datum: "siteGrade" },
    farBonusClaims: [],
    fireAccess,
    vehicleEntrances: [entrance],
  };
  const basementArea = basements.reduce((s, b) => s + netArea([b.polygon.outer as Ring]), 0);
  const required = parkingDemand(design, rf, ctx.selection);
  const packedStalls = packs.reduce((s, p) => s + p.stalls, 0);
  if (required === 0) {
    if (packedStalls === 0) {
      // A zero-requirement design must not borrow credibility from a broken or empty car park.
      // Leave the unneeded physical layout out instead of showing a ramp that does not connect.
      design.basements = [];
      design.parking = null;
      design.vehicleEntrances = [];
      // The omitted basement, ramp and driveway must not keep reducing open/permeable ground.
      // Replant everything except the actual above-ground footprint and any required fire ring.
      const withoutParking = differencePieces([ctx.expanded], [...ringOut, ...ground]);
      design.permeableGround = withoutParking.ok ? withoutParking.pieces.filter((p) => netArea([p]) > 4).map(poly) : [];
      notes.push('No parking is required for this massing, so no basement car park is modelled.');
    } else {
      merged.validation = validateParkingLayout({ ...parkingValidationInput, allowEmpty: true });
    }
  }
  return {
    design, stalls: packedStalls, required,
    unitsCount: count, gfa, height_m: top, notes, bcaAll_m2: gfa + basementArea, needsFire,
  };
}


/** Assemble a low-rise massing with no car park at all. This is only retainable when the
 * encoded parking demand is zero; callers must reject the result otherwise. */
export function assembleUnparked(ctx: SiteContext, plan: ConceptPlan): Built {
  const { rf } = ctx;
  const notes = [...plan.notes];
  const plates: FloorPlate[] = [];
  let z = 0, level = 0, gfa = 0;
  for (const lv of plan.levels) {
    lv.pieces.forEach((p, i) => {
      plates.push({ id: `L${level}${lv.pieces.length > 1 ? String.fromCharCode(97 + i) : ""}`, level, polygon: poly(p), bottom: { value_m: round(z), datum: "siteGrade" }, floorToFloor_m: lv.f2f_m, use: lv.use });
      gfa += netArea([p]);
    });
    z += lv.f2f_m;
    level++;
  }
  const roofDeck = z;
  if (plan.roofCore) {
    plates.push({ id: `R${level}`, level, polygon: poly(plan.roofCore), bottom: { value_m: round(roofDeck), datum: "siteGrade" }, floorToFloor_m: ROOF_STRUCTURE_M, use: "roof-structure" });
    gfa += netArea([plan.roofCore]);
  }
  const top = roofDeck + (plan.roofCore ? ROOF_STRUCTURE_M : 0);
  const f = frameFor(ctx.contracted);
  const ground = union(plates.filter((p) => p.use !== "roof-structure").map((p) => p.polygon.outer as Ring), f);
  const R12 = rf.rules.find((r) => r.id === "R12");
  const needsFire = top >= num(R12, "highRise_m") || gfa >= num(R12, "extraLarge_m2");
  const planted = differencePieces([ctx.expanded], ground);
  const resPlates = plates.filter((p) => p.use === "residential");
  const resArea = resPlates.reduce((s2, p) => s2 + netArea([p.polygon.outer as Ring]), 0);
  const saleable = resArea * plan.saleableShare;
  const avg = plan.unitMix.reduce((s2, u) => s2 + u.area_m2 * u.share, 0);
  const count = Math.floor(saleable / avg);
  let left = count;
  const mix = plan.unitMix.map((u, i) => { const c = i === plan.unitMix.length - 1 ? left : Math.floor(count * u.share); left -= c; return { area_m2: u.area_m2, count: c }; });
  const design: DesignInput = {
    contractVersion: rf.contractVersion,
    id: plan.id,
    label: plan.label,
    plates,
    basements: [],
    parking: null,
    fireRoute: [],
    permeableGround: planted.ok ? planted.pieces.filter((p) => netArea([p]) > 4).map(poly) : [],
    units: { count, minUnitArea_m2: Math.min(...plan.unitMix.map((u) => u.area_m2)), mix },
    top: { value_m: round(top), datum: "siteGrade" },
    farBonusClaims: [],
    vehicleEntrances: [],
  };
  const required = parkingDemand(design, rf, ctx.selection);
  if (required === 0) notes.push('No parking is required for this massing, so no basement car park or vehicle ramp is modelled.');
  return { design, stalls: 0, required, unitsCount: count, gfa, height_m: top, notes, bcaAll_m2: gfa, needsFire };
}

/** Drop repeated and collinear vertices from a ring this file constructed (same shape, cleaner ring). */
function tidy(r: Ring): Ring {
  let out = r.filter((p, i) => { const q = r[(i + r.length - 1) % r.length]!; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4; });
  for (let again = true; again;) {
    again = false;
    const n = out.length;
    const keep = out.filter((p, i) => {
      const a = out[(i + n - 1) % n]!, b = out[(i + 1) % n]!;
      const cr = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]);
      return Math.abs(cr) > 1e-6 * Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]));
    });
    if (keep.length !== n) { out = keep; again = true; }
  }
  return out;
}

/** Convex hull (monotone chain). */
function hull(pts: XY[]): Ring {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: XY[] = [], up: XY[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cross(up[up.length - 2]!, up[up.length - 1]!, q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}

/**
 * The basement / fire-ring body: the plates and ramp corridor, joined into ONE piece.
 * A design-construction step (the design owns this geometry; no plot is touched):
 *  - several pieces are bridged by the convex hull of their corners;
 *  - narrow notches (where the corridor meets a plate edge) are closed by a 2 m closing;
 *  - the result never leaves the setback region at ground level.
 */
function connectedBody(ctx: SiteContext, parts: Ring[]): Ring[] {
  const f = frameFor(ctx.contracted);
  const zone = ctx.section(0);
  let body = union(parts, f);
  if (outerRings(body).length > 1) body = union([...body, ...intersection([hull(outerRings(body).flat())], zone, f)], f);
  const closed = outsetUniform(body[0]!, 2).flatMap((r) => insetUniform(r, 2));
  body = union([...body, ...intersection(closed, zone, f)], f);
  return body;
}

const round = (x: number) => Math.round(x * 1000) / 1000;
const len = (r: Ring) => { const [a, b, c] = [r[0]!, r[1]!, r[2]!]; return Math.hypot(c[0] - b[0], c[1] - b[1]) + 0 * Math.hypot(b[0] - a[0], b[1] - a[1]); };

export { difference };
