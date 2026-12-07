/**
 * EnvelopeSpec builder (owner: rules). Turns the setback, height-plane, overlay and fire-route
 * rules into numbers geometry can build the allowed envelope from.
 *
 * Class assumption: the envelope is for a HIGH-RISE / EXTRA-LARGE condominium (the tool's
 * purpose). That regime is stricter than the low-rise one at every edge (MR33 cl. 4: 6 m from
 * other owners' land and public roads, above and below ground), so a design inside it also
 * satisfies the low-rise distances. evaluate() still checks each design against its own class.
 */
import type { EnvelopeSpec, InterpretationSelection, RuleDef, RulesFile, SiteInput, Status } from "../../contracts/engine";
import { assumedCrownTol, plotAt } from "./model";
import { standardInputCases } from "./status";

const num = (r: RuleDef | undefined, k: string): number | null => {
  const v = r?.params[k]?.value;
  return typeof v === "number" ? v : null;
};

export const ABUTMENT_UNCERTAIN_PREFIX = "ABUTMENT UNCERTAIN:";

/** R9 building-line distance from the road line for right-of-way W (bylaw cl. 50 / MR55 cl. 41). */
export function roadSetbackFromRoadLine(r9: RuleDef, W: number): number | null {
  const u6 = num(r9, "under6_fromCentreline"), u10 = num(r9, "under10_fromCentreline");
  const f = num(r9, "from10to20_fractionOfWidth"), o20 = num(r9, "over20_fromRoadLine");
  if (u6 === null || u10 === null || f === null || o20 === null) return null;
  if (W < 6) return Math.max(0, u6 - W / 2);
  if (W < 10) return Math.max(0, u10 - W / 2);
  if (W <= 20) return f * W;
  return o20;
}

export type EnvelopeRegime = 'highrise' | 'lowrise';

