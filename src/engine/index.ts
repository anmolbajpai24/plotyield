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
import { contractVersion } from "../contracts/engine";
import rulesJson from "./rules/rules.json";
import { overallStatus, standardInputCases, validateRulesFile } from "./rules/status";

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
  envelope(_site: SiteInput, _selection: InterpretationSelection): EnvelopeSpec {
    return {
      edgeSetbacks: [],
      openingDistance_m: null,
      roadHeightPlanes: [],
      heightCaps: [],
      fireRing: null,
      status: "Unknown",
      notes: ["Envelope spec not implemented yet (Phase 1)."],
    };
  },
  evaluate(_site: SiteInput, design: DesignInput, selection: InterpretationSelection): DesignEvaluation {
    const results = rules.rules.map((r) => skeletonResult(r.id));
    return {
      contractVersion,
      designId: design.id,
      selection,
      inputCases: standardInputCases(["plot"]),
      areas: [],
      results,
      overall: overallStatus(results.map((x) => x.status)),
    };
  },
};
