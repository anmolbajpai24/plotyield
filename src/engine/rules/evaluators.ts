/**
 * Rule evaluators (owner: rules). Each returns one CaseResult per (interpretation key x input
 * case); status aggregation and source caps happen in status.ts (aggregateRule).
 * Phase 1 set: R4, R6, R7, R8, R12.
 */
import type { CaseResult, DesignInput, FloorPlate, InputCase, Polygon, RuleDef, RuleResult, RulesFile, SiteInput, Status } from "../../contracts/engine";
import { PARKING_UNVERIFIED_LABEL, STATUS_SEVERITY } from "../../contracts/engine";
import { countableStalls, parkingUnknownReason } from "../designs/parking";
import { roadSetbackFromRoadLine } from "./envelope";
import {
  bcaFloorArea,
  footprintRings,
  largestFloor,
  openSpace,
  parseKey,
  permeable,
  planGFA,
  plotAt,
  pointLineDist,
  pointSegDist,
  ring,
  ringSegDist,
  edge,
  roadSegs,
  roadGoneAt,
  plotEdgeLenAt,
  needsSinglePiece,
  type PlotBoundOk,
  roadWidthAt,
  crownAt,
  farLineOffset,
  areaOf,
  difference,
  frameFor,
  holesOf,
  inRing,
  intersection,
  offsetRound,
  union,
  type Ring,
} from "./model";

export interface EvalCtx {
  site: SiteInput;
  design: DesignInput;
  rule: RuleDef;
  rulesFile: RulesFile;
  keys: string[];
  cases: InputCase[];
}

export interface EvalOut {
  cases: CaseResult[];
  missingInputs: string[];
  /** Unverified inputs the result relies on: an all-Pass is capped to Conditional. */
  unverified?: string[];
  /** Extra inputs to disclose beside the result (their provenance can cap a Pass). */
  disclosed?: RuleResult["inputsDisclosed"];
  /**
   * The rule does not apply, and that is a plain design fact (no basement, one building, no
   * bonus claim): legal-source caps do not apply. Never set when applicability rests on a
   * legal threshold (e.g. the 23 m high-rise line); those stay capped by their source.
   */
  notApplicable?: boolean;
}

export type Evaluator = (ctx: EvalCtx) => EvalOut;

const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

function num(rule: RuleDef, name: string): number | null {
  const v = rule.params[name]?.value;
  return typeof v === "number" ? v : null;
}

/** Run fn for every key x case; a collapsed plot bound makes that case Unknown. */
// Rules that use only the plot AREA (the sum over pieces) can run at a bound made of several pieces.
const AREA_ONLY = new Set(["R4"]);
function grid(ctx: EvalCtx, fn: (key: string, ic: InputCase, plot: Ring, plotArea: number, pc: PlotBoundOk) => Omit<CaseResult, "interpretationKey" | "inputCase">): CaseResult[] {
  const out: CaseResult[] = [];
  for (const ic of ctx.cases) {
    const p = plotAt(ctx.site, ic);
    const split = p.ok && !AREA_ONLY.has(ctx.rule.id) ? needsSinglePiece(p) : null;
    for (const key of ctx.keys) {
      if (!p.ok) out.push({ interpretationKey: key, inputCase: ic.id, status: "Unknown", reason: p.reason });
      else if (split) out.push({ interpretationKey: key, inputCase: ic.id, status: "Unknown", reason: `Plot at ${ic.id}: ${split}` });
      else out.push({ interpretationKey: key, inputCase: ic.id, ...fn(key, ic, p.ring, p.area, p) });
    }
  }
  return out;
}

const bboxOf = (r: readonly (readonly [number, number])[]) => ({ x0: Math.min(...r.map((p) => p[0])), y0: Math.min(...r.map((p) => p[1])), x1: Math.max(...r.map((p) => p[0])), y1: Math.max(...r.map((p) => p[1])) });
/** Lower bound of the distance from a box to a segment (distance from the box to the segment's own box). */
const bboxGap = (b: { x0: number; y0: number; x1: number; y1: number }, p: readonly [number, number], q: readonly [number, number]): number => {
  const dx = Math.max(Math.min(p[0], q[0]) - b.x1, b.x0 - Math.max(p[0], q[0]), 0);
  const dy = Math.max(Math.min(p[1], q[1]) - b.y1, b.y0 - Math.max(p[1], q[1]), 0);
  return Math.hypot(dx, dy);
};
// Human-facing edge numbers are 1-based (the road editor's checkboxes); data indices stay 0-based.
const goneReason = (road: { id: string; plotEdgeIndices: number[] }, ic: InputCase) => `Road ${road.id} (edge ${road.plotEdgeIndices.map((i) => i + 1).join(", ")}): its frontage edges have no counterpart at the plot bound ${ic.id}; this road's edge checks are Unknown there`;

const unknownAll = (ctx: EvalCtx, reason: string): CaseResult[] =>
  ctx.cases.flatMap((ic) => ctx.keys.map((k) => ({ interpretationKey: k, inputCase: ic.id, status: "Unknown" as Status, reason })));

/* ------------------------------------------------------------------ R4 FAR */
const R4: Evaluator = (ctx) => {
  const max = num(ctx.rule, "maxFAR");
  if (max === null) return { cases: unknownAll(ctx, "FAR limit not established"), missingInputs: [] };
  return {
    missingInputs: [],
    cases: grid(ctx, (key, _ic, _plot, A) => {
      const gfa = planGFA(ctx.design, parseKey(key));
      const far = gfa / A;
      return {
        status: far <= max ? "Pass" : "Fail",
        measured: { value: r3(far), unit: "ratio" },
        limit: { value: max, unit: "ratio", comparator: "<=" },
        reason: `planGFA ${r2(gfa)} m² / plotArea ${r2(A)} m² = ${r3(far)} (limit ${max})`,
      };
    }),
  };
};

/* ------------------------------------------------------------------ R6 OSR */
const R6: Evaluator = (ctx) => {
  const min = num(ctx.rule, "minOSR");
  if (min === null) return { cases: unknownAll(ctx, "OSR limit not established"), missingInputs: [] };
  const foot = footprintRings(ctx.design);
  return {
    missingInputs: [],
    cases: grid(ctx, (key, _ic, plot) => {
      const gfa = planGFA(ctx.design, parseKey(key));
      const open = openSpace(plot, foot);
      if (gfa <= 0) return { status: "Unknown", reason: "Design has no planGFA; OSR undefined" };
      const osr = (100 * open) / gfa;
      return {
        status: osr >= min ? "Pass" : "Fail",
        measured: { value: r3(osr), unit: "percent" },
        limit: { value: min, unit: "percent", comparator: ">=" },
        reason: `planOpenSpace ${r2(open)} m² / planGFA ${r2(gfa)} m² = ${r3(osr)} % (minimum ${min} %)`,
      };
    }),
  };
};

/* -------------------------------------------------------------- R7 permeable */
const R7: Evaluator = (ctx) => {
  const share = num(ctx.rule, "minPermeableShare");
  const r6 = ctx.rulesFile.rules.find((r) => r.id === "R6");
  const minOSR = r6 ? num(r6, "minOSR") : null;
  if (share === null || minOSR === null) return { cases: unknownAll(ctx, "Permeable share or OSR minimum not established"), missingInputs: [] };
  if (ctx.design.permeableGround === null)
    return { cases: unknownAll(ctx, "Permeable ground not modelled"), missingInputs: ["design.permeableGround"] };
  const foot = footprintRings(ctx.design);
  // "Required" basis uses the largest planGFA over every GFA reading (stricter).
  const gfaMax = Math.max(
    ...["counted", "excluded"].flatMap((b) =>
      ["counted", "excluded"].flatMap((pk) =>
        ["counted", "excluded"].map((bs) => planGFA(ctx.design, { "I-gfa-balcony": b, "I-gfa-parking": pk, "I-gfa-basement": bs })),
      ),
    ),
  );
  return {
    missingInputs: [],
    cases: grid(ctx, (key, _ic, plot) => {
      const rd = parseKey(key);
      const perm = permeable(ctx.design, plot, foot, rd["I-permeable-over-basement"] === "yes", rd["I-permeable-fire-road"] === "yes")!;
      const open = openSpace(plot, foot);
      const basis = rd["I-permeable-basis"] ?? "provided";
      const base = basis === "required" ? (minOSR / 100) * gfaMax : open;
      const need = (share / 100) * base;
      return {
        status: perm >= need ? "Pass" : "Fail",
        measured: { value: r2(perm), unit: "m2" },
        limit: { value: r2(need), unit: "m2", comparator: ">=" },
        reason: `permeable ${r2(perm)} m² vs ${share} % of ${basis === "required" ? `required open space ${r2(base)} m² (${minOSR} % of max planGFA ${r2(gfaMax)})` : `open space provided ${r2(base)} m²`} = ${r2(need)} m²`,
      };
    }),
  };
};

/* ------------------------------------------------------------ R8 BCA open space */
const R8: Evaluator = (ctx) => {
  const sLand = num(ctx.rule, "minShareOfLand");
  const sFloor = num(ctx.rule, "minShareOfLargestFloor");
  if (sLand === null || sFloor === null) return { cases: unknownAll(ctx, "BCA open-space ratios not established"), missingInputs: [] };
  const foot = footprintRings(ctx.design);
  const big = largestFloor(ctx.design);
  return {
    missingInputs: [],
    cases: grid(ctx, (_key, _ic, plot, A) => {
      const open = openSpace(plot, foot);
      const byLand = (sLand / 100) * A;
      const byFloor = (sFloor / 100) * big;
      const need = Math.max(byLand, byFloor);
      const gov = byLand >= byFloor ? `${sLand} % of land ${r2(A)} m²` : `${sFloor} % of largest floor ${r2(big)} m²`;
      return {
        status: open >= need ? "Pass" : "Fail",
        measured: { value: r2(open), unit: "m2" },
        limit: { value: r2(need), unit: "m2", comparator: ">=" },
        reason: `bcaOpenSpace ${r2(open)} m² vs ${gov} = ${r2(need)} m² (both bases apply)`,
      };
    }),
  };
};

