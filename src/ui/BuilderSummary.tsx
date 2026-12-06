import { useMemo } from 'react';
import type { ChecklistRow, Status } from '../state/viewModel';
import { NOT_EVALUATED_FOR_TYPE_LABEL, PARKING_UNVERIFIED_LABEL } from '../contracts/engine';
import { designShortName, recommendedDesign, type DesignView } from '../state/designsView';
import { PLAIN_RULES } from './plainRules';
import { NOT_APPLICABLE_LABEL, StatusBadge } from './StatusBadge';

const STATUS_ORDER: Status[] = ['Fail', 'Conditional', 'Unknown', 'Pass'];

const CATEGORY_LABEL: Record<string, string> = {
  zoning: 'Use and zoning',
  intensity: 'Amount of building',
  'open-space': 'Open space',
  setback: 'Space around the building',
  height: 'Height',
  'high-rise': 'Tall and large buildings',
  overlay: 'Special local controls',
  parking: 'Parking and access',
  process: 'Approvals',
  envelope: 'Overall fit',
  other: 'Other',
};

const CATEGORY_ORDER = [
  'zoning',
  'height',
  'setback',
  'envelope',
  'intensity',
  'open-space',
  'high-rise',
  'parking',
  'overlay',
  'process',
  'other',
];

const LIMIT_PRIORITY = ['R11', 'R9', 'R10', 'R4', 'R8', 'R14', 'R20', 'R18', 'R19'];

function ruleNumber(row: ChecklistRow): number {
  return Number(row.ruleId.replace(/^[A-Z]+/, '')) || 0;
}

function sortRules(rows: ChecklistRow[]): ChecklistRow[] {
  const rank = (s: Status) => STATUS_ORDER.indexOf(s);
  return [...rows].sort((a, b) => rank(a.status) - rank(b.status) || ruleNumber(a) - ruleNumber(b));
}

function sourceVerification(sources: string[]): string {
  const levels = [...new Set(sources.map((source) => /\[([^\]]+)\]$/.exec(source)?.[1] ?? 'unverified'))];
  return levels.length === 1 ? levels[0]! : 'mixed verification';
}

function numericText(text: string): number | null {
  const match = /-?[\d,]+(?:\.\d+)?/.exec(text);
  if (!match) return null;
  const value = Number(match[0].replace(/,/g, ''));
  return Number.isFinite(value) ? value : null;
}

function compactNumbers(text: string): string {
  return text.replace(/-?\d[\d,]*(?:\.\d+)?/g, (token) => {
    const value = Number(token.replace(/,/g, ''));
    if (!Number.isFinite(value)) return token;
    const rounded = Math.abs(value % 1) < 0.000001 ? String(Math.round(value)) : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return token.includes(',') && Math.abs(value) >= 1000 ? rounded : rounded.replace(/,/g, '');
  });
}

function comparisonCase(row: ChecklistRow): { measured: string; limit: string; comparator: string } | null {
  let best: { measured: string; limit: string; comparator: string; margin: number } | null = null;
  for (const c of row.cases) {
    const comparator = /^([<>]=?)\s*/.exec(c.limit)?.[1];
    const measured = numericText(c.measured);
    const limit = numericText(c.limit);
    if (!comparator || measured === null || limit === null) continue;
    const margin = comparator.startsWith('>') ? measured - limit : limit - measured;
    if (!best || margin < best.margin) best = { measured: c.measured, limit: c.limit.replace(/^[<>]=?\s*/, ''), comparator, margin };
  }
  return best;
}

function comparisonText(row: ChecklistRow): string | null {
  const best = comparisonCase(row);
  if (!best) return null;
  const measured = compactNumbers(best.measured);
  const limit = compactNumbers(best.limit);
  return best.comparator.startsWith('>') ? measured + ' of at least ' + limit : measured + ' of max ' + limit;
}

const LIMIT_TITLE: Record<string, string> = {
  R4: 'Max floor area / FAR',
  R8: 'Residential open space',
  R9: 'Road setback',
  R10: 'Boundary clearance',
  R11: 'Height plane',
  R14: 'Fire-truck access',
  R18: 'Aviation height',
  R19: 'Special local controls',
  R20: 'Parking',
};

function plotAreaConservative(design: DesignView): number | null {
  const values = design.evaluation.areas.filter((v) => v.id === 'plotArea').map((v) => v.value_m2).filter((v): v is number => v !== null);
  return values.length > 0 ? Math.min(...values) : null;
}

function wholeFloorArea(value: number): string {
  return Math.round(value).toLocaleString('en-US') + ' m²';
}

