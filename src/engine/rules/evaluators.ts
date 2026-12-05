/**
 * Rule evaluators (owner: rules). Each returns one CaseResult per (interpretation key x input
 * case); status aggregation and source caps happen in status.ts (aggregateRule).
 * Phase 1 set: R4, R6, R7, R8, R12.
 */
import type { CaseResult, DesignInput, FloorPlate, InputCase, RuleDef, RuleResult, RulesFile, SiteInput, Status } from "../../contracts/engine";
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
  roadWidthAt,
  crownAt,
  farLineOffset,
  assumedCrownTol,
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
}

export type Evaluator = (ctx: EvalCtx) => EvalOut;

const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

function num(rule: RuleDef, name: string): number | null {
  const v = rule.params[name]?.value;
  return typeof v === "number" ? v : null;
}

/** Run fn for every key x case; a collapsed plot bound makes that case Unknown. */
function grid(ctx: EvalCtx, fn: (key: string, ic: InputCase, plot: Ring, plotArea: number) => Omit<CaseResult, "interpretationKey" | "inputCase">): CaseResult[] {
  const out: CaseResult[] = [];
  for (const ic of ctx.cases) {
    const p = plotAt(ctx.site, ic);
    for (const key of ctx.keys) {
      if (!p.ok) out.push({ interpretationKey: key, inputCase: ic.id, status: "Unknown", reason: p.reason });
      else out.push({ interpretationKey: key, inputCase: ic.id, ...fn(key, ic, p.ring, p.area) });
    }
  }
  return out;
}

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
      const perm = permeable(ctx.design, plot, foot, rd["I-permeable-over-basement"] === "yes")!;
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
    cases: grid(ctx, (key, ic, plot) => {
      const rd = parseKey(key);
      let worst: { margin: number; text: string; d: number; need: number } | null = null;
      for (const road of roads) {
        if (road.edgeProvenance.note?.startsWith(ABUT)) return { status: "Unknown", reason: `Road ${road.id}: ${road.edgeProvenance.note}` };
        const W = roadWidthAt(road, ic, rd);
        if (W === null) return { status: "Unknown", reason: `Road ${road.id}: width unknown` };
        const need = big ? roadSetbackFromRoadLine(ctx.rule, W) : W < 6 && u6 !== null ? Math.max(0, u6 - W / 2) : 0;
        if (need === null) return { status: "Unknown", reason: "Setback parameters not established" };
        const d = Math.min(...road.plotEdgeIndices.flatMap((e) => plates.map((pl) => ringSegDist(pl, ...edge(plot, e)))));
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
    cases: grid(ctx, (_key, _ic, plot) => {
      let w = { margin: Infinity, d: 0, need: 0, text: "" };
      for (const part of parts)
        for (let e = 0; e < plot.length; e++) {
          const need = part.need(roadEdges.has(e));
          if (need <= 0) continue;
          const d = ringSegDist(part.ring, ...edge(plot, e));
          if (d - need < w.margin) w = { margin: d - need, d, need, text: `${part.id} to edge ${e + 1}` };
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
function extentAlong(rings: readonly Ring[], plot: Ring, road: Road): number {
  const e = road.plotEdgeIndices.reduce((a, i) => {
    const [p, q] = edge(plot, i), [r, s] = edge(plot, a);
    return Math.hypot(q[0] - p[0], q[1] - p[1]) > Math.hypot(s[0] - r[0], s[1] - r[1]) ? i : a;
  });
  const [p, q] = edge(plot, e);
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
    cases: grid(ctx, (key, ic, plot) => {
      const rd = parseKey(key);
      const isUndecided = (r: Road) => r.publicStatus === "unknown";
      const roads = [...known, ...undecided.filter((r) => (ic.perturbations[`roads.${r.id}.public`] ?? 0) >= 0)];
      if (roads.length === 0) return { status: "Unknown", reason: "No public road in this case" };
      const W = new Map<string, number>();
      for (const road of roads) {
        const w = roadWidthAt(road, ic, rd);
        if (w === null && !isUndecided(road)) return { status: "Unknown", reason: `Road ${road.id}: width unknown` };
        W.set(road.id, w ?? 0);
      }
      const distTo = (v: readonly [number, number], road: Road) => Math.min(...road.plotEdgeIndices.map((e) => pointSegDist(v, ...edge(plot, e))));
      const lineTo = (v: readonly [number, number], road: Road) => Math.min(...road.plotEdgeIndices.map((e) => pointLineDist(v, ...edge(plot, e))));
      const bldgDist = (road: Road) => Math.min(...road.plotEdgeIndices.flatMap((e) => pts.map((p) => ringSegDist(p.ring, ...edge(plot, e)))));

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
            ? extentAlong(foot, plot, other) <= span // cl. 46: length along the narrower road
            : extentAlong(foot, plot, wide) <= span && // cl. 45: width along the wider road, roads <= 60 m apart
              Math.min(...wide.plotEdgeIndices.flatMap((i) => other.plotEdgeIndices.map((j) => {
                const [a, b] = edge(plot, i), [c, e2] = edge(plot, j);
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
          const c = crownAt(ctx.site, road.id, ic, assumedCrownTol(ctx.rulesFile));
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

/* --------------------------------------------------- R13 high-rise access */
const R13: Evaluator = (ctx) => {
  const cls = classify(ctx.design, R12def(ctx));
  if ("reason" in cls) return { cases: unknownAll(ctx, cls.reason), missingInputs: [] };
  if (!cls.highRise && !cls.extraLarge)
    return { cases: ctx.cases.flatMap((ic) => ctx.keys.map((k) => ({ interpretationKey: k, inputCase: ic.id, status: "Pass" as Status, reason: "Not applicable: not high-rise or extra-large (R12)" }))), missingInputs: [] };
  const [w10, w18, thr, front, strip] = ["minRoadWidth", "minRoadWidthOver30k", "threshold_m2", "minFrontage", "accessStripWidth"].map((k) => num(ctx.rule, k));
  if ([w10, w18, thr, front, strip].some((x) => x === null)) return { cases: unknownAll(ctx, "Access parameters not established"), missingInputs: [] };
  const need = cls.floorArea_m2 > thr! ? w18! : w10!;
  const roads = publicRoads(ctx.site);
  if (roads.length === 0) return { cases: unknownAll(ctx, "No public road frontage"), missingInputs: ["site.roads"] };
  const foot = footprintRings(ctx.design);
  const n = ctx.site.plot.outer.length;
  return {
    missingInputs: [],
    cases: grid(ctx, (key, ic, plot) => {
      const rd = parseKey(key);
      const fails: string[] = [];
      for (const road of roads) {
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
            const [a, b] = edge(plot, i % n);
            len += Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (i - s >= n - 1) break;
          }
          best = Math.max(best, len);
        }
        // Access strip: some 12 m window of the frontage whose perpendicular strip up to the
        // building lies inside the plot and is not built over.
        let stripOk = false;
        for (const e of road.plotEdgeIndices) {
          const [a, b] = edge(plot, e);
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
  if (!cls.highRise && !cls.extraLarge)
    return { cases: ctx.cases.flatMap((ic) => ctx.keys.map((k) => ({ interpretationKey: k, inputCase: ic.id, status: "Pass" as Status, reason: "Not applicable: not high-rise or extra-large (R12)" }))), missingInputs: [] };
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
      return { status: "Unknown", reason: `Fire road ≥ ${width} m, uncovered and all round: complies. Fire-appliance and ambulance bays (MR33 cl. 29/1) are not modelled in contract v1.` };
    }),
  };
};

/* ------------------------------------------------------ R17 basements */
const R17: Evaluator = (ctx) => {
  const bs = ctx.design.basements;
  if (bs.length === 0)
    return { cases: ctx.cases.flatMap((ic) => ctx.keys.map((k) => ({ interpretationKey: k, inputCase: ic.id, status: "Pass" as Status, reason: "No basement" }))), missingInputs: [] };
  const cls = classify(ctx.design, R12def(ctx));
  if ("reason" in cls) return { cases: unknownAll(ctx, cls.reason), missingInputs: [] };
  const minD = num(ctx.rule, "minBoundaryDistance"), lv = num(ctx.rule, "deepTriggerLevels"), depthTrig = num(ctx.rule, "deepTrigger_m");
  if (bs.some((b) => b.floor.datum !== "siteGrade")) return { cases: unknownAll(ctx, "Basement levels must be on the siteGrade datum"), missingInputs: [] };
  const crowns = ctx.site.roads.map((r) => crownAt(ctx.site, r.id, { id: "max", perturbations: { "datums.roadCrown": 1 } }));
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
  if (o.state === "absent") return { cases: all("Pass", "No aviation height limit applies"), missingInputs: [], disclosed: [{ input: "site.overlays.aviationHeightLimit", value: null, unit: "m", tolerance: { kind: "absolute", value: 0, unit: "m", basis: "user-declared" }, provenance: o.provenance }] };
  const lim = o.value;
  const g = ctx.site.datums.siteGradeAboveMSL;
  if (!lim || lim.datum !== "MSL" || g.value === null || ctx.design.top.datum !== "siteGrade")
    return { cases: all("Unknown", "Aviation limit or site grade above MSL unknown; no datum offset is assumed"), missingInputs: ["site.datums.siteGradeAboveMSL"] };
  const tol = g.tolerance.kind === "absolute" ? g.tolerance.value : Math.abs(g.value) * g.tolerance.value;
  return {
    missingInputs: [],
    cases: ctx.cases.flatMap((ic) => {
      const top = ctx.design.top.value_m + g.value! + (ic.perturbations["datums.siteGrade"] ?? 0) * tol;
      return ctx.keys.map((k) => ({
        interpretationKey: k, inputCase: ic.id, status: (top <= lim.value_m ? "Pass" : "Fail") as Status,
        measured: { value: r2(top), unit: "m" as const }, limit: { value: lim.value_m, unit: "m" as const, comparator: "<=" as const },
        reason: `Highest point ${r2(top)} m MSL vs aviation limit ${lim.value_m} m MSL`,
      }));
    }),
  };
};

const R19: Evaluator = (ctx) => {
  const o = ctx.site.overlays.specialControlArea;
  const all = (status: Status, reason: string) => ctx.cases.flatMap((ic) => ctx.keys.map((k) => ({ interpretationKey: k, inputCase: ic.id, status, reason })));
  if (o.state === "unknown") return { cases: all("Unknown", "Special control areas not checked"), missingInputs: ["site.overlays.specialControlArea"] };
  if (o.state === "absent") return { cases: all("Pass", "No special control area applies"), missingInputs: [], disclosed: [{ input: "site.overlays.specialControlArea", value: null, unit: "m", tolerance: { kind: "absolute", value: 0, unit: "m", basis: "user-declared" }, provenance: o.provenance }] };
  return { cases: all("Unknown", `Inside special control area ${o.value?.name ?? ""}: its restrictions are not encoded`), missingInputs: [] };
};

Object.assign(EVALUATORS, { R13, R14, R17, R18, R19 });

/** R26 is a composite of component rule results (no own legal value). */
export const R26_COMPONENTS = ["R9", "R10", "R11", "R14", "R17", "R18", "R19"] as const;
