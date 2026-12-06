/**
 * Engine entry point (owner: rules). Phase 0: contract types, rules data and status logic are
 * real; rule evaluators are skeletons that return Unknown with sources disclosed, so the UI can
 * wire the checklist now without any invented result.
 */
import type {
  DesignEvaluation,
  DesignInput,
  EngineApi,
  EnvelopeSpec,
  InterpretationSelection,
  LegalProvenance,
  RuleResult,
  RulesFile,
  SiteInput,
} from "../contracts/engine";
import { contractVersion, NOT_EVALUATED_FOR_TYPE_LABEL } from "../contracts/engine";
import type { BuildingType } from "../contracts/engine";
import rulesJson from "./rules/rules.json";
import { aggregateRule, interpretationKeys, overallStatus, standardInputCases, validateRulesFile } from "./rules/status";
import { EVALUATORS, R26_COMPONENTS } from "./rules/evaluators";
import { buildEnvelope } from "./rules/envelope";
import { ring as ringOf, assumedCrownTol, expandApproximateInputs, areaOf, bcaFloorArea, footprintRings, openSpace, permeable, planGFA, plotAt, plotErrors } from "./rules/model";
import type { AreaMeasureValue, GeometryFailure, InputCase, PlotBoundTrace, RuleDef } from "../contracts/engine";
import { plotBounds } from "./geom";

export * from "../contracts/engine";
export { aggregateRule, interpretationKeys, overallStatus, standardInputCases, unconfirmedSources, validateRulesFile } from "./rules/status";
export { countableStalls, parkingUnknownReason } from "./designs/parking";

/** JSON imports widen literal types; validateRulesFile checks structure at load. */
export const rules: RulesFile = rulesJson as unknown as RulesFile;

const problems = validateRulesFile(rules);
if (problems.length > 0) throw new Error(`rules.json invalid: ${problems.join("; ")}`);

/** Default applicable options for every interpretation question. */
export function defaultSelection(): InterpretationSelection {
  return Object.fromEntries(rules.interpretations.map((q) => [q.id, [...q.defaultApplicable]]));
}

function sourcesOf(ruleId: string): LegalProvenance[] {
  const r = rules.rules.find((x) => x.id === ruleId)!;
  const out = Object.values(r.params).map((p) => p.provenance);
  for (const q of rules.interpretations) if (r.interpretations.includes(q.id)) out.push(q.source);
  return out;
}

/** True when rules.json has a complete rule set for this building type. */
export function isEvaluatedBuildingType(t: BuildingType): boolean {
  return rules.evaluatedBuildingTypes.includes(t);
}

/** Rule not reviewed for the selected type: Unknown, never Pass, labelled for the UI. */
function notEvaluatedForType(ruleId: string, t: BuildingType): RuleResult {
  const r = rules.rules.find((x) => x.id === ruleId)!;
  return {
    ruleId: r.id,
    title: r.title,
    status: "Unknown",
    summary: `${NOT_EVALUATED_FOR_TYPE_LABEL}: rule encoded for ${r.buildingTypes.join(", ")} only; selected type is ${t}.`,
    cases: [],
    missingInputs: [],
    sources: sourcesOf(r.id),
    inputsDisclosed: [],
    caps: [],
    displayLabel: NOT_EVALUATED_FOR_TYPE_LABEL,
  };
}

/** Sources of questions whose applicable set excludes an option (those exclusions must be confirmed). */
function narrowedQuestionSources(r: RuleDef, selection: InterpretationSelection): LegalProvenance[] {
  return rules.interpretations
    .filter((q) => r.interpretations.includes(q.id))
    .filter((q) => (selection[q.id] ?? q.defaultApplicable).length < q.options.length)
    .map((q) => q.source);
}

function plotDisclosure(site: SiteInput): RuleResult["inputsDisclosed"][number] {
  const a = plotAt(site, { id: "nominal", perturbations: {} });
  return { input: "site.plot (area)", value: a.ok ? Math.round(a.area * 100) / 100 : null, unit: "m2", tolerance: site.plotTolerance, provenance: site.plotProvenance };
}

