// Public surface of the geometry engine. No regulatory meaning lives here.
export { PROJECTION, toUtm, toLocalGrid, fromUtm, gridScaleFactor, isInProjectionZone, type LngLat, type XY } from './projection';
export {
  validatePlot,
  assertValidPlot,
  InvalidGeometryError,
  TOUCH_TOLERANCE_M,
  MIN_AREA_M2,
  MAX_VERTICES,
  type ValidPlot,
  type ValidationResult,
  type GeomError,
  type GeomErrorCode,
  ringProblems,
  type RingProblem,
} from './validate';
export { measurePlot, gridArea, centroid, type PlotMeasures, type PlotEdge } from './measure';
export { offsetPlotEdges, type OffsetResult, type PlotBound } from './offset';
export { BOUND_ACCURACY_M, plotBounds, type PlotBoundGeometry, type PlotBoundResult } from './bounds';
export { insetUniform, difference, intersection, union, netArea, frameFor, PRECISION_DECIMALS, MITRE_LIMIT, type Frame, type Ring } from './clip';
export {
  setbackZone,
  uniformSetbackZone,
  boundaryBand,
  heightPlaneZone,
  intersectPieces,
  overlapArea,
  piecesArea,
  ARC_TOLERANCE_M,
  OUTPUT_MIN_GAP_M,
  type EdgeDistance,
  type RoadPlane,
  type ZoneResult,
  differencePieces,
} from './zones';
export {
  computeEnvelope,
  MAX_HEIGHT_M,
  type EnvelopeInput,
  type EnvelopeRoad,
  type EnvelopeBand,
  type EnvelopeRemoval,
  type EnvelopeResult,
  type ConstraintKind,
} from './envelope';
export { outsetUniform } from './clip';
export {
  validateParkingLayout,
  stallRequirement,
  VALIDATOR_ID,
  VALIDATOR_VERSION,
  type ParkingLimits,
  type ParkingLevel,
  type ParkingEntrance,
  type ValidateParkingInput,
} from './parking/validate';
export { packParking, type PackInput, type PackAccess, type PackResult, type PackGrid } from './parking/pack';
export { packStack, packStackSide, searchGridOrigin, type PackStackInput, type PackStackResult, type StackFloor, type GridSearchOption, type GridSearchResult } from './parking/stack';
export { envelopeSectioner, type EnvelopeSectioner } from './envelope';
export {
  fitRect,
  stackPlates,
  placeCore,
  placeRamp,
  isInside,
  MASSING_AREA_EPS_M2,
  type FitRectOptions,
  type FitRect,
  type StackOptions,
  type StackedLevel,
  type StackResult,
} from './massing';
export { freeIntervalsX, freeIntervalsY, type Interval } from './strips';
