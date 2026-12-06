import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ChecklistRow, Status } from '../state/viewModel';
import { Checklist } from './Checklist';
import { StatusBadge } from './StatusBadge';

const STATUSES: Status[] = ['Pass', 'Fail', 'Conditional', 'Unknown'];

const row = (status: Status): ChecklistRow => ({
  ruleId: `R-${status}`,
  title: `${status} rule`,
  category: 'intensity',
  statement: null,
  cases: [],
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

describe('checklist grouping and cases', () => {
  it('groups by category and lists every checked case with its own status', () => {
    const r: ChecklistRow = {
      ...row('Conditional'),
      category: 'setback',
      cases: [
        { interpretation: 'default', inputCase: 'nominal', status: 'Pass', measured: '6.00 m', limit: '>= 6.00 m', reason: 'ok' },
        { interpretation: 'default', inputCase: 'plot contracted', status: 'Fail', measured: '5.50 m', limit: '>= 6.00 m', reason: 'short' },
      ],
    };
    render(<Checklist rows={[r]} emptyMessage="" />);
    expect(screen.getByTestId('group-setback')).toBeTruthy();
    const cases = screen.getByTestId('cases-R-Conditional');
    expect(within(cases).getByText('plot contracted')).toBeTruthy();
    expect(cases.querySelectorAll('.badge--pass')).toHaveLength(1);
    expect(screen.getByTestId('rule-R-Conditional').querySelector('.row__head .badge--pass')).toBeNull();
  });
});

describe('not-applicable label', () => {
  it('shows "Pass (n/a)" only for status Pass with the Not applicable label', () => {
    const { container, rerender } = render(<StatusBadge status="Pass" displayLabel="Not applicable" />);
    expect(container.textContent).toContain('Pass (n/a)');
    expect(container.querySelector('.badge--pass')).not.toBeNull();
    rerender(<StatusBadge status="Conditional" displayLabel="Not applicable" />);
    expect(container.textContent).not.toContain('Pass');
    expect(container.querySelector('.badge--pass')).toBeNull();
  });
});
