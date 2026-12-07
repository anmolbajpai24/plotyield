import { create } from 'zustand';
import type { BuildingType, DatumSet, DesignInput, SiteInput, InputProvenance, InterpretationSelection, LocalFrame, Measured, Polygon, RoadFrontage, Tolerance } from '../contracts/engine';
import { evaluate, type EvaluateOptions } from './engineAdapter';
import { mergeGeometry } from './envelopeGeometry';
import type { DesignView } from './designsView';
import { EMPTY_SITE, normalizeBuildingType, RULES_DEFAULT_SELECTION, type SiteDraft, type ZoneEvidence } from './site';
import type { EvaluationView } from './viewModel';
import type { EnvelopeLayers } from './envelopeView';

export interface GenerationState {
  /** idle: designs match the site. updating: the site changed, designs are being regenerated. error: the last run failed. */
  status: 'idle' | 'updating' | 'error';
  notes: string[];
  /** The generator's time budget ended a search early: a longer search might find a larger design. */
  stoppedEarly: boolean;
  /** Number of generator results applied so far. */
  runs: number;
}

export interface PlotUpdate {
  plot: Polygon;
  frame: LocalFrame;
  tolerance: Tolerance;
  provenance: InputProvenance;
}

/** Plot-dependent map evidence kept coherent with a plot edit. */
export type PlotContextEvidence = Pick<SiteDraft, 'zone' | 'roads' | 'trafficFeatures' | 'overlays'>;

/**
 * Inputs and the evaluation live in one store. Every action recomputes the
 * evaluation inside the same `set`, so no component can render a result built from
 * stale inputs, and nothing ever needs a reload.
 *
 * Action names are a stable interface: gm-map calls them and never writes state
 * directly. Rename only via the director.
 */
export interface FeasibilityState {
  site: SiteDraft;
  interpretationSelection: InterpretationSelection;
  selectedCandidateId: string | null;
  /** Envelope constraint id -> shown on the map. Display only; never affects a rule status. */
  envelopeLayers: EnvelopeLayers;
  /** Concept designs to evaluate on this site (supplied by the design generator). */
  designs: DesignInput[];
  selectedDesignId: string | null;
  /** Constraint the user is pointing at in the panel; the map may light up its removed space. */
  highlightedConstraintId: string | null;
  /** Concept-design generation: run state and the generator's notes. Display only. */
  generation: GenerationState;
  /** Regenerate designs automatically after site, road, building-type or interpretation edits. */
  autoGenerate: boolean;
  /**
   * true once the browser has installed its workers: design evaluation and envelope geometry then run
   * off the main thread, and the store shows the previous results, marked pending, until they answer.
   * false (unit tests, no workers): everything is computed in place, in the same `set`.
   */
  asyncEvaluation: boolean;
  /** Map evidence for the newest plot is being refreshed; a generation already running is provisional. */
  plotContextPending: boolean;
  result: EvaluationView;

  // ---- map-facing actions (stable)
  setPlot: (update: PlotUpdate) => void;
  /** Plot edit plus the prior context used only for a provisional generation while fresh map evidence loads. */
  beginPlotContext: (update: PlotUpdate, context: PlotContextEvidence) => void;
  /** Atomically publish refreshed map evidence and end the provisional-generation window. */
  completePlotContext: (context: PlotContextEvidence) => void;
  clearPlot: () => void;
  setRoads: (roads: RoadFrontage[]) => void;
  updateRoad: (id: string, patch: Partial<Omit<RoadFrontage, 'id'>>) => void;
  selectCandidate: (candidateId: string | null) => void;
  setZone: (zone: ZoneEvidence | null) => void;
  /** v2. Map calls it right after setPlot, with points already in the new plot frame. */
  setTrafficFeatures: (t: SiteInput['trafficFeatures']) => void;
  /** Merge overlay evidence per key (aviation limit, special control area, transit distance). */
  setOverlays: (patch: Partial<SiteInput['overlays']>) => void;

  // ---- inputs panel actions (stable)
  setBuildingType: (type: BuildingType) => void;
  setSiteGradeAboveMSL: (m: Measured) => void;
  setRoadCrownAboveSiteGrade: (roadId: string, m: Measured) => void;
  setDatums: (datums: DatumSet) => void;
  /** optionIds empty -> fall back to the rules.json default for that question. */
  setInterpretation: (questionId: string, optionIds: string[]) => void;
  resetSite: () => void;

  // ---- envelope display (stable)
  setEnvelopeLayerVisible: (id: string, visible: boolean) => void;
  showAllEnvelopeLayers: () => void;
  setHighlightedConstraint: (id: string | null) => void;

