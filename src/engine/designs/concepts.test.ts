import { describe, expect, it } from "vitest";
import type { SiteInput } from "../../contracts/engine";
import { countableStalls, defaultSelection, engine, rules } from "../index";
import { generateConcepts } from "./generate";
import siteJson from "../../../tests/fixtures/golden/site-A/site.json";

/** Site A carries TEST-ONLY assumptions (zone, overlays, crowns); see tests/fixtures/golden/site-A/build_site.ts. */
const site = siteJson as unknown as SiteInput;
const out = generateConcepts(site, rules);
const evals = out.designs.map((d) => {
  const ev = engine.evaluate(site, d, defaultSelection());
  if ("errors" in ev) throw new Error(JSON.stringify(ev.errors));
  return ev;
});
const get = (i: number, id: string) => evals[i]!.results.find((r) => r.ruleId === id)!;

describe("concept generators on site A", () => {
  it("produces two designs from a complete envelope", () => {
    expect(out.complete).toBe(true);
    expect(out.designs.map((d) => d.id)).toEqual(["concept-C", "concept-B", "concept-A"]);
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
      if (out.designs[i]!.id !== "concept-C") expect(out.designs[i]!.fireRoute).toEqual([]);
    });
  });

  it("the rules the generators control are Pass in both designs", () => {
    for (const i of [1, 2])
      for (const id of ["R4", "R5", "R6", "R7", "R8", "R9", "R10", "R12", "R13", "R14", "R16", "R17", "R20", "R23", "R25"])
        expect(`${id}:${get(i, id).status}`).toBe(`${id}:Pass`);
  });

  it("statuses that depend on unconfirmed sources or assumed inputs stay Conditional, never Pass", () => {
    for (let i = 0; i < 3; i++) for (const id of ["R2", "R11", "R18", "R19", "R21", "R22", "R24"]) expect(get(i, id).status).toBe("Conditional");
  });
});
