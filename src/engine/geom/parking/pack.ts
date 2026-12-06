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
import { difference, frameFor, intersection, netArea, type Frame } from '../clip';
import { bboxOf, boxIsFree, boxOf, freeIntervalsXFast, freeIntervalsYFast, fromF, rectF, toF, type Box, type Interval, type Rot } from '../strips';
import type { XY } from '../projection';
import { COUNT_ONLY } from './countOnly';
import { validateParkingLayout, type ParkingEntrance, type ParkingLevel, type ParkingLimits } from './validate';

export interface PackAccess {
  /** Where cars arrive on this level, on its boundary (entrance centre, ramp foot, or landing edge centre). */
  point: XY;
  /** Unit vector pointing into the level from `point`. */
  inward: XY;
  /** Width of the arrival edge. The spine (one aisle wide) may sit anywhere along it. */
  width_m: number;
}

/** Structural grid to align bays to (e.g. the tower's), local metres. */
export interface PackGrid {
  /** Centre of one column. */
  origin: XY;
  /** Direction of the bays (column rows along it), degrees from local +x. */
  angleDeg: number;
}

export interface PackInput {
  level: ParkingLevel;
  limits: ParkingLimits;
  access: PackAccess;
  /** Cores, shafts, walls etc. on this level (kept in the layout, avoided). */
  obstacles?: readonly ParkingObstacle[];
  /** @deprecated use `ramps`. The ramp arriving on this level. */
  ramp?: ParkingRamp;
  /** Every ramp that starts or ends on this level (kept in the layout, avoided). */
  ramps?: readonly ParkingRamp[];
  /** Aisles already fixed by the caller (ramp landings, return aisles): kept, avoided, used for circulation. */
  preAisles?: readonly ParkingAisle[];
  /** Vehicle entrances, for validation of an at-grade level. */
  entrances?: readonly ParkingEntrance[];
  /** All levels the ramps refer to (for validating one floor of a stack). Default [level]. */
  contextLevels?: readonly ParkingLevel[];
  /** Passed to the validator: pieces reached from the street through other floors. Stack use only. */
  assumeConnected?: readonly string[];
  /** "grid" (default): place indicative columns between stall groups. "given": the caller's obstacles are the structure. */
  columns?: 'grid' | 'given';
  /** Column size (m) and stalls per structural bay. Defaults 0.6 m and 3 (pitch 3 × stallW + size). */
  columnSize_m?: number;
  stallsPerBay?: number;
  /**
   * Align to this structural grid: bays run along angleDeg, columns sit at every grid node
   * (pitch stallsPerBay × stallW + columnSize along the bays, 2 × stallL90 + aisleOver60 across).
   * Nodes that would land in an aisle or ramp are reported as conflicts (a transfer structure).
   */
  grid?: PackGrid;
  /** Internal (grid search): skip validation; the result can never be counted. */
  countOnly?: boolean;
  /** Step for sliding the spine/access bay along the access edge, m. Default 0.5. */
  shiftStep_m?: number;
  /** Step for the bay offset search (no grid), m. Default 0.5. */
  offsetStep_m?: number;
  validatedAt: string;
}

export interface PackResult {
  layout: ParkingLayout & { validation: LayoutValidation };
  stalls: number;
  /** Candidates examined and which one won (for the debug panel). */
  candidates: number;
  orientationDeg: number;
  /** With `grid`: grid nodes inside the level that fall in an aisle, ramp or landing (no column placed). */
  gridConflicts: XY[];
  notes: string[];
}

const EPS = 1e-6;

interface Candidate {
  orientationDeg: number;
  rot: Rot;
  stalls: XY[][];
  aisles: { ring: XY[]; width: number }[];
  columns: XY[][];
  conflicts: XY[];
}

interface GridPhase { gx: number; oy: number }

