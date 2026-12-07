/**
 * Maximum-yield tower with basement parking. The generator searches the envelope and then
 * keeps the tallest/largest design whose complete rules-engine evaluation has no Fail.
 * Parking is counted only through the physical multi-level basement validator.
 */
import type { DesignInput, InterpretationSelection, RulesFile, SiteInput } from "../../contracts/engine";
import { defaultSelection, engine } from "../index";
import { netArea } from "../geom";
import { fitRect, placeCore, placeRamp, stackPlates } from "../geom/massing";
import { inRing, pointSegDist } from "../rules/model";
import { allowedAt, assemble, assembleUnparked, planAccess, siteContext, MARGIN_M, type Access, type Built, type ConceptPlan, type SiteContext } from "./concepts";
import { countableStalls } from "./parking";
import type { Ring, XY } from "../geom";

/** Phase timings of the last tower search (ms), for performance diagnostics (and the perf tests) only. */
export const TOWER_PROFILE = { scan_ms: 0, scanAssembles: 0, search_ms: 0, assembles: 0, assemble_ms: 0, evaluates: 0, evaluate_ms: 0 };
const timed = <T>(key: 'assemble' | 'evaluate', f: () => T): T => {
  const t0 = performance.now();
  try { return f(); } finally {
    TOWER_PROFILE[`${key}_ms`] += performance.now() - t0;
    if (key === 'assemble') TOWER_PROFILE.assembles++; else TOWER_PROFILE.evaluates++;
  }
};

const F2F = 3;
const MAX_STOREYS = 35;
const MIN_PLATE_M2 = 180;

type Ranked = {
  design: DesignInput;
  built: Built;
  floorArea_m2: number;
  /** Above-ground residential floor area: the objective (parking never counts). */
  aboveGround_m2: number;
  storeys: number;
  basementLevels: number;
  stoppedBy: string | null;
  notes: string[];
};

const biggest = (rs: readonly Ring[]): Ring | null => rs.length ? rs.reduce((a, b) => (netArea([b]) > netArea([a]) ? b : a)) : null;
const degNorm = (a: number) => {
  let x = ((a % 180) + 180) % 180;
  if (x > 90) x -= 180;
  return x;
};
const degOf = (u: XY) => (Math.atan2(u[1], u[0]) * 180) / Math.PI;

function redirectAccess(ctx: SiteContext, acc: Access, angleDeg: number, offset_m: number): Access | null {
  const a = (angleDeg * Math.PI) / 180;
  const u: XY = [Math.cos(a), Math.sin(a)];
  const v: XY = [-u[1], u[0]];
  let top: XY = [acc.rampTop[0] + v[0] * offset_m, acc.rampTop[1] + v[1] * offset_m];
  const width = acc.rampWidth_m;
  const length = 21;
  let r1 = placeRamp(ctx.contracted, top, u, width, length);
  const need = ctx.limits.landingLength; // R22's entrance clearance is the same 6 m dimension in rules.json.
  for (let k = 0; k < 4; k++) {
    const nearest = Math.min(...r1.ring.map((p, i) => pointSegDist(acc.entrance, p, r1.ring[(i + 1) % r1.ring.length]!)));
    if (nearest >= need) break;
    top = [top[0] + acc.inward[0] * (need - nearest + 0.05), top[1] + acc.inward[1] * (need - nearest + 0.05)];
    r1 = placeRamp(ctx.contracted, top, u, width, length);
  }
  const nearest = Math.min(...r1.ring.map((p, i) => pointSegDist(acc.entrance, p, r1.ring[(i + 1) % r1.ring.length]!)));
  if (nearest + 1e-6 < need || !r1.insidePlot) return null;
  const r2 = placeRamp(ctx.contracted, r1.foot, u, width, length);
  const corridor = placeRamp(ctx.contracted, top, u, width + 1, length);
  return {
    ...acc,
    rampTop: top,
    rampDir: u,
    ramp1: { ring: r1.ring, foot: r1.foot },
    ramp2: { ring: r2.ring, foot: r2.foot },
    corridor: corridor.ring,
    landing: undefined,
  };
}

function envelopeAngles(region: readonly Ring[]): number[] {
  const r = biggest(region);
  if (!r) return [];
  const edges: { a: number; l: number }[] = [];
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    edges.push({ a: degNorm((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI), l: Math.hypot(q[0] - p[0], q[1] - p[1]) });
  }
  edges.sort((a, b) => b.l - a.l);
  const out: number[] = [];
  for (const e of edges) {
    if (!out.some((a) => Math.abs(a - e.a) < 4)) out.push(e.a);
    if (out.length >= 3) break;
  }
  return out;
}

