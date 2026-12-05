import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { rules } from '../engine';
import { InterpretationFields } from './InterpretationFields';

describe('interpretation controls', () => {
  it('renders one control per rules.json question, so new questions need no UI change', () => {
    render(<InterpretationFields />);
    for (const q of rules.interpretations) {
      const select = screen.getByTestId(`interp-${q.id}`) as HTMLSelectElement;
      expect(select.options[0]!.textContent).toMatch(/^Rules default/);
      expect(select.options.length).toBe(1 + q.options.length + (q.options.length > 1 ? 1 : 0));
    }
    expect(document.querySelectorAll('[data-testid^="interp-"]').length).toBe(rules.interpretations.length);
  });
});
