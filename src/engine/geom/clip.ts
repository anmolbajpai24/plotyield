/**
 * Thin wrapper over the pinned polygon library, clipper2-ts@2.0.1 (GEOMETRY-DECISIONS.md, G-4).
 * Every other geom module goes through here, so the library can be swapped in one place.
 *
 * Coordinates are shifted to a local origin before clipping so that Clipper's fixed-point
 * precision (PRECISION_DECIMALS, i.e. micrometres) is spent on the plot, not on UTM offsets.
 */
import { ClipperOffset, EndType, FillRule, JoinType, differenceD, inflatePathsD, intersectD, unionD, type PathD, type PathsD } from 'clipper2-ts';
import type { XY } from './projection';

/** Clipper2 decimal precision: 6 → 1 µm grid. Clipper2's maximum is 8. */
export const PRECISION_DECIMALS = 6;
/** Mitre limit (multiples of offset distance). Matches reference/shapely mitre_limit. */
export const MITRE_LIMIT = 10;

export type Ring = XY[];

export interface Frame {
  origin: XY;
}

export const frameFor = (ring: readonly XY[]): Frame => ({ origin: ring[0]! });
const toPath = (ring: readonly XY[], f: Frame): PathD => ring.map(([x, y]) => ({ x: x - f.origin[0], y: y - f.origin[1] }));
const fromPaths = (paths: PathsD, f: Frame): Ring[] => paths.map((p) => p.map((q) => [q.x + f.origin[0], q.y + f.origin[1]] as XY));

/**
 * Uniform inward offset with mitred corners. Result may be several rings (a narrow
 * neck splits the plot) or none (plot too narrow). Callers must handle both; nothing
 * is merged or dropped here.
 */
export function insetUniform(ring: readonly XY[], distanceM: number): Ring[] {
  if (!(distanceM >= 0)) throw new RangeError('inset distance must be ≥ 0');
  const f = frameFor(ring);
  const out = inflatePathsD([toPath(ring, f)], -distanceM, JoinType.Miter, EndType.Polygon, MITRE_LIMIT, PRECISION_DECIMALS);
  return fromPaths(out, f);
}

export function difference(subject: readonly XY[][], clip: readonly XY[][], f: Frame): Ring[] {
  return fromPaths(differenceD(subject.map((r) => toPath(r, f)), clip.map((r) => toPath(r, f)), FillRule.NonZero, PRECISION_DECIMALS), f);
}

export function intersection(subject: readonly XY[][], clip: readonly XY[][], f: Frame): Ring[] {
  return fromPaths(intersectD(subject.map((r) => toPath(r, f)), clip.map((r) => toPath(r, f)), FillRule.NonZero, PRECISION_DECIMALS), f);
}

export function union(subject: readonly XY[][], f: Frame): Ring[] {
  return fromPaths(unionD(subject.map((r) => toPath(r, f)), [], FillRule.NonZero, PRECISION_DECIMALS), f);
}

/** Re-exported so later phases (per-edge setbacks) use the same pinned build. */
export { ClipperOffset, EndType, JoinType };
