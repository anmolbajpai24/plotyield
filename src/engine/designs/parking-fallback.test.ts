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
          const r20 = evaluated.results.find((r) => r.ruleId === 'R20');
          if (r20?.status === 'Pass') expect(countableStalls(design.parking)).not.toBeNull();
          else {
            expect(r20?.status).toBe('Conditional');
            expect(r20?.cases[0]?.limit?.value).toBe(0);
          }
        }
      }
      // One legally passing design is a better outcome than a diagnostic failure; failures are checked above.
    }, 120000);
  }

  it.each([
    [42, 38],
    [43, 37.2],
    [41, 39],
  ])('keeps a second low-rise design on a realistic about-40 m rectangular plot (%i x %i m)', (w, h) => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    site.plot = { outer: [[0, 0], [w, 0], [w, h], [0, h]] };
    site.roads = site.roads.map((r) => ({ ...r, width: { ...r.width, value: 30 } }));
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    expect(result.designs.length, result.notes.join(' | ')).toBeGreaterThanOrEqual(2);
    expect(result.designs.some((d) => d.id === 'concept-A')).toBe(true);
  }, 120000);

  it('keeps a full zero-demand slab on a shallow plot instead of shrinking it for an unneeded ramp', () => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    site.plot = { outer: [[0, 0], [40, 0], [40, 30], [0, 30]] };
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    const slab = result.designs.find((d) => d.label.includes('Linear slab'));
    expect(slab, result.notes.join(' | ')).toBeDefined();
    expect(slab!.parking).toBeNull();
    expect(slab!.basements).toEqual([]);
    expect(result.designs.length, result.notes.join(' | ')).toBeGreaterThanOrEqual(2);
    expect(result.designs.some((d) => d.id === 'concept-D')).toBe(true);
    expect(result.notes.join(' ')).toMatch(/Concept A: no L-shaped preset can be shown/i);
    expect(result.notes.join(' ')).toMatch(/smaller compact low-rise design is shown as the second option/i);
    expect(result.notes.join(' ')).toMatch(/no basement car park or vehicle ramp is modelled/i);
    const evaluated = engine.evaluate(site, slab!, defaultSelection());
    if ('errors' in evaluated) throw new Error(JSON.stringify(evaluated.errors));
    const r20 = evaluated.results.find((r) => r.ruleId === 'R20');
    expect(r20?.status).toBe('Conditional');
    expect(r20?.cases[0]?.limit?.value).toBe(0);
  }, 120000);

  it('adds a visibly lower slab variant when a shallow plot fits only the slab', () => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    site.plot = { outer: [[0, 0], [100, 0], [100, 32], [0, 32]] };
    site.roads = site.roads.map((r) => ({ ...r, width: { ...r.width, value: 30.5 } }));
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    const original = result.designs.find((d) => d.id === 'concept-B' && d.label.includes('Linear slab'));
    const variant = result.designs.find((d) => d.id === 'concept-B2');
    expect(original, result.notes.join(' | ')).toBeDefined();
    expect(variant, result.notes.join(' | ')).toBeDefined();
    expect(variant!.top.value_m).toBeLessThan(original!.top.value_m);
    expect(result.designs.some((d) => d.id === 'concept-D'), result.notes.join(' | ')).toBe(false);
    expect(result.notes.join(' ')).toMatch(/Either the road frontage does not fit a vehicle entrance and ramp, or the conservative setback envelope/i);
    expect(result.notes.join(' ')).toMatch(/compact diagnostic fallback is reserved for small plots/i);
    expect(result.notes.join(' ')).not.toMatch(/No smaller compact diagnostic fits/i);
    for (const design of [original!, variant!]) {
      const evaluated = engine.evaluate(site, design, defaultSelection());
      if ('errors' in evaluated) throw new Error(JSON.stringify(evaluated.errors));
      expect(evaluated.results.filter((r) => r.status === 'Fail').map((r) => r.ruleId)).toEqual([]);
    }
  }, 120000);

  it('keeps a passing low-rise ramp at least 6 m from its vehicle entrance after tolerance', () => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    site.plot = { outer: [[0, 0], [34, 0], [34, 45], [0, 45]] };
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    const passing = result.designs.find((d) => d.parking && !d.conditions?.some((c) => c.id === 'parking-failed'));
    expect(passing, result.notes.join(' | ')).toBeDefined();
    const evaluated = engine.evaluate(site, passing!, defaultSelection());
    if ('errors' in evaluated) throw new Error(JSON.stringify(evaluated.errors));
    const r22 = evaluated.results.find((r) => r.ruleId === 'R22');
    expect(r22?.status).not.toBe('Fail');
    expect(r22?.cases.every((c) => c.status === 'Pass')).toBe(true);
  }, 120000);

  it('validates the driveway and ramp on a 40 x 40 m plot with a full Soi 53 frontage', () => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    site.plot = { outer: [[0, 0], [40, 0], [40, 40], [0, 40]] };
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    const passing = result.designs.find((d) => !d.conditions?.some((c) => c.id === 'parking-failed'));
    expect(passing, result.notes.join(' | ')).toBeDefined();
    expect(result.designs.length).toBeGreaterThanOrEqual(2);
    expect(passing!.parking).toBeNull();
    expect(passing!.basements).toEqual([]);
    expect(passing!.units.count).toBe(18);
    const evaluated = engine.evaluate(site, passing!, defaultSelection());
    if ('errors' in evaluated) throw new Error(JSON.stringify(evaluated.errors));
    const r20 = evaluated.results.find((r) => r.ruleId === 'R20');
    expect(r20?.status).toBe('Conditional');
    expect(r20?.cases[0]?.limit?.value).toBe(0);
  }, 120000);
  it('keeps an irregular diagnostic massing for the small Soi 53 pentagon', () => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    site.plot = { outer: [[0, 0], [27.68, 0], [34.8, 18.19], [22.15, 33.22], [0, 27.68]] };
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    expect(result.designs.length).toBeGreaterThan(0);
  }, 120000);

  it('keeps a diagnostic design for the small Soi 53 rectangle under low-rise setbacks', () => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    site.plot = { outer: [[0, 0], [39.7, 0], [39.7, 20], [0, 20]] };
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    expect(result.designs.length).toBeGreaterThan(0);
    expect(result.notes.join(' ')).toMatch(/Small buildable envelope:.*about 249 m².*about 148 m²/s);
    expect(result.notes.join(' ')).not.toMatch(/Cannot read properties|No preset design fits these inputs/i);
  }, 120000);
  it('keeps a diagnostic concept when no detected public street can serve it', () => {
    const site = { ...parkingSites.rectangle, roads: [] } as SiteInput;
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    expect(result.designs.length).toBeGreaterThan(0);
    expect(result.designs[0]!.plates.length).toBeGreaterThan(0);
    expect(result.notes.join(' ')).toMatch(/Either the road frontage does not fit a vehicle entrance and ramp, or the conservative setback envelope/i);
  });
  it('rejects a self-intersection rather than repairing it to produce fallback designs', () => {
    const site = { ...parkingSites.rectangle, plot: { outer: [[0, 0], [40, 50], [40, 0], [0, 50]] } } as SiteInput;
    const result = generateConcepts(site, rules, defaultSelection(), 120000);
    expect(result.designs).toEqual([]);
    expect(result.notes.join(' ')).toMatch(/cross|intersect/i);
  });
});
