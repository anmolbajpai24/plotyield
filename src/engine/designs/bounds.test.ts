import { describe, expect, it } from "vitest";
import type { SiteInput } from "../../contracts/engine";
import { countableStalls, defaultSelection, engine, rules } from "../index";
import { generateConcepts, planB } from "./generate";
import { siteContext, planAccess } from "./concepts";
import { netArea } from "../geom";
import rectangleSite from "../../../tests/fixtures/golden/rect-40x50/site.json";
import siteAJson from "../../../tests/fixtures/golden/site-A/site.json";
import siteBJson from "../../../tests/fixtures/golden/site-B/site.json";
import siteCJson from "../../../tests/fixtures/golden/site-C/site.json";
import baseDesign from "../../../tests/fixtures/golden/rect-40x50/design-lowrise.json";
import type { DesignInput } from "../../contracts/engine";

/** v4 plot bounds: erosion/dilation, so a short edge drops out instead of collapsing the plot.
 *  Sites B and C are test fixtures built from candidates.json (zone, overlays and crowns are test-only assumptions). */
const A = siteAJson as unknown as SiteInput;
const B = siteBJson as unknown as SiteInput;
const C = siteCJson as unknown as SiteInput;
const design = baseDesign as unknown as DesignInput;
const sel = defaultSelection();
const BIG = 120000; // generous budget: these tests must not depend on machine load

