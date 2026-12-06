import { describe, expect, it } from "vitest";
import type { DesignInput, FloorPlate, ParkingLayout, Polygon, SiteInput } from "../../contracts/engine";
import { defaultSelection, engine } from "../index";
import siteJson from "../../../tests/fixtures/golden/rect-40x50/site.json";
import designJson from "../../../tests/fixtures/golden/rect-40x50/design-lowrise.json";

const site = siteJson as unknown as SiteInput;
const base = designJson as unknown as DesignInput;
const R = (x0: number, y0: number, x1: number, y1: number): Polygon => ({ outer: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
const plate = (level: number, polygon: Polygon): FloorPlate => ({
  id: `L${level}`, level, polygon, bottom: { value_m: level * 3.2, datum: "siteGrade" }, floorToFloor_m: 3.2, use: "residential",
});
function run(s: SiteInput, d: DesignInput) {
  const ev = engine.evaluate(s, d, defaultSelection());
  if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
  return ev;
}
const rule = (s: SiteInput, d: DesignInput, id: string) => run(s, d).results.find((r) => r.ruleId === id)!;
const statuses = (r: { cases: { status: string }[] }) => new Set(r.cases.map((c) => c.status));

/* ------------------------------------------------------------- R14 bays */
describe("R14 fire-appliance and ambulance bays (contract v2)", () => {
  // 10 storeys x 3.2 m = 32 m: high-rise. A 6 m fire road rings the building exactly.
  const tower: DesignInput = {
    ...base,
    plates: Array.from({ length: 10 }, (_, i) => plate(i, R(12, 16, 28, 34))),
    top: { value_m: 32, datum: "siteGrade" },
    fireRoute: [R(6, 10, 34, 16), R(6, 34, 34, 40), R(6, 16, 12, 34), R(28, 16, 34, 34)],
    basements: [],
  };
  const bays = (over: Partial<NonNullable<DesignInput["fireAccess"]>> = {}): DesignInput => ({
    ...tower,
    fireAccess: {
      applianceBays: [R(20, 2, 30, 5)],
      ambulanceBay: { polygon: R(2, 20, 4.4, 27), clearHeight_m: 3, walkToFireLift_m: 40 },
      ...over,
    },
  });

  it("no fireAccess -> Unknown even when the fire road complies", () => {
    const r = rule(site, tower, "R14");
    expect(r.status).toBe("Unknown");
    expect(r.summary).toMatch(/bays/);
  });

  it("compliant bays: every case passes; secondary sources cap the rule to Conditional, never Pass styling", () => {
    const r = rule(site, bays(), "R14");
    expect(statuses(r)).toEqual(new Set(["Pass"]));
    expect(r.status).toBe("Conditional");
    expect(r.caps.length).toBeGreaterThan(0);
  });

  it("a short ambulance bay fails", () => {
    const r = rule(site, bays({ ambulanceBay: { polygon: R(2, 20, 4.4, 26), clearHeight_m: 3, walkToFireLift_m: 40 } }), "R14");
    expect(r.status).toBe("Fail");
  });

  it("an appliance bay under the building does not count", () => {
    const r = rule(site, bays({ applianceBays: [R(14, 20, 24, 23)] }), "R14");
    expect(r.status).toBe("Fail");
  });

  it("an unknown walking distance to the fire lift -> Unknown", () => {
    const r = rule(site, bays({ ambulanceBay: { polygon: R(2, 20, 4.4, 27), clearHeight_m: 3, walkToFireLift_m: null } }), "R14");
    expect(r.status).toBe("Unknown");
  });
});

/* --------------------------------------------------------- R20 quantity */
const validated = (n: number): ParkingLayout => ({
  stalls: Array.from({ length: n }, (_, i) => ({ id: `s${i}`, levelRef: "B1", corners: [[0, 0], [2.4, 0], [2.4, 5], [0, 5]], kind: "standard", angle_deg: 90 })),
  aisles: [], ramps: [], obstacles: [],
  validation: {
    validator: "test", validatorVersion: "0", validatedAt: "2026-12-06T00:00:00Z", limitsRef: "test",
    checks: { stallsInsideLevels: true, stallsNonOverlapping: true, stallsClearOfColumnsCoresObstacles: true, stallDimensionsOk: true, aisleWidthsOk: true, everyStallReachesAisle: true, circulationConnectedToStreet: true, rampsOk: true, clearHeightOk: true },
    issues: [],
  },
});

describe("R20 parking quantity", () => {
  // Golden low-rise: BCA floor area 8,112 m2 -> large building, ceil(8112/120) = 68.
  const mixed: DesignInput = { ...base, units: { count: 112, minUnitArea_m2: 45, mix: [{ area_m2: 45, count: 100 }, { area_m2: 65, count: 12 }] } };

  it("no physical layout -> Unknown with the unverified label, never estimated from area", () => {
    const r = rule(site, { ...mixed, parking: null }, "R20");
    expect(r.status).toBe("Unknown");
    expect(r.summary).toContain("Unverified: layout not established");
  });

  it("a layout whose validation failed counts nothing", () => {
    const bad = validated(200);
    bad.validation!.checks.aisleWidthsOk = false;
    expect(rule(site, { ...mixed, parking: bad }, "R20").status).toBe("Unknown");
  });

  it("80 stalls: passes 'units >= 60 m2' (68 by area) but fails 'all units' (112) -> Conditional", () => {
    const r = rule(site, { ...mixed, parking: validated(80) }, "R20");
    expect(r.status).toBe("Conditional");
    expect(r.cases.find((c) => c.interpretationKey.includes("all-units"))!.status).toBe("Fail");
    expect(r.cases.find((c) => c.interpretationKey.includes("units-ge-60"))!.status).toBe("Pass");
  });

  it("60 stalls fail every reading", () => {
    expect(rule(site, { ...mixed, parking: validated(60) }, "R20").status).toBe("Fail");
  });

  it("without a unit mix every unit counts (stricter)", () => {
    const r = rule(site, { ...base, units: { count: 112, minUnitArea_m2: 45 }, parking: validated(80) }, "R20");
    expect(r.status).toBe("Fail");
  });
});

/* -------------------------------------------------------- R23 entrances */
describe("R23 vehicle entrances", () => {
  const ent = (x: number, y = 0) => ({ id: "E1", roadId: "r1", centre: [x, y] as [number, number], width_m: 6, twoWay: true });
  const tf = (pts: { at: [number, number]; tol: number; note?: string }[]): SiteInput["trafficFeatures"] => ({
    state: "present",
    junctionCurveStarts: pts.map((p, i) => ({ id: `J${i}`, at: p.at, tolerance: { kind: "absolute", value: p.tol, unit: "m", basis: "capture-method" }, provenance: { source: "osm", ...(p.note ? { note: p.note } : {}) } })),
    bridgeRampFeet: [],
    provenance: { source: "osm" },
  });
  const d = (x: number, y = 0): DesignInput => ({ ...base, vehicleEntrances: [ent(x, y)] });

  it("no traffic features or no entrances -> Unknown", () => {
    expect(rule(site, d(5), "R23").status).toBe("Unknown");
    expect(rule({ ...site, trafficFeatures: tf([]) }, base, "R23").status).toBe("Unknown");
  });

  it("clear of the junction at the tolerance bound -> all cases Pass; Gazette-confirmed sources and OSM points do not cap", () => {
    const r = rule({ ...site, trafficFeatures: tf([{ at: [30, -10], tol: 2 }]) }, d(5), "R23");
    expect(statuses(r)).toEqual(new Set(["Pass"]));
    expect(r.status).toBe(r.inputsDisclosed.some((i) => i.provenance.source === "assumed") ? "Conditional" : "Pass");
    expect(r.inputsDisclosed.map((i) => i.input)).toContain("site.trafficFeatures.J0");
  });

  it("too close to a public junction -> Fail", () => {
    expect(rule({ ...site, trafficFeatures: tf([{ at: [15, -5], tol: 2 }]) }, d(5), "R23").status).toBe("Fail");
  });

  it("too close only to a junction of unknown public status -> Conditional, never Fail", () => {
    const s = { ...site, trafficFeatures: tf([{ at: [15, -5], tol: 2, note: "PUBLIC STATUS UNKNOWN: lane mouth" }]) };
    expect(rule(s, d(5), "R23").status).toBe("Conditional");
  });

  it("inside the point tolerance -> Conditional", () => {
    // 21 m away, +/- 2 m: passes nominal, fails at the near bound.
    expect(rule({ ...site, trafficFeatures: tf([{ at: [26, 0], tol: 2 }]) }, d(5), "R23").status).toBe("Conditional");
  });

  it("an entrance not on the road's frontage fails", () => {
    expect(rule({ ...site, trafficFeatures: tf([]) }, d(5, 10), "R23").status).toBe("Fail");
  });
});

/* ----------------------------------------------------- R21 / R22 layout */
describe("R21 / R22 physical layout", () => {
  it("no layout or an unvalidated layout -> Unknown, labelled unverified", () => {
    for (const id of ["R21", "R22"]) {
      expect(rule(site, { ...base, parking: null }, id).summary).toContain("Unverified: layout not established");
      expect(rule(site, { ...base, parking: { ...validated(10), validation: null } }, id).status).toBe("Unknown");
    }
  });

  it("a validated layout passes every case but is capped (turning areas unchecked, sources secondary)", () => {
    const r = rule(site, { ...base, parking: validated(10) }, "R21");
    expect(statuses(r)).toEqual(new Set(["Pass"]));
    expect(r.status).toBe("Conditional");
  });

  it("a failed aisle check fails R21; a failed ramp check fails R22", () => {
    const a = validated(10);
    a.validation!.checks.aisleWidthsOk = false;
    expect(rule(site, { ...base, parking: a }, "R21").status).toBe("Fail");
    const b = validated(10);
    b.validation!.checks.rampsOk = false;
    expect(rule(site, { ...base, parking: b }, "R22").status).toBe("Fail");
  });

  it("a ground ramp starting within 6 m of the vehicle entrance fails R22", () => {
    const pk = validated(10);
    pk.ramps = [{ id: "RP1", fromLevelRef: "street", toLevelRef: "B1", polygon: R(2, 3, 8, 20), length_m: 17, rise_m: 2.5, width_m: 6 }];
    const ent = [{ id: "E1", roadId: "r1", centre: [5, 0] as [number, number], width_m: 6, twoWay: true }];
    expect(rule(site, { ...base, parking: pk, vehicleEntrances: ent }, "R22").status).toBe("Fail");
    pk.ramps[0]!.polygon = R(2, 7, 8, 24);
    expect(rule(site, { ...base, parking: pk, vehicleEntrances: ent }, "R22").status).toBe("Conditional");
  });

  it("a two-way entrance narrower than 6 m fails R21", () => {
    const ent = [{ id: "E1", roadId: "r1", centre: [5, 0] as [number, number], width_m: 5, twoWay: true }];
    expect(rule(site, { ...base, parking: validated(10), vehicleEntrances: ent }, "R21").status).toBe("Fail");
  });
});

/* ------------------------------------------- R7 fire road vs planting */
describe("R7 fire road is not planting unless I-permeable-fire-road = yes", () => {
  const withRoute: DesignInput = { ...base, permeableGround: [R(0, 0, 40, 50)], fireRoute: [R(0, 0, 40, 6)] };
  const area = (sel: Record<string, string[]>) => {
    const ev = engine.evaluate(site, withRoute, { ...defaultSelection(), ...sel });
    if ("errors" in ev) throw new Error("rejected");
    return ev.areas.find((a) => a.id === "permeableArea" && a.inputCase === "nominal")!.value_m2!;
  };
  it("subtracts the fire route by default and counts it only when the user says yes", () => {
    expect(area({})).toBeLessThan(area({ "I-permeable-fire-road": ["yes"] }));
    expect(area({ "I-permeable-fire-road": ["yes"] }) - area({})).toBeCloseTo(240, 0);
  });
});

/* ------------------------------------------------------------- R15 */
describe("R15 plan road-width conditions", () => {
  it("cl. 17 has no road-width condition, but the plan's general provisions are unread: Conditional, never Pass", () => {
    const r = rule(site, base, "R15");
    expect(statuses(r)).toEqual(new Set(["Pass"]));
    expect(r.status).toBe("Conditional");
    expect(r.caps.length).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------ v3 fields */
describe("contract v3: areas[], pedestrian entrances, fire-brigade inlet", () => {
  const present = (areas: { id: string; name: string; maxHeight?: { value_m: number; datum: "siteGrade" | "MSL" }; restrictsUse?: string }[]): SiteInput => ({
    ...site,
    overlays: { ...site.overlays, specialControlArea: { state: "present", value: { name: areas.map((a) => a.name).join(" ; "), areas }, provenance: { source: "user-entered" } } as SiteInput["overlays"]["specialControlArea"] },
  });
  it("R19 reads each area: unencoded restrictions -> Unknown naming the ids; a siteGrade height limit is checked -> Fail", () => {
    const u = rule(present([{ id: "BMA-7.1", name: "a" }, { id: "BMA-7.2", name: "b" }]), base, "R19");
    expect(u.status).toBe("Unknown");
    expect(u.summary).toContain("BMA-7.1, BMA-7.2");
    const f = rule(present([{ id: "BMA-7.1", name: "a", maxHeight: { value_m: 10, datum: "siteGrade" } }]), { ...base, top: { value_m: 22, datum: "siteGrade" } }, "R19");
    expect(f.status).toBe("Fail");
    const pass = rule(present([{ id: "BMA-7.1", name: "retail area", restrictsUse: "retail" }, { id: "BMA-7.2", name: "signs area", restrictsUse: "signs" }]), base, "R19");
    expect(statuses(pass)).toEqual(new Set(["Pass"]));
    expect(pass.cases[0]?.reason).toContain("none restricts");
    expect(pass.status).toBe("Pass"); // the encoded BMA restrictions are confirmed and do not restrict a condominium
    const victory = rule(present([{ id: "victory-monument-mr-2563", name: "Victory Monument control area" }]), base, "R19");
    expect(victory.status).toBe("Conditional");
    expect(victory.cases[0]?.reason).toContain("cream-toned");
    const phahon = rule(present([{ id: "phahonyothin-mr3-2498-mr4-2503", name: "Phahonyothin corridor" }]), base, "R19");
    expect(phahon.status).toBe("Unknown");
    expect(phahon.cases[0]?.reason).toContain("never Fail");
    const retail = rule({ ...present([{ id: "BMA-7.1", name: "retail area", restrictsUse: "retail" }]), buildingType: "retail" }, base, "R19");
    expect(retail.status).toBe("Unknown");
    const mixed = rule(present([{ id: "BMA-7.1", name: "retail area", restrictsUse: "retail" }]), { ...base, plates: [{ ...base.plates[0]!, use: "retail" }] }, "R19");
    expect(statuses(mixed)).toEqual(new Set(["Pass"])); // incidental retail space does not reclassify a condominium
  });

  const pk = validated(10);
  pk.ramps = [{ id: "RP1", fromLevelRef: "street", toLevelRef: "B1", polygon: R(2, 7, 8, 24), length_m: 17, rise_m: 2.5, width_m: 6 }];
  const ent = [{ id: "E1", roadId: "r1", centre: [5, 0] as [number, number], width_m: 6, twoWay: true }];
  it("R22 checks pedestrian entrances when given, and drops the 'not modelled' cap", () => {
    const near = rule(site, { ...base, parking: pk, vehicleEntrances: ent, pedestrianEntrances: [{ id: "PE1", centre: [5, 10] }] }, "R22");
    expect(near.status).toBe("Fail");
    const far = rule(site, { ...base, parking: pk, vehicleEntrances: ent, pedestrianEntrances: [{ id: "PE1", centre: [30, 40] }] }, "R22");
    expect(far.caps.join(" ")).not.toContain("pedestrian");
  });

  it("R14 discloses a declared inlet and the bay distance but stays Conditional", () => {
    const tower: DesignInput = {
      ...base, plates: Array.from({ length: 10 }, (_, i) => plate(i, R(12, 16, 28, 34))), top: { value_m: 32, datum: "siteGrade" }, basements: [],
      fireRoute: [R(6, 10, 34, 16), R(6, 34, 34, 40), R(6, 16, 12, 34), R(28, 16, 34, 34)],
      fireAccess: { applianceBays: [R(20, 2, 30, 5)], ambulanceBay: { polygon: R(2, 20, 4.4, 27), clearHeight_m: 3, walkToFireLift_m: 40 }, fireBrigadeInlet: [25, 10] },
    };
    const r = rule(site, tower, "R14");
    expect(r.status).toBe("Conditional");
    expect(r.cases.some((c) => c.reason.includes("Declared fire-brigade inlet"))).toBe(true);
    expect(r.caps.join(" ")).toContain("states no distance");
  });
});
