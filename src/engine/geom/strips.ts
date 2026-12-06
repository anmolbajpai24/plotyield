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

const swap = (rs: readonly (readonly XY[])[]): XY[][] => rs.map((r) => r.map(([x, y]) => [y, x] as XY));
/** Same along y: sub-intervals of [Y0, Y1] where {y} × [x0, x1] lies inside `free`. */
export const freeIntervalsY = (free: readonly XY[][], f: Frame, x0: number, x1: number, Y0: number, Y1: number) =>
  freeIntervalsX(swap(free), { origin: [f.origin[1], f.origin[0]] }, x0, x1, Y0, Y1);

export function bboxOf(rings: readonly (readonly XY[])[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}

/** Axis-aligned box in the scan frame. */
export interface Box { x0: number; y0: number; x1: number; y1: number }
export const boxOf = (r: readonly XY[]): Box => bboxOf([r]);

const DELTA = 1e-7; // band shrink: a boundary lying exactly on a band edge does not block it

/**
 * Exact, Clipper-free version of freeIntervalsX for NonZero rings (holes clockwise), plus
 * axis-aligned blocked boxes. x is blocked if the segment {x} × [y0, y1] leaves `free` or
 * meets a box interior. Points on the free boundary count as free (closed set).
 */
export function freeIntervalsXFast(free: readonly (readonly XY[])[], y0: number, y1: number, X0: number, X1: number, boxes: readonly Box[] = []): Interval[] {
  const ya = y0 + DELTA, yb = Math.max(ya, y1 - DELTA);
  const cuts: Interval[] = [];
  // 1. Where the band's bottom and top lines are outside `free` (winding 0).
  for (const y of ya === yb ? [ya] : [ya, yb]) {
    const xs: { x: number; w: number }[] = [];
    for (const r of free) for (let i = 0; i < r.length; i++) {
      const p = r[i]!, q = r[(i + 1) % r.length]!;
      if ((p[1] <= y && y < q[1]) || (q[1] <= y && y < p[1])) xs.push({ x: p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]), w: q[1] > p[1] ? 1 : -1 });
    }
    xs.sort((a, b) => a.x - b.x);
    let w = 0, start = -Infinity;
    for (const c of xs) {
      const was = w;
      w += c.w;
      if (was === 0 && w !== 0) cuts.push([start, c.x]);
      if (was !== 0 && w === 0) start = c.x;
    }
    if (w === 0) cuts.push([start, Infinity]);
  }
  // 2. Boundary edges inside the band.
  for (const r of free) for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    const lo = Math.min(p[1], q[1]), hi = Math.max(p[1], q[1]);
    if (hi < ya || lo > yb) continue;
    if (hi === lo) { cuts.push([Math.min(p[0], q[0]), Math.max(p[0], q[0])]); continue; }
    const xAt = (y: number) => p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]);
    const xa = xAt(Math.max(lo, ya)), xb = xAt(Math.min(hi, yb));
    cuts.push([Math.min(xa, xb), Math.max(xa, xb)]);
  }
  // 3. Blocked boxes overlapping the band's interior.
  for (const b of boxes) if (b.y0 < yb && b.y1 > ya && b.x1 > X0 && b.x0 < X1) cuts.push([b.x0, b.x1]);
  cuts.sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  let x = X0;
  for (const [a, b] of cuts) { if (b < X0) continue; if (a - x > EPS) out.push([x, Math.min(a, X1)]); x = Math.max(x, b); if (x >= X1) break; }
  if (X1 - x > EPS) out.push([x, X1]);
  return out.filter(([a, b]) => b - a > EPS);
}

/** Same along y: sub-intervals of [Y0, Y1] where {y} × [x0, x1] is free. */
export function freeIntervalsYFast(free: readonly (readonly XY[])[], x0: number, x1: number, Y0: number, Y1: number, boxes: readonly Box[] = []): Interval[] {
  return freeIntervalsXFast(swap(free), x0, x1, Y0, Y1, boxes.map((b) => ({ x0: b.y0, y0: b.x0, x1: b.y1, y1: b.x1 })));
}

/** True if the box lies inside `free` and clear of `boxes` (closed boundary). */
export function boxIsFree(free: readonly (readonly XY[])[], b: Box, boxes: readonly Box[] = []): boolean {
  return freeIntervalsXFast(free, b.y0, b.y1, b.x0 - 1, b.x1 + 1, boxes).some(([a, c]) => a <= b.x0 + EPS && c >= b.x1 - EPS);
}
