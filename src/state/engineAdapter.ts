import { contractVersion, NOT_EVALUATED_FOR_TYPE_LABEL, type BuildingType, type DesignEvaluation, type DesignInput, type EnvelopeSpec, type GeometryFailure, type InterpretationSelection, type Height, type LegalProvenance, type PlotBoundTrace, type Measured, type Overlay, type RuleResult, type SiteInput } from '../contracts/engine';
import { defaultSelection, engine, rules } from '../engine';
import { fromUtm, validatePlot, type GeomError } from '../engine/geom';
import { assumedCrownTol, crownIsAssumed } from '../engine/rules/model';
import { formatInputSource, formatMeasured, formatNumber, formatTolerance, toChecklistRow } from './format';
import { geometryJob, withGeometry } from './envelopeGeometry';
import { countStatuses, designMetrics, recommendedDesign, type DesignView } from './designsView';
import { envelopeConstraints, type EnvelopeLayers, type EnvelopeView } from './envelopeView';
import type { SiteDraft } from './site';
import type { EvaluationView, InputDisclosure } from './viewModel';

/**
 * The single place the UI calls the engine (contract EngineApi, src/engine/index.ts).
 *
 * - Plot geometry is checked by geometry's validatePlot; any error is shown and the plot
 *   is not evaluated (never repaired).
 * - With a complete, valid site, engine.envelope() runs on every change.
 * - Until a design exists (Phase 1), each rule is listed as Unknown with its legal sources,
 *   so the checklist never shows an invented result. Designs will go through engine.evaluate().
 */

/** The user's overrides on top of rules.json defaults. The UI never invents a default. */
export function effectiveSelection(user: InterpretationSelection): InterpretationSelection {
  return { ...defaultSelection(), ...user };
}

/** Local grid metres -> GeoJSON polygon in lng/lat, so geometry can validate it. */
function plotGeometryErrors(site: SiteDraft): GeomError[] {
  if (!site.plot || !site.frame) return [];
  const [ox, oy] = site.frame.originUtm;
  const ring = site.plot.outer.map(([x, y]) => [...fromUtm([ox + x, oy + y])]);
  if (ring.length > 0) ring.push([...ring[0]!]);
  const r = validatePlot({ type: 'Polygon', coordinates: [ring] });
  return r.ok ? [] : r.errors;
}

function legalSources(ruleId: string): LegalProvenance[] {
  const r = rules.rules.find((x) => x.id === ruleId);
  if (!r) return [];
  const out = Object.values(r.params).map((p) => p.provenance);
  for (const q of rules.interpretations) if (r.interpretations.includes(q.id)) out.push(q.source);
  return out;
}

/** Types this rule's encoding has been reviewed for (rules.json). */
const ruleTypes = (r: (typeof rules.rules)[number]): BuildingType[] => r.buildingTypes;

export function isTypeEvaluated(type: BuildingType): boolean {
  return rules.evaluatedBuildingTypes.includes(type);
}

/**
 * Every rule, Unknown, with the reason it cannot be decided yet and its sources disclosed.
 * A rule not reviewed for the chosen building type says so (contract NOT_EVALUATED_FOR_TYPE_LABEL).
 */
function catalogue(reason: string, type: BuildingType): RuleResult[] {
  return rules.rules.map((r) => {
    const reviewed = ruleTypes(r).includes(type);
    return {
    ruleId: r.id,
    title: r.title,
    status: 'Unknown' as const,
    ...(reviewed ? {} : { displayLabel: NOT_EVALUATED_FOR_TYPE_LABEL }),
    summary: reviewed ? reason : `${NOT_EVALUATED_FOR_TYPE_LABEL}: this rule has only been encoded for ${ruleTypes(r).join(', ')}.`,
    cases: [],
    missingInputs: [],
    sources: legalSources(r.id),
    inputsDisclosed: [],
    caps: [],
    };
  });
}

