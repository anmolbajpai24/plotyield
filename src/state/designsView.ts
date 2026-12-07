import type { DesignEvaluation, DesignInput, Status } from '../contracts/engine';
import { countableStalls } from '../engine';
import { formatNumber } from './format';
import type { ChecklistRow } from './viewModel';

/** One concept design after evaluation, as the comparison and the checklist show it. */
export interface DesignView {
  id: string;
  label: string;
  overall: Status;
  counts: Record<Status, number>;
  /** Headline figures, each labelled with what it measures. "—" when not known. */
  metrics: { id: string; label: string; value: string }[];
  checklist: ChecklistRow[];
  evaluation: DesignEvaluation;
  /** The design itself, for the map's massing layer. */
  design: DesignInput;
}

function nominal(ev: DesignEvaluation, id: string): number | null {
  const vals = ev.areas.filter((a) => a.id === id && a.inputCase === 'nominal').map((a) => a.value_m2);
  if (vals.length === 0 || vals.some((v) => v === null)) return null;
  return Math.max(...(vals as number[])); // worst (largest) reading for floor areas
}

export function designMetrics(design: DesignInput, ev: DesignEvaluation): DesignView['metrics'] {
  const gfa = nominal(ev, 'planGFA');
  const plot = nominal(ev, 'plotArea');
  const stalls = countableStalls(design.parking);
  const requiredValues = ev.results.find((r) => r.ruleId === 'R20')?.cases.map((c) => c.limit?.value).filter((v): v is number => typeof v === 'number') ?? [];
  const required = requiredValues.length ? Math.max(...requiredValues) : null;
  const parkingText = required === 0 && !design.parking
    ? '0 required, none provided'
    : stalls === null
      ? required === null ? 'Unverified: layout not established' : `${required} required; layout not established`
      : `${stalls} fit / ${required ?? '?'} required`;
  // Count distinct levels: a floor split into several plates (e.g. a ground floor cut by the ramp) is one storey.
  const storeys = new Set(design.plates.filter((p) => p.use !== 'roof-structure').map((p) => p.level)).size;
  const basementLevels = new Set(design.basements.map((b) => b.level)).size;
  return [
    { id: 'gfa', label: 'Gross floor area (Plan, largest reading)', value: gfa === null ? '—' : formatNumber(gfa, 'm2') },
    { id: 'far', label: 'Plan floor area ÷ plot area', value: gfa === null || !plot ? '—' : formatNumber(gfa / plot, 'ratio') },
    { id: 'height', label: 'Height to highest point', value: `${formatNumber(design.top.value_m, 'm')} above ${design.top.datum === 'siteGrade' ? 'site grade' : design.top.datum}` },
    { id: 'storeys', label: 'Storeys above ground', value: String(storeys) },
    { id: 'basements', label: 'Basement levels', value: String(basementLevels) },
    { id: 'units', label: 'Units', value: design.units.count === null ? '—' : String(design.units.count) },
    { id: 'stalls', label: 'Parking stalls in a validated layout', value: parkingText },
  ];
}

export function countStatuses(rows: ChecklistRow[]): Record<Status, number> {
  const out: Record<Status, number> = { Pass: 0, Fail: 0, Conditional: 0, Unknown: 0 };
  for (const r of rows) out[r.status]++;
  return out;
}

function planGfaNominal(design: DesignView): number {
  return Math.max(
    0,
    ...design.evaluation.areas
      .filter((v) => v.id === 'planGFA' && v.inputCase === 'nominal')
      .map((v) => v.value_m2 ?? 0),
  );
}

/** Confirmed recommendation: among designs with no failed rules, largest floor area; units break ties. */
export function recommendedDesign(designs: DesignView[]): DesignView | null {
  return [...designs.filter((d) => d.counts.Fail === 0)].sort((a, b) => {
    const area = planGfaNominal(b) - planGfaNominal(a);
    if (area !== 0) return area;
    const units = (b.design.units.count ?? -1) - (a.design.units.count ?? -1);
    if (units !== 0) return units;
    return a.id.localeCompare(b.id);
  })[0] ?? null;
}

/** Short comparison label used in owner-facing recommendation copy: concept-A -> A. */
export function designShortName(design: DesignView): string {
  const match = /^concept-(.+)$/.exec(design.id);
  return match?.[1] ?? design.label;
}
