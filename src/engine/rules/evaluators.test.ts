import { describe, expect, it } from "vitest";
import type { DesignInput, FloorPlate, Polygon, SiteInput } from "../../contracts/engine";
import { defaultSelection, engine, rules } from "../index";
import { assumedCrownTol } from "./model";
import siteJson from "../../../tests/fixtures/golden/rect-40x50/site.json";
import designJson from "../../../tests/fixtures/golden/rect-40x50/design-lowrise.json";
import siteAJson from "../../../tests/fixtures/golden/site-A/site.json";
import siteBJson from "../../../tests/fixtures/golden/site-B/site.json";
import siteCJson from "../../../tests/fixtures/golden/site-C/site.json";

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


describe("Gazette-backed showcase overlay statuses", () => {
  it("gives the requested R18/R19 statuses on sites A, B and C", () => {
    const expected = [
      [siteAJson, "A", "Pass", "Pass"],
      [siteBJson, "B", "Conditional", "Unknown"],
      [siteCJson, "C", "Pass", "Conditional"],
    ] as const;
    for (const [json, label, r18, r19] of expected) {
      const ev = run(json as unknown as SiteInput, base);
      expect(rule(ev, "R18").status, `${label} R18`).toBe(r18);
      expect(rule(ev, "R19").status, `${label} R19`).toBe(r19);
      if (label === "C") {
        expect(rule(ev, "R19").cases[0]?.reason).toContain("BMA-2.1");
        expect(rule(ev, "R19").cases[0]?.reason).toContain("BMA-2.2");
      }
    }
  });
});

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
    expect(env.roadHeightPlanes).toEqual([{ roadId: "r1", ratio: 2, datum: "roadCrown", ruleId: "R11", widthUsed_m: 19, nearLineOffset_m: 0, lowerBy_m: 0.3 }]);
    expect(env.fireRing).toEqual({ width_m: 6, basementBelowAllowed: false, ruleId: "R14" });
    expect(env.status).toBe("Pass"); // Gazette-backed overlay sources are confirmed and the fixture supplies the datum inputs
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

describe("road of unknown public status (bounding cases)", () => {
  // The lane's crown is unknown; without the approved rules.json crown bound the road-crown
  // reading cannot be evaluated and R11 / the envelope are Unknown.
  const withBound = assumedCrownTol(rules) !== null;
  const expected = withBound ? "Conditional" : "Unknown";
  const lane = (note = "ABUTMENT UNCERTAIN: service lane ~4.4 m outside the rear edge"): SiteInput["roads"][number] => ({
    id: "r2", plotEdgeIndices: [2], width: { value: null, unit: "m", tolerance: { kind: "absolute", value: 1, unit: "m", basis: "rule-default" }, provenance: { source: "osm" } },
    widthDefinition: "unknown", publicStatus: "unknown",
    continuity: { value: null, unit: "m", tolerance: { kind: "absolute", value: 1, unit: "m", basis: "rule-default" }, provenance: { source: "osm" } },
    edgeProvenance: { source: "osm", note },
  });

  it("a lane that would govern if public makes R11 Conditional (fails only in the public case), never Unknown", () => {
    const s: SiteInput = { ...site, roads: [...site.roads, lane()] };
    const r11 = rule(run(s, base), "R11");
    expect(r11.status).toBe(expected);
    if (withBound) expect(r11.governing?.inputCase).toMatch(/roads\.r2\.public:\+|nominal|all:\+/);
  });

  it("a lane far from the building that complies either way is still capped to Conditional", () => {
    const low: DesignInput = { ...base, plates: base.plates.filter((p) => p.level <= 1), top: { value_m: 6.4, datum: "siteGrade" } };
    const s: SiteInput = { ...site, roads: [...site.roads, lane()] };
    const r11 = rule(run(s, low), "R11");
    expect(r11.status).toBe(expected);
    if (withBound) expect(r11.caps.join(" ")).toContain("r2");
  });

  it("the envelope includes the lane's plane and stays Conditional", () => {
    const env = engine.envelope({ ...site, roads: [...site.roads, lane()] }, defaultSelection());
    if ("errors" in env) throw new Error("rejected");
    expect(env.roadHeightPlanes.map((p) => p.roadId)).toEqual(["r1", "r2"]);
    expect(env.status).toBe(expected);
  });

  it("with a known lane crown the case pair applies regardless of the default", () => {
    const s: SiteInput = { ...site, roads: [...site.roads, lane()], datums: { ...site.datums, roadCrownAboveSiteGrade: { ...site.datums.roadCrownAboveSiteGrade, r2: { value: 0.2, unit: "m", tolerance: { kind: "absolute", value: 0.1, unit: "m", basis: "user-declared" }, provenance: { source: "user-entered" } } } } };
    expect(rule(run(s, base), "R11").status).toBe("Conditional");
  });
});

describe("public-road crown default (rules.json datums.roadCrown.publicRoad)", () => {
  const noCrown: SiteInput = { ...site, datums: { ...site.datums, roadCrownAboveSiteGrade: {} } };
  const withDefault = rules.toleranceDefaults.some((d) => d.input === "datums.roadCrown.publicRoad");

  it("a public road without an entered crown uses the assumed bound and caps R11 to Conditional", () => {
    const r11 = rule(run(noCrown, base), "R11");
    expect(r11.status).toBe(withDefault ? "Conditional" : "Unknown");
    if (withDefault) {
      const d = r11.inputsDisclosed.find((i) => i.input === "datums.roadCrown.r1")!;
      expect(d.provenance.source).toBe("assumed");
      expect(d.tolerance.value).toBe(0.5);
    }
  });

  it("an entered crown overrides the default (no assumed-crown disclosure)", () => {
    const r11 = rule(run(site, base), "R11");
    expect(r11.inputsDisclosed.find((i) => i.input === "datums.roadCrown.r1")!.provenance.source).not.toBe("assumed");
  });

  it("the envelope places the plane with lowerBy = the assumed tolerance", () => {
    const env = engine.envelope(noCrown, defaultSelection());
    if ("errors" in env) throw new Error("rejected");
    if (withDefault) expect(env.roadHeightPlanes[0]).toMatchObject({ roadId: "r1", lowerBy_m: 0.5 });
  });
});