function towerLevels(ctx: SiteContext, acc: Access): Ring[][] {
  const grade = allowedAt(ctx, acc, F2F, MARGIN_M);
  const footprint = biggest(grade);
  if (!footprint) return [];
  const sectioner = {
    complete: ctx.complete,
    unplaced: ctx.unplaced.map((reason) => ({ key: reason, reason })),
    capTop_m: null,
    at: (z: number) => ({ ok: true as const, pieces: allowedAt(ctx, acc, z, MARGIN_M) }),
  };
  const stacked = stackPlates(sectioner, {
    footprint,
    storeys: Array(MAX_STOREYS).fill(F2F),
    mode: "clip",
    minPlateArea_m2: MIN_PLATE_M2,
    roofExtra_m: 0,
  });
  const rings = stacked.levels.map((l) => biggest(l.pieces)).filter((r): r is Ring => r !== null);
  while (rings.length && !placeCore(rings, 6, 8)) rings.pop();
  return rings.map((r) => [r]);
}

function towerPlan(_ctx: SiteContext, _acc: Access, pieces: Ring[][], storeys: number, basementLevels: number): ConceptPlan | null {
  const rings = pieces.slice(0, storeys).map((p) => p[0]!).filter(Boolean);
  if (rings.length < 2) return null;
  const core = placeCore(rings, 6, 8);
  if (!core) return null;
  return {
    id: "concept-tower",
    label: "Maximum-yield tower with basement parking",
    levels: rings.map((r, i) => ({ use: i === 0 ? "lobby" : "residential", f2f_m: F2F, pieces: [r] })),
    roofCore: core.ring as Ring,
    saleableShare: 0.72,
    unitMix: [{ area_m2: 85, share: 0.6 }, { area_m2: 120, share: 0.4 }],
    basementLevels,
    basementUnderFootprint: true,
    notes: [
      `Tower plates step with the height-plane envelope; largest ground plate ${Math.round(netArea([rings[0]!]))} m².`,
      "Basement parking uses a two-lane switchback ramp with turning landings; the physical layout is validated as one multi-level system.",
    ],
  };
}

/** Above-ground residential floor area of a design (plates in residential use; parking and roof excluded). */
export function aboveGroundResidential(d: DesignInput): number {
  return (d.plates ?? []).filter((p) => p.use === "residential" && p.level >= 0).reduce((s, p) => s + netArea([p.polygon.outer as Ring]), 0);
}

function planArea(ev: ReturnType<typeof engine.evaluate>): number {
  return "areas" in ev ? Math.max(0, ...ev.areas.filter((a) => a.id === "planGFA").map((a) => a.value_m2 ?? 0)) : 0;
}

/** Most basement levels a tower may use (brief: up to five, under the footprint). */
const MAX_BASEMENT_LEVELS = 5;

/**
 * Validated stall capacity of 1..5 basement levels for one access layout. The basement sits under
 * the tower footprint and its ramps follow the access, so its capacity does not depend on the
 * tower's height: it is computed once per footprint, not per height candidate. Index = levels.
 */
function basementCapacity(ctx: SiteContext, acc: Access, pieces: Ring[][]): number[] {
  const caps = [0];
  for (let k = 1; k <= MAX_BASEMENT_LEVELS; k++) {
    const plan = towerPlan(ctx, acc, pieces, Math.min(2, pieces.length), k);
    let stalls = caps[k - 1]!;
    if (plan) {
      try {
        const built = timed('assemble', () => assemble(ctx, acc, plan));
        stalls = Math.max(stalls, countableStalls(built.design.parking) ?? 0);
      } catch {
        // this level count does not fit; capacity stays at the shallower count
      }
    }
    caps.push(stalls);
  }
  return caps;
}

/** Why one height fails, in plain words with numbers; null when it fits. */
type HeightOutcome = { candidate: Ranked | null; reason: string | null };

function plainRule(ruleId: string, title: string): string {
  return ruleId === "R4" ? "FAR 8 (R4)"
    : ruleId === "R11" ? "the height limit from the road (R11)"
      : ruleId === "R13" ? "the road width needed for a building this size (R13)"
        : ruleId === "R14" ? "fire-engine access (R14)"
          : ruleId === "R10" ? "distance from the plot boundaries (R10)"
            : `${title} (${ruleId})`;
}

