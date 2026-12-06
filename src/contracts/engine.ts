/**
 * Bangkok Y.10 Condo Feasibility — shared engine contract, version 2 (DRAFT, not frozen).
 * v2 (additive over v1 8c67f3b1): fire/ambulance bays, traffic features and vehicle entrances,
 * non-abutting road offset, height-plane placement fields, unit mix. See src/contracts/V2-DRAFT.md.
 *
 * Owner: rules (gm-rules). Reviewers: director, ui, geometry, map.
 * Freeze rule (CLAUDE.md): all five agents "ack v1" the same SHA-256 of this file.
 * Any edit after circulation changes the hash and restarts acknowledgements.
 *
 * Pure types and constants: no runtime dependencies, no imports.
 *
 * Invariants:
 *  1. Every legal value carries LegalProvenance; every approximate input carries a
 *     Tolerance and InputProvenance. Nothing is called "survey" unless it is.
 *  2. Every height names one of three datums. The engine never converts between datums
 *     with an unknown offset (that yields Unknown), and never assumes an offset of 0.
 *  3. Legal area measures are separate, each with its own definition, source, exclusions
 *     and status. No rule reads a generic "floor area".
 *  4. Exactly four statuses. Pass requires: a confirmed rule source, compliance under every
 *     applicable interpretation option, compliance at the nominal, expanded and contracted
 *     bound of every approximate input, and no input whose source is "assumed".
 *     Otherwise Conditional / Unknown / Fail. Fail is never softened by verification state.
 *  5. Parking never passes from gross area or an estimated stall count: provided stalls
 *     count only from a physical layout validated for stalls, aisles, columns, ramps,
 *     cores, obstacles and circulation.
 *  6. Invalid geometry is rejected with located errors (all of them); it is never repaired,
 *     re-wound or reshaped.
 */

export const contractVersion = 4 as const;
export type ContractVersion = typeof contractVersion;

/* ============================================================== statuses */

export type Status = "Pass" | "Fail" | "Conditional" | "Unknown";

/** Severity order, worst first. Only "Pass" may use pass styling. */
export const STATUS_SEVERITY: readonly Status[] = ["Fail", "Unknown", "Conditional", "Pass"];

/** Display label when physical parking is not established at the Mon 12:00 cutoff. */
export const PARKING_UNVERIFIED_LABEL = "Unverified: layout not established" as const;

/* ========================================================= building type */

/**
 * Building types the user can choose (GM brief: changing building type updates the tool).
 * Only condominium has rules in v1. For any other type, each rule whose RuleDef.buildingTypes
 * does not list it returns status Unknown with displayLabel NOT_EVALUATED_FOR_TYPE_LABEL
 * (never Pass, never pass styling). Rules listing every type (plan-level zoning/intensity)
 * still evaluate. Switching type recalculates live like any other input.
 */
export const BUILDING_TYPES = ["condominium", "rental-apartment", "hotel", "office", "retail"] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];

/** Display label for a rule not evaluated for the selected building type. Status stays Unknown. */
export const NOT_EVALUATED_FOR_TYPE_LABEL = "Not evaluated for this type" as const;

/* ============================================================ provenance */

export type Verification =
  /** Checked against the official text in force (Royal Gazette, BMA, DPT). Pass allowed. */
  | "confirmed"
  /** Reputable secondary source (law-firm note, thesis, BMA summary). Pass capped to Conditional. */
  | "secondary"
  /** Recollection or placeholder. Pass capped to Conditional. */
  | "unverified";

export interface LegalProvenance {
  /** e.g. "Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013)". */
  instrument: string;
  /** Clause/article/schedule; null if not yet located. */
  clause: string | null;
  /** Edition/amendment in force; null if unknown. */
  edition: string | null;
  url: string | null;
  verification: Verification;
  verifiedBy?: string;
  /** ISO date. */
  verifiedOn?: string;
  note?: string;
}