export function buildEnvelope(site: SiteInput, selection: InterpretationSelection, rf: RulesFile, regime: EnvelopeRegime = 'highrise'): EnvelopeSpec {
  const rule = (id: string) => rf.rules.find((r) => r.id === id);
  const [r9, r10, r11, r14, r18, r19] = ["R9", "R10", "R11", "R14", "R18", "R19"].map(rule);
  const lowrise = regime === 'lowrise';
  const notes: string[] = lowrise ? [
    "Assumes a low-rise condominium for concept layout: private boundaries keep the conservative 3 m openings distance and road frontages keep the greater of the R9 road-line setback and the 2 m over-15 m distance.",
    "High-rise/extra-large designs must still use the stricter 6 m all-parts envelope; evaluate() checks each design against its own class.",
  ] : [
    "Assumes a high-rise / extra-large condominium: every edge keeps MR33 cl. 4's 6 m, above and below ground (basements included).",
    "Road-line setbacks (R9) are listed only where they exceed 6 m; the fire road (R14) may lie inside the setback zone.",
  ];
  const worst: Status[] = [];
  let conditional = false;

  const hr = num(r10, "highRiseAllParts");
  const nEdges = site.plot.outer.length;
  const roadOfEdge = new Map<number, SiteInput["roads"][number]>();
  for (const rd of site.roads) if (rd.publicStatus === "public") for (const e of rd.plotEdgeIndices) roadOfEdge.set(e, rd);

  const edgeSetbacks: EnvelopeSpec["edgeSetbacks"] = [];
  for (const ic of standardInputCases(["plot"])) {
    const p = plotAt(site, ic);
    if (!p.ok) {
      worst.push("Unknown");
      notes.push(`${ic.id}: ${p.reason}`);
      continue;
    }
    for (let e = 0; e < nEdges; e++) {
      const rd = roadOfEdge.get(e);
      let d = lowrise
        ? (rd ? num(r10, "aroundOver15m") ?? 0 : num(r10, "openingsHigh") ?? 0)
        : hr ?? 0;
      let ruleId = "R10";
      if (rd && r9) {
        const W = rd.width.value;
        if (W === null) {
          worst.push("Unknown");
          notes.push(`Road ${rd.id}: width unknown, so its R9 setback is unknown.`);
        } else {
          const t = rd.width.tolerance.kind === "absolute" ? rd.width.tolerance.value : W * rd.width.tolerance.value;
          // Worst setback across the width bounds (non-monotone at the 10 m and 20 m steps).
          const s = Math.max(...[W - t, W, W + t].map((w) => roadSetbackFromRoadLine(r9, w) ?? Infinity));
          if (s > d) {
            d = s;
            ruleId = "R9";
          }
        }
        if (rd.edgeProvenance.note?.startsWith(ABUTMENT_UNCERTAIN_PREFIX)) {
          worst.push("Unknown");
          notes.push(`Road ${rd.id}: abutment uncertain (${rd.edgeProvenance.note}).`);
        }
      }
      if ((lowrise ? num(r10, "openingsHigh") : hr) === null) worst.push("Unknown");
      edgeSetbacks.push({ edgeIndex: e, distance_m: d, ruleId, inputCase: ic.id });
    }
  }

  const roadHeightPlanes: EnvelopeSpec["roadHeightPlanes"] = [];
  const ratio = num(r11, "ratio");
  const dsel = selection["I-height-plane-datum"] ?? rf.interpretations.find((q) => q.id === "I-height-plane-datum")?.defaultApplicable ?? [];
  /** v2 placement: worst width bound, contracted gap, and the site-grade reading's lowering. */
  const placement = (rd: SiteInput["roads"][number]) => {
    const w = rd.width.value === null ? 0 : Math.max(0, rd.width.value - (rd.width.tolerance.kind === "absolute" ? rd.width.tolerance.value : rd.width.value * rd.width.tolerance.value));
    const o = rd.offsetFromPlotEdge;
    const gap = !o || o.value === null ? 0 : Math.max(0, o.value - (o.tolerance.kind === "absolute" ? o.tolerance.value : Math.abs(o.value) * o.tolerance.value) - (rd.offsetReference === "centreline" ? w / 2 : 0));
    // Strictest over the applicable datum readings and the crown's low bound (plane applies at
    // z - crown + lowerBy_m): site-grade reading -> lowerBy = crown; road-crown reading at its
    // lowest bound -> lowerBy = tolerance. A null crown on an unknown-status road uses the
    // rules.json assumed bound around site grade (crown 0 for geometry); otherwise no lowerBy.
    const c = site.datums.roadCrownAboveSiteGrade[rd.id];
    const known = c && c.value !== null;
    const assumed = !known ? assumedCrownTol(rf, rd.publicStatus) : null;
    if (!known && assumed === null) return { widthUsed_m: w, nearLineOffset_m: gap };
    const crown = known ? c!.value! : 0;
    const ct = known ? (c!.tolerance.kind === "absolute" ? c!.tolerance.value : Math.abs(crown) * c!.tolerance.value) : assumed!;
    const lowerBy = Math.max(dsel.includes("siteGrade") ? crown : -Infinity, dsel.includes("roadCrown") ? ct : -Infinity);
    return { widthUsed_m: w, nearLineOffset_m: gap, lowerBy_m: Number.isFinite(lowerBy) ? lowerBy : 0 };
  };
  for (const rd of site.roads) {
    if (ratio === null || rd.publicStatus !== "public") continue;
    roadHeightPlanes.push({ roadId: rd.id, ratio, datum: "roadCrown", ruleId: "R11", ...placement(rd) });
    const c = site.datums.roadCrownAboveSiteGrade[rd.id];
    if (!c || c.value === null) {
      if (assumedCrownTol(rf, "public") === null) {
        worst.push("Unknown");
        notes.push(`Road ${rd.id}: road crown level relative to site grade unknown; the plane cannot be placed.`);
      } else {
        conditional = true;
        notes.push(`Road ${rd.id}: crown not given; assumed at site grade ±${assumedCrownTol(rf, "public")} m (rules.json datums.roadCrown.publicRoad, never surveyed).`);
      }
    }
  }
  for (const rd of site.roads.filter((r) => r.publicStatus === "unknown" && r.plotEdgeIndices.length > 0)) {
    conditional = true;
    if (ratio !== null) roadHeightPlanes.push({ roadId: rd.id, ratio, datum: "roadCrown", ruleId: "R11", ...placement(rd), conditionalOnPublic: true });
    const cr = site.datums.roadCrownAboveSiteGrade[rd.id];
    if ((!cr || cr.value === null) && assumedCrownTol(rf, "unknown") === null) {
      worst.push("Unknown");
      notes.push(`Road ${rd.id}: public status and crown level unknown, and no assumed crown bound is approved; the plane cannot be placed.`);
    }
    notes.push(
      `Road ${rd.id}: public status unverified. Its plane is included at the most restrictive plausible position: abutting its edge(s), width ${rd.width.value ?? "0 (unknown)"} m, crown ${site.datums.roadCrownAboveSiteGrade[rd.id]?.value ?? "at site grade (unknown)"}. R11 is checked with and without it and capped to Conditional.`,
    );
  }
  if (dsel.includes("siteGrade"))
    notes.push(
      "I-height-plane-datum includes the site-grade reading: where the road crown is above site grade, lower each plane by that offset (plus its tolerance). evaluate() checks R11 under both readings.",
    );
  notes.push("Planes use each road's own width (stricter than MR55 cl. 45-46, which may let the wider road govern); evaluate() applies the relaxation.");

  const heightCaps: EnvelopeSpec["heightCaps"] = [];
  const av = site.overlays.aviationHeightLimit;
  // R18 is permission-based inside a safety zone, not an absolute envelope cap; evaluate() discloses the indicative height.
  if (av.state === "present") {
    conditional = true;
    notes.push("R18: inside an air navigation safety zone; aviation-authority written permission is required before construction, so the envelope is Conditional even though no absolute height cap is applied.");
  }
  const sc = site.overlays.specialControlArea;
  if (sc.state === "present" && sc.value?.maxHeight) heightCaps.push({ height: sc.value.maxHeight, ruleId: "R19" });
  for (const [o, id] of [[av, "R18"], [sc, "R19"]] as const)
    if (o.state === "unknown") {
      worst.push("Unknown");
      notes.push(`${id}: overlay not checked; height cap unknown.`);
    }

  const fw = num(r14, "roadWidth");
  const fsel = selection["I-basement-under-fire-route"] ?? ["not-allowed"];
  const fireRing = lowrise || fw === null ? null : { width_m: fw, basementBelowAllowed: fsel.length > 0 && fsel.every((o) => o === "allowed"), ruleId: "R14" };

  if (!rf.evaluatedBuildingTypes.includes(site.buildingType)) {
    worst.push("Unknown");
    notes.push(`Not evaluated for this type: setback, height and fire-route rules are encoded for ${rf.evaluatedBuildingTypes.join(", ")} only.`);
  }
  // Sources: Pass only if every contributing param is confirmed.
  // Only the parameters the envelope uses (R14: the fire-road width, not the bay sizes).
  const used = [r9, r10, r11, r18, r19].flatMap((r) => (r ? Object.values(r.params) : [])).concat(r14?.params.roadWidth ? [r14.params.roadWidth] : []);
  const unconfirmed = used.some((p) => p.provenance.verification !== "confirmed");
  if (unconfirmed) notes.push("Some envelope parameters rest on sources not yet confirmed (e.g. the aviation / special-area overlay sources): best status Conditional.");
  const status: Status = worst.includes("Unknown") ? "Unknown" : unconfirmed || conditional ? "Conditional" : "Pass";

  return {
    edgeSetbacks,
    openingDistance_m: lowrise || hr === null ? null : { value: hr, ruleId: "R10" },
    roadHeightPlanes,
    heightCaps,
    fireRing,
    status,
    notes,
  };
}
