/**
 * Parking stalls a design needs under an interpretation selection (owner: rules). Mirrors the R20
 * evaluator (bylaw cl. 83(3)/84(3) per-unit rule and cl. 84(16) 1 per 120 m² for large buildings):
 * the design passes only if it clears EVERY selected reading, so the requirement is the largest
 * one. It sizes designs; the evaluator remains the authority on compliance.
 */
import type { DesignInput, InterpretationSelection, RulesFile } from "../../contracts/engine";
import { bcaFloorArea } from "../rules/model";

const optionsOf = (rf: RulesFile, selection: InterpretationSelection | undefined, id: string): string[] =>
  selection?.[id] ?? rf.interpretations.find((q) => q.id === id)?.defaultApplicable ?? [];

export function parkingDemand(design: DesignInput, rf: RulesFile, selection?: InterpretationSelection): number {
  const R20 = rf.rules.find((r) => r.id === "R20");
  const n = (k: string): number => {
    const v = R20?.params[k]?.value;
    if (typeof v !== "number") throw new Error(`rules.json R20.${k} is not a number`);
    return v;
  };
  const per = n("perUnit"), thr = n("unitThreshold_m2"), per120 = n("largeBuildingAreaPerSpace");
  const u = design.units;
  const total = design.units.mix?.reduce((s, m) => s + m.count, 0) ?? u.count ?? 0;
  const n60 = design.units.mix ? design.units.mix.filter((m) => m.area_m2 >= thr).reduce((s, m) => s + m.count, 0) : total;
  let units = 0;
  for (const k of optionsOf(rf, selection, "I-parking-unit-count"))
    units = Math.max(units, (k === "all-units" ? (design.units.mix ? (n60 > 0 ? total : 0) : total) : n60) * per);
  let area = 0;
  for (const k of optionsOf(rf, selection, "I-parking-floor-area"))
    area = Math.max(area, Math.ceil(bcaFloorArea(design, k === "excluded") / per120 - 1e-9));
  return Math.max(units, area);
}
