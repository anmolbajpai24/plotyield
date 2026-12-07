import { describe, expect, it } from 'vitest';
import type { DesignInput } from '../contracts/engine';
import designJson from '../../tests/fixtures/golden/rect-40x50/design-lowrise.json';
import { floorSplit } from './designsView';

const base = designJson as unknown as DesignInput;
const sq = (w: number, h: number) => ({ outer: [[0, 0], [w, 0], [w, h], [0, h]] as [number, number][] });
const plate = (level: number, use: string, w: number, h: number) => ({ id: `p${level}${use}`, level, polygon: sq(w, h), bottom: { value_m: level * 3, datum: 'siteGrade' }, floorToFloor_m: 3, use }) as unknown as DesignInput['plates'][number];
const design = (basements: DesignInput['basements']): DesignInput => ({
  ...base,
  plates: [plate(0, 'lobby', 10, 10), plate(1, 'residential', 20, 10), plate(2, 'residential', 20, 10), plate(3, 'roof-structure', 2, 4)],
  basements,
});
const parkingLevel = (level: number) => ({ id: `b${level}`, level, polygon: sq(30, 20), floor: { value_m: level * 3, datum: 'siteGrade' }, clearHeight_m: 2.4, use: 'parking' }) as unknown as DesignInput['basements'][number];

describe('floor area split (display only)', () => {
  it('splits homes, basement parking and the rest, adding up to the plan total', () => {
    // homes 400, parking 2 x 600 = 1200, lobby 100 + roof 8 = 108: plan 1708.
    expect(floorSplit(design([parkingLevel(-1), parkingLevel(-2)]), 1708)).toBe('400.0 m² homes + 1,200.0 m² basement parking + 108.0 m² lobby and roof');
  });
  it('is absent when the plan reading leaves basements or parking out of the total (it would contradict Compare)', () => {
    // I-basement-area or I-parking-floor-area "excluded": plan total 508 = homes 400 + lobby and roof 108.
    expect(floorSplit(design([parkingLevel(-1), parkingLevel(-2)]), 508)).toBeNull();
    // Small parking area that the remainder could otherwise absorb: still no split.
    const small = { ...parkingLevel(-1), polygon: sq(5, 10) } as DesignInput['basements'][number];
    expect(floorSplit(design([small]), 508)).toBeNull();
  });
  it('is absent without basement parking', () => {
    expect(floorSplit(design([]), 508)).toBeNull();
  });
});
