import { describe, expect, it } from 'vitest';
import { envelopeToGeoJSON, groupRings, STATUS_COLOUR } from './envelopeLayer';
import type { EnvelopeView } from '../state/envelopeView';

const frame = { crs: 'EPSG:32647-local' as const, origin: { lat: 13.73, lon: 100.57 }, originUtm: [669000, 1518000] as [number, number] };
const sq = (x: number, y: number, s: number, cw = false): [number, number][] => {
  const r: [number, number][] = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
  return cw ? r.reverse() : r;
};

describe('envelopeLayer', () => {
  it('groups a clockwise hole into its outer; separate pieces stay separate', () => {
    const g = groupRings([sq(0, 0, 10), sq(2, 2, 2, true), sq(20, 0, 5)]);
    expect(g).toHaveLength(2);
    expect(g[0]).toHaveLength(2);
  });
  it('renders slices with status colour and ghosts only for hidden or highlighted constraints', () => {
    const env = {
      status: 'Conditional', top_m: 6, notes: [], computed: null,
      slices: [{ bottom_m: 0, top_m: 3, datum: 'siteGrade', pieces: [sq(0, 0, 10)] }],
      constraints: [
        { id: 'setback:R8', ruleId: 'R8', visible: false, removed: [{ bottom_m: 0, top_m: 3, pieces: [[sq(10, 0, 2)]] }] },
        { id: 'heightCap:R18', ruleId: 'R18', visible: true, removed: [{ bottom_m: 3, top_m: 6, pieces: [[sq(0, 0, 10)]] }] },
      ],
    } as unknown as EnvelopeView;
    const fc = envelopeToGeoJSON(env, frame, null);
    expect(fc.features.filter((f) => f.properties.kind === 'envelope')[0]!.properties.colour).toBe(STATUS_COLOUR.Conditional);
    expect(fc.features.filter((f) => f.properties.kind === 'removed').map((f) => f.properties.constraintId)).toEqual(['setback:R8']);
    const ring = fc.features[0]!.geometry.coordinates[0]!;
    expect(ring[0]).toEqual(ring[ring.length - 1]); // closed for GeoJSON
    expect(envelopeToGeoJSON(env, frame, 'heightCap:R18').features.some((f) => f.properties.constraintId === 'heightCap:R18')).toBe(true);
  });
});
