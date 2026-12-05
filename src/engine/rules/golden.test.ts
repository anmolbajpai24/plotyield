import { describe, expect, it } from "vitest";
import type { DesignInput, Polygon, SiteInput, Status } from "../../contracts/engine";
import { NOT_EVALUATED_FOR_TYPE_LABEL } from "../../contracts/engine";
import { countableStalls, defaultSelection, engine, rules } from "../index";
import siteJson from "../../../tests/fixtures/golden/rect-40x50/site.json";
import designJson from "../../../tests/fixtures/golden/rect-40x50/design-lowrise.json";
import expectedJson from "../../../tests/fixtures/golden/rect-40x50/expected-lowrise.json";

const site = siteJson as unknown as SiteInput;
const design = designJson as unknown as DesignInput;
const expected = expectedJson as unknown as {
  overall: Status;
  areasByPlotCase: Record<string, Record<string, number | null>>;
  rules: Record<string, { status: Status; why: string }>;
  otherBuildingType: { buildingType: SiteInput["buildingType"]; sameAsCondo: string[] };
};

const area = (p: Polygon) => {
  let s = 0;
  const v = p.outer;
  for (let i = 0; i < v.length; i++) {
    const [x0, y0] = v[i]!;
    const [x1, y1] = v[(i + 1) % v.length]!;
    s += x0 * y1 - x1 * y0;
  }
  return Math.abs(s) / 2;
};

describe("golden 40x50 rectangle: fixture hand calculations", () => {
  it("plot and design areas agree with expected nominal ledger", () => {
    const nominal = expected.areasByPlotCase.nominal!;
    expect(area(site.plot)).toBe(nominal.plotArea);
    const gfa = design.plates.reduce((s, p) => s + area(p.polygon), 0);
    expect(gfa).toBe(nominal.planGFA);
    expect(area(design.plates[0]!.polygon)).toBe(nominal.footprint);
    const perm = (design.permeableGround ?? []).reduce((s, p) => s + area(p), 0);
    expect(perm).toBe(nominal.permeableArea);
    expect(nominal.plotArea! - nominal.footprint!).toBe(nominal.planOpenSpace);
  });

  it("bound cases are the 0.5 m mitre offsets of the rectangle", () => {
    expect(expected.areasByPlotCase["plot:-"]!.plotArea).toBe(39 * 49);
    expect(expected.areasByPlotCase["plot:+"]!.plotArea).toBe(41 * 51);
  });

  it("expects a status for every rule R1-R26, and overall is the worst", () => {
    const ids = rules.rules.map((r) => r.id);
    expect(Object.keys(expected.rules).sort()).toEqual([...ids].sort());
    expect(expected.overall).toBe("Unknown");
  });

  it("parking: no layout means no countable stalls", () => {
    expect(design.parking).toBeNull();
    expect(countableStalls(design.parking)).toBeNull();
    expect(expected.rules.R20!.status).toBe("Unknown");
  });
});

describe("golden 40x50 rectangle: engine", () => {
  const ev = engine.evaluate(site, design, defaultSelection());
  if ("errors" in ev) throw new Error("golden site rejected");

  it("returns all 26 rules; implemented rules match the expected status", () => {
    expect(ev.results).toHaveLength(26);
    for (const r of ev.results) {
      const def = rules.rules.find((d) => d.id === r.ruleId)!;
      if (def.impl === "skeleton") expect(r.status).toBe("Unknown");
      else expect(r.status, `${r.ruleId}: ${expected.rules[r.ruleId]!.why}`).toBe(expected.rules[r.ruleId]!.status);
    }
    expect(ev.buildingType).toEqual({ type: "condominium", evaluated: true });
  });

  it("switching building type marks non-reviewed rules 'Not evaluated for this type', never Pass", () => {
    const t = expected.otherBuildingType.buildingType;
    const other = engine.evaluate({ ...site, buildingType: t }, design, defaultSelection());
    if ("errors" in other) throw new Error("golden site rejected");
    expect(other.buildingType).toEqual({ type: t, evaluated: false });
    for (const r of other.results) {
      if (expected.otherBuildingType.sameAsCondo.includes(r.ruleId)) {
        expect(r.displayLabel).toBeUndefined();
      } else {
        expect(r.status).toBe("Unknown");
        expect(r.displayLabel).toBe(NOT_EVALUATED_FOR_TYPE_LABEL);
      }
    }
    expect(other.overall).not.toBe("Pass");
  });
});
