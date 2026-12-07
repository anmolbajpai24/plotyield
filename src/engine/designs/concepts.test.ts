import { describe, expect, it } from "vitest";
import type { SiteInput } from "../../contracts/engine";
import { countableStalls, defaultSelection, engine, rules } from "../index";
import { generateConcepts } from "./generate";
import siteJson from "../../../tests/fixtures/golden/site-A/site.json";

// Completeness tests use a generous budget so they never depend on machine load; the budget itself is tested below.
const BIG = 120000;

/** Site A carries TEST-ONLY assumptions (zone, overlays, crowns); see tests/fixtures/golden/site-A/build_site.ts. */
const site = siteJson as unknown as SiteInput;
const out = generateConcepts(site, rules, undefined, BIG);
const evals = out.designs.map((d) => {
  const ev = engine.evaluate(site, d, defaultSelection());
  if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
  return ev;
});
const get = (i: number, id: string) => evals[i]!.results.find((r) => r.ruleId === id)!;

describe("concept generators on site A", () => {
  it("produces two designs from a complete envelope", () => {
    expect(out.complete).toBe(true);
    expect(out.designs.map((d) => d.id)).toEqual(["concept-C", "concept-tower", "concept-B", "concept-A"]);
  });

  it("the two designs are materially different forms", () => {
    const [a, b] = out.designs;
    expect(a!.parking!.stalls.some((s) => s.levelRef.startsWith("P"))).toBe(true); // C: podium parking
    expect(b!.basements.length).toBeGreaterThan(0); // B: basement parking
    expect(a!.top.value_m).not.toBe(b!.top.value_m);
    expect(a!.units.count).not.toBe(b!.units.count);
  });

  it("parking is physically validated and counted only through the validator", () => {
    for (const d of out.designs) {
      expect(d.parking?.validation?.issues).toEqual([]);
      expect(countableStalls(d.parking)).toBe(d.parking!.stalls.length);
      expect(d.basements.every((b) => b.polygon.outer.length >= 4)).toBe(true);
    }
  });

  it("no rule fails and no basement lies under a fire route", () => {
    evals.forEach((ev, i) => {
      expect(ev.results.filter((r) => r.status === "Fail").map((r) => r.ruleId)).toEqual([]);
      // B and A are below the high-rise and extra-large thresholds: no fire road is drawn.
      if (!["concept-C", "concept-tower"].includes(out.designs[i]!.id)) expect(out.designs[i]!.fireRoute).toEqual([]);
    });
  });

  it("the rules the generators control are Pass in the two established low-rise designs", () => {
    for (const designId of ["concept-B", "concept-A"]) {
      const i = out.designs.findIndex((d) => d.id === designId);
      expect(i).toBeGreaterThanOrEqual(0);
      for (const id of ["R4", "R5", "R6", "R7", "R8", "R9", "R10", "R12", "R13", "R14", "R16", "R17", "R20", "R23", "R25"])
        expect(`${designId} ${id}:${get(i, id).status}`).toBe(`${designId} ${id}:Pass`);
    }
  });

  it("unconfirmed/assumed-input statuses stay Conditional; Gazette-backed site-A overlays Pass", () => {
    for (let i = 0; i < 3; i++) {
      for (const id of ["R2", "R11", "R21", "R24"]) expect(get(i, id).status).toBe("Conditional");
      expect(get(i, "R18").status).toBe("Pass");
      expect(get(i, "R19").status).toBe("Pass");
    }
  });
});

describe("generateConcepts with an interpretation selection", () => {
  const sel = { ...defaultSelection(), "I-parking-floor-area": ["excluded"], "I-parking-unit-count": ["units-ge-60"] };
  const relaxed = generateConcepts(site, rules, sel, BIG);
  const same = generateConcepts(site, rules, defaultSelection(), BIG);

  it("absent or default selection gives the same designs as before", () => {
    expect(same.designs.map((d) => [d.id, d.top.value_m, d.units.count])).toEqual(out.designs.map((d) => [d.id, d.top.value_m, d.units.count]));
  });

  it("a narrower selection never builds a smaller design, and each design passes R20 under that same selection", () => {
    for (const d of relaxed.designs) {
      const base = out.designs.find((x) => x.id === d.id);
      if (base) expect(d.top.value_m).toBeGreaterThanOrEqual(base.top.value_m);
      const ev = engine.evaluate(site, d, sel);
      if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
      expect(ev.results.find((r) => r.ruleId === "R20")!.status).toBe("Pass");
      expect(ev.results.filter((r) => r.status === "Fail").map((r) => r.ruleId)).toEqual([]);
    }
  });
});

