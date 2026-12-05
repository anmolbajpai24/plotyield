import type {
  CaseResult,
  InputCase,
  InterpretationQuestion,
  InterpretationSelection,
  LegalProvenance,
  RuleDef,
  RulesFile,
  Status,
} from "../../contracts/engine";
import { BUILDING_TYPES, contractVersion } from "../../contracts/engine";

const severity: Record<Status, number> = { Fail: 3, Unknown: 2, Conditional: 1, Pass: 0 };

/**
 * Standard approximate-input cases: nominal, each input alone at -1 and +1, all -1, all +1.
 * Input ids are the strings listed in RuleDef.approximateInputs (e.g. "plot", "roads.r1.width").
 */
export function standardInputCases(approximateInputs: readonly string[]): InputCase[] {
  const zero = Object.fromEntries(approximateInputs.map((k) => [k, 0 as const]));
  const cases: InputCase[] = [{ id: "nominal", perturbations: { ...zero } }];
  for (const k of approximateInputs) {
    cases.push({ id: `${k}:-`, perturbations: { ...zero, [k]: -1 } });
    cases.push({ id: `${k}:+`, perturbations: { ...zero, [k]: 1 } });
  }
  if (approximateInputs.length > 1) {
    cases.push({ id: "all:-", perturbations: Object.fromEntries(approximateInputs.map((k) => [k, -1 as const])) });
    cases.push({ id: "all:+", perturbations: Object.fromEntries(approximateInputs.map((k) => [k, 1 as const])) });
  }
  return cases;
}

/** Every combination of applicable options across the rule's questions, as stable keys. */
export function interpretationKeys(
  rule: Pick<RuleDef, "interpretations">,
  questions: readonly InterpretationQuestion[],
  selection: InterpretationSelection,
): string[] {
  let keys: string[] = [""];
  for (const qid of [...rule.interpretations].sort()) {
    const q = questions.find((x) => x.id === qid);
    if (!q) throw new Error(`Unknown interpretation question ${qid}`);
    const applicable = selection[qid] ?? q.defaultApplicable;
    if (applicable.length === 0) throw new Error(`No applicable option for ${qid}`);
    keys = keys.flatMap((k) => applicable.map((o) => (k ? `${k};` : "") + `${qid}=${o}`));
  }
  return keys.length === 1 && keys[0] === "" ? ["default"] : keys;
}

export interface Aggregate {
  status: Status;
  governing?: { interpretationKey: string; inputCase: string };
  caps: string[];
  summary: string;
}

/**
 * Combine (interpretation x input case) results into one rule status.
 *  - a required (interpretation, case) pair not evaluated  -> Unknown
 *  - any case Unknown                                       -> Unknown
 *  - every case Fail                                        -> Fail
 *  - Pass and Fail mixed                                    -> Conditional (outcome depends
 *                                                              on reading or tolerance)
 *  - any case Conditional                                   -> Conditional
 *  - every case Pass                                        -> Pass, capped to Conditional
 *    if any source is not "confirmed", any input is "assumed", the rule needs external
 *    approval, or impl is skeleton.
 * Fail is not capped by source verification (disclosed instead): a false Pass is the error
 * we must not make.
 */
export function aggregateRule(
  rule: Pick<RuleDef, "params" | "requiresExternalApproval" | "impl">,
  requiredKeys: readonly string[],
  requiredCases: readonly InputCase[],
  cases: readonly CaseResult[],
  /**
   * Sources of interpretation questions whose applicable set EXCLUDES some option. When every
   * option is applicable, compliance holds under every reading and the question source does
   * not cap; when some reading is excluded, that exclusion must rest on a confirmed source.
   */
  questionSources: readonly LegalProvenance[] = [],
  /** Disclosed inputs whose provenance.source is "assumed". */
  assumedInputs: readonly string[] = [],
): Aggregate {
  const missing: string[] = [];
  for (const k of requiredKeys) {
    for (const ic of requiredCases) {
      if (!cases.some((c) => c.interpretationKey === k && c.inputCase === ic.id)) missing.push(`${k} @ ${ic.id}`);
    }
  }
  if (missing.length > 0) {
    return { status: "Unknown", caps: [], summary: `Not evaluated for: ${missing.join(", ")}` };
  }

  const worst = [...cases].sort((a, b) => severity[b.status] - severity[a.status])[0]!;
  const governing = { interpretationKey: worst.interpretationKey, inputCase: worst.inputCase };
  const has = (s: Status) => cases.some((c) => c.status === s);

  if (has("Unknown")) return { status: "Unknown", governing, caps: [], summary: worst.reason };
  if (cases.every((c) => c.status === "Fail")) return { status: "Fail", governing, caps: [], summary: worst.reason };
  if (has("Fail")) {
    return {
      status: "Conditional",
      governing,
      caps: [],
      summary: `Fails at ${worst.inputCase} under ${worst.interpretationKey}: ${worst.reason}`,
    };
  }
  if (has("Conditional")) return { status: "Conditional", governing, caps: [], summary: worst.reason };

  const caps: string[] = [];
  const unconfirmed = unconfirmedSources(rule, questionSources);
  if (unconfirmed.length > 0) caps.push(`Source not confirmed: ${unconfirmed.join("; ")}`);
  if (assumedInputs.length > 0) caps.push(`Relies on assumed inputs: ${assumedInputs.join(", ")}`);
  if (rule.requiresExternalApproval) caps.push("Requires external approval");
  if (rule.impl === "skeleton") caps.push("Rule evaluator not implemented");
  return caps.length > 0
    ? { status: "Conditional", caps, summary: `Complies in every case, but: ${caps.join(" | ")}` }
    : { status: "Pass", caps, summary: "Complies under every applicable interpretation and tolerance bound" };
}

