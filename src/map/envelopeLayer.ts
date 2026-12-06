/**
 * Allowed envelope -> GeoJSON for MapLibre fill-extrusion (stacked horizontal bands).
 *
 * Input is the store's EnvelopeView (gm-ui) whose slices/removed pieces come from geometry in the
 * contract frame (EPSG:32647-local, metres from site.frame.originUtm). Rings are converted with
 * geometry's fromUtm, closed for GeoJSON, never reordered or repaired.
 *
 * Piece format is normalised defensively: rings are classified by signed area (outer = positive,
 * hole = negative, the convention geometry emits; see GEOMETRY-DECISIONS) and each hole is
 * attached to the outer that contains it. So both "list of simple polygons" and
 * "[outer, ...holes]" inputs render correctly.
 *
 * Colours come only from status (never from geometry numbers). Conditional/Unknown never use
 * pass styling.
 */
import type { LocalFrame, Status } from '../contracts/engine';
import { fromUtm } from '../engine/geom';
import type { EnvelopeView } from '../state/envelopeView';

export const STATUS_COLOUR: Record<Status, string> = {
  Pass: '#2f8f5b',
  Conditional: '#d08a00',
  Unknown: '#8a94a0',
  Fail: '#c0392b',
};
export const GHOST_COLOUR = '#d0021b';
/** Space removed only if a road of unknown public status is public: dashed outline, amber, never solid red. */
export const CONDITIONAL_GHOST_COLOUR = '#e67e00';

type XY = [number, number];
type Ring = XY[];

const signedArea = (r: Ring) => r.reduce((a, p, i) => a + (p[0] * r[(i + 1) % r.length]![1] - r[(i + 1) % r.length]![0] * p[1]), 0) / 2;

function pointInRing([x, y]: XY, r: Ring): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const open = (r: Ring): Ring => (r.length > 1 && r[0]![0] === r[r.length - 1]![0] && r[0]![1] === r[r.length - 1]![1] ? r.slice(0, -1) : r);

/* ------------------------------------------------------------ cheap content keys (no serialising) */
const ids = new WeakMap<object, number>();
let nextId = 0;
/** Stable small id per object identity: a changed reference means possibly changed content, an unchanged one never does. */
export const idOf = (o: object | null | undefined): number => (o ? (ids.get(o) ?? (ids.set(o, ++nextId), nextId)) : 0);

/** Key for the envelope source: equal keys draw identical features. Uses geometry's own arrays by identity. */
export function envelopeKey(env: EnvelopeView | null, frame: LocalFrame | null, highlightedId: string | null): string {
  if (!env || !frame) return 'none';
  return [
    idOf(frame), env.status, highlightedId ?? '', idOf(env.slices),
    env.constraints.map((c) => `${c.id}:${c.visible ? 1 : 0}:${idOf(c.removed)}`).join(','),
  ].join('|');
}

/** Rings (any grouping) -> polygons as [outer, ...holes], by orientation and containment. */
export function groupRings(rings: Ring[]): Ring[][] {
  const rs = rings.map(open).filter((r) => r.length >= 3);
  const outers = rs.filter((r) => signedArea(r) > 0).map((r) => [r]);
  // If a producer emits everything clockwise, treat the largest |area| rings as outers instead of dropping them.
  if (outers.length === 0) return rs.map((r) => [r]);
  for (const h of rs.filter((r) => signedArea(r) < 0)) {
    const owner = outers.find((o) => pointInRing(h[0]!, o[0]!));
    if (owner) owner.push(h);
    else outers.push([h]); // orphan CW ring: render it as its own solid rather than lose it
  }
  return outers;
}

export function toLngLat(frame: LocalFrame, ring: Ring): [number, number][] {
  const [ox, oy] = frame.originUtm;
  const ll = ring.map(([x, y]) => [...fromUtm([ox + x, oy + y])] as [number, number]);
  return [...ll, ll[0]!];
}

