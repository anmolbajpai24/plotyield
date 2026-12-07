import { beforeEach, describe, expect, it } from 'vitest';
import type { DesignInput, SiteInput } from '../contracts/engine';
import siteJson from '../../tests/fixtures/golden/rect-40x50/site.json';
import designJson from '../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import { useFeasibility } from './store';

const site = siteJson as unknown as SiteInput;
const designA = designJson as unknown as DesignInput;
const designB: DesignInput = { ...designA, id: 'golden-b', label: 'Variant B', top: { ...designA.top, value_m: designA.top.value_m + 30 } };
const s = () => useFeasibility.getState();

function loadGoldenSite() {
  s().setBuildingType(site.buildingType);
  s().setPlot({ plot: site.plot, frame: site.frame, tolerance: site.plotTolerance, provenance: site.plotProvenance });
  s().setZone({ code: site.zone.code, wholePlotInZone: site.zone.wholePlotInZone, provenance: site.zone.provenance });
  s().setRoads(site.roads);
  s().setDatums(site.datums);
}

describe('concept designs', () => {
  beforeEach(() => s().resetSite());

  it('evaluates every design, compares them, and fills the checklist with the selected one', () => {
    loadGoldenSite();
    expect(s().result.designs).toEqual([]);
    s().setDesigns([designA, designB]);
    const { designs, selectedDesignId, checklist } = s().result;
    expect(designs.map((d) => d.id)).toEqual(['golden-lowrise', 'golden-b']);
    expect(selectedDesignId).toBe('golden-b');
    expect(checklist).toBe(designs[1]!.checklist);
    expect(designs[0]!.checklist.length).toBe(26);
    for (const d of designs) expect(Object.values(d.counts).reduce((a, b) => a + b, 0)).toBe(26);
    expect(designs[1]!.metrics.find((m) => m.id === 'height')!.value).not.toEqual(designs[0]!.metrics.find((m) => m.id === 'height')!.value);

    s().selectDesign('golden-lowrise');
    expect(s().result.selectedDesignId).toBe('golden-lowrise');
    expect(s().result.checklist).toBe(s().result.designs[0]!.checklist);
  });

  it('keeps a failing concept selected when no concept is recommendable', () => {
    loadGoldenSite();
    const failing: DesignInput = {
      ...designA,
      id: 'failing-concept',
      plates: designA.plates.map((plate) => ({
        ...plate,
        polygon: { outer: [[0, 0], [40, 0], [40, 50], [0, 50]] },
      })),
    };
    s().setDesigns([failing]);
    expect(s().result.designs[0]!.counts.Fail).toBeGreaterThan(0);
    expect(s().result.selectedDesignId).toBe('failing-concept');
    expect(s().result.checklist).toBe(s().result.designs[0]!.checklist);
  });

  it('never claims parking stalls without a validated layout', () => {
    loadGoldenSite();
    s().setDesigns([{ ...designA, parking: null }]);
    expect(s().result.designs[0]!.metrics.find((m) => m.id === 'stalls')!.value).toBe('Unverified: layout not established');
  });

  it('counts a retained parking diagnostic as a visible failure', () => {
    loadGoldenSite();
    const invalidParking = {
      stalls: [], aisles: [], ramps: [], obstacles: [],
      validation: {
        validator: 'test', validatorVersion: '0', validatedAt: '2026-12-06T00:00:00.000Z', limitsRef: 'test',
        checks: { stallsInsideLevels: true, stallsNonOverlapping: true, stallsClearOfColumnsCoresObstacles: true, stallDimensionsOk: true, aisleWidthsOk: true, everyStallReachesAisle: false, circulationConnectedToStreet: false, rampsOk: true, clearHeightOk: true },
        issues: ['layout has no stalls'],
      },
    };
    const requiringParking: DesignInput = { ...designA, units: { count: 10, minUnitArea_m2: 65, mix: [{ area_m2: 65, count: 10 }] } };
    const diagnostic: DesignInput = {
      ...requiringParking,
      id: 'diagnostic-b',
      parking: invalidParking,
      conditions: [{ id: 'parking-failed', text: 'Parking = Fail. No continuous street-to-parking route is provided in this design.', ruleIds: ['R20', 'R21', 'R22'] }],
    };
    s().setDesigns([requiringParking, diagnostic]);
    const normal = s().result.designs.find((d) => d.id === designA.id)!;
    const failed = s().result.designs.find((d) => d.id === 'diagnostic-b')!;
    expect(failed.counts.Fail).toBeGreaterThan(normal.counts.Fail);
    expect(failed.checklist.find((r) => r.ruleId === 'R20')?.status).toBe('Fail');
    expect(failed.overall).toBe('Fail');
  });

  it('dropping designs returns the checklist to the rule catalogue', () => {
    loadGoldenSite();
    s().setDesigns([designA]);
    s().setDesigns([]);
    expect(s().result.selectedDesignId).toBeNull();
    expect(s().result.checklist.every((r) => r.status === 'Unknown')).toBe(true);
  });
});

