import { useMemo } from 'react';
import type { ChecklistRow, Status } from '../state/viewModel';
import { NOT_EVALUATED_FOR_TYPE_LABEL, PARKING_UNVERIFIED_LABEL } from '../contracts/engine';
import type { DesignView } from '../state/designsView';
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
            <p><strong>Full result:</strong> {row.summary}</p>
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
                  {[...row.tolerances, ...row.missingInputs.map((x) => 'Missing: ' + x), ...row.caps.map((x) => 'Check needed: ' + x)].map((x) => <li key={x}>{x}</li>)}
                </ul>
              </details>
            )}
          </div>
        </details>
      )}
    </li>
  );
}

export function BuilderSummaryPanel({ selected }: { selected: DesignView | null }) {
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
  const built: string[] = [];
  if (selected) {
    built.push('Concept: ' + selected.label);
    const storeys = metric('storeys');
    const units = metric('units');
    if (storeys && units) built.push(storeys + ' storeys · ' + units + ' homes');
    else if (storeys) built.push(storeys + ' storeys');
    else if (units) built.push(units + ' homes');
    const gfa = metric('gfa');
    if (gfa) built.push(gfa + ' gross floor area');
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
                    <strong>{plain(row)}</strong>
                    {row.required !== '—' ? ' — limit ' + row.required : ''}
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
              <ul className="builder-plain-list" data-testid="builder-checking">
                {checking.slice(0, 4).map((row) => <li key={row.ruleId}><strong>{plain(row)}</strong> — {plainReason(row)}</li>)}
              </ul>
            )}
          </section>
        </div>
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

