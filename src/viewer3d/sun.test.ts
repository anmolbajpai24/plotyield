import { bangkokDate, sunPosition, sunVector } from './sun';

const BKK = { lat: 13.7563, lon: 100.5018 };

describe('sunPosition (Bangkok)', () => {
  it('stands high in the south at solar noon near the March equinox', () => {
    const s = sunPosition(bangkokDate('2026-03-20', 12.25), BKK.lat, BKK.lon);
    expect(s.elevationDeg).toBeGreaterThan(74);
    expect(s.elevationDeg).toBeLessThan(78);
    expect(Math.abs(s.azimuthDeg - 180)).toBeLessThan(12);
  });

  it('is north of overhead at noon in June (declination above Bangkok latitude)', () => {
    const s = sunPosition(bangkokDate('2026-06-21', 12.3), BKK.lat, BKK.lon);
    expect(s.elevationDeg).toBeGreaterThan(78);
    expect(s.azimuthDeg < 30 || s.azimuthDeg > 330).toBe(true);
  });

  it('rises in the east and is below the horizon at night', () => {
    const morning = sunPosition(bangkokDate('2026-03-20', 7.5), BKK.lat, BKK.lon);
    expect(morning.elevationDeg).toBeGreaterThan(0);
    expect(morning.elevationDeg).toBeLessThan(25);
    expect(Math.abs(morning.azimuthDeg - 90)).toBeLessThan(10);
    const evening = sunPosition(bangkokDate('2026-03-20', 17.5), BKK.lat, BKK.lon);
    expect(Math.abs(evening.azimuthDeg - 270)).toBeLessThan(10);
    expect(sunPosition(bangkokDate('2026-03-20', 22), BKK.lat, BKK.lon).elevationDeg).toBeLessThan(0);
  });

  it('converts to a unit vector with up = sin(elevation)', () => {
    const [x, y, z] = sunVector({ azimuthDeg: 90, elevationDeg: 30 });
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 9);
    expect(x).toBeCloseTo(Math.cos(Math.PI / 6), 9);
    expect(y).toBeCloseTo(0, 9);
    expect(z).toBeCloseTo(0.5, 9);
  });

  it('builds Bangkok local times as UTC+7', () => {
    expect(bangkokDate('2026-12-07', 14.5).toISOString()).toBe('2026-12-07T07:30:00.000Z');
  });
});
