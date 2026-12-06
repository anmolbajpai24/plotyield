/**
 * Sun position for the 3D viewer's shadows (low-precision solar ephemeris, good to about 1° for
 * the years the tool is used). Azimuth is measured from north, clockwise; elevation from the horizon.
 */
export interface SunPosition {
  azimuthDeg: number;
  elevationDeg: number;
}

const RAD = Math.PI / 180;
const mod = (a: number, n: number) => ((a % n) + n) % n;

export function sunPosition(date: Date, latDeg: number, lonDeg: number): SunPosition {
  const n = date.getTime() / 86_400_000 + 2_440_587.5 - 2_451_545.0;
  const meanLon = mod(280.46 + 0.9856474 * n, 360);
  const anomaly = mod(357.528 + 0.9856003 * n, 360) * RAD;
  const eclLon = (meanLon + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * n) * RAD;
  const ra = Math.atan2(Math.cos(obliquity) * Math.sin(eclLon), Math.cos(eclLon));
  const dec = Math.asin(Math.sin(obliquity) * Math.sin(eclLon));
  const gmstDeg = mod(280.46061837 + 360.98564736629 * n, 360);
  const hourAngle = (gmstDeg + lonDeg) * RAD - ra;
  const lat = latDeg * RAD;
  const elevation = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle));
  const azimuth = Math.atan2(-Math.sin(hourAngle), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(hourAngle));
  return { azimuthDeg: mod(azimuth / RAD, 360), elevationDeg: elevation / RAD };
}

/** A local Bangkok time (UTC+7, no daylight saving) on a calendar date `YYYY-MM-DD`. */
export function bangkokDate(isoDate: string, hour: number): Date {
  const [y, m, d] = isoDate.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) + (hour - 7) * 3_600_000);
}

/** Today's calendar date in Bangkok, as `YYYY-MM-DD`. */
export function bangkokToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

/** Unit vector towards the sun in the viewer's local frame: x east, y north, z up. */
export function sunVector({ azimuthDeg, elevationDeg }: SunPosition): [number, number, number] {
  const az = azimuthDeg * RAD, el = elevationDeg * RAD;
  return [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)];
}
