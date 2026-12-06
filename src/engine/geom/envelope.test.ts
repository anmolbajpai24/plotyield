/** Envelope slicing vs the independent Shapely model (reference/shapely/expected/envelope-scenarios.json). */
import { describe, expect, it } from 'vitest';
import plot01 from '../../../tests/fixtures/plots/valid/irregular-01.json';
import envFile from '../../../tests/fixtures/plots/envelope-scenarios.json';
import envRef from '../../../reference/shapely/expected/envelope-scenarios.json';
import { assertValidPlot, ringProblems } from './validate';
import { computeEnvelope, type EnvelopeInput } from './envelope';
import { piecesArea } from './zones';

const scn: any = (envFile as any).scenarios[0];
const ref: any = (envRef as any).results[0];
const ring = assertValidPlot(plot01).ringUtm;
const base: EnvelopeInput = { ring, spec: scn.spec, inputCase: scn.inputCase, roads: scn.roads, siteGradeAboveMSL_m: scn.siteGradeAboveMSL_m, sliceM: scn.sliceM };

describe('envelope env-01 vs Shapely', () => {
  const r = computeEnvelope(base);

  it('every band area within 0.01 m² of Shapely, tops identical', () => {
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.bands.map((b) => b.top_m)).toEqual(ref.bands.map((b: any) => b.top_m));
    const worst = Math.max(...r.bands.map((b, i) => Math.abs(b.area_m2 - ref.bands[i].area_m2)));
    console.log(`[geom] env-01 ${r.bands.length} bands, worst band |Δ|=${worst.toExponential(2)} m², volume ts=${r.envelopeVolume_m3?.toFixed(3)} shapely=${ref.volume_m3.toFixed(3)} m³`);
    expect(worst).toBeLessThanOrEqual(0.01);
    expect(Math.abs(r.envelopeVolume_m3! - ref.volume_m3)).toBeLessThanOrEqual(0.01 * 45);
  });

  it('removals: keys, simple pieces, alone volume = Σ removed bands, cap removes the prism above it', () => {
    if (!r.ok) return;
    expect(r.removals.map((x) => x.key).sort()).toEqual(['fireRing:R14', 'heightCap:R18', 'heightPlane:R11', `heightPlane:R11:${scn.roads[0].id}`, 'setback:R10', 'setback:R9']);
    for (const x of r.removals) {
      const sum = x.removedBands.reduce((s, b) => s + piecesArea(b.pieces) * (b.top_m - b.base_m), 0);
      expect(Math.abs(sum - x.volumeRemovedAlone_m3!)).toBeLessThan(1e-3);
      for (const b of x.removedBands) for (const p of b.pieces) expect(ringProblems(p.map(([a, c]) => [a - ring[0]![0], c - ring[0]![1]] as const), 1e-6)).toEqual([]);
    }
    const cap = r.removals.find((x) => x.key === 'heightCap:R18')!;
    expect(cap.volumeRemovedAlone_m3!).toBeCloseTo(r.plotArea_m2 * (r.prismTop_m! - 45), 3);
    expect(r.complete).toBe(true);
  });
});