export type InputSource =
  | "map-drawn" // user drew it on the map
  | "user-entered" // typed by the user
  | "osm" // OpenStreetMap (ODbL)
  | "bma-gis" // BMA / DPT official GIS service
  | "title-deed" // land title / cadastral document
  | "survey" // professional survey; never use for approximate data
  | "derived" // computed by the engine/geometry from other inputs
  | "assumed"; // engine default; always disclosed

export interface InputProvenance {
  source: InputSource;
  /** Dataset, layer, query, version or URL. */
  ref?: string;
  /** e.g. "ODbL", "BMA open data terms". */
  licence?: string;
  /** ISO datetime. */
  capturedAt?: string;
  note?: string;
}

/* ============================================================ tolerances */

export type Unit = "m" | "m2" | "ratio" | "percent" | "count" | "deg";

export interface Tolerance {
  /** Half-width. absolute: in `unit`; relative: fraction (0.02 = ±2 %). */
  kind: "absolute" | "relative";
  value: number;
  unit: Unit;
  basis: "user-declared" | "capture-method" | "source-stated" | "rule-default";
  note?: string;
}

/** A measured quantity. `value: null` = not known (dependent rules become Unknown). */
export interface Measured {
  value: number | null;
  unit: Unit;
  tolerance: Tolerance;
  provenance: InputProvenance;
}

/* ================================================================ datums */

/**
 * Three distinct vertical datums:
 *  - "siteGrade": existing ground level at the plot. Building height under the Building
 *    Control Act, high-rise (23 m) threshold, basement depth.
 *  - "roadCrown": crown level of a fronting road. Road-width height plane.
 *  - "MSL": mean sea level. Aviation / obstacle-limitation heights.
 */
export type DatumId = "siteGrade" | "roadCrown" | "MSL";

export interface Height {
  value_m: number;
  datum: DatumId;
  /** For roadCrown heights: which road. */
  roadId?: string;
}

export interface DatumSet {
  /** siteGrade elevation above MSL. */
  siteGradeAboveMSL: Measured;
  /** Per road id: roadCrown elevation above siteGrade (may be negative). */
  roadCrownAboveSiteGrade: Record<string, Measured>;
}

/* ============================================================== geometry */

/**
 * Plane coordinates: WGS84 / UTM zone 47N (EPSG:32647) grid metres, minus the projected origin.
 * Grid metres, not a tangent plane (they differ by ~46 ppm in Bangkok). Projection is owned
 * by geometry; every consumer uses the same originUtm offset.
 */
export interface LocalFrame {
  crs: "EPSG:32647-local";
  origin: { lat: number; lon: number };
  /** UTM 47N easting/northing of `origin`; local = utm - originUtm. */
  originUtm: Vec2;
}

export type Vec2 = [x: number, y: number];

/**
 * Simple polygon, outer ring only (holes are not supported in v1), not closed (first != last).
 * Either winding is accepted and never changed: edge i is always vertex i -> i+1 exactly as
 * drawn, so RoadFrontage.plotEdgeIndices cannot be mis-mapped. Never auto-repaired or reshaped.
 */
export interface Polygon {
  outer: Vec2[];
}

/** A plot that passed geometry validation. Winding is reported, never changed. */
export interface ValidatedPlot {
  polygon: Polygon;
  orientation: "ccw" | "cw";
  /** Grid area (EPSG:32647). This value feeds the legal plotArea measure. */
  gridAreaM2: number;
  /** Ellipsoidal (geodesic) area, disclosed only; ~0.009 % from grid in Bangkok. */
  ellipsoidalAreaM2: number;
}

/** Geometry rejection. Returned instead of a result; never followed by auto-repair. */
export interface GeometryError {
  kind:
    | "too-few-vertices"
    | "too-many-vertices" // > 2000
    | "not-closed"
    | "self-intersection"
    | "self-touch" // non-adjacent edge within 1 mm
    | "spike" // edge doubles back
    | "duplicate-vertex"
    | "zero-area"
    | "non-finite-coordinate"
    | "outside-projection-zone" // also catches swapped lat/lon
    | "unsupported-shape" // MultiPolygon, holes, altitude, not a Polygon
    | "offset-collapsed"; // v4: the contracted plot is empty at its tolerance bound
  message: string;
  vertices?: number[];
  edges?: number[];
  location?: Vec2;
}

