/**
 * 3D envelope as horizontal bands, plus what each EnvelopeSpec constraint removes.
 * Pure geometry: rules assigns every status. (GEOMETRY-DECISIONS.md, G-8.)
 *
 * Bands: heights in metres above siteGrade. Breaks every `sliceM` plus exactly at every
 * placeable height cap. Each band's footprint is the cross-section at the band's TOP, so the
 * stacked bands never exceed the true envelope (planes only tighten with height).
 *
 * Constraint keys (agreed with ui and map): `${kind}:${ruleId}`, kind ∈ setback | heightPlane |
 * heightCap | fireRing. Several spec rows with one ruleId and kind form one constraint
 * (e.g. a rule's planes from two roads). openingDistance_m is a uniform setback (kind setback).
 *
 * Datums are never assumed: a plane or cap whose offset is null is NOT PLACED; it is left out
 * of every envelope, flagged with unknownReason, and `complete` is false.
 */
import type { EnvelopeSpec } from '../../contracts/engine';
import type { XY } from './projection';
import { gridArea } from './measure';
import { differencePieces, heightPlaneZone, intersectPieces, piecesArea, setbackZone, type EdgeDistance, type RoadPlane, type Ring } from './zones';
import type { GeomError } from './validate';

export type ConstraintKind = 'setback' | 'heightPlane' | 'heightCap' | 'fireRing';

/** A road as resolved for ONE input case by the caller (rules' roadWidthAt / crownAt). */
export interface EnvelopeRoad {
  id: string;
  /** RoadFrontage.plotEdgeIndices. */
  edgeIndices: number[];
  width_m: number | null;
  /** Road crown above siteGrade at this case; null = unknown (never assumed 0). */
  crownAboveSiteGrade_m: number | null;
}

export interface EnvelopeInput {
  /** Plot outer ring at this case, EPSG:32647-local metres (SiteInput.plot.outer, or its bound). */
  ring: readonly XY[];
  spec: EnvelopeSpec;
  /** Which edgeSetbacks rows to use. Default "nominal". */
  inputCase?: string;
  roads: readonly EnvelopeRoad[];
  /** For MSL caps; null = unknown. */
  siteGradeAboveMSL_m: number | null;
  /**
   * Height-plane datum. "stricter" (rules' default for the envelope while both readings apply):
   * the plane starts at min(roadCrown, siteGrade). Others pin one reading.
   */
  planeDatum?: 'stricter' | 'roadCrown' | 'siteGrade';
  /** Constraint keys to apply to `bands`. Default: all. Removals ignore this. */
  enabled?: ReadonlySet<string>;
  /** Band height, metres. Default 3. */
  sliceM?: number;
}

export interface EnvelopeBand {
  band: number;
  base_m: number;
  top_m: number;
  datum: 'siteGrade';
  /** Simple open rings (no holes), EPSG:32647-local. */
  pieces: Ring[];
  area_m2: number;
}

export interface EnvelopeRemoval {
  key: string;
  ruleId: string;
  kind: ConstraintKind;
  enabled: boolean;
  /** null = not placed (see unknownReason). */
  footprintRemovedAtGrade_m2: number | null;
  /** Prism minus envelope with ONLY this constraint. null if not placed or no finite prism top. */
  volumeRemovedAlone_m3: number | null;
  /** envelope(all placeable but this) − envelope(all placeable). */
  volumeRemovedUnique_m3: number | null;
  /** What this constraint alone removes, banded like `bands` (bands with identical cut merged). */
  removedBands: { base_m: number; top_m: number; pieces: Ring[] }[];
  unknownReason?: string;
  /** v2: at least one plane is for a road of unknown public status; drawn (stricter), label "if public". */
  conditionalOnPublic?: boolean;
  /** Placement notes, e.g. a reading chosen by rules for an unknown value. */
  notes?: string[];
  /** Per-road part of a height-plane rule: the road, and the combined removal's key it belongs to.
   *  Key `heightPlane:<ruleId>:<roadId>`. Toggling stays on the combined key (`enabled` mirrors it). */
  roadId?: string;
  partOf?: string;
}

export interface EnvelopeResult {
  ok: true;
  sliceM: number;
  /** Top of the prism used for volumes: the height where the placed non-cap constraints leave nothing; else the highest placed cap; null if neither (within MAX_HEIGHT_M). */
  prismTop_m: number | null;
  plotArea_m2: number;
  prismVolume_m3: number | null;
  /** Bands of the ENABLED envelope. */
  bands: EnvelopeBand[];
  envelopeVolume_m3: number | null;
  removals: EnvelopeRemoval[];
  /** false if any constraint could not be placed. */
  complete: boolean;
  notes: string[];
}