function layoutFor(
  rot: Rot, orientationDeg: number, levelF: XY[], freeF: XY[][], coreF: XY[][], preF: XY[][], f: Frame, bboxF: { x0: number; y0: number; x1: number; y1: number },
  L: ParkingLimits, mode: { kind: 'spineAtAccess'; shift: number } | { kind: 'bayAtAccess'; spineX: number }, offset: number,
  cols: { size: number; perBay: number } | null, grid: GridPhase | null,
): Candidate | null {
  const W = L.stallW, D = L.stallL90, A = L.aisleOver60;
  const half = A / 2;
  const period = 2 * D + A;
  // Spine: an aisle of width A along frame y.
  let spineX: number, spineY: Interval;
  if (mode.kind === 'spineAtAccess') {
    spineX = mode.shift;
    const ys = freeIntervalsYFast(freeF, spineX - half, spineX + half, -1, bboxF.y1 + 1).find(([a, b]) => a <= 0.05 && b > 0.05);
    if (!ys) return null;
    spineY = [Math.max(ys[0], 0), ys[1]];
  } else {
    spineX = mode.spineX;
    const ys = freeIntervalsYFast(freeF, spineX - half, spineX + half, bboxF.y0 - 1, bboxF.y1 + 1).find(([a, b]) => a <= offset - half + EPS && b >= offset + half - EPS);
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
    const iv = freeIntervalsXFast(freeF, y0, y1, bboxF.x0 - 1, bboxF.x1 + 1).find(([a, b]) => a <= spineX - half + EPS && b >= spineX + half - EPS);
    if (!iv) continue;
    bands.push({ y0, y1, x: iv });
    aisles.push({ ring: rectF(iv[0], y0, iv[1], y1), width: A });
  }
  if (bands.length === 0 && mode.kind === 'bayAtAccess') return null;
  // Space left for stalls: free minus every aisle. Aisles, stalls and columns are frame-aligned
  // boxes, so they are kept as a box list and tested exactly by the strip scan (no Clipper).
  const aisleBoxes: Box[] = aisles.map((a) => boxOf(a.ring));
  const overlaps = (p: Box, q: Box) => Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > 1e-6 && Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) > 1e-6;
  const coreBoxes = coreF.map((r) => ({ r, b: boxOf(r) }));
  const pitch = cols ? cols.perBay * W + cols.size : W;
  const gap = cols ? cols.size : 0;
  const gx = grid ? grid.gx : bboxF.x0;
  const stalls: XY[][] = [];
  const backLines = new Map<number, Interval[]>(); // y of a back line -> x ranges of stalls touching it
  const addRow = (ya: number, yb: number, front: Interval, back: number) => {
    const ivs = freeIntervalsXFast(freeF, ya, yb, front[0], front[1], aisleBoxes);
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
  const columns: XY[][] = [];
  const conflicts: XY[] = [];
  if (cols && grid) {
    // Every grid node inside the level gets a column, unless the core carries it there.
    const s = cols.size;
    const jMin = Math.floor((bboxF.x0 - gx) / pitch) - 1, jMax = Math.ceil((bboxF.x1 - gx) / pitch) + 1;
    const mMin = Math.floor((bboxF.y0 - grid.oy) / period) - 1, mMax = Math.ceil((bboxF.y1 - grid.oy) / period) + 1;
    for (let j = jMin; j <= jMax; j++) for (let m = mMin; m <= mMax; m++) {
      const cx = gx + j * pitch, cy = grid.oy + m * period;
      const sq = rectF(cx, cy - s / 2, cx + s, cy + s / 2);
      const sb = boxOf(sq);
      if (!boxIsFree([levelF], sb)) continue; // at or beyond the edge: carried by the perimeter
      if (coreBoxes.some((c) => overlaps(c.b, sb) && netArea(intersection([sq], [c.r], f)) > 1e-6)) continue; // carried by the core
      const clash = !boxIsFree(freeF, sb, aisleBoxes) || stalls.some((st) => overlaps(boxOf(st), sb));
      if (clash) conflicts.push([cx + s / 2, cy]);
      else columns.push(sq);
    }
  } else if (cols) {
    // Indicative columns: in the gap before each structural bay, straddling the stall back line.
    const s = cols.size;
    for (const [yb, xs] of backLines) {
      const js = new Set<number>();
      for (const [x0] of xs) { const j = Math.floor((x0 - gx + EPS) / pitch); js.add(j); js.add(j + 1); }
      for (const j of js) {
        const cx = gx + j * pitch;
        const near = xs.some(([a, b]) => Math.abs(a - (cx + s)) < 1e-6 || Math.abs(b - cx) < 1e-6);
        if (!near) continue;
        const sq = rectF(cx, yb - s / 2, cx + s, yb + s / 2);
        if (boxIsFree(freeF, boxOf(sq), aisleBoxes)) columns.push(sq);
      }
    }
  }
  // Stall rows along both sides of the spine and of pre-placed aisles (ramp landings, return
  // aisles), where they are frame-aligned rectangles at least one aisle wide.
  const taken: Box[] = [...aisleBoxes, ...stalls.map(boxOf), ...columns.map(boxOf)];
  const isRect = (r: XY[]) => { const bb = bboxOf([r]); return Math.abs(Math.abs(netArea([r])) - (bb.x1 - bb.x0) * (bb.y1 - bb.y0)) < 1e-4 ? bb : null; };
  for (const ring of [aisles[0]!.ring, ...preF]) {
    const bb = isRect(ring);
    if (!bb || Math.min(bb.x1 - bb.x0, bb.y1 - bb.y0) < A - EPS) continue;
    const vertical = bb.y1 - bb.y0 >= bb.x1 - bb.x0;
    const rows: [number, number][] = vertical ? [[bb.x0 - D, bb.x0], [bb.x1, bb.x1 + D]] : [[bb.y0 - D, bb.y0], [bb.y1, bb.y1 + D]];
    for (const [r0, r1] of rows) {
      const ivs = vertical ? freeIntervalsYFast(freeF, r0, r1, bb.y0, bb.y1, taken) : freeIntervalsXFast(freeF, r0, r1, bb.x0, bb.x1, taken);
      const added: XY[][] = [];
      for (const [a, b] of ivs) for (let k = 0; a + (k + 1) * W <= b + EPS; k++) {
        const t0 = a + k * W, t1 = t0 + W;
        added.push(vertical ? rectF(r0, t0, r1, t1) : rectF(t0, r0, t1, r1));
      }
      if (added.length) { stalls.push(...added); taken.push(...added.map(boxOf)); }
    }
  }
  return { orientationDeg, rot, stalls, aisles, columns, conflicts };
}