/** All errors found, not just the first. */
export interface GeometryFailure {
  errors: GeometryError[];
}

/* =========================================================== site inputs */

export type ZoneCode = "Y.10";

export interface RoadFrontage {
  id: string;
  name?: string;
  /** Plot outer-ring edges facing this road (edge i = vertex i -> i+1). */
  plotEdgeIndices: number[];
  /** Right-of-way width (เขตทาง, boundary to boundary; BMA ROAD_WIDTH). Approximate: carries tolerance. */
  width: Measured;
  /** What `width` actually measures. Rules use right-of-way unless I-road-width selects otherwise. */
  widthDefinition: "right-of-way" | "carriageway" | "unknown";
  /** Surface / carriageway width (BMA SURFACE_WIDTH), if known. Used only under I-road-width=carriageway. */
  carriagewayWidth?: Measured;
  publicStatus: "public" | "private-servitude" | "unknown";
  /**
   * Narrowest width along the route from this frontage to the wider road network,
   * with evidence. null value = continuity not established.
   */
  continuity: Measured & { reachesRoadName?: string; evidence?: string };
  /** Edge geometry source (where the road edge line came from). */
  edgeProvenance: InputProvenance;
  /**
   * v2. Gap between the plot edge(s) and this road's near boundary line, in metres. Absent = 0
   * (abutting). Lets a road beyond a strip of other land be tested as the "nearest public road"
   * for the height plane (MR55 cl. 44 / bylaw cl. 49) without being frontage for R3/R9/R13.
   */
  offsetFromPlotEdge?: Measured;
  /**
   * v2. What offsetFromPlotEdge is measured to. Absent = "near-boundary". Use "centreline" when
   * the road's width is unknown: rules then bound the near line as offset - width/2 and the far
   * line as offset + width/2 over the width bounds they test (width 0 if unknown), so the
   * height-plane distance is never overstated.
   */
  offsetReference?: "near-boundary" | "centreline";
}

export interface Overlay<T> {
  /** "absent" = checked and not applicable; "unknown" = not checked. */
  state: "present" | "absent" | "unknown";
  value?: T;
  provenance: InputProvenance;
}

export interface SiteInput {
  contractVersion: ContractVersion;
  /**
   * Proposed building type. A project choice rather than site data; held here so that
   * envelope() and evaluate() both see it. Live input: changing it recalculates everything.
   */
  buildingType: BuildingType;
  frame: LocalFrame;
  plot: Polygon;
  /** Boundary positional tolerance (unit "m"); drives expanded/contracted plot cases. */
  plotTolerance: Tolerance;
  plotProvenance: InputProvenance;
  zone: {
    code: ZoneCode;
    /** null = not checked. A split-zone plot cannot Pass Y.10 rules. */
    wholePlotInZone: boolean | null;
    provenance: InputProvenance;
  };
  roads: RoadFrontage[];
  datums: DatumSet;
  /** v2. Road features near the plot. Absent or state "unknown" -> R23 distance checks Unknown. */
  /** v2. Points are in this site's LocalFrame (EPSG:32647-local metres). */
  trafficFeatures?: {
    state: "present" | "absent" | "unknown";
    /** Start of the curve of a public junction (bylaw cl. 89: entrance >= 20 m away). */
    junctionCurveStarts: { id: string; at: Vec2; tolerance: Tolerance; provenance: InputProvenance }[];
    /** Foot of a bridge ramp (bylaw cl. 91: entrance >= 50 m away, not on the ramp). */
    bridgeRampFeet: { id: string; at: Vec2; tolerance: Tolerance; provenance: InputProvenance }[];
    provenance: InputProvenance;
  };
  overlays: {
    aviationHeightLimit: Overlay<Height>; // datum MSL
    specialControlArea: Overlay<{
      name: string;
      maxHeight?: Height;
      /** v3. Each area the plot meets. When present it replaces the " ; " convention in `name`. */
      areas?: { id: string; name: string; maxHeight?: Height; restrictsUse?: string }[];
    }>;
    transitStationDistance: Overlay<Measured>;
  };
}

