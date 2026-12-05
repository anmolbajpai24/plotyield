/**
 * Strip scans shared by the parking packer and the massing fits: where does a full-height band
 * fit inside a region? Exact for polygons: the blocked part of the band is projected onto the
 * band's axis. (GEOMETRY-DECISIONS.md, G-9 / G-10.)
 */
import { difference, netArea, type Frame } from './clip';
import type { XY } from './projection';

export type Interval = [number, number];
const EPS = 1e-6;

/** Rotation frame: local = R(-angle)·(p − origin). Bands then run along local +x. */
export interface Rot { c: number; s: number; o: XY }
export const rotFor = (angleRad: number, origin: XY): Rot => ({ c: Math.cos(angleRad), s: Math.sin(angleRad), o: origin });
export const toF = (r: Rot, p: XY): XY => { const x = p[0] - r.o[0], y = p[1] - r.o[1]; return [x * r.c + y * r.s, -x * r.s + y * r.c]; };
export const fromF = (r: Rot, p: XY): [number, number] => [p[0] * r.c - p[1] * r.s + r.o[0], p[0] * r.s + p[1] * r.c + r.o[1]];
export const rectF = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Sub-intervals of [X0, X1] where the whole segment {x} × [y0, y1] lies inside `free` (Clipper NonZero rings, holes allowed). */
export function freeIntervalsX(free: readonly XY[][], f: Frame, y0: number, y1: number, X0: number, X1: number): Interval[] {
  const blocked = difference([rectF(X0, y0, X1, y1)], free, f).filter((r) => netArea([r]) > 1e-7);
  const cuts: Interval[] = blocked.map((r) => [Math.min(...r.map((p) => p[0])), Math.max(...r.map((p) => p[0]))] as Interval).sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  let x = X0;
  for (const [a, b] of cuts) { if (a - x > EPS) out.push([x, a]); x = Math.max(x, b); }
  if (X1 - x > EPS) out.push([x, X1]);
  return out;
}

const swap = (rs: readonly XY[][]): XY[][] => rs.map((r) => r.map(([x, y]) => [y, x] as XY));
/** Same along y: sub-intervals of [Y0, Y1] where {y} × [x0, x1] lies inside `free`. */
export const freeIntervalsY = (free: readonly XY[][], f: Frame, x0: number, x1: number, Y0: number, Y1: number) =>
  freeIntervalsX(swap(free), { origin: [f.origin[1], f.origin[0]] }, x0, x1, Y0, Y1);

export function bboxOf(rings: readonly XY[][]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}
