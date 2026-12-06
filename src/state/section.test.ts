import { describe, expect, it } from 'vitest';
import type { DesignInput, EnvelopeSpec, SiteInput } from '../contracts/engine';
import siteJson from '../../tests/fixtures/golden/rect-40x50/site.json';
import designJson from '../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import { sectionModel } from './section';

const site = siteJson as unknown as SiteInput;
const design = designJson as unknown as DesignInput;
const spec = (over: Partial<EnvelopeSpec['roadHeightPlanes'][number]> = {}): EnvelopeSpec => ({
  edgeSetbacks: [], openingDistance_m: null, heightCaps: [], fireRing: null, status: 'Unknown', notes: [],
  roadHeightPlanes: [{ roadId: site.roads[0]!.id, ratio: 2, datum: 'roadCrown', ruleId: 'R11', widthUsed_m: 10, ...over }],
});

describe('section model', () => {
  it('cuts from the fronting road into the plot, with floors above and basements below grade', () => {
    const m = sectionModel(site, design, spec());
    expect(m.plotDepth).toBeGreaterThan(0);
    expect(m.levels.filter((l) => l.kind === 'above')).toHaveLength(design.plates.length);
    for (const l of m.levels) {
      expect(l.x1).toBeGreaterThanOrEqual(l.x0);
      if (l.kind === 'basement') expect(l.z0).toBeLessThan(0);
      else expect(l.z0).toBeGreaterThanOrEqual(0);
    }
    expect(m.top_m).toBe(design.top.value_m);
  });

  it('draws the road plane from the far road line, lowered for the site-grade reading', () => {
    const crown = site.datums.roadCrownAboveSiteGrade[site.roads[0]!.id]?.value;
    const m = sectionModel(site, design, spec({ nearLineOffset_m: 1, lowerBy_m: 0.3 }));
    if (crown == null) return expect(m.plane).toMatchObject({ missing: expect.stringMatching(/crown/) });
    expect(m.plane).toMatchObject({ ruleId: 'R11', b: 2 });
    expect((m.plane as { a: number }).a).toBeCloseTo(2 * (1 + 10) + crown - 0.3, 6);
  });

  it('says why the plane is missing when the crown height is unknown', () => {
    const s2: SiteInput = { ...site, datums: { ...site.datums, roadCrownAboveSiteGrade: {} } };
    expect(sectionModel(s2, design, spec()).plane).toMatchObject({ missing: expect.stringMatching(/crown/) });
  });
});
