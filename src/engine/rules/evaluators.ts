/**
 * Rule evaluators (owner: rules). Each returns one CaseResult per (interpretation key x input
 * case); status aggregation and source caps happen in status.ts (aggregateRule).
 * Phase 1 set: R4, R6, R7, R8, R12.
 */
import type { CaseResult, DesignInput, FloorPlate, InputCase, RuleDef, RulesFile, SiteInput, Status } from "../../contracts/engine";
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
  ring,
  ringSegDist,
  edge,
  roadWidthAt,
  crownAt,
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
const R11: Evaluator = (ctx) => {
  const ratio = num(ctx.rule, "ratio");
  if (ratio === null) return { cases: unknownAll(ctx, "Height-plane ratio not established"), missingInputs: [] };
  const roads = publicRoads(ctx.site);
  if (roads.length === 0) return { cases: unknownAll(ctx, "No public road frontage"), missingInputs: ["site.roads"] };
  const d = ctx.design;
  if (d.plates.some((p) => p.bottom.datum !== "siteGrade") || d.top.datum !== "siteGrade")
    return { cases: unknownAll(ctx, "Heights must be on the siteGrade datum; no datum conversion is assumed"), missingInputs: [] };
  const above = d.plates.filter((p) => p.level >= 0);
  if (above.length === 0) return { cases: unknownAll(ctx, "No plates"), missingInputs: [] };
  // Highest point (design.top) applied over the plate with the highest top.
  const highest = above.reduce((a, p) => (plateTop(p) > plateTop(a) ? p : a));
  const pts = above.map((p) => ({ id: p.id, ring: ring(p.polygon), z: p === highest ? Math.max(plateTop(p), d.top.value_m) : plateTop(p) }));
  return {
    missingInputs: [],
    cases: grid(ctx, (key, ic, plot) => {
      const rd = parseKey(key);
      // MR55 cl. 44: the public road nearest the building governs.
      let near: { road: (typeof roads)[number]; dist: number } | null = null;
      for (const road of roads) {
        if (road.edgeProvenance.note?.startsWith(ABUT)) return { status: "Unknown", reason: `Road ${road.id}: ${road.edgeProvenance.note}` };
        const dist = Math.min(...road.plotEdgeIndices.flatMap((e) => pts.map((p) => ringSegDist(p.ring, ...edge(plot, e)))));
        if (!near || dist < near.dist) near = { road, dist };
      }
      const road = near!.road;
      const W = roadWidthAt(road, ic, rd);
      if (W === null) return { status: "Unknown", reason: `Road ${road.id}: width unknown` };
      const fromRoad = (rd["I-height-plane-datum"] ?? "roadCrown") === "roadCrown";
      const c = crownAt(ctx.site, road.id, ic);
      if (fromRoad && c === null) return { status: "Unknown", reason: `Road ${road.id}: crown level relative to site grade unknown` };
      let w = { margin: Infinity, z: 0, lim: 0, text: "" };
      for (const p of pts) {
        const zMeas = fromRoad ? p.z - c! : p.z;
        for (const v of p.ring) {
          const dist = Math.min(...road.plotEdgeIndices.map((e) => pointLineDist(v, ...edge(plot, e)))) + W;
          const lim = ratio * dist;
          if (lim - zMeas < w.margin) w = { margin: lim - zMeas, z: zMeas, lim, text: `${p.id} corner (${r2(v[0])}, ${r2(v[1])})` };
        }
      }
      return {
        status: w.margin >= 0 ? "Pass" : "Fail",
        measured: { value: r2(w.z), unit: "m" },
        limit: { value: r2(w.lim), unit: "m", comparator: "<=" },
        reason: `${w.text}: height ${r2(w.z)} m above ${fromRoad ? "road crown" : "site grade"} vs ${ratio} × distance to far side of ${road.id} (width ${r2(W)} m) = ${r2(w.lim)} m`,
      };
    }),
  };
};

Object.assign(EVALUATORS, { R9, R10, R11 });