  // ---- designs (stable)
  setDesigns: (designs: DesignInput[]) => void;
  /** Written by the generation controller (src/state/generation.ts). Pure set: no recalculation. */
  setGeneration: (patch: Partial<GenerationState>) => void;
  setAutoGenerate: (on: boolean) => void;
  setAsyncEvaluation: (on: boolean) => void;
  /** Worker results. Pure sets of finished computations: no inputs change. */
  applyGeneratedDesigns: (designs: DesignInput[], views: DesignView[], errors: string[]) => void;
  applyEnvelopeGeometry: (jobId: number, result: Parameters<typeof mergeGeometry>[2]) => void;
  selectDesign: (id: string | null) => void;
}

export const useFeasibility = create<FeasibilityState>()((set, get) => {
  type Inputs = Pick<FeasibilityState, 'site' | 'interpretationSelection' | 'selectedCandidateId' | 'envelopeLayers' | 'designs' | 'selectedDesignId' | 'plotContextPending'>;
  let jobCounter = 0;
  let lastApplied = 0;
  const rawUpdate = (patch: (s: Inputs) => Partial<Inputs>, forced?: EvaluateOptions['designs']) =>
    set((s) => {
      const next: Inputs = {
        site: s.site,
        interpretationSelection: s.interpretationSelection,
        selectedCandidateId: s.selectedCandidateId,
        envelopeLayers: s.envelopeLayers,
        designs: s.designs,
        selectedDesignId: s.selectedDesignId,
        plotContextPending: s.plotContextPending,
        ...patch(s),
      };
      const siteChanged = next.site !== s.site || next.interpretationSelection !== s.interpretationSelection;
      const designsChanged = next.designs !== s.designs;
      const hadViews = s.result.designs.length > 0 || s.result.designErrors.length > 0;
      const opts: EvaluateOptions = {};
      if (forced) opts.designs = forced;
      else if (!designsChanged && hadViews && (!siteChanged || (s.asyncEvaluation && s.autoGenerate))) {
        // Same designs on the same site: nothing to re-evaluate. Designs from an earlier site (the worker
        // is regenerating them) are kept as a snapshot, never evaluated on this thread.
        opts.designs = { mode: 'given', views: s.result.designs, errors: s.result.designErrors, stale: siteChanged || s.generation.status !== 'idle' };
      }
      if (s.asyncEvaluation) {
        const geometryUnchanged = !siteChanged && next.envelopeLayers === s.envelopeLayers;
        opts.geometry = { mode: 'defer', previous: s.result.envelope, jobId: geometryUnchanged ? 0 : ++jobCounter, reuse: geometryUnchanged };
      }
      return { ...next, result: evaluate(next.site, next.interpretationSelection, s.result.revision + 1, next.envelopeLayers, next.designs, next.selectedDesignId, opts) };
    });

  // While a vertex is dragged the map sends a plot edit per mouse event. In the browser they are
  // coalesced to one recalculation per animation frame; any other action applies the pending edit first.
  type PlotWrite = { update: PlotUpdate; context?: PlotContextEvidence; contextPending?: boolean };
  let pendingPlot: PlotWrite | null = null;
  let plotFrame = 0;
  let lastPlotAt = -Infinity;
  const plotPatch = ({ update: { plot, frame, tolerance, provenance }, context, contextPending }: PlotWrite) => (s: Inputs): Partial<Inputs> => ({
    site: { ...s.site, plot, frame, plotTolerance: tolerance, plotProvenance: provenance, ...(context ?? {}) },
    ...(contextPending === undefined ? {} : { plotContextPending: contextPending }),
  });
  const flushPlot = () => {
    if (plotFrame) cancelAnimationFrame(plotFrame);
    plotFrame = 0;
    if (!pendingPlot) return;
    const u = pendingPlot;
    pendingPlot = null;
    lastPlotAt = performance.now();
    rawUpdate(plotPatch(u));
  };
  const update = (patch: (s: Inputs) => Partial<Inputs>) => {
    flushPlot();
    rawUpdate(patch);
  };
  const patchSite = (f: (site: SiteDraft) => Partial<SiteDraft>) => update((s) => ({ site: { ...s.site, ...f(s.site) } }));

  return {
    site: EMPTY_SITE,
    interpretationSelection: RULES_DEFAULT_SELECTION,
    selectedCandidateId: null,
    envelopeLayers: {},
    designs: [],
    selectedDesignId: null,
    highlightedConstraintId: null,
    generation: { status: 'idle', notes: [], stoppedEarly: false, runs: 0 },
    autoGenerate: true,
    asyncEvaluation: false,
    plotContextPending: false,
    result: evaluate(EMPTY_SITE, RULES_DEFAULT_SELECTION, 0),

    setPlot: (u) => {
      const write = { update: u };
      if (!get().asyncEvaluation) return update(plotPatch(write));
      if (!pendingPlot && performance.now() - lastPlotAt >= 16) {
        lastPlotAt = performance.now();
        return rawUpdate(plotPatch(write));
      }
      pendingPlot = write; // the latest edit wins; applied on the next frame or by the next action
      if (!plotFrame) plotFrame = requestAnimationFrame(() => { plotFrame = 0; flushPlot(); });
    },
    beginPlotContext: (u, context) => {
      const write = { update: u, context, contextPending: true };
      if (!get().asyncEvaluation) return update(plotPatch(write));
      if (!pendingPlot && performance.now() - lastPlotAt >= 16) {
        lastPlotAt = performance.now();
        return rawUpdate(plotPatch(write));
      }
      pendingPlot = write;
      if (!plotFrame) plotFrame = requestAnimationFrame(() => { plotFrame = 0; flushPlot(); });
    },
    completePlotContext: (context) => {
      const current = get().site;
      const changed = current.zone !== context.zone || current.roads !== context.roads || current.trafficFeatures !== context.trafficFeatures || current.overlays !== context.overlays;
      // No semantic input change: only end the provisional window. Running the evaluator here would
      // replace the in-flight envelope job id even though its geometry inputs are unchanged.
      if (!changed) return set({ plotContextPending: false });
      return update((s) => ({ site: { ...s.site, ...context }, plotContextPending: false }));
    },
    // Zone evidence belongs to a specific plot, so clearing the plot clears it too.
    clearPlot: () =>
      update((s) => ({
        site: { ...s.site, plot: null, frame: null, plotTolerance: null, plotProvenance: null, zone: null, trafficFeatures: undefined, overlays: {} },
        plotContextPending: false,
      })),
    setRoads: (roads) => patchSite(() => ({ roads })),
    updateRoad: (id, patch) => patchSite((site) => ({ roads: site.roads.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
    selectCandidate: (candidateId) => update(() => ({ selectedCandidateId: candidateId })),
    setZone: (zone) => patchSite(() => ({ zone })),
    setTrafficFeatures: (trafficFeatures) => patchSite(() => ({ trafficFeatures })),
    setOverlays: (patch) => patchSite((site) => ({ overlays: { ...site.overlays, ...patch } })),

    setBuildingType: (buildingType) => {
      const normalized = normalizeBuildingType(buildingType);
      if (get().site.buildingType === normalized) return;
      patchSite(() => ({ buildingType: normalized }));
    },
    setSiteGradeAboveMSL: (m) => patchSite((site) => ({ datums: { ...site.datums, siteGradeAboveMSL: m } })),
    setRoadCrownAboveSiteGrade: (roadId, m) =>
      patchSite((site) => ({
        datums: { ...site.datums, roadCrownAboveSiteGrade: { ...site.datums.roadCrownAboveSiteGrade, [roadId]: m } },
      })),
    setDatums: (datums) => patchSite(() => ({ datums })),
    setInterpretation: (questionId, optionIds) =>
      update((s) => {
        const { [questionId]: _dropped, ...rest } = s.interpretationSelection;
        return { interpretationSelection: optionIds.length > 0 ? { ...rest, [questionId]: [...optionIds] } : rest };
      }),
    setEnvelopeLayerVisible: (id, visible) =>
      update((s) => ({ envelopeLayers: { ...s.envelopeLayers, [id]: visible } })),
    showAllEnvelopeLayers: () => update(() => ({ envelopeLayers: {} })),
    // Pure display state: no recalculation.
    setHighlightedConstraint: (id) => set({ highlightedConstraintId: id }),
    setGeneration: (patch) => set((s) => ({ generation: { ...s.generation, ...patch } })),
    setAutoGenerate: (autoGenerate) => set({ autoGenerate }),
    setAsyncEvaluation: (asyncEvaluation) => set({ asyncEvaluation }),
    applyGeneratedDesigns: (designs, views, errors) =>
      rawUpdate((s) => ({ designs, selectedDesignId: views.some((v) => v.id === s.selectedDesignId) ? s.selectedDesignId : null }), { mode: 'given', views, errors, stale: false }),
    applyEnvelopeGeometry: (jobId, r) =>
      set((s) => {
        const env = s.result.envelope;
        if (!env || jobId > env.jobId || jobId === 0 || jobId <= lastApplied) return {};
        lastApplied = jobId;
        const done = jobId === env.jobId;
        // An answer for an earlier edit is shown too (it trails the newest inputs), still marked pending.
        const merged = mergeGeometry({ ...env, notes: env.spec.notes }, s.site.roads, r);
        return { result: { ...s.result, envelope: { ...merged, pending: !done, job: done ? null : env.job, jobId: env.jobId } } };
      }),
    setDesigns: (designs) => update((s) => ({ designs, selectedDesignId: designs.some((d) => d.id === s.selectedDesignId) ? s.selectedDesignId : null })),
    selectDesign: (id) => update(() => ({ selectedDesignId: id })),
    resetSite: () => update(() => ({ site: EMPTY_SITE, interpretationSelection: RULES_DEFAULT_SELECTION, selectedCandidateId: null, envelopeLayers: {}, designs: [], selectedDesignId: null, plotContextPending: false })),
  };
});
