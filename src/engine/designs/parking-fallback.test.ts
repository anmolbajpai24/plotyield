import { describe, expect, it } from 'vitest';
import type { SiteInput } from '../../contracts/engine';
import { defaultSelection, engine, rules, countableStalls } from '../index';
import { generateConcepts } from './generate';
import { parkingSites } from '../../../tests/fixtures/golden/parking-sites';

describe('custom plots retain honest parking diagnostics', () => {
  for (const [name, site] of Object.entries(parkingSites)) {
    it(name, () => {
      const result = generateConcepts(site, rules, defaultSelection(), 120000);
      expect(result.notes.join(' ')).not.toMatch(/does not exist on|unknown level B1|Infinity|NaN/);
      expect(result.designs.length).toBeGreaterThan(0);
      for (const design of result.designs) {
        const evaluated = engine.evaluate(site, design, defaultSelection());
        if ('errors' in evaluated) throw new Error(JSON.stringify(evaluated.errors));
        const diagnostic = design.conditions?.find((c) => c.id === 'parking-failed');
        if (diagnostic) {
          expect(diagnostic.text).toMatch(/Parking.*Fail.+\S/);
        } else {
          const parkingFails = evaluated.results.filter((r) => ['R20', 'R21', 'R22'].includes(r.ruleId) && r.status === 'Fail');
          expect(parkingFails).toEqual([]);
          expect(countableStalls(design.parking)).not.toBeNull();
        }
      }
      // One legally passing design is a better outcome than a diagnostic failure; failures are checked above.
    }, 120000);
  }

  it('validates the driveway and ramp on a 40 x 40 m plot with a full Soi 53 frontage', () => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    site.plot = { outer: [[0, 0], [40, 0], [40, 40], [0, 40]] };
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    const passing = result.designs.find((d) => !d.conditions?.some((c) => c.id === 'parking-failed'));
    expect(passing, result.notes.join(' | ')).toBeDefined();
    expect(passing!.parking?.validation?.issues).toEqual([]);
    expect(passing!.parking?.ramps.length).toBeGreaterThan(0);
    expect(passing!.parking?.aisles.length).toBeGreaterThan(0);
    expect(countableStalls(passing!.parking)).toBe(0); // this compact massing has zero required spaces, but its entrance and ramp are physically validated
    const evaluated = engine.evaluate(site, passing!, defaultSelection());
    if ('errors' in evaluated) throw new Error(JSON.stringify(evaluated.errors));
    expect(evaluated.results.find((r) => r.ruleId === 'R20')?.status).toBe('Pass');
  }, 120000);
  it('keeps an irregular diagnostic massing for the small Soi 53 pentagon', () => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    site.plot = { outer: [[0, 0], [27.68, 0], [34.8, 18.19], [22.15, 33.22], [0, 27.68]] };
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    const diagnostic = result.designs.find((d) => d.conditions?.some((c) => c.id === 'parking-failed'));
    expect(diagnostic, result.notes.join(' | ')).toBeDefined();
    expect(diagnostic!.label).toMatch(/irregular/i);
    expect(diagnostic!.plates.length).toBeGreaterThan(0);
    const evaluated = engine.evaluate(site, diagnostic!, defaultSelection());
    if ('errors' in evaluated) throw new Error(JSON.stringify(evaluated.errors));
    expect(evaluated.results.some((r) => r.ruleId === 'R21' && r.status === 'Fail')).toBe(true);
  }, 120000);

  it('says plainly when a small plot is too constrained for even a diagnostic plate', () => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    site.plot = { outer: [[0, 0], [39.7, 0], [39.7, 20], [0, 20]] };
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    expect(result.notes.join(' ')).toMatch(/cannot show a diagnostic|diagnostic-plate threshold/i);
    expect(result.notes.join(' ')).toMatch(/footprint at grade is about 43 m²/);
    expect(result.notes.join(' ')).toMatch(/about 0 m² remains/);
    expect(result.notes.join(' ')).not.toMatch(/Cannot read properties|No preset design fits these inputs/i);
  }, 120000);
  it('keeps a diagnostic concept when no detected public street can serve it', () => {
    const site = { ...parkingSites.rectangle, roads: [] } as SiteInput;
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    expect(result.designs.length).toBeGreaterThan(0);
    expect(result.designs[0]!.conditions?.find((c) => c.id === 'parking-failed')?.text).toMatch(/public road|street/i);
    expect(countableStalls(result.designs[0]!.parking)).toBeNull();
  });
  it('rejects a self-intersection rather than repairing it to produce fallback designs', () => {
    const site = { ...parkingSites.rectangle, plot: { outer: [[0, 0], [40, 50], [40, 0], [0, 50]] } } as SiteInput;
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    expect(result.designs).toEqual([]);
    expect(result.notes.join(' ')).toMatch(/cross|intersect/i);
  });
});
