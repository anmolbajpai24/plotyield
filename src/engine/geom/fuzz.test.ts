/**
 * Adversarial property / fuzz test of the public pipeline (Phase 2b: "we will try to break it").
 *
 *   validatePlot -> SiteInput (local frame) -> engine.envelope -> geometry envelope pieces
 *   -> generateConcepts -> engine.evaluate (every design)
 *
 * Hostile plots: slivers, needles, combs, stars, near-collinear runs, 0.40 m edges, holes made by
 * touching, 3 / 50 / 2000 corners, 10 m² and 5 ha, CW and CCW, duplicate and missing closing
 * vertices, far outside UTM 47, swapped lat/lon, non-finite numbers, holes, multipolygons.
 *
 * Properties: nothing throws; no NaN or ±Infinity anywhere in any output; invalid plots are
 * rejected with located errors and the input is never reshaped (inputs are deep-frozen and
 * compared); valid plots give simple envelope pieces with non-negative areas; every status is one
 * of Pass / Fail / Conditional / Unknown; no Pass rests on an assumed input.
 *
 * Deterministic (seeded PRNG, no clock). Default run is small; FUZZ=1 runs the big sweep
 * (FUZZ_SEED and FUZZ_N override). The engine is called read-only.
 */
import { describe, expect, it } from 'vitest';
import type { DesignEvaluation, EnvelopeSpec, GeometryFailure, SiteInput } from '../../contracts/engine';
import { defaultSelection, engine, rules } from '../index';
import { generateConcepts } from '../designs/generate';
import { envelopeInput } from '../../state/envelopeGeometry';
import siteJson from '../../../tests/fixtures/golden/site-A/site.json';
import { computeEnvelope } from './envelope';
import { plotBounds } from './bounds';
import { fromUtm, type XY } from './projection';
import { MAX_VERTICES, ringProblems, signedArea2, validatePlot, type GeomErrorCode } from './validate';

const BIG = typeof process !== 'undefined' && process.env.FUZZ === '1';
const SEED = Number((typeof process !== 'undefined' && process.env.FUZZ_SEED) || 20261206);
const N = Number((typeof process !== 'undefined' && process.env.FUZZ_N) || (BIG ? 400 : 0));

// ---- deterministic PRNG ---------------------------------------------------------------------
function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const between = (r: Rng, a: number, b: number) => a + (b - a) * r();

// ---- hostile shapes, local metres (counter-clockwise unless reversed) --------------------------
type Shape = { name: string; ring: XY[]; expect: 'valid' | 'invalid' | 'either' };
const poly = (n: number, rad: (i: number, t: number) => number): XY[] =>
  Array.from({ length: n }, (_, i) => { const t = (2 * Math.PI * i) / n; const r = rad(i, t); return [r * Math.cos(t), r * Math.sin(t)] as XY; });
const rect = (w: number, h: number): XY[] => [[0, 0], [w, 0], [w, h], [0, h]];

