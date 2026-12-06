import { describe, expect, it } from 'vitest';
import type { SiteInput } from '../../contracts/engine';
import { defaultSelection, engine, rules, countableStalls } from '../index';
import { generateConcepts } from './generate';
import { parkingSites } from '../../../tests/fixtures/golden/parking-sites';

describe('custom plots retain honest parking diagnostics', () => {
  for (const [name, site] of Object.entries(parkingSites)) {
    it(name, () => {
      const result = generateConcepts(site, rules, undefined, 120000);
      expect(result.notes.join(' ')).not.toMatch(/does not exist on|unknown level B1|Infinity|NaN/);
      expect(result.designs.length).toBeGreaterThan(0);
      let failed = false;
      for (const design of result.designs) {
        const evaluated = engine.evaluate(site, design, defaultSelection());
        if ('errors' in evaluated) throw new Error(JSON.stringify(evaluated.errors));
        const parkingFails = evaluated.results.filter((r) => ['R20', 'R21', 'R22'].includes(r.ruleId) && r.status === 'Fail');
        if (parkingFails.length) {
          failed = true;
          expect(design.conditions?.find((c) => c.id === 'parking-failed')?.text).toMatch(/Parking.*Fail.+\S/);
        } else {
          expect(countableStalls(design.parking)).not.toBeNull();
        }
      }
      expect(result.designs.length >= 2 || failed).toBe(true);
    }, 120000);
  }
  it('keeps a diagnostic concept when no detected public street can serve it', () => {
    const site = { ...parkingSites.rectangle, roads: [] } as SiteInput;
    const result = generateConcepts(site, rules, undefined, 120000);
    expect(result.designs.length).toBeGreaterThan(0);
    expect(result.designs[0]!.conditions?.find((c) => c.id === 'parking-failed')?.text).toMatch(/public road|street/i);
    expect(countableStalls(result.designs[0]!.parking)).toBeNull();
  });
  it('rejects a self-intersection rather than repairing it to produce fallback designs', () => {
    const site = { ...parkingSites.rectangle, plot: { outer: [[0, 0], [40, 50], [40, 0], [0, 50]] } } as SiteInput;
    const result = generateConcepts(site, rules, undefined, 120000);
    expect(result.designs).toEqual([]);
    expect(result.notes.join(' ')).toMatch(/cross|intersect/i);
  });
});
