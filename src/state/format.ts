import type { CaseResult, RuleDef, InputProvenance, LegalProvenance, Measured, RuleResult, Tolerance, Unit } from '../contracts/engine';
import type { ChecklistRow } from './viewModel';

const UNIT_LABEL: Record<Unit, string> = { m: 'm', m2: 'm²', ratio: '', percent: '%', count: '', deg: '°' };

export function formatNumber(value: number, unit: Unit): string {
  const digits = unit === 'count' ? 0 : unit === 'ratio' ? 2 : unit === 'm2' ? 1 : 2;
  const n = value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const u = UNIT_LABEL[unit];
  return u ? (unit === 'percent' || unit === 'deg' ? `${n}${u}` : `${n} ${u}`) : n;
}

const BASIS_LABEL: Record<Tolerance['basis'], string> = {
  'user-declared': 'user-declared',
  'capture-method': 'capture method',
  'source-stated': 'stated by source',
  'rule-default': 'rule default',
};

export function formatTolerance(t: Tolerance): string {
  const half = t.kind === 'relative' ? `±${(t.value * 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%` : `±${formatNumber(t.value, t.unit)}`;
  return `${half} (${BASIS_LABEL[t.basis]})`;
}

const SOURCE_LABEL: Record<InputProvenance['source'], string> = {
  'map-drawn': 'Drawn on map',
  'user-entered': 'Entered by user',
  osm: 'OpenStreetMap',
  'bma-gis': 'BMA GIS',
  'title-deed': 'Title deed',
  survey: 'Professional survey',
  derived: 'Derived',
  assumed: 'Assumed (default)',
};

export function formatInputSource(p: InputProvenance): string {
  const parts = [SOURCE_LABEL[p.source], p.ref, p.licence && `licence: ${p.licence}`].filter(Boolean);
  return parts.join(' · ');
}

export function formatMeasured(m: Measured): string {
  return m.value === null ? 'not known' : formatNumber(m.value, m.unit);
}

export function formatLegalSource(p: LegalProvenance): string {
  const where = [p.instrument, p.clause ?? 'clause not located', p.edition].filter(Boolean).join(', ');
  return `${where} [${p.verification}]`;
}

function governingCase(r: RuleResult): CaseResult | undefined {
  if (!r.governing) return undefined;
  return r.cases.find((c) => c.interpretationKey === r.governing!.interpretationKey && c.inputCase === r.governing!.inputCase);
}

/** "I-gfa-balcony=excluded|I-road-width=right-of-way" → readable; empty key → "default". */
export function formatInterpretationKey(key: string): string {
  return key ? key.split(/[|;,&]/).map((p) => p.replace(/^I-/, '')).join(' · ') : 'default';
}

/** "nominal" / "plot:+" / "all:-" → words. */
export function formatInputCase(id: string): string {
  if (id === 'nominal') return 'nominal';
  const m = /^(.*):([+-])$/.exec(id);
  if (!m) return id;
  const which = m[1] === 'all' ? 'all inputs' : m[1];
  return `${which} ${m[2] === '+' ? 'expanded' : 'contracted'}`;
}

/** Contract RuleResult → checklist row. Status is passed through untouched. */
export function toChecklistRow(r: RuleResult, def?: Pick<RuleDef, 'category' | 'statement'>): ChecklistRow {
  const g = governingCase(r);
  return {
    ruleId: r.ruleId,
    title: r.title,
    category: def?.category ?? 'other',
    statement: def?.statement ?? null,
    cases: r.cases.map((c) => ({
      interpretation: formatInterpretationKey(c.interpretationKey),
      inputCase: formatInputCase(c.inputCase),
      status: c.status,
      measured: c.measured ? formatNumber(c.measured.value, c.measured.unit) : '—',
      limit: c.limit ? `${c.limit.comparator} ${formatNumber(c.limit.value, c.limit.unit)}` : '—',
      reason: c.reason,
    })),
    status: r.status,
    displayLabel: r.displayLabel ?? null,
    summary: r.summary,
    required: g?.limit ? `${g.limit.comparator} ${formatNumber(g.limit.value, g.limit.unit)}` : '—',
    actual: g?.measured ? formatNumber(g.measured.value, g.measured.unit) : '—',
    governing: r.governing ? `${formatInterpretationKey(r.governing.interpretationKey)} · ${formatInputCase(r.governing.inputCase)}` : null,
    tolerances: r.inputsDisclosed.map(
      (i) => `${i.input}: ${i.value === null && i.tolerance.value === 0 ? `categorical; no numeric tolerance` : `${i.value === null ? 'not known' : formatNumber(i.value, i.unit)} ${formatTolerance(i.tolerance)}`} · ${formatInputSource(i.provenance)}`,
    ),
    sources: r.sources.map(formatLegalSource),
    caps: r.caps,
    missingInputs: r.missingInputs,
  };
}
