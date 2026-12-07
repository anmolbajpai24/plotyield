import { BUILDING_TYPES, type BuildingType } from '../contracts/engine';
import { ACTIVE_BUILDING_TYPE } from '../state/site';
import { useFeasibility } from '../state/store';

const LABEL: Record<BuildingType, string> = {
  condominium: 'Condominium',
  'rental-apartment': 'Rental apartment',
  hotel: 'Hotel',
  office: 'Office',
  retail: 'Retail',
};

export function BuildingTypeField() {
  const type = useFeasibility((s) => s.site.buildingType);
  const setBuildingType = useFeasibility((s) => s.setBuildingType);
  return (
    <label className="field">
      <span>Building type</span>
      <select data-testid="building-type" value={type} onChange={(e) => setBuildingType(e.target.value as BuildingType)}>
        {BUILDING_TYPES.map((t) => (
          <option key={t} value={t} disabled={t !== ACTIVE_BUILDING_TYPE}>
            {LABEL[t]}
            {t === ACTIVE_BUILDING_TYPE ? '' : ' — Condo only in this version'}
          </option>
        ))}
      </select>
    </label>
  );
}

export const buildingTypeLabel = (t: BuildingType) => LABEL[t];
