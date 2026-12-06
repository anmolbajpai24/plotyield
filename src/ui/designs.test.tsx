import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DesignInput, SiteInput } from '../contracts/engine';
import siteJson from '../../tests/fixtures/golden/rect-40x50/site.json';
import designJson from '../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import { useFeasibility } from '../state/store';
import { DesignComparison } from './DesignComparison';

const site = siteJson as unknown as SiteInput;
const a = designJson as unknown as DesignInput;
const b: DesignInput = { ...a, id: 'b', label: 'Variant B' };

describe('design comparison panel', () => {
  beforeEach(() => {
    const s = useFeasibility.getState();
    s.resetSite();
    s.setPlot({ plot: site.plot, frame: site.frame, tolerance: site.plotTolerance, provenance: site.plotProvenance });
    s.setZone({ code: site.zone.code, wholePlotInZone: site.zone.wholePlotInZone, provenance: site.zone.provenance });
    s.setRoads(site.roads);
    s.setDatums(site.datums);
  });

  it('shows a placeholder without designs', () => {
    render(<DesignComparison />);
    expect(screen.getByTestId('designs-empty')).toBeTruthy();
  });

  it('puts designs side by side, rule by rule, and switches the checklist design', () => {
    useFeasibility.getState().setDesigns([a, b]);
    render(<DesignComparison />);
    expect(screen.getByTestId(`design-select-${a.id}`).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByTestId(/^design-rule-R/)).toHaveLength(26);
    expect(screen.getByTestId(`design-${b.id}-counts`).textContent).toMatch(/pass · .* unknown/);
    fireEvent.click(screen.getByTestId('design-select-b'));
    expect(useFeasibility.getState().result.selectedDesignId).toBe('b');
  });
});

describe('section view', () => {
  it('renders the selected design in section once designs exist', async () => {
    const { SectionView } = await import('./SectionView');
    useFeasibility.getState().setDesigns([a]);
    render(<SectionView />);
    expect(screen.getByTestId('section-view')).toBeTruthy();
    expect(document.querySelectorAll('[data-testid^="section-level-"]').length).toBe(a.plates.length + a.basements.length);
  });
});

describe('generate concept designs', () => {
  it('says what is missing when the site is incomplete, and never invents designs', async () => {
    const { fireEvent } = await import('@testing-library/react');
    useFeasibility.getState().resetSite();
    render(<DesignComparison />);
    fireEvent.click(screen.getByTestId('generate-designs'));
    expect(await screen.findByTestId('generate-notes')).toHaveProperty('textContent', expect.stringMatching(/site is incomplete/));
    expect(useFeasibility.getState().result.designs).toEqual([]);
  });
});
