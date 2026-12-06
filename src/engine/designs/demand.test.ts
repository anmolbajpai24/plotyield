import { describe, expect, it } from 'vitest';
import type { DesignInput, SiteInput } from '../../contracts/engine';
import { defaultSelection, engine, rules } from '../index';
import { parkingDemand } from './demand';
import { generateConcepts } from './generate';
import sourceDesign from '../../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import siteAJson from '../../../tests/fixtures/golden/site-A/site.json';

const siteA = siteAJson as unknown as SiteInput;
const largeDesigns = generateConcepts(siteA, rules, undefined, 120000).designs;
function design(width: number, length: number): DesignInput {
  const base = sourceDesign as unknown as DesignInput;
  return { ...base, top: { value_m: 12, datum: 'siteGrade' }, basements: [],
    units: { count: 12, minUnitArea_m2: 36, mix: [{ area_m2: 36, count: 12 }] },
    plates: [{ ...base.plates[0]!, polygon: { outer: [[0, 0], [width, 0], [width, length], [0, length]] } }],
  };
}

describe('parking-demand sizing agrees with the unchanged R20 evaluator', () => {
  it('does not impose the large-building ratio on a small building', () => {
    expect(parkingDemand(design(12, 24), rules)).toBe(0);
  });
  it('still applies the area ratio to a large building', () => {
    expect(parkingDemand(design(40, 60), rules)).toBe(20);
  });
  for (const option of ['counted', 'excluded']) {
    it(`matches every R20 case for physically validated showcase designs with parking area ${option}`, () => {
      const selection = { ...defaultSelection(), 'I-parking-floor-area': [option] };
      expect(largeDesigns.length).toBeGreaterThanOrEqual(2);
      for (const d of largeDesigns) {
        const ev = engine.evaluate(siteA, d, selection);
        if ('errors' in ev) throw new Error(JSON.stringify(ev.errors));
        const r20 = ev.results.find((r) => r.ruleId === 'R20')!;
        expect(r20.cases.every((c) => c.limit !== undefined)).toBe(true);
        const required = r20.cases.map((c) => c.limit!.value);
        expect(parkingDemand(d, rules, selection)).toBe(Math.max(...required));
      }
    });
  }
});
