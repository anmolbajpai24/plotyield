/**
 * What the UI renders. Built from contract v1 types (src/contracts/engine.ts, owned by
 * gm-rules) by the pure mappers in ./format.ts, so a contract change touches the
 * mappers, not every component.
 */
import type { Status } from '../contracts/engine';

export type { Status };

/** One checklist row, derived from a contract RuleResult. */
export interface ChecklistRow {
  ruleId: string;
  title: string;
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
  disclosures: InputDisclosure[];
  checklist: ChecklistRow[];
}
