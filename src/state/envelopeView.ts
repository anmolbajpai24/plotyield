import type { EnvelopeSpec, Height, RoadFrontage, Status } from '../contracts/engine';
import type { EnvelopeInput } from '../engine/geom';
import { formatNumber } from './format';
import type { ChecklistRow } from './viewModel';

/** Same kinds as geometry's computeEnvelope removals, plus 'opening' (listed for information; no geometry). */
export type EnvelopeConstraintKind = 'setback' | 'heightPlane' | 'heightCap' | 'fireRing' | 'opening';

/** One constraint that shapes the allowed envelope, as the panel and the map see it. */
export interface EnvelopeConstraint {
  /** Stable id `${kind}:${ruleId}`, e.g. "setback:R8", "heightPlane:R11". Key of envelopeLayers; equals geometry's constraintId. */
  id: string;
  kind: EnvelopeConstraintKind;
  ruleId: string;
  label: string;
  detail: string;
  /** Shown on the map. Display only: never feeds a rule status. */
  visible: boolean;
  /** The rule's checklist status (from engine.evaluate / the catalogue), unaffected by visibility. */
  status: Status;
  /** Geometry measurements (no status). null = not computed yet / cannot be. */
  /** Plot area minus the footprint this rule alone leaves at grade. */
  removedFootprint_m2: number | null;
  /** Prism minus the envelope with only this rule. */
  removedAlone_m3: number | null;
  /** Removed by this rule and no other: envelope(all but this) − envelope(all). */
  removedUnique_m3: number | null;
  removedNote: string | null;
  /** Space this rule alone removes (geometry), for the map's ghost. null until available. */
  removed: { bottom_m: number; top_m: number; pieces: [number, number][][] }[] | null;
  /** Why geometry could not place this constraint (e.g. unknown datum offset). */
  unknownReason: string | null;
  /** Geometry has the constraint in its output (false for 'opening', which needs a design). */
  hasGeometry: boolean;
  /**
   * Per-road part of a combined height-plane constraint: id `heightPlane:<ruleId>:<roadId>`, `partOf` is the
   * combined id. Parts have no switch of their own; `visible` mirrors the combined entry.
   */
  partOf?: string;
  roadId?: string;
  /** The part's plane applies only if its road is public (the road's public status is unknown). */
  conditionalOnPublic?: boolean;
  /** Placement notes from geometry for this part. */
  notes?: string[];
}

/** Horizontal slice of the allowed envelope, for stacked extrusion on the map. */
export interface EnvelopeSlice {
  bottom_m: number;
  top_m: number;
  datum: 'siteGrade';
  pieces: [number, number][][];
}

export interface EnvelopeView {
  /**
   * true while the geometry for the current inputs is being computed in the worker. The slices, volumes
   * and removed amounts then still describe the previous inputs, and the panel and map say so.
   */
  pending: boolean;
  /** Id of the geometry job for these inputs; the worker's answer is applied only for the latest id. */
  jobId: number;
  /** Geometry job to run in the worker; null once computed (or when computed in place). */
  job: EnvelopeInput | null;
  /** The engine's EnvelopeSpec this view was built from (for the section view). */
  spec: EnvelopeSpec;
  status: Status;
  constraints: EnvelopeConstraint[];
  /** null until geometry's slicing is wired. */
  slices: EnvelopeSlice[] | null;
  /** Raw computeEnvelope output, passed to geometry's envelopeFeatures by the map. null until wired. */
  computed: unknown | null;
  top_m: number | null;
  /** Volume of the shown (enabled) envelope and of the plot prism up to top_m. */
  envelopeVolume_m3: number | null;
  prismVolume_m3: number | null;
  plotArea_m2: number | null;
  notes: string[];
}

/** Constraint id -> visible. A missing key means visible. */
export type EnvelopeLayers = Record<string, boolean>;

const DATUM_LABEL: Record<Height['datum'], string> = { siteGrade: 'above site grade', roadCrown: 'above road crown', MSL: 'above mean sea level' };
const m = (v: number) => formatNumber(v, 'm');
const edgeList = (edges: number[]) => (edges.length === 1 ? `edge ${edges[0]! + 1}` : `edges ${edges.map((e) => e + 1).join(', ')}`);

