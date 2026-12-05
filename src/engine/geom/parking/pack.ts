/**
 * Physical stall packer for one parking level (GEOMETRY-DECISIONS.md, G-9).
 *
 * Lays 90° double-loaded bays (stall | aisle | stall) parallel to one axis and connects them by
 * a spine aisle that starts at the level's access point. The access point is a vehicle entrance
 * on an at-grade level, or the foot of a ramp. It also places an indicative column grid in the
 * gaps between stall groups, unless the caller supplies its own structure.
 *
 * Every candidate that wins is run through validateParkingLayout. The packer never returns a
 * stall the validator rejects. If no candidate validates, the best one is returned with its
 * failing validation, so nothing downstream can count it.
 *
 * All dimensions come from ParkingLimits (rules.json R21/R22). The only geometry choices made
 * here are the search pattern, the column size and the grouping, and those are options.
 */
import type { LayoutValidation, ParkingAisle, ParkingLayout, ParkingObstacle, ParkingRamp, ParkingStall, Vec2 } from '../../../contracts/engine';
import { difference, frameFor, netArea, type Frame } from '../clip';
import type { XY } from '../projection';
import { validateParkingLayout, type ParkingEntrance, type ParkingLevel, type ParkingLimits } from './validate';

export interface PackAccess {
  /** Where cars arrive on this level, on its boundary (entrance centre, or ramp foot centre). */
  point: XY;
  /** Unit vector pointing into the level from `point`. */
  inward: XY;
  /** Width of the arriving driveway/ramp. A contact of at least one driveway width is needed. */
  width_m: number;
}

export interface PackInput {
  level: ParkingLevel;
  limits: ParkingLimits;
  access: PackAccess;
  /** Cores, shafts, walls etc. on this level (kept in the layout, avoided). */
  obstacles?: readonly ParkingObstacle[];
  /** The ramp arriving on this level, if any (kept in the layout, avoided). */
  ramp?: ParkingRamp;
  /** Vehicle entrances, for validation of an at-grade level. */
  entrances?: readonly ParkingEntrance[];
  /** "grid" (default): place indicative columns between stall groups. "given": the caller's obstacles are the structure. */
  columns?: 'grid' | 'given';
  /** Column size (m) and stalls per structural bay. Defaults 0.6 m and 3. */
  columnSize_m?: number;
  stallsPerBay?: number;
  validatedAt: string;
}

export interface PackResult {
  layout: ParkingLayout & { validation: LayoutValidation };
  stalls: number;
  /** Candidates examined and which one won (for the debug panel). */
  candidates: number;
  orientationDeg: number;
  notes: string[];
}

type Interval = [number, number];
const EPS = 1e-6;

