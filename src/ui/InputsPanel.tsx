import { useState } from 'react';
import type { Measured, RoadFrontage, Vec2 } from '../contracts/engine';
import type { LocalFrame } from '../contracts/engine';
import { toUtm } from '../engine/geom';
import { useFeasibility } from '../state/store';
import { InterpretationFields } from './InterpretationFields';
import { BuildingTypeField } from './BuildingTypeField';

/**
 * Manual site entry. The map (gm-map) will supply the plot and roads through the
 * same store actions; this panel stays as the typed fallback and for tests.
 */

const MANUAL_REF = 'Manual entry in local metres (not geolocated)';
const MANUAL_ROAD_ID = 'manual-road';
/** Frame origin for manual entry only; the map supplies a real one. */
const MANUAL_ORIGIN = { lat: 13.7563, lon: 100.5018 };
const MANUAL_FRAME: LocalFrame = { crs: 'EPSG:32647-local', origin: MANUAL_ORIGIN, originUtm: [...toUtm([MANUAL_ORIGIN.lon, MANUAL_ORIGIN.lat])] as [number, number] };

export function parseVertices(text: string): { points: Vec2[] } | { error: string } {
  const points: Vec2[] = [];
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  for (const [i, line] of lines.entries()) {
    const parts = line.split(/[,\s]+/).filter(Boolean).map(Number);
    if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) {
      return { error: `Line ${i + 1} (“${line}”) is not “x, y”.` };
    }
    points.push([parts[0]!, parts[1]!]);
  }
  if (points.length < 3) return { error: `A plot needs at least 3 vertices; got ${points.length}.` };
  return { points };
}

const metres = (value: number | null, tol: number, basis: 'user-declared' | 'rule-default' = 'user-declared'): Measured => ({
  value,
  unit: 'm',
  tolerance: { kind: 'absolute', value: tol, unit: 'm', basis },
  provenance: { source: 'user-entered', ref: MANUAL_REF },
});

const num = (s: string): number | null => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s));

export function InputsPanel() {
  const site = useFeasibility((s) => s.site);
  const { setPlot, setRoads, updateRoad, setSiteGradeAboveMSL, setRoadCrownAboveSiteGrade} =
    useFeasibility.getState();

  const [plotText, setPlotText] = useState('');
  const [plotTol, setPlotTol] = useState('0.5');
  const [plotError, setPlotError] = useState<string | null>(null);
  const road = site.roads.find((r) => r.id === MANUAL_ROAD_ID);

  const applyPlot = (text: string, tolText: string) => {
    const parsed = parseVertices(text);
    const tol = num(tolText);
    if ('error' in parsed) return setPlotError(parsed.error);
    if (tol === null || tol < 0) return setPlotError('Boundary tolerance must be a number ≥ 0.');
    setPlotError(null);
    setPlot({
      plot: { outer: parsed.points },
      frame: MANUAL_FRAME,
      tolerance: { kind: 'absolute', value: tol, unit: 'm', basis: 'user-declared' },
      provenance: { source: 'user-entered', ref: MANUAL_REF },
    });
  };

  const ensureRoad = (patch: Partial<RoadFrontage>) => {
    if (road) return updateRoad(MANUAL_ROAD_ID, patch);
    setRoads([
      {
        id: MANUAL_ROAD_ID,
        name: 'Fronting road',
        plotEdgeIndices: [0],
        width: metres(null, 0.5),
        widthDefinition: 'right-of-way',
        publicStatus: 'unknown',
        continuity: { ...metres(null, 0.5), evidence: 'not established' },
        edgeProvenance: { source: 'user-entered', ref: MANUAL_REF },
        ...patch,
      },
    ]);
  };

  const widthTol = road?.width.tolerance.value ?? 0.5;
  const crown = site.datums.roadCrownAboveSiteGrade[MANUAL_ROAD_ID];

  return (
    <section className="panel inputs" aria-label="Site inputs">
      <header className="panel__head">
        <h2>Site</h2>
      </header>

      <BuildingTypeField />

      <details className="manual" data-testid="manual-plot">
        <summary>Enter the plot by coordinates instead of drawing it</summary>
      <fieldset>
        <legend>Plot boundary</legend>
        <label className="field">
          <span>Vertices, x, y in metres, one per line</span>
          <textarea
            data-testid="plot-input"
            rows={5}
            placeholder={'0, 0\n42.5, 0\n47, 31\n3, 28'}
            value={plotText}
            aria-invalid={plotError !== null}
            onChange={(e) => {
              setPlotText(e.target.value);
              applyPlot(e.target.value, plotTol);
            }}
          />
        </label>
        <label className="field">
          <span>Boundary tolerance (± m)</span>
          <input
            data-testid="plot-tolerance"
            type="number" min={0} step={0.1}
            value={plotTol}
            onChange={(e) => {
              setPlotTol(e.target.value);
              applyPlot(plotText, e.target.value);
            }}
          />
        </label>
        {plotError && <p className="field__error" role="alert">{plotError}</p>}
      </fieldset>
      </details>

      <fieldset>
        <legend>Fronting road</legend>
        <label className="field">
          <span>Right-of-way width (m)</span>
          <input
            data-testid="road-width"
            type="number" min={0} step={0.5}
            value={road?.width.value ?? ''}
            onChange={(e) => ensureRoad({ width: metres(num(e.target.value), widthTol) })}
          />
        </label>
        <label className="field">
          <span>Width tolerance (± m)</span>
          <input
            data-testid="road-width-tolerance"
            type="number" min={0} step={0.1}
            value={widthTol}
            onChange={(e) => ensureRoad({ width: metres(road?.width.value ?? null, num(e.target.value) ?? 0) })}
          />
        </label>
        <label className="field">
          <span>Faces plot edge</span>
          <select
            data-testid="road-edge"
            value={road?.plotEdgeIndices[0] ?? 0}
            disabled={!site.plot}
            onChange={(e) => ensureRoad({ plotEdgeIndices: [Number(e.target.value)] })}
          >
            {(site.plot?.outer ?? []).map((_, i, all) => (
              <option key={i} value={i}>Edge {i + 1}: vertex {i + 1} → {((i + 1) % all.length) + 1}</option>
            ))}
          </select>
        </label>
      </fieldset>

      <fieldset>
        <legend>Datums</legend>
        <label className="field">
          <span>Site grade above mean sea level (m)</span>
          <input
            data-testid="datum-msl"
            type="number" step={0.05}
            value={site.datums.siteGradeAboveMSL.value ?? ''}
            onChange={(e) => setSiteGradeAboveMSL(metres(num(e.target.value), 0.1))}
          />
        </label>
        <label className="field">
          <span>Road crown above site grade (m)</span>
          <input
            data-testid="datum-road-crown"
            type="number" step={0.05}
            disabled={!road}
            value={crown?.value ?? ''}
            onChange={(e) => setRoadCrownAboveSiteGrade(MANUAL_ROAD_ID, metres(num(e.target.value), 0.05))}
          />
        </label>
      </fieldset>

      <InterpretationFields />
    </section>
  );
}