/** Road widths, continuities and crowns a rule reads as approximate inputs (their provenance can cap a Pass). */
function roadDisclosures(r: RuleDef, site: SiteInput): RuleResult["inputsDisclosed"] {
  const out: RuleResult["inputsDisclosed"] = [];
  for (const rd of site.roads) {
    if (r.approximateInputs.includes("roads.*.width")) out.push({ input: `roads.${rd.id}.width`, value: rd.width.value, unit: "m", tolerance: rd.width.tolerance, provenance: rd.width.provenance });
    if (r.approximateInputs.includes("roads.*.continuity")) out.push({ input: `roads.${rd.id}.continuity`, value: rd.continuity.value, unit: "m", tolerance: rd.continuity.tolerance, provenance: rd.continuity.provenance });
    if (r.approximateInputs.includes("datums.roadCrown")) {
      const c = site.datums.roadCrownAboveSiteGrade[rd.id];
      const tol = !c || c.value === null ? assumedCrownTol(rules, rd.publicStatus) : null;
      if (c && c.value !== null) out.push({ input: `datums.roadCrown.${rd.id}`, value: c.value, unit: "m", tolerance: c.tolerance, provenance: c.provenance });
      else if (tol !== null)
        out.push({ input: `datums.roadCrown.${rd.id}`, value: 0, unit: "m", tolerance: { kind: "absolute", value: tol, unit: "m", basis: "rule-default", note: `rules.json ${rd.publicStatus === "public" ? "datums.roadCrown.publicRoad" : "datums.roadCrown.unknownStatusRoad"}` }, provenance: { source: "assumed", note: "Crown assumed at site grade (approved project default); never surveyed" } });
    }
  }
  return out;
}

function implementedResult(r: RuleDef, site: SiteInput, design: DesignInput, selection: InterpretationSelection): RuleResult {
  const keys = interpretationKeys(r, rules.interpretations, selection);
  const cases = standardInputCases(expandApproximateInputs(r.approximateInputs, site));
  const out = EVALUATORS[r.id]!({ site, design, rule: r, rulesFile: rules, keys, cases });
  const disclosed = [...(r.approximateInputs.includes("plot") ? [plotDisclosure(site)] : []), ...roadDisclosures(r, site), ...(out.disclosed ?? [])];
  const assumed = [...disclosed.filter((d) => d.provenance.source === "assumed").map((d) => d.input), ...(out.unverified ?? [])];
  // Non-application decided by a design fact or a confirmed threshold is not capped by the
  // rule's own sources or by inputs it would have read (they do not apply).
  const na = out.notApplicable === true && out.cases.every((c) => c.status === "Pass");
  const agg = na
    ? aggregateRule({ ...r, params: {}, requiresExternalApproval: false }, keys, cases, out.cases, [], [])
    : aggregateRule(r, keys, cases, out.cases, narrowedQuestionSources(r, selection), assumed);
  return {
    ruleId: r.id,
    title: r.title,
    status: agg.status,
    summary: agg.summary,
    cases: out.cases,
    ...(agg.governing ? { governing: agg.governing } : {}),
    missingInputs: out.missingInputs,
    sources: sourcesOf(r.id),
    inputsDisclosed: disclosed,
    caps: agg.caps,
    ...(na ? { displayLabel: "Not applicable" } : {}),
  };
}

/** Area ledger for every plot case; planGFA per GFA reading under the selection. */
function areaLedger(site: SiteInput, design: DesignInput, selection: InterpretationSelection, cases: InputCase[]): AreaMeasureValue[] {
  const out: AreaMeasureValue[] = [];
  const foot = footprintRings(design);
  const footArea = areaOf(foot);
  const r4 = rules.rules.find((r) => r.id === "R4")!;
  const gfaKeys = interpretationKeys(r4, rules.interpretations, selection);
  const exact = { kind: "absolute", value: 0, unit: "m2", basis: "user-declared", note: "Design geometry; exact" } as const;
  const fireRoad = (selection["I-permeable-fire-road"] ?? ["no"]).includes("yes") && !(selection["I-permeable-fire-road"] ?? []).includes("no");
  const overBasement = (selection["I-permeable-over-basement"] ?? ["no"]).includes("yes") && !(selection["I-permeable-over-basement"] ?? []).includes("no");
  for (const ic of cases) {
    const p = plotAt(site, ic);
    const v = (id: AreaMeasureValue["id"], value: number | null, key = "default", note?: string): AreaMeasureValue => ({
      id, value_m2: value === null ? null : Math.round(value * 100) / 100, tolerance: id === "plotArea" ? site.plotTolerance : exact,
      interpretationKey: key, inputCase: ic.id, status: value === null ? "Unknown" : "Pass", ...(note ? { note } : {}),
    });
    if (!p.ok) {
      out.push(v("plotArea", null, "default", p.reason));
      continue;
    }
    const open = openSpace(p.ring, foot);
    out.push(v("plotArea", p.area), v("footprint", footArea), v("planOpenSpace", open), v("bcaOpenSpace", open));
    out.push(v("permeableArea", permeable(design, p.ring, foot, overBasement, fireRoad), "default", `${overBasement ? "Ground over basements counted" : "Ground over basements not counted"}; ${fireRoad ? "fire road counted" : "fire road not counted"}`));
    out.push(v("bcaFloorArea", bcaFloorArea(design)));
    for (const k of gfaKeys) out.push(v("planGFA", planGFA(design, Object.fromEntries(k === "default" ? [] : k.split(";").map((x) => x.split("=") as [string, string]))), k));
    out.push(v("saleableArea", null, "default", "Not modelled; never used by a legal rule"));
  }
  return out;
}