function runEngine(
  site: SiteInput | null,
  type: BuildingType,
  selection: InterpretationSelection,
  blockers: string[],
): { results: RuleResult[]; errors: string[]; spec: EnvelopeSpec | null } {
  if (!site) return { results: catalogue(`Not evaluated: ${blockers[0] ?? 'site incomplete'}`, type), errors: [], spec: null };
  const env = engine.envelope(site, selection);
  const failure = (env as Partial<GeometryFailure>).errors;
  if (failure) return { results: catalogue('Not evaluated: the plot geometry was rejected.', type), errors: failure.map((e) => e.message), spec: null };
  return { results: catalogue('No design to check yet. Concept designs arrive in Phase 2.', type), errors: [], spec: env as EnvelopeSpec };
}

const notChecked = <T,>(): Overlay<T> => ({ state: 'unknown', provenance: { source: 'assumed', note: 'not checked' } });

/** A complete contract SiteInput, or null while the draft is incomplete. Never fills gaps with guesses. */
export function toSiteInput(d: SiteDraft): SiteInput | null {
  if (!d.frame || !d.plot || !d.plotTolerance || !d.plotProvenance || !d.zone || d.zone.code === null) return null;
  return {
    contractVersion,
    buildingType: d.buildingType,
    frame: d.frame,
    plot: d.plot,
    plotTolerance: d.plotTolerance,
    plotProvenance: d.plotProvenance,
    zone: { code: d.zone.code, wholePlotInZone: d.zone.wholePlotInZone, provenance: d.zone.provenance },
    roads: d.roads,
    datums: d.datums,
    ...(d.trafficFeatures ? { trafficFeatures: d.trafficFeatures } : {}),
    overlays: {
      aviationHeightLimit: d.overlays.aviationHeightLimit ?? notChecked(),
      specialControlArea: d.overlays.specialControlArea ?? notChecked(),
      transitStationDistance: d.overlays.transitStationDistance ?? notChecked(),
    },
  };
}

function validateDraft(site: SiteDraft): string[] {
  const errors: string[] = [];
  if (!site.plot) errors.push('No plot yet: draw or enter a plot boundary.');
  else if (site.plot.outer.length < 3) errors.push(`Plot has ${site.plot.outer.length} vertices; a boundary needs at least 3.`);
  if (site.plot && !site.plotTolerance) errors.push('Plot boundary has no tolerance; state one before results can be trusted.');
  if (site.plot && !site.zone) errors.push('Zone not checked yet: the plot has not been tested against the BMA Y.10 layer.');
  if (site.zone && site.zone.code === null) errors.push('This plot is outside zone Y.10. This tool only evaluates Y.10 plots.');
  if (site.roads.length === 0) errors.push('No fronting road selected.');
  for (const [key, o] of Object.entries(site.overlays)) {
    if (o && o.state === 'absent' && (o.provenance.source === 'assumed' || !(o.provenance.ref || o.provenance.note))) {
      errors.push(`${OVERLAY_LABEL[key as OverlayKey]} is marked absent without a source; it counts as not checked until one is cited.`);
    }
  }
  for (const r of site.roads) {
    if (r.plotEdgeIndices.length === 0) errors.push(`Road ${r.name ?? r.id} does not face any plot edge yet.`);
    if (site.plot && r.plotEdgeIndices.some((i) => i < 0 || i >= site.plot!.outer.length)) {
      errors.push(`Road ${r.name ?? r.id} refers to a plot edge that does not exist.`);
    }
  }
  return errors;
}

type OverlayKey = keyof SiteInput['overlays'];
const OVERLAY_LABEL: Record<OverlayKey, string> = {
  aviationHeightLimit: 'Aviation height limit',
  specialControlArea: 'Special control area',
  transitStationDistance: 'Distance to a mass-transit station',
};