/** Flattens either [x,y][][] (rings) or [x,y][][][] (pieces of rings) into a ring list. */
function ringsOf(pieces: unknown): Ring[] {
  if (!Array.isArray(pieces) || pieces.length === 0) return [];
  const first = pieces[0] as unknown[];
  const isRingList = Array.isArray(first) && Array.isArray(first[0]) && typeof (first[0] as unknown[])[0] === 'number';
  return isRingList ? (pieces as Ring[]) : (pieces as Ring[][]).flat();
}

export interface EnvelopeFeatureProps {
  kind: 'envelope' | 'removed';
  constraintId: string | null;
  ruleId: string | null;
  base: number;
  top: number;
  colour: string;
  highlighted: boolean;
  /** Removed space that applies only if the road is public (per-road R11 part). */
  conditional: boolean;
}

export function envelopeToGeoJSON(
  env: EnvelopeView | null,
  frame: LocalFrame | null,
  highlightedId: string | null,
): GeoJSON.FeatureCollection<GeoJSON.Polygon, EnvelopeFeatureProps> {
  const features: GeoJSON.Feature<GeoJSON.Polygon, EnvelopeFeatureProps>[] = [];
  if (!env || !frame) return { type: 'FeatureCollection', features };
  const push = (rings: Ring[], props: EnvelopeFeatureProps) => {
    for (const poly of groupRings(rings)) {
      features.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: poly.map((r) => toLngLat(frame, r)) } });
    }
  };
  // Stacked bands with identical footprints draw as one taller band (fewer features, same picture).
  const merged: { bottom_m: number; top_m: number; pieces: unknown }[] = [];
  for (const s of env.slices ?? []) {
    const prev = merged[merged.length - 1];
    if (prev && prev.top_m === s.bottom_m && JSON.stringify(prev.pieces) === JSON.stringify(s.pieces)) prev.top_m = s.top_m;
    else merged.push({ bottom_m: s.bottom_m, top_m: s.top_m, pieces: s.pieces });
  }
  for (const s of merged) {
    push(ringsOf(s.pieces), {
      kind: 'envelope', constraintId: null, ruleId: null, base: s.bottom_m, top: s.top_m, colour: STATUS_COLOUR[env.status], highlighted: false, conditional: false,
    });
  }
  // Per-road parts (partOf) carry the same space as their combined constraint, split by road. When
  // parts exist, draw only the parts, so nothing is drawn twice and conditional roads are separable.
  const combinedWithParts = new Set(env.constraints.filter((c) => c.partOf).map((c) => c.partOf));
  for (const c of env.constraints) {
    if (combinedWithParts.has(c.id)) continue;
    const parent = c.partOf ?? c.id;
    const showGhost = !c.visible || c.id === highlightedId || parent === highlightedId;
    if (!showGhost || !c.removed) continue;
    const conditional = !!c.conditionalOnPublic;
    for (const band of c.removed) {
      push(ringsOf(band.pieces), {
        kind: 'removed', constraintId: c.id, ruleId: c.ruleId, base: band.bottom_m, top: band.top_m,
        colour: conditional ? CONDITIONAL_GHOST_COLOUR : GHOST_COLOUR, highlighted: c.id === highlightedId || parent === highlightedId, conditional,
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

/** One-line legend for the map status box. */
export function envelopeLegend(env: EnvelopeView | null): string | null {
  if (!env) return null;
  if (!env.slices) return `Envelope: ${env.status}. 3D bands appear once geometry slicing is connected.`;
  const hidden = env.constraints.filter((c) => !c.visible).map((c) => c.ruleId);
  return (
    `Envelope: ${env.status}${env.top_m != null ? `, top ${env.top_m.toFixed(1)} m above site grade` : ''}. ` +
    `Stepped: each band is drawn at its upper section (conservative).` +
    (hidden.length ? ` Hidden for comparison (statuses unchanged): ${hidden.join(', ')}; red = space they remove.` : '') +
    (env.constraints.some((c) => c.partOf && c.conditionalOnPublic && c.removed?.length) ? ' Dashed amber = space removed only if a road of unknown public status is public.' : '')
  );
}
