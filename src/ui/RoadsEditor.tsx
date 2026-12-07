import type { InputSource, Measured, RoadFrontage } from '../contracts/engine';
import { formatInputSource, formatMeasured } from '../state/format';
import { useFeasibility } from '../state/store';

/**
 * Fronting roads: whatever the map detected, plus the user's corrections. Every edit is
 * recorded as source "user-entered", goes through updateRoad / setRoads and recalculates live.
 * Map warnings (uncertain abutment, continuity not established) are shown as warnings,
 * never in pass styling.
 */

const num = (s: string): number | null => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s));

export const userMeasured = (value: number | null, tol: number, ref: string): Measured => ({
  value,
  unit: 'm',
  tolerance: { kind: 'absolute', value: tol, unit: 'm', basis: 'user-declared' },
  provenance: { source: 'user-entered', ref, capturedAt: new Date().toISOString() },
});

const compactMetres = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

const WIDTH_SOURCE_TEXT: Record<InputSource, string> = {
  'bma-gis': 'from BMA GIS road register',
  'user-entered': 'entered by user',
  osm: 'from OpenStreetMap',
  'title-deed': 'from the title deed',
  survey: 'from a professional survey',
  derived: 'derived from the map inputs',
  'map-drawn': 'drawn on the map',
  assumed: 'assumed by default',
};

function bmaWidthText(road: RoadFrontage): string {
  if (road.width.value === null) return 'right of way not recorded';
  // Width notes use a few phrasings, but the first clause parenthesises each published width.
  const firstClause = (road.width.provenance.note ?? '').split(';')[0]!;
  const widths: number[] = [];
  for (const match of firstClause.matchAll(/\((\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))? m\)/g)) {
    widths.push(Number(match[1]));
    if (match[2]) widths.push(Number(match[2]));
  }
  const distinct = [...new Set(widths)];
  const width = distinct.length > 1
    ? `${compactMetres(Math.min(...distinct))}–${compactMetres(Math.max(...distinct))} m`
    : `${compactMetres(road.width.value)} m`;
  return `right of way ${width}`;
}

/** Plain-language source copy for the road card; technical refs stay in evidence details/tooltip. */
export function roadSourceLine(road: RoadFrontage): string {
  if (road.width.provenance.source === 'bma-gis') {
    return `Road width from BMA GIS road register (${bmaWidthText(road)}).`;
  }
  if (road.width.provenance.source === 'user-entered' && road.width.provenance.ref?.startsWith('Overrides ')) {
    return 'Road width entered by user, overriding the detected value.';
  }
  return `Road width ${WIDTH_SOURCE_TEXT[road.width.provenance.source]}.`;
}

export function newUserRoad(existing: RoadFrontage[]): RoadFrontage {
  let n = 1;
  while (existing.some((r) => r.id === `user-${n}`)) n++;
  return {
    id: `user-${n}`,
    name: `Road ${existing.length + 1} (added by user)`,
    plotEdgeIndices: [],
    width: userMeasured(null, 0.5, 'Entered by user'),
    widthDefinition: 'right-of-way',
    publicStatus: 'unknown',
    continuity: { ...userMeasured(null, 0.5, 'Not established'), evidence: 'continuity not established' },
    edgeProvenance: { source: 'user-entered', note: 'Plot edges chosen by user' },
  };
}

export function roadWarnings(r: RoadFrontage): string[] {
  const out: string[] = [];
  if (/ABUTMENT UNCERTAIN/i.test(r.edgeProvenance.note ?? '')) out.push('ABUTMENT UNCERTAIN: check the plot really touches this road');
  if (r.continuity.value === null) out.push('Continuity not established');
  if (r.width.value === null) out.push('Width not known');
  if (r.plotEdgeIndices.length === 0) out.push('No plot edge chosen');
  return out;
}

