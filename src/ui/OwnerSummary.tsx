import { useFeasibility } from '../state/store';
import { formatNumber } from '../state/format';
import { StatusBadge } from './StatusBadge';
import type { DetailTab } from './WorkspaceDetails';
import { designShortName, recommendedDesign } from '../state/designsView';

export function OwnerSummary({
  openDetail,
  stale,
}: {
  openDetail: (tab: DetailTab) => void;
  stale: boolean;
}) {
  const { result, site, generation } = useFeasibility();
  const selected = result.designs.find((d) => d.id === result.selectedDesignId);
  const metric = (id: string) => selected?.metrics.find((m) => m.id === id)?.value ?? '—';
  const status = stale || result.inputErrors.length || !selected ? 'Unknown' : selected.overall;
  const statusText = stale
    ? 'Updating the designs…'
    : result.inputErrors.length
      ? 'Complete the site inputs'
      : !selected
        ? !site.plot
          ? 'Choose a site to begin'
          : generation.status === 'updating'
            ? 'Generating concepts…'
            : 'No evaluated concept yet'
        : selected.counts.Fail > 0
          ? 'Selected design has failed checks'
          : selected.counts.Conditional + selected.counts.Unknown > 0
            ? 'No encoded rule fails; ' + String(selected.counts.Conditional + selected.counts.Unknown) + ' checks still need confirmation'
            : 'No encoded rule fails; all encoded checks pass';
  const recommended = recommendedDesign(result.designs);
  const recommendedGfa = recommended?.metrics.find((m) => m.id === 'gfa')?.value ?? null;
  const recommendedUnits = recommended?.metrics.find((m) => m.id === 'units')?.value ?? null;
  const recommendationDetail = recommendedGfa && recommendedUnits ? ' (' + recommendedGfa + ', ' + recommendedUnits + ' units)' : '';
  const recommendationReason = recommended ? 'Most floor area with no failed rules' + recommendationDetail + '.' : '';
  const viewingOther = selected && recommended && selected.id !== recommended.id;
  const recommendationVerdict = stale
    ? 'Comparing updated designs…'
    : recommended
      ? viewingOther && selected
        ? 'You’re viewing ' + designShortName(selected) + '. Recommended: ' + designShortName(recommended)
        : 'Recommended: ' + designShortName(recommended)
      : result.designs.length > 0
        ? 'No concept without failed checks'
        : 'Compare the possibilities';
  return (
    <aside className="owner-summary" aria-label="Owner summary">
      <div className="summary-intro">
        <span className="eyebrow">YOUR FEASIBILITY, AT A GLANCE</span>
        <h2>
          From plot
          <br />
          to possibility.
        </h2>
        <p>Four questions. One workspace.</p>
      </div>
      <section className="summary-step">
        <span className="step-number">01</span>
        <h3>Is it buildable?</h3>
        <StatusBadge status={status} />
        <p className="summary-verdict" role="status">
          {statusText}
        </p>
        <p className="summary-note">
          {selected && !stale
            ? `${selected.counts.Pass} pass · ${selected.counts.Fail} fail · ${selected.counts.Conditional} conditional · ${selected.counts.Unknown} unknown`
            : 'Draw a plot or choose a sample site on the map.'}
        </p>
        {result.inputErrors.length > 0 && site.plot && (
          <button className="text-button" onClick={() => openDetail('site')}>
            {result.inputErrors.length} input issues to resolve →
          </button>
        )}
      </section>
      <section className={`summary-step${stale ? ' is-stale' : ''}`}>
        <span className="step-number">02</span>
        <h3>How much can I build?</h3>
        <dl className="headline-metrics">
          <div>
            {selected?.metrics.some((m) => m.id === 'floorSplit') ? (
              <>
                <dt>Floor area</dt>
                <dd className="headline-split" data-testid="summary-floor-split">{metric('floorSplit')}</dd>
              </>
            ) : (
              <>
                <dt>Plan gross floor area</dt>
                <dd>{metric('gfa')}</dd>
              </>
            )}
          </div>
          <div className="metric-pair">
            <div>
              <dt>Storeys</dt>
              <dd>{metric('storeys')}</dd>
            </div>
            <div>
              <dt>Plan FAR</dt>
              <dd>{metric('far')}</dd>
            </div>
          </div>
        </dl>
        <p className="summary-note">
          {selected
            ? 'Selected concept, not the maximum entitlement.'
            : 'Capacity appears after designs are generated.'}
        </p>
        <button className="text-button" onClick={() => openDetail('areas')}>
          All area measures →
        </button>
      </section>
      <section className="summary-step">
        <span className="step-number">03</span>
        <h3>Which design is best?</h3>
        <p className="summary-verdict">
          {recommendationVerdict}
        </p>
        <p className="summary-note">
          {!stale && recommended
            ? recommendationReason + ' Unresolved checks still apply.'
            : 'Switch concepts below the map. Full metrics are one click away.'}
        </p>
        <button className="text-button" onClick={() => openDetail('compare')}>
          Compare every metric →
        </button>
      </section>
      <section className="summary-step">
        <span className="step-number">04</span>
        <h3>What limits it?</h3>
        <p className="summary-note">
          {selected
            ? `${selected.checklist.filter((r) => r.status !== 'Pass').length} checks need attention. Inspect their limits, evidence and interpretations.`
            : 'Setbacks, height, fire access and parking shape the result.'}
        </p>
        <button className="text-button" onClick={() => openDetail('summary')}>
          Inspect rules & envelope →
        </button>
      </section>
      {site.plot && (
        <div className="summary-provenance">
          <strong>Boundary · {site.plotProvenance?.source ?? 'unknown source'}</strong>
          <span>
            ±{site.plotTolerance?.value ?? '?'} m · {site.plotTolerance?.basis ?? 'tolerance not known'}
          </span>
          {site.roads.map((r) => (
            <span key={r.id}>
              {r.name ?? 'Road'}: {r.width.value ?? '?'} ±{r.width.tolerance.value} m ·{' '}
              {r.width.provenance.source}
            </span>
          ))}
          <button className="text-button" onClick={() => openDetail('site')}>
            Input evidence →
          </button>
        </div>
      )}
      {result.envelope?.plotArea_m2 != null && (
        <p className="summary-plot">Plot area · {formatNumber(result.envelope.plotArea_m2, 'm2')}</p>
      )}
    </aside>
  );
}
