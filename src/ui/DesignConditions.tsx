import { useFeasibility } from '../state/store';

/**
 * Notes the selected design declares about itself (contract v3 `conditions`), e.g. transfer beams or an
 * estimated walking distance. Shown beside the results as information only: no rule reads them and
 * no status depends on them.
 */
export function DesignConditions() {
  const result = useFeasibility((s) => s.result);
  const d = result.designs.find((x) => x.id === result.selectedDesignId) ?? null;
  const conditions = d?.design.conditions ?? [];
  if (!d || conditions.length === 0) return null;
  return (
    <section className="panel" aria-label="Design conditions" data-testid="design-conditions">
      <header className="panel__head"><h2>Conditions declared by {d.label}</h2></header>
      <p className="hint">Stated by the design. No rule reads these and no result depends on them.</p>
      <ul>
        {conditions.map((c) => (
          <li key={c.id} data-testid={`condition-${c.id}`}>
            {c.text}
            {c.ruleIds && c.ruleIds.length > 0 && <span className="muted"> (see {c.ruleIds.join(', ')})</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
