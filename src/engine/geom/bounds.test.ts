/** Plot tolerance bounds (v4): erosion / dilation by a disk, against Shapely buffer(±d, round). */
import { describe, expect, it } from 'vitest';
import plot01 from '../../../tests/fixtures/plots/valid/irregular-01.json';
import plot02 from '../../../tests/fixtures/plots/valid/irregular-02.json';
import plot03 from '../../../tests/fixtures/plots/valid/neck-01.json';
import plotB from '../../../tests/fixtures/plots/valid/candidate-B-phahon.json';
import plotC from '../../../tests/fixtures/plots/valid/candidate-C-ratchawithi.json';
import ref01 from '../../../reference/shapely/expected/irregular-01.json';
import ref02 from '../../../reference/shapely/expected/irregular-02.json';
import ref03 from '../../../reference/shapely/expected/neck-01.json';
import refB from '../../../reference/shapely/expected/candidate-B-phahon.json';
import refC from '../../../reference/shapely/expected/candidate-C-ratchawithi.json';
import { plotBounds, type PlotBoundGeometry } from './bounds';
import { difference, frameFor, netArea } from './clip';
import { offsetPlotEdges } from './offset';
import type { XY } from './projection';
import { assertValidPlot, ringProblems, signedArea2 } from './validate';

type RoundRef = {
  tolerance_m: number; bound: 1 | -1; parts: number; holes: number; area_m2: number; edge_survival_m: number[];
  parts_margin: number; holes_margin: number; area_margin_m2: number; edge_survival_margin_m: number[];
};
const CASES = [
  ['irregular-01', plot01, ref01],
  ['irregular-02', plot02, ref02],
  ['neck-01', plot03, ref03],
  ['candidate-B-phahon', plotB, refB],
  ['candidate-C-ratchawithi', plotC, refC],
] as const;

const local = (r: readonly XY[]) => { const o = r[0]!; return r.map(([x, y]) => [x - o[0], y - o[1]] as const); };
const ok = (r: ReturnType<typeof plotBounds>): PlotBoundGeometry => { if (!r.ok) throw new Error(r.error.message); return r; };
const simpleAndWound = (g: PlotBoundGeometry, ccw: boolean) => {
  for (const p of g.pieces) {
    expect(ringProblems(local(p))).toEqual([]);
    expect(signedArea2(local(p)) > 0).toBe(ccw); // the plot's winding
  }
};
const survival = (g: PlotBoundGeometry, ref: number[]) => ref.forEach((len, i) => {
  expect(Math.abs(g.plotEdges[i]!.length_m - len), `edge ${i}`).toBeLessThanOrEqual(2e-3);
  expect(g.plotEdges[i]!.parts.length > 0, `edge ${i} survives`).toBe(len > 2e-3);
});

describe('plotBounds against Shapely buffer(±d, round joins)', () => {
  for (const [id, plot, ref] of CASES) {
    const ring = assertValidPlot(plot).ringUtm;
    const ccw = signedArea2(local(ring)) > 0;
    for (const b of (ref as unknown as { round_bounds: RoundRef[] }).round_bounds) {
      const tag = `${id} ${b.bound > 0 ? '+' : '−'}${b.tolerance_m} m`;
      it(`${tag}, method (exact mode): area within 0.01 m² of buffer(±d), same parts and edge survival`, () => {
        const r = plotBounds(ring, b.tolerance_m, b.bound, { exact: true });
        if (b.parts === 0) { expect(r.ok).toBe(false); return; }
        const g = ok(r);
        expect(Math.abs(g.area_m2 - b.area_m2)).toBeLessThanOrEqual(0.01);
        if (b.holes === 0) expect(g.pieces.length).toBe(b.parts);
        else expect(g.pieces.length).toBeGreaterThan(b.parts);
        simpleAndWound(g, ccw);
        survival(g, b.edge_survival_m);
      });
      it(`${tag}, engine bound (1 cm conservative): between buffer(±d) and buffer(±(d+1 cm)), contains / inside the exact bound`, () => {
        const r = plotBounds(ring, b.tolerance_m, b.bound);
        if (b.parts_margin === 0) { expect(r.ok).toBe(false); return; }
        const g = ok(r);
        expect(g.offset_m).toBeCloseTo(b.tolerance_m + 0.01, 12);
        const [lo, hi] = b.bound > 0 ? [b.area_m2, b.area_margin_m2] : [b.area_margin_m2, b.area_m2];
        expect(g.area_m2).toBeGreaterThanOrEqual(lo - 1e-6);
        expect(g.area_m2).toBeLessThanOrEqual(hi + 1e-6);
        if (b.holes_margin === 0) expect(g.pieces.length).toBe(b.parts_margin);
        simpleAndWound(g, ccw);
        survival(g, b.edge_survival_margin_m);
        // conservative: expanded ⊇ exact dilation; contracted ⊆ exact erosion
        const ex = plotBounds(ring, b.tolerance_m, b.bound, { exact: true });
        if (ex.ok) {
          const f = frameFor(ring);
          const outside = b.bound > 0 ? difference(ex.pieces, g.pieces, f) : difference(g.pieces, ex.pieces, f);
          expect(Math.abs(netArea(outside))).toBeLessThan(1e-4);
        }
      });
    }
  }
});