/** Search limit when nothing caps the envelope. */
export const MAX_HEIGHT_M = 500;

interface Constraint {
  key: string;
  ruleId: string;
  kind: ConstraintKind;
  distances: EdgeDistance[];
  planes: RoadPlane[];
  cap: number | null;
  unknownReason?: string;
  conditionalOnPublic?: boolean;
  notes: string[];
  /** heightPlane only: the same rule split by road. */
  roadParts?: Map<string, Constraint>;
  roadId?: string;
}

function buildConstraints(input: EnvelopeInput): Constraint[] {
  const { spec, ring } = input;
  const n = ring.length;
  const inputCase = input.inputCase ?? 'nominal';
  const datumMode = input.planeDatum ?? 'stricter';
  const map = new Map<string, Constraint>();
  const get = (kind: ConstraintKind, ruleId: string) => {
    const key = `${kind}:${ruleId}`;
    let c = map.get(key);
    if (!c) map.set(key, (c = { key, ruleId, kind, distances: [], planes: [], cap: null, notes: [] }));
    return c;
  };
  const unplace = (c: Constraint, why: string) => { c.unknownReason = c.unknownReason ? `${c.unknownReason}; ${why}` : why; };

  for (const s of spec.edgeSetbacks) if (s.inputCase === inputCase) get('setback', s.ruleId).distances.push({ edgeIndex: s.edgeIndex, distanceM: s.distance_m });
  if (spec.openingDistance_m) {
    const c = get('setback', spec.openingDistance_m.ruleId);
    for (let e = 0; e < n; e++) c.distances.push({ edgeIndex: e, distanceM: spec.openingDistance_m.value });
  }
  if (spec.fireRing) {
    const c = get('fireRing', spec.fireRing.ruleId);
    for (let e = 0; e < n; e++) c.distances.push({ edgeIndex: e, distanceM: spec.fireRing.width_m });
  }
  for (const p of spec.roadHeightPlanes) {
    const parent = get('heightPlane', p.ruleId);
    if (!parent.roadParts) parent.roadParts = new Map();
    let part = parent.roadParts.get(p.roadId);
    if (!part) parent.roadParts.set(p.roadId, (part = { key: `${parent.key}:${p.roadId}`, ruleId: p.ruleId, kind: 'heightPlane', distances: [], planes: [], cap: null, notes: [], roadId: p.roadId }));
    // Everything below is recorded on both the combined rule and this road's part.
    const both = [parent, part];
    const c = {
      set conditionalOnPublic(v: boolean) { for (const x of both) x.conditionalOnPublic = v; },
      notes: { push: (m: string) => { for (const x of both) x.notes.push(m); } },
      planes: { push: (pl: RoadPlane) => { for (const x of both) x.planes.push(pl); } },
    };
    const unplacePlane = (_c: unknown, why: string) => { for (const x of both) unplace(x, why); };
    if (p.conditionalOnPublic) c.conditionalOnPublic = true;
    const road = input.roads.find((r) => r.id === p.roadId);
    if (!road) { unplacePlane(c, `road ${p.roadId} not in site.roads`); continue; }
    // v2: rules' widthUsed_m (case bound; 0 if unknown) wins over site.roads; far line = edge + nearLineOffset + width.
    const width = p.widthUsed_m ?? road.width_m;
    if (width === null) { unplacePlane(c, `road ${p.roadId} width unknown`); continue; }
    const roadWidthM = (p.nearLineOffset_m ?? 0) + width;
    // Plane zero above siteGrade: it applies at (z − offset).
    let offset = 0;
    const crown = road.crownAboveSiteGrade_m;
    if (datumMode === 'stricter' && p.lowerBy_m !== undefined) {
      // v2: lowerBy_m is relative to the road-crown plane: applies at z − crown + lowerBy_m.
      if (crown === null) { unplacePlane(c, `road ${p.roadId} crown height above site grade unknown`); continue; }
      offset = crown - p.lowerBy_m;
    } else if (datumMode !== 'siteGrade') {
      if (crown === null) {
        if (datumMode === 'stricter' && p.conditionalOnPublic) {
          // Rules' call (v2): an unknown-status road with unknown crown is placed at the site-grade reading.
          c.notes.push(`road ${p.roadId}: site-grade reading only; road-crown reading not placed (crown unknown). The crown reading could be stricter if the crown is below grade.`);
        } else { unplacePlane(c, `road ${p.roadId} crown height above site grade unknown`); continue; }
      } else offset = datumMode === 'roadCrown' ? crown : Math.min(crown, 0);
    }
    c.planes.push({ edgeIndices: road.edgeIndices, roadWidthM, ratio: p.ratio, heightOffsetM: offset });
  }
  for (const h of spec.heightCaps) {
    const c = get('heightCap', h.ruleId);
    let z: number | null = null;
    if (h.height.datum === 'siteGrade') z = h.height.value_m;
    else if (h.height.datum === 'MSL') {
      if (input.siteGradeAboveMSL_m === null) unplace(c, 'site grade above MSL unknown');
      else z = h.height.value_m - input.siteGradeAboveMSL_m;
    } else {
      const road = input.roads.find((r) => r.id === h.height.roadId);
      if (!road || road.crownAboveSiteGrade_m === null) unplace(c, `crown of road ${h.height.roadId ?? '?'} above site grade unknown`);
      else z = h.height.value_m + road.crownAboveSiteGrade_m;
    }
    if (z !== null) c.cap = c.cap === null ? z : Math.min(c.cap, z);
  }
  return [...map.values()];
}