const SHAPES: ((r: Rng) => Shape)[] = [
  (r) => ({ name: 'triangle', ring: [[0, 0], [between(r, 30, 90), 0], [between(r, 0, 60), between(r, 30, 90)]], expect: 'valid' }),
  (r) => ({ name: 'convex-50', ring: poly(50, () => 40 + 0 * r()), expect: 'valid' }),
  (r) => ({ name: 'jagged-50', ring: poly(50, () => between(r, 25, 45)), expect: 'either' }),
  () => ({ name: 'circle-2000', ring: poly(2000, () => 60), expect: 'valid' }),
  () => ({ name: 'circle-2001', ring: poly(MAX_VERTICES + 1, () => 60), expect: 'invalid' }),
  (r) => ({ name: 'star', ring: poly(2 * Math.floor(between(r, 5, 40)), (i) => (i % 2 ? between(r, 3, 12) : between(r, 40, 70))), expect: 'valid' }),
  (r) => {
    // a comb: teeth 0.5–3 m wide, 30 m long
    const teeth = Math.floor(between(r, 3, 30)), w = between(r, 0.5, 3), g = between(r, 0.5, 3), L = 30, ring: XY[] = [[0, 0]];
    let x = 0;
    for (let k = 0; k < teeth; k++) { ring.push([x, L], [x + w, L], [x + w, 2]); x += w + g; ring.push([x, 2]); }
    ring.push([x, L], [x + w, L], [x + w, 0]);
    return { name: 'comb', ring, expect: 'valid' };
  },
  (r) => ({ name: 'sliver', ring: [[0, 0], [between(r, 100, 400), 0], [between(r, 50, 200), between(r, 0.002, 0.3)]], expect: 'either' }),
  (r) => ({ name: 'needle', ring: [[0, 0], [40, 0], [40, 30], [20, 30], [20.0 + between(r, 1e-4, 5e-3), 200], [20, 30.5], [0, 30]], expect: 'either' }),
  (r) => {
    // near-collinear runs along the bottom edge
    const ring: XY[] = [];
    for (let k = 0; k <= 40; k++) ring.push([k * 2, (r() - 0.5) * 10 ** -between(r, 2, 7)]);
    ring.push([80, 50], [0, 50]);
    return { name: 'near-collinear', ring, expect: 'either' };
  },
  (r) => {
    // 0.40 m edges sprinkled around a 60 x 40 rectangle
    const ring: XY[] = [];
    for (const [a, b] of [[[0, 0], [60, 0]], [[60, 0], [60, 40]], [[60, 40], [0, 40]], [[0, 40], [0, 0]]] as [XY, XY][]) {
      const k = Math.floor(between(r, 1, 6));
      for (let j = 0; j < k; j++) { const t = j / k; ring.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    // replace each corner by a 0.40 m chamfer
    const out: XY[] = [];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!, o = ring[(i - 1 + ring.length) % ring.length]!;
      const isCorner = (p[0] === 0 || p[0] === 60) && (p[1] === 0 || p[1] === 40);
      if (!isCorner) { out.push(p); return; }
      const toward = (s: XY) => { const d = Math.hypot(s[0] - p[0], s[1] - p[1]); return [p[0] + ((s[0] - p[0]) * 0.2828) / d, p[1] + ((s[1] - p[1]) * 0.2828) / d] as XY; };
      out.push(toward(o), toward(q)); // chamfer edge = 0.40 m
    });
    return { name: 'edges-0.40m', ring: out, expect: 'valid' };
  },
  () => ({ name: 'hole-by-touching', ring: [[0, 0], [50, 0], [50, 50], [25, 50], [25, 30], [30, 30], [30, 40], [20, 40], [20, 30], [25, 30], [25, 50], [0, 50]], expect: 'invalid' }),
  () => ({ name: 'keyhole-vertex-touch', ring: [[0, 0], [40, 0], [40, 40], [20, 40], [30, 25], [10, 25], [20, 40], [0, 40]], expect: 'invalid' }),
  () => ({ name: 'bowtie', ring: [[0, 0], [40, 40], [40, 0], [0, 40]], expect: 'invalid' }),
  () => ({ name: 'tiny-10m2', ring: rect(2.5, 4), expect: 'valid' }),
  () => ({ name: 'huge-5ha', ring: rect(250, 200), expect: 'valid' }),
  () => ({ name: 'degenerate-0.5m2', ring: rect(1, 0.5), expect: 'invalid' }),
  () => ({ name: 'all-collinear', ring: [[0, 0], [10, 0], [20, 0]], expect: 'invalid' }),
  // control: site A's real outline, which yields designs, so the Pass / assumed-input property is exercised
  () => ({ name: 'siteA-control', ring: (siteJson as unknown as SiteInput).plot.outer.map(([x, y]) => [x, y] as XY), expect: 'valid' }),
];

// ---- GeoJSON from local metres -----------------------------------------------------------------
const ORIGIN_UTM = (siteJson as unknown as SiteInput).frame.originUtm as unknown as XY;
const toLngLat = (ring: readonly XY[]) => ring.map(([x, y]) => { const [lng, lat] = fromUtm([ORIGIN_UTM[0] + x, ORIGIN_UTM[1] + y]); return [lng, lat]; });
const feature = (coords: unknown) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: coords } });

