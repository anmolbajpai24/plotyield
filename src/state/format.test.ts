import { describe, expect, it } from 'vitest';
import type { RuleResult, Status } from '../contracts/engine';
import { formatTolerance, toChecklistRow } from './format';

const result = (status: Status): RuleResult => ({
  ruleId: 'R3',
  title: 'Floor area ratio',
  status,
  summary: 'Complies in all cases, but: legal source not primary-verified',
  cases: [
    {
      interpretationKey: 'I-gfa-balcony=excluded',
      inputCase: 'all:-',
      status: 'Pass',
      measured: { value: 6.1, unit: 'ratio' },
      limit: { value: 7, unit: 'ratio', comparator: '<=' },
      reason: 'ok',
    },
  ],
  governing: { interpretationKey: 'I-gfa-balcony=excluded', inputCase: 'all:-' },
  missingInputs: [],
  sources: [{ instrument: 'Bangkok Comprehensive Plan', clause: null, edition: null, url: null, verification: 'secondary' }],
  inputsDisclosed: [
    { input: 'plot boundary', value: 1250, unit: 'm2', tolerance: { kind: 'absolute', value: 0.5, unit: 'm', basis: 'capture-method' }, provenance: { source: 'map-drawn' } },
  ],
  caps: ['Legal source not primary-verified'],
});

describe('toChecklistRow', () => {
  it.each<Status>(['Pass', 'Fail', 'Conditional', 'Unknown'])('passes status %s through unchanged', (st) => {
    expect(toChecklistRow(result(st)).status).toBe(st);
  });

  it('shows governing limit, value, tolerance and source with verification level', () => {
    const row = toChecklistRow(result('Conditional'));
    expect(row.required).toBe('<= 7.00');
    expect(row.actual).toBe('6.10');
    expect(row.governing).toBe('gfa-balcony=excluded · all inputs contracted');
    expect(row.cases).toEqual([
      { interpretation: 'gfa-balcony=excluded', inputCase: 'all inputs contracted', status: 'Pass', measured: '6.10', limit: '<= 7.00', reason: 'ok' },
    ]);
    expect(row.tolerances).toEqual(['plot boundary: 1,250.0 m² ±0.50 m (capture method) · Drawn on map']);
    expect(row.sources).toEqual(['Bangkok Comprehensive Plan, clause not located [secondary]']);
    expect(row.caps).toHaveLength(1);
  });

  it('carries the contract display label without changing the status', () => {
    const row = toChecklistRow({ ...result('Unknown'), displayLabel: 'Unverified: layout not established' });
    expect(row.status).toBe('Unknown');
    expect(row.displayLabel).toBe('Unverified: layout not established');
  });

  it('formats relative tolerances as percentages', () => {
    expect(formatTolerance({ kind: 'relative', value: 0.02, unit: 'm', basis: 'rule-default' })).toBe('±2% (rule default)');
  });
});