function boundaryRangeNote(design: DesignView): string {
  const tolerance = design.evaluation.areas.find((v) => v.id === 'plotArea' && v.inputCase === 'nominal')?.tolerance;
  if (tolerance?.kind === 'absolute' && tolerance.unit === 'm' && tolerance.value > 0) {
    const value = tolerance.value.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return 'if the plot is at the small end of its ±' + value + ' m boundary range';
  }
  return 'if the plot is at the small end of its checked boundary range';
}

function cautiousFloorAreaMax(selected: DesignView, farLimit: number): string | null {
  const plotArea = plotAreaConservative(selected);
  return plotArea === null ? null : 'max about ' + wholeFloorArea(plotArea * farLimit) + ' ' + boundaryRangeNote(selected);
}

function limitNumberText(row: ChecklistRow, selected: DesignView): string {
  const comparison = comparisonText(row);
  if (!comparison) return row.required !== '—' ? 'Limit ' + compactNumbers(row.required) : 'No single numeric limit';
  if (row.ruleId === 'R11') return 'Tightest point ' + comparison + ' under the 2× road-distance height plane';
  if (row.ruleId !== 'R4') return comparison;
  const best = comparisonCase(row);
  const farLimit = best ? numericText(best.limit) : null;
  if (farLimit === null || plotAreaConservative(selected) === null) return 'FAR ' + comparison;
  const gfa = metricValue(selected, 'gfa') ?? best!.measured;
  const far = metricValue(selected, 'far') ?? compactNumbers(best!.measured);
  const maxFloorArea = cautiousFloorAreaMax(selected, farLimit);
  return 'FAR ' + far + ' of max ' + compactNumbers(best!.limit) + ' · floor area ' + gfa + ' · ' + maxFloorArea;
}

function roadIdFromInputToken(token: string): string | null {
  const parts = token.split('.');
  if (parts[0] === 'roads') return parts[1] ?? null;
  if (parts[0] === 'site' && parts[1] === 'roads') return parts[2] ?? null;
  if (parts[0] === 'datums') return parts.at(-1) ?? null;
  if (parts[0] === 'site' && parts[1] === 'datums') return parts.at(-1) ?? null;
  return null;
}

function friendlyInputToken(token: string): string {
  const road = roadIdFromInputToken(token);
  const roadSuffix = road ? ' for ' + road : '';
  if (token.includes('wholePlotInZone')) return 'whole-plot zone containment';
  if (token.includes('publicStatus')) return 'public-road status' + roadSuffix;
  if (token.includes('roadCrown')) return 'road crown height' + roadSuffix;
  if (token.includes('continuity')) return 'continuous road width' + roadSuffix;
  if (token.includes('.width')) return 'road width' + roadSuffix;
  if (token.includes('aviationHeightLimit')) return 'aviation height control';
  if (token.includes('specialControlArea')) return 'special control area status';
  if (token.startsWith('site.plot')) return 'plot boundary';
  if (token.startsWith('site.zone')) return 'zone check';
  if (token.startsWith('site.datums')) return 'site datum';
  return token.split('.').pop() ?? token;
}

function humanizeInputText(text: string): string {
  return text.replace(/\b(?:site|roads|datums)\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*/g, (token) => friendlyInputToken(token));
}

type Confirmer = 'Surveyor' | 'Authority' | 'Architect';
const CONFIRMER_ORDER: Confirmer[] = ['Surveyor', 'Authority', 'Architect'];
const AUTHORITY_RULES = new Set(['R1', 'R2', 'R3', 'R15', 'R18', 'R19', 'R24']);
const SURVEYOR_RULES = new Set(['R9', 'R10', 'R11', 'R23']);

function confirmer(row: ChecklistRow): Confirmer {
  if (AUTHORITY_RULES.has(row.ruleId)) return 'Authority';
  if (SURVEYOR_RULES.has(row.ruleId)) return 'Surveyor';
  return 'Architect';
}

function plainReason(row: ChecklistRow): string {
  if (row.displayLabel === NOT_EVALUATED_FOR_TYPE_LABEL) return 'This rule has not been encoded for the selected building type.';
  if (row.displayLabel === PARKING_UNVERIFIED_LABEL) return 'A physically validated parking layout has not been established yet.';
  if (row.status === 'Pass' && row.displayLabel === NOT_APPLICABLE_LABEL) return 'This requirement does not apply to this design.';
  if (row.status === 'Fail') return 'This design does not meet this requirement.';
  if (row.status === 'Conditional') {
    if (row.caps.length > 0) return 'This needs confirmation before it can be treated as clear.';
    return 'The answer can change with a measurement, interpretation or approval.';
  }
  if (row.status === 'Unknown') {
    if (row.missingInputs.length > 0) return 'Information is missing, so this cannot be decided yet.';
    return 'There is not enough checked information to decide this yet.';
  }
  return 'This design meets the requirement in the checked cases.';
}

