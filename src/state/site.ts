import type { BuildingType, SiteInput, DatumSet, InputProvenance, InterpretationSelection, LocalFrame, Measured, Polygon, RoadFrontage, Tolerance, ZoneCode } from '../contracts/engine';

/**
 * Zone evidence. Mirrors contract SiteInput.zone, except `code` may be null:
 * null means the plot was checked and is NOT in Y.10 (shown plainly; no evaluation).
 * `zone: null` on the draft means not checked yet.
 */
export interface ZoneEvidence {
  code: ZoneCode | null;
  subzone?: string;
  wholePlotInZone: boolean | null;
  provenance: InputProvenance;
}

/**
 * The site as the UI holds it while the user is still building it: the same fields
 * as contract SiteInput, but the plot may not exist yet. engineAdapter turns a
 * complete draft into SiteInput.
 */
export interface SiteDraft {
  /** Proposed building type. A project choice; changing it recalculates everything. */
  buildingType: BuildingType;
  frame: LocalFrame | null;
  plot: Polygon | null;
  plotTolerance: Tolerance | null;
  plotProvenance: InputProvenance | null;
  zone: ZoneEvidence | null;
  roads: RoadFrontage[];
  datums: DatumSet;
  /** v2: junction curve starts and bridge-ramp feet near the plot (map supplies; plot frame). */
  trafficFeatures?: SiteInput['trafficFeatures'];
  /** Overlay evidence from the map. A missing key means not checked (state "unknown"). */
  overlays: Partial<SiteInput['overlays']>;
}

export const unknownMeasured = (unit: Measured['unit']): Measured => ({
  value: null,
  unit,
  tolerance: { kind: 'absolute', value: 0, unit, basis: 'rule-default', note: 'value not known' },
  provenance: { source: 'assumed' },
});

export const ACTIVE_BUILDING_TYPE: BuildingType = 'condominium';
export const normalizeBuildingType = (type: BuildingType): BuildingType =>
  type === ACTIVE_BUILDING_TYPE ? type : ACTIVE_BUILDING_TYPE;

export const EMPTY_SITE: SiteDraft = {
  buildingType: ACTIVE_BUILDING_TYPE,
  frame: null,
  plot: null,
  plotTolerance: null,
  plotProvenance: null,
  zone: null,
  overlays: {},
  roads: [],
  datums: { siteGradeAboveMSL: unknownMeasured('m'), roadCrownAboveSiteGrade: {} },
};

/**
 * The user's interpretation selection (contract InterpretationSelection: question id ->
 * applicable option ids). A question absent here uses rules.json `defaultApplicable`;
 * the UI never invents a default of its own.
 */
export const RULES_DEFAULT_SELECTION: InterpretationSelection = {};
