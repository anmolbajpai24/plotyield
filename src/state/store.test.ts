import { beforeEach, describe, expect, it } from 'vitest';
import type { LocalFrame, Measured, RoadFrontage } from '../contracts/engine';
import { useFeasibility } from './store';

const m = (value: number, tol: number): Measured => ({
  value,
  unit: 'm',
  tolerance: { kind: 'absolute', value: tol, unit: 'm', basis: 'user-declared' },
  provenance: { source: 'user-entered' },
});

const road: RoadFrontage = {
  id: 'r1',
  name: 'Soi Test',
  plotEdgeIndices: [0],
  width: m(10, 0.5),
  widthDefinition: 'right-of-way',
  publicStatus: 'public',
  continuity: { ...m(8, 0.5), reachesRoadName: 'Main Rd' },
  edgeProvenance: { source: 'osm', ref: 'way/1', licence: 'ODbL' },
};

const plot = {
  plot: { outer: [[0, 0], [40, 0], [44, 30], [2, 27]] as [number, number][] },
  frame: { crs: 'EPSG:32647-local', origin: { lat: 13.75, lon: 100.5 }, originUtm: [662000, 1520000] } as LocalFrame,
  tolerance: { kind: 'absolute', value: 0.5, unit: 'm', basis: 'capture-method' } as const,
  provenance: { source: 'map-drawn' } as const,
};

const s = () => useFeasibility.getState();
const disclosure = (id: string) => s().result.disclosures.find((d) => d.id === id);

describe('live recalculation', () => {
  beforeEach(() => s().resetSite());

  it('recomputes on a plot change', () => {
    const before = s().result.revision;
    s().setPlot(plot);
    expect(s().result.revision).toBe(before + 1);
    expect(disclosure('plot')).toMatchObject({ value: '4 vertices', source: 'Drawn on map', tolerance: '±0.50 m (capture method)' });
  });

  it('recomputes on a road change', () => {
    s().setPlot(plot);
    s().setRoads([road]);
    const before = s().result.revision;
    s().updateRoad('r1', { width: m(16, 0.25) });
    expect(s().result.revision).toBe(before + 1);
    expect(disclosure('road:r1')).toMatchObject({ value: '16.00 m', tolerance: '±0.25 m (user-declared)' });
    expect(disclosure('road:r1:edges')).toMatchObject({ value: '1', source: 'OpenStreetMap · way/1 · licence: ODbL', tolerance: 'n/a' });
  });

  it('recomputes on a datum change', () => {
    s().setRoads([road]);
    const before = s().result.revision;
    s().setSiteGradeAboveMSL(m(1.2, 0.1));
    s().setRoadCrownAboveSiteGrade('r1', m(0.3, 0.05));
    expect(s().result.revision).toBe(before + 2);
    expect(disclosure('datum:siteGradeAboveMSL')?.value).toBe('1.20 m');
    expect(disclosure('datum:roadCrown:r1')?.value).toBe('0.30 m');
  });

  it('recomputes on an interpretation change', () => {
    const before = s().result.revision;
    s().setInterpretation('I-basement-under-fire-route', ['allowed']);
    expect(s().result.revision).toBe(before + 1);
    expect(disclosure('interp:I-basement-under-fire-route')?.value).toMatch(/^Allowed/);
    s().setInterpretation('I-basement-under-fire-route', []);
    expect(s().interpretationSelection).toEqual({});
    expect(s().result.revision).toBe(before + 2);
  });

  it('reports invalid input instead of repairing it', () => {
    s().setPlot({ ...plot, plot: { outer: [[0, 0], [1, 1]] } });
    expect(s().result.inputErrors.join(' ')).toMatch(/at least 3/);
    expect(s().site.plot?.outer).toHaveLength(2);
  });

  it('zone evidence is shown, and cleared with the plot', () => {
    s().setPlot(plot);
    s().setZone({ code: null, wholePlotInZone: null, provenance: { source: 'bma-gis' } });
    expect(s().result.inputErrors.join(' ')).toMatch(/outside zone Y.10/);
    s().clearPlot();
    expect(s().site.zone).toBeNull();
  });
});

