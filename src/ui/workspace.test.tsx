import { act, fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SiteInput, DesignInput } from '../contracts/engine';
import siteJson from '../../tests/fixtures/golden/rect-40x50/site.json';
import designJson from '../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import { useFeasibility } from '../state/store';
import { OwnerSummary } from './OwnerSummary';
import { DesignSwitcher } from './DesignSwitcher';
import { WorkspaceDetails, type DetailTab } from './WorkspaceDetails';
import { useState } from 'react';
import { EnvelopePanel } from './EnvelopePanel';
import { plainGenerationNote } from './DesignComparison';

beforeEach(() => {
  const site = siteJson as unknown as SiteInput;
  const s = useFeasibility.getState();
  s.resetSite();
  s.setPlot({
    plot: site.plot,
    frame: site.frame,
    tolerance: site.plotTolerance,
    provenance: site.plotProvenance,
  });
  s.setZone(site.zone);
  s.setRoads(site.roads);
  s.setDatums(site.datums);
  const design = designJson as unknown as DesignInput;
  s.setDesigns([design, { ...design, id: 'alternative', label: 'Alternative concept' }]);
});
afterEach(cleanup);

it('keeps an explicitly located rule highlighted after leaving the drawer', () => {
  const result = useFeasibility.getState().result;
  const envelope = result.envelope!;
  const constraint = envelope.constraints.find(
    (c) => !c.partOf && !envelope.constraints.some((p) => p.partOf === c.id),
  )!;
  act(() =>
    useFeasibility.setState({
      result: {
        ...result,
        envelope: {
          ...envelope,
          constraints: envelope.constraints.map((c) => ({
            ...c,
            removed:
              c.id === constraint.id
                ? [
                    {
                      bottom_m: 0,
                      top_m: 4,
                      pieces: [
                        [
                          [0, 0],
                          [2, 0],
                          [2, 2],
                          [0, 2],
                        ],
                      ],
                    },
                  ]
                : null,
          })),
        },
      },
    }),
  );
  const locate = vi.fn();
  render(<EnvelopePanel onLocate={locate} />);
  const button = screen.getAllByRole('button', { name: 'View on map →' })[0]!;
  const item = button.closest('li')!;
  fireEvent.click(button);
  const id = useFeasibility.getState().highlightedConstraintId;
  expect(id).not.toBeNull();
  expect(locate).toHaveBeenCalledOnce();
  fireEvent.mouseLeave(item);
  expect(useFeasibility.getState().highlightedConstraintId).toBe(id);
  fireEvent.click(screen.getByText('Clear map highlight'));
  expect(useFeasibility.getState().highlightedConstraintId).toBeNull();
});

it('does not offer map links before removal bands are drawable', () => {
  const result = useFeasibility.getState().result;
  act(() =>
    useFeasibility.setState({
      result: {
        ...result,
        envelope: {
          ...result.envelope!,
          constraints: result.envelope!.constraints.map((c) => ({ ...c, removed: [] })),
        },
      },
    }),
  );
  render(<EnvelopePanel />);
  expect(screen.queryByRole('button', { name: 'View on map →' })).toBeNull();
});

it('switches the selected design and the owner headline together', () => {
  render(
    <>
      <OwnerSummary openDetail={() => {}} stale={false} />
      <DesignSwitcher openDetail={() => {}} />
    </>,
  );
  fireEvent.click(screen.getByTestId('concept-switch-alternative'));
  expect(useFeasibility.getState().result.selectedDesignId).toBe('alternative');
  expect(screen.getByTestId('concept-switch-alternative').getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByLabelText('Owner summary').textContent).toContain(
    'Selected concept, not the maximum entitlement.',
  );
});