/* ---------------------------------------------------------- R12 classification */
export interface Classification {
  heightToRoofDeck_m: number;
  floorArea_m2: number;
  highRise: boolean;
  large: boolean;
  extraLarge: boolean;
}

/** Building classes, or a reason they cannot be established. */
export function classify(design: DesignInput, rule: RuleDef): Classification | { reason: string } {
  const occ = design.plates.filter((p) => p.use !== "roof-structure");
  if (occ.length === 0) return { reason: "Design has no occupied plates" };
  if (design.plates.some((p) => p.bottom.datum !== "siteGrade")) return { reason: "Plate levels must be given on the siteGrade datum; no datum conversion is assumed" };
  const top = occ.reduce((a, p) => (p.bottom.value_m + p.floorToFloor_m > a.bottom.value_m + a.floorToFloor_m ? p : a));
  const h = top.bottom.value_m + top.floorToFloor_m;
  const fa = bcaFloorArea(design);
  const n = (k: string) => num(rule, k);
  const [hr, l, lh, la, xl] = [n("highRise_m"), n("large_m2"), n("largeHeight_m"), n("largeAtHeight_m2"), n("extraLarge_m2")];
  if (hr === null || l === null || lh === null || la === null || xl === null) return { reason: "Classification thresholds not established" };
  return {
    heightToRoofDeck_m: h,
    floorArea_m2: fa,
    highRise: h >= hr,
    large: fa > l || (h >= lh && fa > la),
    extraLarge: fa >= xl,
  };
}

const R12: Evaluator = (ctx) => {
  const c = classify(ctx.design, ctx.rule);
  if ("reason" in c) return { cases: unknownAll(ctx, c.reason), missingInputs: [] };
  const label = [c.highRise ? "high-rise" : "not high-rise", c.extraLarge ? "extra-large" : c.large ? "large" : "not large"].join(", ");
  return {
    missingInputs: [],
    cases: ctx.cases.flatMap((ic) =>
      ctx.keys.map((k) => ({
        interpretationKey: k,
        inputCase: ic.id,
        status: "Pass" as Status,
        measured: { value: r2(c.heightToRoofDeck_m), unit: "m" as const },
        reason: `${label}: ${r2(c.heightToRoofDeck_m)} m to roof deck (siteGrade), BCA floor area ${r2(c.floorArea_m2)} m²`,
      })),
    ),
  };
};

export const EVALUATORS: Record<string, Evaluator> = { R4, R6, R7, R8, R12 };

/* ======================================================= setbacks and planes */

const ABUT = "ABUTMENT UNCERTAIN:";
const publicRoads = (s: SiteInput) => s.roads.filter((r) => r.publicStatus === "public" && r.plotEdgeIndices.length > 0);
const plateTop = (p: FloorPlate) => p.bottom.value_m + p.floorToFloor_m;

/** Storeys above ground (occupied plates). */
const storeys = (d: DesignInput) => new Set(d.plates.filter((p) => p.level >= 0 && p.use !== "roof-structure").map((p) => p.level)).size;

const R12def = (ctx: EvalCtx) => ctx.rulesFile.rules.find((r) => r.id === "R12")!;

/* ------------------------------------------------------------- R9 road line */
const R9: Evaluator = (ctx) => {
  const roads = publicRoads(ctx.site);
  if (roads.length === 0) return { cases: unknownAll(ctx, "No public road frontage"), missingInputs: ["site.roads"] };
  const cls = classify(ctx.design, R12def(ctx));
  if ("reason" in cls) return { cases: unknownAll(ctx, cls.reason), missingInputs: [] };
  const big = storeys(ctx.design) > 2 || cls.heightToRoofDeck_m > 8 || cls.large;
  const plates = ctx.design.plates.filter((p) => p.level >= 0).map((p) => ring(p.polygon));
  const u6 = num(ctx.rule, "under6_fromCentreline");
  return {
    missingInputs: [],
    cases: grid(ctx, (key, ic, _plot, _A, pc) => {
      const rd = parseKey(key);
      let worst: { margin: number; text: string; d: number; need: number } | null = null;
      for (const road of roads) {
        if (roadGoneAt(pc, road.plotEdgeIndices)) return { status: "Unknown", reason: goneReason(road, ic) };
        if (road.edgeProvenance.note?.startsWith(ABUT)) return { status: "Unknown", reason: `Road ${road.id}: ${road.edgeProvenance.note}` };
        const W = roadWidthAt(road, ic, rd);
        if (W === null) return { status: "Unknown", reason: `Road ${road.id}: width unknown` };
        const need = big ? roadSetbackFromRoadLine(ctx.rule, W) : W < 6 && u6 !== null ? Math.max(0, u6 - W / 2) : 0;
        if (need === null) return { status: "Unknown", reason: "Setback parameters not established" };
        const d = Math.min(...roadSegs(pc, road.plotEdgeIndices).flatMap((sg) => plates.map((pl) => ringSegDist(pl, ...sg))));
        const margin = d - need;
        if (!worst || margin < worst.margin) worst = { margin, d, need, text: `road ${road.id} (width ${r2(W)} m)` };
      }
      const w = worst!;
      return {
        status: w.margin >= 0 ? "Pass" : "Fail",
        measured: { value: r2(w.d), unit: "m" },
        limit: { value: r2(w.need), unit: "m", comparator: ">=" },
        reason: `Building ${r2(w.d)} m from ${w.text}; required ${r2(w.need)} m from the road line`,
      };
    }),
  };
};

/* --------------------------------------------------------- R10 boundaries */
const R10: Evaluator = (ctx) => {
  const cls = classify(ctx.design, R12def(ctx));
  if ("reason" in cls) return { cases: unknownAll(ctx, cls.reason), missingInputs: [] };
  const hr = num(ctx.rule, "highRiseAllParts"), lo = num(ctx.rule, "openingsLow"), hi = num(ctx.rule, "openingsHigh"), around = num(ctx.rule, "aroundOver15m");
  if (hr === null || lo === null || hi === null || around === null) return { cases: unknownAll(ctx, "Boundary distances not established"), missingInputs: [] };
  const roadEdges = new Set(ctx.site.roads.flatMap((r) => r.plotEdgeIndices));
  const strict = cls.highRise || cls.extraLarge;
  type Part = { id: string; ring: Ring; need: (roadEdge: boolean) => number; why: string };
  const parts: Part[] = strict
    ? [...ctx.design.plates.map((p) => ({ id: p.id, ring: ring(p.polygon) })), ...ctx.design.basements.map((b) => ({ id: b.id, ring: ring(b.polygon) }))].map((x) => ({
        ...x, need: () => hr, why: "high-rise/extra-large: every part incl. basements",
      }))
    : ctx.design.plates
        .filter((p) => p.level >= 0)
        .map((p) => {
          const open = p.level >= 2 || p.bottom.value_m > 9 ? hi : lo;
          const all = cls.heightToRoofDeck_m > 15 ? around : 0;
          return { id: p.id, ring: ring(p.polygon), need: (roadEdge: boolean) => (roadEdge ? all : Math.max(open, all)), why: "walls assumed to have openings" };
        });
  return {
    missingInputs: [],
    cases: grid(ctx, (_key, _ic, _plot, _A, pc) => {
      let w = { margin: Infinity, d: 0, need: 0, text: "" };
      // Every edge of the bound; an arc or join (no source edge) is treated as a private boundary (stricter).
      for (const part of parts) {
        const bb = bboxOf(part.ring);
        for (const [pi, piece] of pc.pieces.entries())
          for (let k = 0; k < piece.length; k++) {
            const src = pc.edgeSource[pi]![k] ?? null;
            const need = part.need(src !== null && roadEdges.has(src));
            if (need <= 0) continue;
            const [e0, e1] = edge(piece, k);
            // An edge whose box is already farther from the part than it can matter cannot be the worst: skip it.
            if (bboxGap(bb, e0, e1) - need >= w.margin) continue;
            const d = ringSegDist(part.ring, e0, e1);
            if (d - need < w.margin) w = { margin: d - need, d, need, text: `${part.id} to ${src === null ? "a corner of the bound" : `edge ${src + 1}`}` };
          }
      }
      if (w.margin === Infinity) return { status: "Pass", reason: "No boundary distance applies" };
      return {
        status: w.margin >= 0 ? "Pass" : "Fail",
        measured: { value: r2(w.d), unit: "m" },
        limit: { value: r2(w.need), unit: "m", comparator: ">=" },
        reason: `${w.text}: ${r2(w.d)} m, required ${r2(w.need)} m (${parts[0]?.why ?? ""})`,
      };
    }),
  };
};

/* ------------------------------------------------------- R11 height plane */
type Road = SiteInput["roads"][number];

/** Edges of two roads adjacent on the plot (share a vertex) -> corner (cl. 46). */
function adjacent(a: Road, b: Road, n: number): boolean {
  return a.plotEdgeIndices.some((i) => b.plotEdgeIndices.some((j) => Math.abs(i - j) === 1 || Math.abs(i - j) === n - 1));
}