describe("v4 plot bounds on candidates B (±3 m) and C (±5 m)", () => {
  it('traces setback and road indices when a collinear fifth corner disappears at a bound, without changing the input', () => {
    const site = { ...rectangleSite, plot: { outer: [[0, 0], [60, 0], [60, 40], [30, 40], [0, 40]] },
      roads: (rectangleSite as unknown as SiteInput).roads.map((r) => ({ ...r, plotEdgeIndices: [4] })),
    } as unknown as SiteInput;
    const original = structuredClone(site);
    const ctx = siteContext(site, rules, sel);
    expect(ctx.contracted).toHaveLength(4);
    expect(ctx.contractedEdge(4)).not.toBeNull();
    expect(() => ctx.section(12)).not.toThrow();
    expect(generateConcepts(site, rules, undefined, BIG).notes.join(' ')).not.toMatch(/does not exist on/);
    expect(site).toEqual(original);
  });
  it("uses continuous collinear frontage when survey corners split it into short edges", () => {
    const base = rectangleSite as unknown as SiteInput;
    const site = { ...base,
      plot: { outer: [[0, 0], [4, 0], [8, 0], [60, 0], [60, 40], [0, 40]] },
      plotTolerance: { kind: 'absolute', value: 0, unit: 'm', basis: 'user-declared' },
      roads: base.roads.map((r, i) => i === 0 ? { ...r, plotEdgeIndices: [0, 1] } : r),
    } as unknown as SiteInput;
    const ctx = siteContext(site, rules, sel);
    const access = planAccess(ctx);
    expect(access.frontage[0]).toEqual([0, 0]);
    expect(access.frontage[1]).toEqual([8, 0]);
    expect(Math.hypot(access.frontage[1][0] - access.frontage[0][0], access.frontage[1][1] - access.frontage[0][1])).toBeGreaterThanOrEqual(6.2);
  });

  it("tries smaller slabs after a geometrically fitting standard slab fails parking", () => {
    // Synthetic edit of C: the standard 489 m² plate fits, but its one-basement
    // layout has only 16 stalls against 21 required. A smaller physical layout fits.
    const site = { ...C, plot: { outer: C.plot.outer.map(([x, y]) => [x * 1.02, y * 1.05]) } } as SiteInput;
    const result = generateConcepts(site, rules, undefined, BIG);
    const b = result.designs.find((d) => d.id === 'concept-B');
    expect(b).toBeDefined();
    expect(b!.parking?.validation?.issues).toEqual([]);
    expect(countableStalls(b!.parking)).toBeGreaterThan(0);
    const ev = engine.evaluate(site, b!, sel);
    if ('errors' in ev) throw new Error(JSON.stringify(ev.errors));
    expect(ev.results.filter((r) => r.status === 'Fail')).toEqual([]);
  });
  it("a compact frontage slab does not preempt a standard slab in the wider rear of an L-shaped plot", () => {
    const site = { ...rectangleSite,
      plot: { outer: [[0, 0], [34, 0], [34, 45], [75, 45], [75, 100], [0, 100]] },
      plotTolerance: { kind: 'absolute', value: 0, unit: 'm', basis: 'user-declared' },
    } as unknown as SiteInput;
    const ctx = siteContext(site, rules, sel);
    if ('reason' in ctx) throw new Error(String(ctx.reason));
    const p = planB(ctx, planAccess(ctx), 3, 1);
    expect(p).not.toBeNull();
    // Regression: the compact-first frontage search returned only 200 m² here.
    expect(netArea(p!.levels[0]!.pieces)).toBeGreaterThan(900);
  });
  it("B: its 1.1 m edge is gone at the contracted bound; the plot is one piece, not collapsed", () => {
    const ev = engine.evaluate(B, design, sel);
    if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
    const pb = ev.plotBounds!;
    expect(pb.contracted.pieces).toBe(1);
    expect(pb.contracted.edges.filter((e) => e.parts === 0).map((e) => e.edge)).toContain(5);
    expect(pb.contracted.area_m2!).toBeLessThan(pb.expanded.area_m2!);
    expect(pb.contracted.reason).toContain("1 cm");
  });

  it("B: designs are generated and none fails; the Unknowns come from road and junction inputs, not the plot", () => {
    const r = generateConcepts(B, rules, undefined, BIG);
    expect(r.designs.length).toBeGreaterThan(0);
    for (const d of r.designs) {
      const ev = engine.evaluate(B, d, sel);
      if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
      expect(ev.results.filter((x) => x.status === "Fail").map((x) => x.ruleId)).toEqual([]);
      for (const x of ev.results.filter((y) => y.status === "Unknown")) expect(x.summary).not.toMatch(/collapse|shrinks to nothing/);
    }
  });

  it("C: a smaller low-rise fits, with one basement, physically validated parking and no failed rule", () => {
    const ev = engine.evaluate(C, design, sel);
    if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
    expect(ev.plotBounds!.contracted.edges.filter((e) => e.parts === 0).map((e) => e.edge)).toContain(7);
    const r = generateConcepts(C, rules, undefined, BIG);
    expect(r.designs.length).toBeGreaterThan(0);
    expect(r.stoppedEarly).toBe(false);
    for (const d of r.designs) {
      expect(d.basements).toHaveLength(1);
      expect(d.parking?.validation?.issues).toEqual([]);
      expect(countableStalls(d.parking)).toBeGreaterThan(0);
      const e2 = engine.evaluate(C, d, sel);
      if ("errors" in e2) throw new Error(JSON.stringify(e2.errors));
      expect(e2.results.filter((x) => x.status === "Fail").map((x) => x.ruleId)).toEqual([]);
    }
  });

  it("a road whose only frontage edge vanishes at a bound is Unknown for that road's checks there, with the reason", () => {
    const short: SiteInput = { ...B, roads: B.roads.map((rd, k) => (k === 0 ? { ...rd, plotEdgeIndices: [5] } : rd)) };
    const ev = engine.evaluate(short, design, sel);
    if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
    const r9 = ev.results.find((x) => x.ruleId === "R9")!;
    const gone = r9.cases.find((c) => c.inputCase === "plot:-");
    expect(gone?.status).toBe("Unknown");
    expect(gone?.reason).toMatch(/no counterpart/);
  });

  it("A has every edge at both bounds, and the contracted bound is smaller than the drawn plot", () => {
    const ev = engine.evaluate(A, design, sel);
    if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
    const pb = ev.plotBounds!;
    expect(pb.contracted.edges.every((e) => e.parts >= 1)).toBe(true);
    expect(pb.expanded.edges.every((e) => e.parts >= 1)).toBe(true);
    const nominal = ev.areas.find((a) => a.id === "plotArea" && a.inputCase === "nominal")!.value_m2!;
    expect(pb.contracted.area_m2!).toBeLessThan(nominal);
    expect(pb.expanded.area_m2!).toBeGreaterThan(nominal);
  });
});
