import { create } from 'zustand';
import type { BuildingType, DatumSet, DesignInput, SiteInput, InputProvenance, InterpretationSelection, LocalFrame, Measured, Polygon, RoadFrontage, Tolerance } from '../contracts/engine';
import { evaluate } from './engineAdapter';
import { EMPTY_SITE, RULES_DEFAULT_SELECTION, type SiteDraft, type ZoneEvidence } from './site';
import type { EvaluationView } from './viewModel';
import type { EnvelopeLayers } from './envelopeView';

export interface GenerationState {
  /** idle: designs match the site. updating: the site changed, designs are being regenerated. error: the last run failed. */
  status: 'idle' | 'updating' | 'error';
  notes: string[];
  /** Number of generator results applied so far. */
  runs: number;
}

export interface PlotUpdate {
  plot: Polygon;
  frame: LocalFrame;
  tolerance: Tolerance;
  provenance: InputProvenance;
}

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
  result: EvaluationView;

  // ---- map-facing actions (stable)
  setPlot: (update: PlotUpdate) => void;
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
  selectDesign: (id: string | null) => void;
}

export const useFeasibility = create<FeasibilityState>()((set) => {
  type Inputs = Pick<FeasibilityState, 'site' | 'interpretationSelection' | 'selectedCandidateId' | 'envelopeLayers' | 'designs' | 'selectedDesignId'>;
  const update = (patch: (s: Inputs) => Partial<Inputs>) =>
    set((s) => {
      const next: Inputs = {
        site: s.site,
        interpretationSelection: s.interpretationSelection,
        selectedCandidateId: s.selectedCandidateId,
        envelopeLayers: s.envelopeLayers,
        designs: s.designs,
        selectedDesignId: s.selectedDesignId,
        ...patch(s),
      };
      return { ...next, result: evaluate(next.site, next.interpretationSelection, s.result.revision + 1, next.envelopeLayers, next.designs, next.selectedDesignId) };
    });
  const patchSite = (f: (site: SiteDraft) => Partial<SiteDraft>) => update((s) => ({ site: { ...s.site, ...f(s.site) } }));

  return {
    site: EMPTY_SITE,
    interpretationSelection: RULES_DEFAULT_SELECTION,
    selectedCandidateId: null,
    envelopeLayers: {},
    designs: [],
    selectedDesignId: null,
    highlightedConstraintId: null,
    generation: { status: 'idle', notes: [], runs: 0 },
    autoGenerate: true,
    result: evaluate(EMPTY_SITE, RULES_DEFAULT_SELECTION, 0),

    setPlot: ({ plot, frame, tolerance, provenance }) =>
      patchSite(() => ({ plot, frame, plotTolerance: tolerance, plotProvenance: provenance })),
    // Zone evidence belongs to a specific plot, so clearing the plot clears it too.
    clearPlot: () => patchSite(() => ({ plot: null, frame: null, plotTolerance: null, plotProvenance: null, zone: null, trafficFeatures: undefined, overlays: {} })),
    setRoads: (roads) => patchSite(() => ({ roads })),
    updateRoad: (id, patch) => patchSite((site) => ({ roads: site.roads.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
    selectCandidate: (candidateId) => update(() => ({ selectedCandidateId: candidateId })),
    setZone: (zone) => patchSite(() => ({ zone })),
    setTrafficFeatures: (trafficFeatures) => patchSite(() => ({ trafficFeatures })),
    setOverlays: (patch) => patchSite((site) => ({ overlays: { ...site.overlays, ...patch } })),

    setBuildingType: (buildingType) => patchSite(() => ({ buildingType })),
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
    setDesigns: (designs) => update((s) => ({ designs, selectedDesignId: designs.some((d) => d.id === s.selectedDesignId) ? s.selectedDesignId : (designs[0]?.id ?? null) })),
    selectDesign: (id) => update(() => ({ selectedDesignId: id })),
    resetSite: () => update(() => ({ site: EMPTY_SITE, interpretationSelection: RULES_DEFAULT_SELECTION, selectedCandidateId: null, envelopeLayers: {}, designs: [], selectedDesignId: null })),
  };
});
