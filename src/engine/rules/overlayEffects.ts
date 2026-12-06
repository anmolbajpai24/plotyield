/**
 * Legal effect of BMA building-control bylaw areas read from the Royal Gazette texts.
 * Keys are the BMA layer's stable BD_CODE values; values are the engine's building-use vocabulary
 * where one exists. `signs` is deliberately outside BuildingType: the bylaw controls sign structures,
 * not a condominium building.
 */
export interface BylawUseRestriction {
  restrictsUse: string;
  citation: string;
}

export const BMA_BYLAW_USE_RESTRICTIONS: Record<string, BylawUseRestriction> = {
  '7.1': {
    restrictsUse: 'retail',
    citation:
      'BMA retail/wholesale bylaw B.E. 2548, cl. 3 and cl. 4(ค): area 3 regulates retail/wholesale commercial buildings; cl. 3 defines them by daily-goods retail/wholesale use, not residential condominiums.',
  },
  '7.2': {
    restrictsUse: 'signs',
    citation:
      'BMA signs bylaw B.E. 2549, cl. 4: area 3 prohibits sign structures/things built to display signs, subject to sign exceptions; it does not prohibit residential condominium buildings.',
  },
};
