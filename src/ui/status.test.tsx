import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ChecklistRow, Status } from '../state/viewModel';
import { Checklist } from './Checklist';
import { StatusBadge } from './StatusBadge';

const STATUSES: Status[] = ['Pass', 'Fail', 'Conditional', 'Unknown'];

const row = (status: Status): ChecklistRow => ({
  ruleId: `R-${status}`,
  title: `${status} rule`,
  status,
  displayLabel: null,
  summary: 's',
  required: '<= 7.00',
  actual: '6.10',
  governing: null,
  tolerances: ['plot boundary: ±0.50 m (capture method)'],
  sources: ['Instrument X, clause 9 [secondary]'],
  caps: [],
  missingInputs: [],
});

describe('status styling', () => {
  it('gives each of the four statuses its own class and visible label', () => {
    const classes = new Set<string>();
    for (const s of STATUSES) {
      const { container, unmount } = render(<StatusBadge status={s} />);
      const el = container.querySelector('.badge')!;
      expect(el.textContent).toContain(s);
      classes.add(el.className);
      unmount();
    }
    expect(classes.size).toBe(4);
  });

  it.each<Status>(['Conditional', 'Unknown', 'Fail'])('never gives %s pass styling', (s) => {
    render(<Checklist rows={[row(s)]} emptyMessage="" />);
    const li = screen.getByTestId(`rule-R-${s}`);
    expect(li.className).not.toMatch(/pass/);
    expect(li.querySelector('.badge--pass')).toBeNull();
  });

  it('shows source and tolerance on every row', () => {
    render(<Checklist rows={STATUSES.map(row)} emptyMessage="" />);
    for (const s of STATUSES) {
      const li = screen.getByTestId(`rule-R-${s}`);
      expect(within(li).getByText('plot boundary: ±0.50 m (capture method)')).toBeTruthy();
      expect(within(li).getByText('Instrument X, clause 9 [secondary]')).toBeTruthy();
    }
  });
});