it('shows the maximum-yield tower stopping reason on its concept card', () => {
  const design = designJson as unknown as DesignInput;
  act(() => useFeasibility.getState().setDesigns([{
    ...design,
    id: 'concept-tower',
    label: 'Maximum-yield tower with basement parking',
    conditions: [{ id: 'stopped-by', text: 'parking — one more storey would require 17 spaces, but the validated basement layout fits 5' }],
  }]));
  render(<DesignSwitcher openDetail={() => {}} />);
  expect(screen.getByTestId('stopped-by-concept-tower').textContent).toBe('Stopped by: parking — one more storey would require 17 spaces, but the validated basement layout fits 5');
  expect(screen.queryByTestId('why-lower-concept-tower')).toBeNull();
});

it('uses the honest verification verdict for a zero-fail selected design', () => {
  render(<OwnerSummary openDetail={() => {}} stale={false} />);
  expect(screen.getByRole('status').textContent).toMatch(/^No encoded rule fails; \d+ checks still need confirmation$/);
});

it('never calls a stale design buildable and withdraws its recommendation', () => {
  render(<OwnerSummary openDetail={() => {}} stale />);
  expect(screen.getByRole('status').textContent).toBe('Updating the designs…');
  expect(screen.getByLabelText('Owner summary').querySelector('.badge')?.getAttribute('data-status')).toBe(
    'Unknown',
  );
  expect(screen.queryByText(/Highest Plan GFA/)).toBeNull();
});

it('keeps generation warnings visible outside the details drawer', () => {
  act(() => useFeasibility.getState().setGeneration({ status: 'error', stoppedEarly: true }));
  render(<DesignSwitcher openDetail={() => {}} />);
  expect(screen.getByRole('status').textContent).toContain('previous site');
  expect(screen.queryByText(/Search stopped early/)).toBeNull();
});

it('shows why the L-shaped second design is absent beside the remaining cards', () => {
  act(() => useFeasibility.getState().setGeneration({
    status: 'idle',
    runs: 1,
    notes: ['Concept A: no L-shaped preset fits the conservative setback envelope while keeping its front bar, rear wing and vehicle-access corridor clear of each other.'],
  }));
  render(<DesignSwitcher openDetail={() => {}} />);
  expect(screen.getByTestId('concept-a-reason').textContent).toMatch(/no L-shaped preset fits the conservative setback envelope/);
  act(() => useFeasibility.getState().setGeneration({ status: 'idle', runs: 0, notes: [] }));
});

it('shows a completed empty search as an outcome, not a missing plot', () => {
  act(() => {
    const s = useFeasibility.getState();
    s.setDesigns([]);
    s.setGeneration({
      status: 'idle',
      runs: 1,
      notes: ['The contracted boundary leaves no feasible footprint.'],
    });
  });
  render(<DesignSwitcher openDetail={() => {}} />);
  expect(screen.getByText('No preset design fits these inputs.')).toBeTruthy();
  expect(screen.getByTestId('concept-empty-reason').textContent).toMatch(/not proof.*unbuildable/);
  act(() => useFeasibility.getState().setGeneration({
    status: 'idle',
    runs: 1,
    notes: ['No diagnostic design is shown: the generator cannot show a preset diagnostic on these inputs.'],
  }));
  expect(screen.getByTestId('concept-empty-reason').textContent).toMatch(/cannot show a preset diagnostic/);
  expect(screen.getByRole('button', { name: 'Why no fit?' })).toBeTruthy();
  expect(screen.queryByText(/Start with a sample/)).toBeNull();
});