function countsOf(rows: ChecklistRow[]): Record<Status, number> {
  const out: Record<Status, number> = { Pass: 0, Fail: 0, Conditional: 0, Unknown: 0 };
  for (const row of rows) out[row.status]++;
  return out;
}

function plain(row: ChecklistRow): string {
  return PLAIN_RULES[row.ruleId] ?? row.title;
}

function metricValue(design: DesignView, id: string): string | null {
  const metric = design.metrics.find((m) => m.id === id);
  return metric && metric.value !== '—' ? metric.value : null;
}

function RuleRow({ row }: { row: ChecklistRow }) {
  return (
    <li className={'builder-rule builder-rule--' + row.status.toLowerCase()} data-testid={'rule-' + row.ruleId}>
      <div className="builder-rule__line">
        <StatusBadge status={row.status} displayLabel={row.displayLabel} />
        <strong>{plain(row)}</strong>
        <span className="builder-rule__id">{row.ruleId}</span>
      </div>
      <p>{plainReason(row)}</p>
      {(row.required !== '—' || row.actual !== '—') && (
        <p className="builder-rule__numbers">
          {row.actual !== '—' ? 'Design ' + row.actual : ''}
          {row.actual !== '—' && row.required !== '—' ? ' · ' : ''}
          {row.required !== '—' ? 'Limit ' + row.required : ''}
        </p>
      )}
      {row.sources.length > 0 && (
        <details className="builder-rule__source">
          <summary>
            Source and legal detail · {sourceVerification(row.sources)}
          </summary>
          <div className="builder-rule__detail">
            {row.statement && <p><strong>Legal wording:</strong> {row.statement}</p>}
            <p><strong>Full result:</strong> {humanizeInputText(row.summary)}</p>
            {row.sources.map((source, index) => <p key={index}>{source}</p>)}
            {row.cases.length > 0 && (
              <details className="builder-rule__cases">
                <summary>Every checked interpretation and tolerance case ({row.cases.length})</summary>
                <ul>
                  {row.cases.map((c, i) => (
                    <li key={i}>{c.status}: {c.inputCase} · {c.interpretation} — {c.reason}</li>
                  ))}
                </ul>
              </details>
            )}
            {(row.tolerances.length > 0 || row.missingInputs.length > 0 || row.caps.length > 0) && (
              <details className="builder-rule__cases">
                <summary>Inputs, assumptions and unresolved checks</summary>
                <ul>
                  {[
                    ...row.tolerances.map((x) => humanizeInputText(x)),
                    ...row.missingInputs.map((x) => 'Missing: ' + friendlyInputToken(x)),
                    ...row.caps.map((x) => 'Check needed: ' + humanizeInputText(x)),
                  ].map((x, index) => <li key={index}>{x}</li>)}
                </ul>
              </details>
            )}
          </div>
        </details>
      )}
    </li>
  );
}

