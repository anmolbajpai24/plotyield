import { describe, expect, it } from "vitest";
import type { SiteInput } from "../../contracts/engine";
import { countableStalls, defaultSelection, engine, rules } from "../index";
import { generatePodiumTower } from "./podium";
import siteJson from "../../../tests/fixtures/golden/site-A/site.json";

/** Site A carries TEST-ONLY assumptions (zone, overlays, crowns); see tests/fixtures/golden/site-A/build_site.ts. */
const site = siteJson as unknown as SiteInput;
const built = generatePodiumTower(site, rules);

describe("concept C: podium tower on site A", () => {
  it("is generated, and its parking layout validated across every podium floor", () => {
    expect(built).not.toBeNull();
    const d = built!.design;
    expect(built!.issues).toEqual([]);
    expect(countableStalls(d.parking)).toBe(built!.stalls);
    expect(d.parking!.stalls.every((s) => s.levelRef.startsWith("P"))).toBe(true);
    expect(d.basements).toEqual([]);
    expect(d.top.value_m).toBeGreaterThan(23); // high-rise
    expect(built!.stalls).toBeGreaterThanOrEqual(built!.requiredStrict);
  }, 120000);

  it("evaluates with no Fail; R13 and R20 Pass; R14 stays Conditional for the unchecked inlet", () => {
    const ev = engine.evaluate(site, built!.design, defaultSelection());
    if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
    const st = (id: string) => ev.results.find((r) => r.ruleId === id)!.status;
    expect(ev.results.filter((r) => r.status === "Fail").map((r) => r.ruleId)).toEqual([]);
    for (const id of ["R4", "R7", "R9", "R10", "R13", "R16", "R17", "R20", "R23", "R25"]) expect(`${id}:${st(id)}`).toBe(`${id}:Pass`);
    expect(st("R14")).toBe("Conditional");
    for (const id of ["R2", "R11", "R21", "R24"]) expect(st(id)).toBe("Conditional");
    expect(st("R18")).toBe("Pass");
    expect(st("R19")).toBe("Pass");
    expect(st("R22")).toBe("Pass");
  }, 120000);

  it("declares its inlet, a lobby entrance and its structural conditions (v3 fields)", () => {
    const d = built!.design;
    expect(d.fireAccess?.fireBrigadeInlet).toHaveLength(2);
    expect(d.pedestrianEntrances).toHaveLength(1);
    expect((d.conditions ?? []).map((c) => c.id)).toContain("ambulance-walk-estimate");
    const ev = engine.evaluate(site, d, defaultSelection());
    if ("errors" in ev) throw new Error("rejected");
    expect(ev.results.find((r) => r.ruleId === "R22")!.caps.join(" ")).not.toContain("pedestrian");
  }, 120000);

  it("has a whole fire road round the podium and no basement under it", () => {
    expect(built!.design.fireRoute!.length).toBeGreaterThan(0);
    expect(built!.design.fireAccess?.applianceBays.length).toBe(1);
  }, 120000);
});