describe('engine wiring', () => {
  beforeEach(() => s().resetSite());

  it('lists every rule as Unknown with its legal sources until a design exists', () => {
    s().setPlot(plot);
    s().setRoads([road]);
    s().setZone({ code: 'Y.10', wholePlotInZone: true, provenance: { source: 'bma-gis' } });
    const rows = s().result.checklist;
    expect(rows).toHaveLength(26);
    expect(rows.every((r) => r.status === 'Unknown')).toBe(true);
    expect(rows.find((r) => r.ruleId === 'R1')?.sources.length).toBeGreaterThan(0);
    expect(s().result.inputErrors).toEqual([]);
  });

  it('rejects a self-intersecting plot with geometry’s message and does not reshape it', () => {
    const bowtie: [number, number][] = [[0, 0], [40, 30], [40, 0], [0, 30]];
    s().setPlot({ ...plot, plot: { outer: bowtie } });
    expect(s().result.inputErrors.some((e) => /^Plot rejected: .*(intersect|cross)/i.test(e))).toBe(true);
    expect(s().site.plot?.outer).toEqual(bowtie);
    expect(s().result.checklist.every((r) => r.status === 'Unknown' && /Not evaluated/.test(r.summary))).toBe(true);
  });
});

describe('building type', () => {
  beforeEach(() => s().resetSite());

  it('recalculates live and labels rules not encoded for the type, never as Pass', () => {
    const before = s().result.revision;
    s().setBuildingType('hotel');
    expect(s().result.revision).toBe(before + 1);
    expect(disclosure('buildingType')?.value).toMatch(/^hotel \(partial check/);
    const rows = s().result.checklist;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.status !== 'Pass')).toBe(true);
    const unreviewed = rows.filter((r) => r.displayLabel === 'Not evaluated for this type');
    expect(unreviewed.length).toBeGreaterThan(0);
    expect(unreviewed.every((r) => r.status === 'Unknown')).toBe(true);
    s().setBuildingType('condominium');
    expect(s().result.checklist.some((r) => r.displayLabel === 'Not evaluated for this type')).toBe(false);
  });
});

describe('traffic features (v2)', () => {
  beforeEach(() => s().resetSite());

  it('stores what the map sends, recalculates, discloses it, and clears with the plot', () => {
    s().setPlot(plot);
    const before = s().result.revision;
    s().setTrafficFeatures({
      state: 'present',
      junctionCurveStarts: [
        { id: 'j1', at: [10, -12], tolerance: { kind: 'absolute', value: 6, unit: 'm', basis: 'capture-method' }, provenance: { source: 'osm' } },
        { id: 'j2', at: [50, -12], tolerance: { kind: 'absolute', value: 11, unit: 'm', basis: 'capture-method' }, provenance: { source: 'osm', note: 'PUBLIC STATUS UNKNOWN: service lane mouth' } },
      ],
      bridgeRampFeet: [],
      provenance: { source: 'osm', licence: 'ODbL' },
    });
    expect(s().result.revision).toBe(before + 1);
    expect(disclosure('traffic')).toMatchObject({ tolerance: '±6–11 m per point' });
    expect(disclosure('traffic')?.value).toMatch(/2 junction curve starts, 0 bridge-ramp feet \(1 at a lane of unknown public status/);
    s().clearPlot();
    expect(s().site.trafficFeatures).toBeUndefined();
  });
});

describe('overlays', () => {
  beforeEach(() => s().resetSite());

  it('default to not checked, merge per key, recalculate, and clear with the plot', () => {
    s().setPlot(plot);
    expect(disclosure('overlay:aviationHeightLimit')).toMatchObject({ value: 'Not checked', source: 'Not checked' });
    const before = s().result.revision;
    s().setOverlays({ aviationHeightLimit: { state: 'present', value: { value_m: 120, datum: 'MSL' }, provenance: { source: 'derived', ref: 'CAAT obstacle surface sheet 3' } } });
    s().setOverlays({ specialControlArea: { state: 'absent', provenance: { source: 'bma-gis', ref: 'BMA control areas layer' } } });
    expect(s().result.revision).toBe(before + 2);
    expect(disclosure('overlay:aviationHeightLimit')).toMatchObject({ value: 'Present: 120.00 m above mean sea level', source: expect.stringMatching(/CAAT/) });
    expect(disclosure('overlay:specialControlArea')).toMatchObject({ value: 'Not present', source: expect.stringMatching(/BMA control areas/) });
    expect(s().site.overlays.aviationHeightLimit).toBeDefined();
    s().clearPlot();
    expect(s().site.overlays).toEqual({});
  });

  it('flags "absent" without a cited source', () => {
    s().setPlot(plot);
    s().setOverlays({ transitStationDistance: { state: 'absent', provenance: { source: 'assumed' } } });
    expect(s().result.inputErrors.join(' ')).toMatch(/Distance to a mass-transit station is marked absent without a source/);
  });
});