/** Extent of the rings projected on the direction of the road's longest edge. */
function extentAlong(rings: readonly Ring[], pc: PlotBoundOk, road: Road): number {
  const segs = roadSegs(pc, road.plotEdgeIndices);
  const [p, q] = segs.reduce((a, b) => (Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1]) > Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]) ? b : a));
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const u = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
  const t = rings.flatMap((r) => r.map((v) => v[0] * u[0]! + v[1] * u[1]!));
  return Math.max(...t) - Math.min(...t);
}

const R11: Evaluator = (ctx) => {
  const ratio = num(ctx.rule, "ratio");
  const span = num(ctx.rule, "widerRoadMaxSpan_m");
  if (ratio === null) return { cases: unknownAll(ctx, "Height-plane ratio not established"), missingInputs: [] };
  // Roads whose public status is unknown are a case pair (roads.<id>.public): -1 = not public
  // (ignored); 0/+1 = public at its most restrictive plausible position (abutting the edge,
  // width 0 if unknown, crown at site grade if unknown). Pass needs both; result capped.
  const undecided = ctx.site.roads.filter((r) => r.publicStatus === "unknown" && r.plotEdgeIndices.length > 0);
  const known = publicRoads(ctx.site);
  if (known.length + undecided.length === 0) return { cases: unknownAll(ctx, "No public road frontage"), missingInputs: ["site.roads"] };
  const unverified = [
    ...undecided.map((r) => `site.roads.${r.id}.publicStatus (unverified; tested as public and as not public)`),
    ...undecided.filter((r) => !ctx.site.datums.roadCrownAboveSiteGrade[r.id] || ctx.site.datums.roadCrownAboveSiteGrade[r.id]!.value === null)
      .map((r) => `site.datums.roadCrownAboveSiteGrade.${r.id} (assumed: site grade +/- rules default)`),
    ...known.filter((r) => r.edgeProvenance.note?.startsWith(ABUT)).map((r) => `site.roads.${r.id} abutment (unverified; tested as abutting)`),
  ];
  const d = ctx.design;
  if (d.plates.some((p) => p.bottom.datum !== "siteGrade") || d.top.datum !== "siteGrade")
    return { cases: unknownAll(ctx, "Heights must be on the siteGrade datum; no datum conversion is assumed"), missingInputs: [] };
  const above = d.plates.filter((p) => p.level >= 0);
  if (above.length === 0) return { cases: unknownAll(ctx, "No plates"), missingInputs: [] };
  // Highest point (design.top) is applied over the plate with the highest top.
  const highest = above.reduce((a, p) => (plateTop(p) > plateTop(a) ? p : a));
  const pts = above.map((p) => ({ id: p.id, ring: ring(p.polygon), z: p === highest ? Math.max(plateTop(p), d.top.value_m) : plateTop(p) }));
  const foot = footprintRings(d);
  const n = ctx.site.plot.outer.length;

  return {
    missingInputs: [],
    unverified,
    cases: grid(ctx, (key, ic, _plot, _A, pc) => {
      const rd = parseKey(key);
      const isUndecided = (r: Road) => r.publicStatus === "unknown";
      const roads = [...known, ...undecided.filter((r) => (ic.perturbations[`roads.${r.id}.public`] ?? 0) >= 0)];
      if (roads.length === 0) return { status: "Unknown", reason: "No public road in this case" };
      const W = new Map<string, number>();
      for (const road of roads) {
        const w = roadWidthAt(road, ic, rd);
        if (w === null && !isUndecided(road)) return { status: "Unknown", reason: `Road ${road.id}: width unknown` };
        if (roadGoneAt(pc, road.plotEdgeIndices)) return { status: "Unknown", reason: goneReason(road, ic) };
        W.set(road.id, w ?? 0);
      }
      const distTo = (v: readonly [number, number], road: Road) => Math.min(...roadSegs(pc, road.plotEdgeIndices).map((sg) => pointSegDist(v, ...sg)));
      const lineTo = (v: readonly [number, number], road: Road) => Math.min(...roadSegs(pc, road.plotEdgeIndices).map((sg) => pointLineDist(v, ...sg)));
      const bldgDist = (road: Road) => Math.min(...roadSegs(pc, road.plotEdgeIndices).flatMap((sg) => pts.map((p) => ringSegDist(p.ring, ...sg))));

      // Governing road(s).
      const nearestBldg = roads.reduce((a, r) => (bldgDist(r) < bldgDist(a) ? r : a));
      let fixed: Road | null = (rd["I-height-plane-road"] ?? "nearest-to-building") === "nearest-to-building" ? nearestBldg : null;
      let relaxNote = "";
      if (rd["I-wider-road-relaxation"] === "applies" && roads.length >= 2 && span !== null) {
        const wide = roads.reduce((a, r) => (W.get(r.id)! > W.get(a.id)! ? r : a));
        for (const other of roads) {
          if (other === wide || W.get(other.id)! >= W.get(wide.id)!) continue;
          const corner = adjacent(wide, other, n);
          const ok = corner
            ? extentAlong(foot, pc, other) <= span // cl. 46: length along the narrower road
            : extentAlong(foot, pc, wide) <= span && // cl. 45: width along the wider road, roads <= 60 m apart
              Math.min(...roadSegs(pc, wide.plotEdgeIndices).flatMap(([a, b]) => roadSegs(pc, other.plotEdgeIndices).map(([c, e2]) => {
                return Math.min(pointSegDist(a, c, e2), pointSegDist(b, c, e2), pointSegDist(c, a, b), pointSegDist(e2, a, b));
              }))) <= span;
          if (ok) {
            fixed = wide;
            relaxNote = ` (MR55 cl. ${corner ? "46 corner" : "45 two roads"}: wider road ${wide.id} governs)`;
          }
        }
      }
      const fromRoad = (rd["I-height-plane-datum"] ?? "roadCrown") === "roadCrown";
      let w = { margin: Infinity, z: 0, lim: 0, text: "" };
      for (const p of pts)
        for (const v of p.ring) {
          const road = fixed ?? roads.reduce((a, r) => (distTo(v, r) < distTo(v, a) ? r : a));
          const c = crownAt(ctx.site, road.id, ic, ctx.rulesFile);
          if (fromRoad && c === null) return { status: "Unknown", reason: `Road ${road.id}: crown level relative to site grade unknown` };
          const zMeas = fromRoad ? p.z - c! : p.z;
          const lim = ratio * (lineTo(v, road) + farLineOffset(road, W.get(road.id)!));
          if (lim - zMeas < w.margin)
            w = { margin: lim - zMeas, z: zMeas, lim, text: `${p.id} corner (${r2(v[0])}, ${r2(v[1])}) vs ${road.id} (width ${r2(W.get(road.id)!)} m)` };
        }
      return {
        status: w.margin >= 0 ? "Pass" : "Fail",
        measured: { value: r2(w.z), unit: "m" },
        limit: { value: r2(w.lim), unit: "m", comparator: "<=" },
        reason: `${w.text}: height ${r2(w.z)} m above ${fromRoad ? "road crown" : "site grade"} vs ${ratio} × distance to the far side = ${r2(w.lim)} m${relaxNote}`,
      };
    }),
  };
};

Object.assign(EVALUATORS, { R9, R10, R11 });

/* ======================================================== high-rise and basements */

const EPS_M2 = 0.01;

/**
 * Not high-rise / extra-large. Shown as Pass (n/a) without source caps only when the R12
 * thresholds that decide it are confirmed; otherwise the caps of those thresholds apply.
 */
function notHighRise(ctx: EvalCtx): EvalOut {
  const r12 = R12def(ctx);
  const confirmed = ["highRise_m", "extraLarge_m2"].every((k) => r12.params[k]?.provenance.verification === "confirmed");
  const cases = ctx.cases.flatMap((ic) => ctx.keys.map((k) => ({ interpretationKey: k, inputCase: ic.id, status: "Pass" as Status, reason: `Not applicable: not high-rise (< ${num(r12, "highRise_m")} m) or extra-large (< ${num(r12, "extraLarge_m2")} m²) (R12)` })));
  return confirmed ? { cases, missingInputs: [], notApplicable: true } : { cases, missingInputs: [], unverified: ["R12 high-rise / extra-large thresholds (source not confirmed)"] };
}

