/**
 * Projection for the geometry engine.
 *
 * Decision (recorded in src/engine/geom/GEOMETRY-DECISIONS.md, G-1):
 *   All plan geometry is computed in WGS 84 / UTM zone 47N (EPSG:32647), metres.
 *   Bangkok (~100.3–100.95°E, 13.5–14.0°N) lies wholly inside zone 47 (96–102°E).
 *
 * Implementation: Krüger series to n^6 (Karney 2011, "Transverse Mercator with an
 * accuracy of a few nanometres"), written here with no dependency so that the
 * Shapely/pyproj reference in reference/shapely/ is an independent check.
 *
 * Nothing in this file reshapes geometry. Inputs outside the zone are rejected by
 * validate.ts before projection; this module throws if called with one anyway.
 */

export const PROJECTION = {
  id: 'EPSG:32647',
  name: 'WGS 84 / UTM zone 47N',
  datum: 'WGS84',
  zone: 47,
  hemisphere: 'N',
  centralMeridianDeg: 99,
  scaleFactorK0: 0.9996,
  falseEastingM: 500000,
  falseNorthingM: 0,
  /** Inputs must fall in this window; the zone is 96–102°E. */
  validLngDeg: [96, 102] as const,
  validLatDeg: [0, 84] as const,
  method: 'Krüger n^6 series (Karney 2011), in-house; verified against pyproj/PROJ',
} as const;

export type LngLat = readonly [lng: number, lat: number];
export type XY = readonly [x: number, y: number];

const a = 6378137;
const f = 1 / 298.257223563;
const e = Math.sqrt(f * (2 - f));
const n = f / (2 - f);
const n2 = n * n, n3 = n2 * n, n4 = n3 * n, n5 = n4 * n, n6 = n5 * n;
const A = (a / (1 + n)) * (1 + n2 / 4 + n4 / 64 + n6 / 256);
const k0 = PROJECTION.scaleFactorK0;
const lambda0 = (PROJECTION.centralMeridianDeg * Math.PI) / 180;

// α (forward) and β (inverse), index 1..6; index 0 unused.
const alpha = [
  0,
  n / 2 - (2 / 3) * n2 + (5 / 16) * n3 + (41 / 180) * n4 - (127 / 288) * n5 + (7891 / 37800) * n6,
  (13 / 48) * n2 - (3 / 5) * n3 + (557 / 1440) * n4 + (281 / 630) * n5 - (1983433 / 1935360) * n6,
  (61 / 240) * n3 - (103 / 140) * n4 + (15061 / 26880) * n5 + (167603 / 181440) * n6,
  (49561 / 161280) * n4 - (179 / 168) * n5 + (6601661 / 7257600) * n6,
  (34729 / 80640) * n5 - (3418889 / 1995840) * n6,
  (212378941 / 319334400) * n6,
];
const beta = [
  0,
  n / 2 - (2 / 3) * n2 + (37 / 96) * n3 - (1 / 360) * n4 - (81 / 512) * n5 + (96199 / 604800) * n6,
  (1 / 48) * n2 + (1 / 15) * n3 - (437 / 1440) * n4 + (46 / 105) * n5 - (1118711 / 3870720) * n6,
  (17 / 480) * n3 - (37 / 840) * n4 - (209 / 4480) * n5 + (5569 / 90720) * n6,
  (4397 / 161280) * n4 - (11 / 504) * n5 - (830251 / 7257600) * n6,
  (4583 / 161280) * n5 - (108847 / 3991680) * n6,
  (20648693 / 638668800) * n6,
];

export function isInProjectionZone([lng, lat]: LngLat): boolean {
  return (
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= PROJECTION.validLngDeg[0] &&
    lng <= PROJECTION.validLngDeg[1] &&
    lat >= PROJECTION.validLatDeg[0] &&
    lat <= PROJECTION.validLatDeg[1]
  );
}

interface Forward {
  xy: XY;
  /** Point scale factor k (grid distance / ellipsoid distance). */
  k: number;
}

