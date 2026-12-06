import { describe, expect, it } from 'vitest';
import { lngLatToTile, tileToLngLat, tileRange } from './ground';
import { toUtm } from '../engine/geom';

describe('aerial imagery tiles', () => {
  it('round-trips slippy-map tile coordinates', () => {
    const ll: [number, number] = [100.5794, 13.7246];
    const [x, y] = lngLatToTile(ll, 18);
    const back = tileToLngLat(x, y, 18);
    expect(back[0]).toBeCloseTo(ll[0], 6);
    expect(back[1]).toBeCloseTo(ll[1], 6);
  });

  it('covers the requested radius around the site', () => {
    const frame = { originUtm: toUtm([100.5794, 13.7246]) } as never;
    const r = tileRange(frame, [0, 0], 700, 18);
    // A zoom-18 tile is about 149 m across at Bangkok's latitude.
    expect(r.n * 149).toBeGreaterThanOrEqual(1400);
    expect(r.n).toBeLessThan(16);
  });
});
