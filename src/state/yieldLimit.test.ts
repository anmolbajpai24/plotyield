import { describe, expect, it } from 'vitest';
import type { CaseResult, DesignEvaluation, DesignInput, RuleResult, SiteInput } from '../contracts/engine';
import { bindingRule, designMetrics } from './designsView';

const caseOf = (measured: number, limit: number, comparator: CaseResult['limit'] extends infer L ? L extends { comparator: infer C } ? C : never : never, unit: 'm' | 'm2' | 'ratio' | 'count' = 'm'): CaseResult => ({
  interpretationKey: 'k', inputCase: 'nominal', status: 'Pass', measured: { value: measured, unit }, limit: { value: limit, unit, comparator }, reason: '',
});
const rule = (ruleId: string, cases: CaseResult[]): RuleResult => ({
  ruleId, title: ruleId, status: 'Pass', summary: '', cases, missingInputs: [], sources: [], inputsDisclosed: [], caps: [],
});
const evalWith = (results: RuleResult[], gfa: number, plot: number): DesignEvaluation => ({
  contractVersion: 4, designId: 'd', buildingType: { type: 'condominium', evaluated: true }, selection: {}, inputCases: [],
  areas: [
    { id: 'planGFA', value_m2: gfa, tolerance: { kind: 'absolute', value: 0, unit: 'm2', basis: 'rule-default' }, interpretationKey: 'k', inputCase: 'nominal', status: 'Pass' },
    { id: 'plotArea', value_m2: plot, tolerance: { kind: 'absolute', value: 0, unit: 'm2', basis: 'rule-default' }, interpretationKey: 'k', inputCase: 'nominal', status: 'Pass' },
  ],
  results, overall: 'Pass',
} as unknown as DesignEvaluation);
const design = { plates: [], basements: [], parking: null, units: { count: 10, minUnitArea_m2: null }, top: { value_m: 20, datum: 'siteGrade' } } as unknown as DesignInput;

describe('yield limit and why lower', () => {
  it('names the rule the design sits closest to, in plain words with its numbers', () => {
    const ev = evalWith([rule('R4', [caseOf(2, 8, '<=', 'ratio')]), rule('R11', [caseOf(59.9, 60, '<=')]), rule('R10', [caseOf(9, 6, '>=')])], 20000, 8000);
    expect(bindingRule(ev)?.ruleId).toBe('R11');
    const m = designMetrics(design, ev);
    expect(m.find((x) => x.id === 'yieldLimit')?.value).toBe('FAR allows up to 64,000.0 m² using the measured plot area of 8,000.0 m² (FAR 8.00)');
    expect(m.find((x) => x.id === 'whyLower')?.value).toMatch(/^Height limit from the nearest road/);
  });

  it('does not blame a rule that is nowhere near its limit', () => {
    const ev = evalWith([rule('R4', [caseOf(0.2, 8, '<=', 'ratio')]), rule('R7', [caseOf(1714.4, 1107.6, '>=', 'm2')])], 1565.6, 3509);
    expect(bindingRule(ev)).toBeNull();
    expect(designMetrics(design, ev).find((x) => x.id === 'whyLower')?.value).toBe('No rule is at its limit; this is a smaller design option, not a legal cap.');
  });

  it('says the full allowance is used when the design reaches it', () => {
    const ev = evalWith([rule('R4', [caseOf(8, 8, '<=', 'ratio')]), rule('R11', [caseOf(10, 60, '<=')])], 64000, 8000);
    expect(designMetrics(design, ev).find((x) => x.id === 'whyLower')?.value).toBe('It already uses the full floor-area allowance.');
  });

  it('adds the road-width cap only when it is lower than the FAR allowance', () => {
    const ev = evalWith([rule('R4', [caseOf(1, 8, '<=', 'ratio')])], 9000, 8000);
    const road = (w: number) => ({ roads: [{ publicStatus: 'public', plotEdgeIndices: [0], width: { value: w, tolerance: { kind: 'absolute', value: 1 } }, continuity: { value: w, tolerance: { kind: 'absolute', value: 1 } } }] }) as unknown as SiteInput;
    expect(designMetrics(design, ev, road(14)).find((x) => x.id === 'roadCap')?.value).toBe('Road width caps it at 30,000.0 m²');
    expect(designMetrics(design, ev, road(30)).find((x) => x.id === 'roadCap')).toBeUndefined();
  });

  it('uses the tower stopping reason instead of the generic why-lower fallback', () => {
    const ev = evalWith([rule('R4', [caseOf(0.4, 8, '<=', 'ratio')])], 1526.8, 3508.7);
    const tower = { ...design, conditions: [{ id: 'stopped-by', text: 'parking — one more storey would require 17 spaces, but the validated basement layout fits 5' }] } as unknown as DesignInput;
    const metrics = designMetrics(tower, ev);
    expect(metrics.find((x) => x.id === 'stoppedBy')?.value).toMatch(/^parking —/);
    expect(metrics.find((x) => x.id === 'whyLower')).toBeUndefined();
  });
});
