import { useMemo, useState } from 'react';
import type { ChecklistRow, Status } from '../state/viewModel';
import { NOT_APPLICABLE_LABEL, StatusBadge, StatusLegend } from './StatusBadge';

const STATUSES: Status[] = ['Fail', 'Unknown', 'Conditional', 'Pass'];

const CATEGORY_LABEL: Record<string, string> = {
  zoning: 'Zoning and use',
  intensity: 'Floor area and intensity',
  'open-space': 'Open space',
  setback: 'Setbacks',
  height: 'Height',
  'high-rise': 'High-rise requirements',
  overlay: 'Overlays',
  parking: 'Parking',
  process: 'Approvals and process',
  envelope: 'Envelope',
  other: 'Other',
};

function counts(rows: ChecklistRow[]): Record<Status, number> {
  const out: Record<Status, number> = { Pass: 0, Fail: 0, Conditional: 0, Unknown: 0 };
  for (const r of rows) out[r.status]++;
  return out;
}

function List({ label, items, empty }: { label: string; items: string[]; empty: string }) {
  return (
    <div className="row__list">
      <span className="row__list-label">{label}</span>
      {items.length === 0 ? <span className="muted">{empty}</span> : <ul>{[...new Set(items)].map((t) => <li key={t}>{t}</li>)}</ul>}
    </div>
  );
}

function Cases({ row }: { row: ChecklistRow }) {
  if (row.cases.length === 0) return null;
  return (
    <details className="cases" data-testid={`cases-${row.ruleId}`}>
      <summary>All {row.cases.length} checked cases (every interpretation × tolerance bound)</summary>
      <table>
        <thead>
          <tr><th scope="col">Interpretation</th><th scope="col">Input bound</th><th scope="col">Status</th><th scope="col">Design</th><th scope="col">Limit</th><th scope="col">Why</th></tr>
        </thead>
        <tbody>
          {row.cases.map((c, i) => (
            <tr key={i}>
              <td>{c.interpretation}</td>
              <td>{c.inputCase}</td>
              <td><StatusBadge status={c.status} /></td>
              <td className="num">{c.measured}</td>
              <td className="num">{c.limit}</td>
              <td>{c.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Row({ r }: { r: ChecklistRow }) {
  return (
    <li className={`row row--${r.status.toLowerCase()}`} data-testid={`rule-${r.ruleId}`}>
      <div className="row__head">
        <StatusBadge status={r.status} displayLabel={r.displayLabel} />
        <span className="row__id">{r.ruleId}</span>
        <span className="row__title">{r.title}</span>
        {r.displayLabel && !(r.status === 'Pass' && r.displayLabel === NOT_APPLICABLE_LABEL) && <span className="row__label" data-testid={`label-${r.ruleId}`}>{r.displayLabel}</span>}
      </div>
      {r.statement && <p className="row__statement">{r.statement}</p>}
      <p className="row__summary">{r.summary}</p>
      {(r.required !== '—' || r.actual !== '—' || r.governing) && (
        <dl className="row__values">
          <div><dt>Required</dt><dd>{r.required}</dd></div>
          <div><dt>Design</dt><dd>{r.actual}</dd></div>
          {r.governing && <div><dt>Governing case</dt><dd>{r.governing}</dd></div>}
        </dl>
      )}
      <List label="Inputs" items={r.tolerances} empty="No inputs disclosed" />
      <List label="Source" items={r.sources} empty="No legal source recorded" />
      {r.caps.length > 0 && <List label="Why not Pass" items={r.caps} empty="" />}
      {r.missingInputs.length > 0 && <List label="Missing inputs" items={r.missingInputs} empty="" />}
      <Cases row={r} />
    </li>
  );
}

export function Checklist({ rows, emptyMessage, title = 'Rule checklist' }: { rows: ChecklistRow[]; emptyMessage: string; title?: string }) {
  const [filter, setFilter] = useState<Status | 'All'>('All');
  const c = counts(rows);
  const groups = useMemo(() => {
    const shown = filter === 'All' ? rows : rows.filter((r) => r.status === filter);
    const map = new Map<string, ChecklistRow[]>();
    for (const r of shown) map.set(r.category, [...(map.get(r.category) ?? []), r]);
    return [...map.entries()];
  }, [rows, filter]);

  return (
    <section className="panel checklist" aria-label="Rule checklist">
      <header className="panel__head">
        <h2 data-testid="checklist-title">{title}</h2>
        <p className="muted" data-testid="checklist-summary">
          {c.Pass} pass · {c.Fail} fail · {c.Conditional} conditional · {c.Unknown} unknown
        </p>
      </header>
      {rows.length > 0 && (
        <div className="filters" role="group" aria-label="Filter by status">
          {(['All', ...STATUSES] as const).map((s) => (
            <button
              key={s}
              type="button"
              className="chip"
              aria-pressed={filter === s}
              data-testid={`filter-${s}`}
              onClick={() => setFilter(s)}
            >
              {s} {s === 'All' ? rows.length : c[s]}
            </button>
          ))}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="empty" data-testid="checklist-empty">{emptyMessage}</p>
      ) : groups.length === 0 ? (
        <p className="empty">No rules with status {filter}.</p>
      ) : (
        groups.map(([cat, items]) => (
          <section key={cat} className="group" data-testid={`group-${cat}`}>
            <h3>{CATEGORY_LABEL[cat] ?? cat} <span className="muted">({items.length})</span></h3>
            <ol className="checklist__rows">{items.map((r) => <Row key={r.ruleId} r={r} />)}</ol>
          </section>
        ))
      )}
      <details className="legend-wrap">
        <summary>What the statuses mean</summary>
        <StatusLegend />
      </details>
    </section>
  );
}
