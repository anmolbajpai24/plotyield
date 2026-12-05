/**
 * Phase 0 geometry acceptance: TypeScript engine vs the independent Shapely/pyproj model.
 * Reference data: reference/shapely/expected/*.json, produced by reference/shapely/compare.py
 * from tests/fixtures/plots/ only.
 */
import { describe, expect, it } from 'vitest';
import plot01 from '../../../tests/fixtures/plots/valid/irregular-01.json';
import plot02 from '../../../tests/fixtures/plots/valid/irregular-02.json';
import plot03 from '../../../tests/fixtures/plots/valid/neck-01.json';
import invalidFixture from '../../../tests/fixtures/plots/invalid-cases.json';
import ref01 from '../../../reference/shapely/expected/irregular-01.json';
import ref02 from '../../../reference/shapely/expected/irregular-02.json';
import ref03 from '../../../reference/shapely/expected/neck-01.json';
import invalidRef from '../../../reference/shapely/expected/invalid-cases.json';
import { fromUtm, toLocalGrid, toUtm } from './projection';
import { InvalidGeometryError, assertValidPlot, validatePlot } from './validate';
import { measurePlot, gridArea } from './measure';
import { insetUniform } from './clip';
import { offsetPlotEdges } from './offset';


/** G0 gate tolerance. */
const AREA_TOL_M2 = 0.01;
/** Projection agreement with PROJ. */
const COORD_TOL_M = 0.001;

// JSON imports are typed loosely on purpose: fixtures are external data, checked by the assertions.
const PLOTS: [string, any, any][] = [
  ['irregular-01', plot01, ref01],
  ['irregular-02', plot02, ref02],
  ['neck-01', plot03, ref03],
];

describe.each(PLOTS)('plot %s vs Shapely', (id, fixture, ref) => {
  const result = validatePlot(fixture);

  it('is accepted, and Shapely agrees it is valid', () => {
    expect(ref.is_valid).toBe(true);
    expect(result.ok).toBe(true);
  });

  const plot = assertValidPlot(fixture);
  const m = measurePlot(plot);

  it('keeps the input vertices, order and orientation unchanged', () => {
    const ring = fixture.geometry.coordinates[0].slice(0, -1);
    expect(plot.ringLngLat).toEqual(ring);
    expect(plot.orientation).toBe(ref.is_ccw ? 'ccw' : 'cw');
  });

  it(`projects every corner to EPSG:32647 within ${COORD_TOL_M} m of PROJ`, () => {
    const worst = Math.max(...plot.ringUtm.map(([x, y], i) => Math.hypot(x - ref.utm_ring_open[i][0], y - ref.utm_ring_open[i][1])));
    expect(worst).toBeLessThan(COORD_TOL_M);
  });

  it(`grid area within ${AREA_TOL_M2} m² of Shapely`, () => {
    const delta = Math.abs(m.gridAreaM2 - ref.grid_area_m2);
    console.log(`[geom] ${id} grid area  ts=${m.gridAreaM2.toFixed(6)}  shapely=${ref.grid_area_m2.toFixed(6)}  |Δ|=${delta.toExponential(2)} m²`);
    expect(delta).toBeLessThanOrEqual(AREA_TOL_M2);
  });

  it(`EPSG:32647-local frame (origin = corner 1) gives the same area, within ${AREA_TOL_M2} m² of Shapely`, () => {
    const origin = plot.ringLngLat[0]!;
    const localRing = plot.ringLngLat.map((p) => toLocalGrid(p, origin));
    expect(localRing[0]).toEqual([0, 0]);
    const a = gridArea(localRing);
    console.log(`[geom] ${id} local grid  ts=${a.toFixed(6)}  shapely=${ref.grid_area_m2.toFixed(6)}  |Δ|=${Math.abs(a - ref.grid_area_m2).toExponential(2)} m²`);
    expect(Math.abs(a - m.gridAreaM2)).toBeLessThan(1e-6);
    expect(Math.abs(a - ref.grid_area_m2)).toBeLessThanOrEqual(AREA_TOL_M2);
  });

  it('perimeter within 1 mm of Shapely', () => {
    expect(Math.abs(m.perimeterM - ref.grid_perimeter_m)).toBeLessThan(0.001);
  });

  it(`ellipsoidal area (grid/k²) within ${AREA_TOL_M2} m² of pyproj geodesic area`, () => {
    const delta = Math.abs(m.ellipsoidalAreaM2 - ref.geodesic_area_m2);
    console.log(`[geom] ${id} ellipsoid  ts=${m.ellipsoidalAreaM2.toFixed(6)}  pyproj=${ref.geodesic_area_m2.toFixed(6)}  |Δ|=${delta.toExponential(2)} m²  (k=${m.scaleFactorAtCentroid.toFixed(7)})`);
    expect(delta).toBeLessThanOrEqual(AREA_TOL_M2);
  });

  it(`clipper2-ts ${ref.inset.distance_m} m mitred inset within ${AREA_TOL_M2} m² of Shapely buffer`, () => {
    const parts = insetUniform(plot.ringUtm, ref.inset.distance_m);
    const area = parts.reduce((s, r) => s + gridArea(r), 0);
    const delta = Math.abs(area - ref.inset.area_m2);
    console.log(`[geom] ${id} inset 3 m  ts=${area.toFixed(6)}  shapely=${ref.inset.area_m2.toFixed(6)}  |Δ|=${delta.toExponential(2)} m²`);
    expect(parts.length).toBe(ref.inset.parts);
    expect(delta).toBeLessThanOrEqual(AREA_TOL_M2);
  });
});

