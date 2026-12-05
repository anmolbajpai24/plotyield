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
} from './validate';
export { measurePlot, gridArea, centroid, type PlotMeasures, type PlotEdge } from './measure';
export { offsetPlotEdges, type OffsetResult, type PlotBound } from './offset';
export { insetUniform, PRECISION_DECIMALS, MITRE_LIMIT, type Ring } from './clip';
