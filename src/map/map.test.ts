import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bmaQuery, BMA_LAYERS } from './bmaClient';
import type { Candidate } from './candidates';
import { DRAWN_TOLERANCE, drawnProvenance, toPlotUpdate, type LngLatPair } from './plotInput';
import { gridArea } from '../engine/geom';

const candidates = (JSON.parse(readFileSync(resolve(__dirname, '../../public/data/candidates.json'), 'utf8')) as { candidates: Candidate[] }).candidates;

describe('candidate plots', () => {
  it.each(candidates.map((c) => [c.id, c] as const))('%s converts to a valid plot with OSM provenance and stated tolerance', (_id, c) => {
    const r = toPlotUpdate(c.ring, c.tolerance, c.provenance);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.update.plot.outer).toHaveLength(c.ring.length); // no vertex added, dropped or reordered
    expect(r.update.frame.crs).toBe('EPSG:32647-local');
    expect(r.update.plot.outer[0]).toEqual([0, 0]);
    expect(r.update.provenance.source).toBe('osm');
    expect(r.update.provenance.source).not.toBe('survey');
    expect(r.update.tolerance.value).toBeGreaterThan(0);
    for (const road of c.roads) for (const i of road.plotEdgeIndices) expect(i).toBeLessThan(c.ring.length);
  });

  it('candidate A area is in the expected range (scan said ≈8,285 m²)', () => {
    const a = candidates.find((c) => c.id === 'A-skv53')!;
    const r = toPlotUpdate(a.ring, a.tolerance, a.provenance);
    if (!r.ok) throw new Error('invalid');
    const area = Math.abs(gridArea(r.update.plot.outer as never));
    expect(area).toBeGreaterThan(8000);
    expect(area).toBeLessThan(8600);
  });
});

describe('drawn plots', () => {
  const bowtie: LngLatPair[] = [[100.57, 13.73], [100.571, 13.731], [100.571, 13.73], [100.57, 13.731]];
  it('rejects a self-intersecting plot without repairing it', () => {
    const r = toPlotUpdate(bowtie, DRAWN_TOLERANCE, drawnProvenance());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.code)).toContain('SELF_INTERSECTION');
  });
  it('accepts an irregular pentagon, closed or open, and keeps the vertex order', () => {
    const ring: LngLatPair[] = [[100.57, 13.73], [100.5712, 13.7302], [100.5715, 13.7311], [100.5703, 13.7314], [100.5698, 13.7306]];
    const open = toPlotUpdate(ring, DRAWN_TOLERANCE, drawnProvenance());
    const closed = toPlotUpdate([...ring, ring[0]!], DRAWN_TOLERANCE, drawnProvenance());
    expect(open.ok && closed.ok).toBe(true);
    if (open.ok && closed.ok) expect(closed.update.plot.outer).toEqual(open.update.plot.outer);
    if (open.ok) expect(open.update.provenance.source).toBe('map-drawn');
  });
});

describe('bmaClient is read-only', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('only ever posts to <allowed layer>/query without credentials', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ features: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await bmaQuery('roadsPWD', { where: '1=1' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BMA_LAYERS.roadsPWD}/query`);
    expect(init.credentials).toBe('omit');
    expect(String(url)).not.toMatch(/applyEdits|addFeatures|updateFeatures|deleteFeatures/);
  });
  it('refuses layers not on the allowlist', async () => {
    await expect(bmaQuery('applyEdits' as never, {})).rejects.toThrow(/not allowed/);
  });
});

describe('candidate evidence encodings (aligned with gm-rules, contract v1 8c67f3b1)', () => {
  const byId = (id: string) => candidates.find((c) => c.id === id)!;
  it('B Phahonyothin width is 28 ± 4 m source-stated so rules test 24, 28 and 32', () => {
    const w = byId('B-phahon').roads[0]!.width;
    expect(w.value).toBe(28);
    expect(w.tolerance).toMatchObject({ kind: 'absolute', value: 4, basis: 'source-stated' });
    expect(w.tolerance.note).toMatch(/741.*24 m.*739.*32 m/);
  });
  it('other BMA widths use the rules.json ±1.0 m rule-default', () => {
    for (const c of candidates) for (const r of c.roads) if (r.id !== 'B-phahonyothin') expect(r.width.tolerance).toMatchObject({ value: 1, basis: 'rule-default' });
  });
  it('2008 buildings are hidden on site only with stated evidence; B keeps its existing buildings', () => {
    expect(byId('B-phahon').onSite.hideBma2008).toBe(false);
    for (const c of candidates) expect(c.onSite.statement.length).toBeGreaterThan(20);
  });
});