function RoadCard({ road, index, edgeCount }: { road: RoadFrontage; index: number; edgeCount: number }) {
  const { updateRoad, setRoads, setRoadCrownAboveSiteGrade } = useFeasibility.getState();
  const crown = useFeasibility((s) => s.site.datums.roadCrownAboveSiteGrade[road.id]);
  const crownRow = useFeasibility((s) => s.result.disclosures.find((d) => d.id === `datum:roadCrown:${road.id}`));
  const crownAssumed = crownRow?.source.startsWith('Assumed') ?? false;
  const name = road.name ?? road.id;
  const tid = (k: string) => `road-${index}-${k}`;
  const warnings = roadWarnings(road);

  const setWidth = (value: number | null, tol: number) =>
    updateRoad(road.id, {
      width: userMeasured(
        value,
        tol,
        road.width.provenance.source === 'user-entered'
          ? 'Entered by user'
          : `Overrides ${formatMeasured(road.width)} from ${formatInputSource(road.width.provenance)}`,
      ),
    });

  const toggleEdge = (i: number, on: boolean) => {
    const edges = on ? [...new Set([...road.plotEdgeIndices, i])].sort((a, b) => a - b) : road.plotEdgeIndices.filter((e) => e !== i);
    updateRoad(road.id, { plotEdgeIndices: edges, edgeProvenance: { source: 'user-entered', note: 'Plot edges chosen by user' } });
  };

  return (
    <li className="road" data-testid={tid('card')}>
      <div className="road__head">
        <strong>{name}</strong>
        <button
          type="button"
          className="link-button"
          data-testid={tid('remove')}
          onClick={() => setRoads(useFeasibility.getState().site.roads.filter((r) => r.id !== road.id))}
        >
          Remove
        </button>
      </div>
      <p
        className="road__source"
        data-testid={tid('source')}
        title={`Technical source detail — width: ${formatInputSource(road.width.provenance)} · edge: ${formatInputSource(road.edgeProvenance)}`}
      >
        {roadSourceLine(road)}
      </p>
      {warnings.length > 0 && (
        <ul className="road__warnings" data-testid={tid('warnings')}>
          {warnings.map((w) => <li key={w}>{w}</li>)}
        </ul>
      )}
      <div className="road__grid">
        <label className="field">
          <span>Right-of-way width (m)</span>
          <input
            data-testid={tid('width')}
            type="number" min={0} step={0.5}
            value={road.width.value ?? ''}
            onChange={(e) => setWidth(num(e.target.value), road.width.tolerance.value)}
          />
        </label>
        <label className="field">
          <span>± tolerance (m)</span>
          <input
            data-testid={tid('width-tol')}
            type="number" min={0} step={0.1}
            value={road.width.tolerance.value}
            onChange={(e) => setWidth(road.width.value, Math.max(0, num(e.target.value) ?? 0))}
          />
        </label>
      </div>
      <fieldset className="road__edges">
        <legend>Faces plot edges</legend>
        {edgeCount === 0 ? (
          <span className="muted">Draw a plot first.</span>
        ) : (
          Array.from({ length: edgeCount }, (_, i) => (
            <label key={i} className="edge">
              <input
                type="checkbox"
                data-testid={tid(`edge-${i}`)}
                checked={road.plotEdgeIndices.includes(i)}
                onChange={(e) => toggleEdge(i, e.target.checked)}
              />
              {i + 1}
            </label>
          ))
        )}
      </fieldset>
      <label className="field">
        <span>Road crown above site grade (m)</span>
        <input
          data-testid={tid('crown')}
          type="number" step={0.05}
          value={crown?.value ?? ''}
          placeholder={crownAssumed ? 'assumed 0 (site grade)' : undefined}
          onChange={(e) => setRoadCrownAboveSiteGrade(road.id, userMeasured(num(e.target.value), 0.05, 'Entered by user'))}
        />
        {crownAssumed && (
          <span className="hint" data-testid={tid('crown-assumed')}>
            Assumed (rules default), not surveyed: site grade {crownRow!.tolerance}. Enter a measured crown to override it for this road.
          </span>
        )}
      </label>
    </li>
  );
}

export function RoadsEditor() {
  const roads = useFeasibility((s) => s.site.roads);
  const edgeCount = useFeasibility((s) => s.site.plot?.outer.length ?? 0);
  const setRoads = useFeasibility((s) => s.setRoads);
  return (
    <fieldset>
      <legend>Fronting roads</legend>
      {roads.length === 0 && <p className="hint">No road yet. Pick a candidate or draw a plot, or add one by hand.</p>}
      <ol className="roads">
        {roads.map((r, i) => <RoadCard key={r.id} road={r} index={i} edgeCount={edgeCount} />)}
      </ol>
      <button type="button" className="button" data-testid="add-road" onClick={() => setRoads([...roads, newUserRoad(roads)])}>
        Add road
      </button>
    </fieldset>
  );
}
