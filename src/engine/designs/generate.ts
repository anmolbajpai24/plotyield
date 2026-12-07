/**
 * The two showcase concepts (owner: rules). Design intent only; see concepts.ts for the shared
 * machinery and the note on what is a design choice versus a legal value.
 *
 *  A  "Podium + tower": a 3-storey podium (retail, amenity) with one slender tower rising from it,
 *     tall, large units (some at or above 60 m²).
 *  B  "Linear slab": one prismatic residential bar, mid-rise, compact units (all below 60 m²).
 *
 * Height is chosen, not assumed: each concept is built as tall as the envelope AND its own
 * physically validated parking allow. The search never counts a stall the validator rejected.
 */
import type { DesignInput, InterpretationSelection, RulesFile, SiteInput } from "../../contracts/engine";
import { defaultSelection, engine } from "../index";
import { differencePieces, fitRect, frameFor, insetUniform, intersection, isInside, netArea, outsetUniform, union, type Ring, type XY } from "../geom";
import { generatePodiumTower } from "./podium";
import { countableStalls, retainParkingFailure } from "./parking";
import { parkingDemand } from "./demand";
import { diagnosticMassing } from './diagnostic';
import { generateMaximumYieldTower } from './tower';
import { MARGIN_LOW_M, allowedAt, assemble, assembleUnparked, planAccess, siteContext, type Access, type Built, type ConceptPlan, type SiteContext, type Unit } from "./concepts";


const F2F = 3.0;