describe('overlays reach the engine', () => {
  beforeEach(() => s().resetSite());

  it('passes map overlay evidence into SiteInput instead of hard-coded unknowns', async () => {
    const { toSiteInput } = await import('./engineAdapter');
    loadGoldenSite();
    expect(toSiteInput(s().site)!.overlays.aviationHeightLimit.state).toBe('unknown');
    s().setOverlays({ aviationHeightLimit: { state: 'absent', provenance: { source: 'derived', ref: 'CAAT check' } } });
    expect(toSiteInput(s().site)!.overlays.aviationHeightLimit).toMatchObject({ state: 'absent', provenance: { ref: 'CAAT check' } });
  });
});

const TOL = (v: number | null) => ({ toleranceDefaults: v === null ? [] : [{ input: 'datums.roadCrown.unknownStatusRoad', tolerance: { value: v } }] });

describe('road crown default', () => {
  it('shows the rules default as assumed, and a measured crown overrides it', async () => {
    const { crownDisclosure } = await import('./engineAdapter');
    const base = siteJson as unknown as SiteInput;
    const id = base.roads[0]!.id;
    const lane = { ...base, roads: [{ ...base.roads[0]!, publicStatus: 'unknown' as const }], datums: { ...base.datums, roadCrownAboveSiteGrade: {} } };
    expect(crownDisclosure(lane, id, 'Lane', TOL(0.5))).toMatchObject({ value: 'Assumed at site grade (0.00 m)', source: 'Assumed (rules default), not surveyed', tolerance: '±0.50 m (assumed)' });
    expect(crownDisclosure(lane, id, 'Lane', TOL(null))).toMatchObject({ value: 'Not known' });
    const measured = { ...lane, datums: { ...lane.datums, roadCrownAboveSiteGrade: { [id]: { value: 0.2, tolerance: { kind: 'absolute' as const, value: 0.05, unit: 'm' as const, basis: 'user-declared' as const }, provenance: { source: 'user' as const, note: 'Entered by user' } } } } };
    expect(crownDisclosure(measured as never, id, 'Lane', TOL(0.5)).source).not.toMatch(/Assumed/);
  });
});

describe('road crown default from the real rules file', () => {
  it('resolves for a road of unknown public status and is disclosed as assumed', async () => {
    const { rules } = await import('../engine');
    const { assumedCrownTol, crownAt } = await import('../engine/rules/model');
    const { crownDisclosure } = await import('./engineAdapter');
    const tol = assumedCrownTol(rules);
    expect(tol).toBe(0.5);
    const base = siteJson as unknown as SiteInput;
    const id = base.roads[0]!.id;
    const lane = { ...base, roads: [{ ...base.roads[0]!, publicStatus: 'unknown' as const }], datums: { ...base.datums, roadCrownAboveSiteGrade: {} } };
    expect(crownAt(lane, id, { id: 'nominal', perturbations: {} }, rules)).toBe(0);
    expect(crownDisclosure(lane, id, 'Lane').source).toBe('Assumed (rules default), not surveyed');
  });
});

describe('public-road crown default', () => {
  it('is assumed for a public road with no measured crown, using the rules file per status', async () => {
    const { rules } = await import('../engine');
    const { assumedCrownTol, crownIsAssumed } = await import('../engine/rules/model');
    const { crownDisclosure } = await import('./engineAdapter');
    const base = siteJson as unknown as SiteInput;
    const id = base.roads[0]!.id;
    const pub = { ...base, roads: [{ ...base.roads[0]!, publicStatus: 'public' as const }], datums: { ...base.datums, roadCrownAboveSiteGrade: {} } };
    const tol = assumedCrownTol(rules, 'public');
    expect(crownIsAssumed(pub, id, rules)).toBe(tol !== null);
    if (tol !== null) expect(crownDisclosure(pub, id, 'Road').source).toBe('Assumed (rules default), not surveyed');
    const priv = { ...pub, roads: [{ ...pub.roads[0]!, publicStatus: 'private-servitude' as const }] };
    expect(crownDisclosure(priv, id, 'Road').value).toBe('Not known');
  });
});

describe('storey and basement counts', () => {
  it('counts distinct levels, so a ground floor split into two plates is one storey', () => {
    const g0 = designA.plates.find((p) => p.level === 0)!;
    const split: DesignInput = { ...designA, plates: [...designA.plates, { ...g0, id: `${g0.id}-b` }], basements: [...designA.basements, ...designA.basements] };
    loadGoldenSite();
    s().setDesigns([designA, split]);
    const m = (id: string, mid: string) => s().result.designs.find((d) => d.id === id)!.metrics.find((x) => x.id === mid)!.value;
    expect(m(split.id, 'storeys')).toBe(m(designA.id, 'storeys'));
    expect(m(split.id, 'basements')).toBe(m(designA.id, 'basements'));
  });
});

