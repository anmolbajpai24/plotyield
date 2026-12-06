import { describe, expect, it } from 'vitest';
import type { DesignInput, SiteInput } from '../contracts/engine';
import siteJson from '../../tests/fixtures/golden/rect-40x50/site.json';
import designJson from '../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import { basementSummary, designToGeoJSON } from './designLayer';

const site = siteJson as unknown as SiteInput;
const design = designJson as unknown as DesignInput;

const withBasements: DesignInput = {
  ...design,
  basements: [
    { id: 'b1', level: -1, polygon: design.plates[0]!.polygon, floor: { value_m: -3.5, datum: 'siteGrade' }, clearHeight_m: 2.4, use: 'parking' },
    { id: 'b2', level: -2, polygon: design.plates[0]!.polygon, floor: { value_m: -6.7, datum: 'siteGrade' }, clearHeight_m: 2.4, use: 'parking' },
  ],
  fireRoute: [design.plates[0]!.polygon],
};

describe('designToGeoJSON', () => {
  it('extrudes every siteGrade plate from its floor by floor-to-floor, never below 0', () => {
    const { fc, skippedPlates } = designToGeoJSON(design, site.frame);
    const plates = fc.features.filter((f) => f.properties.kind === 'plate');
    expect(plates).toHaveLength(design.plates.length - skippedPlates);
    for (const f of plates) {
      const p = design.plates.find((q) => q.id === f.properties.id)!;
      expect(f.properties.base).toBeCloseTo(Math.max(0, p.bottom.value_m));
      expect(f.properties.top).toBeCloseTo(p.bottom.value_m + p.floorToFloor_m);
      const ring = (f.geometry as GeoJSON.Polygon).coordinates[0]!;
      expect(ring[0]).toEqual(ring[ring.length - 1]); // closed for GeoJSON
      expect(ring.length).toBe(p.polygon.outer.length + 1); // no vertex added or dropped
    }
  });

  it('draws basements at grade (flat) with a depth label, and the fire route outline', () => {
    const { fc } = designToGeoJSON(withBasements, site.frame);
    const b = fc.features.filter((f) => f.properties.kind === 'basement');
    expect(b).toHaveLength(2);
    for (const f of b) expect([f.properties.base, f.properties.top]).toEqual([0, 0]);
    const label = fc.features.find((f) => f.properties.kind === 'basement-label')!;
    expect(label.properties.label).toBe('Basement B1–B2: deepest finished floor −6.7 m below site grade (not drawn below ground)');
    expect(fc.features.filter((f) => f.properties.kind === 'fire-route')).toHaveLength(1);
  });

  it('no design or no frame -> empty; no basement -> no summary', () => {
    expect(designToGeoJSON(null, site.frame).fc.features).toEqual([]);
    expect(designToGeoJSON(design, null).fc.features).toEqual([]);
    expect(basementSummary({ ...design, basements: [] })).toBeNull();
  });
});

describe('MapView symbol layers', () => {
  it('every text-field layer names a font the OpenFreeMap glyph server has (a missing font silently drops the whole source)', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const src = readFileSync(resolve(__dirname, 'MapView.tsx'), 'utf8');
    const layouts = src.split('\n').filter((l) => l.includes("'text-field'"));
    expect(layouts.length).toBeGreaterThan(0);
    for (const l of layouts) expect(l, l.trim()).toContain("'text-font': ['Noto Sans Regular']");
  });
});
