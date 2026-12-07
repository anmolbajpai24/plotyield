import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useFeasibility } from '../state/store';
import { BuildingTypeField } from './BuildingTypeField';

beforeEach(() => useFeasibility.getState().resetSite());
afterEach(cleanup);

describe('building type control', () => {
  it('keeps condominium as the only active type and explains the disabled choices', () => {
    render(<BuildingTypeField />);
    const select = screen.getByTestId('building-type') as HTMLSelectElement;
    const options = [...select.options];
    const condominium = options.find((o) => o.value === 'condominium')!;
    expect(select.value).toBe('condominium');
    expect(condominium.disabled).toBe(false);
    expect(condominium.textContent).toBe('Condominium');
    for (const value of ['rental-apartment', 'hotel', 'office', 'retail']) {
      const option = options.find((o) => o.value === value)!;
      expect(option.disabled).toBe(true);
      expect(option.textContent).toContain('Condo only in this version');
    }
  });
});
