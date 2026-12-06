/**
 * What the UI renders. Built from contract v1 types (src/contracts/engine.ts, owned by
 * gm-rules) by the pure mappers in ./format.ts, so a contract change touches the
 * mappers, not every component.
 */
import type { Status } from '../contracts/engine';
import type { EnvelopeView } from './envelopeView';
import type { DesignView } from './designsView';

export type { Status };

/** One evaluated (interpretation x input bound) case behind a rule's status. */
export interface CaseRow {
  interpretation: string;
  inputCase: string;
  status: Status;
  measured: string;
  limit: string;
  reason: string;
}

/** One checklist row, derived from a contract RuleResult (+ its RuleDef when known). */
export interface ChecklistRow {
  ruleId: string;
  title: string;
  /** RuleDef.category, e.g. "setback". "other" if the rule is not in rules.json. */
  category: string;
  /** Plain-language statement of the rule. */
  statement: string | null;
  cases: CaseRow[];
  status: Status;
  /** Contract displayLabel (e.g. parking "Unverified: layout not established"). Styling still follows status. */
  displayLabel: string | null;
  summary: string;
  /** Governing case limit, e.g. "≤ 7.0 ratio". "—" when not numeric or not evaluated. */
  required: string;
  /** Governing case measured value. */
  actual: string;
  /** Which interpretation / input case governs, e.g. "conservative · contracted". */
  governing: string | null;
  /** Each input the rule used: value, tolerance and source. */
  tolerances: string[];
  /** Each legal source with its verification level. */
  sources: string[];
  /** Why a Pass was capped to Conditional. */
  caps: string[];
  missingInputs: string[];
}

/** One input shown with its source and tolerance next to the results. */
export interface InputDisclosure {
  id: string;
  label: string;
  value: string;
  source: string;
  tolerance: string;
}

export interface EvaluationView {
  contractVersion: string;
  /** 'pending' until src/engine/index.ts exists and is wired in engineAdapter. */
  engine: 'pending' | 'connected';
  /** Increments on every recalculation. */
  revision: number;
  /** Input problems shown to the user; never silently repaired. */
  inputErrors: string[];
  /** Canonical geometry rejection messages, separate from incomplete-site inputs. */
  plotErrors: string[];
  disclosures: InputDisclosure[];
  checklist: ChecklistRow[];
  /** Allowed-envelope constraints and slices; null until the site is complete and valid. */
  envelope: EnvelopeView | null;
  /** Evaluated concept designs (empty until designs exist or the site is incomplete). */
  designs: DesignView[];
  /** Problems evaluating individual designs (kept so a reused evaluation can show them again). */
  designErrors: string[];
  /** Design whose results fill the checklist and area panel; null = rule catalogue. */
  selectedDesignId: string | null;
}
