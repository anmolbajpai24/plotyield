import type { ChecklistRow, Status } from '../state/viewModel';
import { StatusBadge, StatusLegend } from './StatusBadge';

function counts(rows: ChecklistRow[]): Record<Status, number> {
  const out: Record<Status, number> = { Pass: 0, Fail: 0, Conditional: 0, Unknown: 0 };
  for (const r of rows) out[r.status]++;
  return out;
}

function List({ label, items, empty }: { label: string; items: string[]; empty: string }) {
  return (
    <div className="row__list">
      <span className="row__list-label">{label}</span>
      {items.length === 0 ? <span className="muted">{empty}</span> : <ul>{items.map((t) => <li key={t}>{t}</li>)}</ul>}
    </div>
  );
}

export function Checklist({ rows, emptyMessage }: { rows: ChecklistRow[]; emptyMessage: string }) {
  const c = counts(rows);
  return (
    <section className="panel checklist" aria-label="Rule checklist">
      <header className="panel__head">
        <h2>Rule checklist</h2>
        <p className="muted" data-testid="checklist-summary">
          {c.Pass} pass · {c.Fail} fail · {c.Conditional} conditional · {c.Unknown} unknown
        </p>
      </header>
      {rows.length === 0 ? (
        <p className="empty" data-testid="checklist-empty">{emptyMessage}</p>
      ) : (
        <ol className="checklist__rows">
          {rows.map((r) => (
            <li key={r.ruleId} className={`row row--${r.status.toLowerCase()}`} data-testid={`rule-${r.ruleId}`}>
              <div className="row__head">
                <StatusBadge status={r.status} />
                <span className="row__id">{r.ruleId}</span>
                <span className="row__title">{r.title}</span>
                {r.displayLabel && <span className="row__label" data-testid={`label-${r.ruleId}`}>{r.displayLabel}</span>}
              </div>
              <p className="row__summary">{r.summary}</p>
              <dl className="row__values">
                <div><dt>Required</dt><dd>{r.required}</dd></div>
                <div><dt>Design</dt><dd>{r.actual}</dd></div>
                {r.governing && <div><dt>Governing case</dt><dd>{r.governing}</dd></div>}
              </dl>
              <List label="Inputs" items={r.tolerances} empty="No inputs disclosed" />
              <List label="Source" items={r.sources} empty="No legal source recorded" />
              {r.caps.length > 0 && <List label="Why not Pass" items={r.caps} empty="" />}
              {r.missingInputs.length > 0 && <List label="Missing inputs" items={r.missingInputs} empty="" />}
            </li>
          ))}
        </ol>
      )}
      <details className="legend-wrap">
        <summary>What the statuses mean</summary>
        <StatusLegend />
      </details>
    </section>
  );
}
