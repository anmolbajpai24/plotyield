import { useRef } from 'react';
import { formatNumber } from '../state/format';
import type { EnvelopeConstraint } from '../state/envelopeView';
import { useFeasibility } from '../state/store';
import { StatusBadge } from './StatusBadge';

const KIND_LABEL: Record<EnvelopeConstraint['kind'], string> = {
  setback: 'Setback',
  heightPlane: 'Road height plane',
  heightCap: 'Height cap',
  fireRing: 'Fire-access ring',
  opening: 'Openings distance',
};

function hasDrawableRemoval(c: EnvelopeConstraint) {
  return (
    c.removed?.some(
      (band) =>
        band.top_m > band.bottom_m &&
        band.pieces.some(
          (ring) =>
            ring.length >= 3 &&
            Math.abs(
              ring.reduce((area, p, i) => {
                const next = ring[(i + 1) % ring.length]!;
                return area + p[0] * next[1] - next[0] * p[1];
              }, 0),
            ) > 1e-8,
        ),
    ) ?? false
  );
}

function Removed({ c }: { c: EnvelopeConstraint }) {
  if (!c.hasGeometry)
    return (
      <p className="muted env__removed">
        Applies to building faces with openings; checked against each design.
      </p>
    );
  const parts = [
    c.removedFootprint_m2 !== null && `${formatNumber(c.removedFootprint_m2, 'm2')} of footprint at grade`,
    c.removedAlone_m3 !== null && `${formatNumber(c.removedAlone_m3, 'count')} m³ on its own`,
    c.removedUnique_m3 !== null &&
      `${formatNumber(c.removedUnique_m3, 'count')} m³ that no other rule removes`,
  ].filter(Boolean);
  return (
    <p className="env__removed" data-testid={`env-removed-${c.id}`}>
      {parts.length > 0
        ? `Removes ${parts.join(' · ')}`
        : (c.removedNote ?? 'Removed space: being computed by the geometry engine.')}
    </p>
  );
}

/** Per-road pieces of a combined road height plane: listed under it, with no switch of their own. */
function RoadParts({
  parts,
  onHover,
}: {
  parts: EnvelopeConstraint[];
  onHover: (id: string | null) => void;
}) {
  if (parts.length === 0) return null;
  return (
    <ul className="env__parts" data-testid="env-parts">
      {parts.map((p) => (
        <li
          key={p.id}
          data-testid={`env-${p.id}`}
          onMouseEnter={() => onHover(p.id)}
          onMouseLeave={() => onHover(null)}
        >
          <strong>{p.label.replace(`${p.ruleId} · `, '')}</strong>
          {p.conditionalOnPublic && <span className="env__tag"> applies only if this road is public</span>}
          <Removed c={p} />
          {(p.notes ?? []).map((n, i) => (
            <p key={`${i}-${n}`} className="muted">
              {n}
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}

/**
 * The constraints that shape the allowed envelope, each with a show/hide toggle and what it
 * removes. Hiding a constraint only changes the picture: rule statuses never depend on it.
 */
export function EnvelopePanel({ onLocate }: { onLocate?: () => void } = {}) {
  const envelope = useFeasibility((s) => s.result.envelope);
  const setVisible = useFeasibility((s) => s.setEnvelopeLayerVisible);
  const showAll = useFeasibility((s) => s.showAllEnvelopeLayers);
  const setHighlighted = useFeasibility((s) => s.setHighlightedConstraint);
  const highlightedId = useFeasibility((s) => s.highlightedConstraintId);
  const pinned = useRef<string | null>(null);
  const hover = (id: string | null) => setHighlighted(id ?? pinned.current);

  return (
    <section className="panel envelope" aria-label="Allowed envelope" data-testid="envelope-panel">
      <header className="panel__head">
        <h2>Allowed envelope: what each rule removes</h2>
        {envelope && <StatusBadge status={envelope.status} />}
      </header>
      {!envelope ? (
        <p className="empty" data-testid="envelope-empty">
          The envelope appears once the plot, zone and fronting road are set.
        </p>
      ) : envelope.constraints.length === 0 ? (
        <p className="empty">No envelope constraints apply yet.</p>
      ) : (
        <>
          {envelope.pending && (
            <p className="stale-banner" role="status" data-testid="envelope-pending">
              Updating the envelope for your edit… The figures below are from the previous plot.
            </p>
          )}
          {envelope.envelopeVolume_m3 !== null &&
            envelope.prismVolume_m3 !== null &&
            envelope.top_m !== null && (
              <p className="env__total" data-testid="env-total">
                Allowed space shown: <strong>{formatNumber(envelope.envelopeVolume_m3, 'count')} m³</strong>{' '}
                of {formatNumber(envelope.prismVolume_m3, 'count')} m³ (the whole plot up to{' '}
                {formatNumber(envelope.top_m, 'm')})
                {envelope.constraints.some((c) => !c.visible) ? ', with some rules switched off' : ''}.
              </p>
            )}
          <p className="hint">
            Switch a rule off to see the space without it. This only changes the picture: rule results in the
            checklist stay the same. Overlapping rules remove some of the same space, so the amounts don't add
            up to the total.
          </p>
          {pinned.current && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                pinned.current = null;
                setHighlighted(null);
              }}
            >
              Clear map highlight
            </button>
          )}
          <ul className="env__list">
            {envelope.constraints
              .filter((c) => !c.partOf)
              .map((c) => (
                <li
                  key={c.id}
                  className={`env__item${c.visible ? '' : ' env__item--off'}`}
                  data-testid={`env-${c.id}`}
                  onMouseEnter={() => hover(c.id)}
                  onMouseLeave={() => hover(null)}
                >
                  <label className="env__toggle">
                    <input
                      type="checkbox"
                      data-testid={`env-toggle-${c.id}`}
                      checked={c.visible}
                      disabled={!c.hasGeometry}
                      onChange={(e) => setVisible(c.id, e.target.checked)}
                    />
                    <span className="env__kind">{KIND_LABEL[c.kind]}</span>
                  </label>
                  <div className="env__body">
                    <div className="env__head">
                      <StatusBadge status={c.status} />
                      <span className="env__label">{c.label}</span>
                    </div>
                    <p className="env__detail">{c.detail}</p>
                    <Removed c={c} />
                    <RoadParts
                      parts={envelope.constraints.filter((p) => p.partOf === c.id)}
                      onHover={hover}
                    />
                    {(envelope.constraints.some((p) => p.partOf === c.id)
                      ? envelope.constraints.filter((p) => p.partOf === c.id)
                      : [c]
                    ).some(hasDrawableRemoval) && (
                      <button
                        type="button"
                        className="text-button"
                        aria-pressed={pinned.current === c.id && highlightedId === c.id}
                        onClick={() => {
                          pinned.current = c.id;
                          setHighlighted(c.id);
                          onLocate?.();
                        }}
                      >
                        View on map →
                      </button>
                    )}
                  </div>
                </li>
              ))}
          </ul>
          {envelope.constraints.some((c) => !c.visible) && (
            <button type="button" className="button" data-testid="env-show-all" onClick={showAll}>
              Show all rules
            </button>
          )}
          {envelope.notes.length > 0 && (
            <details className="legend-wrap">
              <summary>Method notes</summary>
              <ul className="env__notes">
                {envelope.notes.map((n, i) => (
                  <li key={`${i}-${n}`}>{n}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
