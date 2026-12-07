import type { DesignInput, ParkingLayout } from "../../contracts/engine";

/**
 * Number of parking stalls that may be counted as provided.
 *
 * Returns null (=> parking rules Unknown) unless there is a physical layout whose
 * validation record exists and every check is true. Gross parking area is never
 * converted into a stall count.
 */
export function countableStalls(layout: ParkingLayout | null): number | null {
  if (!layout || !layout.validation) return null;
  const checks = Object.values(layout.validation.checks);
  if (checks.length === 0 || checks.some((ok) => ok !== true)) return null;
  if (layout.validation.issues.length > 0) return null;
  return layout.stalls.length;
}

export function parkingUnknownReason(layout: ParkingLayout | null): string | null {
  if (!layout) return "No physical parking layout modelled; gross area is not accepted as evidence";
  if (!layout.validation) return "Parking layout has not been validated";
  const failed = Object.entries(layout.validation.checks)
    .filter(([, ok]) => ok !== true)
    .map(([k]) => k);
  if (failed.length > 0) return `Parking layout validation failed: ${failed.join(", ")}`;
  if (layout.validation.issues.length > 0) return `Parking layout issues: ${layout.validation.issues.join("; ")}`;
  return null;
}

/** Diagnostic presentation only: never changes a validation record or a rule result. */
export function retainParkingFailure(design: DesignInput, required: number, detail?: string): DesignInput {
  const stalls = countableStalls(design.parking);
  const issues = design.parking?.validation?.issues.slice(0, 3).join('; ');
  const reason = detail ?? (stalls === null
    ? `The drawn parking layout has no validated continuous route from the street to every stall${issues ? `: ${issues}` : '.'}`
    : `The validated layout provides ${stalls} spaces; this design requires ${required}.`);
  return { ...design, conditions: [...(design.conditions ?? []).filter((c) => c.id !== 'parking-failed'),
    { id: 'parking-failed', text: `Parking = Fail. ${reason} This is a diagnostic design, not a parking-feasible option.`, ruleIds: ['R20', 'R21', 'R22'] }] };
}