export function BuilderSummaryPanel({ selected, designs }: { selected: DesignView | null; designs: DesignView[] }) {
  const rows = selected?.checklist ?? [];
  const counts = countsOf(rows);
  const checking = useMemo(
    () => sortRules(rows.filter((row) => row.status === 'Conditional' || row.status === 'Unknown')),
    [rows],
  );
  const limiting = useMemo(() => {
    const priority = LIMIT_PRIORITY.map((id) => rows.find((row) => row.ruleId === id)).filter((row): row is ChecklistRow => Boolean(row));
    const failed = sortRules(rows.filter((row) => row.status === 'Fail'));
    const combined = [...failed, ...priority.filter((row) => !failed.some((f) => f.ruleId === row.ruleId))];
    return combined.slice(0, 4);
  }, [rows]);
  const metric = (id: string) => (selected ? metricValue(selected, id) : null);
  const recommended = recommendedDesign(designs);
  const recommendedGfa = recommended ? metricValue(recommended, 'gfa') : null;
  const recommendedUnits = recommended ? metricValue(recommended, 'units') : null;
  const recommendedDetail = recommendedGfa && recommendedUnits ? ' (' + recommendedGfa + ', ' + recommendedUnits + ' units)' : '';
  const checkingGroups = CONFIRMER_ORDER.map((who) => ({ who, rows: checking.filter((row) => confirmer(row) === who) })).filter((group) => group.rows.length > 0);
  const built: string[] = [];
  if (selected) {
    built.push('Concept: ' + selected.label);
    const storeys = metric('storeys');
    const units = metric('units');
    if (storeys && units) built.push(storeys + ' storeys · ' + units + ' homes');
    else if (storeys) built.push(storeys + ' storeys');
    else if (units) built.push(units + ' homes');
    const gfa = metric('gfa');
    const farRow = rows.find((row) => row.ruleId === 'R4');
    const farCase = farRow ? comparisonCase(farRow) : null;
    const farLimitNumber = farCase ? numericText(farCase.limit) : null;
    const maxFloorArea = farLimitNumber !== null ? cautiousFloorAreaMax(selected, farLimitNumber) : null;
    if (gfa) built.push(gfa + ' gross floor area' + (maxFloorArea ? ' · ' + maxFloorArea : ''));
    const far = metric('far');
    const farLimit = farCase ? compactNumbers(farCase.limit) : null;
    if (far) built.push('FAR ' + far + (farLimit ? ' of max ' + farLimit : ''));
    const height = metric('height');
    if (height) built.push('Height: ' + height);
    const stalls = metric('stalls');
    if (stalls) built.push(stalls.startsWith('Unverified') ? 'Parking: ' + stalls : stalls + ' physically validated parking stalls');
  }
  return (
    <section className="panel builder-panel" aria-label="Builder summary" data-testid="builder-summary">
      <header className="panel__head builder-panel__head">
        <div>
          <span className="eyebrow">PLAN FOR THE PLOT</span>
          <h2>What can be built here</h2>
        </div>
        {rows.length > 0 && <p className="muted">{counts.Pass} clear · {counts.Fail} fail · {counts.Conditional} need checking · {counts.Unknown} unknown</p>}
      </header>
      {!selected ? (
        <p className="empty">Pick a sample site or draw a plot. This summary fills in after a concept is checked.</p>
      ) : (
        <>
          {recommended && (
            <p className="builder-recommendation" data-testid="builder-recommendation">
              <strong>Recommended: {designShortName(recommended)}</strong> — Most floor area with no failed rules{recommendedDetail}.
              {selected.id !== recommended.id ? ' You’re viewing ' + designShortName(selected) + '.' : ''}
            </p>
          )}
          <div className="builder-grid">
          <section className="builder-card" aria-label="What can be built">
            <h3>What can be built</h3>
            <ul className="builder-plain-list" data-testid="builder-built">
              {built.map((x) => <li key={x}>{x}</li>)}
            </ul>
            <p className="hint">A concept, not a permit or the maximum legal entitlement.</p>
          </section>
          <section className="builder-card" aria-label="What limits it">
            <h3>What limits it</h3>
            {limiting.length === 0 ? (
              <p>No limiting rule is recorded yet.</p>
            ) : (
              <ul className="builder-plain-list" data-testid="builder-limits">
                {limiting.map((row) => (
                  <li key={row.ruleId}>
                    <strong>{LIMIT_TITLE[row.ruleId] ?? plain(row)}</strong>
                    <span className="builder-limit-number">{limitNumberText(row, selected)}</span>
                    <span className="builder-limit-note">{plain(row)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="builder-card" aria-label="What still needs checking">
            <h3>Still needs checking</h3>
            {checking.length === 0 ? (
              <p>No unresolved checks are recorded for this design.</p>
            ) : (
              <div className="builder-checking-groups" data-testid="builder-checking">
                {checkingGroups.map((group) => (
                  <section key={group.who} className="builder-checking-group">
                    <h4>{group.who} to confirm</h4>
                    <ul className="builder-plain-list">
                      {group.rows.slice(0, 2).map((row) => <li key={row.ruleId}><strong>{plain(row)}</strong></li>)}
                    </ul>
                    {group.rows.length > 2 && <p className="hint">+ {group.rows.length - 2} more in the rule details below.</p>}
                  </section>
                ))}
              </div>
            )}
          </section>
          </div>
        </>
      )}
    </section>
  );
}

export function BuilderRuleGroups({ rows }: { rows: ChecklistRow[] }) {
  const grouped = useMemo(() => {
    const map = new Map<string, ChecklistRow[]>();
    for (const row of rows) map.set(row.category, [...(map.get(row.category) ?? []), row]);
    const ordered: (readonly [string, ChecklistRow[]])[] = CATEGORY_ORDER.map((cat) => [cat, map.get(cat) ?? []] as const).filter(([, items]) => items.length > 0);
    for (const [cat, items] of map.entries()) if (!CATEGORY_ORDER.includes(cat)) ordered.push([cat, items]);
    return ordered;
  }, [rows]);
  if (rows.length === 0) return null;
  return (
    <section className="builder-groups" aria-label="Rule details grouped by topic" data-testid="builder-rule-groups">
      <h2>Rule details by topic</h2>
      <p className="hint">Plain language first. Open a compact citation for the legal wording and every checked case.</p>
      {grouped.map(([cat, items]) => (
        <details key={cat} className="builder-group" data-testid={'builder-group-' + cat}>
          <summary>
            <span>{CATEGORY_LABEL[cat] ?? cat}</span>
            <span className="muted">{items.filter((row) => row.status !== 'Pass').length} need attention · {items.length} rules</span>
          </summary>
          <ol>{sortRules(items).map((row) => <RuleRow key={row.ruleId} row={row} />)}</ol>
        </details>
      ))}
    </section>
  );
}