function overlayValue(key: OverlayKey, o: Overlay<unknown> | undefined): { value: string; tolerance: string } {
  if (!o || o.state === 'unknown') return { value: 'Not checked', tolerance: 'n/a' };
  if (o.state === 'absent') return { value: 'Not present', tolerance: 'n/a' };
  if (key === 'transitStationDistance') {
    const m = o.value as Measured | undefined;
    return m ? { value: formatMeasured(m), tolerance: formatTolerance(m.tolerance) } : { value: 'Present, distance not given', tolerance: 'n/a' };
  }
  if (key === 'aviationHeightLimit') {
    const h = o.value as Height | undefined;
    return { value: h ? `Present: ${formatNumber(h.value_m, 'm')} above ${h.datum === 'MSL' ? 'mean sea level' : h.datum}` : 'Present, limit not given', tolerance: 'n/a' };
  }
  const sc = o.value as { name: string; maxHeight?: Height; areas?: { id: string; name: string; maxHeight?: Height; restrictsUse?: string }[] } | undefined;
  const height = (h?: Height) => (h ? `, max ${formatNumber(h.value_m, 'm')} (${h.datum})` : '');
  // v3: each area the plot meets is listed; without `areas`, `name` carries them (v2 convention).
  const text = sc?.areas && sc.areas.length > 0
    ? sc.areas.map((a) => `${a.name}${height(a.maxHeight)}${a.restrictsUse ? `, restricts ${a.restrictsUse}` : ''}`).join(' | ')
    : sc ? `${sc.name}${height(sc.maxHeight)}` : '';
  return {
    value: sc ? `Present: ${text}` : 'Present',
    tolerance: 'n/a',
  };
}

/**
 * Road crown row. A measured crown (the road editor's per-road override) wins; otherwise, when rules'
 * default applies to this road (crownAt resolves it), it is shown as assumed, never as surveyed.
 */
/** One plot bound (contracted or expanded) as a row beside the plot tolerance. */
export function plotBoundDisclosure(t: PlotBoundTrace, drawnRing: readonly (readonly [number, number])[]): InputDisclosure {
  const label = t.bound === 'contracted' ? 'Plot at the contracted bound' : 'Plot at the expanded bound';
  const sign = t.bound === 'contracted' ? '−' : '+';
  const base = { id: `plot:bound:${t.bound}`, label, source: 'Computed from the drawn plot and its tolerance (the drawn plot is never changed)', tolerance: `${sign}${formatNumber(t.distance_m, 'm')}` };
  if (t.reason && t.pieces === 0) return { ...base, value: `Empty: ${t.reason}` };
  const gone = t.edges.filter((e) => e.parts === 0).map((e) => {
    const a = drawnRing[e.edge], b = drawnRing[(e.edge + 1) % drawnRing.length];
    const len = a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : null;
    return `edge ${e.edge + 1}${len === null ? '' : ` (${formatNumber(len, 'm')})`}`;
  });
  const pieces = `${t.pieces} piece${t.pieces === 1 ? '' : 's'}`;
  const area = t.area_m2 === null ? 'area not computed' : formatNumber(t.area_m2, 'm2');
  const edges = gone.length === 0 ? 'every drawn edge has a counterpart' : `${gone.join(' and ')} ${gone.length === 1 ? 'has' : 'have'} no counterpart`;
  return { ...base, value: `${area}, ${pieces}; ${edges}` };
}

export function crownDisclosure(site: Pick<SiteInput, 'datums' | 'roads'>, roadId: string, name: string, rf: Parameters<typeof assumedCrownTol>[0] = rules): InputDisclosure {
  const crown = site.datums.roadCrownAboveSiteGrade[roadId];
  const base = { id: `datum:roadCrown:${roadId}`, label: `Road crown above site grade, ${name}` };
  if (crown && crown.value !== null) {
    return { ...base, value: formatMeasured(crown), source: formatInputSource(crown.provenance), tolerance: formatTolerance(crown.tolerance) };
  }
  const road = site.roads.find((r) => r.id === roadId);
  const tol = road ? assumedCrownTol(rf, road.publicStatus) : null;
  if (tol !== null && crownIsAssumed(site as SiteInput, roadId, rf)) {
    return { ...base, value: 'Assumed at site grade (0.00 m)', source: 'Assumed (rules default), not surveyed', tolerance: `±${formatNumber(tol, 'm')} (assumed)` };
  }
  return { ...base, value: 'Not known', source: 'Not measured', tolerance: 'n/a' };
}