/* ================================================= interpretation options */

/**
 * A point where the legal text admits more than one reading, or where the project adopts
 * a policy (e.g. basement under fire route). Defined in rules.json; defaults there need
 * user approval to change.
 */
export interface InterpretationQuestion {
  id: string; // e.g. "I-basement-under-fire-route"
  question: string;
  ruleIds: string[];
  options: InterpretationOption[];
  /** Options applicable by default. Pass requires compliance under every applicable option. */
  defaultApplicable: string[];
  source: LegalProvenance;
}

export interface InterpretationOption {
  id: string; // e.g. "not-allowed"
  label: string;
  rationale: string;
  /** Overrides of rule params under this reading. */
  paramOverrides?: Record<string, LegalParam>;
  /** Area-measure inclusions/exclusions under this reading. */
  areaRules?: { measure: AreaMeasureId; include?: string[]; exclude?: string[] }[];
}

/** User/project selection: question id -> applicable option ids (non-empty). */
export type InterpretationSelection = Record<string, string[]>;

/* ==================================================== legal area measures */

/**
 * Independent legal area measures. A rule names exactly which it uses.
 *  planGFA        floor area for FAR/OSR under the Comprehensive Plan
 *  bcaFloorArea   floor area under the Building Control Act (size class, parking ratio)
 *  planOpenSpace  open space counted for OSR under the Comprehensive Plan
 *  bcaOpenSpace   open space under BCA Ministerial Regulation No. 55 (% of plot)
 *  footprint      building coverage at grade
 *  permeableArea  planted / water-permeable ground
 *  plotArea       legal plot area (denominator for FAR and BCA open space)
 *  saleableArea   commercial NSA; never used by a legal rule
 */
export type AreaMeasureId =
  | "plotArea"
  | "planGFA"
  | "bcaFloorArea"
  | "planOpenSpace"
  | "bcaOpenSpace"
  | "footprint"
  | "permeableArea"
  | "saleableArea";

export interface AreaMeasureDef {
  id: AreaMeasureId;
  definition: string;
  source: LegalProvenance | null; // null only for saleableArea
  includes: string[];
  excludes: string[];
}

/** Computed value of one measure for one design, interpretation and input case. */
export interface AreaMeasureValue {
  id: AreaMeasureId;
  value_m2: number | null;
  tolerance: Tolerance;
  interpretationKey: string;
  inputCase: string;
  /** Status of the measurement itself (e.g. Unknown if a plate area is missing). */
  status: Status;
  note?: string;
}

/* ========================================================== design inputs */

export type PlateUse =
  | "residential"
  | "lobby"
  | "amenity"
  | "parking"
  | "services"
  | "retail"
  | "roof-structure";

/** Tagged sub-areas within a plate, used by area-measure inclusion rules. */
export type AreaTag =
  | "balcony-open"
  | "balcony-enclosed"
  | "corridor-open"
  | "core-stair"
  | "core-lift"
  | "shaft"
  | "mechanical"
  | "parking"
  | "ramp"
  | "refuse"
  | "roof-garden";

export interface FloorPlate {
  id: string;
  /** 0 = ground, positive upwards. Basements are separate. */
  level: number;
  polygon: Polygon;
  /** Finished floor level, datum siteGrade. */
  bottom: Height;
  floorToFloor_m: number;
  use: PlateUse;
  tagged?: { tag: AreaTag; area_m2: number; polygon?: Polygon }[];
}

export interface Basement {
  id: string;
  /** -1, -2, ... */
  level: number;
  polygon: Polygon;
  /** Finished floor, datum siteGrade (negative). */
  floor: Height;
  clearHeight_m: number;
  use: "parking" | "services" | "storage" | "mixed";
  tagged?: { tag: AreaTag; area_m2: number; polygon?: Polygon }[];
}