it('offers every detail section, arrow-key tabs, Escape and return focus', () => {
  function Harness() {
    const [tab, setTab] = useState<DetailTab | null>(null);
    return (
      <>
        <button onClick={() => setTab('site')}>Open detail</button>
        <WorkspaceDetails tab={tab} onTab={setTab} onClose={() => setTab(null)} />
      </>
    );
  }
  render(<Harness />);
  const trigger = screen.getByText('Open detail');
  trigger.focus();
  fireEvent.click(trigger);
  expect(screen.getAllByRole('tab')).toHaveLength(7);
  const close = screen.getByRole('button', { name: 'Close details' });
  fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).not.toBe(trigger);
  expect(document.activeElement).not.toBe(close);
  expect(document.activeElement?.closest('#workspace-details')).toBeTruthy();
  const scroll = document.querySelector<HTMLDivElement>('.drawer-content')!;
  scroll.scrollTop = 400;
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Site inputs' }), { key: 'ArrowRight' });
  expect(scroll.scrollTop).toBe(0);
  expect(screen.getByRole('tab', { name: 'Calculation' }).getAttribute('aria-selected')).toBe('true');
  fireEvent.click(screen.getByRole('tab', { name: 'Summary' }));
  expect(screen.getByTestId('rules-detail')).toBeTruthy();
  expect(screen.getByTestId('envelope-panel')).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Summary' }), { key: 'Escape' });
  expect(screen.queryByRole('tab')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it('wraps keyboard focus to visible controls rather than closed rule detail', () => {
  render(<WorkspaceDetails tab="summary" onTab={() => {}} onClose={() => {}} />);
  const close = screen.getByRole('button', { name: 'Close details' });
  close.focus();
  fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
  expect(document.activeElement?.textContent).toBe('Rules, sources and buildable-space detail');
});

it('explains the four statuses and the tolerance rule in the How this works tab', () => {
  render(<WorkspaceDetails tab="how" onTab={() => {}} onClose={() => {}} />);
  const how = screen.getByTestId('how-it-works');
  for (const status of ['Pass', 'Fail', 'Conditional', 'Unknown']) expect(how.textContent).toContain(status);
  expect(how.textContent).toMatch(/Conditional and Unknown are never shown as a pass/);
  expect(how.textContent).toMatch(/both ends of every\s+approximate input/);
  expect(how.textContent).toMatch(/never surveyed/);
});

it('writes calculation diagnostics in plain words without internal object IDs', () => {
  const rejected = plainGenerationNote('B1 packer: Candidate at 139.74° with 49 stalls failed validation: stall B1-s1 is on aisles not connected to the street');
  expect(rejected).toBe("A basement parking layout with 49 spaces was rejected because some spaces don't connect to the street.");
  expect(plainGenerationNote('Entrance on A-soi53; clearance to the nearest junction/bridge-ramp point 27.4 m beyond the minimum, after tolerance.')).toContain('Entrance on Soi 53');
  expect(plainGenerationNote('Entrance on B-phahonyothin; clearance to the nearest junction/bridge-ramp point 27.4 m beyond the minimum, after tolerance.')).toContain('Entrance on Phahonyothin');
  expect(plainGenerationNote('Entrance on C-ratchawithi; clearance to the nearest junction/bridge-ramp point 27.4 m beyond the minimum, after tolerance.')).toContain('Entrance on Ratchawithi');
  expect(plainGenerationNote('Concept C: no podium tower both fits the envelope and has validated parking for the selected readings.')).toBe('Design C: no tower height fits the buildable-space limits with a validated parking layout.');
  expect(plainGenerationNote('Concept A: no height both fits the envelope and is supported by validated parking.')).toBe('Design A: no block height fits the buildable-space limits with a validated parking layout.');
  const preliminary = plainGenerationNote('B2 packer: Candidate at 139.74° with 54 stalls failed validation: ramp RP2 refers to unknown level B1; no ramp from the street and no aisle at a vehicle entrance; stall B2-s1 is on aisles not connected to the street');
  expect(preliminary).toContain('could not be checked on its own');
  expect(preliminary).toContain('merged layout validation below is the deciding result');
  expect(preliminary).not.toContain('was rejected');
  const parking = plainGenerationNote('Parking: 49 stalls on B1, 54 on B2; merged layout validated by gm-geometry/parking-validator 1.0.0 (0 issues).');
  expect(parking).toBe('Parking: 49 spaces in the first basement and 54 in the second; the merged physical layout passed validation with 0 issues.');
  for (const text of [rejected, parking]) {
    expect(text).not.toMatch(/\bB1-s\d+\b|\bRP2\b|B1 packer|gm-geometry/);
  }
});
