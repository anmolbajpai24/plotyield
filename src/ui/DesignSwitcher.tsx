import { useFeasibility } from '../state/store';
import { StatusBadge } from './StatusBadge';
import type { DetailTab } from './WorkspaceDetails';

export function DesignSwitcher({ openDetail }: { openDetail: (tab: DetailTab) => void }) {
  const { result, selectDesign, generation } = useFeasibility();
  return (
    <section className="design-switcher" aria-label="Switch concept design">
      <div className="switcher-heading">
        <div>
          <span className="eyebrow">03 / DESIGN OPTIONS</span>
          <h2>Same plot. Different possibilities.</h2>
        </div>
        <button className="text-button" onClick={() => openDetail('compare')}>
          Full comparison ↗
        </button>
      </div>
      {generation.status !== 'idle' && (
        <p className="switcher-status" role="status">
          {generation.status === 'updating'
            ? 'Updating for the new site… Previous designs are greyed out.'
            : 'Update failed. These designs are from the previous site.'}{' '}
          <button className="text-button" onClick={() => openDetail('activity')}>
            View activity →
          </button>
        </p>
      )}
      {generation.stoppedEarly && (
        <p className="switcher-status">
          Search stopped early; a larger design may fit.{' '}
          <button className="text-button" onClick={() => openDetail('activity')}>
            Details →
          </button>
        </p>
      )}
      {result.designs.length === 0 ? (
        <div className="switcher-empty">
          <span className="empty-concept" aria-hidden="true">
            A / B / C
          </span>
          <p>
            {generation.status === 'updating'
              ? 'Generating concepts for your plot…'
              : 'Start with a sample site above, or draw your own plot.'}
            <span>Concepts will appear here with floor area, storeys and rule status.</span>
          </p>
          <button className="button" onClick={() => openDetail('activity')}>
            Generation details
          </button>
        </div>
      ) : (
        <div className="concept-cards">
          {result.designs.map((d) => (
            <button
              key={d.id}
              className="concept-card"
              aria-pressed={d.id === result.selectedDesignId}
              data-testid={`concept-switch-${d.id}`}
              onClick={() => selectDesign(d.id)}
            >
              <span className="concept-card__icon" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span className="concept-card__body">
                <span className="concept-card__top">
                  <strong>{d.label}</strong>
                  <span aria-hidden="true">{d.id === result.selectedDesignId ? '●' : '○'}</span>
                </span>
                <span className="concept-card__metrics">
                  {d.metrics.find((m) => m.id === 'gfa')?.value ?? '—'}{' '}
                  <span>· {d.metrics.find((m) => m.id === 'storeys')?.value ?? '—'} storeys</span>
                </span>
                <span className="concept-card__bottom">
                  <StatusBadge status={d.overall} />
                  <span>
                    {d.counts.Fail} fail · {d.counts.Conditional + d.counts.Unknown} unresolved
                  </span>
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
