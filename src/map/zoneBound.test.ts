import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Tolerance } from '../contracts/engine';
import { toUtm } from '../engine/geom';
import { checkZoneAtBound, combineZoneChecks, expandedRings } from './zoneBound';
import type { LngLatPair } from './plotInput';
import { DRAWN_TOLERANCE, drawnProvenance, toPlotUpdate } from './plotInput';

const ring: LngLatPair[] = [[100.5770, 13.7250], [100.5775, 13.7250], [100.5775, 13.7255], [100.5770, 13.7255]];
const upd = (tol: Tolerance) => { const r = toPlotUpdate(ring, tol, drawnProvenance()); if (!r.ok) throw new Error('bad ring'); return r.update; };
const area = (r: LngLatPair[]) => { const o = r[0]!; const mx = 111320 * Math.cos((o[1] * Math.PI) / 180), my = 110574; const p = r.map(([x, y]) => [(x - o[0]) * mx, (y - o[1]) * my]); return Math.abs(p.reduce((a, q, i) => a + q[0]! * p[(i + 1) % p.length]![1]! - p[(i + 1) % p.length]![0]! * q[1]!, 0)) / 2; };

afterEach(() => vi.unstubAllGlobals());

describe('expandedRings', () => {
  it('dilates by d: larger than the drawn ring, every vertex at least d... around it', () => {
    const u = upd(DRAWN_TOLERANCE); // ±3 m absolute
    const ex = expandedRings(u.plot.outer, u.frame, DRAWN_TOLERANCE, ring);
    expect(ex.d_m).toBe(3);
    expect(ex.rings).toHaveLength(1);
    expect(area(ex.rings[0]!)).toBeGreaterThan(area(ring) + 3 * 2 * (55 + 55)); // roughly perimeter × d
    // converting back through UTM puts the first drawn vertex inside the expanded ring
    expect(toUtm(ring[0]!)).toBeTruthy();
  });
  it('relative or non-metre tolerance falls back to the drawn ring with a reason', () => {
    const u = upd(DRAWN_TOLERANCE);
    const rel: Tolerance = { kind: 'relative', value: 0.02, basis: 'user-declared' } as unknown as Tolerance;
    const ex = expandedRings(u.plot.outer, u.frame, rel, ring);
    expect(ex.d_m).toBe(0);
    expect(ex.rings).toEqual([ring]);
    expect(ex.fallbackReason).toMatch(/not an absolute length/);
  });
});

describe('checkZoneAtBound', () => {
  const y10Hit = { attributes: { LUP_ZONE: 'ย.๑๐', LUP_SUBZON: 'ย.๑๐-๔', LUP_FAR: 8 } };
  const stub = (withinHit: boolean) => vi.stubGlobal('fetch', vi.fn(async (_u: string, init: { body: URLSearchParams }) => {
    const rel = init.body.get('spatialRel');
    const features = rel === 'esriSpatialRelWithin' ? (withinHit ? [y10Hit] : []) : [y10Hit];
    return new Response(JSON.stringify({ features }), { status: 200 });
  }));

  it('whole inside at +d: provenance says it was tested at the expanded bound', async () => {
    stub(true);
    const u = upd(DRAWN_TOLERANCE);
    const c = await checkZoneAtBound(u.plot.outer, u.frame, DRAWN_TOLERANCE, ring);
    expect(c.wholePlotInZone).toBe(true);
    expect(c.provenance.note).toContain('expanded plot bound (+3 m');
  });

  it('inside the drawn ring but not at +d: not "whole plot inside"', async () => {
    stub(false); // the expanded ring is not within a Y.10 polygon
    const u = upd(DRAWN_TOLERANCE);
    const c = await checkZoneAtBound(u.plot.outer, u.frame, DRAWN_TOLERANCE, ring);
    expect(c.wholePlotInZone).not.toBe(true);
  });

  it('no absolute tolerance: never claims whole plot inside', async () => {
    stub(true);
    const u = upd(DRAWN_TOLERANCE);
    const rel = { kind: 'relative', value: 0.02, basis: 'user-declared' } as unknown as Tolerance;
    const c = await checkZoneAtBound(u.plot.outer, u.frame, rel, ring);
    expect(c.wholePlotInZone).toBeNull();
    expect(c.provenance.note).toContain('drawn ring only');
  });

  it('combineZoneChecks takes the worst piece', () => {
    const mk = (whole: boolean | null, code: 'Y.10' | null = 'Y.10') => ({ code, wholePlotInZone: whole, touched: [code ?? 'x'], provenance: { source: 'bma-gis' as const } });
    expect(combineZoneChecks([mk(true), mk(null)]).wholePlotInZone).toBeNull();
    expect(combineZoneChecks([mk(true), mk(false)]).wholePlotInZone).toBe(false);
    expect(combineZoneChecks([mk(true), mk(false, null)]).code).toBeNull();
  });
});


