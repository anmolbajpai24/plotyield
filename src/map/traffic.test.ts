import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toUtm } from '../engine/geom';
import type { Candidate } from './candidates';
import { toPlotUpdate, DRAWN_TOLERANCE, drawnProvenance } from './plotInput';
import { trafficToFrame } from './traffic';

const candidates = (JSON.parse(readFileSync(resolve(__dirname, '../../public/data/candidates.json'), 'utf8')) as { candidates: Candidate[] }).candidates;

describe('trafficToFrame', () => {
  it('converts every candidate traffic point into the plot frame, keeping tolerance and provenance', () => {
    for (const c of candidates) {
      const up = toPlotUpdate(c.ring, DRAWN_TOLERANCE, drawnProvenance());
      if (!up.ok) throw new Error(JSON.stringify(up.errors));
      const t = trafficToFrame(c.traffic, up.update.frame);
      expect(t.state).toBe(c.traffic.state);
      expect(t.junctionCurveStarts).toHaveLength(c.traffic.junctionCurveStarts.length);
      t.junctionCurveStarts.forEach((p, i) => {
        const raw = c.traffic.junctionCurveStarts[i]!;
        const u = toUtm(raw.atLngLat);
        expect(p.at[0]).toBeCloseTo(u[0] - up.update.frame.originUtm[0], 6);
        expect(p.at[1]).toBeCloseTo(u[1] - up.update.frame.originUtm[1], 6);
        expect(p.tolerance).toEqual(raw.tolerance);
        expect(p.provenance).toEqual(raw.provenance);
        expect(Math.hypot(...p.at)).toBeLessThan(400); // near the plot, not a projection blunder
        expect(p).not.toHaveProperty('atLngLat');
      });
    }
  });

  it('site A: sourced junctions with stated tolerance; lane mouth flagged; B and C unknown', () => {
    const a = candidates.find((c) => c.id === 'A-skv53')!;
    expect(a.traffic.state).toBe('present');
    expect(a.traffic.junctionCurveStarts.length).toBeGreaterThan(0);
    for (const p of a.traffic.junctionCurveStarts) {
      expect(p.tolerance.value).toBeGreaterThan(0);
      expect(p.tolerance.basis).toBe('capture-method');
    }
    expect(a.traffic.junctionCurveStarts.filter((p) => p.provenance.note?.startsWith('PUBLIC STATUS UNKNOWN:')).length).toBeGreaterThan(0);
    for (const c of candidates.filter((c) => c.id !== 'A-skv53')) expect(c.traffic.state).toBe('unknown');
    const lane = a.roads.find((r) => r.id === 'A-lane-607897971')!;
    expect(lane.offsetFromPlotEdge?.value).toBe(4.4);
    expect(lane.offsetReference).toBe('centreline');
  });
});

describe('human-facing edge numbers are 1-based (data indices stay 0-based)', () => {
  it('SKV53 lane note says "edge 1" and its data index is 0', () => {
    const a = candidates.find((c) => c.id === 'A-skv53')!;
    const lane = a.roads.find((r) => r.id === 'A-lane-607897971')!;
    expect(lane.plotEdgeIndices).toEqual([0]);
    expect(lane.edgeProvenance.note).toMatch(/^ABUTMENT UNCERTAIN: .*outside edge 1;/);
    expect(lane.offsetFromPlotEdge?.provenance.note).toContain('plot edge 1 midpoint');
  });
  it('no candidate note names edge 0', () => {
    for (const c of candidates) for (const r of c.roads) expect(JSON.stringify(r.edgeProvenance), `${c.id} ${r.id}`).not.toMatch(/\bedges? 0\b|edges 0–/);
  });
});