/* --------------------------------------------------- R13 high-rise access */
const R13: Evaluator = (ctx) => {
  const cls = classify(ctx.design, R12def(ctx));
  if ("reason" in cls) return { cases: unknownAll(ctx, cls.reason), missingInputs: [] };
  if (!cls.highRise && !cls.extraLarge) return notHighRise(ctx);
  const [w10, w18, thr, front, strip] = ["minRoadWidth", "minRoadWidthOver30k", "threshold_m2", "minFrontage", "accessStripWidth"].map((k) => num(ctx.rule, k));
  if ([w10, w18, thr, front, strip].some((x) => x === null)) return { cases: unknownAll(ctx, "Access parameters not established"), missingInputs: [] };
  const need = cls.floorArea_m2 > thr! ? w18! : w10!;
  const roads = publicRoads(ctx.site);
  if (roads.length === 0) return { cases: unknownAll(ctx, "No public road frontage"), missingInputs: ["site.roads"] };
  const foot = footprintRings(ctx.design);
  const n = ctx.site.plot.outer.length;
  return {
    missingInputs: [],
    cases: grid(ctx, (key, ic, plot, _A, pc) => {
      const rd = parseKey(key);
      const fails: string[] = [];
      for (const road of roads) {
        if (roadGoneAt(pc, road.plotEdgeIndices)) return { status: "Unknown", reason: goneReason(road, ic) };
        if (road.edgeProvenance.note?.startsWith(ABUT)) return { status: "Unknown", reason: `Road ${road.id}: ${road.edgeProvenance.note}` };
        const W = roadWidthAt(road, ic, rd);
        const cm = road.continuity;
        if (W === null) return { status: "Unknown", reason: `Road ${road.id}: width unknown` };
        if (cm.value === null) { fails.push(`${road.id}: continuity not established`); continue; }
        const cont = cm.value + (ic.perturbations[`roads.${road.id}.continuity`] ?? 0) * (cm.tolerance.kind === "absolute" ? cm.tolerance.value : cm.value * cm.tolerance.value);
        // Longest run of consecutive frontage edges ("one side").
        const set = new Set(road.plotEdgeIndices);
        let best = 0;
        for (const s of road.plotEdgeIndices) {
          if (set.has((s - 1 + n) % n) && road.plotEdgeIndices.length < n) continue; // start of a run only
          let len = 0;
          for (let i = s; set.has(i % n) && len < 1e9; i++) {
            len += plotEdgeLenAt(pc, i % n);
            if (i - s >= n - 1) break;
          }
          best = Math.max(best, len);
        }
        // Access strip: some 12 m window of the frontage whose perpendicular strip up to the
        // building lies inside the plot and is not built over.
        let stripOk = false;
        for (const [a, b] of roadSegs(pc, road.plotEdgeIndices)) {
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (L < strip!) continue;
          const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L] as const;
          const inward = inRing([(a[0] + b[0]) / 2 - u[1] * 0.01, (a[1] + b[1]) / 2 + u[0] * 0.01], plot) ? ([-u[1], u[0]] as const) : ([u[1], -u[0]] as const);
          for (let t = 0; t + strip! <= L + 1e-9 && !stripOk; t += 0.5) {
            const p0 = [a[0] + u[0] * t, a[1] + u[1] * t] as const, p1 = [p0[0] + u[0] * strip!, p0[1] + u[1] * strip!] as const;
            const depth = foot.length ? Math.min(...foot.map((f) => ringSegDist(f, p0, p1))) : 0;
            if (depth <= 0) continue;
            const rect: Ring = [p0, p1, [p1[0] + inward[0] * depth, p1[1] + inward[1] * depth], [p0[0] + inward[0] * depth, p0[1] + inward[1] * depth]];
            const outside = areaOf(difference([rect], [plot], frameFor(plot)));
            if (outside <= EPS_M2) stripOk = true;
          }
        }
        const okRoad = W >= need && cont >= need && best >= front! && stripOk;
        if (okRoad)
          return {
            status: "Pass",
            measured: { value: r2(Math.min(W, cont)), unit: "m" },
            limit: { value: need, unit: "m", comparator: ">=" },
            reason: `${road.id}: right-of-way ${r2(W)} m, continuity ${r2(cont)} m (need ${need} m for ${r2(cls.floorArea_m2)} m²), frontage ${r2(best)} m, 12 m access strip clear`,
          };
        fails.push(`${road.id}: width ${r2(W)}, continuity ${r2(cont)} (need ${need}), frontage ${r2(best)} m (need ${front}), access strip ${stripOk ? "ok" : "not found"}`);
      }
      const unknown = fails.some((f) => f.includes("not established"));
      return { status: unknown ? "Unknown" : "Fail", reason: fails.join("; ") };
    }),
  };
};

/* ------------------------------------------------------ R14 fire road */
const R14: Evaluator = (ctx) => {
  const cls = classify(ctx.design, R12def(ctx));
  if ("reason" in cls) return { cases: unknownAll(ctx, cls.reason), missingInputs: [] };
  if (!cls.highRise && !cls.extraLarge) return notHighRise(ctx);
  const width = num(ctx.rule, "roadWidth");
  if (width === null) return { cases: unknownAll(ctx, "Fire-road width not established"), missingInputs: [] };
  if (ctx.design.fireRoute === null) return { cases: unknownAll(ctx, "Fire-access road not modelled"), missingInputs: ["design.fireRoute"] };
  const foot = footprintRings(ctx.design);
  const f0 = frameFor(foot[0] ?? ring(ctx.site.plot));
  const F = union(ctx.design.fireRoute.map(ring), f0);
  // Width >= 6 m everywhere: opening by half the width loses (almost) nothing.
  const opened = offsetRound(offsetRound(F, -width / 2 + 1e-3), width / 2 - 1e-3);
  const narrow = areaOf(difference(F, opened, f0));
  // Encloses the building: footprint lies within the holes of the fire-road region.
  const holes = holesOf(F);
  const notEnclosed = areaOf(difference(foot, holes.length ? union(holes, f0) : [], f0));
  const plates = ctx.design.plates.filter((p) => p.level >= 0).map((p) => ring(p.polygon));
  const covered = plates.length ? areaOf(intersection(F, union(plates, f0), f0)) : 0;
  const bases = ctx.design.basements.map((b) => ring(b.polygon));
  const overBasement = bases.length ? areaOf(intersection(F, union(bases, f0), f0)) : 0;
  // Narrowness tolerance: rounding at convex corners of a 6 m opening (< 2 m² per corner).
  const narrowTol = 2 * F.reduce((s, r) => s + r.length, 0);
  return {
    missingInputs: [],
    cases: grid(ctx, (key, _ic, plot) => {
      const rd = parseKey(key);
      const outside = areaOf(difference(F, [plot], frameFor(plot)));
      const probs: string[] = [];
      if (notEnclosed > EPS_M2) probs.push(`does not surround the building (${r2(notEnclosed)} m² of footprint outside the ring)`);
      if (narrow > narrowTol) probs.push(`narrower than ${width} m in places (${r2(narrow)} m²)`);
      if (covered > EPS_M2) probs.push(`covered by the building over ${r2(covered)} m²`);
      if (outside > EPS_M2) probs.push(`${r2(outside)} m² outside the plot`);
      if (rd["I-basement-under-fire-route"] === "not-allowed" && overBasement > EPS_M2) probs.push(`over a basement for ${r2(overBasement)} m² (not allowed)`);
      if (probs.length) return { status: "Fail", reason: `Fire road ${probs.join("; ")}` };
      const bays = checkBays(ctx, plot);
      const road = `Fire road ≥ ${width} m, uncovered and all round`;
      if (bays.fail.length) return { status: "Fail", reason: `${road}; ${bays.fail.join("; ")}` };
      if (bays.unknown.length) return { status: "Unknown", reason: `${road}: complies. ${bays.unknown.join("; ")}` };
      const inlet = ctx.design.fireAccess?.fireBrigadeInlet ?? null;
      const bay = ctx.design.fireAccess?.applianceBays[0];
      const inletNote = inlet && bay ? ` Declared fire-brigade inlet at (${r2(inlet[0])}, ${r2(inlet[1])}), ${r2(pointPolyDist(inlet, bay))} m from the appliance bay.` : "";
      return { status: "Pass", reason: `${road}; ${bays.ok.join("; ")}.${inletNote}` };
    }),
    unverified: [ctx.design.fireAccess?.fireBrigadeInlet ? "MR33 cl. 29/1(1): appliance bay nearest the external fire-brigade inlet: the clause states no distance, so the declared inlet is disclosed, not checked" : "MR33 cl. 29/1(1): appliance bay nearest the external fire-brigade inlet (no inlet position declared; the clause states no distance)"],
  };
};

/** Short and long side of a rectangular polygon; null if it is not a rectangle. */
export function rectDims(pg: Polygon): [number, number] | null {
  let r = pg.outer;
  if (r.length === 5 && r[0]![0] === r[4]![0] && r[0]![1] === r[4]![1]) r = r.slice(0, 4);
  if (r.length !== 4) return null;
  const s = r.map((a, i) => { const b = r[(i + 1) % 4]!; return [b[0] - a[0], b[1] - a[1]] as const; });
  const L = s.map((v) => Math.hypot(v[0], v[1]));
  if (L.some((l) => l < 1e-6)) return null;
  for (let i = 0; i < 4; i++) {
    const u = s[i]!, v = s[(i + 1) % 4]!;
    if (Math.abs(u[0] * v[0] + u[1] * v[1]) > 1e-6 * L[i]! * L[(i + 1) % 4]!) return null;
  }
  return [Math.min(L[0]!, L[1]!), Math.max(L[0]!, L[1]!)];
}