/** The bound rows go right after the plot's own row, beside its tolerance. */
function withBoundRows(rows: InputDisclosure[], bounds: InputDisclosure[]): InputDisclosure[] {
  const at = rows.findIndex((r) => r.id === 'plot');
  return at < 0 ? [...rows, ...bounds] : [...rows.slice(0, at + 1), ...bounds, ...rows.slice(at + 1)];
}

function boundRows(site: SiteDraft, selected: DesignView | null): InputDisclosure[] {
  const pb = selected?.evaluation.plotBounds;
  if (!pb || !site.plot) return [];
  return [plotBoundDisclosure(pb.contracted, site.plot.outer), plotBoundDisclosure(pb.expanded, site.plot.outer)];
}

function zoneValue(z: NonNullable<SiteDraft['zone']>): string {
  if (z.code === null) return 'Outside Y.10';
  const whole = z.wholePlotInZone === null ? 'whole-plot containment not checked' : z.wholePlotInZone ? 'whole plot in zone' : 'plot only partly in zone';
  return `${z.code}${z.subzone ? ` (${z.subzone})` : ''}, ${whole}`;
}

function disclose(site: SiteDraft, selection: InterpretationSelection): InputDisclosure[] {
  const out: InputDisclosure[] = [];
  out.push({
    id: 'buildingType',
    label: 'Building type',
    value: isTypeEvaluated(site.buildingType) ? site.buildingType : `${site.buildingType} (partial check: not every rule is encoded for this type)`,
    source: 'User choice',
    tolerance: 'n/a',
  });
  if (site.plot) {
    out.push({
      id: 'plot',
      label: 'Plot boundary',
      value: `${site.plot.outer.length} vertices`,
      source: site.plotProvenance ? formatInputSource(site.plotProvenance) : 'not stated',
      tolerance: site.plotTolerance ? formatTolerance(site.plotTolerance) : 'not stated',
    });
  }
  if (site.zone) {
    out.push({ id: 'zone', label: 'Zone', value: zoneValue(site.zone), source: formatInputSource(site.zone.provenance), tolerance: 'n/a' });
  }
  for (const r of site.roads) {
    const name = r.name ?? r.id;
    out.push({
      id: `road:${r.id}`,
      label: `Road width, ${name} (${r.widthDefinition})`,
      value: formatMeasured(r.width),
      source: formatInputSource(r.width.provenance),
      tolerance: formatTolerance(r.width.tolerance),
    });
    out.push({
      id: `road:${r.id}:edges`,
      label: `Plot edges facing ${name}`,
      value: r.plotEdgeIndices.length ? r.plotEdgeIndices.map((i) => i + 1).join(', ') : 'none chosen',
      source: formatInputSource(r.edgeProvenance),
      tolerance: 'n/a',
    });
    out.push({
      id: `road:${r.id}:continuity`,
      label: `Narrowest width to the road network, ${name}`,
      value: r.continuity.value === null ? 'not established' : formatMeasured(r.continuity),
      source: formatInputSource(r.continuity.provenance),
      tolerance: formatTolerance(r.continuity.tolerance),
    });
    out.push(crownDisclosure(site, r.id, name));
  }
  if (site.trafficFeatures) {
    const t = site.trafficFeatures;
    const pts = [...t.junctionCurveStarts, ...t.bridgeRampFeet];
    const tols = pts.map((p) => p.tolerance.value);
    const laneMouths = pts.filter((p) => (p.provenance.note ?? '').startsWith('PUBLIC STATUS UNKNOWN:')).length;
    out.push({
      id: 'traffic',
      label: 'Junctions and bridge ramps near the plot',
      value:
        t.state === 'present'
          ? `${t.junctionCurveStarts.length} junction curve starts, ${t.bridgeRampFeet.length} bridge-ramp feet` +
            (laneMouths ? ` (${laneMouths} at a lane of unknown public status, not a confirmed public junction)` : '')
          : t.state === 'absent' ? 'None found' : 'Not checked',
      source: formatInputSource(t.provenance),
      tolerance: tols.length ? `±${Math.min(...tols)}–${Math.max(...tols)} m per point` : 'n/a',
    });
  }
  for (const key of Object.keys(OVERLAY_LABEL) as OverlayKey[]) {
    const o = site.overlays[key] as Overlay<unknown> | undefined;
    const { value, tolerance } = overlayValue(key, o);
    out.push({
      id: `overlay:${key}`,
      label: OVERLAY_LABEL[key],
      value,
      source: o && o.state !== 'unknown' ? formatInputSource(o.provenance) : 'Not checked',
      tolerance,
    });
  }
  const msl = site.datums.siteGradeAboveMSL;
  out.push({
    id: 'datum:siteGradeAboveMSL',
    label: 'Site grade above mean sea level',
    value: formatMeasured(msl),
    source: formatInputSource(msl.provenance),
    tolerance: formatTolerance(msl.tolerance),
  });
  for (const [q, options] of Object.entries(selection)) {
    const question = rules.interpretations.find((x) => x.id === q);
    const labels = options.map((o) => question?.options.find((x) => x.id === o)?.label ?? o);
    out.push({ id: `interp:${q}`, label: question?.question ?? q, value: labels.join(' + '), source: 'User choice (overrides rules default)', tolerance: 'n/a' });
  }
  return out;
}

