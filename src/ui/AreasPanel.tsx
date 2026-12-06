import { rules } from '../engine';
import { areaRows } from '../state/areasView';
import type { AreaMeasureValue } from '../contracts/engine';
import { StatusBadge } from './StatusBadge';

/**
 * Legal area measures, kept separate: each has its own definition, legal source, inclusions and
 * exclusions, and status. A generic "floor area" is never shown or reused across tests.
 */
export function AreasPanel({ values, designLabel }: { values: AreaMeasureValue[]; designLabel: string | null }) {
  const rows = areaRows(rules.areaMeasures, values);
  return (
    <section className="panel areas" aria-label="Legal area measures" data-testid="areas-panel">
      <header className="panel__head">
        <h2>Legal area measures{designLabel ? `: ${designLabel}` : ''}</h2>
      </header>
      {values.length === 0 && (
        <p className="hint" data-testid="areas-empty">
          Each law measures area its own way, so each measure is listed separately. Values appear once a concept design is checked.
        </p>
      )}
      <table className="areas__table">
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">Value</th>
            <th scope="col">Across readings and tolerances</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} data-testid={`area-${r.id}`}>
              <th scope="row">
                <div className="areas__label">{r.label}</div>
                <details className="areas__def">
                  <summary>Definition and source</summary>
                  <p>{r.definition}</p>
                  <p className="muted">Source: {r.source}</p>
                  {r.includes.length > 0 && <p><strong>Counts:</strong> {r.includes.join('; ')}</p>}
                  {r.excludes.length > 0 && <p><strong>Does not count:</strong> {r.excludes.join('; ')}</p>}
                  {r.notes.map((n, i) => <p key={`${i}-${n}`} className="muted">{n}</p>)}
                </details>
              </th>
              <td className="num">{r.nominal}</td>
              <td className="num">{r.range ?? '—'}{r.tolerance ? <div className="muted">{r.tolerance}</div> : null}</td>
              <td>{r.status ? <StatusBadge status={r.status} /> : <span className="muted">no design</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