/** Midpoint of the widest public road's frontage (the street the building should face). */
function frontPoint(ctx: SiteContext): XY {
  const rd = [...ctx.site.roads].filter((r) => r.publicStatus === "public" && r.plotEdgeIndices.length).sort((a, b) => (b.width.value ?? 0) - (a.width.value ?? 0))[0];
  if (!rd) return ctx.contracted[0]!;
  const seg = rd.plotEdgeIndices.map((i) => ctx.contractedEdge(i)).find((x) => x !== null);
  if (!seg) return ctx.contracted[0]!;
  const [a, b] = seg;
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

const MIX_A: Unit[] = [{ area_m2: 48, share: 0.2 }, { area_m2: 68, share: 0.45 }, { area_m2: 95, share: 0.25 }, { area_m2: 140, share: 0.1 }];
const MIX_B: Unit[] = [{ area_m2: 28, share: 0.35 }, { area_m2: 36, share: 0.45 }, { area_m2: 52, share: 0.2 }];

/** Strip along the longest frontage of the widest public road, `depth` m deep into the plot. */
function frontBand(ctx: SiteContext, depth: number): Ring | null {
  const rd = [...ctx.site.roads].filter((r) => r.publicStatus === "public" && r.plotEdgeIndices.length).sort((a, b) => (b.width.value ?? 0) - (a.width.value ?? 0))[0];
  if (!rd) return null;
  const n = ctx.contracted.length;
  const lenOf = ([p, q]: [XY, XY]) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const segs = rd.plotEdgeIndices.map((i) => ctx.contractedEdge(i)).filter((x): x is [XY, XY] => x !== null).sort((x, y) => lenOf(y) - lenOf(x));
  if (!segs.length) return null;
  const [a, b] = segs[0]!;
  const l = lenOf(segs[0]!);
  const u: XY = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const area2 = ctx.contracted.reduce((s2, p, i) => { const q = ctx.contracted[(i + 1) % n]!; return s2 + p[0] * q[1] - q[0] * p[1]; }, 0);
  // Inward normal: left of the edge direction for a counter-clockwise ring, right for clockwise.
  const nrm: XY = area2 > 0 ? [-u[1], u[0]] : [u[1], -u[0]];
  return [a, b, [b[0] + nrm[0] * depth, b[1] + nrm[1] * depth], [a[0] + nrm[0] * depth, a[1] + nrm[1] * depth]];
}

/** The end of the main road's frontage farthest from the vehicle entrance (keeps the ramp clear of the building). */
function farFrontEnd(ctx: SiteContext, acc: Access): XY {
  const band = frontBand(ctx, 1);
  if (!band) return frontPoint(ctx);
  const [a, b] = [band[0]!, band[1]!];
  const da = Math.hypot(a[0] - acc.entrance[0], a[1] - acc.entrance[1]), db = Math.hypot(b[0] - acc.entrance[0], b[1] - acc.entrance[1]);
  return da > db ? a : b;
}

/** Direction (degrees) of the longest frontage of the widest public road. */
function roadAngleDeg(ctx: SiteContext): number[] {
  const band = frontBand(ctx, 1);
  if (!band) return [];
  const d = (Math.atan2(band[1]![1] - band[0]![1], band[1]![0] - band[0]![0]) * 180) / Math.PI;
  return [d, d + 90];
}

/**
 * A rear wing attached to the back long face of `front` at one end (an L in plan), as large as
 * `region` allows. Returns the wing ring, or null if none of the tried sizes fit.
 */
function rearWing(front: Ring, region: Ring[], frontPt: XY, compact = false): { ring: Ring; w: number; l: number } | null {
  const n = front.length;
  const edges = front.map((p, i) => ({ a: p, b: front[(i + 1) % n]!, len: Math.hypot(front[(i + 1) % n]![0] - p[0], front[(i + 1) % n]![1] - p[1]) }));
  const long = [...edges].sort((x, y) => y.len - x.len)[0]!;
  const ux: XY = [(long.b[0] - long.a[0]) / long.len, (long.b[1] - long.a[1]) / long.len];
  let uy: XY = [-ux[1], ux[0]];
  const c: XY = [front.reduce((s2, p) => s2 + p[0], 0) / n, front.reduce((s2, p) => s2 + p[1], 0) / n];
  // uy points away from the road (the back of the building).
  if ((frontPt[0] - c[0]) * uy[0] + (frontPt[1] - c[1]) * uy[1] > 0) uy = [-uy[0], -uy[1]];
  const half = (v: XY) => Math.max(...front.map((p) => Math.abs((p[0] - c[0]) * v[0] + (p[1] - c[1]) * v[1])));
  const hx = half(ux), hy = half(uy);
  const at = (x: number, y: number): XY => [c[0] + ux[0] * x + uy[0] * y, c[1] + ux[1] * x + uy[1] * y];
  let best: { ring: Ring; w: number; l: number } | null = null;
  for (const w of compact ? [18, 16, 14, 12, 10] : [18, 16, 14, 12]) for (let l = 44; l >= (compact ? 8 : 12); l -= compact ? 2 : 4)
    for (let x0 = -hx - w + 2; x0 <= hx - 2; x0 += 2) {
      if (best && best.w * best.l >= w * l) continue;
      // The wing overlaps the bar by 0.3 m so the two always merge into one building (no hairline gap).
      const ring: Ring = [at(x0, hy - 0.3), at(x0 + w, hy - 0.3), at(x0 + w, hy + l), at(x0, hy + l)];
      if (isInside([ring], region)) best = { ring, w, l };
    }
  return best;
}

export function planA(ctx: SiteContext, acc: Access, storeys: number, lv: 1 | 2 = 1): ConceptPlan | null {
  // One L-shaped building: a taller bar facing the main road and a lower wing at the back.
  const n2 = Math.max(2, storeys - 2);
  const top1 = storeys * F2F, top2 = n2 * F2F;
  const band = frontBand(ctx, 12 + 8 + 20);
  const reg1 = allowedAt(ctx, acc, top1 + 4, MARGIN_LOW_M);
  const banded = band ? intersection(reg1, [band], frameFor(ctx.contracted)) : [];
  // Keep the front bar (and so its rear wing) well clear of the ramp corridor.
  // The extra buffer around the access corridor is a design choice, not a legal setback.
  // Keep the established generous buffer in the high-rise search; small low-rise plots cannot
  // spare it and still use the legally sufficient corridor itself.
  const corridorBuffer = ctx.regime === 'lowrise' ? 2 : 8;
  const clearOf = (r: Ring[]) => { const c = differencePieces(r, outsetUniform(acc.corridor, corridorBuffer)); return c.ok ? c.pieces : r; };
  let b1 = null;
  let wing = null;
  const wingRegion = allowedAt(ctx, acc, top2 + 4, MARGIN_LOW_M);
  if (ctx.regime === 'highrise') {
    // Preserve the established showcase-search behaviour exactly where the conservative
    // high-rise envelope already leaves room for normal concepts.
    for (const [region1, near, angles] of [[clearOf(banded), farFrontEnd(ctx, acc), roadAngleDeg(ctx).slice(0, 1)], [clearOf(reg1), acc.rampTop, undefined]] as const) {
      if (!region1.length) continue;
      for (const [d, minL] of [[18, 26], [16, 24], [14, 22]] as const) {
        b1 = fitRect(region1, { depth_m: d, minLength_m: minL, maxLength_m: 44, near, stepM: 1, ...(angles ? { anglesDeg: [...angles] } : {}) });
        if (b1) break;
      }
      if (b1) break;
    }
    if (b1) wing = rearWing(b1.ring, wingRegion, frontPoint(ctx));
  } else {
    // On a small low-rise plot, do not accept the first bar if it consumes the whole depth
    // and leaves no wing; continue to smaller genuine L-shaped fallbacks.
    for (const [region1, near, angles] of [[clearOf(banded), farFrontEnd(ctx, acc), roadAngleDeg(ctx).slice(0, 1)], [clearOf(reg1), acc.rampTop, undefined]] as const) {
      if (!region1.length) continue;
      for (const [d, minL] of [[18, 26], [16, 24], [14, 22], [12, 22], [12, 18]] as const) {
        const bar = fitRect(region1, { depth_m: d, minLength_m: minL, maxLength_m: minL === 18 ? 18 : 44, near, stepM: 1, ...(angles ? { anglesDeg: [...angles] } : {}) });
        if (!bar) continue;
        const candidateWing = rearWing(bar.ring, wingRegion, frontPoint(ctx), true);
        if (candidateWing) {
          b1 = bar;
          wing = candidateWing;
          break;
        }
      }
      if (b1) break;
    }
  }
  if (!b1 || !wing) return null;
  const levels: ConceptPlan["levels"] = [];
  for (let k = 0; k < storeys; k++) levels.push({ use: k === 0 ? "lobby" : "residential", f2f_m: F2F, pieces: k < n2 ? [union([b1.ring, wing.ring], frameFor(ctx.contracted))[0]!] : [b1.ring] });
  const core = fitRect([b1.ring], { depth_m: 9, minLength_m: 12, maxLength_m: 12, near: b1.centre, stepM: 1 });
  return {
    id: "concept-A", label: "A · L-shaped block: the taller bar on the main road, a lower wing behind", levels, roofCore: core?.ring ?? null,
    saleableShare: 0.74, unitMix: MIX_A, basementLevels: lv,
    notes: [`Front bar: ${storeys} storeys, ${Math.round(b1.length_m)} × ${Math.round(b1.depth_m)} m, long face to the main road. Rear wing: ${n2} storeys, ${Math.round(wing.l)} × ${Math.round(wing.w)} m, attached at one end so the plan is an L.`],
  };
}

function* slabPlans(ctx: SiteContext, acc: Access | null, storeys: number): Generator<ConceptPlan> {
  const roofDeck = storeys * F2F;
  const band = frontBand(ctx, 12 + 8 + 17);
  const full = allowedAt(ctx, acc, roofDeck + 4, MARGIN_LOW_M);
  // Prefer the main road's frontage; when the entrance is too far from it, build beside the ramp.
  const banded = band ? intersection(full, [band], frameFor(ctx.contracted)) : [];
  // Priority is preserved, but geometry alone must not select the winner: tallest()
  // tries both basement variants and physical parking before accepting a candidate.
  for (const templates of [[[17, 28, 95], [15, 28, 95], [13, 28, 95]], [[12, 24, 24], [10, 20, 20], [10, 18, 18]]] as const) {
    for (const [region, near] of [[banded, frontPoint(ctx)], [full, acc?.rampTop ?? frontPoint(ctx)]] as const) {
      if (!region.length) continue;
      for (const [depth, minLength, maxLength] of templates) {
        if (ctx.expired()) return;
        const rect = fitRect(region, { depth_m: depth, minLength_m: minLength, maxLength_m: maxLength, near, stepM: depth < 13 ? 0.5 : 1 });
        if (!rect) continue;
        const levels: ConceptPlan["levels"] = [];
        for (let k = 0; k < storeys; k++) levels.push({ use: k === 0 ? "lobby" : "residential", f2f_m: F2F, pieces: [rect.ring] });
        const core = fitRect([rect.ring], { depth_m: 9, minLength_m: 12, maxLength_m: 12, near: rect.centre, stepM: 1 });
        yield {
          id: "concept-B", label: "B · Linear slab along the main road, compact units", levels, roofCore: core?.ring ?? null,
          saleableShare: 0.76, unitMix: MIX_B, basementLevels: 1,
          notes: [`Slab ${storeys} storeys; plate ${Math.round(rect.length_m)} × ${Math.round(rect.depth_m)} m, prismatic, long face to the main road.`],
        };
      }
    }
  }
}

export function planB(ctx: SiteContext, acc: Access | null, storeys: number, lv: 1 | 2 = 1): ConceptPlan | null {
  const p = slabPlans(ctx, acc, storeys).next().value;
  return p ? { ...p, basementLevels: lv } : null;
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;
const plateArea = (p: DesignInput["plates"][number]) => Math.abs(netArea([p.polygon.outer as Ring]));

function scaledUnits(units: DesignInput["units"], ratio: number): DesignInput["units"] {
  if (units.count === null) return units;
  const count = units.count === 0 ? 0 : Math.max(1, Math.floor(units.count * ratio));
  if (!units.mix) return { ...units, count };
  const scaled = units.mix.map((m) => ({ area_m2: m.area_m2, exact: m.count * ratio, count: Math.floor(m.count * ratio) }));
  let remaining = count - scaled.reduce((s, m) => s + m.count, 0);
  const order = scaled.map((m, i) => [i, m.exact - m.count] as const).sort((a, b) => b[1] - a[1]).map(([i]) => i);
  for (let k = 0; remaining > 0 && order.length; k = (k + 1) % order.length) {
    scaled[order[k]!]!.count++;
    remaining--;
  }
  return { ...units, count, mix: scaled.map(({ area_m2, count: n }) => ({ area_m2, count: n })) };
}

/**
 * A lower variant of a fitting design, used only when the presets otherwise leave a single
 * buildable option. The footprint and already validated vehicle/parking layout are unchanged;
 * removing the highest occupied storey can only relax height, floor-area and parking-demand limits.
 */
function lowerStoreyVariant(source: DesignInput): { design: DesignInput; storeys: number } | null {
  const occupiedLevels = [...new Set(source.plates.filter((p) => p.use !== "roof-structure").map((p) => p.level))].sort((a, b) => a - b);
  if (occupiedLevels.length < 2) return null;
  const removeLevel = occupiedLevels[occupiedLevels.length - 1]!;
  const removed = source.plates.filter((p) => p.use !== "roof-structure" && p.level === removeLevel);
  if (!removed.length) return null;
  const originalResidential = source.plates.filter((p) => p.use === "residential").reduce((s, p) => s + plateArea(p), 0);
  const remainingResidential = source.plates.filter((p) => p.use === "residential" && p.level !== removeLevel).reduce((s, p) => s + plateArea(p), 0);
  if (!(originalResidential > 0) || !(remainingResidential > 0)) return null;
  const drop = Math.max(...removed.map((p) => p.floorToFloor_m));
  if (!(drop > 0)) return null;
  const design = structuredClone(source);
  design.plates = design.plates.flatMap((p) => {
    if (p.use !== "roof-structure" && p.level === removeLevel) return [];
    if (p.use === "roof-structure") return [{ ...p, level: p.level - 1, bottom: { ...p.bottom, value_m: round3(p.bottom.value_m - drop) } }];
    return [p];
  });
  design.top = { ...design.top, value_m: round3(design.top.value_m - drop) };
  design.units = scaledUnits(design.units, remainingResidential / originalResidential);
  return { design, storeys: occupiedLevels.length - 1 };
}

function variantLabel(source: DesignInput, storeys: number): string {
  if (source.id === "concept-A") return `A2 · Lower ${storeys}-storey L-shaped block`;
  if (source.id === "concept-C") return `C2 · Lower ${storeys}-storey podium tower`;
  if (source.id === "concept-B") return `B2 · Lower ${storeys}-storey linear slab, compact units`;
  if (source.id === "concept-D") return `D2 · Lower ${storeys}-storey compact low-rise massing`;
  if (source.id === "concept-tower") return `T2 · Lower ${storeys}-storey maximum-yield tower`;
  return `D · Lower ${storeys}-storey variant of the fitting design`;
}

function variantId(source: DesignInput): string {
  return source.id.startsWith("concept-") ? `${source.id}2` : `${source.id}-lower`;
}

function variantForm(source: DesignInput): string {
  if (source.id === "concept-A") return "L-shaped block";
  if (source.id === "concept-C") return "podium tower";
  if (source.id === "concept-D") return "compact low-rise massing";
  if (source.id === "concept-tower") return "maximum-yield tower";
  return "linear slab";
}

/**
 * Lower-variant fallback, computed only after every real concept (including the independently
 * generated maximum-yield tower) is known. Diagnostic massing does not satisfy the two-design
 * product requirement, so it is used as a source only when no real concept fits.
 */
export function lowerVariantPart(site: SiteInput, rf: RulesFile, designs: DesignInput[], selection?: InterpretationSelection): Pick<Concepts, 'designs' | 'notes'> {
  const fittingSelection = selection ?? defaultSelection();
  const fitting = designs.filter((design) => {
    if (design.conditions?.some((c) => c.id === 'parking-failed')) return false;
    const required = parkingDemand(design, rf, selection);
    const stalls = countableStalls(design.parking);
    if (!design.parking ? required !== 0 : stalls === null || stalls < required) return false;
    const evaluated = engine.evaluate(site, design, fittingSelection);
    return !('errors' in evaluated) && !evaluated.results.some((r) => r.status === 'Fail');
  });
  const primaryFitting = fitting.filter((design) => ['concept-A', 'concept-B', 'concept-C', 'concept-tower'].includes(design.id));
  const variantSource = primaryFitting.length === 1
    ? primaryFitting[0]!
    : primaryFitting.length === 0 && fitting.length === 1
      ? fitting[0]!
      : null;
  if (!variantSource) return { designs: [], notes: [] };
  const variant = lowerStoreyVariant(variantSource);
  if (!variant) {
    return { designs: [], notes: ['Only one fitting design could be generated, and it does not leave enough residential storeys for a lower second variant.'] };
  }
  variant.design.id = variantId(variantSource);
  variant.design.label = variantLabel(variantSource, variant.storeys);
  const evaluated = engine.evaluate(site, variant.design, fittingSelection);
  if ('errors' in evaluated || evaluated.results.some((r) => r.status === 'Fail')) {
    return { designs: [], notes: ['Only one fitting design could be generated, and its lower second variant did not pass the independent rules check.'] };
  }
  const accessText = variantSource.parking
    ? 'reuses the same validated parking and ramp layout'
    : 'keeps the same no-parking massing';
  return {
    designs: [variant.design],
    notes: [`Second design option: a lower ${variant.storeys}-storey ${variantForm(variantSource)} is shown so two visibly different fitting designs can be compared. It ${accessText} and is checked independently against every rule.`],
  };
}

/**
 * Largest floor area among the preferred, fully viable presets at each height. Geometry
 * alone cannot choose a preset: try both basement variants and validated parking before
 * moving to the next candidate. This bounded search walks UP and stops at the first
 * height where every candidate fails after a passing one; it is not an exhaustive optimiser.
 */
function tallest(
  ctx: SiteContext, acc: Access, plan: (n: number, lv: 1 | 2) => ConceptPlan | null, from: number, to: number,
  candidates?: (n: number) => Iterable<ConceptPlan>,
): { built: Built; storeys: number } | null {
  let best: { built: Built; storeys: number } | null = null;
  let rejected: { built: Built; storeys: number } | null = null;
  for (let n = to; n <= from; n++) {
    if (ctx.expired()) break;
    let any = false, fits = false;
    candidate: for (const candidate of candidates ? candidates(n) : [null]) {
      for (const lv of [2, 1] as const) {
        if (ctx.expired()) return best ?? rejected;
        const p = candidate ? { ...candidate, basementLevels: lv } : plan(n, lv);
        if (!p) continue;
        fits = true;
        let built: Built;
        try { built = assemble(ctx, acc, p); } catch { continue; }
        const stalls = countableStalls(built.design.parking);
        if (!built.needsFire && (stalls === null || stalls < built.required) && (!rejected || built.gfa > rejected.built.gfa)) {
          rejected = { built: { ...built, design: retainParkingFailure(built.design, built.required) }, storeys: n };
        }
        if (!built.needsFire && ((built.required === 0 && built.design.parking === null) || (stalls !== null && stalls >= built.required))) {
          if (!best || built.gfa > best.built.gfa) best = { built, storeys: n };
          any = true;
          break candidate;
        }
      }
    }
    if (best && (!any || !fits)) break;
  }
  return best ?? rejected;
}

/** Largest compact-unit slab that is legal without any car park. This is deliberately
 * independent of ramp geometry: a zero-demand design must not shrink merely because a ramp
 * it does not need cannot fit. */
function tallestUnparkedSlab(ctx: SiteContext): ReturnType<typeof tallest> {
  let best: { built: Built; storeys: number } | null = null;
  for (let n = 3; n <= 30; n++) {
    if (ctx.expired()) break;
    let zeroAtHeight = false;
    for (const candidate of slabPlans(ctx, null, n)) {
      const built = assembleUnparked(ctx, candidate);
      if (built.required !== 0) continue;
      zeroAtHeight = true;
      if (!best || built.gfa > best.built.gfa) best = { built, storeys: n };
    }
    if (best && !zeroAtHeight) break;
  }
  return best;
}

/** A failed option never stops the search for a passing entrance/layout. Keep the
 * legacy successful path first, then bounded road-aligned retries, then diagnostics. */
function withAccessRetries(ctx: SiteContext, initial: Access | null, search: (acc: Access) => ReturnType<typeof tallest>): ReturnType<typeof tallest> {
  let rejected: ReturnType<typeof tallest> = null;
  const attempt = (acc: Access) => {
    const result = search(acc);
    if (result && !result.built.design.conditions?.some((c) => c.id === 'parking-failed')) return result;
    if (result && (!rejected || result.built.gfa > rejected.built.gfa)) rejected = result;
    return null;
  };
  if (initial) { const result = attempt(initial); if (result) return result; }
  const frontages = ctx.site.roads.filter((r) => r.publicStatus === 'public' && (r.width.value ?? 0) >= ctx.limits.drivewayTwoWay)
    .flatMap((road) => road.plotEdgeIndices.map((edge) => ({ roadId: road.id, edge, segment: ctx.contractedEdge(edge) })))
    .filter((r) => r.segment).sort((a, b) => {
      const length = (r: typeof a) => Math.hypot(r.segment![1][0] - r.segment![0][0], r.segment![1][1] - r.segment![0][1]);
      return length(b) - length(a);
    }).slice(0, 3)
    // Centre-first search can strand a ramp in the middle of a small plot. Retry a
    // bounded set of side-biased positions on the same legal frontage before giving up.
    .flatMap((frontage) => [0.5, 0.18, 0.82, 0.35, 0.65].map((t) => ({ ...frontage, t })))
    .slice(0, 8);
  for (const frontage of frontages) {
    if (ctx.expired()) break;
    let access: Access;
    try { access = planAccess(ctx, frontage); } catch { continue; }
    const result = attempt(access);
    if (result) return result;
  }
  return rejected;
}

export interface Concepts {
  designs: DesignInput[];
  notes: string[];
  /** True when the time budget ended a search early: a longer search might find larger designs. */
  stoppedEarly: boolean;
  complete: boolean;
  unplaced: string[];
}

/** The independently computable maximum-yield tower part of a generation run. */
export function maximumYieldTowerPart(site: SiteInput, rf: RulesFile, selection?: InterpretationSelection): Pick<Concepts, 'designs' | 'notes'> {
  try {
    const T = generateMaximumYieldTower(site, rf, selection);
    return T
      ? { designs: [T.design], notes: [...T.notes] }
      : { designs: [], notes: ['Maximum-yield tower: no tower with validated basement parking fits the envelope and access geometry.'] };
  } catch (e) {
    return { designs: [], notes: [`Maximum-yield tower failed: ${(e as Error).message}`] };
  }
}

/**
 * Keeps the maximum-yield design only when it has more homes than the best other design (one that
 * is not a parking failure). Otherwise it is dropped, with a note saying why.
 */
export function keepTowerIfMoreHomes(designs: DesignInput[]): { designs: DesignInput[]; note: string | null } {
  const tower = designs.find((d) => d.id === 'concept-tower');
  if (!tower) return { designs, note: null };
  const others = designs.filter((d) => d.id !== 'concept-tower' && !d.conditions?.some((c) => c.id === 'parking-failed'));
  const best = others.reduce<DesignInput | null>((b, d) => ((d.units.count ?? 0) > (b?.units.count ?? -1) ? d : b), null);
  const homes = tower.units.count ?? 0;
  if (!best || homes > (best.units.count ?? 0)) return { designs, note: null };
  return {
    designs: designs.filter((d) => d !== tower),
    note: `Maximum-yield option not shown: it gives ${homes} homes, no more than ${best.label} (${best.units.count ?? 0}).`,
  };
}

export interface GenerateConceptsOptions {
  /** Browser generation runs the tower concurrently in a second worker; tests and shell probes keep the default. */
  maximumYieldTower?: boolean;
  /** Browser generation decides the lower variant after the concurrent tower result is known. */
  lowerVariant?: boolean;
}

/** Most plot corners design generation accepts (envelope sectioning is quadratic in the corner count). */
export const MAX_DESIGN_VERTICES = 2500;

/** Default time budget for one generateConcepts call (ms). Plots with thousands of corners make single steps slow. */
export const DEFAULT_BUDGET_MS = 2000;

/**
 * `selection`: the interpretation options the designs must satisfy (absent: all, the strictest).
 * `budget_ms`: searches stop once it is used up and the result says so (`stoppedEarly`); a design
 * found before that is still valid, only a larger one might have been found with more time.
 */
export function generateConcepts(site: SiteInput, rf: RulesFile, selection?: InterpretationSelection, budget_ms: number = DEFAULT_BUDGET_MS, options: GenerateConceptsOptions = {}): Concepts {
  // A single envelope section on a plot with thousands of corners can take longer than the whole
  // budget and cannot be interrupted, so such plots get no generated designs (stated, never silent).
  if (site.plot.outer.length > MAX_DESIGN_VERTICES)
    return { designs: [], notes: [`No designs generated: the plot has ${site.plot.outer.length} corners (limit ${MAX_DESIGN_VERTICES} for design generation). The rules still evaluate any design you supply.`], stoppedEarly: false, complete: false, unplaced: [] };
  let ctx: SiteContext;
  const t0 = performance.now();
  const total = t0 + budget_ms;
  try {
    ctx = siteContext(site, rf, selection, 'highrise');
  } catch (e) {
    // e.g. the plot collapses at a tolerance bound: designs cannot be sized for a bound that is Unknown.
    return { designs: [], notes: [`No designs generated: ${(e as Error).message}`], stoppedEarly: false, complete: false, unplaced: [] };
  }
  // Each concept gets a share of what is left, so one slow concept cannot starve the others.
  let expiresAt = Infinity;
  const isExpired = () => performance.now() >= expiresAt;
  ctx.expired = isExpired;
  const stage = (share: number) => { expiresAt = Math.min(total, performance.now() + share * Math.max(0, total - performance.now())); };
  let lowriseCtx: SiteContext | null = null;
  // The high-rise envelope is conservative but valid. Use it where it leaves a normal
  // search space; low-rise relief is the fallback for small plots it would otherwise sterilise.
  const highriseGradeArea = Math.max(0, ...ctx.section(0).map((r) => netArea([r])));
  const useLowrise = highriseGradeArea < 600;
  const lowrise = () => {
    if (!useLowrise) return ctx;
    if (!lowriseCtx) {
      lowriseCtx = siteContext(site, rf, selection, 'lowrise');
      lowriseCtx.expired = isExpired;
    }
    return lowriseCtx;
  };
  const notes: string[] = [];
  const designs: DesignInput[] = [];
  let stopped = false;
  const check = (name: string) => { if (ctx.expired()) { stopped = true; notes.push(`Concept ${name}: search stopped early at the time budget (${budget_ms} ms); a longer search might find a larger design.`); } };
  // C (podium tower) leads: it is the high-rise showcase. B follows, then A (the small fallback).
  // Each concept is independent: a failure in one is a note, never a thrown error.
  stage(0.45);
  let C: ReturnType<typeof generatePodiumTower> = null;
  const rejectedC: NonNullable<ReturnType<typeof generatePodiumTower>>[] = [];
  try { C = generatePodiumTower(site, rf, ctx, (b) => { if (!rejectedC[0] || b.gfa > rejectedC[0].gfa) rejectedC[0] = b; }); } catch (e) { notes.push(`Concept C failed: ${(e as Error).message}`); }
  if (!C && rejectedC[0]) { const b = rejectedC[0]; C = { ...b, design: retainParkingFailure(b.design, b.requiredStrict) }; }
  if (C) { designs.push(C.design); notes.push(...C.notes); } else notes.push("Concept C: No podium tower both fits the envelope and has validated parking for the selected readings.");
  check("C");
  if (options.maximumYieldTower !== false && budget_ms >= 4000 && performance.now() < total - 1200) {
    const tower = maximumYieldTowerPart(site, rf, selection);
    designs.push(...tower.designs);
    notes.push(...tower.notes);
    check('T');
  }
  const layoutCtx = lowrise();
  let acc: Access | null = null;
  let accessIssue = 'No ramp and aisle layout fits the road-facing access and building envelope.';
  try {
    acc = planAccess(layoutCtx);
    notes.push(Number.isFinite(acc.clearance_m)
      ? `Entrance on ${acc.roadId}; clearance to the nearest junction/bridge-ramp point ${acc.clearance_m.toFixed(1)} m beyond the minimum, after tolerance.`
      : `Entrance on ${acc.roadId}; its location is an assumption near the middle of a road-facing edge. No junction or bridge-ramp point on record; clearance is not established.`);
  } catch (e) { accessIssue = (e as Error).message; notes.push(`Vehicle access not established: ${accessIssue}`); }
  {
    stage(0.6);
    // Build the small diagnostic before the expensive parking searches. If a slower browser
    // spends the rest of the budget on Concept A, this still gives a bounded second massing
    // whenever the conservative low-rise envelope can hold one. It stays scoped to small plots:
    // adding another massing on the established showcase sites would change their accepted results.
    const compactFallback = useLowrise ? diagnosticMassing(layoutCtx, accessIssue) : null;
    let fallbackUsed = false;
    const maxLowriseStoreys = 7; // 7 × 3 m stays below the 23 m high-rise threshold; 8 would cross it.
    const heightLimit = layoutCtx.regime === 'lowrise' ? maxLowriseStoreys : 30;
    let B = withAccessRetries(layoutCtx, acc, (a) => tallest(layoutCtx, a, (n, lv) => planB(layoutCtx, a, n, lv), heightLimit, 3, (n) => slabPlans(layoutCtx, a, n)));
    if (!B || (B.built.required === 0 && B.built.design.parking === null)) {
      const rampFree = tallestUnparkedSlab(layoutCtx);
      if (rampFree && (!B || rampFree.built.gfa > B.built.gfa)) B = rampFree;
    }
    if (B) { designs.push(B.built.design); notes.push(...B.built.notes); } else notes.push("Concept B: No height both fits the envelope and is supported by validated parking.");
    check("B");
    stage(1);
    // B may have exhausted its share; use the reserved final stage for a small
    // diagnostic instead of losing every otherwise-fitting design at that boundary.
    if (!B) {
      const diagnostic = compactFallback ? structuredClone(compactFallback) : diagnosticMassing(layoutCtx, accessIssue);
      if (diagnostic) {
        fallbackUsed = true;
        designs.push(diagnostic);
        const gradeArea = Math.max(0, ...layoutCtx.section(0).map((r) => netArea([r])));
        const envelopeArea = Math.max(0, ...layoutCtx.section(0).flatMap((r) => insetUniform(r, MARGIN_LOW_M)).map((r) => netArea([r])));
        notes.push(`Small buildable envelope: after the plot tolerance, setbacks and height planes, the largest conservative low-rise footprint at grade is about ${Math.round(gradeArea)} m². After the generator's additional ${MARGIN_LOW_M} m design clearance, about ${Math.round(envelopeArea)} m² remains. The compact diagnostic uses the largest simple piece of that envelope; this is not proof that no compliant bespoke design exists.`);
      }
    }
    const A = withAccessRetries(layoutCtx, acc, (a) => tallest(layoutCtx, a, (n, lv) => planA(layoutCtx, a, n, lv), heightLimit, 2));
    if (A) { designs.push(A.built.design); notes.push(...A.built.notes); }
    else {
      notes.push(layoutCtx.expired()
        ? `Concept A: The second L-shaped design search did not finish within the browser's ${Math.round(budget_ms / 1000)}-second design-search budget. That is a search time limit, not proof that the plot cannot fit a second design.`
        : 'Concept A: No L-shaped preset can be shown. Either the road frontage does not fit a vehicle entrance and ramp, or the conservative setback envelope does not leave separate room for the front bar, rear wing and access corridor; this is not proof that a bespoke second design cannot fit.');
      if (compactFallback && !fallbackUsed) {
        const alternative = structuredClone(compactFallback);
        alternative.id = 'concept-D';
        alternative.label = alternative.label.replace(/^B ·/, 'D ·');
        designs.push(alternative);
        notes.push('A smaller compact low-rise design is shown as the second option. It is diagnostic rather than proof that a bespoke L-shaped design cannot fit.');
      } else if (!fallbackUsed) {
        notes.push(useLowrise
          ? 'No smaller compact diagnostic fits inside the conservative envelope either; the L-shaped preset remains unavailable on this plot.'
          : 'The compact diagnostic fallback is reserved for small plots and is not offered on this larger envelope; the L-shaped preset remains unavailable on this plot.');
      }
    }
    check("A");
  }
  {
    // The maximum-yield option is only worth showing when it gives more homes than every other design.
    const kept = keepTowerIfMoreHomes(designs);
    designs.splice(0, designs.length, ...kept.designs);
    if (kept.note) notes.push(kept.note);
  }
  if (options.lowerVariant !== false) {
    const variantPart = lowerVariantPart(site, rf, designs, selection);
    designs.push(...variantPart.designs);
    notes.push(...variantPart.notes);
  }
  if (!designs.length) {
    const gradeArea = Math.max(0, ...layoutCtx.section(0).map((r) => netArea([r])));
    const envelopeArea = Math.max(0, ...layoutCtx.section(0).flatMap((r) => insetUniform(r, MARGIN_LOW_M)).map((r) => netArea([r])));
    notes.push(envelopeArea < 96
      ? `No diagnostic design is shown: after the plot tolerance, setbacks and height planes, the largest conservative buildable footprint at grade is about ${Math.round(gradeArea)} m². After the generator's additional ${MARGIN_LOW_M} m design clearance, about ${Math.round(envelopeArea)} m² remains, below its 96 m² diagnostic-plate threshold. The generator cannot show a diagnostic on these inputs; this is not proof that no compliant bespoke design exists, and it is not a parking-layout failure.`
      : 'No diagnostic design is shown: the conservative envelope has area, but no rectangular or simple envelope-shaped diagnostic plate fits inside it. The plot shape or split buildable pieces need a bespoke layout rather than a preset concept.');
  }
  for (const design of designs) {
    const failure = design.conditions?.find((c) => c.id === 'parking-failed');
    if (failure) notes.push(`${design.id}: ${failure.text}`);
  }
  return { designs, notes, stoppedEarly: stopped, complete: ctx.complete && layoutCtx.complete, unplaced: [...ctx.unplaced, ...layoutCtx.unplaced] };
}