/** Envelope of a set of placed constraints, evaluated band by band with caching. */
class Evaluator {
  private zoneCache = new Map<string, Ring[]>();
  private planeCache = new Map<string, Ring[]>();
  private footCache = new Map<string, Ring[]>();
  constructor(private ring: readonly XY[]) {}

  /** Footprint at height z (siteGrade) under constraints cs. Throws only on geometry failure. */
  footprint(cs: readonly Constraint[], z: number): Ring[] {
    const cap = Math.min(...cs.map((c) => c.cap ?? Infinity));
    if (z > cap + 1e-9) return [];
    // Cache by the effective per-edge distance vector: different constraint sets often give the same zone.
    const n = this.ring.length;
    const d = new Array<number>(n).fill(0);
    for (const c of cs) for (const x of c.distances) d[x.edgeIndex] = Math.max(d[x.edgeIndex] ?? 0, x.distanceM);
    const key = d.join(',');
    let base = this.zoneCache.get(key);
    if (!base) {
      const r = setbackZone(this.ring, d.map((distanceM, edgeIndex) => ({ edgeIndex, distanceM })));
      if (!r.ok) throw new GeometryFailure(r.error);
      this.zoneCache.set(key, (base = r.pieces));
    }
    const planes = cs.flatMap((c) => c.planes);
    if (!planes.length || !base.length) return base;
    // The same (zone, planes, z) is asked for by topOf, bandsOf and every removal: memoise it.
    const pk = planes.map((p) => `${p.edgeIndices.join('+')}:${p.roadWidthM}:${p.ratio}:${p.heightOffsetM ?? 0}`).sort().join(';');
    const fk = `${key}|${pk}|${z}`;
    const hit = this.footCache.get(fk);
    if (hit) return hit;
    const zk = `${pk}|${z}`;
    let pz = this.planeCache.get(zk);
    if (!pz) {
      const r = heightPlaneZone(this.ring, planes, z);
      if (!r.ok) throw new GeometryFailure(r.error);
      this.planeCache.set(zk, (pz = r.pieces));
    }
    const out = intersectPieces(base, pz);
    if (!out.ok) throw new GeometryFailure(out.error);
    this.footCache.set(fk, out.pieces);
    return out.pieces;
  }
}

class GeometryFailure extends Error {
  constructor(public readonly error: GeomError) { super(error.message); }
}

/** Band breaks from 0: every sliceM, plus each cap, up to `top`. */
function breaks(sliceM: number, caps: number[], top: number): number[] {
  const set = new Set<number>([0]);
  for (let z = sliceM; z < top - 1e-9; z += sliceM) set.add(Math.round(z * 1e6) / 1e6);
  for (const c of caps) if (c > 1e-9 && c < top - 1e-9) set.add(c);
  set.add(top);
  return [...set].sort((a, b) => a - b);
}

export function computeEnvelope(input: EnvelopeInput): EnvelopeResult | { ok: false; error: GeomError } {
  const sliceM = input.sliceM ?? 3;
  if (!(sliceM > 0)) throw new RangeError('sliceM must be > 0');
  try {
    return compute(input, sliceM);
  } catch (e) {
    if (e instanceof GeometryFailure) return { ok: false, error: e.error };
    throw e;
  }
}

