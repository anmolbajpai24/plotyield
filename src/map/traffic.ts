/**
 * Contract v2 SiteInput.trafficFeatures from candidates.json.
 *
 * The data file stores points as lng/lat ("atLngLat") because the plot's LocalFrame is only fixed
 * when the plot is set (origin = first vertex). This converts them into that frame with geometry's
 * toUtm, so the engine sees metres in the same frame as the plot. Tolerances and provenance pass
 * through unchanged; nothing is snapped, merged or dropped.
 */
import type { LocalFrame, SiteInput } from '../contracts/engine';
import { toUtm } from '../engine/geom';
import type { LngLatPair } from './plotInput';

export type TrafficFeatures = NonNullable<SiteInput['trafficFeatures']>;
type Point = TrafficFeatures['junctionCurveStarts'][number];
export type RawTrafficPoint = Omit<Point, 'at'> & { atLngLat: LngLatPair };
export interface RawTrafficFeatures extends Omit<TrafficFeatures, 'junctionCurveStarts' | 'bridgeRampFeet'> {
  junctionCurveStarts: RawTrafficPoint[];
  bridgeRampFeet: RawTrafficPoint[];
}

export function trafficToFrame(raw: RawTrafficFeatures, frame: LocalFrame): TrafficFeatures {
  const [ox, oy] = frame.originUtm;
  const conv = ({ atLngLat, ...rest }: RawTrafficPoint): Point => {
    const [x, y] = toUtm(atLngLat);
    return { ...rest, at: [x - ox, y - oy] };
  };
  return {
    state: raw.state,
    junctionCurveStarts: raw.junctionCurveStarts.map(conv),
    bridgeRampFeet: raw.bridgeRampFeet.map(conv),
    provenance: raw.provenance,
  };
}

/** For a hand-drawn plot nothing is sourced: R23 distance checks stay Unknown. */
export const UNKNOWN_TRAFFIC: TrafficFeatures = {
  state: 'unknown',
  junctionCurveStarts: [],
  bridgeRampFeet: [],
  provenance: { source: 'derived', note: 'Junctions and bridge ramps not sourced for a drawn plot.' },
};
