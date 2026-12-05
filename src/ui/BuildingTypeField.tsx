import { BUILDING_TYPES, type BuildingType } from '../contracts/engine';
import { isTypeEvaluated } from '../state/engineAdapter';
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
          <option key={t} value={t}>
            {LABEL[t]}
            {isTypeEvaluated(t) ? '' : ' (partial check)'}
          </option>
        ))}
      </select>
    </label>
  );
}

export const buildingTypeLabel = (t: BuildingType) => LABEL[t];