export function unconfirmedSources(
  rule: Pick<RuleDef, "params">,
  extra: readonly LegalProvenance[] = [],
): string[] {
  const out = new Set<string>();
  for (const p of [...Object.values(rule.params).map((x) => x.provenance), ...extra]) {
    if (p.verification !== "confirmed") out.add(`${p.instrument}${p.clause ? ` ${p.clause}` : ""} (${p.verification})`);
  }
  return [...out];
}

export function overallStatus(statuses: readonly Status[]): Status {
  if (statuses.length === 0) return "Unknown";
  return statuses.reduce<Status>((w, s) => (severity[s] > severity[w] ? s : w), "Pass");
}

/** Structural checks on rules.json; returns problems (empty = ok). */
export function validateRulesFile(f: RulesFile): string[] {
  const problems: string[] = [];
  if (f.contractVersion !== contractVersion) problems.push(`contractVersion ${String(f.contractVersion)} != ${contractVersion}`);
  const verif = new Set(["confirmed", "secondary", "unverified"]);
  const checkProv = (where: string, pr: LegalProvenance | null | undefined, nullable = false) => {
    if (pr == null) {
      if (!nullable) problems.push(`${where}: missing provenance`);
      return;
    }
    if (typeof pr.instrument !== "string" || !pr.instrument) problems.push(`${where}: provenance.instrument`);
    if (!verif.has(pr.verification)) problems.push(`${where}: provenance.verification ${String(pr.verification)}`);
  };
  for (const m of f.areaMeasures) checkProv(`measure ${m.id}`, m.source, m.id === "saleableArea" || m.id === "footprint");
  for (const q of f.interpretations) checkProv(`question ${q.id}`, q.source);
  for (const r of f.rules) for (const [k, v] of Object.entries(r.params)) checkProv(`${r.id}.${k}`, v?.provenance);
  const ids = f.rules.map((r) => r.id);
  for (let i = 1; i <= 26; i++) if (!ids.includes(`R${i}`)) problems.push(`missing R${i}`);
  if (new Set(ids).size !== ids.length) problems.push("duplicate rule ids");
  const qids = new Set(f.interpretations.map((q) => q.id));
  for (const r of f.rules) {
    for (const q of r.interpretations) if (!qids.has(q)) problems.push(`${r.id}: unknown question ${q}`);
    for (const m of r.areaMeasures) if (!f.areaMeasures.some((d) => d.id === m)) problems.push(`${r.id}: unknown measure ${m}`);
  }
  const types = new Set<string>(BUILDING_TYPES);
  if (!Array.isArray(f.evaluatedBuildingTypes) || f.evaluatedBuildingTypes.length === 0) problems.push("evaluatedBuildingTypes empty");
  for (const t of f.evaluatedBuildingTypes ?? []) if (!types.has(t)) problems.push(`evaluatedBuildingTypes: unknown ${t}`);
  for (const r of f.rules) {
    if (!Array.isArray(r.buildingTypes) || r.buildingTypes.length === 0) problems.push(`${r.id}: buildingTypes empty`);
    for (const t of r.buildingTypes ?? []) if (!types.has(t)) problems.push(`${r.id}: unknown building type ${t}`);
    // A fully evaluated type must be covered by every rule.
    for (const t of f.evaluatedBuildingTypes ?? []) if (!(r.buildingTypes ?? []).includes(t)) problems.push(`${r.id}: missing evaluated type ${t}`);
  }
  for (const d of f.toleranceDefaults ?? []) {
    if (d.tolerance.basis !== "rule-default") problems.push(`toleranceDefaults ${d.input}: basis must be rule-default`);
    if (!(d.tolerance.value > 0)) problems.push(`toleranceDefaults ${d.input}: value must be > 0`);
  }
  for (const q of f.interpretations) {
    const oids = q.options.map((o) => o.id);
    if (q.defaultApplicable.length === 0) problems.push(`${q.id}: empty default`);
    for (const d of q.defaultApplicable) if (!oids.includes(d)) problems.push(`${q.id}: default ${d} not an option`);
    for (const rid of q.ruleIds) if (!ids.includes(rid)) problems.push(`${q.id}: unknown rule ${rid}`);
  }
  return problems;
}