// Opt-in timing report (PERF=1 npx vitest run src/engine/geom). Never asserts wall-clock time:
// several agents run vitest on one machine, so timings are noisy (director, 2026-12-06).
const PERF = Boolean((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PERF);
describe.runIf(PERF)('envelope speed (report only)', () => {
  it('reports warm recompute time', () => {
    computeEnvelope(base);
    const runs = 5, t0 = performance.now();
    for (let i = 0; i < runs; i++) computeEnvelope(base);
    console.log(`[geom] env-01 warm recompute ${((performance.now() - t0) / runs).toFixed(1)} ms (target < 50 ms; G1 accepts ~120 ms with ui debounce)`);
  });
});

describe('envelope safeguards', () => {
  it('unknown crown: plane NOT PLACED (never offset 0), complete=false, nulls with reason', () => {
    const r = computeEnvelope({ ...base, roads: [{ ...scn.roads[0], crownAboveSiteGrade_m: null }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.removals.find((x) => x.key === 'heightPlane:R11')!;
    expect(p.unknownReason).toMatch(/crown/);
    expect(p.volumeRemovedAlone_m3).toBeNull();
    expect(r.complete).toBe(false);
  });

  it('stricter datum: crown below grade tightens the plane; above grade does not loosen it', () => {
    const vol = (c: number) => { const r = computeEnvelope({ ...base, roads: [{ ...scn.roads[0], crownAboveSiteGrade_m: c }] }); return r.ok ? r.envelopeVolume_m3! : NaN; };
    expect(vol(-2)).toBeLessThan(vol(0));
    expect(vol(1.5)).toBeCloseTo(vol(0), 6);
  });

  it('disabling a rule enlarges the drawn envelope but leaves removals unchanged', () => {
    const all = computeEnvelope(base), off = computeEnvelope({ ...base, enabled: new Set(['heightCap:R18', 'heightPlane:R11']) });
    expect(all.ok && off.ok).toBe(true);
    if (!all.ok || !off.ok) return;
    expect(off.envelopeVolume_m3!).toBeGreaterThan(all.envelopeVolume_m3!);
    expect(off.removals.map((x) => x.volumeRemovedAlone_m3)).toEqual(all.removals.map((x) => x.volumeRemovedAlone_m3));
  });
});

describe('contract v2 plane fields', () => {
  const plane = (extra: object) => ({ ...base, spec: { ...scn.spec, roadHeightPlanes: [{ ...scn.spec.roadHeightPlanes[0], ...extra }] } });
  const vol = (i: EnvelopeInput) => { const r = computeEnvelope(i); return r.ok ? r.envelopeVolume_m3! : NaN; };

  it('widthUsed_m + nearLineOffset_m replace the site width: far line = edge + offset + width', () => {
    // site width 10; v2 width 6 + offset 4 must equal site width 10.
    expect(vol(plane({ widthUsed_m: 6, nearLineOffset_m: 4 }))).toBeCloseTo(vol(base), 6);
    expect(vol(plane({ widthUsed_m: 4 }))).toBeLessThan(vol(base)); // narrower road = stricter plane
  });

  it('lowerBy_m is relative to the crown plane: z − crown + lowerBy', () => {
    // crown 0.3: lowerBy 0.3 = site-grade reading (offset 0) = today's stricter result.
    expect(vol(plane({ lowerBy_m: 0.3 }))).toBeCloseTo(vol(base), 6);
    expect(vol(plane({ lowerBy_m: 2.3 }))).toBeLessThan(vol(base)); // lowered 2 m more = stricter
  });

  it('crown unknown: NOT PLACED, unless conditionalOnPublic (rules: site-grade reading, with a note)', () => {
    const roads = [{ ...scn.roads[0], crownAboveSiteGrade_m: null }];
    const a = computeEnvelope({ ...plane({ lowerBy_m: 0.3 }), roads });
    const b = computeEnvelope({ ...plane({ conditionalOnPublic: true }), roads });
    expect(a.ok && a.removals.find((x) => x.key === 'heightPlane:R11')!.unknownReason).toMatch(/crown/);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    const rb = b.removals.find((x) => x.key === 'heightPlane:R11')!;
    expect(rb.unknownReason).toBeUndefined();
    expect(rb.conditionalOnPublic).toBe(true);
    expect(rb.notes?.[0]).toMatch(/site-grade reading/);
  });
});

describe('height-plane removals per road', () => {
  // A second, conditional road on another edge, same rule R11.
  const plane0 = scn.spec.roadHeightPlanes[0];
  const lane = { id: 'lane', edgeIndices: [((scn.roads[0].edgeIndices[0] as number) + 3) % ring.length], width_m: 4, crownAboveSiteGrade_m: 0 };
  const two: EnvelopeInput = {
    ...base,
    roads: [...scn.roads, lane],
    spec: { ...scn.spec, roadHeightPlanes: [...scn.spec.roadHeightPlanes, { ...plane0, roadId: 'lane', conditionalOnPublic: true }] },
  };
  const r = computeEnvelope(two);
  const get = (k: string) => (r.ok ? r.removals.find((x) => x.key === k) : undefined);

  it('keeps the combined entry and adds one entry per road, after it', () => {
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const keys = r.removals.map((x) => x.key);
    const i = keys.indexOf('heightPlane:R11');
    expect(keys.slice(i, i + 3)).toEqual(['heightPlane:R11', `heightPlane:R11:${scn.roads[0].id}`, 'heightPlane:R11:lane']);
    expect(get('heightPlane:R11:lane')).toMatchObject({ roadId: 'lane', partOf: 'heightPlane:R11', kind: 'heightPlane', ruleId: 'R11', conditionalOnPublic: true });
    expect(get(`heightPlane:R11:${scn.roads[0].id}`)!.conditionalOnPublic).toBeUndefined();
    expect(get('heightPlane:R11')!.conditionalOnPublic).toBe(true);
  });

  it('parts are consistent with the combined rule', () => {
    const all = get('heightPlane:R11')!, a = get(`heightPlane:R11:${scn.roads[0].id}`)!, b = get('heightPlane:R11:lane')!;
    for (const p of [a, b]) {
      expect(p.volumeRemovedAlone_m3!).toBeLessThanOrEqual(all.volumeRemovedAlone_m3! + 1e-6);
      expect(p.volumeRemovedUnique_m3!).toBeLessThanOrEqual(all.volumeRemovedUnique_m3! + 1e-6);
      expect(p.volumeRemovedUnique_m3!).toBeGreaterThanOrEqual(-1e-6);
      const sum = p.removedBands.reduce((s, x) => s + piecesArea(x.pieces) * (x.top_m - x.base_m), 0);
      expect(Math.abs(sum - p.volumeRemovedAlone_m3!)).toBeLessThan(1e-3);
    }
    expect(a.volumeRemovedAlone_m3! + b.volumeRemovedAlone_m3!).toBeGreaterThanOrEqual(all.volumeRemovedAlone_m3! - 1e-6);
  });

  it('an unplaced road leaves its own part unknown and the other part placed', () => {
    const r2 = computeEnvelope({ ...two, roads: [...scn.roads, { ...lane, width_m: null }] });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    const all = r2.removals.find((x) => x.key === 'heightPlane:R11')!, lanePart = r2.removals.find((x) => x.key === 'heightPlane:R11:lane')!;
    const main = r2.removals.find((x) => x.key === `heightPlane:R11:${scn.roads[0].id}`)!;
    expect(all.unknownReason).toMatch(/lane width unknown/);
    expect(lanePart.unknownReason).toMatch(/lane width unknown/);
    expect(main.unknownReason).toBeUndefined();
    expect(main.volumeRemovedAlone_m3).not.toBeNull();
    expect(main.volumeRemovedUnique_m3).toBeNull(); // the combined rule is not placed, so there is no baseline
  });
});