function forward([lng, lat]: LngLat): Forward {
  if (!isInProjectionZone([lng, lat])) {
    throw new RangeError(`(${lng}, ${lat}) is outside ${PROJECTION.id}; validate before projecting`);
  }
  const phi = (lat * Math.PI) / 180;
  const lambda = (lng * Math.PI) / 180 - lambda0;
  const cosL = Math.cos(lambda);
  const sinL = Math.sin(lambda);
  const tau = Math.tan(phi);
  const sigma = Math.sinh(e * Math.atanh((e * tau) / Math.sqrt(1 + tau * tau)));
  const tauP = tau * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tau * tau);
  const xiP = Math.atan2(tauP, cosL);
  const etaP = Math.asinh(sinL / Math.sqrt(tauP * tauP + cosL * cosL));

  let xi = xiP;
  let eta = etaP;
  let p = 1;
  let q = 0;
  for (let j = 1; j <= 6; j++) {
    const s = Math.sin(2 * j * xiP), c = Math.cos(2 * j * xiP);
    const sh = Math.sinh(2 * j * etaP), ch = Math.cosh(2 * j * etaP);
    xi += alpha[j]! * s * ch;
    eta += alpha[j]! * c * sh;
    p += 2 * j * alpha[j]! * c * ch;
    q += 2 * j * alpha[j]! * s * sh;
  }
  const x = k0 * A * eta + PROJECTION.falseEastingM;
  const y = k0 * A * xi + PROJECTION.falseNorthingM;

  const sinPhi = Math.sin(phi);
  const k1 = (Math.sqrt(1 - e * e * sinPhi * sinPhi) * Math.sqrt(1 + tau * tau)) / Math.sqrt(tauP * tauP + cosL * cosL);
  const k2 = (A / a) * Math.sqrt(p * p + q * q);
  return { xy: [x, y], k: k0 * k1 * k2 };
}

/** WGS84 lng/lat (degrees) → EPSG:32647 easting/northing (metres). */
export function toUtm(lngLat: LngLat): XY {
  return forward(lngLat).xy;
}

/** Point scale factor at a location: grid length = k × ellipsoid length. */
export function gridScaleFactor(lngLat: LngLat): number {
  return forward(lngLat).k;
}

/** EPSG:32647 easting/northing (metres) → WGS84 lng/lat (degrees). */
export function fromUtm([x, y]: XY): LngLat {
  const eta = (x - PROJECTION.falseEastingM) / (k0 * A);
  const xi = (y - PROJECTION.falseNorthingM) / (k0 * A);
  let xiP = xi;
  let etaP = eta;
  for (let j = 1; j <= 6; j++) {
    xiP -= beta[j]! * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    etaP -= beta[j]! * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const sinhEtaP = Math.sinh(etaP);
  const sinXiP = Math.sin(xiP);
  const cosXiP = Math.cos(xiP);
  const tauP = sinXiP / Math.sqrt(sinhEtaP * sinhEtaP + cosXiP * cosXiP);

  let tau = tauP;
  for (let i = 0; i < 10; i++) {
    const sigma = Math.sinh(e * Math.atanh((e * tau) / Math.sqrt(1 + tau * tau)));
    const tauI = tau * Math.sqrt(1 + sigma * sigma) - sigma * Math.sqrt(1 + tau * tau);
    const d =
      ((tauP - tauI) / Math.sqrt(1 + tauI * tauI)) *
      ((1 + (1 - e * e) * tau * tau) / ((1 - e * e) * Math.sqrt(1 + tau * tau)));
    tau += d;
    if (Math.abs(d) < 1e-14) break;
  }
  const lat = (Math.atan(tau) * 180) / Math.PI;
  const lng = ((Math.atan2(sinhEtaP, cosXiP) + lambda0) * 180) / Math.PI;
  return [lng, lat];
}

/**
 * Proposed contract frame "EPSG:32647-local": UTM 47N easting/northing minus the origin's
 * projected coordinates. A pure translation of the grid, so lengths, angles and areas are
 * identical to EPSG:32647. Pending contract v1 (owner: rules).
 */
export function toLocalGrid(lngLat: LngLat, origin: LngLat): XY {
  const [x, y] = toUtm(lngLat);
  const [ox, oy] = toUtm(origin);
  return [x - ox, y - oy];
}
