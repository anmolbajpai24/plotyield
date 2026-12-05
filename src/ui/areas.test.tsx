import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AreaMeasureValue } from '../contracts/engine';
import { rules } from '../engine';
import { areaRows } from '../state/areasView';
import { AreasPanel } from './AreasPanel';

const tol = { kind: 'absolute' as const, value: 5, unit: 'm2' as const, basis: 'capture-method' as const };
const v = (id: AreaMeasureValue['id'], value: number | null, interpretationKey: string, inputCase: string, status: AreaMeasureValue['status'] = 'Pass'): AreaMeasureValue =>
  ({ id, value_m2: value, tolerance: tol, interpretationKey, inputCase, status });

describe('legal area measures', () => {
  it('keeps every measure separate, with its own definition and source', () => {
    render(<AreasPanel values={[]} designLabel={null} />);
    for (const d of rules.areaMeasures) {
      const row = screen.getByTestId(`area-${d.id}`);
      expect(within(row).getByText(d.definition)).toBeTruthy();
    }
    expect(screen.getByTestId('areas-empty')).toBeTruthy();
  });

  it('shows nominal range across readings, full range across bounds, and worst status per measure', () => {
    const rows = areaRows(rules.areaMeasures, [
      v('planGFA', 4000, 'I-gfa-balcony=counted', 'nominal'),
      v('planGFA', 3900, 'I-gfa-balcony=excluded', 'nominal'),
      v('planGFA', 3850, 'I-gfa-balcony=excluded', 'all:-', 'Conditional'),
      v('bcaFloorArea', null, 'default', 'nominal', 'Unknown'),
    ]);
    const gfa = rows.find((r) => r.id === 'planGFA')!;
    expect(gfa.nominal).toBe('3,900.0–4,000.0 m²');
    expect(gfa.range).toBe('3,850.0–4,000.0 m²');
    expect(gfa.status).toBe('Conditional');
    const bca = rows.find((r) => r.id === 'bcaFloorArea')!;
    expect(bca.nominal).toBe('not known');
    expect(bca.status).toBe('Unknown');
    expect(rows.find((r) => r.id === 'footprint')!.status).toBeNull();
  });
});