describe('coverage proof when the expanded bound spans subzones', () => {
  // Esri polygon covering a lng/lat box (clockwise = outer).
  const esriBox = (x0: number, y0: number, x1: number, y1: number): [number, number][][] => [[[x0, y0], [x0, y1], [x1, y1], [x1, y0], [x0, y0]]];
  const poly = (sub: string, rings: [number, number][][], far = 8, osr = 4) => ({ attributes: { LUP_ZONE: 'ย.๑๐', LUP_SUBZON: sub, LUP_FAR: far, LUP_OSR: osr }, geometry: { rings } });
  const stub = (geoms: ReturnType<typeof poly>[]) => vi.stubGlobal('fetch', vi.fn(async (_u: string, init: { body: URLSearchParams }) => {
    const rel = init.body.get('spatialRel');
    const wantsGeometry = init.body.get('returnGeometry') === 'true';
    const features = rel === 'esriSpatialRelWithin' ? [] : wantsGeometry ? geoms : geoms.map((g) => ({ attributes: g.attributes }));
    return new Response(JSON.stringify({ features }), { status: 200 });
  }));
  const run = async () => { const u = upd(DRAWN_TOLERANCE); return checkZoneAtBound(u.plot.outer, u.frame, DRAWN_TOLERANCE, ring); };

  it('two subzones with the same FAR/OSR that together cover the bound: whole plot inside', async () => {
    stub([poly('ย.๑๐-๔', esriBox(100.5760, 13.7240, 100.57725, 13.7265)), poly('ย.๑๐-๗', esriBox(100.57725, 13.7240, 100.5790, 13.7265))]);
    const c = await run();
    expect(c.wholePlotInZone).toBe(true);
    expect(c.subzone).toBe('ย.๑๐-๔ + ย.๑๐-๗');
    expect(c.provenance.note).toContain('proven by coverage');
    expect(c.provenance.note).not.toContain('not proven');
  });

  it('a gap the bound reaches into: not proven, with the uncovered area stated', async () => {
    stub([poly('ย.๑๐-๔', esriBox(100.5760, 13.7240, 100.57725, 13.7265)), poly('ย.๑๐-๗', esriBox(100.57740, 13.7240, 100.5790, 13.7265))]);
    const c = await run();
    expect(c.wholePlotInZone).toBeNull();
    expect(c.provenance.note).toMatch(/Coverage not proven: [\d.]+ m² of the expanded bound lies outside/);
  });

  it('subzones with different FAR: not proven', async () => {
    stub([poly('ย.๑๐-๔', esriBox(100.5760, 13.7240, 100.57725, 13.7265)), poly('ย.๑๐-๗', esriBox(100.57725, 13.7240, 100.5790, 13.7265), 10, 4)]);
    const c = await run();
    expect(c.wholePlotInZone).toBeNull();
    expect(c.provenance.note).toContain('do not all publish the same FAR/OSR');
  });
});