/**
 * EnvelopeSpec -> one panel item per constraint. Uses the nominal input case for the
 * description; the expanded/contracted bounds stay in the rule's checklist cases.
 */
export function envelopeConstraints(
  spec: EnvelopeSpec,
  roads: RoadFrontage[],
  checklist: ChecklistRow[],
  layers: EnvelopeLayers,
): EnvelopeConstraint[] {
  const statusOf = (ruleId: string): Status => checklist.find((r) => r.ruleId === ruleId)?.status ?? 'Unknown';
  const titleOf = (ruleId: string) => checklist.find((r) => r.ruleId === ruleId)?.title ?? ruleId;
  const out: EnvelopeConstraint[] = [];
  const push = (id: string, kind: EnvelopeConstraintKind, ruleId: string, detail: string) =>
    out.push({
      id,
      kind,
      ruleId,
      label: `${ruleId} · ${titleOf(ruleId)}`,
      detail,
      visible: layers[id] !== false,
      status: statusOf(ruleId),
      removedFootprint_m2: null,
      removedAlone_m3: null,
      removedUnique_m3: null,
      removedNote: null,
      removed: null,
      unknownReason: null,
      hasGeometry: kind !== 'opening',
    });

  const nominal = spec.edgeSetbacks.filter((s) => s.inputCase === 'nominal');
  const setbacks = nominal.length > 0 ? nominal : spec.edgeSetbacks;
  const byRule = new Map<string, Map<number, number>>();
  for (const s of setbacks) {
    const edges = byRule.get(s.ruleId) ?? new Map<number, number>();
    edges.set(s.edgeIndex, Math.max(edges.get(s.edgeIndex) ?? 0, s.distance_m));
    byRule.set(s.ruleId, edges);
  }
  for (const [ruleId, edges] of byRule) {
    const byDistance = new Map<number, number[]>();
    for (const [e, d] of edges) byDistance.set(d, [...(byDistance.get(d) ?? []), e].sort((a, b) => a - b));
    const detail = [...byDistance.entries()].sort((a, b) => b[0] - a[0]).map(([d, es]) => `${m(d)} from ${edgeList(es)}`).join('; ');
    push(`setback:${ruleId}`, 'setback', ruleId, `Keep ${detail}`);
  }
  if (spec.openingDistance_m) {
    const o = spec.openingDistance_m;
    push(`opening:${o.ruleId}`, 'opening', o.ruleId, `Faces with windows or balconies at least ${m(o.value)} from the boundary`);
  }
  const planesByRule = new Map<string, typeof spec.roadHeightPlanes>();
  for (const p of spec.roadHeightPlanes) planesByRule.set(p.ruleId, [...(planesByRule.get(p.ruleId) ?? []), p]);
  for (const [ruleId, planes] of planesByRule) {
    const parts = planes.map((p) => {
      const name = roads.find((r) => r.id === p.roadId)?.name ?? p.roadId;
      // v2: a plane from a road whose public status is unknown applies only if the road is public.
      const conditional = (p as { conditionalOnPublic?: boolean }).conditionalOnPublic ? ` (applies only if ${name} is a public road)` : '';
      return `${formatNumber(p.ratio, 'ratio')} × distance from the far side of ${name}${conditional}`;
    });
    push(`heightPlane:${ruleId}`, 'heightPlane', ruleId, `Height ≤ ${parts.join('; ')} (measured from road crown)`);
  }
  for (const c of spec.heightCaps) {
    push(`heightCap:${c.ruleId}`, 'heightCap', c.ruleId, `Height ≤ ${m(c.height.value_m)} ${DATUM_LABEL[c.height.datum]}`);
  }
  if (spec.fireRing) {
    const f = spec.fireRing;
    push(
      `fireRing:${f.ruleId}`,
      'fireRing',
      f.ruleId,
      `${m(f.width_m)} fire-access ring around the building; basement below it ${f.basementBelowAllowed ? 'allowed' : 'not allowed'}`,
    );
  }
  return out;
}