// ---- frame: rotate so that bays run along +x ---------------------------------------------------
interface Rot { c: number; s: number; o: XY }
const toF = (r: Rot, p: XY): XY => { const x = p[0] - r.o[0], y = p[1] - r.o[1]; return [x * r.c + y * r.s, -x * r.s + y * r.c]; };
const fromF = (r: Rot, p: XY): Vec2 => [p[0] * r.c - p[1] * r.s + r.o[0], p[0] * r.s + p[1] * r.c + r.o[1]];
const rectF = (x0: number, y0: number, x1: number, y1: number): XY[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

/** Sub-intervals of [X0, X1] where the full segment {x} × [y0, y1] lies inside `free`. */
function freeIntervalsX(free: readonly XY[][], f: Frame, y0: number, y1: number, X0: number, X1: number): Interval[] {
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
const freeIntervalsY = (free: readonly XY[][], f: Frame, x0: number, x1: number, Y0: number, Y1: number) =>
  freeIntervalsX(swap(free), { origin: [f.origin[1], f.origin[0]] }, x0, x1, Y0, Y1);

interface Candidate {
  orientationDeg: number;
  rot: Rot;
  stalls: XY[][];
  aisles: { ring: XY[]; width: number }[];
  columns: XY[][];
}

function layoutFor(
  rot: Rot, orientationDeg: number, freeF: XY[][], f: Frame, bboxF: { x0: number; y0: number; x1: number; y1: number },
  L: ParkingLimits, mode: { kind: 'spineAtAccess' } | { kind: 'bayAtAccess'; spineX: number }, offset: number, cols: { size: number; perBay: number } | null,
): Candidate | null {
  const W = L.stallW, D = L.stallL90, A = L.aisleOver60;
  const half = A / 2;
  const period = 2 * D + A;
  // Spine: a vertical aisle of width A.
  let spineX: number, spineY: Interval;
  if (mode.kind === 'spineAtAccess') {
    spineX = 0;
    const ys = freeIntervalsY(freeF, f, -half, half, -1, bboxF.y1 + 1).find(([a, b]) => a <= 0.05 && b > 0.05);
    if (!ys) return null;
    spineY = [Math.max(ys[0], 0), ys[1]];
  } else {
    spineX = mode.spineX;
    const ys = freeIntervalsY(freeF, f, spineX - half, spineX + half, bboxF.y0 - 1, bboxF.y1 + 1).find(([a, b]) => a <= -half + EPS && b >= half - EPS);
    if (!ys) return null;
    spineY = ys;
  }
  const aisles: { ring: XY[]; width: number }[] = [{ ring: rectF(spineX - half, spineY[0], spineX + half, spineY[1]), width: A }];
  // Bays: aisle bands centred at offset + k * period.
  const bands: { y0: number; y1: number; x: Interval }[] = [];
  const kMin = Math.floor((bboxF.y0 - offset) / period) - 1, kMax = Math.ceil((bboxF.y1 - offset) / period) + 1;
  for (let k = kMin; k <= kMax; k++) {
    const yc = offset + k * period, y0 = yc - half, y1 = yc + half;
    if (y0 < spineY[0] - EPS || y1 > spineY[1] + EPS) continue; // must meet the spine over its full width
    const iv = freeIntervalsX(freeF, f, y0, y1, bboxF.x0 - 1, bboxF.x1 + 1).find(([a, b]) => a <= spineX - half + EPS && b >= spineX + half - EPS);
    if (!iv) continue;
    bands.push({ y0, y1, x: iv });
    aisles.push({ ring: rectF(iv[0], y0, iv[1], y1), width: A });
  }
  if (bands.length === 0 && mode.kind === 'bayAtAccess') return null;
  // Space left for stalls: free minus every aisle.
  const stallFree = difference(freeF, aisles.map((a) => a.ring), f);
  const pitch = cols ? cols.perBay * W + cols.size : W;
  const gap = cols ? cols.size : 0;
  const gx = bboxF.x0;
  const stalls: XY[][] = [];
  const backLines = new Map<number, Interval[]>(); // y of a back line -> x ranges of stalls touching it
  const addRow = (ya: number, yb: number, front: Interval, back: number) => {
    const ivs = freeIntervalsX(stallFree, f, ya, yb, front[0], front[1]);
    const j0 = Math.floor((front[0] - gx) / pitch) - 1, j1 = Math.ceil((front[1] - gx) / pitch) + 1;
    for (let j = j0; j <= j1; j++) {
      const per = cols ? cols.perBay : 1;
      for (let m = 0; m < per; m++) {
        const x = gx + j * pitch + gap + m * W;
        if (ivs.some(([a, b]) => x >= a - EPS && x + W <= b + EPS)) {
          stalls.push(rectF(x, ya, x + W, yb));
          const key = Math.round(back * 1e6) / 1e6;
          if (!backLines.has(key)) backLines.set(key, []);
          backLines.get(key)!.push([x, x + W]);
        }
      }
    }
  };
  for (const b of bands) {
    addRow(b.y0 - D, b.y0, b.x, b.y0 - D);
    addRow(b.y1, b.y1 + D, b.x, b.y1 + D);
  }
  // Indicative columns: in the gap before each structural bay, straddling the stall back line.
  const columns: XY[][] = [];
  if (cols) {
    const s = cols.size;
    for (const [yb, xs] of backLines) {
      const js = new Set<number>();
      for (const [x0] of xs) { const j = Math.floor((x0 - gx + EPS) / pitch); js.add(j); js.add(j + 1); }
      for (const j of js) {
        const cx = gx + j * pitch;
        const near = xs.some(([a, b]) => Math.abs(a - (cx + s)) < 1e-6 || Math.abs(b - cx) < 1e-6);
        if (!near) continue;
        const sq = rectF(cx, yb - s / 2, cx + s, yb + s / 2);
        if (netArea(difference([sq], stallFree, f)) <= 1e-6) columns.push(sq);
      }
    }
  }
  return { orientationDeg, rot, stalls, aisles, columns };
}

export function packParking(input: PackInput): PackResult {
  const L = input.limits;
  const level = input.level;
  const notes: string[] = [];
  const cols = (input.columns ?? 'grid') === 'grid' ? { size: input.columnSize_m ?? 0.6, perBay: input.stallsPerBay ?? 3 } : null;
  const given = input.obstacles ?? [];
  const blocked = [...given.map((o) => o.polygon.outer as XY[]), ...(input.ramp ? [input.ramp.polygon.outer as XY[]] : [])];

  const { point, inward } = input.access;
  const n = Math.hypot(inward[0], inward[1]);
  const u: XY = [inward[0] / n, inward[1] / n];
  const cands: Candidate[] = [];
  // Two families: spine along the inward direction (bays across it), or the access bay itself
  // running inward with spines across it.
  for (const family of ['spineAtAccess', 'bayAtAccess'] as const) {
    // frame y = inward for spineAtAccess; frame x = inward for bayAtAccess
    const ang = family === 'spineAtAccess' ? Math.atan2(u[1], u[0]) - Math.PI / 2 : Math.atan2(u[1], u[0]);
    const rot: Rot = { c: Math.cos(ang), s: Math.sin(ang), o: point };
    const levelF = (level.polygon.outer as XY[]).map((p) => toF(rot, p));
    const f = frameFor(levelF);
    const freeF = blocked.length ? difference([levelF], blocked.map((r) => r.map((p) => toF(rot, p))), f) : [levelF];
    if (!freeF.length) continue;
    const xs = levelF.map((p) => p[0]), ys = levelF.map((p) => p[1]);
    const bb = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    const deg = Math.round((ang * 180) / Math.PI * 100) / 100;
    if (family === 'spineAtAccess') {
      const period = 2 * L.stallL90 + L.aisleOver60;
      for (let o = 0; o < period - EPS; o += 0.5) {
        const c = layoutFor(rot, deg, freeF, f, bb, L, { kind: 'spineAtAccess' }, o, cols);
        if (c) cands.push(c);
      }
    } else {
      // The access bay's aisle is centred on the access point (frame y = 0); try spines along it.
      const steps = 8;
      for (let i = 0; i <= steps; i++) {
        const spineX = L.aisleOver60 / 2 + ((bb.x1 - L.aisleOver60 / 2 - L.aisleOver60 / 2) * i) / steps;
        const c = layoutFor(rot, deg, freeF, f, bb, L, { kind: 'bayAtAccess', spineX }, 0, cols);
        if (c) cands.push(c);
      }
    }
  }
  if (!cands.length) notes.push('No bay/spine arrangement fits from this access point.');
  cands.sort((a, b) => b.stalls.length - a.stalls.length);

  const build = (c: Candidate | null): ParkingLayout & { validation: LayoutValidation } => {
    const ref = level.ref;
    const back = (r: XY[]) => r.map((p) => fromF(c!.rot, p));
    const stalls: ParkingStall[] = c ? c.stalls.map((r, i) => ({ id: `${ref}-s${i + 1}`, levelRef: ref, corners: back(r) as ParkingStall['corners'], kind: 'standard', angle_deg: 90 })) : [];
    const aisles: ParkingAisle[] = c ? c.aisles.map((a, i) => ({ id: i === 0 ? `${ref}-spine` : `${ref}-a${i}`, levelRef: ref, polygon: { outer: back(a.ring) }, width_m: a.width, oneWay: false })) : [];
    const obstacles: ParkingObstacle[] = [
      ...given.map((o) => ({ ...o, polygon: { outer: o.polygon.outer.map((p) => [p[0], p[1]] as Vec2) } })),
      ...(c ? c.columns.map((r, i) => ({ id: `${ref}-c${i + 1}`, levelRef: ref, polygon: { outer: back(r) }, kind: 'column' as const })) : []),
    ];
    const layout: ParkingLayout = { stalls, aisles, ramps: input.ramp ? [input.ramp] : [], obstacles, validation: null };
    const validation = validateParkingLayout({ layout, levels: [level], limits: L, entrances: input.entrances, validatedAt: input.validatedAt });
    return { ...layout, validation };
  };
  const passes = (v: LayoutValidation) => v.issues.length === 0 && Object.values(v.checks).every(Boolean);

  // Validate best-first; a few tries cover any candidate the cheap count over-estimated.
  for (const c of cands.slice(0, 6)) {
    const layout = build(c);
    if (passes(layout.validation)) return { layout, stalls: layout.stalls.length, candidates: cands.length, orientationDeg: c.orientationDeg, notes };
    notes.push(`Candidate at ${c.orientationDeg}° with ${c.stalls.length} stalls failed validation: ${layout.validation.issues.slice(0, 3).join('; ')}`);
  }
  const best = cands[0] ?? null;
  const layout = build(best);
  return { layout, stalls: layout.stalls.length, candidates: cands.length, orientationDeg: best?.orientationDeg ?? 0, notes };
}