function compute(input: EnvelopeInput, sliceM: number): EnvelopeResult {
  const all = buildConstraints(input);
  const placed = all.filter((c) => !c.unknownReason);
  const enabledSet = input.enabled;
  const isEnabled = (c: Constraint) => !enabledSet || enabledSet.has(c.key);
  const ev = new Evaluator(input.ring);
  const plotArea = gridArea(input.ring);
  const plotPieces = [input.ring.map(([x, y]) => [x, y] as XY)];
  const caps = placed.map((c) => c.cap).filter((c): c is number => c !== null);

  /** Top of an envelope built from cs: its lowest cap, else where it vanishes, else null. */
  const topOf = (cs: readonly Constraint[]): number | null => {
    const cap = Math.min(...cs.map((c) => c.cap ?? Infinity));
    if (Number.isFinite(cap)) return cap;
    if (!cs.some((c) => c.planes.length)) return null; // nothing rises: unbounded prism
    for (let z = sliceM; z <= MAX_HEIGHT_M + 1e-9; z += sliceM) if (!ev.footprint(cs, z).length) return z;
    return null;
  };

  const bandsOf = (cs: readonly Constraint[], top: number) => {
    const b = breaks(sliceM, caps, top);
    const out: EnvelopeBand[] = [];
    for (let k = 0; k + 1 < b.length; k++) {
      const pieces = ev.footprint(cs, b[k + 1]!);
      out.push({ band: k, base_m: b[k]!, top_m: b[k + 1]!, datum: 'siteGrade', pieces, area_m2: piecesArea(pieces) });
    }
    return out;
  };
  const volumeOf = (cs: readonly Constraint[], top: number | null) =>
    top === null ? null : bandsOf(cs, top).reduce((s, b) => s + b.area_m2 * (b.top_m - b.base_m), 0);

  // Prism for volumes: where the non-cap constraints close the envelope; else the highest cap.
  // (Topping it at the LOWEST cap would make every cap remove nothing.)
  const prismTop = topOf(placed.filter((c) => c.cap === null)) ?? (caps.length ? Math.max(...caps) : null);
  const notes: string[] = [
    `Bands every ${sliceM} m above siteGrade, plus breaks at each height cap; each band is drawn at its TOP cross-section, so the stack never exceeds the true envelope.`,
    'Setbacks are Euclidean distance from each plot edge segment (round at reflex corners), per rules.',
    `Height planes use the ${input.planeDatum ?? 'stricter'} datum reading; the far road edge is the full road line (conservative past the plot ends).`,
  ];

  // Enabled envelope (what the map draws).
  const enabledPlaced = placed.filter(isEnabled);
  const enabledTop = topOf(enabledPlaced);
  const drawTop = enabledTop ?? prismTop ?? (caps.length ? Math.max(...caps) : null);
  if (enabledTop === null) notes.push(drawTop === null ? 'Enabled constraints set no top; nothing to draw above grade until a cap or plane is enabled.' : `Enabled constraints set no top; drawn up to ${drawTop} m.`);
  const bands = drawTop === null ? [] : bandsOf(enabledPlaced, drawTop);
  const envelopeVolume = enabledTop === null ? null : bands.reduce((s, b) => s + b.area_m2 * (b.top_m - b.base_m), 0);

  const fullVolume = volumeOf(placed, prismTop);
  const removalOf = (c: Constraint, enabled: boolean, without: Constraint[] | null, extra: Partial<EnvelopeRemoval> = {}): EnvelopeRemoval => {
    const base = {
      key: c.key, ruleId: c.ruleId, kind: c.kind, enabled,
      ...(c.conditionalOnPublic ? { conditionalOnPublic: true } : {}),
      ...(c.notes.length ? { notes: c.notes } : {}),
      ...extra,
    };
    if (c.unknownReason)
      return { ...base, footprintRemovedAtGrade_m2: null, volumeRemovedAlone_m3: null, volumeRemovedUnique_m3: null, removedBands: [], unknownReason: c.unknownReason };
    const alone = [c];
    const atGrade = plotArea - piecesArea(ev.footprint(alone, 0));
    const removedBands: EnvelopeRemoval['removedBands'] = [];
    let aloneVol: number | null = null;
    if (prismTop !== null) {
      aloneVol = 0;
      const b = breaks(sliceM, caps, prismTop);
      for (let k = 0; k + 1 < b.length; k++) {
        const z0 = b[k]!, z1 = b[k + 1]!;
        const fp = ev.footprint(alone, z1);
        const cut = differencePieces(plotPieces, fp);
        if (!cut.ok) throw new GeometryFailure(cut.error);
        const a = piecesArea(cut.pieces);
        aloneVol += a * (z1 - z0);
        const last = removedBands[removedBands.length - 1];
        if (last && last.top_m === z0 && Math.abs(piecesArea(last.pieces) - a) < 1e-9 && last.pieces.length === cut.pieces.length) last.top_m = z1;
        else if (cut.pieces.length) removedBands.push({ base_m: z0, top_m: z1, pieces: cut.pieces });
      }
    }
    const withoutVol = prismTop === null || without === null ? null : volumeOf(without, prismTop);
    const unique = withoutVol === null || fullVolume === null ? null : withoutVol - fullVolume;
    return { ...base, footprintRemovedAtGrade_m2: atGrade, volumeRemovedAlone_m3: aloneVol, volumeRemovedUnique_m3: unique, removedBands };
  };
  const removals: EnvelopeRemoval[] = [];
  for (const c of all) {
    removals.push(removalOf(c, isEnabled(c), placed.filter((x) => x !== c)));
    // Per-road parts of a height-plane rule, after the combined entry.
    for (const part of c.roadParts?.values() ?? []) {
      // Unique = what dropping only this road's planes would give back. Needs the combined rule placed.
      let without: Constraint[] | null = null;
      if (!c.unknownReason) {
        const rest: Constraint = { ...c, planes: c.planes.filter((pl) => !part.planes.includes(pl)), roadParts: undefined };
        without = placed.map((x) => (x === c ? rest : x));
      }
      removals.push(removalOf(part, isEnabled(c), without, { roadId: part.roadId!, partOf: c.key }));
    }
  }

  if (prismTop === null) notes.push('No placeable cap and the placed constraints never close the envelope: prism volumes are null.');
  else if (!topOf(placed.filter((c) => c.cap === null)))
    notes.push(`The prism is topped by the highest cap (${prismTop} m); volumes above it are not counted.`);
  const complete = all.every((c) => !c.unknownReason);
  if (!complete) notes.push('Some constraints are NOT PLACED (unknown datum or road data); the drawn envelope omits them and may be too large.');

  return {
    ok: true,
    sliceM,
    prismTop_m: prismTop,
    plotArea_m2: plotArea,
    prismVolume_m3: prismTop === null ? null : plotArea * prismTop,
    bands,
    envelopeVolume_m3: envelopeVolume,
    removals,
    complete,
    notes,
  };
}