export interface ParkingStall {
  id: string;
  levelRef: string; // plate or basement id
  corners: [Vec2, Vec2, Vec2, Vec2];
  kind: "standard" | "accessible" | "mechanical";
  angle_deg: 0 | 30 | 45 | 60 | 90;
}

export interface ParkingAisle {
  id: string;
  levelRef: string;
  polygon: Polygon;
  width_m: number;
  oneWay: boolean;
}

export interface ParkingRamp {
  id: string;
  fromLevelRef: string; // level id or "street"
  toLevelRef: string;
  polygon: Polygon;
  length_m: number;
  rise_m: number;
  width_m: number;
  /** Inner radius for curved ramps. */
  innerRadius_m?: number;
}

export interface ParkingObstacle {
  id: string;
  levelRef: string;
  polygon: Polygon;
  kind: "column" | "core" | "shaft" | "wall" | "other";
}

/** Physical layout validation record, produced by geometry's validator. */
export interface LayoutValidation {
  validator: string;
  validatorVersion: string;
  validatedAt: string;
  /** Limits used by the validator, each with its legal source (from rules.json). */
  limitsRef: string;
  checks: {
    stallsInsideLevels: boolean;
    stallsNonOverlapping: boolean;
    stallsClearOfColumnsCoresObstacles: boolean;
    stallDimensionsOk: boolean;
    aisleWidthsOk: boolean;
    everyStallReachesAisle: boolean;
    circulationConnectedToStreet: boolean;
    rampsOk: boolean;
    clearHeightOk: boolean;
  };
  issues: string[];
}

export interface ParkingLayout {
  stalls: ParkingStall[];
  aisles: ParkingAisle[];
  ramps: ParkingRamp[];
  obstacles: ParkingObstacle[];
  /** null = not validated -> provided stalls Unknown. */
  validation: LayoutValidation | null;
}

export interface DesignInput {
  contractVersion: ContractVersion;
  id: string;
  label: string;
  plates: FloorPlate[];
  basements: Basement[];
  /** null = no physical parking modelled -> parking rules Unknown (never Pass). */
  parking: ParkingLayout | null;
  /** Fire-access route at grade as simple polygons (a ring is several pieces). null = not modelled. */
  fireRoute: Polygon[] | null;
  /** Planted / water-permeable ground at grade. null = not modelled -> dependent rules Unknown. */
  permeableGround: Polygon[] | null;
  units: {
    count: number | null;
    minUnitArea_m2: number | null;
    /** v2. Unit sizes; lets "only units >= 60 m2" be counted. Absent -> that reading uses count (stricter). */
    mix?: { area_m2: number; count: number }[];
  };
  /** Highest point incl. roof structures, datum siteGrade. */
  top: Height;
  farBonusClaims: { kind: string; ratio: number; evidence: string | null }[];
  /**
   * v2. MR33 cl. 29/1. Absent or null -> the bay part of R14 is Unknown.
   * applianceBays: open standing areas >= 3 x 10 m, not under any link bridge.
   * ambulanceBay: >= 2.40 x 7 m, clear height >= 2.85 m, walk to the fire lift / exit <= 60 m.
   */
  fireAccess?: {
    applianceBays: Polygon[];
    ambulanceBay: { polygon: Polygon; clearHeight_m: number; walkToFireLift_m: number | null } | null;
    /**
     * v3. Position of the external fire-brigade inlet the appliance bay serves (design-declared).
     * MR33 cl. 29/1(1) gives no distance, so this is disclosed beside R14 and never makes it Pass.
     */
    fireBrigadeInlet?: Vec2 | null;
  } | null;
  /** v2. Vehicle entrances on the plot boundary. Absent -> R23 Unknown. */
  vehicleEntrances?: { id: string; roadId: string; centre: Vec2; width_m: number; twoWay: boolean }[];
  /** v3. Building (pedestrian) entrances. Absent -> R22's 6 m ramp distance is checked to vehicle entrances only (capped). */
  pedestrianEntrances?: { id: string; centre: Vec2 }[];
  /**
   * v3. Design-declared conditions shown beside the results. Never read by a rule, never change a
   * status. Examples: transfer beams at grid columns in ramp lanes; an estimated walking distance.
   */
  conditions?: { id: string; text: string; ruleIds?: string[] }[];
}

