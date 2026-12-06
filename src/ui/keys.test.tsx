import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SiteInput } from '../contracts/engine';
import siteJson from '../../tests/fixtures/golden/rect-40x50/site.json';
import { useFeasibility } from '../state/store';
import { EnvelopePanel } from './EnvelopePanel';

const site = siteJson as unknown as SiteInput;

describe('list keys', () => {
  afterEach(() => vi.restoreAllMocks());

  it('renders repeated note text twice without a duplicate-key warning', () => {
    const st = useFeasibility.getState();
    st.resetSite();
    st.setPlot({ plot: site.plot, frame: site.frame, tolerance: site.plotTolerance, provenance: site.plotProvenance });
    st.setZone({ code: site.zone.code, wholePlotInZone: site.zone.wholePlotInZone, provenance: site.zone.provenance });
    st.setRoads(site.roads);
    st.setDatums(site.datums);
    const env = useFeasibility.getState().result.envelope!;
    const note = 'Road C-ratchawithi: abutment uncertain (ABUTMENT UNCERTAIN: edge 1 lies 4.9 m beyond the road reserve)';
    useFeasibility.setState((s) => ({ result: { ...s.result, envelope: { ...env, notes: [note, note] } } }));
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<EnvelopePanel />);
    expect(errors.mock.calls.some((c) => String(c[0]).includes('same key'))).toBe(false);
    expect(container.textContent!.split(note).length - 1).toBe(2);
  });
});
