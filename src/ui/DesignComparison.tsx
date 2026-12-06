import { regenerateNow } from '../state/generation';
import { useFeasibility } from '../state/store';
import type { Status } from '../state/viewModel';
import { StatusBadge } from './StatusBadge';

const STATUSES: Status[] = ['Pass', 'Fail', 'Conditional', 'Unknown'];

/**
 * Concept designs side by side: headline figures, status counts and every rule's status per
 * design. Choosing a design fills the checklist and the area panel with its results.
 */
/** Why the designs on screen may not match the site, or what the generator reported. */
export function GenerationStatus() {
  const g = useFeasibility((st) => st.generation);
  const auto = useFeasibility((st) => st.autoGenerate);
  return (
    <div className="gen" data-testid="generation" data-status={g.status} data-runs={g.runs}>
      {g.status === 'updating' && <p className="stale-banner" role="status" data-testid="generation-updating">Updating for the new site… The designs below are from the previous site and are greyed out.</p>}
      {g.status === 'error' && <p className="stale-banner stale-banner--error" role="alert" data-testid="generation-error">Designs could not be updated for the new site; those below are from the previous site.</p>}
      <button type="button" className="button" data-testid="generate-designs" onClick={regenerateNow} disabled={g.status === 'updating'}>
        {g.status === 'updating' ? 'Updating…' : 'Regenerate now'}
      </button>
      <p className="hint">{auto ? 'Designs regenerate automatically after you edit the site.' : 'Automatic regeneration is off.'}</p>
      <p className="hint" data-testid="generation-readings-note">
        Designs are sized for the readings selected under Interpretations, and regenerate when you change them.
      </p>
      {g.stoppedEarly && (
        <p className="stale-banner stale-banner--warn" role="status" data-testid="generation-stopped-early">
          The design search stopped early at its time budget, so a larger design may fit. This result depends on the speed of this machine.
        </p>
      )}
      {g.notes.length > 0 && <ul className="env__notes" data-testid="generate-notes">{g.notes.map((m, i) => <li key={`${i}-${m}`}>{m}</li>)}</ul>}
    </div>
  );
}

export function DesignComparison({ showGeneration = true }: { showGeneration?: boolean } = {}) {
  const designs = useFeasibility((s) => s.result.designs);
  const selectedId = useFeasibility((s) => s.result.selectedDesignId);
  const selectDesign = useFeasibility((s) => s.selectDesign);
  const notes = useFeasibility((s) => s.generation.notes);
  const stoppedEarly = useFeasibility((s) => s.generation.stoppedEarly);
  // The generator names the concept in its note ("Concept C: search stopped early...").
  const stoppedFor = new Set(stoppedEarly ? notes.flatMap((n) => { const m = /^Concept ([A-Z]): search stopped early/.exec(n); return m ? [`concept-${m[1]}`] : []; }) : []);

  if (designs.length === 0) {
    return (
      <section className="panel" aria-label="Concept designs" data-testid="designs-panel">
        <header className="panel__head"><h2>Concept designs</h2></header>
        <p className="empty" data-testid="designs-empty">
          Concept designs for this plot are compared here, each checked against every rule.
        </p>
        {showGeneration && <GenerationStatus />}
      </section>
    );
  }

  const ruleIds = designs[0]!.checklist.map((r) => r.ruleId);
  const metricIds = designs[0]!.metrics.map((m) => m.id);

  return (
    <section className="panel designs" aria-label="Concept designs" data-testid="designs-panel">
      {showGeneration && <GenerationStatus />}
      <header className="panel__head"><h2>Concept designs compared</h2></header>
      <div className="designs__scroll">
        <table className="designs__table">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Item</span></th>
              {designs.map((d) => (
                <th key={d.id} scope="col" className={d.id === selectedId ? 'designs__col--selected' : ''}>
                  <div className="designs__name">{d.label}</div>
                  {stoppedFor.has(d.id) && <div className="stale-banner stale-banner--warn" data-testid={`stopped-early-${d.id}`}>Search stopped early at the time budget; a larger design may fit.</div>}
                  <StatusBadge status={d.overall} />
                  <div>
                    <button
                      type="button"
                      className="chip"
                      aria-pressed={d.id === selectedId}
                      data-testid={`design-select-${d.id}`}
                      onClick={() => selectDesign(d.id)}
                    >
                      {d.id === selectedId ? 'Shown in checklist' : 'Show in checklist'}
                    </button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metricIds.map((mid) => (
              <tr key={mid}>
                <th scope="row">{designs[0]!.metrics.find((m) => m.id === mid)!.label}</th>
                {designs.map((d) => (
                  <td key={d.id} className="num" data-testid={`design-${d.id}-${mid}`}>{d.metrics.find((m) => m.id === mid)?.value ?? '—'}</td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row">Rule results</th>
              {designs.map((d) => (
                <td key={d.id} className="num" data-testid={`design-${d.id}-counts`}>
                  {STATUSES.map((s) => `${d.counts[s]} ${s.toLowerCase()}`).join(' · ')}
                </td>
              ))}
            </tr>
            <tr className="designs__divider"><th scope="row" colSpan={designs.length + 1}>Rule by rule</th></tr>
            {ruleIds.map((rid) => {
              const title = designs[0]!.checklist.find((r) => r.ruleId === rid)!.title;
              return (
                <tr key={rid} data-testid={`design-rule-${rid}`}>
                  <th scope="row"><span className="row__id">{rid}</span> {title}</th>
                  {designs.map((d) => {
                    const row = d.checklist.find((r) => r.ruleId === rid);
                    return <td key={d.id}>{row ? <StatusBadge status={row.status} displayLabel={row.displayLabel} /> : '—'}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
