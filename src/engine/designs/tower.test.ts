import { describe, expect, it } from 'vitest';
import type { DesignInput, SiteInput } from '../../contracts/engine';
import { defaultSelection, engine, rules } from '../index';
import { generateConcepts, keepTowerIfMoreHomes } from './generate';
import { generateMaximumYieldTower } from './tower';
import A from '../../../tests/fixtures/golden/site-A/site.json';
import B from '../../../tests/fixtures/golden/site-B/site.json';

const BIG = 120000;
const site = (s: unknown) => s as SiteInput;

describe('maximum-yield tower', () => {
  it('Sample B: a tower above 23 m with no Fail and a "Stopped by" rule with numbers', () => {
    const t = generateMaximumYieldTower(site(B), rules);
    expect(t).not.toBeNull();
    expect(t!.built.height_m).toBeGreaterThan(23);
    expect(t!.design.label).toBe('Maximum-yield tower with basement parking');
    const ev = engine.evaluate(site(B), t!.design, defaultSelection());
    if ('errors' in ev) throw new Error(JSON.stringify(ev.errors));
    expect(ev.results.filter((r) => r.status === 'Fail').map((r) => r.ruleId)).toEqual([]);
    const stopped = t!.design.conditions?.find((c) => c.id === 'stopped-by')?.text ?? '';
    expect(stopped).toMatch(/\(R\d+/); // names the rule
    expect(stopped).toMatch(/\d/); // with its numbers
  }, BIG);

  it('Sample A: the tower is shown (more homes than every other design); only the tower carries "Stopped by"', () => {
    const r = generateConcepts(site(A), rules, undefined, BIG);
    const tower = r.designs.find((d) => d.id === 'concept-tower');
    expect(tower, r.notes.join(' | ')).toBeDefined();
    const others = r.designs.filter((d) => d.id !== 'concept-tower');
    expect(tower!.units.count!).toBeGreaterThan(Math.max(...others.map((d) => d.units.count ?? 0)));
    expect(tower!.conditions?.some((c) => c.id === 'stopped-by' && c.text.length > 0)).toBe(true);
    for (const d of others) expect(d.conditions?.some((c) => c.id === 'stopped-by') ?? false, d.id).toBe(false);
  }, BIG);
});

describe('keepTowerIfMoreHomes', () => {
  const d = (id: string, units: number, extra: Partial<DesignInput> = {}) => ({ id, label: id, units: { count: units, minUnitArea_m2: null }, ...extra }) as unknown as DesignInput;
  it('hides the maximum-yield option when it gives no more homes than the best other design', () => {
    const out = keepTowerIfMoreHomes([d('concept-B', 24), d('concept-tower', 7)]);
    expect(out.designs.map((x) => x.id)).toEqual(['concept-B']);
    expect(out.note).toMatch(/7 homes, no more than concept-B \(24\)/);
  });
  it('keeps it when it gives more homes, ignoring designs whose parking failed', () => {
    const failed = d('concept-C', 500, { conditions: [{ id: 'parking-failed', text: 'x' }] });
    const out = keepTowerIfMoreHomes([failed, d('concept-B', 49), d('concept-tower', 197)]);
    expect(out.designs.map((x) => x.id)).toEqual(['concept-C', 'concept-B', 'concept-tower']);
    expect(out.note).toBeNull();
  });
});
