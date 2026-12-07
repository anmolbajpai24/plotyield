import { describe, expect, it } from 'vitest';
import type { DesignInput, SiteInput } from '../../contracts/engine';
import { defaultSelection, engine, rules } from '../index';
import { generateConcepts } from './generate';
import A from '../../../tests/fixtures/golden/site-A/site.json';
import B from '../../../tests/fixtures/golden/site-B/site.json';
import C from '../../../tests/fixtures/golden/site-C/site.json';
import { parkingSites } from '../../../tests/fixtures/golden/parking-sites';

const BIG = 120000;

const storeys = (design: DesignInput) => new Set(design.plates.filter((p) => p.use !== 'roof-structure').map((p) => p.level)).size;

function fittingDesigns(site: SiteInput, designs: DesignInput[]) {
  return designs.filter((design) => {
    if (design.conditions?.some((c) => c.id === 'parking-failed')) return false;
    const evaluated = engine.evaluate(site, design, defaultSelection());
    if ('errors' in evaluated) throw new Error(JSON.stringify(evaluated.errors));
    expect(evaluated.results.filter((r) => r.status === 'Fail').map((r) => r.ruleId)).toEqual([]);
    if (design.parking) expect(design.parking.validation?.issues).toEqual([]);
    return true;
  });
}

describe('at least two fitting concept designs', () => {
  for (const [name, input] of Object.entries({ A, B, C })) {
    it(`Sample ${name} shows at least two independently checked designs with no failed rules`, () => {
      const site = input as unknown as SiteInput;
      const result = generateConcepts(site, rules, undefined, BIG);
      expect(result.stoppedEarly).toBe(false);
      expect(fittingDesigns(site, result.designs).length, result.notes.join(' | ')).toBeGreaterThanOrEqual(2);
    }, 120000);
  }

  it('Sample C uses the basement-parked tower as its second design without adding a lower fallback', () => {
    const site = C as unknown as SiteInput;
    const result = generateConcepts(site, rules, undefined, BIG);
    expect(result.notes.join(' ')).toMatch(/No L-shaped preset can be shown/);
    expect(result.designs.some((d) => d.id === 'concept-tower'), result.notes.join(' | ')).toBe(true);
    expect(result.designs.some((d) => d.id === 'concept-B2'), result.notes.join(' | ')).toBe(false);
    expect(fittingDesigns(site, result.designs).map((d) => d.id)).toEqual(['concept-tower', 'concept-B']);
  }, 120000);

  it('adds a visibly lower slab variant when it is needed for a second fitting design', () => {
    const site = structuredClone(parkingSites.rectangle) as SiteInput;
    const result = generateConcepts(site, rules, undefined, BIG);
    expect(result.notes.join(' ')).toMatch(/lower 3-storey linear slab/);
    const original = result.designs.find((d) => d.id === 'concept-B');
    const variant = result.designs.find((d) => d.id === 'concept-B2');
    expect(original, result.notes.join(' | ')).toBeDefined();
    expect(variant, result.notes.join(' | ')).toBeDefined();
    expect(variant!.label).not.toMatch(/concept-/);
    expect(variant!.top.value_m).toBeLessThan(original!.top.value_m);
    expect(storeys(variant!)).toBeLessThan(storeys(original!));
    expect(fittingDesigns(site, result.designs).map((d) => d.id)).toEqual(['concept-B', 'concept-B2']);
  }, 120000);

  it('a hand-drawn irregular plot shows at least two fitting designs', () => {
    const site = structuredClone(parkingSites['Soi 53 pentagon (reconstructed)']) as SiteInput;
    const result = generateConcepts(site, rules, defaultSelection(), BIG);
    expect(fittingDesigns(site, result.designs).length, result.notes.join(' | ')).toBeGreaterThanOrEqual(2);
  }, 120000);

  it('does not treat a design as fitting when a rule fails', () => {
    const site = structuredClone(C) as unknown as SiteInput;
    site.roads = site.roads.map((road) => ({ ...road, plotEdgeIndices: [] }));
    const result = generateConcepts(site, rules, undefined, BIG);
    expect(result.designs.some((design) => design.id === 'concept-B2'), result.notes.join(' | ')).toBe(false);
  }, 120000);
});
