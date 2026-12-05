import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { RoadFrontage } from '../contracts/engine';
import { useFeasibility } from '../state/store';
import { RoadsEditor, newUserRoad, roadWarnings } from './RoadsEditor';

const detected: RoadFrontage = {
  ...newUserRoad([]),
  id: 'bma-1',
  name: 'Soi Detected',
  plotEdgeIndices: [0],
  width: { value: 10, unit: 'm', tolerance: { kind: 'absolute', value: 1, unit: 'm', basis: 'rule-default' }, provenance: { source: 'bma-gis', ref: 'OBJECTID 9' } },
  edgeProvenance: { source: 'derived', note: 'edge 0: 9.0 m from centreline — 4.5 m beyond the road reserve: ABUTMENT UNCERTAIN' },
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
    expect(container.textContent).toMatch(/Width source: BMA GIS/);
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
