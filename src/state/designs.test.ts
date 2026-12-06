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
    expect(selectedDesignId).toBe('golden-lowrise');
    expect(checklist).toBe(designs[0]!.checklist);
    expect(designs[0]!.checklist.length).toBe(26);
    for (const d of designs) expect(Object.values(d.counts).reduce((a, b) => a + b, 0)).toBe(26);
    expect(designs[1]!.metrics.find((m) => m.id === 'height')!.value).not.toEqual(designs[0]!.metrics.find((m) => m.id === 'height')!.value);

    s().selectDesign('golden-b');
    expect(s().result.selectedDesignId).toBe('golden-b');
    expect(s().result.checklist).toBe(s().result.designs[1]!.checklist);
  });

  it('never claims parking stalls without a validated layout', () => {
    loadGoldenSite();
    s().setDesigns([{ ...designA, parking: null }]);
    expect(s().result.designs[0]!.metrics.find((m) => m.id === 'stalls')!.value).toBe('Unverified: layout not established');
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