describe.each(PLOTS)('plot %s tolerance bounds (edge lines moved, vertex count kept) vs Shapely', (id, fixture, ref) => {
  const plot = assertValidPlot(fixture);
  const n = plot.ringUtm.length;
  const bounds: [string, any][] = (ref.tolerance_bounds as any[]).map((b) => [`${b.bound > 0 ? '+' : '−'}${b.tolerance_m} m`, b]);
  it.each(bounds)('%s', (_l, b) => {
    const r = offsetPlotEdges(plot.ringUtm, b.tolerance_m, b.bound);
    // Shapely keeps a single polygon with every corner  <=>  our bound exists without reshaping.
    const shapelyIntact = b.parts === 1 && b.vertex_count === n;
    if (!r.ok) {
      console.log(`[geom] ${id} bound ${_l}: ${r.error.code} — ${r.error.message}  (shapely: ${b.geom_type}, ${b.parts} part(s), ${b.vertex_count ?? '-'} corners)`);
      expect(r.error.code).toBe('OFFSET_COLLAPSED');
      expect(shapelyIntact).toBe(false);
      return;
    }
    expect(shapelyIntact).toBe(true);
    expect(r.ring.length).toBe(n);
    const area = gridArea(r.ring);
    const delta = Math.abs(area - b.area_m2);
    console.log(`[geom] ${id} bound ${_l}  ts=${area.toFixed(6)}  shapely=${b.area_m2.toFixed(6)}  |Δ|=${delta.toExponential(2)} m²`);
    expect(delta).toBeLessThanOrEqual(AREA_TOL_M2);
    // Edge i stays parallel to the original edge i, at exactly the tolerance.
    for (let i = 0; i < n; i++) {
      const a = plot.ringUtm[i]!, c = plot.ringUtm[(i + 1) % n]!, q = r.ring[i]!;
      const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const d = Math.abs((c[0] - a[0]) * (q[1] - a[1]) - (c[1] - a[1]) * (q[0] - a[0])) / L;
      expect(Math.abs(d - b.tolerance_m)).toBeLessThan(1e-6);
    }
  });

  it('a zero tolerance returns the plot unchanged', () => {
    const r = offsetPlotEdges(plot.ringUtm, 0, -1);
    expect(r.ok && r.ring).toEqual(plot.ringUtm);
  });
});

describe('projection round trip', () => {
  it('fromUtm(toUtm(p)) returns p within 1e-9°', () => {
    for (const p of [[100.565, 13.731], [100.3, 13.5], [100.95, 14.0], [96.5, 1], [101.9, 20]] as const) {
      const q = fromUtm(toUtm(p));
      expect(Math.abs(q[0] - p[0])).toBeLessThan(1e-9);
      expect(Math.abs(q[1] - p[1])).toBeLessThan(1e-9);
    }
  });
});

describe('strict rejection: never repaired', () => {
  const cases: any[] = (invalidFixture as any).cases;
  const shapelyRef: any = invalidRef;
  const base: any = plot01;

  it.each(cases.map((c) => [c.id, c] as [string, any]))('%s is rejected with the named error', (_id, c) => {
    let input = c.geometry;
    if (c.id === 'nan') {
      input = structuredClone(base.geometry);
      input.coordinates[0][2][0] = Number.NaN;
    }
    const r = validatePlot(input);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    const codes = r.errors.map((e) => e.code);
    for (const want of c.expect) expect(codes).toContain(want);
    for (const e of r.errors) expect(e.message.length).toBeGreaterThan(10);
    if (['bowtie', 'crossing-9gon', 'vertex-on-edge'].includes(c.id)) console.log(`[geom] reject ${c.id}: ${r.errors.map((e) => `${e.code}: ${e.message}`).join(' | ')}`);
  });

  it('rejects every ring that Shapely calls invalid', () => {
    for (const s of shapelyRef.cases.filter((s: any) => s.is_valid === false)) {
      const c = cases.find((x: any) => x.id === s.id);
      expect(validatePlot(c.geometry).ok, s.id).toBe(false);
    }
  });

  it('every case Shapely accepts is marked stricterThanOgc', () => {
    for (const s of shapelyRef.cases.filter((s: any) => s.is_valid === true)) {
      const c = cases.find((x: any) => x.id === s.id);
      expect(c.stricterThanOgc, s.id).toBe(true);
    }
  });

  it('does not mutate its input', () => {
    const bowtie = cases.find((c: any) => c.id === 'bowtie').geometry;
    const before = JSON.stringify(bowtie);
    validatePlot(bowtie);
    expect(JSON.stringify(bowtie)).toBe(before);
  });

  it('assertValidPlot throws InvalidGeometryError carrying the codes', () => {
    const bowtie = cases.find((c: any) => c.id === 'bowtie').geometry;
    expect(() => assertValidPlot(bowtie)).toThrow(InvalidGeometryError);
    expect(() => assertValidPlot(bowtie)).toThrow(/SELF_INTERSECTION/);
  });
});
