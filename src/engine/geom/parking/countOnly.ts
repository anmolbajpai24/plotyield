import type { LayoutValidation } from '../../../contracts/engine';

/** A validation record that can never be counted (count-only search results). */
export const COUNT_ONLY = (validatedAt: string, limitsRef: string): LayoutValidation => ({
  validator: 'gm-geometry/count-only', validatorVersion: '0', validatedAt, limitsRef,
  checks: { stallsInsideLevels: false, stallsNonOverlapping: false, stallsClearOfColumnsCoresObstacles: false, stallDimensionsOk: false, aisleWidthsOk: false, everyStallReachesAisle: false, circulationConnectedToStreet: false, rampsOk: false, clearHeightOk: false },
  issues: ['count-only search result: not validated'],
});