/** MR33 cl. 29/1 appliance and ambulance bays (contract v2 DesignInput.fireAccess). */
function checkBays(ctx: EvalCtx, plot: Ring): { ok: string[]; fail: string[]; unknown: string[] } {
  const ok: string[] = [], fail: string[] = [], unknown: string[] = [];
  const fa = ctx.design.fireAccess;
  const [bw, bl, aw, al, ac, walk] = ["fireBayW", "fireBayL", "ambulanceW", "ambulanceL", "ambulanceClear", "ambulanceWalkMax"].map((k) => num(ctx.rule, k));
  if (!fa) return { ok, fail, unknown: ["Fire-appliance and ambulance bays (MR33 cl. 29/1) not modelled (design.fireAccess)"] };
  if ([bw, bl, aw, al, ac, walk].some((x) => x === null)) return { ok, fail, unknown: ["Bay parameters not established"] };
  const f = frameFor(plot);
  const outside = (pg: Polygon) => areaOf(difference([ring(pg)], [plot], f));
  const above = ctx.design.plates.filter((p) => p.level >= 1 || p.bottom.value_m > 0).map((p) => ring(p.polygon));
  const covered = (pg: Polygon) => (above.length ? areaOf(intersection([ring(pg)], union(above, f), f)) : 0);
  // Appliance bay: at least one open 3 x 10 m standing area, not under any structure.
  if (fa.applianceBays.length === 0) fail.push("no fire-appliance bay");
  else {
    const good = fa.applianceBays.filter((b) => {
      const d = rectDims(b);
      return d !== null && d[0] >= bw! - 1e-6 && d[1] >= bl! - 1e-6 && outside(b) <= EPS_M2 && covered(b) <= EPS_M2;
    });
    if (good.length) ok.push(`${good.length} appliance bay(s) ≥ ${bw} × ${bl} m, open, inside the plot`);
    else if (fa.applianceBays.some((b) => rectDims(b) === null)) unknown.push("appliance bay is not a rectangle; its usable 3 × 10 m area is not checked");
    else fail.push(`no appliance bay ≥ ${bw} × ${bl} m that is open and inside the plot`);
  }
  const amb = fa.ambulanceBay;
  if (!amb) fail.push("no ambulance bay");
  else {
    const d = rectDims(amb.polygon);
    const probs: string[] = [];
    if (d === null) unknown.push("ambulance bay is not a rectangle; not checked");
    else if (d[0] < aw! - 1e-6 || d[1] < al! - 1e-6) probs.push(`ambulance bay ${r2(d[0])} × ${r2(d[1])} m (need ${aw} × ${al} m)`);
    if (amb.clearHeight_m < ac!) probs.push(`ambulance bay clear height ${amb.clearHeight_m} m (need ${ac} m)`);
    if (outside(amb.polygon) > EPS_M2) probs.push("ambulance bay outside the plot");
    if (amb.walkToFireLift_m === null) unknown.push("walking distance from the ambulance bay to the fire lift not established");
    else if (amb.walkToFireLift_m > walk!) probs.push(`ambulance bay ${amb.walkToFireLift_m} m walk to the fire lift (max ${walk} m)`);
    if (probs.length) fail.push(...probs);
    else if (d !== null && amb.walkToFireLift_m !== null) ok.push(`ambulance bay ${r2(d[0])} × ${r2(d[1])} m, ${amb.clearHeight_m} m clear, ${amb.walkToFireLift_m} m to the fire lift (design-declared)`);
  }
  return { ok, fail, unknown };
}

/* ------------------------------------------------------ R17 basements */
const R17: Evaluator = (ctx) => {
  const bs = ctx.design.basements;
  if (bs.length === 0)
    return { cases: ctx.cases.flatMap((ic) => ctx.keys.map((k) => ({ interpretationKey: k, inputCase: ic.id, status: "Pass" as Status, reason: "Not applicable: no basement" }))), missingInputs: [], notApplicable: true };
  const cls = classify(ctx.design, R12def(ctx));
  if ("reason" in cls) return { cases: unknownAll(ctx, cls.reason), missingInputs: [] };
  const minD = num(ctx.rule, "minBoundaryDistance"), lv = num(ctx.rule, "deepTriggerLevels"), depthTrig = num(ctx.rule, "deepTrigger_m");
  if (bs.some((b) => b.floor.datum !== "siteGrade")) return { cases: unknownAll(ctx, "Basement levels must be on the siteGrade datum"), missingInputs: [] };
  const crowns = ctx.site.roads.map((r) => crownAt(ctx.site, r.id, { id: "max", perturbations: { "datums.roadCrown": 1 } }, ctx.rulesFile));
  return {
    missingInputs: [],
    cases: grid(ctx, (key, _ic, plot) => {
      const rd = parseKey(key);
      const probs: string[] = [];
      const unk: string[] = [];
      for (const b of bs) if (b.use === "mixed") unk.push(`${b.id}: 'mixed' use, habitation not excluded`);
      if (cls.highRise || cls.extraLarge) {
        if (minD === null) unk.push("boundary distance not established");
        else
          for (const b of bs) {
            const d = Math.min(...plot.map((_, e) => ringSegDist(ring(b.polygon), ...edge(plot, e))));
            if (d < minD) probs.push(`${b.id} ${r2(d)} m from the boundary (need ${minD} m)`);
          }
      }
      if (rd["I-basement-under-fire-route"] === "not-allowed") {
        if (ctx.design.fireRoute === null) unk.push("fire road not modelled");
        else {
          const f = frameFor(plot);
          const a = areaOf(intersection(union(bs.map((b) => ring(b.polygon)), f), union(ctx.design.fireRoute.map(ring), f), f));
          if (a > EPS_M2) probs.push(`basement under the fire road (${r2(a)} m²)`);
        }
      }
      const levels = new Set(bs.map((b) => b.level)).size;
      const deepest = Math.min(...bs.map((b) => b.floor.value_m));
      const crown = crowns.some((c) => c === null) || crowns.length === 0 ? null : Math.max(...(crowns as number[]));
      if (lv !== null && depthTrig !== null && (levels >= lv || crown === null || crown - deepest >= depthTrig))
        unk.push(`deep basement (${levels} levels, floor ${crown === null ? "?" : r2(crown - deepest)} m below road): MR33 cl. 8 lift and pressurised stair not modelled`);
      if (probs.length) return { status: "Fail", reason: probs.join("; ") };
      if (unk.length) return { status: "Unknown", reason: unk.join("; ") };
      return { status: "Pass", reason: `${bs.length} basement plate(s), ${levels} level(s): placement and use comply` };
    }),
  };
};

/* --------------------------------------------------------- overlays */
const R18: Evaluator = (ctx) => {
  const o = ctx.site.overlays.aviationHeightLimit;
  const all = (status: Status, reason: string, extra: Partial<CaseResult> = {}) =>
    ctx.cases.flatMap((ic) => ctx.keys.map((k) => ({ interpretationKey: k, inputCase: ic.id, status, reason, ...extra })));
  if (o.state === "unknown") return { cases: all("Unknown", "Aviation height overlay not checked"), missingInputs: ["site.overlays.aviationHeightLimit"] };
  if (o.state === "absent") return { cases: all("Pass", "No aviation height limit applies"), missingInputs: [], disclosed: [{ input: "site.overlays.aviationHeightLimit", value: null, unit: "m", tolerance: { kind: "absolute", value: 0, unit: "m", basis: "capture-method", note: "categorical overlay presence; no numeric tolerance" }, provenance: o.provenance }] };
  const lim = o.value;
  const g = ctx.site.datums.siteGradeAboveMSL;
  const permit = "Inside an air navigation safety zone: construction requires prior written permission from the aviation authority (Air Navigation Act B.E. 2497 s.59), so the result is Conditional even when the indicative height is not exceeded";
  if (!lim || lim.datum !== "MSL" || g.value === null || ctx.design.top.datum !== "siteGrade")
    return { cases: all("Conditional", `${permit}. The indicative height comparison is not checked because the limit or site grade above MSL is unknown; no datum offset is assumed`), missingInputs: ["site.datums.siteGradeAboveMSL"] };
  const tol = g.tolerance.kind === "absolute" ? g.tolerance.value : Math.abs(g.value) * g.tolerance.value;
  return {
    missingInputs: [],
    cases: ctx.cases.flatMap((ic) => {
      const top = ctx.design.top.value_m + g.value! + (ic.perturbations["datums.siteGrade"] ?? 0) * tol;
      return ctx.keys.map((k) => ({
        interpretationKey: k, inputCase: ic.id, status: "Conditional" as Status,
        measured: { value: r2(top), unit: "m" as const }, limit: { value: lim.value_m, unit: "m" as const, comparator: "<=" as const },
        reason: `${permit}. Indicative highest point ${r2(top)} m MSL vs Gazette-map height ${lim.value_m} m MSL`,
      }));
    }),
  };
};

const R19: Evaluator = (ctx) => {
  const o = ctx.site.overlays.specialControlArea;
  const all = (status: Status, reason: string) => ctx.cases.flatMap((ic) => ctx.keys.map((k) => ({ interpretationKey: k, inputCase: ic.id, status, reason })));
  if (o.state === "unknown") return { cases: all("Unknown", "Special control areas not checked"), missingInputs: ["site.overlays.specialControlArea"] };
  if (o.state === "absent") return { cases: all("Pass", "No special control area applies"), missingInputs: [], disclosed: [{ input: "site.overlays.specialControlArea", value: null, unit: "m", tolerance: { kind: "absolute", value: 0, unit: "m", basis: "capture-method", note: "categorical overlay presence; no numeric tolerance" }, provenance: o.provenance }] };
  const areas = o.value?.areas;
  if (areas && areas.length) {
    // v3: check every stated maximum height before showcase-area precedence, so overlapping
    // Gazette/BMA controls cannot hide a known height violation.
    const top = ctx.design.top.value_m;
    const over = areas.filter((a) => a.maxHeight && a.maxHeight.datum === "siteGrade" && top !== null && top > a.maxHeight.value_m);
    if (over.length) return { cases: all("Fail", `Height ${r2(top!)} m exceeds the limit of ${over.map((a) => `${a.id} (${a.maxHeight!.value_m} m)`).join(", ")}`), missingInputs: [] };

    // Gazette-encoded showcase areas. Phahonyothin's applicability/effect is not fully encoded:
    // it is never a Fail; Victory Monument is a facade design condition, not a use prohibition.
    const phahon = areas.filter((a) => a.id === "phahonyothin-mr3-2498-mr4-2503");
    if (phahon.length)
      return { cases: all("Unknown", `Inside ${phahon.map((a) => a.id).join(", ")}; MR No. 3 B.E. 2498 as amended by No. 4 B.E. 2503 is not fully encoded. If it applies to this building the outcome is Conditional, never Fail`), missingInputs: [] };
    const victory = areas.filter((a) => a.id === "victory-monument-mr-2563");
    if (victory.length) {
      const unchecked = areas.filter((a) => a.id !== "victory-monument-mr-2563" && !a.restrictsUse && !a.maxHeight);
      const overlap = unchecked.length ? `; overlapping control area(s) also apply and are not yet checked: ${unchecked.map((a) => `${a.id} (${a.name})`).join(", ")}` : "";
      return { cases: all("Conditional", `Inside the Victory Monument 300 m control area: exterior walls must be cream-toned, the roof dark-grey, and facade materials non-reflective/non-glossy (MR B.E. 2563 cl. 1)${overlap}`), missingInputs: [] };
    }

    // These encoded bylaws restrict the building's classified use; incidental floor uses
    // (for example retail space inside a condominium) do not reclassify the building here.
    const matching = areas.filter((a) => a.restrictsUse === ctx.site.buildingType);
    const unencoded = areas.filter((a) => !a.restrictsUse);
    if (!matching.length && !unencoded.length)
      return { cases: all("Pass", `Inside ${areas.length} special control area(s), but none restricts a ${ctx.site.buildingType}: ${areas.map((a) => a.id).join(", ")}`), missingInputs: [], disclosed: [{ input: "site.overlays.specialControlArea", value: null, unit: "m", tolerance: { kind: "absolute", value: 0, unit: "m", basis: "capture-method", note: "categorical overlay presence; no numeric tolerance" }, provenance: o.provenance }] };
    const unread = [...matching, ...unencoded];
    return { cases: all("Unknown", `Inside special control area(s) ${unread.map((a) => a.id).join(", ")}; their restrictions are not encoded for a ${ctx.site.buildingType}`), missingInputs: [] };
  }
  return { cases: all("Unknown", `Inside special control area ${o.value?.name ?? ""}: its restrictions are not encoded`), missingInputs: [] };
};

