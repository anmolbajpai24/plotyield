import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DesignInput, SiteInput } from '../contracts/engine';
import siteJson from '../../tests/fixtures/golden/rect-40x50/site.json';
import designJson from '../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import { useFeasibility } from '../state/store';
import { DesignComparison } from './DesignComparison';
import { recommendedDesign, type DesignView } from '../state/designsView';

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
    expect(screen.getByTestId('design-select-b').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getAllByTestId(/^design-rule-R/)).toHaveLength(26);
    expect(screen.getByTestId(`design-${b.id}-counts`).textContent).toMatch(/pass · .* unknown/);
    fireEvent.click(screen.getByTestId(`design-select-${a.id}`));
    expect(useFeasibility.getState().result.selectedDesignId).toBe(a.id);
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

describe('generation status', () => {
  it('marks designs as updating, greys them via the stale flag, and disables the button while it runs', () => {
    useFeasibility.getState().resetSite();
    useFeasibility.getState().setDesigns([a]);
    useFeasibility.getState().setGeneration({ status: 'updating' });
    render(<DesignComparison />);
    expect(screen.getByTestId('generation-updating').textContent).toMatch(/Updating for the new site/);
    expect((screen.getByTestId('generate-designs') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('generation-readings-note').textContent).toBe("Designs are sized for the readings selected under Interpretations, and regenerate when you change them.");
    useFeasibility.getState().setGeneration({ status: 'idle' });
  });
});

describe('design conditions', () => {
  it('shows the declared conditions of the selected design as information', async () => {
    const { DesignConditions } = await import('./DesignConditions');
    const st = useFeasibility.getState();
    st.resetSite();
    st.setPlot({ plot: site.plot, frame: site.frame, tolerance: site.plotTolerance, provenance: site.plotProvenance });
    st.setZone({ code: site.zone.code, wholePlotInZone: site.zone.wholePlotInZone, provenance: site.zone.provenance });
    st.setRoads(site.roads);
    st.setDatums(site.datums);
    useFeasibility.getState().setDesigns([{ ...a, conditions: [{ id: 'tb', text: 'Transfer beams at 7 grid columns.', ruleIds: ['R21'] }] }]);
    render(<DesignConditions />);
    expect(screen.getByTestId('condition-tb').textContent).toContain('Transfer beams at 7 grid columns.');
    expect(screen.getByTestId('design-conditions').textContent).toMatch(/No rule reads these/);
  });
});

describe('no designs for a site', () => {
  it('shows the generator\'s reason in the panel, not an error or a bare empty list', () => {
    const st = useFeasibility.getState();
    st.resetSite();
    st.setGeneration({ status: 'idle', notes: ['No designs generated: the plot collapses at the contracted bound.', 'No concept design fits this site.'] });
    render(<DesignComparison />);
    expect(screen.getByTestId('designs-empty')).toBeTruthy();
    expect(screen.getByTestId('generate-notes').textContent).toMatch(/No designs generated: the plot collapses/);
    expect(screen.queryByTestId('generation-error')).toBeNull();
    st.setGeneration({ status: 'idle', notes: [] });
  });
});

describe('search stopped early', () => {
  it('never shows time-budget text: the best valid designs found are shown as they are', () => {
    const st = useFeasibility.getState();
    st.resetSite();
    st.setPlot({ plot: site.plot, frame: site.frame, tolerance: site.plotTolerance, provenance: site.plotProvenance });
    st.setZone({ code: site.zone.code, wholePlotInZone: site.zone.wholePlotInZone, provenance: site.zone.provenance });
    st.setRoads(site.roads);
    st.setDatums(site.datums);
    st.setDesigns([{ ...a, id: 'concept-C' }, { ...a, id: 'concept-B', label: 'B' }]);
    st.setGeneration({ status: 'idle', stoppedEarly: false, notes: [] });
    const { rerender } = render(<DesignComparison />);
    expect(screen.queryByTestId('generation-stopped-early')).toBeNull();
    st.setGeneration({ stoppedEarly: true, notes: [
      'Concept C: search stopped early at the time budget (6000 ms); a longer search might find a larger design.',
      "Concept A: The second L-shaped design search did not finish within the browser's 6-second design-search budget.",
    ] });
    rerender(<DesignComparison />);
    expect(screen.queryByTestId('generation-stopped-early')).toBeNull();
    expect(screen.queryByTestId('stopped-early-concept-C')).toBeNull();
    expect(document.body.textContent).not.toMatch(/stopped early|time budget|design-search budget|did not finish within/i);
    st.setGeneration({ stoppedEarly: false, notes: [] });
  });
});

describe('design recommendation', () => {
  const view = (id: string, area: number, units: number, fail: number) =>
    ({
      id,
      label: id,
      overall: 'Conditional',
      counts: { Pass: 0, Fail: fail, Conditional: 1, Unknown: 0 },
      metrics: [],
      checklist: [],
      evaluation: { areas: [{ id: 'planGFA', inputCase: 'nominal', value_m2: area }] },
      design: { units: { count: units } },
    }) as unknown as DesignView;

  it('uses largest floor area among zero-fail designs, with units as tie-breaker', () => {
    const small = view('concept-small', 1000, 99, 0);
    const tiedFewerUnits = view('concept-tied-small', 2000, 10, 0);
    const tiedMoreUnits = view('concept-tied-many', 2000, 20, 0);
    const failingLarge = view('concept-failing-large', 9000, 99, 1);
    expect(recommendedDesign([small, tiedFewerUnits, failingLarge, tiedMoreUnits])?.id).toBe('concept-tied-many');
  });
});
