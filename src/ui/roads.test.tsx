import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RoadFrontage } from '../contracts/engine';
import { useFeasibility } from '../state/store';
import { RoadsEditor, newUserRoad, roadSourceLine, roadWarnings } from './RoadsEditor';

const detected: RoadFrontage = {
  ...newUserRoad([]),
  id: 'bma-1',
  name: 'Soi Detected',
  plotEdgeIndices: [0],
  width: { value: 10, unit: 'm', tolerance: { kind: 'absolute', value: 1, unit: 'm', basis: 'rule-default' }, provenance: { source: 'bma-gis', ref: 'https://example.test/ROAD_BMA OBJECTID 9 ROAD_WIDTH' } },
  edgeProvenance: { source: 'derived', ref: 'map frontage detection (src/map/frontage.ts)', note: 'edge 0: 9.0 m from centreline — 4.5 m beyond the road reserve: ABUTMENT UNCERTAIN' },
};

describe('roads editor', () => {
  beforeEach(() => {
    useFeasibility.getState().resetSite();
    useFeasibility.getState().setRoads([detected]);
  });

  it('flags map warnings without pass styling', () => {
    expect(roadWarnings(detected)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^ABUTMENT UNCERTAIN/), 'Continuity not established']),
    );
    const { container } = render(<RoadsEditor />);
    expect(screen.getByTestId('road-0-warnings').textContent).toMatch(/ABUTMENT UNCERTAIN/);
    expect(container.querySelector('.badge--pass')).toBeNull();
    const source = screen.getByTestId('road-0-source');
    expect(source.textContent).toBe('Road width from BMA GIS road register (right of way 10 m).');
    expect(source.textContent).not.toMatch(/OBJECTID|https?:|src\/map\/frontage\.ts/);
    expect(source.getAttribute('title')).toMatch(/OBJECTID 9/);
    expect(source.getAttribute('title')).toMatch(/src\/map\/frontage\.ts/);
  });

  it('shows the published width range when BMA records disagree', () => {
    const notes = [
      'BMA records disagree (24–32 m); rules test both ends',
      'BMA segments 741 (24 m) and 739 (32 m) overlap here; encoded 28 ± 4 m so rules test 24, 28 and 32',
    ];
    for (const note of notes) {
      const road: RoadFrontage = {
        ...detected,
        width: {
          ...detected.width,
          value: 28,
          tolerance: { kind: 'absolute', value: 4, unit: 'm', basis: 'source-stated' },
          provenance: { ...detected.width.provenance, note },
        },
      };
      expect(roadSourceLine(road)).toContain('right of way 24–32 m');
    }
  });

  it('shows both published widths when adjacent BMA segments meet', () => {
    const road: RoadFrontage = {
      ...detected,
      width: {
        ...detected.width,
        value: 30.5,
        provenance: { ...detected.width.provenance, note: 'segments 626 (31 m) and 627 (30 m) meet near the site; midpoint 30.5 m, ±1.0 m rule default spans both' },
      },
    };
    expect(roadSourceLine(road)).toContain('right of way 30–31 m');
  });

  it('records a width override as user-entered, keeping what it replaced', () => {
    render(<RoadsEditor />);
    const before = useFeasibility.getState().result.revision;
    fireEvent.change(screen.getByTestId('road-0-width'), { target: { value: '12' } });
    const road = useFeasibility.getState().site.roads[0]!;
    expect(useFeasibility.getState().result.revision).toBe(before + 1);
    expect(road.width.value).toBe(12);
    expect(road.width.provenance.source).toBe('user-entered');
    expect(road.width.provenance.ref).toMatch(/Overrides 10.00 m from BMA GIS/);
    expect(road.width.tolerance.basis).toBe('user-declared');
  });

  it('adds and removes roads', () => {
    render(<RoadsEditor />);
    fireEvent.click(screen.getByTestId('add-road'));
    expect(useFeasibility.getState().site.roads.map((r) => r.id)).toEqual(['bma-1', 'user-1']);
    fireEvent.click(screen.getByTestId('road-0-remove'));
    expect(useFeasibility.getState().site.roads.map((r) => r.id)).toEqual(['user-1']);
  });
});

describe('road editor edge numbers', () => {
  it('numbers the plot edges from 1 for people, while the data stays 0-based', () => {
    const st = useFeasibility.getState();
    st.resetSite();
    const origin = { lat: 13.7563, lon: 100.5018 };
    st.setPlot({
      plot: { outer: [[0, 0], [30, 0], [40, 10], [30, 20], [0, 20], [-5, 10]] },
      frame: { crs: 'EPSG:32647-local', origin, originUtm: [0, 0] },
      tolerance: { kind: 'absolute', value: 1, unit: 'm', basis: 'user-declared' },
      provenance: { source: 'user-entered' },
    });
    st.setRoads([{ ...detected, plotEdgeIndices: [] }]);
    render(<RoadsEditor />);
    const sixth = screen.getByTestId('road-0-edge-5');
    expect(sixth.closest('label')!.textContent).toBe('6');
    expect(screen.getByTestId('road-0-edge-0').closest('label')!.textContent).toBe('1');
    fireEvent.click(sixth);
    expect(useFeasibility.getState().site.roads[0]!.plotEdgeIndices).toEqual([5]);
  });
});