Object.assign(EVALUATORS, { R13, R14, R17, R18, R19 });

/** R26 is a composite of component rule results (no own legal value). */
export const R26_COMPONENTS = ["R9", "R10", "R11", "R14", "R17", "R18", "R19"] as const;

/* ======================================================== parking (v2 fields) */

const worstOf = (a: Status, b: Status): Status => (STATUS_SEVERITY.indexOf(a) <= STATUS_SEVERITY.indexOf(b) ? a : b);
const tolOf = (t: { kind: string; value: number }, ref: number) => (t.kind === "absolute" ? t.value : Math.abs(ref) * t.value);
export const PUBLIC_STATUS_UNKNOWN_PREFIX = "PUBLIC STATUS UNKNOWN:";

/* ------------------------------------------------------ R20 parking quantity */
const R20: Evaluator = (ctx) => {
  const per = num(ctx.rule, "perUnit"), thr = num(ctx.rule, "unitThreshold_m2"), per120 = num(ctx.rule, "largeBuildingAreaPerSpace");
  if (per === null || thr === null || per120 === null) return { cases: unknownAll(ctx, "Parking ratios not established"), missingInputs: [] };
  const cls = classify(ctx.design, R12def(ctx));
  if ("reason" in cls) return { cases: unknownAll(ctx, cls.reason), missingInputs: [] };
  const u = ctx.design.units;
  const mix = u.mix;
  const mixTotal = mix?.reduce((s, m) => s + m.count, 0) ?? null;
  if (mix && u.count !== null && mixTotal !== u.count) return { cases: unknownAll(ctx, `Unit mix sums to ${mixTotal} units but units.count is ${u.count}`), missingInputs: [] };
  const validatedCount = countableStalls(ctx.design.parking);
  const invalidLayout = ctx.design.parking?.validation &&
    (ctx.design.parking.validation.issues.length > 0 || Object.values(ctx.design.parking.validation.checks).some((ok) => ok !== true));
  // An explicitly invalid physical layout provides no validated stalls. That is a measured
  // zero for the quantity rule, not merely an unknown layout.
  const provided = validatedCount ?? (invalidLayout ? 0 : null);
  const missing: string[] = [];
  if (u.count === null && !mix) missing.push("design.units.count");
  if (provided === null) missing.push("design.parking");
  return {
    missingInputs: missing,
    cases: ctx.cases.flatMap((ic) =>
      ctx.keys.map((key): CaseResult => {
        const rd = parseKey(key);
        const base = { interpretationKey: key, inputCase: ic.id };
        // Per-unit requirement (bylaw cl. 83(3)/84(3)).
        let unitReq: number | null;
        let unitWhy: string;
        if (mix) {
          const n60 = mix.filter((m) => m.area_m2 >= thr).reduce((s, m) => s + m.count, 0);
          unitReq = rd["I-parking-unit-count"] === "all-units" ? (n60 > 0 ? mixTotal! * per : 0) : n60 * per;
          unitWhy = rd["I-parking-unit-count"] === "all-units" ? `${n60 > 0 ? mixTotal : 0} units (all, as some are ≥ ${thr} m²)` : `${n60} units ≥ ${thr} m²`;
        } else if (u.count === null) {
          unitReq = null;
          unitWhy = "unit count unknown";
        } else {
          // No mix: which units reach the threshold is unknown, so every unit counts (stricter).
          unitReq = u.count * per;
          unitWhy = u.minUnitArea_m2 !== null && u.minUnitArea_m2 >= thr ? `${u.count} units, all ≥ ${thr} m²` : `${u.count} units (no unit mix given: all counted)`;
        }
        // Large-building ratio (bylaw cl. 84(16)): 1 per 120 m2 of BCA floor area, rounded up.
        let areaReq = 0, areaWhy = "";
        if (cls.large || cls.extraLarge) {
          const fa = bcaFloorArea(ctx.design, rd["I-parking-floor-area"] === "excluded");
          areaReq = Math.ceil(fa / per120 - 1e-9);
          areaWhy = `; large building: ${r2(fa)} m² / ${per120} = ${areaReq}`;
        }
        if (unitReq === null) return { ...base, status: "Unknown", reason: `Required spaces unknown: ${unitWhy}` };
        const req = Math.max(unitReq, areaReq);
        const need = `required ${req} (${unitWhy} → ${unitReq}${areaWhy})`;
        if (req === 0)
          return {
            ...base,
            status: provided !== null && provided > 0 ? "Pass" : "Conditional",
            measured: { value: provided ?? 0, unit: "count" },
            limit: { value: 0, unit: "count", comparator: ">=" },
            reason: provided !== null && provided > 0 ? `No parking required; ${provided} validated stalls provided: ${need}` : `No parking required, none provided: ${need}. The rule does not require spaces here; because no physical car park is provided, this is not a parking-layout pass.`,
          };
        if (provided === null) return { ...base, status: "Unknown", reason: `${PARKING_UNVERIFIED_LABEL}. ${parkingUnknownReason(ctx.design.parking)}; ${need}` };
        return {
          ...base,
          status: provided >= req ? "Pass" : "Fail",
          measured: { value: provided, unit: "count" },
          limit: { value: req, unit: "count", comparator: ">=" },
          reason: `${provided} validated stalls, ${need}`,
        };
      }),
    ),
  };
};

/* ------------------------------------------------- R23 vehicle entrances */
const R23: Evaluator = (ctx) => {
  const [fj, fb, accMin, accTrig] = ["fromJunction", "fromBridgeRamp", "accessRoadMin", "accessRoadTrigger"].map((k) => num(ctx.rule, k));
  if ([fj, fb, accMin, accTrig].some((x) => x === null)) return { cases: unknownAll(ctx, "Entrance parameters not established"), missingInputs: [] };
  const ents = ctx.design.vehicleEntrances;
  if (!ents || ents.length === 0) return { cases: unknownAll(ctx, "Vehicle entrances not modelled"), missingInputs: ["design.vehicleEntrances"] };
  const tf = ctx.site.trafficFeatures;
  if (!tf || tf.state === "unknown")
    return { cases: unknownAll(ctx, "Junction and bridge-ramp positions near the plot not established"), missingInputs: ["site.trafficFeatures"] };
  const pts = tf.state === "absent" ? [] : [
    ...tf.junctionCurveStarts.map((p) => ({ ...p, min: fj!, what: "junction curve start" })),
    ...tf.bridgeRampFeet.map((p) => ({ ...p, min: fb!, what: "bridge-ramp foot" })),
  ];
  const stalls = countableStalls(ctx.design.parking);
  const plot0 = ring(ctx.site.plot);
  // Frontage check on the nominal plot (entrances are design coordinates, not perturbed).
  const placement: string[] = [];
  for (const e of ents) {
    const road = ctx.site.roads.find((r) => r.id === e.roadId);
    if (!road) placement.push(`${e.id}: road ${e.roadId} not on this site`);
    else if (road.plotEdgeIndices.length === 0) placement.push(`${e.id}: road ${road.id} does not abut the plot`);
    else if (Math.min(...road.plotEdgeIndices.map((i) => pointSegDist(e.centre, ...edge(plot0, i)))) > 0.5) placement.push(`${e.id}: centre is not on ${road.id}'s frontage`);
  }
  const disclosed: RuleResult["inputsDisclosed"] = pts.map((p) => ({ input: `site.trafficFeatures.${p.id}`, value: null, unit: "m", tolerance: p.tolerance, provenance: p.provenance }));
  return {
    missingInputs: [],
    disclosed,
    cases: grid(ctx, (key, ic) => {
      const rd = parseKey(key);
      if (placement.length) return { status: "Fail", reason: placement.join("; ") };
      let st: Status = "Pass";
      const why: string[] = [];
      let closest = Infinity;
      for (const e of ents) {
        for (const p of pts) {
          const d = Math.hypot(e.centre[0] - p.at[0], e.centre[1] - p.at[1]);
          const t = tolOf(p.tolerance, d);
          const uncertain = p.provenance.note?.startsWith(PUBLIC_STATUS_UNKNOWN_PREFIX) ?? false;
          closest = Math.min(closest, d - t - p.min);
          if (d - t >= p.min) continue;
          const sure = d + t < p.min;
          const s: Status = uncertain || !sure ? "Conditional" : "Fail";
          st = worstOf(st, s);
          why.push(`${e.id} ${r2(d)} ± ${r2(t)} m from ${p.what} ${p.id} (need ${p.min} m)${uncertain ? ", only if that junction is public" : ""}`);
        }
        // cl. 90: car parks with >= 15 spaces connect to a public way >= 6 m wide.
        if (stalls === null || stalls >= accTrig!) {
          const road = ctx.site.roads.find((r) => r.id === e.roadId)!;
          const W = roadWidthAt(road, ic, rd);
          if (road.publicStatus !== "public") {
            st = worstOf(st, "Unknown");
            why.push(`${e.id}: ${road.id} public status ${road.publicStatus}`);
          } else if (W === null) {
            st = worstOf(st, "Unknown");
            why.push(`${e.id}: ${road.id} width unknown`);
          } else if (W < accMin!) {
            st = worstOf(st, stalls === null ? "Unknown" : "Fail");
            why.push(`${e.id}: ${road.id} ${r2(W)} m wide (need ${accMin} m for ≥ ${accTrig} spaces${stalls === null ? "; stall count not established" : ""})`);
          }
        }
      }
      const head = `Straight-line distances (stricter than along the kerb)${pts.length ? "" : `; no junction or bridge ramp recorded (${tf.provenance.note ?? tf.provenance.source})`}`;
      if (st === "Pass")
        return {
          status: "Pass",
          ...(Number.isFinite(closest) ? { measured: { value: r2(closest), unit: "m" as const }, limit: { value: 0, unit: "m" as const, comparator: ">=" as const } } : {}),
          reason: `${ents.length} entrance(s) clear of junctions and bridge ramps. ${head}`,
        };
      return { status: st, reason: `${why.join("; ")}. ${head}` };
    }),
  };
};