type Variant = { name: string; input: unknown; expect: 'valid' | 'invalid' | 'either'; code?: GeomErrorCode };
function variants(s: Shape, r: Rng): Variant[] {
  const ll = toLngLat(s.ring);
  const closed = [...ll, ll[0]!];
  const out: Variant[] = [
    { name: `${s.name}/ccw`, input: feature([closed]), expect: s.expect },
    { name: `${s.name}/cw`, input: feature([[...closed].reverse()]), expect: s.expect },
  ];
  if (ll.length >= 3 && ll.length < MAX_VERTICES) {
    const k = Math.floor(r() * ll.length);
    const dup = [...ll.slice(0, k + 1), ll[k]!, ...ll.slice(k + 1)];
    out.push({ name: `${s.name}/duplicate-vertex`, input: feature([[...dup, dup[0]!]]), expect: 'invalid', code: 'DUPLICATE_VERTEX' });
  }
  out.push({ name: `${s.name}/not-closed`, input: feature([ll]), expect: 'invalid', code: 'RING_NOT_CLOSED' });
  out.push({ name: `${s.name}/swapped-latlon`, input: feature([closed.map(([a, b]) => [b, a])]), expect: 'invalid', code: 'OUTSIDE_PROJECTION_ZONE' });
  return out;
}
const LITERAL: Variant[] = [
  { name: 'far-outside-zone (London)', input: feature([[[-0.1, 51.5], [-0.09, 51.5], [-0.09, 51.51], [-0.1, 51.5]]]), expect: 'invalid', code: 'OUTSIDE_PROJECTION_ZONE' },
  { name: 'zone 48 (Hanoi)', input: feature([[[105.8, 21.0], [105.81, 21.0], [105.81, 21.01], [105.8, 21.0]]]), expect: 'invalid', code: 'OUTSIDE_PROJECTION_ZONE' },
  { name: 'NaN coordinate', input: feature([[[100.5, 13.7], [NaN, 13.7], [100.51, 13.71], [100.5, 13.7]]]), expect: 'invalid', code: 'NON_FINITE_COORDINATE' },
  { name: 'Infinity coordinate', input: feature([[[100.5, 13.7], [100.51, Infinity], [100.51, 13.71], [100.5, 13.7]]]), expect: 'invalid', code: 'NON_FINITE_COORDINATE' },
  { name: 'string coordinate', input: feature([[[100.5, 13.7], ['100.51', 13.7], [100.51, 13.71], [100.5, 13.7]]]), expect: 'invalid', code: 'BAD_POSITION' },
  { name: '3D position', input: feature([[[100.5, 13.7, 0], [100.51, 13.7, 0], [100.51, 13.71, 0], [100.5, 13.7, 0]]]), expect: 'invalid', code: 'BAD_POSITION' },
  { name: 'with hole', input: feature([[[100.5, 13.7], [100.51, 13.7], [100.51, 13.71], [100.5, 13.7]], [[100.505, 13.702], [100.506, 13.702], [100.506, 13.703], [100.505, 13.702]]]), expect: 'invalid', code: 'HOLES_UNSUPPORTED' },
  { name: 'multipolygon', input: { type: 'MultiPolygon', coordinates: [] }, expect: 'invalid', code: 'MULTIPOLYGON_UNSUPPORTED' },
  { name: 'null', input: null, expect: 'invalid', code: 'NOT_A_POLYGON' },
  { name: 'empty rings', input: feature([]), expect: 'invalid', code: 'NOT_A_POLYGON' },
  { name: 'two points', input: feature([[[100.5, 13.7], [100.51, 13.7], [100.5, 13.7]]]), expect: 'invalid', code: 'TOO_FEW_VERTICES' },
];

// ---- property checks ---------------------------------------------------------------------------
const STATUSES = new Set(['Pass', 'Fail', 'Conditional', 'Unknown']);
const LOCATED: GeomErrorCode[] = ['DUPLICATE_VERTEX', 'SPIKE', 'SELF_INTERSECTION', 'SELF_TOUCH', 'OUTSIDE_PROJECTION_ZONE', 'NON_FINITE_COORDINATE', 'BAD_POSITION'];

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}
/** Paths of NaN / ±Infinity numbers, and of `status` fields outside the four. */
function scan(o: unknown, path: string, bad: string[]) {
  if (typeof o === 'number') { if (!Number.isFinite(o)) bad.push(`${path} = ${o}`); return; }
  if (!o || typeof o !== 'object') return;
  for (const [k, v] of Object.entries(o)) {
    if (k === 'status' && typeof v === 'string' && !STATUSES.has(v)) bad.push(`${path}.status = ${v}`);
    if (bad.length > 20) return;
    scan(v, `${path}.${k}`, bad);
  }
}
const clone = (x: unknown) => JSON.parse(JSON.stringify(x, (_k, v) => (typeof v === 'number' && !Number.isFinite(v) ? `#${v}` : v)));

