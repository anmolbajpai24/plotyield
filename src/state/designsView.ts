import type { CaseResult, DesignEvaluation, DesignInput, Measured, SiteInput, Status } from '../contracts/engine';
import { countableStalls } from '../engine';
import { aboveGroundResidential } from '../engine/designs/tower';
import { netArea } from '../engine/geom';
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

/** Plain words for the rules that can hold a design below its floor-area allowance. */
const BINDING_PLAIN: Record<string, string> = {
  R6: 'open space for the floor area (OSR)',
  R7: 'planted ground required',
  R8: 'open space: 30% of the land must stay open',
  R9: 'distance from the road line',
  R10: 'distance from the plot boundaries',
  R11: 'height limit from the nearest road (2 × distance to its far side)',
  R13: 'road width needed for a building this size',
  R14: 'fire-engine access around a high-rise',
  R16: 'distance between buildings',
  R20: 'parking spaces needed for the floor area',
  R23: 'room for the vehicle entrance away from junctions',
};

/** A rule counts as the reason only when its tightest case uses at least this share of its limit. */
export const BINDING_MIN_UTILISATION = 0.9;

/** How close one case is to its limit: 1 = exactly at the limit, above 1 = beyond it. */
function utilisation(c: CaseResult): number | null {
  const m = c.measured?.value, l = c.limit?.value, op = c.limit?.comparator;
  if (typeof m !== 'number' || typeof l !== 'number' || !op) return null;
  if (op === '<=' || op === '<') return l > 0 ? m / l : null;
  if (op === '>=' || op === '>') return m > 0 ? l / m : null;
  return null;
}

const fmtCase = (v: number, unit: string) =>
  unit === 'm2' || unit === 'm' || unit === 'ratio' || unit === 'percent' ? formatNumber(v, unit) : String(Math.round(v * 100) / 100);

/**
 * The rule a design sits closest to, among those that can hold it below the floor-area allowance.
 * Reads the engine's own case results, so it never restates a limit the rules did not check.
 */
export function bindingRule(ev: DesignEvaluation): { ruleId: string; text: string } | null {
  let best: { ruleId: string; u: number; c: CaseResult } | null = null;
  for (const r of ev.results) {
    if (!(r.ruleId in BINDING_PLAIN)) continue;
    for (const c of r.cases) {
      const u = utilisation(c);
      if (u === null || !Number.isFinite(u)) continue;
      if (!best || u > best.u) best = { ruleId: r.ruleId, u, c };
    }
  }
  // Only a rule at (or within 10% of) its limit is holding the design back; a looser one is not the reason.
  if (!best || best.u < BINDING_MIN_UTILISATION) return null;
  const { c } = best;
  const unit = c.limit!.unit;
  const atLeast = c.limit!.comparator === '>=' || c.limit!.comparator === '>';
  const numbers = atLeast
    ? `${fmtCase(c.measured!.value, unit)} provided, ${fmtCase(c.limit!.value, unit)} needed`
    : `${fmtCase(c.measured!.value, unit)} against a limit of ${fmtCase(c.limit!.value, unit)}`;
  return { ruleId: best.ruleId, text: `${BINDING_PLAIN[best.ruleId]} (${numbers})` };
}

/** Floor-area cap from the fronting road's width (R13): below 10 m → 10,000 m²; below 18 m → 30,000 m². */
function roadCap(site: SiteInput | undefined): { low: number | null; high: number | null } | null {
  const range = (m: Measured): [number, number] | null => {
    if (typeof m.value !== 'number') return null;
    const tol = m.tolerance.kind === 'absolute' ? m.tolerance.value : Math.abs(m.value) * m.tolerance.value;
    return [m.value - tol, m.value + tol];
  };
  const roads = (site?.roads ?? [])
    .filter((r) => r.publicStatus === 'public' && r.plotEdgeIndices.length > 0)
    .flatMap((r) => {
      const w = range(r.width), c = range(r.continuity);
      return w && c ? [{ low: Math.min(w[0], c[0]), high: Math.min(w[1], c[1]) }] : [];
    });
  if (!roads.length) return null;
  const capAt = (width: number) => (width < 10 ? 10000 : width < 18 ? 30000 : null);
  return { low: capAt(Math.max(...roads.map((r) => r.low))), high: capAt(Math.max(...roads.map((r) => r.high))) };
}

/**
 * Display only: a design with basement parking, its plan floor area split into homes (above-ground
 * residential floors), basement parking and the rest (ground-floor lobby, roof structure), each measured
 * from the design. Shown only when the three add up to the plan total: a reading that leaves basements
 * or parking out of the plan total gets no split, so the card never contradicts the Compare table.
 */
