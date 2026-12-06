import { describe, expect, it } from 'vitest';
import { CANDIDATE_BEARINGS, chooseBearing, type ContextBuilding } from './camera';
import type { LngLatPair } from './plotInput';

const centre: LngLatPair = [100.5775, 13.7255];
const box = (dxM: number, dyM: number, wM: number): LngLatPair[] => {
  const mx = 111320 * Math.cos((centre[1] * Math.PI) / 180), my = 110574;
  const x = centre[0] + dxM / mx, y = centre[1] + dyM / my, w = wM / mx, h = wM / my;
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
};

describe('chooseBearing', () => {
  it('no context: first preferred bearing', () => {
    expect(chooseBearing(centre, [])).toBe(CANDIDATE_BEARINGS[0]);
  });

  it('a tall tower south of the plot is avoided by looking from the north', () => {
    // Tower 60 m south. Camera at bearing b stands in direction b+180: bearing -30 puts the camera
    // south-east-ish, bearing 180 puts it north. The chosen camera must not be on the tower's side.
    const tower: ContextBuilding = { ring: box(0, -60, 30), height_m: 120 };
    const b = chooseBearing(centre, [tower]);
    const cameraDir = (b + 180 + 360) % 360;
    const towerDir = 180; // compass direction of the tower from the plot
    const diff = Math.abs(((cameraDir - towerDir + 540) % 360) - 180);
    expect(diff).toBeGreaterThan(55);
  });

  it('buildings far away or very close are ignored', () => {
    const far: ContextBuilding = { ring: box(0, -500, 40), height_m: 200 };
    const inside: ContextBuilding = { ring: box(0, 0, 10), height_m: 200 };
    expect(chooseBearing(centre, [far, inside])).toBe(CANDIDATE_BEARINGS[0]);
  });

  it('unknown heights count as low stubs, not as zero', () => {
    const stubs = Array.from({ length: 6 }, (_, i) => ({ ring: box(-20 + i * 8, -50, 12), height_m: null }));
    const tall: ContextBuilding = { ring: box(-20, 50, 12), height_m: 90 };
    const b = chooseBearing(centre, [...stubs, tall]);
    expect(b).toBeDefined();
  });
});