Object.assign(EVALUATORS, { R20, R23 });

/* ------------------------------------- R21 / R22 physical layout (validator record) */
const allCases = (ctx: EvalCtx, status: Status, reason: string, extra: Partial<CaseResult> = {}): CaseResult[] =>
  ctx.cases.flatMap((ic) => ctx.keys.map((k) => ({ interpretationKey: k, inputCase: ic.id, status, reason, ...extra })));

/** Unknown unless a validated physical layout exists; returns the layout's check record. */
function layoutOrUnknown(ctx: EvalCtx): { out: EvalOut } | { checks: Record<string, boolean>; issues: string[]; ref: string } {
  const pk = ctx.design.parking;
  if (!pk) return { out: { cases: allCases(ctx, "Unknown", `${PARKING_UNVERIFIED_LABEL}. No physical parking layout modelled`), missingInputs: ["design.parking"] } };
  if (!pk.validation) return { out: { cases: allCases(ctx, "Unknown", `${PARKING_UNVERIFIED_LABEL}. Parking layout has not been validated`), missingInputs: ["design.parking.validation"] } };
  return { checks: pk.validation.checks as unknown as Record<string, boolean>, issues: pk.validation.issues, ref: `${pk.validation.validator} ${pk.validation.validatorVersion}, limits ${pk.validation.limitsRef}` };
}

const R21: Evaluator = (ctx) => {
  const lay = layoutOrUnknown(ctx);
  if ("out" in lay) return lay.out;
  const two = num(ctx.rule, "drivewayTwoWay"), one = num(ctx.rule, "drivewayOneWay");
  const keys = ["stallsInsideLevels", "stallsNonOverlapping", "stallsClearOfColumnsCoresObstacles", "stallDimensionsOk", "aisleWidthsOk", "everyStallReachesAisle", "circulationConnectedToStreet"];
  const failed = keys.filter((k) => lay.checks[k] !== true);
  const probs = failed.map((k) => `validator check ${k} failed`);
  for (const e of ctx.design.vehicleEntrances ?? []) {
    const need = e.twoWay ? two : one;
    if (need !== null && e.width_m < need) probs.push(`entrance ${e.id} ${e.width_m} m wide (need ${need} m ${e.twoWay ? "two-way" : "one-way"})`);
  }
  const n = ctx.design.parking!.stalls.length;
  if (probs.length) return { cases: allCases(ctx, "Fail", `${probs.join("; ")}${lay.issues.length ? `. Issues: ${lay.issues.join("; ")}` : ""}`), missingInputs: [] };
  return {
    missingInputs: [],
    unverified: ["turning areas at dead-end aisles (no dimension encoded; not checked)"],
    cases: allCases(ctx, "Pass", `${n} stalls: dimensions, aisles and connection to the street pass the physical validator (${lay.ref})`, { measured: { value: n, unit: "count" } }),
  };
};

/** Distance from a point to a polygon (0 inside). */
function pointPolyDist(p: readonly [number, number], pg: Polygon): number {
  const r = ring(pg);
  if (inRing(p as [number, number], r)) return 0;
  return Math.min(...r.map((a, i) => pointSegDist(p as [number, number], a, r[(i + 1) % r.length]!)));
}

const R22: Evaluator = (ctx) => {
  const lay = layoutOrUnknown(ctx);
  if ("out" in lay) return lay.out;
  const fromEnt = num(ctx.rule, "rampFromEntrance");
  const probs: string[] = [];
  for (const k of ["rampsOk", "clearHeightOk"]) if (lay.checks[k] !== true) probs.push(`validator check ${k} failed`);
  const pk = ctx.design.parking!;
  const ground = pk.ramps.filter((r) => r.fromLevelRef === "street" || r.toLevelRef === "street");
  const ents = ctx.design.vehicleEntrances;
  const unknown: string[] = [];
  if (ground.length && fromEnt !== null) {
    if (!ents || ents.length === 0) unknown.push("vehicle entrances not modelled, so the ramp-to-entrance distance is not checked");
    else
      for (const r of ground)
        for (const e of ents) {
          const d = pointPolyDist(e.centre, r.polygon);
          if (d < fromEnt) probs.push(`ramp ${r.id} starts ${r2(d)} m from entrance ${e.id} (need ${fromEnt} m)`);
        }
  }
  const peds = ctx.design.pedestrianEntrances;
  if (ground.length && fromEnt !== null && peds)
    for (const r of ground)
      for (const e of peds) {
        const d = pointPolyDist(e.centre, r.polygon);
        if (d < fromEnt) probs.push(`ramp ${r.id} starts ${r2(d)} m from building entrance ${e.id} (need ${fromEnt} m)`);
      }
  if (probs.length) return { cases: allCases(ctx, "Fail", probs.join("; ")), missingInputs: [] };
  if (unknown.length) return { cases: allCases(ctx, "Unknown", unknown.join("; ")), missingInputs: ["design.vehicleEntrances"] };
  return {
    missingInputs: [],
    unverified: ground.length && !peds ? ["building (pedestrian) entrances are not modelled: the 6 m ramp distance is checked to vehicle entrances only"] : [],
    cases: allCases(ctx, "Pass", `${pk.ramps.length} ramp(s): slope, runs and clear height pass the physical validator (${lay.ref}); ground ramps ≥ ${fromEnt} m from vehicle entrances. Parking floors are flat slabs in the model (≤ 5 % slope by construction).`),
  };
};

Object.assign(EVALUATORS, { R21, R22 });

/* ======================================================== zoning, access, process */

const zoneDisclosed = (s: SiteInput): RuleResult["inputsDisclosed"] => [
  { input: "site.zone", value: null, unit: "m", tolerance: s.plotTolerance, provenance: s.zone.provenance },
];

/* R1 use permitted: condominium is not a prohibited use in Y.10 (cl. 17). */
const R1: Evaluator = (ctx) => {
  if (ctx.site.zone.code !== ctx.rulesFile.zone) return { cases: allCases(ctx, "Unknown", `Site zone ${ctx.site.zone.code} is not ${ctx.rulesFile.zone}; its use list is not encoded`), missingInputs: [] };
  return { missingInputs: [], cases: allCases(ctx, "Pass", `${ctx.site.buildingType} (multi-family residential) is not among the uses prohibited in ${ctx.rulesFile.zone} (cl. 17 (1)–(29))`) };
};

/* R2 whole plot in Y.10. */
const R2: Evaluator = (ctx) => {
  const w = ctx.site.zone.wholePlotInZone;
  if (w === null) return { cases: allCases(ctx, "Unknown", "Whether the whole plot lies inside the zone has not been checked"), missingInputs: ["site.zone.wholePlotInZone"] };
  if (!w) return { cases: allCases(ctx, "Fail", `Part of the plot lies outside ${ctx.site.zone.code}: a split-zone plot cannot pass ${ctx.rulesFile.zone} rules`), missingInputs: [] };
  return {
    missingInputs: [],
    disclosed: zoneDisclosed(ctx.site),
    // The zone flag is one boolean; it is not shown to hold at the expanded plot bound.
    unverified: ["zone containment at the expanded plot bound (site.zone.wholePlotInZone is a single nominal check)"],
    cases: allCases(ctx, "Pass", `Whole plot inside ${ctx.site.zone.code} (${ctx.site.zone.provenance.source}${ctx.site.zone.provenance.note ? `: ${ctx.site.zone.provenance.note}` : ""})`),
  };
};

