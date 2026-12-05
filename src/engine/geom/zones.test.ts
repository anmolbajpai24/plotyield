/**
 * Phase 1 zones vs the independent Shapely model (reference/shapely/expected/zone-scenarios.json).
 * Parameters come from tests/fixtures/plots/zone-scenarios.json: test values, not rule values.
 */
import { describe, expect, it } from 'vitest';
import plot01 from '../../../tests/fixtures/plots/valid/irregular-01.json';
import plot02 from '../../../tests/fixtures/plots/valid/irregular-02.json';
import plot03 from '../../../tests/fixtures/plots/valid/neck-01.json';
import scenarioFile from '../../../tests/fixtures/plots/zone-scenarios.json';
import zoneRef from '../../../reference/shapely/expected/zone-scenarios.json';
import { assertValidPlot } from './validate';
import { gridArea } from './measure';
import { offsetPlotEdges } from './offset';
import { ARC_TOLERANCE_M, boundaryBand, heightPlaneZone, intersectPieces, overlapArea, piecesArea, setbackZone, uniformSetbackZone } from './zones';
import { ringProblems } from './validate';
import type { XY } from './projection';
import { difference, frameFor, netArea, union } from './clip';

const AREA_TOL_M2 = 0.01;
const plots: Record<string, any> = { 'irregular-01': plot01, 'irregular-02': plot02, 'neck-01': plot03 };
const refs: any[] = (zoneRef as any).results;

/** Smallest distance from a point to a segment. */
function segDist(p: XY, a: XY, b: XY): number {
  const abx = b[0] - a[0], aby = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / (abx * abx + aby * aby)));
  return Math.hypot(p[0] - a[0] - t * abx, p[1] - a[1] - t * aby);
}

const scenarioTable: [string, any][] = ((scenarioFile as any).scenarios as any[]).map((s) => [s.plot, s]);

describe.each(scenarioTable)('zones on %s vs Shapely', (id, scn) => {
  const ring = assertValidPlot(plots[id]).ringUtm;
  const ref = refs.find((r) => r.plot === id);
  const n = ring.length;

  for (const [name, dists] of Object.entries(scn.setbacks as Record<string, number[]>)) {
    it(`setback zone "${name}" area and piece count`, () => {
      const r = setbackZone(ring, dists.map((distanceM, edgeIndex) => ({ edgeIndex, distanceM })));
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const area = piecesArea(r.pieces);
      const want = ref.setbacks[name];
      const delta = Math.abs(area - want.area_m2);
      console.log(`[geom] ${id} setback ${name}  ts=${area.toFixed(6)} (${r.pieces.length}p)  shapely=${want.area_m2.toFixed(6)} (${want.parts}p)  |Δ|=${delta.toExponential(2)} m²`);
      expect(r.pieces.length).toBe(want.parts);
      expect(delta).toBeLessThanOrEqual(AREA_TOL_M2);
      // Conservative: every corner of the zone is at least d from each edge (never closer).
      for (const piece of r.pieces) for (const p of piece) for (let e = 0; e < n; e++)
        if (dists[e]! > 0) expect(segDist(p, ring[e]!, ring[(e + 1) % n]!)).toBeGreaterThanOrEqual(dists[e]!);
    });
  }

  for (const w of scn.bands as number[]) {
    it(`boundary band ${w} m: simple pieces tiling the band`, () => {
      const r = boundaryBand(ring, w);
      if (!r.ok) console.log(`[geom] ${id} band ${w} m FAILED: ${r.error.message}`);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const mitreOk = offsetPlotEdges(ring, w, -1).ok;
      if (r.method === 'per-edge') expect(r.pieces.length).toBe(n);
      else expect(r.method).toBe('split');
      void mitreOk;
      // Simple at the 1 µm output grid (the 1 mm rule is for user-drawn plots, not dense arcs).
      for (const piece of r.pieces) expect(ringProblems(piece.map(([x, y]) => [x - ring[0]![0], y - ring[0]![1]] as const), 1e-6)).toEqual([]);
      const area = piecesArea(r.pieces);
      const want = ref.bands[String(w)].area_m2;
      const delta = Math.abs(area - want);
      console.log(`[geom] ${id} band ${w} m  ts=${area.toFixed(6)} (${r.pieces.length} pieces, ${r.method ?? 'split'})  shapely=${want.toFixed(6)}  |Δ|=${delta.toExponential(2)} m²`);
      expect(delta).toBeLessThanOrEqual(AREA_TOL_M2);
      // Band + inner zone = plot (nothing lost or doubled).
      const inner = uniformSetbackZone(ring, w);
      expect(inner.ok).toBe(true);
      if (inner.ok) expect(Math.abs(area + piecesArea(inner.pieces) - gridArea(ring))).toBeLessThan(AREA_TOL_M2);
      // Pieces do not overlap each other.
      for (let i = 0; i < r.pieces.length; i++)
        for (let j = i + 1; j < r.pieces.length; j++) expect(overlapArea([r.pieces[i]!], [r.pieces[j]!])).toBeLessThan(1e-6);
    });
  }

  for (const h of scn.heights as number[]) {
    it(`height-plane zone at ${h} m`, () => {
      const r = heightPlaneZone(ring, scn.planes, h);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const area = piecesArea(r.pieces);
      const want = ref.planes[String(h)];
      const delta = Math.abs(area - want.area_m2);
      console.log(`[geom] ${id} plane h=${h} m  ts=${area.toFixed(6)} (${r.pieces.length}p)  shapely=${want.area_m2.toFixed(6)} (${want.parts}p)  |Δ|=${delta.toExponential(2)} m²`);
      expect(r.pieces.length).toBe(want.parts);
      expect(delta).toBeLessThanOrEqual(AREA_TOL_M2);
    });
  }
});

