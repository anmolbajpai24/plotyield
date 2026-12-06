import { useState } from 'react';
import { rules } from '../engine';
import { generateConcepts } from '../engine/designs/generate';
import { toSiteInput } from '../state/engineAdapter';
import { useFeasibility } from '../state/store';
import type { Status } from '../state/viewModel';
import { StatusBadge } from './StatusBadge';

const STATUSES: Status[] = ['Pass', 'Fail', 'Conditional', 'Unknown'];

/**
 * Concept designs side by side: headline figures, status counts and every rule's status per
 * design. Choosing a design fills the checklist and the area panel with its results.
 */
function Generator({ label, msg, setMsg }: { label: string; msg: string[]; setMsg: (m: string[]) => void }) {
  const site = useFeasibility((s) => s.site);
  const [busy, setBusy] = useState(false);
  const run = () => {
    const si = toSiteInput(site);
    if (!si) return setMsg(['The site is incomplete: set a plot, zone and fronting road first.']);
    setBusy(true);
    // Let the button repaint before the (synchronous) generator runs.
    setTimeout(() => {
      try {
        const c = generateConcepts(si, rules);
        useFeasibility.getState().setDesigns(c.designs);
        setMsg([
          ...c.notes,
          ...(c.complete ? [] : [`Not placed: ${c.unplaced.join('; ')}. Designs are incomplete.`]),
          ...(c.designs.length === 0 ? ['No concept design fits this site.'] : []),
        ]);
      } catch (e) {
        setMsg([`The concept generator failed: ${(e as Error).message}`]);
      } finally {
        setBusy(false);
      }
    }, 20);
  };
  return (
    <div>
      <button type="button" className="button" data-testid="generate-designs" onClick={run} disabled={busy}>
        {busy ? 'Generating…' : label}
      </button>
      <p className="hint">Generated for the site as it is now. After you change the plot or roads, generate again.</p>
      {msg.length > 0 && <ul className="env__notes" data-testid="generate-notes">{msg.map((m) => <li key={m}>{m}</li>)}</ul>}
    </div>
  );
}

export function DesignComparison() {
  // Held here, not in Generator: the panel switches layout when designs appear and Generator remounts.
  const [msg, setMsg] = useState<string[]>([]);
  const designs = useFeasibility((s) => s.result.designs);
  const selectedId = useFeasibility((s) => s.result.selectedDesignId);
  const selectDesign = useFeasibility((s) => s.selectDesign);

  if (designs.length === 0) {
    return (
      <section className="panel" aria-label="Concept designs" data-testid="designs-panel">
        <header className="panel__head"><h2>Concept designs</h2></header>
        <p className="empty" data-testid="designs-empty">
          Concept designs for this plot are compared here, each checked against every rule.
        </p>
        <Generator label="Generate concept designs" msg={msg} setMsg={setMsg} />
      </section>
    );
  }

  const ruleIds = designs[0]!.checklist.map((r) => r.ruleId);
  const metricIds = designs[0]!.metrics.map((m) => m.id);

  return (
    <section className="panel designs" aria-label="Concept designs" data-testid="designs-panel">
      <Generator label="Regenerate concept designs" msg={msg} setMsg={setMsg} />
      <header className="panel__head"><h2>Concept designs compared</h2></header>
      <div className="designs__scroll">
        <table className="designs__table">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Item</span></th>
              {designs.map((d) => (
                <th key={d.id} scope="col" className={d.id === selectedId ? 'designs__col--selected' : ''}>
                  <div className="designs__name">{d.label}</div>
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
