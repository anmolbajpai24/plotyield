import type { DesignInput, SiteInput, Status } from '../contracts/engine';
import { generateConcepts } from '../engine/designs/generate';
import rules from '../engine/rules/rules.json';
import siteJson from '../../tests/fixtures/golden/site-A/site.json';
import type { EnvelopeView } from '../state/envelopeView';
import { evaluate } from '../state/engineAdapter';
import { engine, defaultSelection } from '../engine';
import { buildSceneModel, ringsToPolygons, signedArea, type DesignSource } from './sceneModel';

/** Site A carries TEST-ONLY assumptions (zone, overlays, crowns); see tests/fixtures/golden/site-A/build_site.ts. */
const site = siteJson as unknown as SiteInput;
const zero: Record<Status, number> = { Pass: 0, Fail: 0, Conditional: 0, Unknown: 0 };
const asSource = (d: DesignInput): DesignSource => ({ id: d.id, label: d.label, overall: 'Unknown', counts: zero, metrics: [{ id: 'height', label: 'Height', value: `${d.top.value_m} m` }], design: d });

// A generous time budget: with the default (2 s) a busy machine stops the search early and returns fewer
// designs, which made these tests depend on how loaded the machine was. The result does not depend on the budget
// unless it runs out.
const concepts = generateConcepts(site, rules as never, undefined, 120_000);
const input = { frame: site.frame, plot: site.plot, roads: site.roads, envelope: null, designs: concepts.designs.map(asSource), selectedDesignId: null, plotErrors: [] };

describe('buildSceneModel', () => {
  it('shows canonical geometry errors instead of a rejected bow-tie plot or its stale designs', () => {
    const plot = { outer: [[0, 0], [40, 40], [0, 40], [40, 0]] as [number, number][] };
    const result = evaluate({ ...site, plot } as Parameters<typeof evaluate>[0], {}, 1);
    expect(result.plotErrors.length).toBeGreaterThan(0);
    const m = buildSceneModel({ ...input, plot, plotErrors: result.plotErrors });
    expect(m.plotErrors).toEqual(result.plotErrors);
    expect(m.plot).toBeNull();
    expect(m.envelope).toBeNull();
    expect(m.designs).toEqual([]);
    expect(m.frontages).toEqual([]);
    expect(plot.outer).toEqual([[0, 0], [40, 40], [0, 40], [40, 0]]);
  });
  it('names disabled geometry rules without treating display-only opening toggles as relaxed geometry', () => {
    const envelope = { status: 'Unknown', slices: [], constraints: [
      { kind: 'setback', ruleId: 'R8', visible: false },
      { kind: 'heightPlane', ruleId: 'R11', visible: true },
      { kind: 'setback', ruleId: 'R8', visible: false, partOf: 'setback:R8' },
      { kind: 'opening', ruleId: 'R13', visible: false },
    ] } as unknown as EnvelopeView;
    const m = buildSceneModel({ ...input, envelope });
    expect(m.disabledRuleIds).toEqual(['R8']);
    expect(m.envelope?.status).toBe('Unknown');
  });
  it('passes at least two distinct designs through with every above-ground plate', () => {
    expect(concepts.stoppedEarly, 'the generator must not have run out of time').toBe(false);
    const m = buildSceneModel(input);
    expect(m.designs.length).toBeGreaterThanOrEqual(2);
    expect(new Set(m.designs.map((d) => d.id)).size).toBe(m.designs.length);
    for (const [i, d] of m.designs.entries()) {
      const src = concepts.designs[i]!;
      expect(d.plates.length).toBe(src.plates.filter((p) => p.bottom.datum === 'siteGrade').length);
      expect(d.basements.length).toBe(src.basements.filter((p) => p.floor.datum === 'siteGrade').length);
      for (const b of d.basements) expect(b.base).toBeLessThan(0);
      expect(d.topHeight_m).toBeCloseTo(src.top.value_m, 6);
      for (const p of d.plates) {
        expect(p.top).toBeGreaterThan(p.base);
        expect(p.outer.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
      }
    }
    expect(m.selectedDesignId).toBe(m.designs[0]!.id);
  });

  it('reconciles the drawn floor stack, roof structures and basements with the independent legal area ledger', () => {
    const m = buildSceneModel(input);
    for (const [i, d] of m.designs.entries()) {
      const source = concepts.designs[i]!;
      const ev = engine.evaluate(site, source, defaultSelection());
      if ('errors' in ev) throw new Error(JSON.stringify(ev.errors));
      const roofs = source.plates.filter((p) => p.use === 'roof-structure').reduce((s, p) => s + Math.abs(signedArea(p.polygon.outer)), 0);
      const basements = source.basements.reduce((s, p) => s + Math.abs(signedArea(p.polygon.outer)), 0);
      const total = d.drawnFloorArea_m2 + roofs + basements;
      const bca = ev.areas.find((a) => a.id === 'bcaFloorArea' && a.inputCase === 'nominal')!;
      const plan = ev.areas.filter((a) => a.id === 'planGFA' && a.inputCase === 'nominal').map((a) => a.value_m2!);
      expect(total).toBeCloseTo(bca.value_m2!, 2);
      expect(total).toBeCloseTo(Math.max(...plan), 2);
    }
  });

  it('puts each road frontage normal on the road side of the plot', () => {
    const m = buildSceneModel(input);
    expect(m.frontages.length).toBeGreaterThan(0);
    for (const f of m.frontages) {
      const mid = [(f.a[0] + f.b[0]) / 2, (f.a[1] + f.b[1]) / 2];
      const dot = (mid[0]! - m.centre[0]) * f.outward[0] + (mid[1]! - m.centre[1]) * f.outward[1];
      expect(dot).toBeGreaterThan(0);
      expect(Math.hypot(...f.outward)).toBeCloseTo(1, 9);
    }
  });

  it('keeps the site key when a corner moves a little and changes it for another plot', () => {
    const a = buildSceneModel(input);
    const nudged = { ...site.plot, outer: site.plot.outer.map(([x, y], i) => (i === 0 ? [x + 2, y] : [x, y]) as [number, number]) };
    expect(buildSceneModel({ ...input, plot: nudged }).siteKey).toBe(a.siteKey);
    const moved = { outer: site.plot.outer.map(([x, y]) => [x + 400, y] as [number, number]) };
    expect(buildSceneModel({ ...input, plot: moved }).siteKey).not.toBe(a.siteKey);
  });

  it('shows nothing but an empty scene without a plot', () => {
    const m = buildSceneModel({ ...input, plot: null });
    expect(m.plot).toBeNull();
    expect(m.designs).toEqual([]);
    expect(m.envelope).toBeNull();
  });

  it('turns envelope slices into prisms, attaching holes to their outer', () => {
    const outer: [number, number][] = [[0, 0], [40, 0], [40, 40], [0, 40]];
    const hole: [number, number][] = [[10, 10], [10, 20], [20, 20], [20, 10]];
    const env = { status: 'Conditional', slices: [{ bottom_m: 0, top_m: 3, datum: 'siteGrade', pieces: [outer, hole] }, { bottom_m: 3, top_m: 3, datum: 'siteGrade', pieces: [outer] }] } as unknown as EnvelopeView;
    const m = buildSceneModel({ ...input, envelope: env });
    expect(m.envelope?.status).toBe('Conditional');
    expect(m.envelope?.bands).toHaveLength(1);
    expect(m.envelope?.bands[0]!.holes).toHaveLength(1);
    expect(ringsToPolygons([[...outer, outer[0]!]])[0]!.outer).toHaveLength(4);
  });
});