describe('v3 display', () => {
  it('lists each special control area, and conditions never change a status', () => {
    loadGoldenSite();
    s().setOverlays({ specialControlArea: { state: 'present', value: { name: 'x', areas: [{ id: 'a', name: 'Area one', maxHeight: { value_m: 40, datum: 'siteGrade' } }, { id: 'b', name: 'Area two', restrictsUse: 'hotels' }] }, provenance: { source: 'bma-gis', ref: 'layer' } } });
    expect(s().result.disclosures.find((d) => d.id === 'overlay:specialControlArea')!.value).toBe('Present: Area one, max 40.00 m (siteGrade) | Area two, restricts hotels');
    s().setDesigns([designA]);
    const before = s().result.designs[0]!.checklist.map((r) => [r.ruleId, r.status]);
    s().setDesigns([{ ...designA, conditions: [{ id: 'tb', text: 'Transfer beams at 7 grid columns.', ruleIds: ['R21'] }] }]);
    expect(s().result.designs[0]!.checklist.map((r) => [r.ruleId, r.status])).toEqual(before);
  });
});

describe('plot bound rows', () => {
  it('describe each bound beside the plot, naming drawn edges with no counterpart', async () => {
    const { plotBoundDisclosure } = await import('./engineAdapter');
    const ring: [number, number][] = [[0, 0], [40, 0], [40, 1.1], [30, 5], [0, 50]];
    const row = plotBoundDisclosure({ bound: 'contracted', distance_m: 3, pieces: 1, area_m2: 6247, edges: [{ edge: 0, parts: 1, length_m: 30 }, { edge: 2, parts: 0, length_m: 0 }, { edge: 3, parts: 0, length_m: 0 }] }, ring);
    expect(row.value).toBe('6,247.0 m², 1 piece; edge 3 (10.73 m) and edge 4 (54.08 m) have no counterpart');
    expect(row.tolerance).toBe('−3.00 m');
    const none = plotBoundDisclosure({ bound: 'expanded', distance_m: 3, pieces: 1, area_m2: 7000, edges: [{ edge: 0, parts: 1, length_m: 40 }] }, ring);
    expect(none.value).toMatch(/every drawn edge has a counterpart/);
    const empty = plotBoundDisclosure({ bound: 'contracted', distance_m: 30, pieces: 0, area_m2: null, edges: [], reason: 'empty at 30 m' }, ring);
    expect(empty.value).toBe('Empty: empty at 30 m');
  });

  it('puts the rows from the selected design right after the plot row', () => {
    loadGoldenSite();
    s().setDesigns([designA]);
    const ids = s().result.disclosures.map((d) => d.id);
    const i = ids.indexOf('plot');
    if (s().result.designs[0]!.evaluation.plotBounds) expect(ids.slice(i + 1, i + 3)).toEqual(['plot:bound:contracted', 'plot:bound:expanded']);
    else expect(ids).not.toContain('plot:bound:contracted');
  });
});

describe('edge numbers are 1-based for people', () => {
  it('shows the shortest edge of candidate B as edge 6, from the real fixture', async () => {
    const { plotBoundDisclosure } = await import('./engineAdapter');
    const { toPlotUpdate } = await import('../map/plotInput');
    const fixture = (await import('../../tests/fixtures/plots/valid/candidate-B-phahon.json')).default as unknown as { geometry: { coordinates: [number, number][][] } };
    const conv = toPlotUpdate(fixture.geometry.coordinates[0]!, { kind: 'absolute', value: 3, unit: 'm', basis: 'user-declared' }, { source: 'user-entered' });
    expect(conv.ok).toBe(true);
    if (!conv.ok) return;
    const ring = conv.update.plot.outer;
    const len = (i: number) => Math.hypot(ring[(i + 1) % ring.length]![0] - ring[i]![0], ring[(i + 1) % ring.length]![1] - ring[i]![1]);
    const shortest = ring.map((_, i) => i).sort((a, b) => len(a) - len(b))[0]!;
    expect(shortest).toBe(5); // contract data is 0-based
    const row = plotBoundDisclosure({ bound: 'contracted', distance_m: 3, pieces: 1, area_m2: 6246.8, edges: [{ edge: shortest, parts: 0, length_m: 0 }] }, ring);
    expect(row.value).toMatch(/edge 6 \(1\.13 m\) has no counterpart/);
    expect(row.value).not.toMatch(/edge 5/);
  });
});
