import { describe, expect, it } from 'vitest';
import { CONDITIONAL_GHOST_COLOUR, envelopeKey, envelopeLegend, envelopeToGeoJSON, groupRings, STATUS_COLOUR } from './envelopeLayer';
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

describe('per-road R11 parts', () => {
  const env = {
    status: 'Unknown', top_m: 30, notes: [], computed: null, slices: [],
    constraints: [
      { id: 'heightPlane:R11', ruleId: 'R11', visible: false, removed: [{ bottom_m: 0, top_m: 30, pieces: [[sq(0, 0, 10)]] }] },
      { id: 'heightPlane:R11:A-soi53', ruleId: 'R11', partOf: 'heightPlane:R11', roadId: 'A-soi53', visible: false, removed: [{ bottom_m: 10, top_m: 30, pieces: [[sq(0, 0, 5)]] }] },
      { id: 'heightPlane:R11:A-lane', ruleId: 'R11', partOf: 'heightPlane:R11', roadId: 'A-lane', conditionalOnPublic: true, visible: false, removed: [{ bottom_m: 20, top_m: 30, pieces: [[sq(5, 5, 5)]] }] },
    ],
  } as unknown as EnvelopeView;

  it('draws only the parts (not the combined entry) and marks the conditional lane', () => {
    const removed = envelopeToGeoJSON(env, frame, null).features.filter((f) => f.properties.kind === 'removed');
    expect(removed.map((f) => f.properties.constraintId).sort()).toEqual(['heightPlane:R11:A-lane', 'heightPlane:R11:A-soi53']);
    const lane = removed.find((f) => f.properties.constraintId!.endsWith('A-lane'))!;
    expect(lane.properties.conditional).toBe(true);
    expect(lane.properties.colour).toBe(CONDITIONAL_GHOST_COLOUR);
    expect(removed.find((f) => f.properties.constraintId!.endsWith('A-soi53'))!.properties.conditional).toBe(false);
  });

  it('a visible combined constraint draws no ghost; highlighting it draws its parts', () => {
    const vis = { ...env, constraints: env.constraints.map((c) => ({ ...c, visible: true })) } as unknown as EnvelopeView;
    expect(envelopeToGeoJSON(vis, frame, null).features.filter((f) => f.properties.kind === 'removed')).toHaveLength(0);
    expect(envelopeToGeoJSON(vis, frame, 'heightPlane:R11').features.filter((f) => f.properties.kind === 'removed')).toHaveLength(2);
  });

  it('legend explains dashed amber only when a conditional part removes space', () => {
    expect(envelopeLegend(env)).toContain('Dashed amber');
    const noCond = { ...env, constraints: env.constraints.map((c) => ({ ...c, conditionalOnPublic: false })) } as unknown as EnvelopeView;
    expect(envelopeLegend(noCond)).not.toContain('Dashed amber');
  });
});

describe('envelope source economy', () => {
  const frame2 = { crs: 'EPSG:32647-local' as const, origin: { lat: 13.73, lon: 100.57 }, originUtm: [669000, 1518000] as [number, number] };
  const mk = (slices: unknown, removed: unknown) => ({ status: 'Unknown', top_m: 6, notes: [], computed: null, slices, constraints: [{ id: 'setback:R10', ruleId: 'R10', visible: true, removed }] }) as unknown as EnvelopeView;

  it('key changes only when slices, removed arrays, visibility, status, highlight or frame references change', () => {
    const slices = [{ bottom_m: 0, top_m: 3, datum: 'siteGrade', pieces: [sq(0, 0, 10)] }];
    const removed = [{ bottom_m: 0, top_m: 3, pieces: [[sq(0, 0, 2)]] }];
    const a = mk(slices, removed);
    const same = { ...a, top_m: 99 } as EnvelopeView; // a new wrapper object with the same arrays
    expect(envelopeKey(same, frame2, null)).toBe(envelopeKey(a, frame2, null));
    expect(envelopeKey(a, frame2, 'setback:R10')).not.toBe(envelopeKey(a, frame2, null));
    expect(envelopeKey(mk([...slices], removed), frame2, null)).not.toBe(envelopeKey(a, frame2, null));
    expect(envelopeKey(a, { ...frame2 }, null)).not.toBe(envelopeKey(a, frame2, null));
    expect(envelopeKey(null, frame2, null)).toBe('none');
  });

  it('bands stacked with identical footprints draw as one taller band', () => {
    const env = mk([
      { bottom_m: 0, top_m: 3, datum: 'siteGrade', pieces: [sq(0, 0, 10)] },
      { bottom_m: 3, top_m: 6, datum: 'siteGrade', pieces: [sq(0, 0, 10)] },
      { bottom_m: 6, top_m: 9, datum: 'siteGrade', pieces: [sq(0, 0, 8)] },
    ], null);
    const env2 = envelopeToGeoJSON(env, frame2, null).features.filter((f) => f.properties.kind === 'envelope');
    expect(env2.map((f) => [f.properties.base, f.properties.top])).toEqual([[0, 6], [6, 9]]);
  });
});
