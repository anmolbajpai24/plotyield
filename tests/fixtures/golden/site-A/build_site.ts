/**
 * Builds tests/fixtures/golden/site-A/site.json from public/data/candidates.json (owner: rules).
 * Run: npx vite-node tests/fixtures/golden/site-A/build_site.ts
 *
 * Plot, roads and traffic features come from map's candidate data through the same conversions
 * the app uses. Zone, overlays and road crowns are NOT in candidates.json: this TEST fixture
 * fills them as explicitly ASSUMED values (source "assumed", note "test fixture"), so results
 * relying on them are capped to Conditional. App data never contains these assumptions.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { contractVersion, type SiteInput } from "../../../../src/contracts/engine";
import { toPlotUpdate } from "../../../../src/map/plotInput";
import { trafficToFrame } from "../../../../src/map/traffic";
import type { Candidate } from "../../../../src/map/candidates";

const here = new URL(".", import.meta.url);
const cands = JSON.parse(readFileSync(new URL("../../../../public/data/candidates.json", here), "utf-8")).candidates as Candidate[];
const c = cands.find((x) => x.id === (process.env.CAND ?? "A-skv53"))!;
const conv = toPlotUpdate(c.ring, c.tolerance, c.provenance);
if (!conv.ok) throw new Error(JSON.stringify(conv.errors));
const u = conv.update;
const assumed = (note: string) => ({ source: "assumed" as const, note: `TEST FIXTURE ASSUMPTION: ${note}` });
const site: SiteInput = {
  contractVersion,
  buildingType: "condominium",
  frame: u.frame,
  plot: u.plot,
  plotTolerance: u.tolerance,
  plotProvenance: u.provenance,
  zone: { code: "Y.10", wholePlotInZone: true, provenance: assumed(`subzone ${c.subzone}; the app checks containment live against the BMA layer`) },
  roads: c.roads,
  datums: {
    siteGradeAboveMSL: { value: null, unit: "m", tolerance: { kind: "absolute", value: 0, unit: "m", basis: "rule-default", note: "unknown" }, provenance: { source: "assumed" } },
    roadCrownAboveSiteGrade: Object.fromEntries(
      c.roads.filter((r) => r.publicStatus === "public").map((r) => [r.id, { value: 0, unit: "m" as const, tolerance: { kind: "absolute" as const, value: 0.5, unit: "m" as const, basis: "rule-default" as const, note: "assumed" }, provenance: assumed("crown at site grade ±0.5 m, not surveyed") }]),
    ),
  },
  trafficFeatures: trafficToFrame(c.traffic, u.frame),
  overlays: {
    aviationHeightLimit: { state: "absent", provenance: assumed("aviation height control not checked for the fixture") },
    specialControlArea: { state: "absent", provenance: assumed("special control areas not checked for the fixture") },
    transitStationDistance: { state: "unknown", provenance: assumed("not checked") },
  },
};
writeFileSync(process.env.OUT ?? new URL("site.json", here), JSON.stringify(site, null, 2) + "\n");
console.log("plot", JSON.stringify(site.plot.outer.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])));
