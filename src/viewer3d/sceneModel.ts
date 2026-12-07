/**
 * The 3D viewer's boundary with the rest of the app. Everything the viewer draws for the plot,
 * the allowed envelope and the concept designs comes through buildSceneModel(), a pure function
 * of the store's published output (site draft, EnvelopeView, DesignView[]). The viewer never
 * reads engine internals, so the generator, geometry and map can change behind this boundary.
 *
 * Coordinates stay in the contract frame (EPSG:32647-local metres: x east, y north); heights are
 * metres above site grade. Rings are cleaned of a closing duplicate but never reshaped.
 */
import type { LocalFrame, Polygon, RoadFrontage, Status } from '../contracts/engine';
import type { DesignView } from '../state/designsView';
import type { EnvelopeView } from '../state/envelopeView';

export type XY = [number, number];

export interface Prism {
  outer: XY[];
  holes: XY[][];
  base: number;
  top: number;
}

export interface ScenePlate extends Prism {
  id: string;
  level: number;
  use: string;
}

export interface SceneDesign {
  id: string;
  label: string;
  /** Short name for buttons and labels: the label up to its first colon. */
  title: string;
  overall: Status;
  counts: Record<Status, number>;
  plates: ScenePlate[];
  /** Below-grade basement volumes, drawn transparently so they remain visible through the ground plane. */
  basements: ScenePlate[];
  topHeight_m: number;
  /** Plan point above which the design's label sits (centre of its highest plate). */
  labelAt: XY;
  /** Headline figures from the evaluated design, as the comparison panel shows them. */
  facts: { id: string; label: string; value: string }[];
  /** Sum of the drawn plate areas (all above-ground plates except roof structures). */
  drawnFloorArea_m2: number;
  basementLevels: number;
}

export interface SceneFrontage {
  roadId: string;
  name: string;
  a: XY;
  b: XY;
  /** Unit normal pointing out of the plot, towards the road. */
  outward: XY;
  width_m: number | null;
}

export interface SceneModel {
  frame: LocalFrame | null;
  plot: XY[] | null;
  envelope: { status: Status; bands: Prism[] } | null;
  designs: SceneDesign[];
  selectedDesignId: string | null;
  frontages: SceneFrontage[];
  centre: XY;
  /** Distance from the centre to the farthest plot corner (at least 20 m). */
  radius: number;
  /** Identity of the site: changes when a different plot is loaded, not when a corner moves a little. */
  siteKey: string;
  disabledRuleIds: string[];
  plotErrors: string[];
}

export type DesignSource = Pick<DesignView, 'id' | 'label' | 'overall' | 'counts' | 'metrics' | 'design'>;

export interface SceneInput {
  frame: LocalFrame | null;
  plot: Polygon | null;
  roads: RoadFrontage[];
  envelope: EnvelopeView | null;
  designs: DesignSource[];
  selectedDesignId: string | null;
  /** Geometry's published rejection messages; no second validator or silent repair in the viewer. */
  plotErrors: readonly string[];
}

