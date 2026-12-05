import { describe, expect, it } from "vitest";
import type { DesignInput, FloorPlate, Polygon, SiteInput } from "../../contracts/engine";
import { defaultSelection, engine } from "../index";
import siteJson from "../../../tests/fixtures/golden/rect-40x50/site.json";
import designJson from "../../../tests/fixtures/golden/rect-40x50/design-lowrise.json";

const site = siteJson as unknown as SiteInput;
const base = designJson as unknown as DesignInput;
const R = (x0: number, y0: number, x1: number, y1: number): Polygon => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
const plate = (id: string, level: number, polygon: Polygon): FloorPlate => ({
  id, level, polygon, bottom: { value_m: level * 3.2, datum: "siteGrade" }, floorToFloor_m: 3.2, use: "residential",
});

function run(s: SiteInput, d: DesignInput) {
  const ev = engine.evaluate(s, d, defaultSelection());
  if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
  return ev;
}
const rule = (ev: ReturnType<typeof run>, id: string) => ev.results.find((r) => r.ruleId === id)!;

describe("R4 FAR at tolerance bounds", () => {
  it("passes nominal but fails the contracted plot -> Conditional, governed by plot:-", () => {
    // 15 x 1040 m2 = 15,600 m2: 7.80 at 2,000 m2, 8.163 at 1,911 m2.
    const d: DesignInput = { ...base, plates: Array.from({ length: 15 }, (_, i) => plate(`L${i}`, i, R(4, 8, 36, 40.5))) };
    const r4 = rule(run(site, d), "R4");
    expect(r4.status).toBe("Conditional");
    expect(r4.governing?.inputCase).toBe("plot:-");
    expect(r4.status).not.toBe("Pass");
  });

  it("fails in every case -> Fail", () => {
    const d: DesignInput = { ...base, plates: Array.from({ length: 20 }, (_, i) => plate(`L${i}`, i, R(4, 8, 36, 44))) };
    expect(rule(run(site, d), "R4").status).toBe("Fail");
  });
});

describe("open space with a courtyard", () => {
  it("counts the courtyard as uncovered open space (ring with a hole)", () => {
    const ring = [R(4, 8, 36, 14), R(4, 38, 36, 44), R(4, 14, 10, 38), R(30, 14, 36, 38)];
    const d: DesignInput = { ...base, plates: ring.map((p, i) => plate(`C${i}`, 0, p)) };
    const ev = run(site, d);
    const at = (id: string) => ev.areas.find((a) => a.id === id && a.inputCase === "nominal")!.value_m2;
    expect(at("footprint")).toBeCloseTo(1152 - 480, 6);
    expect(at("planOpenSpace")).toBeCloseTo(2000 - 672, 6);
  });
});

describe("missing inputs and invalid geometry", () => {
  it("R7 is Unknown when permeable ground is not modelled", () => {
    const r7 = rule(run(site, { ...base, permeableGround: null }), "R7");
    expect(r7.status).toBe("Unknown");
    expect(r7.missingInputs).toContain("design.permeableGround");
  });

  it("a self-intersecting plot is rejected with located errors, not repaired", () => {
    const bowtie: SiteInput = { ...site, plot: { outer: [[0, 0], [40, 50], [40, 0], [0, 50]] } };
    const ev = engine.evaluate(bowtie, base, defaultSelection());
    expect("errors" in ev).toBe(true);
    if ("errors" in ev) expect(ev.errors.map((e) => e.kind)).toContain("self-intersection");
  });

  it("plate heights on a non-siteGrade datum make R12 Unknown (no datum conversion)", () => {
    const d: DesignInput = { ...base, plates: base.plates.map((p) => ({ ...p, bottom: { ...p.bottom, datum: "roadCrown" as const, roadId: "r1" } })) };
    expect(rule(run(site, d), "R12").status).toBe("Unknown");
  });
});

describe("envelope spec", () => {
  it("golden site: 6 m on every edge at every plot bound, 2:1 plane on r1, fire ring without basement", () => {
    const env = engine.envelope(site, defaultSelection());
    if ("errors" in env) throw new Error("rejected");
    expect(env.edgeSetbacks).toHaveLength(4 * 3);
    expect(env.edgeSetbacks.every((e) => e.distance_m === 6 && e.ruleId === "R10")).toBe(true);
    expect(env.roadHeightPlanes).toEqual([{ roadId: "r1", ratio: 2, datum: "roadCrown", ruleId: "R11" }]);
    expect(env.fireRing).toEqual({ width_m: 6, basementBelowAllowed: false, ruleId: "R14" });
    expect(env.status).toBe("Conditional"); // BCA sources secondary
  });

  it("unknown overlay or uncertain abutment makes the envelope Unknown", () => {
    const s1: SiteInput = { ...site, overlays: { ...site.overlays, aviationHeightLimit: { state: "unknown", provenance: { source: "assumed" } } } };
    const e1 = engine.envelope(s1, defaultSelection());
    expect("errors" in e1 ? null : e1.status).toBe("Unknown");
    const s2: SiteInput = { ...site, roads: site.roads.map((r) => ({ ...r, edgeProvenance: { ...r.edgeProvenance, note: "ABUTMENT UNCERTAIN: 6 m gap to kerb" } })) };
    const e2 = engine.envelope(s2, defaultSelection());
    expect("errors" in e2 ? null : e2.status).toBe("Unknown");
  });
});