/** The envelope with its geometry left to the worker: the previous geometry stays (marked pending) until it answers. */
function deferred(base: EnvelopeView, previous: EnvelopeView | null, jobId: number, reuse: boolean, job: EnvelopeView['job']): EnvelopeView {
  const prev = previous?.computed ? previous : null;
  // reuse: the geometry inputs did not change, so the previous geometry is current and no job is needed.
  const current = reuse && prev !== null && !prev.pending;
  return {
    ...base,
    pending: !current,
    jobId: current ? prev!.jobId : jobId,
    job: current ? null : job,
    slices: prev?.slices ?? null,
    computed: prev?.computed ?? null,
    top_m: prev?.top_m ?? null,
    envelopeVolume_m3: prev?.envelopeVolume_m3 ?? null,
    prismVolume_m3: prev?.prismVolume_m3 ?? null,
    plotArea_m2: prev?.plotArea_m2 ?? null,
    constraints: base.constraints.map((c) => {
      const p = prev?.constraints.find((x) => x.id === c.id);
      return p
        ? { ...c, removedFootprint_m2: p.removedFootprint_m2, removedAlone_m3: p.removedAlone_m3, removedUnique_m3: p.removedUnique_m3, removedNote: p.removedNote, removed: p.removed, unknownReason: p.unknownReason }
        : c;
    }),
    notes: current ? prev!.notes : base.notes,
  };
}

/** Evaluates each design against the site: the heavy part, run in the worker when one is installed. */
export function evaluateDesigns(
  siteInput: SiteInput,
  designs: DesignInput[],
  userSelection: InterpretationSelection,
): { views: DesignView[]; errors: string[] } {
  const selection = effectiveSelection(userSelection);
  const toRows = (rs: RuleResult[]) => rs.map((r) => toChecklistRow(r, rules.rules.find((d) => d.id === r.ruleId)));
  const views: DesignView[] = [];
  const errors: string[] = [];
  for (const d of designs) {
    const ev = engine.evaluate(siteInput, d, selection);
    const failure = (ev as Partial<GeometryFailure>).errors;
    if (failure) {
      errors.push(`Design ${d.label}: ${failure.map((e) => e.message).join('; ')}`);
      continue;
    }
    const e = ev as DesignEvaluation;
    const rows = toRows(e.results);
    const counts = countStatuses(rows);
    views.push({ id: d.id, label: d.label, overall: e.overall, counts, metrics: designMetrics(d, e, siteInput), checklist: rows, evaluation: e, design: d });
  }
  return { views, errors };
}

