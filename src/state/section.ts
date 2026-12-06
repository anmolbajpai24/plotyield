import type { DesignInput, EnvelopeSpec, Polygon, SiteInput, Vec2 } from '../contracts/engine';

/** A 2D section cut from the fronting road straight into the plot, in metres above site grade. */
export interface SectionModel {
  /** Name of the road the cut starts from, or null when there is no road (cut along the first edge). */
  roadName: string | null;
  /** Plot extent along the cut, metres from the fronting edge (0) inward. */
  plotDepth: number;
  levels: { id: string; label: string; kind: 'above' | 'basement'; use: string; x0: number; x1: number; z0: number; z1: number }[];
  top_m: number;
  /** Road height plane drawn as a line z = a + b·x (siteGrade), or why it is not drawn. */
  plane: { ruleId: string; a: number; b: number; conditional: boolean } | { ruleId: string; missing: string } | null;
  notes: string[];
}

const signedArea2 = (r: Vec2[]) => r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length]![1] - r[(i + 1) % r.length]![0] * p[1], 0);

export function sectionModel(site: SiteInput, design: DesignInput, spec: EnvelopeSpec | null): SectionModel {
  const ring = site.plot.outer;
  const road = site.roads.find((r) => r.plotEdgeIndices.length > 0) ?? null;
  const e = road?.plotEdgeIndices[0] ?? 0;
  const a = ring[e]!, b = ring[(e + 1) % ring.length]!;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u: Vec2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const orient = Math.sign(signedArea2(ring)) || 1;
  const n: Vec2 = [-orient * u[1], orient * u[0]]; // inward normal of the fronting edge
  const t = (p: Vec2) => (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1];
  const extent = (poly: Polygon): [number, number] => {
    const ts = poly.outer.map(t);
    return [Math.min(...ts), Math.max(...ts)];
  };
  const notes: string[] = [];
  const [p0, p1] = extent(site.plot);
  if (p0 < -0.01) notes.push('The plot reaches behind the fronting edge line; the section starts at that edge.');

  const levels: SectionModel['levels'] = [];
  for (const p of design.plates) {
    if (p.bottom.datum !== 'siteGrade') {
      notes.push(`Level ${p.level} is not measured from site grade and is not drawn.`);
      continue;
    }
    const [x0, x1] = extent(p.polygon);
    levels.push({ id: p.id, label: p.level === 0 ? 'G' : String(p.level), kind: 'above', use: p.use, x0, x1, z0: p.bottom.value_m, z1: p.bottom.value_m + p.floorToFloor_m });
  }
  for (const bm of design.basements) {
    const [x0, x1] = extent(bm.polygon);
    levels.push({ id: bm.id, label: `B${-bm.level}`, kind: 'basement', use: bm.use, x0, x1, z0: bm.floor.value_m, z1: bm.floor.value_m + bm.clearHeight_m });
  }

  let plane: SectionModel['plane'] = null;
  const hp = road && spec?.roadHeightPlanes.find((h) => h.roadId === road.id);
  if (hp) {
    const crown = site.datums.roadCrownAboveSiteGrade[road!.id]?.value ?? null;
    const width = hp.widthUsed_m ?? road!.width.value;
    if (crown === null) plane = { ruleId: hp.ruleId, missing: 'road crown height above site grade is not known' };
    else if (width === null || width === undefined) plane = { ruleId: hp.ruleId, missing: 'road width is not known' };
    else
      plane = {
        ruleId: hp.ruleId,
        a: hp.ratio * ((hp.nearLineOffset_m ?? 0) + width) + crown - (hp.lowerBy_m ?? 0),
        b: hp.ratio,
        conditional: Boolean(hp.conditionalOnPublic),
      };
  }
  return { roadName: road ? (road.name ?? road.id) : null, plotDepth: Math.max(p1, 0), levels, top_m: design.top.value_m, plane, notes };
}