/* ============================================================ rule defs */

export type RuleCategory =
  | "zoning"
  | "intensity"
  | "open-space"
  | "setback"
  | "height"
  | "high-rise"
  | "overlay"
  | "parking"
  | "process"
  | "envelope";

/** A legal parameter. `value: null` = not yet established (rule cannot Pass or Fail). */
export interface LegalParam {
  value: number | string | boolean | null;
  unit?: Unit;
  provenance: LegalProvenance;
}

export interface RuleDef {
  id: string; // "R1".."R26"
  title: string;
  category: RuleCategory;
  statement: string;
  appliesWhen: string;
  params: Record<string, LegalParam>;
  /** Interpretation question ids this rule depends on. */
  interpretations: string[];
  /** Dotted input paths into SiteInput / DesignInput; missing -> Unknown. */
  inputs: string[];
  /** Approximate inputs this rule is re-run at expanded/contracted bounds for. */
  approximateInputs: string[];
  datums: DatumId[];
  areaMeasures: AreaMeasureId[];
  /** Cannot Pass without an external approval (EIA, committee): best is Conditional. */
  requiresExternalApproval: boolean;
  impl: "skeleton" | "implemented" | "tested";
  /**
   * Building types this rule's encoding has been reviewed for. A type not listed ->
   * Unknown, displayLabel NOT_EVALUATED_FOR_TYPE_LABEL.
   */
  buildingTypes: BuildingType[];
  notes?: string[];
}

export interface RulesFile {
  contractVersion: ContractVersion;
  zone: ZoneCode;
  /** Types with a complete rule set (v1: ["condominium"]). Others get a partial, labelled check. */
  evaluatedBuildingTypes: BuildingType[];
  /**
   * Defaults behind Tolerance.basis "rule-default": used when a data source states no
   * accuracy (e.g. BMA road widths). `input` uses RuleDef.approximateInputs ids ("roads.*.width").
   */
  toleranceDefaults: { input: string; tolerance: Tolerance; rationale: string }[];
  areaMeasures: AreaMeasureDef[];
  interpretations: InterpretationQuestion[];
  rules: RuleDef[];
}

/* ============================================================ evaluation */

/**
 * One approximate-input case. Every rule is evaluated at: nominal; each approximate input
 * alone at its contracted (-1) and expanded (+1) bound; all inputs contracted; all
 * inputs expanded. For the plot, "expanded" = boundary offset outward by its tolerance.
 */
export interface InputCase {
  id: string; // "nominal", "plot:+", "roads.r1.width:-", "all:+", "all:-"
  perturbations: Record<string, -1 | 0 | 1>;
}
/*
 * Plot bounds (v4). The contracted bound is the set of points at least d inside the plot
 * (erosion by a disk of radius d); the expanded bound is the set of points within d of it
 * (dilation, round joins). Both are computed 1 cm conservatively. The user's ring is never
 * changed. The contracted bound may be several pieces; its area is their sum. A drawn edge
 * shorter than the shrink simply has no counterpart at that bound. RoadFrontage.plotEdgeIndices
 * are traced to each bound: a road whose edges have no counterpart at a bound makes that road's
 * edge checks Unknown at that bound, with the reason. If the contracted region is empty (or under
 * 1 m2), geometry returns "offset-collapsed" and every case at that bound is Unknown.
 */