describe('zone invariants', () => {
  const ring = assertValidPlot(plot01).ringUtm;

  it('zero setbacks return the plot itself', () => {
    const r = setbackZone(ring, []);
    expect(r.ok && Math.abs(piecesArea(r.pieces) - gridArea(ring))).toBeLessThan(1e-6);
  });

  it('two entries for one edge: the larger governs', () => {
    const a = setbackZone(ring, [{ edgeIndex: 0, distanceM: 3 }, { edgeIndex: 0, distanceM: 7 }]);
    const b = setbackZone(ring, [{ edgeIndex: 0, distanceM: 7 }]);
    expect(a.ok && b.ok && Math.abs(piecesArea(a.pieces) - piecesArea(b.pieces))).toBeLessThan(1e-9);
  });

  it('a setback too large for the plot leaves nothing (no error, no reshaping)', () => {
    const r = uniformSetbackZone(ring, 60);
    expect(r.ok && r.pieces.length).toBe(0);
  });

  it('rejects an edge index that does not exist', () => {
    expect(() => setbackZone(ring, [{ edgeIndex: 9, distanceM: 1 }])).toThrow(RangeError);
  });

  it('heights below the road width never cut', () => {
    const r = heightPlaneZone(ring, [{ edgeIndices: [0], roadWidthM: 10, ratio: 2 }], 20);
    expect(r.ok && Math.abs(piecesArea(r.pieces) - gridArea(ring))).toBeLessThan(1e-6);
  });

  it('envelope slice = setback zone ∩ height-plane zone, and shrinks as height rises', () => {
    const base = uniformSetbackZone(ring, 6);
    let prev = Infinity;
    for (const h of [20, 30, 40, 50]) {
      const plane = heightPlaneZone(ring, [{ edgeIndices: [0], roadWidthM: 10, ratio: 2 }], h);
      expect(base.ok && plane.ok).toBe(true);
      if (!base.ok || !plane.ok) return;
      const slice = intersectPieces(base.pieces, plane.pieces);
      expect(slice.ok).toBe(true);
      if (!slice.ok) return;
      const a = piecesArea(slice.pieces);
      expect(a).toBeLessThanOrEqual(prev + 1e-9);
      prev = a;
    }
  });

  it('netArea is signed: a courtyard (outer minus hole) is not over-counted', () => {
    const outer: XY[] = [[0, 0], [30, 0], [30, 30], [0, 30]];
    const court: XY[] = [[10, 10], [20, 10], [20, 20], [10, 20]];
    const f = frameFor(outer);
    const ring = difference([outer], [court], f);
    expect(ring.length).toBe(2); // outer + hole
    expect(netArea(ring)).toBeCloseTo(900 - 100, 6);
    expect(netArea(union([outer, court], f))).toBeCloseTo(900, 6);
  });

  // Discs are grown by the arc tolerance, so any value stays conservative; ≤ 1 mm keeps zones within 0.01 m² of Shapely.
  it(`arc tolerance is ${ARC_TOLERANCE_M} m`, () => expect(ARC_TOLERANCE_M).toBeLessThanOrEqual(1e-3));
});