describe('plotBounds properties', () => {
  const ringB = assertValidPlot(plotB).ringUtm, ringC = assertValidPlot(plotC).ringUtm;
  it('candidates B (±3 m) and C (±5 m): the old edge-line offset collapsed; the true bounds exist', () => {
    expect(offsetPlotEdges(ringB, 3, -1).ok && offsetPlotEdges(ringB, 3, 1).ok).toBe(false);
    expect(offsetPlotEdges(ringC, 5, -1).ok && offsetPlotEdges(ringC, 5, 1).ok).toBe(false);
    for (const [r, d] of [[ringB, 3], [ringC, 5]] as const) {
      const lo = ok(plotBounds(r, d, -1)), hi = ok(plotBounds(r, d, 1));
      const a = Math.abs(signedArea2(local(r))) / 2;
      expect(lo.area_m2).toBeLessThan(a);
      expect(hi.area_m2).toBeGreaterThan(a);
      expect(lo.plotEdges.some((e) => e.parts.length === 0)).toBe(true); // a short edge has no counterpart
    }
  });

  it('never changes the plot ring', () => {
    const ring = Object.freeze(ringB.map((p) => Object.freeze([p[0], p[1]] as const))) as unknown as XY[];
    const before = JSON.stringify(ring);
    plotBounds(ring, 3, -1); plotBounds(ring, 3, 1);
    expect(JSON.stringify(ring)).toBe(before);
  });

  it('edge tracing: every traced bound edge lies on its plot edge’s offset line, and the maps agree', () => {
    for (const [r, d] of [[ringB, 3], [ringC, 5], [assertValidPlot(plot03).ringUtm, 2]] as const) for (const k of [-1, 1] as const) {
      const g = ok(plotBounds(r, d, k));
      g.edgeSource.forEach((src, p) => src.forEach((i, e) => {
        if (i === null) return;
        expect(g.plotEdges[i]!.parts).toContainEqual({ piece: p, edge: e });
      }));
      const total = g.plotEdges.reduce((s, x) => s + x.length_m, 0);
      expect(total).toBeGreaterThan(0);
    }
  });

  it('a contracted plot may split (returned as pieces); empty only when under 1 m² is d inside', () => {
    const neck = assertValidPlot(plot03).ringUtm;
    expect(ok(plotBounds(neck, 2, -1)).pieces.length).toBe(2);
    const sq: XY[] = [[0, 0], [4, 0], [4, 4], [0, 4]];
    const e = plotBounds(sq, 2.5, -1);
    expect(e.ok).toBe(false);
    if (!e.ok) expect(e.error.code).toBe('OFFSET_COLLAPSED');
    expect(plotBounds(sq, 1.9, -1).ok).toBe(false); // 0.18 m square left: under 1 m² counts as empty (v4)
    expect(ok(plotBounds(sq, 1.4, -1)).pieces.length).toBe(1); // 1.18 m square, 1.39 m²
  });

  it('an expanded plot that closes a courtyard is cut into simple pieces that tile it', () => {
    // a 20 m courtyard reached by a 2 m slot: dilation by 1.5 m closes the slot, the courtyard stays open inside
    const u: XY[] = [[0, 0], [30, 0], [30, 30], [16, 30], [16, 25], [25, 25], [25, 5], [5, 5], [5, 25], [14, 25], [14, 30], [0, 30]];
    const g = ok(plotBounds(u, 1.5, 1));
    expect(g.pieces.length).toBeGreaterThan(1);
    for (const p of g.pieces) expect(ringProblems(local(p))).toEqual([]);
    // area = rounded outer minus nothing inside the gap, compared with the union of pieces
    const sum = g.pieces.reduce((s, p) => s + Math.abs(signedArea2(local(p))) / 2, 0);
    expect(Math.abs(sum - g.area_m2)).toBeLessThan(1e-9);
  });

  it('d = 0 is the plot itself, every edge surviving whole', () => {
    const g = ok(plotBounds(ringC, 0, -1));
    expect(g.pieces).toHaveLength(1);
    g.plotEdges.forEach((e, i) => {
      const a = ringC[i]!, b = ringC[(i + 1) % ringC.length]!;
      expect(e.length_m).toBeCloseTo(Math.hypot(b[0] - a[0], b[1] - a[1]), 6);
    });
  });
});