export function floorSplit(design: DesignInput, planTotal: number): string | null {
  const area = (outer: unknown) => netArea([outer as [number, number][]]);
  const parking = design.basements.filter((b) => b.use === 'parking').reduce((a, b) => a + area(b.polygon.outer), 0);
  if (parking < 1) return null;
  const homes = aboveGroundResidential(design);
  const restPlates = design.plates.filter((p) => !(p.use === 'residential' && p.level >= 0));
  const rest = restPlates.reduce((a, p) => a + area(p.polygon.outer), 0);
  const nonParkingBasements = design.basements.filter((b) => b.use !== 'parking').reduce((a, b) => a + area(b.polygon.outer), 0);
  if (Math.abs(homes + parking + rest + nonParkingBasements - planTotal) > Math.max(1, planTotal * 0.001)) return null;
  const restLabel = restPlates.every((p) => p.use === 'lobby' || p.use === 'roof-structure') && nonParkingBasements < 1 ? 'lobby and roof' : 'other floors';
  const other = rest + nonParkingBasements;
  return `${formatNumber(homes, 'm2')} homes + ${formatNumber(parking, 'm2')} basement parking`
    + (other >= 1 ? ` + ${formatNumber(other, 'm2')} ${restLabel}` : '');
}

export function designMetrics(design: DesignInput, ev: DesignEvaluation, site?: SiteInput): DesignView['metrics'] {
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
  const farLimits = ev.results.find((r) => r.ruleId === 'R4')?.cases.map((c) => c.limit?.value).filter((v): v is number => typeof v === 'number') ?? [];
  const farLimit = farLimits.length ? Math.max(...farLimits) : null;
  const farAllows = farLimit && plot ? plot * farLimit : null;
  const cap = roadCap(site);
  const roadCapText = !cap || cap.low === null || farAllows === null || cap.low >= farAllows ? null
    : cap.low === cap.high ? `Road width caps it at ${formatNumber(cap.low, 'm2')}`
      : `Road width may cap it at ${formatNumber(cap.low, 'm2')} (depends on the road-width tolerance)`;
  const allowance = Math.min(farAllows ?? Infinity, cap?.low ?? Infinity);
  /** Set by the maximum-yield search: the rule (with numbers) that rejected one more storey. */
  const stoppedBy = design.conditions?.find((c) => c.id === 'stopped-by')?.text ?? null;
  const binding = bindingRule(ev);
  // A design whose search recorded what stopped it says that instead: two reasons would read as a contradiction.
  const whyLower = stoppedBy || gfa === null || !Number.isFinite(allowance) ? null
    : gfa >= allowance * 0.98 ? 'It already uses the full floor-area allowance.'
      : binding ? binding.text.charAt(0).toUpperCase() + binding.text.slice(1) + '.'
        : 'No rule is at its limit; this is a smaller design option, not a legal cap.';
  const split = gfa === null ? null : floorSplit(design, gfa);
  return [
    { id: 'gfa', label: 'Gross floor area (Plan, largest reading)', value: gfa === null ? '—' : formatNumber(gfa, 'm2') },
    ...(split === null ? [] : [{ id: 'floorSplit', label: 'Floor area by use', value: split }]),
    { id: 'aboveGround', label: 'Above-ground residential floor area', value: formatNumber(aboveGroundResidential(design), 'm2') },
    { id: 'yieldLimit', label: 'Yield limit', value: farAllows === null ? '—' : `FAR allows up to ${formatNumber(farAllows, 'm2')} (FAR ${formatNumber(farLimit!, 'ratio')})` },
    ...(roadCapText === null ? [] : [{ id: 'roadCap', label: 'Road-width limit', value: roadCapText }]),
    ...(whyLower === null ? [] : [{ id: 'whyLower', label: 'Why lower', value: whyLower }]),
    ...(stoppedBy ? [{ id: 'stoppedBy', label: 'Stopped by', value: stoppedBy }] : []),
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

/**
 * Confirmed recommendation: among designs with no failed rules, the largest above-ground residential
 * floor area (homes), never parking-included floor area; units, then plan floor area, break ties.
 */
export function recommendedDesign(designs: DesignView[]): DesignView | null {
  return [...designs.filter((d) => d.counts.Fail === 0)].sort((a, b) => {
    const homes = aboveGroundResidential(b.design) - aboveGroundResidential(a.design);
    if (Math.abs(homes) > 1) return homes;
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
