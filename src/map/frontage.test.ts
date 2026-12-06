import { describe, expect, it } from 'vitest';
import { fromUtm, toUtm } from '../engine/geom';
import { detectFrontage, type BmaRoad } from './frontage';
import type { LngLatPair } from './plotInput';

// Build lng/lat from local metres around a Bangkok origin.
const O = toUtm([100.57, 13.73]);
const ll = (x: number, y: number) => [...fromUtm([O[0] + x, O[1] + y])] as LngLatPair;
// Irregular plot: south edge (0) faces an east-west road 12 m south of it.
const plot: LngLatPair[] = [ll(0, 0), ll(40, 0), ll(48, 30), ll(10, 38), ll(-6, 18)];
// A north-south cross road at x = 120 (another public road, ROW 40 m).
const cross = (rowM: number | null = 40, name = 'ถนนตัดผ่าน'): BmaRoad => ({
  layer: 0, objectId: 99, name, rowM, surfaceM: null, start: null, end: null, paths: [[ll(120, -200), ll(120, 200)]],
});
const road = (o: Partial<BmaRoad> & { y: number }): BmaRoad => ({
  layer: 0, objectId: 1, name: 'ถนนทดสอบ', rowM: 24, surfaceM: 18, start: 'ถนนก', end: 'ถนนข',
  paths: [[ll(-100, o.y), ll(150, o.y)]], ...o,
});

describe('detectFrontage', () => {
  it('finds the road-facing edge and carries BMA width with the rules default tolerance', () => {
    const [f, ...rest] = detectFrontage(plot, [road({ y: -12 }), cross()]);
    expect(rest).toHaveLength(0);
    expect(f!.plotEdgeIndices).toEqual([0]);
    expect(f!.width).toMatchObject({ value: 24, tolerance: { value: 1, basis: 'rule-default' }, provenance: { source: 'bma-gis' } });
    expect(f!.widthDefinition).toBe('right-of-way');
    expect(f!.edgeProvenance.source).toBe('derived');
    // bottleneck = min(fronting road 24, cross road 40); reaches ANOTHER road (gm-rules ruling)
    expect(f!.continuity).toMatchObject({ value: 24, reachesRoadName: 'ถนนตัดผ่าน', tolerance: { value: 1, basis: 'rule-default' } });
    expect(f!.continuity.evidence).toMatch(/OBJECTID 99/);
  });
  it('continuity is the bottleneck: a narrow connecting road limits it', () => {
    const [f] = detectFrontage(plot, [road({ y: -12 }), cross(8)]);
    expect(f!.continuity.value).toBe(8);
  });
  it('continuity is null (not 0) when no junction or an unknown width', () => {
    expect(detectFrontage(plot, [road({ y: -12 })])[0]!.continuity.value).toBeNull();
    expect(detectFrontage(plot, [road({ y: -12, rowM: null }), cross()])[0]!.continuity.value).toBeNull();
  });
  it('ignores a road that is too far away or not parallel', () => {
    expect(detectFrontage(plot, [road({ y: -40 })])).toHaveLength(0);
    expect(detectFrontage(plot, [{ ...road({ y: 0 }), paths: [[ll(20, -60), ll(20, -10)]] }])).toHaveLength(0);
  });
  it('disagreeing overlapping BMA records become midpoint ± half-range, source-stated', () => {
    const [f] = detectFrontage(plot, [road({ y: -12, objectId: 741, rowM: 24 }), road({ y: -13, objectId: 739, rowM: 32 }), cross()]);
    expect(f!.width.value).toBe(28);
    expect(f!.width.tolerance).toMatchObject({ value: 4, basis: 'source-stated' });
    expect(f!.width.tolerance.note).toMatch(/741.*739|739.*741/);
    expect(f!.continuity.value).toBe(24); // narrowest record
  });
  it('flags abutment as uncertain when the edge sits well beyond the road reserve', () => {
    const [f] = detectFrontage(plot, [road({ y: -19 })]); // half ROW 12 + 7 m gap
    expect(f!.edgeProvenance.note!.startsWith('ABUTMENT UNCERTAIN:')).toBe(true);
    expect(f!.plotEdgeIndices).toEqual([0]); // kept, not dropped
    expect(f!.edgeProvenance.note!).toMatch(/^ABUTMENT UNCERTAIN: edge 1 lies /); // human text is 1-based; the index stays 0
    expect(f!.edgeProvenance.note!).not.toMatch(/edge 0/);
  });
  it('a dead-end soi with no junction has continuity not established', () => {
    const [f] = detectFrontage(plot, [{ ...road({ y: -8, name: 'ซอยทดสอบ', rowM: 8 }), paths: [[ll(-30, -8), ll(80, -8)]] }]);
    expect(f!.continuity.value).toBeNull();
  });
  it('a soi reaching a wide road takes min(soi, road)', () => {
    const [f] = detectFrontage(plot, [{ ...road({ y: -8, name: 'ซอยทดสอบ', rowM: 8 }), paths: [[ll(-30, -8), ll(120, -8)]] }, cross()]);
    expect(f!.continuity).toMatchObject({ value: 8, reachesRoadName: 'ถนนตัดผ่าน' });
  });
});