function evaluatedCandidate(ctx: SiteContext, acc: Access, pieces: Ring[][], storeys: number, caps: number[]): HeightOutcome {
  const plan1 = towerPlan(ctx, acc, pieces, storeys, 1);
  if (!plan1) return { candidate: null, reason: null };
  // Cheap check first: demand of the massing without its car park is a lower bound of the real demand.
  const lower = assembleUnparked(ctx, plan1).required;
  const capacity = caps[MAX_BASEMENT_LEVELS]!;
  if (lower > capacity) {
    return { candidate: null, reason: `parking (R20): ${storeys} storeys need ${lower} spaces, but ${MAX_BASEMENT_LEVELS} basement levels under the footprint fit ${capacity}` };
  }
  let reason: string | null = null;
  const start = Math.max(1, caps.findIndex((c, i) => i > 0 && c >= lower));
  for (let levels = start; levels <= MAX_BASEMENT_LEVELS; levels++) {
    const plan = towerPlan(ctx, acc, pieces, storeys, levels);
    if (!plan) return { candidate: null, reason };
    let built: Built;
    try {
      built = timed('assemble', () => assemble(ctx, acc, plan));
    } catch (e) {
      reason = `the basement layout: ${(e as Error).message}`;
      continue;
    }
    const validStalls = countableStalls(built.design.parking) ?? 0;
    if (validStalls < built.required) {
      reason = `parking (R20): ${storeys} storeys need ${built.required} spaces, but ${levels} basement levels under the footprint fit ${validStalls}`;
      continue;
    }
    const ev = timed('evaluate', () => engine.evaluate(ctx.site, built.design, ctx.selection ?? defaultSelection()));
    const fail = "results" in ev ? ev.results.find((r) => r.status === "Fail") : null;
    if (!("results" in ev) || fail) {
      reason = fail ? `${plainRule(fail.ruleId, fail.title)}: at ${storeys} storeys, ${fail.summary}` : "the plot geometry could not be evaluated";
      continue;
    }
    return {
      candidate: { design: built.design, built, floorArea_m2: planArea(ev), aboveGround_m2: aboveGroundResidential(built.design), storeys, basementLevels: levels, stoppedBy: null, notes: built.notes },
      reason: null,
    };
  }
  return { candidate: null, reason };
}

