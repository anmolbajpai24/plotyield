import type { EnvelopeSpec, InputCase, InterpretationSelection, SiteInput } from '../contracts/engine';
import { computeEnvelope, type EnvelopeInput, type EnvelopeRemoval, type EnvelopeResult, type XY } from '../engine/geom';
import { rules } from '../engine';
import { crownAt, plotAt, roadWidthAt } from '../engine/rules/model';
import type { EnvelopeConstraint, EnvelopeLayers, EnvelopeView } from './envelopeView';

const NOMINAL: InputCase = { id: 'nominal', perturbations: {} };

/**
 * Builds geometry's EnvelopeInput for the nominal case.
 * - Road width: every applicable I-road-width reading is resolved with rules' roadWidthAt and the
 *   narrowest is used (a narrower road gives the stricter plane). Unknown in any reading -> null.
 * - Plane datum: "stricter" while both readings apply (rules' default), else the single chosen one.
 */
/** `enabled` is set by the caller (it needs the list of constraint keys). */
export function envelopeInput(site: SiteInput, spec: EnvelopeSpec, selection: InterpretationSelection): EnvelopeInput {
  const widthReadings = selection['I-road-width'] ?? ['right-of-way'];
  const datum = selection['I-height-plane-datum'] ?? ['roadCrown', 'siteGrade'];
  // A road's edges are drawn-plot indices. They are traced to the ring the envelope is built on (the nominal
  // plot, where the trace is the identity), so a bound whose ring differs from the drawn one still gets the right edges.
  const pb = plotAt(site, NOMINAL);
  const edgesOf = (drawn: number[]) => (pb.ok ? drawn.flatMap((i) => (pb.edgeParts[i] ?? []).map((x) => x.edge)) : drawn);
  return {
    ring: site.plot.outer.map(([x, y]) => [x, y] as XY),
    spec,
    inputCase: 'nominal',
    roads: site.roads.map((rd) => {
      const widths = widthReadings.map((r) => roadWidthAt(rd, NOMINAL, { 'I-road-width': r }));
      return {
        id: rd.id,
        edgeIndices: edgesOf(rd.plotEdgeIndices),
        width_m: widths.some((w) => w === null) ? null : Math.min(...(widths as number[])),
        crownAboveSiteGrade_m: crownAt(site, rd.id, NOMINAL, rules),
      };
    }),
    siteGradeAboveMSL_m: site.datums.siteGradeAboveMSL.value,
    planeDatum: datum.length === 1 ? (datum[0] as 'roadCrown' | 'siteGrade') : 'stricter',
  };
}

// computeEnvelope takes ~150 ms; skip it when nothing it reads has changed.
let memoKey = '';
let memoValue: EnvelopeResult | { ok: false; error: { message: string } } | null = null;

function computeMemo(input: EnvelopeInput) {
  const key = JSON.stringify({ ...input, enabled: input.enabled ? [...input.enabled].sort() : null });
  if (key !== memoKey) {
    memoKey = key;
    memoValue = computeEnvelope(input);
  }
  return memoValue!;
}

/** The geometry job for this site: what the worker (or computeMemo) is asked to compute. */
export function geometryJob(
  view: EnvelopeView,
  site: SiteInput,
  spec: EnvelopeSpec,
  selection: InterpretationSelection,
  layers: EnvelopeLayers,
): EnvelopeInput {
  const keys = view.constraints.filter((c) => c.hasGeometry && !c.partOf).map((c) => c.id);
  const input = envelopeInput(site, spec, selection);
  const hidden = new Set(Object.entries(layers).filter(([, v]) => v === false).map(([k]) => k));
  if (hidden.size > 0) input.enabled = new Set(keys.filter((k) => !hidden.has(k)));
  return input;
}

/** Fills the panel items with geometry's measurements and adds the slices for the map. */
export function withGeometry(
  view: EnvelopeView,
  site: SiteInput,
  spec: EnvelopeSpec,
  selection: InterpretationSelection,
  layers: EnvelopeLayers,
): EnvelopeView {
  return mergeGeometry(view, site.roads, computeMemo(geometryJob(view, site, spec, selection, layers)));
}

/** Cheap: puts a computed envelope into the view. Used on the main thread for results from the worker. */
export function mergeGeometry(
  view: EnvelopeView,
  roads: SiteInput['roads'],
  r: EnvelopeResult | { ok: false; error: { message: string } },
): EnvelopeView {
  if (!r.ok) return { ...view, notes: [...view.notes, `Envelope geometry could not be computed: ${r.error.message}`] };

  const measured = (rm: EnvelopeRemoval) => ({
    removedFootprint_m2: rm.footprintRemovedAtGrade_m2,
    removedAlone_m3: rm.volumeRemovedAlone_m3,
    removedUnique_m3: rm.volumeRemovedUnique_m3,
    removedNote: rm.unknownReason ? `Not placed: ${rm.unknownReason}` : null,
    unknownReason: rm.unknownReason ?? null,
    removed: rm.removedBands.map((b) => ({ bottom_m: b.base_m, top_m: b.top_m, pieces: b.pieces.map((ring) => ring.map(([x, y]) => [x, y] as [number, number])) })),
  });
  const constraints: EnvelopeConstraint[] = view.constraints.flatMap((c) => {
    const rm = r.removals.find((x) => x.key === c.id);
    if (!rm) return [c];
    const combined: EnvelopeConstraint = { ...c, ...measured(rm) };
    // Geometry's per-road parts of this rule follow it, mirroring its visibility.
    const parts = r.removals.filter((x) => x.partOf === c.id && x.roadId !== undefined).map((x): EnvelopeConstraint => {
      const road = roads.find((rd) => rd.id === x.roadId);
      const name = road?.name ?? x.roadId!;
      return {
        ...c,
        ...measured(x),
        id: x.key,
        label: `${c.ruleId} · ${name}`,
        detail: x.conditionalOnPublic ? `Plane from ${name}; applies only if ${name} is a public road` : `Plane from ${name}`,
        visible: c.visible,
        partOf: c.id,
        roadId: x.roadId,
        conditionalOnPublic: x.conditionalOnPublic ?? false,
        notes: x.notes ?? [],
      };
    });
    return [combined, ...parts];
  });
  return {
    ...view,
    constraints,
    slices: r.bands.map((b) => ({ bottom_m: b.base_m, top_m: b.top_m, datum: 'siteGrade' as const, pieces: b.pieces.map((ring) => ring.map(([x, y]) => [x, y] as [number, number])) })),
    computed: r,
    top_m: r.prismTop_m,
    envelopeVolume_m3: r.envelopeVolume_m3,
    prismVolume_m3: r.prismVolume_m3,
    plotArea_m2: r.plotArea_m2,
    notes: [...view.notes, ...r.notes, ...(r.complete ? [] : ['Some constraints could not be placed, so this envelope is incomplete.'])],
  };
}