/** How one plot bound relates to the drawn plot, disclosed with each evaluation. */
export interface PlotBoundTrace {
  bound: "contracted" | "expanded";
  distance_m: number;
  /** Pieces the bound is made of; 0 when the contracted bound is empty. */
  pieces: number;
  area_m2: number | null;
  /** Per drawn plot edge (index = edge): boundary parts that come from it at this bound and their total length. 0 parts = the edge is gone. */
  edges: { edge: number; parts: number; length_m: number }[];
  /** Set when the bound is empty or cannot be built; also states the bound accuracy. */
  reason?: string;
}

export interface CaseResult {
  /** Stable key of the chosen option per question, e.g. "I-gfa-balcony=excluded". */
  interpretationKey: string;
  inputCase: string;
  status: Status;
  measured?: { value: number; unit: Unit };
  limit?: { value: number; unit: Unit; comparator: "<=" | ">=" | "<" | ">" | "==" };
  reason: string;
}

export interface RuleResult {
  ruleId: string;
  title: string;
  status: Status;
  summary: string;
  cases: CaseResult[];
  governing?: { interpretationKey: string; inputCase: string };
  missingInputs: string[];
  /** Shown on the checklist row. */
  sources: LegalProvenance[];
  inputsDisclosed: { input: string; value: number | null; unit: Unit; tolerance: Tolerance; provenance: InputProvenance }[];
  /** Why an all-cases Pass was capped to Conditional. */
  caps: string[];
  /** Optional display label, e.g. PARKING_UNVERIFIED_LABEL. Status is still one of four. */
  displayLabel?: string;
}

/** Constraint parameters rules hands to geometry for envelope construction. */
export interface EnvelopeSpec {
  /** Per plot edge: minimum setback at each input case, with the rule that set it. */
  edgeSetbacks: { edgeIndex: number; distance_m: number; ruleId: string; inputCase: string }[];
  /** Openings-side minimum boundary distance (for faces with windows/balconies). */
  openingDistance_m: { value: number; ruleId: string } | null;
  /** Inclined height planes from a road: height <= ratio * horizontal distance from far road edge. */
  roadHeightPlanes: {
    roadId: string;
    ratio: number;
    datum: "roadCrown";
    ruleId: string;
    /** v2. Road width to use (the case bound; 0 for a road of unknown width). */
    widthUsed_m?: number;
    /** v2. Lower the plane by this much (site-grade reading of I-height-plane-datum, crown above grade). */
    lowerBy_m?: number;
    /** v2. Gap from the plot edge to the road's near line; far line = edge + nearLineOffset_m + widthUsed_m. */
    nearLineOffset_m?: number;
    /** v2. Road tested in a case pair because its public status is unknown. */
    conditionalOnPublic?: boolean;
  }[];
  /** Absolute caps, each in its own datum (never pre-converted). */
  heightCaps: { height: Height; ruleId: string }[];
  /** Fire-access ring width and whether basement may extend below it. */
  fireRing: { width_m: number; basementBelowAllowed: boolean; ruleId: string } | null;
  status: Status;
  notes: string[];
}

export interface DesignEvaluation {
  contractVersion: ContractVersion;
  designId: string;
  /** Echo of site.buildingType; evaluated = it is in RulesFile.evaluatedBuildingTypes. */
  buildingType: { type: BuildingType; evaluated: boolean };
  selection: InterpretationSelection;
  inputCases: InputCase[];
  areas: AreaMeasureValue[];
  results: RuleResult[];
  /** Worst rule status. */
  overall: Status;
  /** v4. How the contracted and expanded plot bounds relate to the drawn plot. Absent when there is no absolute tolerance in metres. */
  plotBounds?: { contracted: PlotBoundTrace; expanded: PlotBoundTrace };
}

/** Engine entry points (implemented in src/engine/index.ts). */
export interface EngineApi {
  readonly contractVersion: ContractVersion;
  envelope(site: SiteInput, selection: InterpretationSelection): EnvelopeSpec | GeometryFailure;
  evaluate(
    site: SiteInput,
    design: DesignInput,
    selection: InterpretationSelection,
  ): DesignEvaluation | GeometryFailure;
}
