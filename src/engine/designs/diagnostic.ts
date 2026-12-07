import type { DesignInput } from '../../contracts/engine';
import { differencePieces, fitRect, insetUniform, netArea, validateParkingLayout } from '../geom';
import type { SiteContext } from './concepts';
import { MARGIN_LOW_M } from './concepts';
import { parkingDemand } from './demand';
import { retainParkingFailure } from './parking';

/** A small envelope-fitting massing when no ramp/building assembly can be fitted.
 * No fictional stalls, road, entrance or basement: its absent circulation is a
 * measured failure of THIS design, not a claim that this site is unbuildable. */
export function diagnosticMassing(ctx: SiteContext, reason: string): DesignInput | null {
  if (ctx.expired()) return null;
  const height = 9.6;
  const region = ctx.section(height).flatMap((r) => insetUniform(r, MARGIN_LOW_M));
  let rect = null;
  for (const [depth_m, minLength_m] of [[12, 20], [10, 16], [8, 12]]) {
    rect = fitRect(region, { depth_m: depth_m!, minLength_m: minLength_m!, maxLength_m: 30 });
    if (rect) break;
  }
  // Rectangles are preferred because they are readable preset plates. Where an irregular
  // envelope has enough area but no useful rectangle, use the largest simple envelope piece
  // itself as the diagnostic plate rather than returning an empty result. The 96 m² floor is
  // a generator threshold, not a regulatory minimum.
  const irregular = rect ? null : region
    .filter((r) => netArea([r]) >= 96)
    .sort((a, b) => netArea([b]) - netArea([a]))[0] ?? null;
  const plate = rect?.ring ?? irregular;
  if (!plate) return null;
  const polygon = { outer: plate.map(([x, y]) => [x, y] as [number, number]) };
  const planting = differencePieces([ctx.expanded], [plate]);
  const units = Math.floor(netArea([plate]) * 2 * 0.7 / 36);
  const parking = { stalls: [], aisles: [], ramps: [], obstacles: [], validation: null };
  const design: DesignInput = {
    contractVersion: ctx.rf.contractVersion, id: 'concept-B', label: irregular ? 'B · Compact irregular low-rise massing (parking failed)' : 'B · Compact low-rise massing (parking failed)',
    plates: Array.from({ length: 3 }, (_, level) => ({ id: `L${level}`, level, polygon,
      bottom: { value_m: level * 3.2, datum: 'siteGrade' as const }, floorToFloor_m: 3.2, use: level === 0 ? 'lobby' as const : 'residential' as const })),
    basements: [], parking: { ...parking, validation: validateParkingLayout({ layout: parking, levels: [], limits: ctx.limits,
      entrances: [], streetConnections: [], validatedAt: '2026-12-06T00:00:00.000Z' }) },
    fireRoute: [], permeableGround: planting.ok ? planting.pieces.map((outer) => ({ outer: outer.map(([x, y]) => [x, y] as [number, number]) })) : [],
    units: { count: units, minUnitArea_m2: 36, mix: [{ area_m2: 36, count: units }] },
    top: { value_m: height, datum: 'siteGrade' }, farBonusClaims: [], vehicleEntrances: [],
  };
  const required = parkingDemand(design, ctx.rf, ctx.selection);
  if (required === 0) return { ...design, parking: null, label: design.label.replace(' (parking failed)', '') };
  return retainParkingFailure(design, required,
    `No continuous street-to-parking route is provided in this design. ${reason}`);
}
