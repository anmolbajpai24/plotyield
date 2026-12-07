import { useFeasibility } from '../state/store';
import { StatusBadge } from './StatusBadge';
import { visibleNotes } from './DesignComparison';
import type { DetailTab } from './WorkspaceDetails';

export function DesignSwitcher({ openDetail }: { openDetail: (tab: DetailTab) => void }) {
  const { result, selectDesign, generation, site } = useFeasibility();
  const completedEmpty = generation.status === 'idle' && generation.runs > 0 && !!site.plot && result.inputErrors.length === 0;
  // Time-budget notes are internal and never shown (the best valid designs are shown as they are).
  const notes = visibleNotes(generation.notes);
  const noDiagnostic = notes.find((n) => n.startsWith('No diagnostic design is shown:'));
  const missingA = !result.designs.some((d) => d.id === 'concept-A')
    ? notes.find((n) => n.startsWith('Concept A: '))
    : undefined;
  const emptyTitle =
    generation.status === 'updating'
      ? 'Generating concepts for your plot…'
      : generation.status === 'error'
        ? 'The concept search could not finish.'
        : !site.plot
          ? 'Start with a sample site above, or draw your own plot.'
          : result.inputErrors.length
            ? 'Complete the site inputs to generate concepts.'
            : generation.runs > 0
              ? 'No preset design fits these inputs.'
              : 'Site loaded. Preparing the concept search.';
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
      {result.designs.length === 0 ? (
        <div className="switcher-empty">
          <span className="empty-concept" aria-hidden="true">
            A / B / C
          </span>
          <p>
            {emptyTitle}
            <span data-testid="concept-empty-reason">
              {site.plot && generation.status !== 'updating'
                ? (completedEmpty
                  ? noDiagnostic ?? 'This search is not proof the plot is unbuildable. Smaller footprints or different parking layouts may fit.'
                  : result.inputErrors[0] ?? notes[0] ??
                  'Review the current site inputs and generation details.')
                : 'Concepts will appear here with floor area, storeys and rule status.'}
            </span>
          </p>
          <button className="button" onClick={() => openDetail('activity')}>
            {completedEmpty ? 'Why no fit?' : 'Generation details'}
          </button>
        </div>
      ) : (
        <>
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
                <span className={`concept-card__metrics${d.metrics.some((m) => m.id === 'floorSplit') ? ' concept-card__metrics--split' : ''}`} data-testid={`card-area-${d.id}`}>
                  {d.metrics.find((m) => m.id === 'floorSplit')?.value ?? d.metrics.find((m) => m.id === 'gfa')?.value ?? '—'}{' '}
                  <span>· {d.metrics.find((m) => m.id === 'storeys')?.value ?? '—'} storeys</span>
                </span>
                {d.metrics.find((m) => m.id === 'yieldLimit' && m.value !== '—') && (
                  <span className="concept-card__limit" data-testid={`yield-limit-${d.id}`}>
                    {d.metrics.find((m) => m.id === 'yieldLimit')!.value}
                    {d.metrics.find((m) => m.id === 'roadCap') && <>. {d.metrics.find((m) => m.id === 'roadCap')!.value}</>}
                  </span>
                )}
                {d.metrics.find((m) => m.id === 'whyLower') && !d.metrics.find((m) => m.id === 'stoppedBy') && (
                  <span className="concept-card__why" data-testid={`why-lower-${d.id}`}>
                    Why lower: {d.metrics.find((m) => m.id === 'whyLower')!.value}
                  </span>
                )}
                {d.metrics.find((m) => m.id === 'stoppedBy') && (
                  <span className="concept-card__why" data-testid={`stopped-by-${d.id}`}>
                    Stopped by: {d.metrics.find((m) => m.id === 'stoppedBy')!.value}
                  </span>
                )}
                {d.design.conditions?.find((c) => c.id === 'parking-failed') && (
                  <span className="concept-card__parking" data-testid={`parking-failed-${d.id}`}>
                    <strong>Parking = Fail</strong>{' '}
                    {d.design.conditions.find((c) => c.id === 'parking-failed')!.text.replace(/^Parking = Fail\. /, '')}
                  </span>
                )}
                <span className="concept-card__bottom">
                  <StatusBadge status={d.overall} />
                  <span>
                    {d.counts.Fail} fail · {d.counts.Conditional + d.counts.Unknown} unresolved
                  </span>
                </span>
              </span>
            </button>
          ))}
          {generation.tower === 'calculating' && !result.designs.some((d) => d.id === 'concept-tower') && (
            <div className="concept-card concept-card--pending" role="status" data-testid="tower-calculating">
              <span className="concept-card__body">
                <span className="concept-card__top">
                  <strong>Maximum-yield option</strong>
                </span>
                <span className="concept-card__metrics">Calculating…</span>
              </span>
            </div>
          )}
        </div>
        {missingA && (
          <p className="switcher-status" data-testid="concept-a-reason">
            {missingA.replace(/^Concept A: /, '')}{' '}
            <button className="text-button" onClick={() => openDetail('activity')}>
              Details →
            </button>
          </p>
        )}
        </>
      )}
    </section>
  );
}