/** Site A's data (roads, datums, overlays) on a new plot. Roads take the three longest edges. */
function siteFor(ringUtm: readonly XY[], ringLngLat: readonly (readonly [number, number])[]): SiteInput {
  const base = siteJson as unknown as SiteInput;
  const o = ringUtm[0]!;
  const outer = ringUtm.map(([x, y]) => [x - o[0], y - o[1]] as [number, number]);
  const n = outer.length;
  const edges = outer.map((p, i) => ({ i, l: Math.hypot(outer[(i + 1) % n]![0] - p[0], outer[(i + 1) % n]![1] - p[1]) })).sort((a, b) => b.l - a.l);
  return {
    ...base,
    frame: { ...base.frame, origin: { lat: ringLngLat[0]![1], lon: ringLngLat[0]![0] }, originUtm: [o[0], o[1]] },
    plot: { outer },
    roads: base.roads.map((rd, k) => ({ ...rd, plotEdgeIndices: [edges[k % edges.length]!.i] })),
  } as SiteInput;
}

interface Outcome { name: string; valid: boolean; problems: string[]; designs: number; passes: number }

/** Band pieces simple on the 1 µm output grid but not under the 1 mm plot rule (reported, not asserted). */
const STRICT_BAND: string[] = [];
const TRACE = typeof process !== 'undefined' && process.env.FUZZ_TRACE === '1';
function runCase(v: Variant, opts: { concepts: boolean; envelope?: boolean }): Outcome {
  if (!TRACE) return runCase0(v, opts);
  const t = performance.now(); // trace output only, never asserted
  const o = runCase0(v, opts);
  console.log(`[fuzz-trace] ${(performance.now() - t).toFixed(0).padStart(6)} ms ${opts.concepts ? 'C' : 'v'} ${v.name}`);
  return o;
}
function runCase0(v: Variant, opts: { concepts: boolean; envelope?: boolean }): Outcome {
  const problems: string[] = [];
  const out: Outcome = { name: v.name, valid: false, problems, designs: 0, passes: 0 };
  const before = clone(v.input);
  deepFreeze(v.input);
  let res: ReturnType<typeof validatePlot>;
  try { res = validatePlot(v.input); } catch (e) { problems.push(`validatePlot threw: ${(e as Error).message}`); return out; }
  if (JSON.stringify(clone(v.input)) !== JSON.stringify(before)) problems.push('validatePlot changed its input');
  if (!res.ok) {
    if (v.expect === 'valid') problems.push(`valid plot rejected: ${res.errors.map((e) => e.code).join(', ')}`);
    if (v.code && !res.errors.some((e) => e.code === v.code)) problems.push(`expected ${v.code}, got ${res.errors.map((e) => e.code).join(', ')}`);
    if (!res.errors.length) problems.push('rejected with no error');
    for (const e of res.errors) {
      if (!e.message) problems.push(`${e.code} has no message`);
      if (LOCATED.includes(e.code) && !(e.vertices?.length || e.edges?.length || e.at)) problems.push(`${e.code} is not located`);
      for (const i of [...(e.vertices ?? []), ...(e.edges ?? [])]) if (!(Number.isInteger(i) && i >= 0)) problems.push(`${e.code} index ${i} invalid`);
      if (e.at && !e.at.every(Number.isFinite)) problems.push(`${e.code} location not finite`);
    }
    return out;
  }
  out.valid = true;
  if (v.expect === 'invalid') problems.push(`invalid plot accepted (expected ${v.code ?? 'rejection'})`);
  // never reshaped: same corners, same order, orientation as supplied
  const given = (before.type === 'Feature' ? before.geometry : before).coordinates[0].slice(0, -1);
  if (JSON.stringify(res.plot.ringLngLat) !== JSON.stringify(given)) problems.push('validated ring differs from the input ring');
  const ori = signedArea2(res.plot.ringUtm.map(([x, y]) => [x - res.plot.ringUtm[0]![0], y - res.plot.ringUtm[0]![1]] as const)) > 0 ? 'ccw' : 'cw';
  if (ori !== res.plot.orientation) problems.push('orientation not as supplied');

  // Tolerance bounds (v4): never throw, never touch the plot, simple pieces in the plot's winding,
  // contracted ≤ plot ≤ expanded, finite, edge maps consistent; only an emptied erosion may fail.
  const plotArea = Math.abs(signedArea2(res.plot.ringUtm.map(([x, y]) => [x - res.plot.ringUtm[0]![0], y - res.plot.ringUtm[0]![1]] as const))) / 2;
  for (const d of BIG ? [0.4, 3] : [3]) for (const k of [-1, 1] as const) {
    let g: ReturnType<typeof plotBounds>;
    try { g = plotBounds(res.plot.ringUtm, d, k); } catch (e) { problems.push(`plotBounds(${k * d}) threw: ${(e as Error).message}`); continue; }
    const tag = `bound ${k > 0 ? '+' : '−'}${d} m`;
    if (!g.ok) { if (k > 0 || g.error.code !== 'OFFSET_COLLAPSED') problems.push(`${tag} failed: ${g.error.code} ${g.error.message}`); continue; }
    const bad2: string[] = [];
    scan(g, tag, bad2);
    problems.push(...bad2);
    if (k < 0 ? g.area_m2 > plotArea + 1e-6 : g.area_m2 < plotArea - 1e-6) problems.push(`${tag} area ${g.area_m2} vs plot ${plotArea}`);
    for (const p of g.pieces) {
      const o = p[0]!;
      // the O(n²) simplicity check costs seconds on a 4000-vertex bound: FUZZ=1 only above 500
      const probs = BIG || p.length <= 500 ? ringProblems(p.map(([x, y]) => [x - o[0], y - o[1]] as const)) : [];
      if (probs.length) problems.push(`${tag} piece not simple: ${probs[0]!.code}`);
      if (signedArea2(p.map(([x, y]) => [x - o[0], y - o[1]] as const)) > 0 !== (res.plot.orientation === 'ccw')) problems.push(`${tag} piece winding differs from the plot`);
    }
    if (g.plotEdges.length !== res.plot.ringUtm.length) problems.push(`${tag} edge map has ${g.plotEdges.length} entries for ${res.plot.ringUtm.length} edges`);
    g.edgeSource.forEach((src, pi) => src.forEach((i, e) => { if (i !== null && !g.plotEdges[i]?.parts.some((x) => x.piece === pi && x.edge === e)) problems.push(`${tag} edge maps disagree at piece ${pi} edge ${e}`); }));
  }
  if (JSON.stringify(clone(v.input)) !== JSON.stringify(before)) problems.push('plotBounds changed the input');

  // Budget for the default run (FUZZ=1 runs everything): the envelope runs for CCW plots up to
  // 400 corners (the CW twin is still validated above; concepts below include CW plots); a
  // 2000-corner envelope costs tens of seconds.
  if (opts.envelope === false || (!BIG && !opts.concepts && (res.plot.ringUtm.length > 400 || v.name.endsWith('/cw')))) return out;
  const site = deepFreeze(siteFor(res.plot.ringUtm, res.plot.ringLngLat));
  const sel = deepFreeze(defaultSelection());
  const bad: string[] = [];
  try {
    const spec = engine.envelope(site, sel) as EnvelopeSpec | GeometryFailure;
    scan(spec, 'envelope', bad);
    if ('errors' in spec) { problems.push(`engine.envelope rejected a valid plot: ${spec.errors.map((e) => e.kind).join(', ')}`); return out; }
    const env = computeEnvelope(envelopeInput(site, spec, sel));
    scan(env, 'geomEnvelope', bad);
    if (!env.ok) problems.push(`computeEnvelope failed: ${env.error.code} ${env.error.message}`);
    else for (const b of env.bands) {
      if (!(b.area_m2 >= 0)) problems.push(`band ${b.band} area ${b.area_m2}`);
      for (const p of b.pieces) {
        const o = p[0]!;
        // Engine output may carry dense arc vertices: simplicity is checked on the 1 µm output grid, not the 1 mm input-plot rule.
        const probs = ringProblems(p.map(([x, y]) => [x - o[0], y - o[1]] as const), 1e-6);
        if (probs.length) problems.push(`band ${b.band} piece not simple: ${probs[0]!.code}`);
        // informational, not asserted: the same piece under the 1 mm input-plot rule (G-14 records both counts)
        else { const strict = ringProblems(p.map(([x, y]) => [x - o[0], y - o[1]] as const)); if (strict.length) STRICT_BAND.push(`${v.name} band ${b.band}: ${strict[0]!.code}`); }
        if (Math.abs(signedArea2(p)) / 2 <= 0) problems.push(`band ${b.band} piece has no area`);
      }
    }
    if (opts.concepts) {
      const c = generateConcepts(site, rules);
      scan(c, 'concepts', bad);
      out.designs = c.designs.length;
      for (const d of c.designs) {
        deepFreeze(d);
        const ev = engine.evaluate(site, d, sel) as DesignEvaluation | GeometryFailure;
        scan(ev, `evaluate(${d.id})`, bad);
        if ('errors' in ev) { problems.push(`evaluate(${d.id}) rejected: ${ev.errors.map((e) => e.kind).join(', ')}`); continue; }
        for (const r of ev.results) {
          if (r.status === 'Pass') out.passes++;
          const assumed = r.inputsDisclosed.filter((x) => x.provenance.source === 'assumed');
          if (r.status === 'Pass' && assumed.length) problems.push(`${d.id} ${r.ruleId} Pass on assumed ${assumed.map((x) => x.input).join(', ')}`);
        }
      }
    }
  } catch (e) {
    problems.push(`threw: ${(e as Error).stack?.split('\n').slice(0, 3).join(' | ')}`);
  }
  problems.push(...bad.map((b) => `non-finite or bad status: ${b}`));
  return out;
}