/**
 * How `evaluate` gets the design views and the envelope geometry:
 * - designs 'evaluate' (default): evaluated here, on this thread.
 * - designs 'given': views computed elsewhere (the worker) or kept from an earlier evaluation.
 *   `stale` = they belong to an earlier site: the envelope panel then uses the rule catalogue, not them.
 * - geometry 'compute' (default): computed here. 'defer': left to the worker; the previous geometry stays
 *   in the view, marked pending, and `envelope.job` carries what the worker must compute.
 */
export interface EvaluateOptions {
  designs?: { mode: 'given'; views: DesignView[]; errors: string[]; stale: boolean };
  geometry?: { mode: 'defer'; previous: EnvelopeView | null; jobId: number; reuse: boolean } | { mode: 'given'; envelope: EnvelopeView };
}

export function evaluate(
  site: SiteDraft,
  userSelection: InterpretationSelection,
  revision: number,
  layers: EnvelopeLayers = {},
  designs: DesignInput[] = [],
  selectedDesignId: string | null = null,
  opts: EvaluateOptions = {},
): EvaluationView {
  const geomErrors = plotGeometryErrors(site).map((e) => `Plot rejected: ${e.message}`);
  const inputErrors = [...geomErrors, ...validateDraft(site)];
  const siteInput = geomErrors.length > 0 ? null : toSiteInput(site);
  const selection = effectiveSelection(userSelection);
  const { results, errors, spec } = runEngine(siteInput, site.buildingType, selection, inputErrors);
  const toRows = (rs: RuleResult[]) => rs.map((r) => toChecklistRow(r, rules.rules.find((d) => d.id === r.ruleId)));
  const catalogueRows = toRows(results);
  let designViews: DesignView[] = [];
  let designErrors: string[] = [];
  if (opts.designs) {
    designViews = opts.designs.views;
    designErrors = opts.designs.errors;
  } else if (siteInput && spec) {
    ({ views: designViews, errors: designErrors } = evaluateDesigns(siteInput, designs, userSelection));
  }
  const selected = designViews.find((d) => d.id === selectedDesignId) ?? recommendedDesign(designViews) ?? designViews[0] ?? null;
  // The checklist shows the selected design; without one, the rule catalogue. Envelope statuses
  // come from the same rows, so they never depend on display toggles.
  const checklist = selected ? selected.checklist : catalogueRows;
  // Envelope statuses never come from designs of an earlier site.
  const envelopeRows = opts.designs?.stale ? catalogueRows : checklist;
  const base: EnvelopeView | null = spec && {
    spec,
    status: spec.status,
    constraints: envelopeConstraints(spec, site.roads, envelopeRows, layers),
    pending: false,
    jobId: 0,
    job: null,
    slices: null,
    computed: null,
    top_m: null,
    envelopeVolume_m3: null,
    prismVolume_m3: null,
    plotArea_m2: null,
    notes: spec.notes,
  };
  let envelope: EnvelopeView | null = base;
  if (base && siteInput && spec) {
    if (opts.geometry?.mode === 'given') envelope = opts.geometry.envelope;
    else if (opts.geometry?.mode === 'defer') envelope = deferred(base, opts.geometry.previous, opts.geometry.jobId, opts.geometry.reuse, geometryJob(base, siteInput, spec, selection, layers));
    else envelope = withGeometry(base, siteInput, spec, selection, layers);
  }
  return {
    contractVersion: `v${contractVersion}`,
    engine: 'connected',
    revision,
    inputErrors: [...inputErrors, ...errors, ...designErrors],
    plotErrors: geomErrors,
    disclosures: withBoundRows(disclose(site, userSelection), boundRows(site, selected)),
    checklist,
    envelope,
    designs: designViews,
    designErrors,
    selectedDesignId: selected?.id ?? null,
  };
}
