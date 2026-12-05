import type { AreaMeasureDef, AreaMeasureId, AreaMeasureValue, Status } from '../contracts/engine';
import { formatLegalSource, formatNumber, formatTolerance } from './format';

/** One legal area measure: its own definition, source, inclusions, value range and status. */
export interface AreaRow {
  id: AreaMeasureId;
  label: string;
  definition: string;
  source: string;
  includes: string[];
  excludes: string[];
  /** Nominal value across interpretations, e.g. "4,120.0 m²" or "4,050.0–4,120.0 m²". "—" when no design. */
  nominal: string;
  /** Range across every interpretation and tolerance bound. null when there are no values. */
  range: string | null;
  tolerance: string | null;
  /** Worst measurement status across cases; null when there are no values. */
  status: Status | null;
  notes: string[];
}

export const AREA_LABEL: Record<AreaMeasureId, string> = {
  plotArea: 'Plot area',
  planGFA: 'Gross floor area (Comprehensive Plan)',
  bcaFloorArea: 'Floor area (Building Control Act)',
  planOpenSpace: 'Open space (Comprehensive Plan)',
  bcaOpenSpace: 'Open space (Building Control Act)',
  footprint: 'Building footprint',
  permeableArea: 'Permeable planted area',
  saleableArea: 'Net saleable area (commercial only)',
};

const SEVERITY: Record<Status, number> = { Fail: 3, Unknown: 2, Conditional: 1, Pass: 0 };
const worst = (s: Status[]): Status => s.reduce((w, x) => (SEVERITY[x] > SEVERITY[w] ? x : w), 'Pass');

function rangeOf(vals: (number | null)[]): string | null {
  if (vals.length === 0) return null;
  if (vals.some((v) => v === null)) return 'not known';
  const nums = vals as number[];
  const lo = Math.min(...nums), hi = Math.max(...nums);
  return Math.abs(hi - lo) < 0.05 ? formatNumber(lo, 'm2') : `${formatNumber(lo, 'm2').replace(' m²', '')}–${formatNumber(hi, 'm2')}`;
}

/** Never merges measures: each id keeps its own definition, values and status. */
export function areaRows(defs: AreaMeasureDef[], values: AreaMeasureValue[]): AreaRow[] {
  return defs.map((d) => {
    const mine = values.filter((v) => v.id === d.id);
    const nominal = mine.filter((v) => v.inputCase === 'nominal');
    return {
      id: d.id,
      label: AREA_LABEL[d.id] ?? d.id,
      definition: d.definition,
      source: d.source ? formatLegalSource(d.source) : 'Not a legal measure',
      includes: d.includes,
      excludes: d.excludes,
      nominal: rangeOf(nominal.map((v) => v.value_m2)) ?? '—',
      range: rangeOf(mine.map((v) => v.value_m2)),
      tolerance: mine[0] ? formatTolerance(mine[0].tolerance) : null,
      status: mine.length > 0 ? worst(mine.map((v) => v.status)) : null,
      notes: [...new Set(mine.map((v) => v.note).filter((n): n is string => Boolean(n)))],
    };
  });
}
