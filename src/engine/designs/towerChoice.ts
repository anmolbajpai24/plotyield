import type { DesignInput } from '../../contracts/engine';

/** Id of the maximum-yield design. */
export const TOWER_ID = 'concept-tower';

/**
 * Keeps the maximum-yield design only when it has more homes than the best other design (one that
 * is not a parking failure). Otherwise it is dropped, with a note saying why. No heavy imports: the
 * page uses it to merge the tower worker's result with the other designs.
 */
export function keepTowerIfMoreHomes(designs: DesignInput[]): { designs: DesignInput[]; note: string | null } {
  const tower = designs.find((d) => d.id === TOWER_ID);
  if (!tower) return { designs, note: null };
  const others = designs.filter((d) => d.id !== TOWER_ID && !d.conditions?.some((c) => c.id === 'parking-failed'));
  const best = others.reduce<DesignInput | null>((b, d) => ((d.units.count ?? 0) > (b?.units.count ?? -1) ? d : b), null);
  const homes = tower.units.count ?? 0;
  if (!best || homes > (best.units.count ?? 0)) return { designs, note: null };
  return {
    designs: designs.filter((d) => d !== tower),
    note: `Maximum-yield option not shown: it gives ${homes} homes, no more than ${best.label} (${best.units.count ?? 0}).`,
  };
}
