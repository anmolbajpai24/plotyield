import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ChecklistRow, Status } from '../state/viewModel';
import type { DesignView } from '../state/designsView';
import { BuilderRuleGroups, BuilderSummaryPanel } from './BuilderSummary';

function row(id: string, status: Status, extra: Partial<ChecklistRow> = {}): ChecklistRow {
  return {
    ruleId: id,
    title: id,
    category: 'other',
    statement: null,
    cases: [],
    status,
    displayLabel: null,
    summary: '',
    required: '—',
    actual: '—',
    governing: null,
    tolerances: [],
    sources: [],
    caps: [],
    missingInputs: [],
    ...extra,
  };
}

const rows = [
  row('R4', 'Pass', {
    category: 'intensity',
    cases: [
      { interpretation: 'default', inputCase: 'nominal', status: 'Pass', measured: '0.85', limit: '<= 8.00', reason: '' },
      { interpretation: 'default', inputCase: 'plot contracted', status: 'Pass', measured: '0.94', limit: '<= 8.00', reason: '' },
    ],
  }),
  row('R9', 'Pass', {
    category: 'setback',
    cases: [{ interpretation: 'default', inputCase: 'nominal', status: 'Pass', measured: '4.50 m', limit: '>= 2.00 m', reason: '' }],
  }),
  row('R11', 'Conditional', {
    category: 'height',
    caps: ['Relies on assumed inputs: datums.roadCrown.A-sukhumvit and site.zone.wholePlotInZone'],
    sources: ['Instrument X, clause 1 [secondary]'],
  }),
  row('R24', 'Conditional', { category: 'process', caps: ['Requires external approval'] }),
  row('R21', 'Conditional', { category: 'parking', caps: ['Turning areas are not encoded'] }),
];

const design = {
  id: 'concept-C',
  label: 'C concept',
  overall: 'Conditional',
  counts: { Pass: 2, Fail: 0, Conditional: 3, Unknown: 0 },
  metrics: [
    { id: 'gfa', label: 'GFA', value: '850.0 m²' },
    { id: 'far', label: 'FAR', value: '0.85' },
    { id: 'units', label: 'Units', value: '20' },
  ],
  checklist: rows,
  evaluation: {
    areas: [
      { id: 'planGFA', inputCase: 'nominal', value_m2: 850 },
      { id: 'plotArea', inputCase: 'nominal', value_m2: 1000 },
      { id: 'plotArea', inputCase: 'plot contracted', value_m2: 900 },
    ],
  },
  design: { units: { count: 20 } },
} as unknown as DesignView;

describe('builder summary', () => {
  it('shows the recommendation and reason inside the summary', () => {
    render(<BuilderSummaryPanel selected={design} designs={[design]} />);
    const recommendation = screen.getByTestId('builder-recommendation');
    expect(recommendation.textContent).toContain('Recommended: C');
    expect(recommendation.textContent).toContain('Most floor area with no failed rules (850.0 m², 20 units)');
  });

  it('shows numeric limits next to the design numbers', () => {
    render(<BuilderSummaryPanel selected={design} designs={[design]} />);
    expect(screen.getByTestId('builder-built').textContent).toContain('850.0 m² gross floor area · max about 7,200 m² if the plot is at the small end of its checked boundary range');
    expect(screen.getByTestId('builder-built').textContent).toContain('FAR 0.85 of max 8');
    const limits = screen.getByTestId('builder-limits').textContent!;
    expect(limits).toContain('FAR 0.85 of max 8');
    expect(limits).toContain('floor area 850.0 m² · max about 7,200 m² if the plot is at the small end of its checked boundary range');
    expect(limits).toContain('Road setback');
    expect(limits).toContain('4.5 m of at least 2 m');
  });

  it('groups unresolved checks by who confirms them', () => {
    render(<BuilderSummaryPanel selected={design} designs={[design]} />);
    const checking = screen.getByTestId('builder-checking');
    expect(checking.textContent).toContain('Surveyor to confirm');
    expect(checking.textContent).toContain('Authority to confirm');
    expect(checking.textContent).toContain('Architect to confirm');
  });

  it('humanizes raw input identifiers in nested unresolved-check detail', () => {
    const { container } = render(<><BuilderSummaryPanel selected={design} designs={[design]} /><BuilderRuleGroups rows={rows} /></>);
    expect(container.textContent).not.toContain('site.zone.wholePlotInZone');
    expect(container.textContent).not.toContain('datums.roadCrown');
    expect(container.textContent).toContain('whole-plot zone containment');
    expect(container.textContent).toContain('road crown height for A-sukhumvit');
  });
});
