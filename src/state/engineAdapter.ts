import { contractVersion, NOT_EVALUATED_FOR_TYPE_LABEL, type BuildingType, type DesignEvaluation, type DesignInput, type EnvelopeSpec, type GeometryFailure, type InterpretationSelection, type Height, type LegalProvenance, type Measured, type Overlay, type RuleResult, type SiteInput } from '../contracts/engine';
import { defaultSelection, engine, rules } from '../engine';
import { fromUtm, validatePlot, type GeomError } from '../engine/geom';
import { assumedCrownTol, crownIsAssumed } from '../engine/rules/model';
import { formatInputSource, formatMeasured, formatNumber, formatTolerance, toChecklistRow } from './format';
import { withGeometry } from './envelopeGeometry';
import { countStatuses, designMetrics, type DesignView } from './designsView';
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

export function evaluate(
  site: SiteDraft,
  userSelection: InterpretationSelection,
  revision: number,
  layers: EnvelopeLayers = {},
  designs: DesignInput[] = [],
  selectedDesignId: string | null = null,
): EvaluationView {
  const geomErrors = plotGeometryErrors(site).map((e) => `Plot rejected: ${e.message}`);
  const inputErrors = [...geomErrors, ...validateDraft(site)];
  const siteInput = geomErrors.length > 0 ? null : toSiteInput(site);
  const selection = effectiveSelection(userSelection);
  const { results, errors, spec } = runEngine(siteInput, site.buildingType, selection, inputErrors);
  const toRows = (rs: RuleResult[]) => rs.map((r) => toChecklistRow(r, rules.rules.find((d) => d.id === r.ruleId)));
  const catalogueRows = toRows(results);
  const designViews: DesignView[] = [];
  const designErrors: string[] = [];
  if (siteInput && spec) {
    for (const d of designs) {
      const ev = engine.evaluate(siteInput, d, selection);
      const failure = (ev as Partial<GeometryFailure>).errors;
      if (failure) {
        designErrors.push(`Design ${d.label}: ${failure.map((e) => e.message).join('; ')}`);
        continue;
      }
      const e = ev as DesignEvaluation;
      const rows = toRows(e.results);
      designViews.push({ id: d.id, label: d.label, overall: e.overall, counts: countStatuses(rows), metrics: designMetrics(d, e), checklist: rows, evaluation: e, design: d });
    }
  }
  const selected = designViews.find((d) => d.id === selectedDesignId) ?? designViews[0] ?? null;
  // The checklist shows the selected design; without one, the rule catalogue. Envelope statuses
  // come from the same rows, so they never depend on display toggles.
  const checklist = selected ? selected.checklist : catalogueRows;
  const base: EnvelopeView | null = spec && {
    spec,
    status: spec.status,
    constraints: envelopeConstraints(spec, site.roads, checklist, layers),
    slices: null,
    computed: null,
    top_m: null,
    envelopeVolume_m3: null,
    prismVolume_m3: null,
    plotArea_m2: null,
    notes: spec.notes,
  };
  const envelope = base && siteInput && spec ? withGeometry(base, siteInput, spec, selection, layers) : base;
  return {
    contractVersion: `v${contractVersion}`,
    engine: 'connected',
    revision,
    inputErrors: [...inputErrors, ...errors, ...designErrors],
    disclosures: disclose(site, userSelection),
    checklist,
    envelope,
    designs: designViews,
    selectedDesignId: selected?.id ?? null,
  };
}