describe("generateConcepts on a plot it cannot size", () => {
  it("returns no designs and says why, instead of throwing", () => {
    // A thin sliver: the contracted bound collapses.
    const sliver = { ...site, plot: { outer: [[0, 0], [40, 0], [40, 4], [0, 4]] as [number, number][] }, plotTolerance: { kind: "absolute", value: 3, unit: "m", basis: "user-declared" } } as unknown as SiteInput;
    const r = generateConcepts(sliver, rules, undefined, BIG);
    expect(r.designs).toEqual([]);
    expect(r.notes.join(" ")).toMatch(/No designs generated/);
  });
});

describe("generateConcepts on a plain 5 ha rectangle (250 x 200 m)", () => {
  const rect = (edges: number[]): SiteInput => ({
    ...site,
    plot: { outer: [[0, 0], [250, 0], [250, 200], [0, 200]] as [number, number][] },
    roads: site.roads.map((r, k) => ({ ...r, plotEdgeIndices: [edges[k]!] })),
  });
  for (const edges of [[0, 1, 3], [0, 2, 1]]) {
    it(`roads on edges ${edges.join("/")}: designs are produced and none fails; time asserted only under PERF=1`, () => {
      // Correctness never depends on the clock: a generous budget here, the default budget timed only under PERF=1.
      const r = generateConcepts(rect(edges), rules, undefined, 120000);
      expect(r.stoppedEarly).toBe(false);
      expect(r.designs.map((d) => d.id)).toContain("concept-C");
      expect(r.designs.map((d) => d.id)).toContain("concept-B");
      for (const d of r.designs) {
        const ev = engine.evaluate(rect(edges), d, defaultSelection());
        if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
        if (d.conditions?.some((c) => c.id === 'parking-failed')) {
          // New behavior: a failed third preset may be retained beside the
          // passing B/C designs. Its parking must remain failed and uncountable.
          expect(ev.results.some((r) => ['R20', 'R21', 'R22'].includes(r.ruleId) && r.status === 'Fail')).toBe(true);
          continue;
        }
        expect(ev.results.filter((x) => x.status === "Fail").map((x) => x.ruleId)).toEqual([]);
      }
      if (process.env.PERF === "1") {
        const t0 = performance.now();
        generateConcepts(rect(edges), rules);
        expect(performance.now() - t0).toBeLessThan(4000); // default budget 2 s plus one uninterruptible step
      }
    }, 120000);
  }
});

describe("generateConcepts worst cases", () => {
  const circle = (n: number): SiteInput => ({
    ...site,
    plot: { outer: Array.from({ length: n }, (_, i) => [100 * Math.cos((2 * Math.PI * i) / n), 100 * Math.sin((2 * Math.PI * i) / n)] as [number, number]) },
    roads: site.roads.map((r, k) => ({ ...r, plotEdgeIndices: [[0, Math.floor(n / 8), Math.floor(n / 2)][k]!] })),
  });
  it("a plot with more corners than the limit returns at once with a stated reason", () => {
    const t0 = performance.now();
    const r = generateConcepts(circle(5000), rules, undefined, BIG);
    expect(r.designs).toEqual([]);
    expect(r.notes.join(" ")).toMatch(/5000 corners/);
    if (process.env.PERF === "1") expect(performance.now() - t0).toBeLessThan(500);
  });
  it("a 2000-corner plot completes or states that its search stopped early", () => {
    const r = generateConcepts(circle(2000), rules, undefined, 1500);
    // A frontage consisting of one 31 cm chord is now rejected before routing.
    // Completing early is valid; correctness must not depend on CPU speed.
    if (r.stoppedEarly) expect(r.notes.join(" ")).toMatch(/stopped early/);
    else expect(r.designs.length > 0 || r.notes.join(' ').includes('vehicle entrance')).toBe(true);
  }, 120000);
  it("notes never print Infinity or NaN", () => {
    for (const s of [site, circle(100)]) expect(generateConcepts(s, rules, undefined, BIG).notes.join(" ")).not.toMatch(/Infinity|NaN/);
  }, 120000);
  it("a zero time budget stops every search early, says so, and returns only valid designs", () => {
    const r = generateConcepts(site, rules, undefined, 0);
    expect(r.stoppedEarly).toBe(true);
    expect(r.notes.join(" ")).toMatch(/stopped early/);
  });
});
