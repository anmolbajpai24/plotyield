import { describe, expect, it } from 'vitest';
import p1 from '../../../tests/fixtures/plots/valid/irregular-01.json';
import p2 from '../../../tests/fixtures/plots/valid/neck-01.json';
import { difference, frameFor } from './clip';
import type { XY } from './projection';
import { boxIsFree, freeIntervalsX, freeIntervalsXFast, freeIntervalsY, freeIntervalsYFast, type Box } from './strips';
import { assertValidPlot } from './validate';

// The packer's Clipper-free strip scan must agree with the Clipper-based one it replaced.
describe('freeIntervalsXFast / YFast against Clipper', () => {
  const cases = [p1, p2].map((pl) => {
    const ring = assertValidPlot(pl as never).ringUtm;
    const o = ring[0]!;
    const loc = ring.map((p) => [p[0] - o[0], p[1] - o[1]] as XY);
    const f = frameFor(loc);
    const boxes: Box[] = [{ x0: 10, y0: 10, x1: 14, y1: 14 }, { x0: 20, y0: 5, x1: 22.4, y1: 10 }];
    // the same region two ways: free minus boxes by Clipper (holes), and free + box list
    const holes = boxes.map((b) => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]] as XY[]);
    return { f, free: [loc], cut: difference([loc], holes, f), boxes };
  });
  it('matches to 1e-4 m over many bands, with and without box lists', () => {
    let worst = 0, n = 0;
    const cmp = (a: [number, number][], b: [number, number][]) => {
      expect(b.length).toBe(a.length);
      a.forEach((iv, i) => { worst = Math.max(worst, Math.abs(iv[0] - b[i]![0]), Math.abs(iv[1] - b[i]![1])); });
      n++;
    };
    for (const c of cases) for (let t = -20; t < 80; t += 0.37) for (const h of [0.5, 5, 6]) {
      cmp(freeIntervalsX(c.cut, c.f, t, t + h, -100, 100), freeIntervalsXFast(c.free, t, t + h, -100, 100, c.boxes));
      cmp(freeIntervalsX(c.cut, c.f, t, t + h, -100, 100), freeIntervalsXFast(c.cut, t, t + h, -100, 100));
      cmp(freeIntervalsY(c.cut, c.f, t, t + h, -100, 100), freeIntervalsYFast(c.free, t, t + h, -100, 100, c.boxes));
    }
    expect(n).toBeGreaterThan(3000);
    expect(worst).toBeLessThan(1e-4);
  });
  it('a box touching the band or another box only along an edge does not block it', () => {
    const sq: XY[] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(freeIntervalsXFast([sq], 2, 4, 0, 10, [{ x0: 3, y0: 4, x1: 5, y1: 6 }])).toEqual([[0, 10]]);
    expect(boxIsFree([sq], { x0: 0, y0: 0, x1: 2.4, y1: 5 }, [{ x0: 2.4, y0: 0, x1: 4.8, y1: 5 }])).toBe(true);
    expect(boxIsFree([sq], { x0: 0, y0: 0, x1: 2.5, y1: 5 }, [{ x0: 2.4, y0: 0, x1: 4.8, y1: 5 }])).toBe(false);
    expect(boxIsFree([sq], { x0: 8, y0: 0, x1: 10.1, y1: 5 })).toBe(false);
  });
});