export function signedArea(r: readonly XY[]): number {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function cleanRing(r: readonly (readonly [number, number])[]): XY[] {
  const out: XY[] = [];
  for (const [x, y] of r) {
    const last = out[out.length - 1];
    if (!last || last[0] !== x || last[1] !== y) out.push([x, y]);
  }
  const first = out[0], last = out[out.length - 1];
  if (out.length > 1 && first && last && first[0] === last[0] && first[1] === last[1]) out.pop();
  return out;
}

function pointInRing([x, y]: XY, r: readonly XY[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i]!, [xj, yj] = r[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function centroid(r: readonly XY[]): XY {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    const f = p[0] * q[1] - q[0] * p[1];
    a += f; cx += (p[0] + q[0]) * f; cy += (p[1] + q[1]) * f;
  }
  if (a === 0) {
    const n = Math.max(1, r.length);
    return [r.reduce((s, p) => s + p[0], 0) / n, r.reduce((s, p) => s + p[1], 0) / n];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

/**
 * Groups one band's rings into polygons: rings with positive signed area are outers, negative ones
 * holes of the outer that contains them (geometry's convention). If a band has no positive ring,
 * its rings are taken as outers.
 */
export function ringsToPolygons(pieces: readonly (readonly [number, number])[][]): { outer: XY[]; holes: XY[][] }[] {
  const rings = pieces.map(cleanRing).filter((r) => r.length >= 3);
  const outers = rings.filter((r) => signedArea(r) > 0);
  const holes = rings.filter((r) => signedArea(r) < 0);
  if (outers.length === 0) return holes.map((r) => ({ outer: r, holes: [] }));
  const polys = outers.map((outer) => ({ outer, holes: [] as XY[][] }));
  for (const h of holes) {
    const owner = polys.find((p) => pointInRing(h[0]!, p.outer));
    if (owner) owner.holes.push(h);
  }
  return polys;
}

function shortTitle(label: string): string {
  const i = label.indexOf(':');
  return (i > 0 ? label.slice(0, i) : label).trim();
}

function toSceneDesign(src: DesignSource): SceneDesign {
  const d = src.design;
  const plates: ScenePlate[] = [];
  for (const p of d.plates) {
    if (p.bottom.datum !== 'siteGrade') continue;
    const outer = cleanRing(p.polygon.outer);
    if (outer.length < 3) continue;
    const base = Math.max(0, p.bottom.value_m);
    plates.push({ id: p.id, level: p.level, use: p.use, outer, holes: [], base, top: base + p.floorToFloor_m });
  }
  const basements: ScenePlate[] = [];
  for (const b of d.basements) {
    if (b.floor.datum !== 'siteGrade') continue;
    const outer = cleanRing(b.polygon.outer);
    if (outer.length < 3) continue;
    basements.push({ id: b.id, level: b.level, use: 'basement', outer, holes: [], base: b.floor.value_m, top: b.floor.value_m + b.clearHeight_m });
  }
  const highest = plates.reduce<ScenePlate | null>((m, p) => (!m || p.top > m.top ? p : m), null);
  const topHeight_m = d.top.datum === 'siteGrade' ? d.top.value_m : highest?.top ?? 0;
  const drawnFloorArea_m2 = plates.filter((p) => p.use !== 'roof-structure').reduce((s, p) => s + Math.abs(signedArea(p.outer)), 0);
  const wanted = ['height', 'storeys', 'gfa', 'far', 'units'];
  const facts = wanted.flatMap((id) => src.metrics.filter((m) => m.id === id));
  return {
    id: src.id,
    label: src.label,
    title: shortTitle(src.label),
    overall: src.overall,
    counts: src.counts,
    plates,
    basements,
    topHeight_m,
    labelAt: highest ? centroid(highest.outer) : [0, 0],
    facts,
    drawnFloorArea_m2,
    basementLevels: new Set(d.basements.map((b) => b.level)).size,
  };
}

function frontagesOf(plot: XY[], roads: RoadFrontage[]): SceneFrontage[] {
  const n = plot.length;
  const ccw = signedArea(plot) > 0;
  const out: SceneFrontage[] = [];
  for (const rd of roads) {
    for (const e of rd.plotEdgeIndices) {
      const a = plot[e], b = plot[(e + 1) % n];
      if (!a || !b) continue;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      if (len === 0) continue;
      const outward: XY = ccw ? [dy / len, -dx / len] : [-dy / len, dx / len];
      out.push({ roadId: rd.id, name: rd.name ?? rd.id, a, b, outward, width_m: rd.width.value });
    }
  }
  return out;
}

/** Identity of the site for the viewer: frame origin and plot centre to the nearest 25 m. */
export function siteKeyOf(frame: LocalFrame | null, plot: Polygon | null): string {
  const origin = frame ? `${frame.originUtm[0].toFixed(0)},${frame.originUtm[1].toFixed(0)}` : 'none';
  const ring = plot ? cleanRing(plot.outer) : [];
  if (ring.length < 3) return `${origin}:none`;
  const c = centroid(ring);
  return `${origin}:${Math.round(c[0] / 25)},${Math.round(c[1] / 25)}`;
}

export function buildSceneModel(input: SceneInput): SceneModel {
  const plot = input.plot ? cleanRing(input.plot.outer) : null;
  const plotErrors = [...(input.plotErrors ?? [])];
  const validPlot = !plotErrors.length && plot && plot.length >= 3 ? plot : null;
  const centre = validPlot ? centroid(validPlot) : ([0, 0] as XY);
  const radius = validPlot ? Math.max(20, ...validPlot.map((p) => Math.hypot(p[0] - centre[0], p[1] - centre[1]))) : 100;
  const env = input.envelope;
  const bands: Prism[] = [];
  for (const s of env?.slices ?? []) {
    if (s.top_m - s.bottom_m <= 0) continue;
    for (const poly of ringsToPolygons(s.pieces)) bands.push({ ...poly, base: s.bottom_m, top: s.top_m });
  }
  const designs = validPlot ? input.designs.map(toSceneDesign).filter((d) => d.plates.length > 0) : [];
  const siteKey = siteKeyOf(input.frame, validPlot ? input.plot : null);
  return {
    frame: input.frame,
    plot: validPlot,
    envelope: env && validPlot ? { status: env.status, bands } : null,
    designs,
    selectedDesignId: designs.some((d) => d.id === input.selectedDesignId) ? input.selectedDesignId : designs[0]?.id ?? null,
    frontages: validPlot ? frontagesOf(validPlot, input.roads) : [],
    centre,
    radius,
    siteKey,
    disabledRuleIds: [...new Set((env?.constraints ?? []).filter((c) => !c.visible && c.kind !== 'opening' && !c.partOf).map((c) => c.ruleId))],
    plotErrors,
  };
}