/** Generate the best no-Fail tower for this site, or null when no validated basement tower fits. */
export function generateMaximumYieldTower(site: SiteInput, rf: RulesFile, selection?: InterpretationSelection): Ranked | null {
  const ctx = siteContext(site, rf, selection, "highrise");
  const baseAccess = planAccess(ctx);
  const grade = allowedAt(ctx, baseAccess, F2F, MARGIN_M);
  const angles = envelopeAngles(grade);
  const fit = fitRect(grade, { depth_m: 12, minLength_m: 24, stepM: 1 });
  const norm360 = (a: number) => {
    let x = ((a % 360) + 360) % 360;
    if (x > 180) x -= 360;
    return x;
  };
  const angleDiff = (a: number, b: number) => Math.abs(norm360(a - b));
  const heuristic = [degOf(baseAccess.rampDir), degOf(baseAccess.inward), ...(fit ? [fit.angleDeg + 90, fit.angleDeg] : []), ...angles.flatMap((a) => [a, a + 90])];
  const grid = Array.from({ length: 12 }, (_, i) => -180 + i * 30);
  const directions: number[] = [];
  for (const a of [...heuristic, ...grid].map(norm360)) if (!directions.some((d) => angleDiff(d, a) < 4)) directions.push(a);

  type AccessCase = { acc: Access; pieces: Ring[][]; stalls: number; direction: number; offset: number; caps?: number[] };
  const cases: AccessCase[] = [];
  for (const k of Object.keys(TOWER_PROFILE) as (keyof typeof TOWER_PROFILE)[]) TOWER_PROFILE[k] = 0;
  const tScan = performance.now();
  // Ramp-direction scan, once per site: rank each access layout by the validated stalls of ONE
  // basement level (a cheap proxy for its basement capacity), then measure the full five-level
  // capacity only for the best few.
  for (const direction of directions) {
    for (const offset of [-8, 0, 8]) {
      const acc = redirectAccess(ctx, baseAccess, direction, offset);
      if (!acc) continue;
      const pieces = towerLevels(ctx, acc);
      const ground = pieces[0]?.[0];
      if (!ground) continue;
      const rc = acc.ramp1.ring.reduce((s, p) => [s[0] + p[0] / acc.ramp1.ring.length, s[1] + p[1] / acc.ramp1.ring.length] as XY, [0, 0] as XY);
      if (!inRing(acc.ramp1.foot, ground) && !inRing(rc, ground)) continue;
      const plan = towerPlan(ctx, acc, pieces, Math.min(2, pieces.length), 1);
      if (!plan) continue;
      try {
        const built = timed('assemble', () => assemble(ctx, acc, plan));
        const stalls = countableStalls(built.design.parking) ?? 0;
        if (stalls > 0) cases.push({ acc, pieces, stalls, direction, offset });
      } catch {
        // another entrance angle may fit
      }
    }
  }
  cases.sort((a, b) => b.stalls - a.stalls);
  const shortlist = cases.slice(0, 3);
  for (const c of shortlist) c.caps = basementCapacity(ctx, c.acc, c.pieces);
  shortlist.sort((a, b) => b.caps![MAX_BASEMENT_LEVELS]! - a.caps![MAX_BASEMENT_LEVELS]!);
  TOWER_PROFILE.scan_ms = performance.now() - tScan;
  TOWER_PROFILE.scanAssembles = TOWER_PROFILE.assembles;
  const tSearch = performance.now();

  let best: Ranked | null = null;
  let chosen: AccessCase | null = null;
  let stopReason: string | null = null;
  for (const accessCase of shortlist) {
    // Bisection on height: the tallest storey count whose whole design (rules engine, every
    // rule including FAR, road width, the high-rise and extra-large triggers, and physically
    // validated basement parking of up to five levels) has no Fail. Taller designs only add
    // demand and trigger more rules, so validity is treated as monotone in height.
    let lo = 2, hi = accessCase.pieces.length;
    let local: Ranked | null = null;
    let localReason: string | null = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const outcome = evaluatedCandidate(ctx, accessCase.acc, accessCase.pieces, mid, accessCase.caps!);
      if (outcome.candidate) { local = outcome.candidate; lo = mid + 1; }
      else { hi = mid - 1; localReason = outcome.reason; }
    }
    if (local) {
      // The first height above the result is what stopped growth: give it in plain words with numbers.
      const next = local.storeys + 1;
      if (next > accessCase.pieces.length) {
        const z = next * F2F;
        const left = Math.round(netArea(allowedAt(ctx, accessCase.acc, z, MARGIN_M)));
        localReason = `the allowed building space (setbacks and the road height limit, R10/R11): at ${z} m it leaves ${left} m², less than the ${MIN_PLATE_M2} m² smallest usable floor with a core`;
      } else if (!localReason || !localReason.includes(`${next} storeys`)) {
        localReason = evaluatedCandidate(ctx, accessCase.acc, accessCase.pieces, next, accessCase.caps!).reason ?? localReason;
      }
    }
    // Objective: above-ground residential floor area (homes), never parking-included area.
    const prev = best as Ranked | null;
    if (local && (!prev || local.aboveGround_m2 > prev.aboveGround_m2)) {
      best = local;
      chosen = accessCase;
      stopReason = localReason;
    }
    if (best) break; // access cases are tried most basement capacity first
  }
  TOWER_PROFILE.search_ms = performance.now() - tSearch;
  if (!best || !chosen) return null;
  // Under the high-rise height it is not a tower: say what it is.
  const highRise = rf.rules.find((r) => r.id === "R12")?.params.highRise_m?.value;
  best.design.label = typeof highRise === "number" && best.built.height_m < highRise
    ? "Maximum-yield block with basement parking"
    : "Maximum-yield tower with basement parking";
  // Never blank: the reason the next storey up was rejected, with its numbers.
  const text = stopReason ?? `the rules check of storey ${best.storeys + 1} (no single rule was isolated)`;
  best.design.conditions = [...(best.design.conditions ?? []).filter((c) => c.id !== "stopped-by"), { id: "stopped-by", text }];
  best.stoppedBy = text;
  best.notes = [
    ...best.notes,
    `Vehicle ramp direction ${Math.round(chosen.direction)}°, offset ${chosen.offset} m from the initial entrance alignment, chosen because it gave the most validated basement stalls (${chosen.caps![MAX_BASEMENT_LEVELS]} at five levels).`,
  ];
  return best;
}
