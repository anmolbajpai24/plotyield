import { describe, expect, it } from 'vitest';
import plot01 from '../../../tests/fixtures/plots/valid/irregular-01.json';
import envFile from '../../../tests/fixtures/plots/envelope-scenarios.json';
import { netArea } from './clip';
import { computeEnvelope, envelopeSectioner, type EnvelopeInput } from './envelope';
import { fitRect, isInside, placeCore, placeRamp, stackPlates } from './massing';
import type { XY } from './projection';
import { assertValidPlot } from './validate';
import { piecesArea } from './zones';

const scn: any = (envFile as any).scenarios[0];
const ring = assertValidPlot(plot01).ringUtm;
const base: EnvelopeInput = { ring, spec: scn.spec, inputCase: scn.inputCase, roads: scn.roads, siteGradeAboveMSL_m: scn.siteGradeAboveMSL_m, sliceM: scn.sliceM };
const rect = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

describe('envelopeSectioner', () => {
  it('matches computeEnvelope bands (each band is its top section)', () => {
    const env = computeEnvelope(base), s = envelopeSectioner(base);
    expect(env.ok).toBe(true);
    if (!env.ok) return;
    expect(s.complete).toBe(true);
    for (const b of env.bands) {
      const r = s.at(b.top_m);
      expect(r.ok && Math.abs(piecesArea(r.pieces) - b.area_m2)).toBeLessThan(1e-6);
    }
  });
  it('reports unplaced constraints instead of assuming a datum', () => {
    const s = envelopeSectioner({ ...base, roads: [{ ...scn.roads[0], crownAboveSiteGrade_m: null }] });
    expect(s.complete).toBe(false);
    expect(s.unplaced.map((u) => u.key)).toContain('heightPlane:R11');
  });
});

describe('fitRect', () => {
  it('finds the full 20 × 50 slab in a 40 × 50 rectangle', () => {
    const r = fitRect([rect(0, 0, 40, 50)], { depth_m: 20, minLength_m: 10 })!;
    expect(r.length_m).toBeCloseTo(50, 6);
    expect(isInside([r.ring], [rect(0, 0, 40, 50)])).toBe(true);
  });
  it('honours maxLength and stays near the preferred point', () => {
    const r = fitRect([rect(0, 0, 40, 50)], { depth_m: 10, minLength_m: 10, maxLength_m: 12, near: [35, 45] })!;
    expect(r.length_m).toBeCloseTo(12, 6);
    expect(Math.hypot(r.centre[0] - 35, r.centre[1] - 45)).toBeLessThan(1.5);
  });
  it('fits inside the irregular env-01 ground section, or reports null', () => {
    const s = envelopeSectioner(base).at(3);
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    const r = fitRect(s.pieces, { depth_m: 18, minLength_m: 20 });
    expect(r).not.toBeNull();
    expect(isInside([r!.ring], s.pieces)).toBe(true);
    expect(fitRect(s.pieces, { depth_m: 200, minLength_m: 20 })).toBeNull();
  });
});

describe('stackPlates on env-01', () => {
  const sect = envelopeSectioner(base);
  const g = sect.at(3);
  const slab = g.ok ? fitRect(g.pieces, { depth_m: 16, minLength_m: 20 })! : null;
  const storeys = [4.5, ...Array<number>(60).fill(3.0)];

  it('"stop" keeps one plate shape and stops where it leaves the envelope', () => {
    const r = stackPlates(sect, { footprint: slab!.ring, storeys, mode: 'stop', roofExtra_m: 1.5 });
    expect(r.levels.length).toBeGreaterThan(1);
    expect(['envelope', 'all-storeys']).toContain(r.stoppedBecause);
    for (const l of r.levels) {
      const s = sect.at(l.top_m + 1.5);
      expect(s.ok && isInside(l.pieces, s.pieces)).toBe(true);
      expect(netArea(l.pieces)).toBeCloseTo(netArea([slab!.ring]), 6);
    }
    if (sect.capTop_m !== null) expect(r.top_m + 1.5).toBeLessThanOrEqual(sect.capTop_m + 1e-9);
  });

  it('"clip" steps the mass under the planes; plates never grow with height', () => {
    const r = stackPlates(sect, { footprint: slab!.ring, storeys, mode: 'clip', minPlateArea_m2: 100 });
    expect(r.levels.length).toBeGreaterThan(1);
    let prev = Infinity;
    for (const l of r.levels) {
      const s = sect.at(l.top_m);
      expect(s.ok && isInside(l.pieces, s.pieces)).toBe(true);
      expect(l.area_m2).toBeLessThanOrEqual(prev + 1e-6);
      prev = l.area_m2;
    }
  });

  it('an incomplete envelope is reported on the stack', () => {
    const s2 = envelopeSectioner({ ...base, roads: [{ ...scn.roads[0], crownAboveSiteGrade_m: null }] });
    expect(stackPlates(s2, { footprint: slab!.ring, storeys: [3, 3], mode: 'stop' }).complete).toBe(false);
  });
});

describe('placeCore and placeRamp', () => {
  it('a core sits inside every plate, near the centroid', () => {
    const plates = [rect(0, 0, 40, 20), rect(5, 0, 35, 18)];
    const c = placeCore(plates, 8, 6)!;
    expect(c).not.toBeNull();
    for (const p of plates) expect(isInside([c.ring], [p])).toBe(true);
    expect(Math.hypot(c.centre[0] - 20, c.centre[1] - 9.5)).toBeLessThan(1.5);
    expect(placeCore([rect(0, 0, 5, 5)], 8, 6)).toBeNull();
  });
  it('a ramp runs inward from the entrance and reports whether it stays on the plot', () => {
    const plot = rect(0, 0, 40, 50);
    const r = placeRamp(plot, [20, 0], [0, 1], 6, 20);
    expect(r.insidePlot).toBe(true);
    expect(r.foot[1]).toBeCloseTo(20, 9);
    expect(Math.abs(netArea([r.ring]))).toBeCloseTo(120, 6);
    expect(placeRamp(plot, [20, 0], [0, 1], 6, 60).insidePlot).toBe(false);
  });
});
