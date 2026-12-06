import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Candidate } from './candidates';
import { edgeFeatures, edgeHoverText, LABEL_OFFSET_M, nearestSegment } from './edgeLabels';
import { toPlotUpdate } from './plotInput';
import { toUtm } from '../engine/geom';

const candidates = (JSON.parse(readFileSync(resolve(__dirname, '../../public/data/candidates.json'), 'utf8')) as { candidates: Candidate[] }).candidates;
const update = (id: string) => { const c = candidates.find((x) => x.id === id)!; const r = toPlotUpdate(c.ring, c.tolerance, c.provenance); if (!r.ok) throw new Error('bad ring'); return { c, u: r.update }; };

describe('edgeFeatures', () => {
  it("candidate B's sixth edge is labelled \"6\" (data index 5)", () => {
    const { c, u } = update('B-phahon');
    const fc = edgeFeatures(u.plot.outer, u.frame);
    const labels = fc.features.filter((f) => f.properties.kind === 'label');
    expect(labels).toHaveLength(c.ring.length); // 16 edges, one label each
    const sixth = labels.find((f) => f.properties.label === '6')!;
    expect(sixth.properties.edge).toBe(5);
    const [a, b] = [u.plot.outer[5]!, u.plot.outer[6]!];
    expect(sixth.properties.length_m).toBeCloseTo(Math.hypot(b[0] - a[0], b[1] - a[1]), 1);
    expect(labels.map((f) => f.properties.label)).toEqual(Array.from({ length: c.ring.length }, (_, i) => String(i + 1)));
  });

  it('labels sit outside the plot by LABEL_OFFSET_M, whichever way the ring winds', () => {
    for (const reverse of [false, true]) {
      const { c, u } = update('A-skv53');
      const outer = reverse ? [...u.plot.outer].reverse() : u.plot.outer;
      const fc = edgeFeatures(outer, u.frame);
      const [ox, oy] = u.frame.originUtm;
      const inside = (x: number, y: number) => { let k = false; for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) { const [xi, yi] = outer[i]!, [xj, yj] = outer[j]!; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) k = !k; } return k; };
      for (const f of fc.features.filter((x) => x.properties.kind === 'label')) {
        const [x, y] = toUtm((f.geometry as GeoJSON.Point).coordinates as [number, number]);
        const e = f.properties.edge;
        const a = outer[e]!, b = outer[(e + 1) % outer.length]!;
        const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const d = Math.hypot(x - ox - mid[0], y - oy - mid[1]);
        expect(d).toBeCloseTo(LABEL_OFFSET_M, 1);
        // a midpoint nudged outward from a convex-enough edge is outside; skip very short edges next to reflex corners
        if (f.properties.length_m > 8) expect(inside(x - ox, y - oy), `${c.id} edge ${e + 1} reverse=${reverse}`).toBe(false);
      }
    }
  });

  it('every edge also has a hit line carrying the same number; hover text is "Edge N · length"', () => {
    const { u } = update('A-skv53');
    const fc = edgeFeatures(u.plot.outer, u.frame);
    const lines = fc.features.filter((f) => f.properties.kind === 'edge');
    expect(lines).toHaveLength(u.plot.outer.length);
    expect(edgeHoverText(lines[0]!.properties)).toMatch(/^Edge 1 · \d+\.\d m$/);
  });

  it('no plot: no features', () => {
    expect(edgeFeatures(null, null).features).toEqual([]);
  });
});


describe('nearestSegment', () => {
  it('chooses the cursor-nearest line when hit areas overlap', () => {
    expect(nearestSegment({ x: 5, y: 1 }, [[{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 4 }, { x: 10, y: 4 }]])?.index).toBe(0);
    expect(nearestSegment({ x: 5, y: 3 }, [[{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 4 }, { x: 10, y: 4 }]])?.index).toBe(1);
  });
});