// ---- suites ------------------------------------------------------------------------------------
function cases(seed: number, n: number): Variant[] {
  const r = mulberry32(seed);
  const out: Variant[] = [...LITERAL];
  for (let k = 0; k < Math.max(n, SHAPES.length); k++) {
    const make = SHAPES[k % SHAPES.length]!;
    const shape = make(r);
    // default run: the CW twin of a very large ring only in FUZZ=1 (validation alone costs ~2 s)
    const vs = variants(shape, r).filter((v) => BIG || shape.ring.length <= 400 || !v.name.endsWith('/cw'));
    out.push(...vs.map((v) => ({ ...v, name: `#${k} ${v.name}` })));
  }
  return out;
}

const report = (outs: Outcome[]) => outs.filter((o) => o.problems.length).map((o) => `${o.name}: ${o.problems.slice(0, 4).join(' ; ')}`);

describe(`fuzz: hostile plots through the public pipeline (seed ${SEED})`, () => {
  const all = cases(SEED, N);
  it('validatePlot: rejects with located errors, never reshapes, never throws', () => {
    // The envelope runs for valid plots up to 400 corners (all with FUZZ=1); concepts in the next test.
    const outs = all.map((v) => runCase(v, { concepts: false }));
    const problems = report(outs);
    console.log(`[geom] fuzz ${all.length} cases (${outs.filter((o) => o.valid).length} valid); problems ${problems.length}`);
    console.log(`[geom] fuzz band pieces failing only the 1 mm rule: ${STRICT_BAND.length}`, STRICT_BAND.slice(0, 20));
    expect(problems).toEqual([]);
  }, BIG ? 4 * 3600_000 : 120_000);

  it('valid plots through generateConcepts and evaluate: finite, four statuses, no Pass on assumed input', () => {
    // generateConcepts is the expensive step: a fixed small set by default, every valid plot with FUZZ=1.
    // default: triangle, star, comb, 0.40 m edges, 10 m², site A control (CCW); convex-50 and comb (CW)
    const pick = BIG ? all : all.filter((v) => /^#(0|5|6|10|14|18) .*\/ccw$|^#(1|6) .*\/cw$/.test(v.name));
    const outs = pick.map((v) => runCase(v, { concepts: true })).filter((o) => o.valid);
    const problems = report(outs);
    console.log(`[geom] fuzz concepts: ${outs.length} valid plots, ${outs.reduce((t, o) => t + o.designs, 0)} designs, ${outs.reduce((t, o) => t + o.passes, 0)} Pass results; problems ${problems.length}`);
    expect(outs.length).toBeGreaterThan(0);
    expect(outs.reduce((t, o) => t + o.designs, 0)).toBeGreaterThan(0); // the property is not vacuous
    expect(problems).toEqual([]);
  }, BIG ? 4 * 3600_000 : 600_000);
});