/* R3 access to a public road continuous to the network. */
const R3: Evaluator = (ctx) => {
  const abutting = ctx.site.roads.filter((r) => r.plotEdgeIndices.length > 0 && !(r.offsetFromPlotEdge && (r.offsetFromPlotEdge.value ?? 0) > 0));
  if (abutting.length === 0) return { cases: allCases(ctx, "Fail", "The plot abuts no road"), missingInputs: [] };
  return {
    missingInputs: [],
    cases: grid(ctx, (key, ic) => {
      const rd = parseKey(key);
      const why: string[] = [];
      let st: Status = "Fail";
      for (const r of abutting) {
        const W = roadWidthAt(r, ic, rd);
        if (r.publicStatus !== "public") { if (st === "Fail") st = "Unknown"; why.push(`${r.id}: public status ${r.publicStatus}`); continue; }
        if (r.edgeProvenance.note?.startsWith(ABUT)) { if (st === "Fail") st = "Unknown"; why.push(`${r.id}: ${r.edgeProvenance.note}`); continue; }
        if (r.continuity.value === null) { if (st === "Fail") st = "Unknown"; why.push(`${r.id}: continuity to the network not established`); continue; }
        if (W === null || W <= 0) { if (st === "Fail") st = "Unknown"; why.push(`${r.id}: width unknown`); continue; }
        return { status: "Pass", measured: { value: r2(W), unit: "m" }, reason: `Fronts public road ${r.name ?? r.id} (${r2(W)} m), continuous to ${r.continuity.reachesRoadName ?? "the network"}` };
      }
      return { status: st, reason: why.join("; ") || "No public road frontage" };
    }),
  };
};

/* R5 FAR bonus: none relied on unless documented; cl. 53 serves public buildings only. */
const R5: Evaluator = (ctx) => {
  const claims = ctx.design.farBonusClaims;
  if (claims.length === 0) return { cases: allCases(ctx, "Pass", "Not applicable: no FAR bonus relied on"), missingInputs: [], notApplicable: true };
  return {
    missingInputs: [],
    cases: ctx.cases.flatMap((ic) => ctx.keys.map((key): CaseResult => {
      const rd = parseKey(key);
      const base = { interpretationKey: key, inputCase: ic.id };
      const total = claims.reduce((s, c) => s + c.ratio, 0);
      if (rd["I-far-bonus"] !== "claimed") return { ...base, status: "Fail", reason: `Bonus of ${r3(total)} claimed, but this reading allows none (cl. 53 bonus is for public buildings; a ${ctx.site.buildingType} is not one)` };
      if (claims.some((c) => !c.evidence)) return { ...base, status: "Fail", reason: "Bonus claimed without evidence" };
      return { ...base, status: "Unknown", reason: `Bonus of ${r3(total)} claimed with evidence; qualifying measures are not assessed by the tool` };
    })),
  };
};

/* R16 separation between buildings on the same plot (MR55 cl. 48, low buildings only). */
const R16: Evaluator = (ctx) => {
  const foot = footprintRings(ctx.design);
  const holes = new Set(holesOf(foot).map((h) => JSON.stringify([...h].reverse())));
  const outers = foot.filter((r) => !holes.has(JSON.stringify(r)));
  if (outers.length <= 1) return { cases: allCases(ctx, "Pass", "Not applicable: one building on the plot"), missingInputs: [], notApplicable: true };
  const min = num(ctx.rule, "openingsBoth9to23");
  const hOf = (r: Ring) => Math.max(0, ...ctx.design.plates.filter((p) => p.use !== "roof-structure" && ring(p.polygon).some((q) => inRing(q, r) || ringSegDist(r, q, q) < 1e-6)).map(plateTop));
  const hs = outers.map(hOf);
  let gap = Infinity;
  for (let i = 0; i < outers.length; i++)
    for (let j = i + 1; j < outers.length; j++)
      for (let k = 0; k < outers[j]!.length; k++) gap = Math.min(gap, ringSegDist(outers[i]!, outers[j]![k]!, outers[j]![(k + 1) % outers[j]!.length]!));
  const desc = `${outers.length} buildings, heights ${hs.map(r2).join(", ")} m, closest ${r2(gap)} m apart`;
  if (hs.some((h) => h >= 23) || hs.some((h) => h < 9) || min === null)
    return { cases: allCases(ctx, "Unknown", `${desc}: separation for this height combination is not encoded (MR55 cl. 48 covers 9–23 m pairs; high-rise separation is not set there)`), missingInputs: [] };
  return {
    missingInputs: [],
    unverified: ["wall openings assumed on facing walls (strictest MR55 cl. 48 case)"],
    cases: allCases(ctx, gap >= min ? "Pass" : "Fail", `${desc} (need ${min} m with openings)`, { measured: { value: r2(gap), unit: "m" }, limit: { value: min, unit: "m", comparator: ">=" } }),
  };
};

/* R24 EIA: above the thresholds an approved EIA is required (external approval caps). */
const R24: Evaluator = (ctx) => {
  const u = num(ctx.rule, "unitThreshold"), a = num(ctx.rule, "areaThreshold");
  if (u === null || a === null) return { cases: allCases(ctx, "Unknown", "EIA thresholds not established"), missingInputs: [] };
  const fa = bcaFloorArea(ctx.design);
  const n = ctx.design.units.count;
  const over = fa >= a || (n !== null && n >= u);
  if (!over && n === null) return { cases: allCases(ctx, "Unknown", `Floor area ${r2(fa)} m² below ${a} m², unit count unknown`), missingInputs: ["design.units.count"] };
  return {
    missingInputs: [],
    cases: allCases(ctx, "Pass", over
      ? `EIA required (${n ?? "?"} units, ${r2(fa)} m²; thresholds ${u} units / ${a} m²): needs an approved EIA before the permit`
      : `Below EIA thresholds (${n} units, ${r2(fa)} m²)`),
  };
};

/* R25 building line facing the public way (bylaw cl. 53). */
const R25: Evaluator = (ctx) => {
  const share = num(ctx.rule, "minFacingShare"), maxD = num(ctx.rule, "maxDistanceToWay");
  if (share === null || maxD === null) return { cases: allCases(ctx, "Unknown", "Building-line parameters not established"), missingInputs: [] };
  const roads = publicRoads(ctx.site).filter((r) => !(r.offsetFromPlotEdge && (r.offsetFromPlotEdge.value ?? 0) > 0));
  if (roads.length === 0) return { cases: allCases(ctx, "Unknown", "No public road frontage: the cl. 52(6) front open-space alternative is not encoded"), missingInputs: [] };
  const foot = footprintRings(ctx.design);
  const holes = new Set(holesOf(foot).map((h) => JSON.stringify([...h].reverse())));
  const outers = foot.filter((r) => !holes.has(JSON.stringify(r)));
  if (outers.length === 0) return { cases: unknownAll(ctx, "Design has no above-ground plates"), missingInputs: [] };
  return {
    missingInputs: [],
    cases: grid(ctx, (_key, _ic, _plot, _A, pc) => {
      const fronts = roads.flatMap((r) => roadSegs(pc, r.plotEdgeIndices));
      const worst: string[] = [];
      for (const [bi, o] of outers.entries()) {
        let per = 0, facing = 0;
        const ccw = o.reduce((s, p, i) => { const q = o[(i + 1) % o.length]!; return s + p[0] * q[1] - q[0] * p[1]; }, 0) > 0;
        for (let i = 0; i < o.length; i++) {
          const a = o[i]!, b = o[(i + 1) % o.length]!;
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          per += L;
          if (L < 1e-9) continue;
          const nrm: [number, number] = ccw ? [(b[1] - a[1]) / L, -(b[0] - a[0]) / L] : [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
          const ok = fronts.some(([p, q]) => {
            if (Math.max(pointSegDist(a, p, q), pointSegDist(b, p, q)) > maxD) return false;
            const m: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            const ex = pointSegDist(m, p, q);
            return pointSegDist([m[0] + nrm[0] * 0.01, m[1] + nrm[1] * 0.01], p, q) < ex; // outward normal faces the road
          });
          if (ok) facing += L;
        }
        if (facing <= share * per) worst.push(`building ${bi + 1}: road-facing line ${r2(facing)} m of ${r2(per)} m perimeter (need > ${r2(share * per)} m within ${maxD} m)`);
      }
      if (worst.length) return { status: "Unknown", reason: `${worst.join("; ")}. The cl. 52(6) front open-space alternative is not encoded, so this is not a Fail` };
      return { status: "Pass", reason: `Every building has a road-facing line > 1/8 of its perimeter within ${maxD} m of the public way` };
    }),
  };
};

/* ------------------------------------------- R15 plan road-width conditions */
// Cl. 17 (Y.10) is confirmed to carry no road-width condition for multi-family residential.
// The plan's general provisions are NOT in the extract held (the generalClauses parameter is
// unverified), so the rule can never exceed Conditional: its stated reason is that gap.
const R15: Evaluator = (ctx) => ({
  missingInputs: [],
  cases: ctx.cases.flatMap((ic) =>
    ctx.keys.map((k) => ({
      interpretationKey: k,
      inputCase: ic.id,
      status: "Pass" as Status,
      reason: "Plan cl. 17 sets no road-width condition for this use in Y.10 (confirmed). The plan's general provisions are not reviewed.",
    })),
  ),
});

Object.assign(EVALUATORS, { R1, R2, R3, R5, R15, R16, R24, R25 });