const mod = (a: number, m: number) => ((a % m) + m) % m;

export function packParking(input: PackInput): PackResult {
  const L = input.limits;
  const level = input.level;
  const notes: string[] = [];
  const cols = input.grid || (input.columns ?? 'grid') === 'grid' ? { size: input.columnSize_m ?? 0.6, perBay: input.stallsPerBay ?? 3 } : null;
  const given = input.obstacles ?? [];
  const ramps = [...(input.ramps ?? []), ...(input.ramp && !(input.ramps ?? []).some((r) => r.id === input.ramp!.id) ? [input.ramp] : [])];
  const pre = input.preAisles ?? [];
  const blocked = [...given.map((o) => o.polygon.outer as XY[]), ...ramps.map((r) => r.polygon.outer as XY[]), ...pre.map((a) => a.polygon.outer as XY[])];
  const W = L.stallW, D = L.stallL90, A = L.aisleOver60, period = 2 * D + A;

  const { point, inward } = input.access;
  const n = Math.hypot(inward[0], inward[1]);
  const u: XY = [inward[0] / n, inward[1] / n];
  const shifts: number[] = [];
  const spare = Math.max(0, (input.access.width_m - A) / 2);
  for (let t = -spare; t <= spare + EPS; t += input.shiftStep_m ?? 0.5) shifts.push(Math.min(t, spare));
  if (!shifts.includes(0)) shifts.push(0);

  const cands: Candidate[] = [];
  for (const family of ['spineAtAccess', 'bayAtAccess'] as const) {
    // frame y = inward for spineAtAccess; frame x = inward for bayAtAccess
    let ang = family === 'spineAtAccess' ? Math.atan2(u[1], u[0]) - Math.PI / 2 : Math.atan2(u[1], u[0]);
    if (input.grid) {
      // Bays (frame x) must run along the grid's bay direction, either way round. A family whose
      // access direction does not suit that is skipped (spine: access across the bays; bay: along).
      const g = (input.grid.angleDeg * Math.PI) / 180;
      const k = Math.round((ang - g) / Math.PI);
      const snapped = g + k * Math.PI;
      const off = Math.abs(((((ang - snapped) * 180) / Math.PI + 540) % 360) - 180);
      if (off > 1) continue;
      ang = snapped;
    }
    const rot: Rot = { c: Math.cos(ang), s: Math.sin(ang), o: point };
    const levelF = (level.polygon.outer as XY[]).map((p) => toF(rot, p));
    const f = frameFor(levelF);
    const freeF = blocked.length ? difference([levelF], blocked.map((r) => r.map((p) => toF(rot, p))), f) : [levelF];
    if (!freeF.length) continue;
    const coreF = given.map((o) => (o.polygon.outer as XY[]).map((p) => toF(rot, p)));
    const preF = pre.map((a) => (a.polygon.outer as XY[]).map((p) => toF(rot, p)));
    const xs = levelF.map((p) => p[0]), ys = levelF.map((p) => p[1]);
    const bb = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    const deg = Math.round((ang * 180) / Math.PI * 100) / 100;
    let phase: GridPhase | null = null;
    if (input.grid && cols) {
      const o = toF(rot, input.grid.origin);
      const pitch = cols.perBay * W + cols.size;
      phase = { gx: mod(o[0] - cols.size / 2, pitch), oy: mod(o[1], period) };
    }
    if (family === 'spineAtAccess') {
      // Grid: back lines on the column rows, i.e. aisle centres half a period off them.
      const offsets: number[] = [];
      if (phase) offsets.push(mod(phase.oy + period / 2, period));
      else for (let o = 0; o < period - EPS; o += input.offsetStep_m ?? 0.5) offsets.push(o);
      for (const o of offsets) for (const shift of shifts) {
        const c = layoutFor(rot, deg, levelF, freeF, coreF, preF, f, bb, L, { kind: 'spineAtAccess', shift }, o, cols, phase);
        if (c) cands.push(c);
      }
    } else {
      // The access bay's aisle starts on the access edge, anywhere along it (frame y within
      // ±spare); with a grid only where the grid puts an aisle.
      const bayYs: number[] = [];
      if (phase) {
        const c0 = mod(phase.oy + period / 2, period);
        for (let y = c0 - Math.ceil((spare + period) / period) * period; y <= spare + EPS; y += period) if (y >= -spare - EPS) bayYs.push(y);
      } else bayYs.push(...shifts);
      const steps = 8;
      for (const by of bayYs) for (let i = 0; i <= steps; i++) {
        const spineX = A / 2 + ((bb.x1 - A) * i) / steps;
        const c = layoutFor(rot, deg, levelF, freeF, coreF, preF, f, bb, L, { kind: 'bayAtAccess', spineX }, by, cols, phase);
        if (c) cands.push(c);
      }
    }
  }
  if (!cands.length) notes.push('No bay/spine arrangement fits from this access point.');
  // Fewest grid conflicts first (a conflict means a transfer structure), then most stalls.
  cands.sort((a, b) => a.conflicts.length - b.conflicts.length || b.stalls.length - a.stalls.length);

  const build = (c: Candidate | null): ParkingLayout & { validation: LayoutValidation } => {
    const ref = level.ref;
    const back = (r: XY[]) => r.map((p) => fromF(c!.rot, p));
    const stalls: ParkingStall[] = c ? c.stalls.map((r, i) => ({ id: `${ref}-s${i + 1}`, levelRef: ref, corners: back(r) as ParkingStall['corners'], kind: 'standard', angle_deg: 90 })) : [];
    const aisles: ParkingAisle[] = [
      ...pre.map((a) => ({ ...a, polygon: { outer: a.polygon.outer.map((p) => [p[0], p[1]] as Vec2) } })),
      ...(c ? c.aisles.map((a, i) => ({ id: i === 0 ? `${ref}-spine` : `${ref}-a${i}`, levelRef: ref, polygon: { outer: back(a.ring) }, width_m: a.width, oneWay: false })) : []),
    ];
    const obstacles: ParkingObstacle[] = [
      ...given.map((o) => ({ ...o, polygon: { outer: o.polygon.outer.map((p) => [p[0], p[1]] as Vec2) } })),
      ...(c ? c.columns.map((r, i) => ({ id: `${ref}-c${i + 1}`, levelRef: ref, polygon: { outer: back(r) }, kind: 'column' as const })) : []),
    ];
    const layout: ParkingLayout = { stalls, aisles, ramps, obstacles, validation: null };
    const validation = validateParkingLayout({
      layout, levels: input.contextLevels ?? [level], limits: L, entrances: input.entrances, validatedAt: input.validatedAt,
      ...(input.assumeConnected ? { assumeConnected: input.assumeConnected } : {}),
    });
    return { ...layout, validation };
  };
  const passes = (v: LayoutValidation) => v.issues.length === 0 && Object.values(v.checks).every(Boolean);
  const result = (layout: ReturnType<typeof build>, c: Candidate | null): PackResult => ({
    layout, stalls: layout.stalls.length, candidates: cands.length, orientationDeg: c?.orientationDeg ?? 0,
    gridConflicts: c ? c.conflicts.map((p) => fromF(c.rot, p) as XY) : [], notes,
  });

  if (input.countOnly) {
    const best = cands[0] ?? null;
    const c = best;
    const layout = { stalls: [] as ParkingStall[], aisles: [] as ParkingAisle[], ramps, obstacles: [] as ParkingObstacle[], validation: COUNT_ONLY(input.validatedAt, L.limitsRef) };
    return { layout, stalls: c ? c.stalls.length : 0, candidates: cands.length, orientationDeg: c?.orientationDeg ?? 0, gridConflicts: c ? c.conflicts.map((p) => fromF(c.rot, p) as XY) : [], notes };
  }
  // Validate best-first; a few tries cover any candidate the cheap count over-estimated.
  // A candidate with no stalls is never the answer: not worth a validation.
  for (const c of cands.filter((x) => x.stalls.length > 0).slice(0, 6)) {
    const layout = build(c);
    if (passes(layout.validation)) {
      if (c.conflicts.length) notes.push(`${c.conflicts.length} grid node(s) fall in aisles, ramps or landings: no column placed there (needs a transfer structure).`);
      return result(layout, c);
    }
    notes.push(`Candidate at ${c.orientationDeg}° with ${c.stalls.length} stalls failed validation: ${layout.validation.issues.slice(0, 3).join('; ')}`);
  }
  const best = cands[0] ?? null;
  return result(build(best), best);
}