/** Cross-sections of the enabled envelope, for massing (GEOMETRY-DECISIONS.md, G-10). */
export interface EnvelopeSectioner {
  /** false if any constraint is NOT PLACED: a mass fitted here may still break it. */
  complete: boolean;
  unplaced: { key: string; reason: string }[];
  /** Lowest placed, enabled height cap above siteGrade; null if none. */
  capTop_m: number | null;
  /** Buildable cross-section at height z above siteGrade under every placed, enabled constraint. */
  at(z_m: number): { ok: true; pieces: Ring[] } | { ok: false; error: GeomError };
}

export function envelopeSectioner(input: EnvelopeInput): EnvelopeSectioner {
  const all = buildConstraints(input);
  const isEnabled = (c: Constraint) => !input.enabled || input.enabled.has(c.key);
  const used = all.filter((c) => !c.unknownReason && isEnabled(c));
  const ev = new Evaluator(input.ring);
  const caps = used.map((c) => c.cap).filter((c): c is number => c !== null);
  const memo = new Map<number, Ring[]>();
  return {
    complete: all.every((c) => !c.unknownReason),
    unplaced: all.filter((c) => c.unknownReason).map((c) => ({ key: c.key, reason: c.unknownReason! })),
    capTop_m: caps.length ? Math.min(...caps) : null,
    at(z) {
      const k = Math.round(z * 1e6);
      const hit = memo.get(k);
      if (hit) return { ok: true, pieces: hit };
      try {
        const pieces = used.length ? ev.footprint(used, z) : [input.ring.map(([x, y]) => [x, y] as XY)];
        memo.set(k, pieces);
        return { ok: true, pieces };
      } catch (e) {
        if (e instanceof GeometryFailure) return { ok: false, error: e.error };
        throw e;
      }
    },
  };
}
