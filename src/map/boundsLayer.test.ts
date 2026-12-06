import { describe, expect, it } from 'vitest';
import type { Tolerance, Vec2 } from '../contracts/engine';
import { boundsToGeoJSON, CONTRACTED_COLOUR, EXPANDED_COLOUR } from './boundsLayer';

const frame = { crs: 'EPSG:32647-local' as const, origin: { lat: 13.7255, lon: 100.5775 }, originUtm: [668900, 1518700] as [number, number] };
const tol = (v: number): Tolerance => ({ kind: 'absolute', value: v, unit: 'm', basis: 'capture-method' } as Tolerance);
const rect = (w: number, h: number): Vec2[] => [[0, 0], [w, 0], [w, h], [0, h]];

describe('boundsToGeoJSON', () => {
  it('draws one contracted (inside) and one expanded (outside) dashed ring with the legend', () => {
    const { fc, summary } = boundsToGeoJSON(rect(40, 50), frame, tol(3));
    expect(fc.features.map((f) => f.properties.bound)).toEqual(['contracted', 'expanded']);
    expect(fc.features[0]!.properties.colour).toBe(CONTRACTED_COLOUR);
    expect(fc.features[1]!.properties.colour).toBe(EXPANDED_COLOUR);
    for (const f of fc.features) expect(f.geometry.coordinates[0]).toEqual(f.geometry.coordinates.at(-1)); // closed
    expect(summary?.legend).toBe('Boundary tolerance ±3 m: results must hold for any plot between the dashed lines (blue = inside −3 m, orange = outside +3 m).');
    expect(summary?.warning).toBeNull();
    expect(summary?.details).toEqual([]);
  });

  it('a short edge has no counterpart at −d: named 1-based with its length, plot not reshaped', () => {
    // Edge 2 (index 1) is only 2 m long: a −3 m erosion removes it.
    const outer: Vec2[] = [[0, 0], [30, 0], [30, 2], [0, 40]];
    const { summary } = boundsToGeoJSON(outer, frame, tol(3));
    expect(summary?.details.join(' ')).toMatch(/Edge 2 \(2\.0 m\) has no counterpart at −3 m/);
    expect(summary?.details.join(' ')).not.toMatch(/Edge 1\b/);
  });

  it('an empty contracted plot gives the short warning, and the expanded line is still drawn', () => {
    const { fc, summary } = boundsToGeoJSON(rect(4, 4), frame, tol(3));
    expect(summary?.warning).toBe('Plot is empty at the −3 m tolerance bound: results at that bound are Unknown.');
    expect(fc.features.map((f) => f.properties.bound)).toEqual(['expanded']);
  });

  it('a tolerance that is not an absolute length in metres draws nothing and says so', () => {
    const rel = { kind: 'relative', value: 0.02, basis: 'user-declared' } as unknown as Tolerance;
    const { fc, summary } = boundsToGeoJSON(rect(40, 50), frame, rel);
    expect(fc.features).toHaveLength(0);
    expect(summary?.legend).toMatch(/not an absolute length/);
  });

  it('no plot: nothing', () => {
    expect(boundsToGeoJSON(null, frame, tol(3))).toEqual({ fc: { type: 'FeatureCollection', features: [] }, summary: null });
  });
});