/** How the contracted and expanded plot bounds relate to the drawn plot (v4); absent without an absolute tolerance in metres. */
function boundTrace(site: SiteInput): DesignEvaluation["plotBounds"] | undefined {
  const t = site.plotTolerance;
  if (t.kind !== "absolute" || t.unit !== "m" || !(t.value > 0)) return undefined;
  const base = ringOf(site.plot);
  const one = (bound: -1 | 1): PlotBoundTrace => {
    const name = bound === -1 ? "contracted" : "expanded";
    const r = plotBounds(base, t.value, bound);
    if (!r.ok) return { bound: name, distance_m: t.value, pieces: 0, area_m2: null, edges: [], reason: r.error.message };
    return {
      bound: name, distance_m: t.value, pieces: r.pieces.length, area_m2: Math.round(r.area_m2 * 100) / 100,
      edges: r.plotEdges.map((e, i) => ({ edge: i, parts: e.parts.length, length_m: Math.round(e.length_m * 100) / 100 })),
      reason: `bound accuracy ${r.accuracy_m * 100} cm (conservative)`,
    };
  };
  return { contracted: one(-1), expanded: one(1) };
}

function skeletonResult(ruleId: string): RuleResult {
  const r = rules.rules.find((x) => x.id === ruleId)!;
  return {
    ruleId: r.id,
    title: r.title,
    status: "Unknown",
    summary: "Evaluator not implemented yet (Phase 1).",
    cases: [],
    missingInputs: [],
    sources: sourcesOf(r.id),
    inputsDisclosed: [],
    caps: [],
  };
}

export const engine: EngineApi = {
  contractVersion,
  envelope(site: SiteInput, selection: InterpretationSelection): EnvelopeSpec | GeometryFailure {
    const errors = plotErrors(site.plot);
    if (errors.length > 0) return { errors };
    return buildEnvelope(site, selection, rules);
  },
  evaluate(site: SiteInput, design: DesignInput, selection: InterpretationSelection): DesignEvaluation | GeometryFailure {
    const errors = plotErrors(site.plot);
    if (errors.length > 0) return { errors };
    const t = site.buildingType;
    const results = rules.rules.map((r) =>
      !r.buildingTypes.includes(t)
        ? notEvaluatedForType(r.id, t)
        : r.impl !== "skeleton" && EVALUATORS[r.id]
          ? implementedResult(r, site, design, selection)
          : skeletonResult(r.id),
    );
    // R26: composite of its component rules (no own legal value, no own source cap).
    const i26 = results.findIndex((x) => x.ruleId === "R26");
    const r26 = rules.rules.find((x) => x.id === "R26")!;
    if (i26 >= 0 && r26.buildingTypes.includes(t) && r26.impl !== "skeleton") {
      const comps = results.filter((x) => (R26_COMPONENTS as readonly string[]).includes(x.ruleId));
      const st = overallStatus(comps.map((x) => x.status));
      results[i26] = {
        ...results[i26]!,
        status: st,
        summary: `Worst of ${R26_COMPONENTS.join(", ")}: ${comps.filter((x) => x.status === st).map((x) => x.ruleId).join(", ")} ${st}`,
        sources: comps.flatMap((x) => x.sources),
        caps: [],
      };
    }
    const inputCases = standardInputCases(["plot"]);
    return {
      contractVersion,
      designId: design.id,
      buildingType: { type: t, evaluated: isEvaluatedBuildingType(t) },
      selection,
      inputCases,
      areas: areaLedger(site, design, selection, inputCases),
      results,
      overall: overallStatus(results.map((x) => x.status)),
      ...(() => { const pb = boundTrace(site); return pb ? { plotBounds: pb } : {}; })(),
    };
  },
};
