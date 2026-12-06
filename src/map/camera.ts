/**
 * Camera bearing that looks past tall context buildings.
 *
 * The camera sits behind the plot on the side opposite its bearing, so a bearing b looks toward b and
 * the camera stands in direction b+180 from the plot. For each candidate bearing, buildings inside
 * that half-sector (±HALF_SECTOR_DEG) and between MIN_M and MAX_M of the plot centre count as
 * occluders, weighted by height × width / distance. The lowest score wins; ties keep the earlier
 * entry of CANDIDATE_BEARINGS. Display only: heights are the same estimates the map already
 * labels (storeys × 3 m, OSM levels), unknown heights count as a 3 m stub.
 */
import type { LngLatPair } from './plotInput';

export interface ContextBuilding {
  /** Footprint outer ring, lng/lat. */
  ring: LngLatPair[];
  height_m: number | null;
}

export const CANDIDATE_BEARINGS = [-30, 30, -60, 60, -120, 120, 150, -150, 180, 0];
const HALF_SECTOR_DEG = 55;
const MIN_M = 15;
const MAX_M = 220;
const UNKNOWN_HEIGHT_M = 3;

const centroid = (r: LngLatPair[]): LngLatPair => [r.reduce((a, p) => a + p[0], 0) / r.length, r.reduce((a, p) => a + p[1], 0) / r.length];
const angDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

export function occlusionScore(bearing: number, centre: LngLatPair, buildings: ContextBuilding[]): number {
  const mx = 111320 * Math.cos((centre[1] * Math.PI) / 180), my = 110574;
  const cameraDir = (bearing + 180 + 360) % 360;
  let score = 0;
  for (const b of buildings) {
    if (b.ring.length < 3) continue;
    const c = centroid(b.ring);
    const dx = (c[0] - centre[0]) * mx, dy = (c[1] - centre[1]) * my;
    const d = Math.hypot(dx, dy);
    if (d < MIN_M || d > MAX_M) continue;
    const dirDeg = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360; // compass bearing from the plot to the building
    if (angDiff(dirDeg, cameraDir) > HALF_SECTOR_DEG) continue;
    const xs = b.ring.map((p) => (p[0] - centre[0]) * mx), ys = b.ring.map((p) => (p[1] - centre[1]) * my);
    const width = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    score += ((b.height_m ?? UNKNOWN_HEIGHT_M) * width) / d;
  }
  return score;
}

export function chooseBearing(centre: LngLatPair, buildings: ContextBuilding[]): number {
  let best = CANDIDATE_BEARINGS[0]!, bestScore = Infinity;
  for (const b of CANDIDATE_BEARINGS) {
    const s = occlusionScore(b, centre, buildings);
    if (s < bestScore - 1e-9) { best = b; bestScore = s; }
  }
  return best;
}

export interface CameraSnapshot {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
}

interface ReadableCamera {
  getCenter(): { lng: number; lat: number };
  getZoom(): number;
  getPitch(): number;
  getBearing(): number;
}

export function captureCamera(map: ReadableCamera): CameraSnapshot {
  const c = map.getCenter();
  return { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
}
