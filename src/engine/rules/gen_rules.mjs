// Generates src/engine/rules/rules.json (contract v1 RulesFile). Run: node src/engine/rules/gen_rules.mjs src/engine/rules/rules.json
// rules.json is generated: edit this file, not the JSON.
// Sources read 2026-12-06 by gm-rules. See NOTES in each provenance.
import { writeFileSync } from "node:fs";

/* ------------------------------------------------------------ sources */
const PLAN = "Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013)";
const PLAN_ED = "Royal Gazette vol. 130 part 41 Kor, 16 May 2556 (2013)";
const PLAN_URL = "https://drive.google.com/file/d/18fi25DtOw0jSB4JhfAClQVLF3kRzA9eP/view";
const TABLE_URL = "https://drive.google.com/file/d/1dyrwnPD7xkb5HqJSX4K2PHTDN5LTokYp/view";
const planNote =
  "Text read from BMA-published extract linked as LAW_URL by BMA GI_Platform BMAGI_Planing/MapServer/1 (Y.10 features, fetched 2026-12-05); " +
  "PDF sha256 96fd067c2cc6438c155fb954e9cb835ce126b607b24f875d5eb4657abd673280. In force: BMA service still serves the 2556 plan; draft 4th revision (Plan4BKK) excluded. Royal Gazette scan not cross-checked.";
const tableNote = "BMA summary table (TABLE_URL), sha256 71a897c5221fe0bfc81bd4619149af283ece2bf85011388bf729d2912945e10c; summary only, regulation text prevails.";

const ASA = "Association of Siamese Architects consolidated text (download.asa.or.th), read 2026-12-06";
const MR55 = "Ministerial Regulation No. 55 B.E. 2543 (2000) under the Building Control Act B.E. 2522, as amended by Nos. 58, 61, 66, 68";
const MR55_ED = "Royal Gazette vol. 117 part 75 Kor, 7 Aug 2543; amendments No. 58 (vol.120 pt.13 Kor), 61 (vol.124 pt.17 Kor), 66 (vol.133 pt.72 Kor), 68 (vol.137 pt.98 Kor, 3 Dec 2563)";
const MR55_URL = "https://download.asa.or.th/03media/04law/cba/mr/mr43-55-upd68.pdf";
const MR55_SHA = "0ad89f2d5527339bd911ef67d16a68c88270ccec3f5810ff9cea524c467f8ddb";
const MR33 = "Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69";
const MR33_ED = "Royal Gazette vol. 109 part 11, 17 Feb 2535; No. 50 vol.114 pt.67 Kor 11 Nov 2540; No. 69 vol.138 pt.38 Kor 4 Jun 2564";
const MR33_URL = "https://download.asa.or.th/03media/04law/cba/mr/mr35-33-upd69.pdf";
const MR33_SHA = "2eba308ef7a92b745eb2c753ccdfb2ed32b2083f27da027786454cb103c7d47b";
const MR7 = "Ministerial Regulation No. 7 B.E. 2517 (1974), as amended by Nos. 41 and 64";
const MR7_ED = "Royal Gazette vol. 91 part 86, 21 May 2517; No. 64 vol.129 pt.112 Kor 30 Nov 2555";
const MR7_URL = "https://download.asa.or.th/03media/04law/cba/mr/mr17-07-upd64.pdf";
const MR7_SHA = "c5e75bb9a58f7533631891da9351a7341dc0ed36a3978d7bd6c9a8695160955a";
const MR41 = "Ministerial Regulation No. 41 B.E. 2537 (1994) under the Building Control Act";
const MR41_ED = "Royal Gazette vol. 111 part 37 Kor, 31 Aug 2537";
const MR41_URL = "https://download.asa.or.th/03media/04law/cba/mr37-41.pdf";
const MR41_SHA = "97b6ab57888457f44a53d9d517d97ed8f9333a7d2eface09a4754eefe2cdde36";
const BYLAW = "Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544)";
const BYLAW_ED = "Royal Gazette vol. 118 special part 75 Ngor, 3 Aug 2544";
const BYLAW_URL = "https://download.asa.or.th/03media/04law/cba/bb/bb44-03.pdf";
const BYLAW_SHA = "00c093149488d5c36e9c772a3d22342d20f7caa2af9aa4a44505c4007cb46df5";
const NEQA = "Enhancement and Conservation of National Environmental Quality Act B.E. 2535 + MoNRE notification on projects requiring EIA";
const recall = "From memory; must be checked against the official text before any Pass.";

const conf = (clause, note = planNote) => ({ instrument: PLAN, clause, edition: PLAN_ED, url: PLAN_URL, verification: "confirmed", verifiedBy: "gm-rules", verifiedOn: "2026-12-06", note });
const planTable = (clause) => ({ instrument: PLAN + " — BMA summary table", clause, edition: PLAN_ED, url: TABLE_URL, verification: "secondary", note: tableNote });
// ASA consolidated texts: secondary until the user accepts them (or Gazette scans are checked).
const asa = (instrument, edition, url, sha, clause, note = "") => ({
  instrument, clause, edition, url, verification: "secondary", verifiedBy: "gm-rules", verifiedOn: "2026-12-06",
  note: `${ASA}; PDF sha256 ${sha}. Value quoted from the consolidated text; Royal Gazette scan not cross-checked (site blocks automated download).${note ? " " + note : ""}`,
});
const mr55 = (c, n) => asa(MR55, MR55_ED, MR55_URL, MR55_SHA, c, n);
const mr33 = (c, n) => asa(MR33, MR33_ED, MR33_URL, MR33_SHA, c, n);
const mr7 = (c, n) => asa(MR7, MR7_ED, MR7_URL, MR7_SHA, c, n);
const mr41 = (c, n) => asa(MR41, MR41_ED, MR41_URL, MR41_SHA, c, n);
const bylaw = (c, n) => asa(BYLAW, BYLAW_ED, BYLAW_URL, BYLAW_SHA, c, n);
const unv = (instrument, clause, note) => ({ instrument, clause, edition: null, url: null, verification: "unverified", note });
const p = (value, unit, provenance) => ({ value, ...(unit ? { unit } : {}), provenance });

/* ------------------------------------------------------- building types */
const ALL_TYPES = ["condominium", "rental-apartment", "hotel", "office", "retail"];
const CONDO = ["condominium"];

/* ------------------------------------------------------- area measures */
const areaMeasures = [
  { id: "plotArea", definition: "Area of the land plot used as the building site (FAR denominator; MR33 'พื้นที่ดินที่ใช้เป็นที่ตั้งอาคาร'). Value = geometry gridAreaM2 (EPSG:32647 grid); ellipsoidal area disclosed alongside (~0.009 % apart, far inside boundary tolerance).", source: planTable("note (ก) FAR definition"), includes: ["plot polygon"], excludes: [] },
  { id: "planGFA", definition: "Total floor area of all buildings on the plot for FAR and OSR under the Comprehensive Plan (พื้นที่อาคารรวม).", source: planTable("notes (ก), (ข)"), includes: ["all above-ground plates", "roof-structure plates"], excludes: ["items excluded by the selected interpretation options (balconies, parking, basements)"] },
  { id: "bcaFloorArea", definition: "Floor area (พื้นที่อาคาร) under Bangkok bylaw cl. 5(62) / MR33 cl. 1: floor area of every storey people can occupy, to the outer edge of beams/walls, INCLUDING verandas and balconies; MR33 excludes roof deck and stairs outside the roof. Used for building size class and the 1-per-120 m² parking ratio.", source: bylaw("cl. 5(62); MR33 cl. 1 'พื้นที่อาคาร'"), includes: ["all floors incl. basements", "balconies"], excludes: ["roof deck", "stairs outside roof", "parking area under I-parking-floor-area=excluded"] },
  { id: "planOpenSpace", definition: "Uncovered open space (ที่ว่างอันปราศจากสิ่งปกคลุม) on the plot, numerator of OSR.", source: planTable("note (ข) OSR definition"), includes: ["plot area not covered by building at any level"], excludes: ["area under overhangs/cantilevers", "covered driveways"] },
  { id: "bcaOpenSpace", definition: "Open space (ที่ว่าง): area free of roof or covering structure; may be ponds, pools, refuse areas or outdoor parking; includes structures ≤ 1.20 m above ground with nothing above.", source: bylaw("cl. 5(36); same definition in MR55 cl. 1 and MR33 cl. 1"), includes: ["uncovered ground", "outdoor parking", "pools", "uncovered structures ≤ 1.20 m above ground"], excludes: ["area under overhangs or any covering"] },
  { id: "footprint", definition: "Building coverage at grade (outer outline of all levels projected to ground).", source: null, includes: ["projection of all above-ground plates"], excludes: [] },
  { id: "permeableArea", definition: "Water-permeable ground for planting (พื้นที่น้ำซึมผ่านได้เพื่อปลูกต้นไม้).", source: conf("cl. 17 para. 3 (2)"), includes: ["permeableGround polygons at grade"], excludes: ["paving", "area over basements under I-permeable-over-basement=no"] },
  { id: "saleableArea", definition: "Commercial net saleable area. Never used by a legal rule.", source: null, includes: ["residential unit interiors"], excludes: ["cores", "corridors", "common areas"] },
];

/* ------------------------------------------------ interpretation questions */
const Q = (id, question, ruleIds, options, defaultApplicable, source) => ({ id, question, ruleIds, options, defaultApplicable, source });
const interpretations = [
  Q("I-gfa-balcony", "Are open balconies counted in planGFA (FAR/OSR)?", ["R4", "R6"],
    [{ id: "counted", label: "Counted", rationale: "Conservative; BCA floor-area definitions include balconies.", areaRules: [{ measure: "planGFA", include: ["balcony-open"] }] },
     { id: "excluded", label: "Excluded", rationale: "Possible plan-specific exclusion; plan definitions clause not yet read.", areaRules: [{ measure: "planGFA", exclude: ["balcony-open"] }] }],
    ["counted", "excluded"], unv(PLAN, "definitions clause (not in extract)", "Plan's own floor-area definition not yet read.")),
  Q("I-gfa-parking", "Is parking floor area (incl. ramps) counted in planGFA?", ["R4", "R6"],
    [{ id: "counted", label: "Counted", rationale: "Conservative.", areaRules: [{ measure: "planGFA", include: ["parking", "ramp"] }] },
     { id: "excluded", label: "Excluded", rationale: "Possible exclusion of parking from FAR; text not yet located.", areaRules: [{ measure: "planGFA", exclude: ["parking", "ramp"] }] }],
    ["counted", "excluded"], unv(PLAN, "definitions clause (not in extract)", "Plan's own floor-area definition not yet read.")),
  Q("I-gfa-basement", "Is basement floor area counted in planGFA?", ["R4", "R6"],
    [{ id: "counted", label: "Counted", rationale: "FAR note (ก): floor area of all buildings; conservative." },
     { id: "excluded", label: "Excluded", rationale: "Some readings exclude below-grade area; unconfirmed." }],
    ["counted", "excluded"], planTable("note (ก)")),
  Q("I-permeable-basis", "50 % permeable planting is measured against which open space?", ["R7"],
    [{ id: "required", label: "Required open space", rationale: "50 % of the minimum OSR open space." },
     { id: "provided", label: "Provided open space", rationale: "50 % of all open space provided (stricter when more is provided). Text: 'ไม่น้อยกว่าร้อยละห้าสิบของพื้นที่ว่าง'." }],
    ["required", "provided"], conf("cl. 17 para. 3 (2)")),
  Q("I-permeable-over-basement", "Does planted ground over a basement slab count as permeable?", ["R7"],
    [{ id: "no", label: "No", rationale: "Water cannot infiltrate through a slab; conservative." },
     { id: "yes", label: "Yes", rationale: "Some authorities accept deep soil over slab; unconfirmed." }],
    ["no"], conf("cl. 17 para. 3 (2)", planNote + " Text says 'water-permeable area for planting'; slab case not addressed.")),
  Q("I-permeable-fire-road", "Does the fire-access road (R14) count as permeable planting where it is grass-crete or similar?", ["R7"],
    [{ id: "no", label: "No", rationale: "The fire road is a traffic surface for appliances; not planting. Conservative." },
     { id: "yes", label: "Yes", rationale: "A permeable (e.g. reinforced-grass) fire road could count; neither the bylaw nor MR33 says so. Unconfirmed." }],
    ["no"], conf("cl. 17 para. 3 (2)", planNote + " Text says 'water-permeable area for planting'; whether a fire road may be permeable planting is not addressed. Default no approved by the user 2026-12-06 (relayed by director).")),
  Q("I-road-width", "Which road width drives road-dependent rules?", ["R3", "R9", "R11", "R13", "R15", "R23"],
    [{ id: "right-of-way", label: "Right-of-way (เขตทาง)", rationale: "Bylaw cl. 5(4): width between both land lines incl. carriageway, footway, planting strip, drain. Plan cl. 17 and MR33 cl. 2 use 'เขตทาง'. BMA ROAD_WIDTH." },
     { id: "carriageway", label: "Carriageway / surface", rationale: "Physical surface width (BMA SURFACE_WIDTH); stricter, not the legal measure." }],
    ["right-of-way"], bylaw("cl. 5(4) 'เขตทาง'")),
  Q("I-height-plane-datum", "Road height plane (R11): height measured from which level?", ["R11", "R26"],
    [{ id: "roadCrown", label: "Road level", rationale: "Bangkok bylaw cl. 5(7): building height measured from road level to the highest part." },
     { id: "siteGrade", label: "Site ground level", rationale: "MR55 cl. 44 para 2 allows 'ระดับถนนหรือระดับพื้นดินที่ก่อสร้าง' (road or ground level)." }],
    ["roadCrown", "siteGrade"], bylaw("cl. 5(7); MR55 cl. 44 para 2")),
  Q("I-height-plane-road", "Road height plane (R11): which road's plane limits a given point?", ["R11", "R26"],
    [{ id: "nearest-to-building", label: "Road nearest the building", rationale: "Literal text: MR55 cl. 44 and bylaw cl. 49 measure to the far side of 'the public road nearest to that building' (ถนนสาธารณะที่อยู่ใกล้อาคารนั้นที่สุด)." },
     { id: "nearest-to-point", label: "Road nearest each point", rationale: "Practice reading: each point is limited by the road nearest to it; stricter for a building between two roads." }],
    ["nearest-to-building", "nearest-to-point"], bylaw("cl. 49; MR55 cl. 44")),
  Q("I-wider-road-relaxation", "Do MR55 cl. 45–46 (two unequal roads ≤ 60 m apart, or a corner) let the wider road govern the height plane in Bangkok?", ["R11", "R26"],
    [{ id: "not-applied", label: "Not applied", rationale: "Bangkok bylaw cl. 49 has no wider-road relaxation (only the ≥ 80 m road case); whether MR55 cl. 45–46 operate alongside it is unsettled." },
     { id: "applies", label: "Applies", rationale: "MR55 cl. 45 (building width along the wider road ≤ 60 m, roads ≤ 60 m apart) and cl. 46 (corner; length along the narrower road ≤ 60 m) are national ministerial rules." }],
    ["not-applied", "applies"], mr55("cl. 45, 46; bylaw cl. 49")),
  Q("I-basement-under-fire-route", "May a basement extend under the high-rise fire-access road?", ["R14", "R17", "R26"],
    [{ id: "not-allowed", label: "Not allowed", rationale: "Project default (CLAUDE.md showcase gate). MR33 cl. 3 requires the 6 m road be uncovered; cl. 4 keeps the building outline incl. below-ground ≥ 6 m from boundaries — silent on basement under the road." },
     { id: "allowed", label: "Allowed (slab rated for fire appliance)", rationale: "Engineering solution sometimes accepted; not relied upon." }],
    ["not-allowed"], mr33("cl. 3, cl. 4", "Default fixed by user-approved project decision.")),
  Q("I-parking-unit-count", "Condominium per-unit parking (bylaw cl. 83(3)/84(3)): which units count?", ["R20"],
    [{ id: "units-ge-60", label: "Only units ≥ 60 m²", rationale: "cl. 83(3) applies the parking duty to condos whose units are ≥ 60 m²; count those units." },
     { id: "all-units", label: "All units once any unit ≥ 60 m²", rationale: "cl. 84(3) says 1 space per unit without a size qualifier; stricter." }],
    ["units-ge-60", "all-units"], bylaw("cl. 83(3), 84(3)")),
  Q("I-parking-floor-area", "Is parking area itself counted in the floor area for the 1-per-120 m² large-building ratio?", ["R20"],
    [{ id: "included", label: "Included", rationale: "cl. 5(62) floor area = all storeys people may occupy; conservative." },
     { id: "excluded", label: "Excluded", rationale: "Common permit practice excludes parking/ramps; text not explicit." }],
    // User decision (Mon 7 Dec 2026): parking floor area never counts toward the parking requirement,
    // which otherwise grows with every parking level it adds. "Included" stays selectable as a disclosed choice.
    ["excluded"], bylaw("cl. 5(62), 84(16)")),
  Q("I-far-bonus", "Is any FAR bonus relied on?", ["R5"],
    [{ id: "none", label: "No bonus", rationale: "cl. 53 bonus applies to public buildings (อาคารสาธารณะ: assembly use, e.g. hotels, malls), which a condominium is not; other bonus clauses not reviewed." },
     { id: "claimed", label: "Bonus claimed with evidence", rationale: "Only with a documented qualifying measure." }],
    ["none"], conf("cl. 53")),
];

/* --------------------------------------------------------------- rules */
const R = (id, title, category, statement, appliesWhen, params, extra = {}) => ({
  id, title, category, statement, appliesWhen, params,
  interpretations: interpretations.filter((q) => q.ruleIds.includes(id)).map((q) => q.id),
  inputs: [], approximateInputs: [], datums: [], areaMeasures: [], requiresExternalApproval: false, impl: "skeleton",
  buildingTypes: CONDO,
  ...extra,
});
// Plan-level Y.10 controls that cl. 17 applies to every building (and overlays keyed only to
// height/location) are encoded type-independently; everything else is reviewed for condo only.
const anyType = { buildingTypes: ALL_TYPES };

const rules = [
  R("R1", "Condominium use permitted in Y.10", "zoning",
    "Multi-family residential (condominium) is not among the uses prohibited in Y.10.", "always",
    { prohibitedList: p("cl. 17 (1)-(29): residential not listed", undefined, conf("cl. 17")) },
    { inputs: ["site.zone.code", "site.buildingType"], notes: ["Corroborated by BMA summary table: multi-family residential rows show no restriction in the Y.10 column (secondary; " + tableNote + ")", "Other types (hotel, office, retail) have use limits in cl. 17 not yet encoded -> Not evaluated for this type."] }),
  R("R2", "Whole plot within Y.10", "zoning",
    "The entire plot lies inside a Y.10 polygon of the official land-use map.", "always",
    { zoneLayer: p("BMA GI_Platform BMAGI_Planing/MapServer/1 LUP_ZONE='ย.๑๐'", undefined, conf("land-use map annex")) },
    { inputs: ["site.zone.wholePlotInZone", "site.plot"], approximateInputs: ["plot"], ...anyType }),
  R("R3", "Access to a public road", "zoning",
    "Plot fronts a public road (ถนนสาธารณะ: a public way vehicles can use) continuous to the wider network.", "always",
    { requirePublic: p(true, undefined, bylaw("cl. 5(23), 5(31); MR33 cl. 2")) },
    { inputs: ["site.roads[].publicStatus", "site.roads[].continuity"], approximateInputs: ["roads.*.width", "roads.*.continuity"] }),
  R("R4", "FAR ≤ 8:1", "intensity",
    "planGFA / plotArea ≤ 8, aggregated across any subdivision of a used plot.", "always",
    { maxFAR: p(8, "ratio", conf("cl. 17 para. 3 (1)")) },
    { inputs: ["design.plates", "design.basements", "site.plot"], approximateInputs: ["plot"], areaMeasures: ["planGFA", "plotArea"], ...anyType, notes: ["MR33 cl. 5 also caps FAR at 10:1 for high-rise/extra-large; never binding while the plan's 8:1 applies, so not a param."] }),
  R("R5", "FAR bonus", "intensity",
    "No FAR bonus is relied upon unless a qualifying measure is documented; cl. 53 (≤ 20 %, ≤ 5× public open space) applies to public buildings only.", "when design.farBonusClaims is non-empty",
    { maxBonusFraction: p(0.2, "ratio", conf("cl. 53")), maxBonusPerOpenSpace: p(5, "ratio", conf("cl. 53")), eligibleUse: p("public building (อาคารสาธารณะ) under BCA", undefined, conf("cl. 53")) },
    { inputs: ["design.farBonusClaims"], areaMeasures: ["planGFA"], notes: ["Hotel/retail may be public buildings eligible for cl. 53; not encoded -> Not evaluated for those types."] }),
  R("R6", "OSR ≥ 4 %", "open-space",
    "planOpenSpace / planGFA ≥ 4 %.", "always",
    { minOSR: p(4, "percent", conf("cl. 17 para. 3 (2)")) },
    { inputs: ["design.plates", "site.plot"], approximateInputs: ["plot"], areaMeasures: ["planOpenSpace", "planGFA"], ...anyType, notes: ["cl. 17 para. 3 (2) also says open space may not fall below the BCA uncovered open space minimum; that floor is checked by R8 so R6 does not inherit R8's source status."] }),
  R("R7", "Permeable planting ≥ 50 % of open space", "open-space",
    "Water-permeable planted area ≥ 50 % of open space.", "always",
    { minPermeableShare: p(50, "percent", conf("cl. 17 para. 3 (2)")) },
    { inputs: ["design.permeableGround", "design.basements"], approximateInputs: ["plot"], areaMeasures: ["permeableArea", "planOpenSpace"], ...anyType }),
  R("R8", "BCA open space ≥ 30 % (residential)", "open-space",
    "Residential building keeps open space (ที่ว่าง) of at least 30 % of the land area (bylaw cl. 52(1); MR33 cl. 6(1) for high-rise/extra-large) AND at least 30 % of its largest single floor (MR55 cl. 33(1)). All bases apply cumulatively.", "always",
    { minShareOfLand: p(30, "percent", bylaw("cl. 52(1); MR33 cl. 6(1)")), minShareOfLargestFloor: p(30, "percent", mr55("cl. 33(1)")) },
    { inputs: ["design.plates", "site.plot"], approximateInputs: ["plot"], areaMeasures: ["bcaOpenSpace", "plotArea"], notes: ["Non-residential types use other ratios (e.g. 10 %); not encoded."] }),
  R("R9", "Building line setback from public road", "setback",
    "Buildings over 2 storeys or 8 m, or large buildings: road < 10 m → building line ≥ 6 m from road centreline; 10–20 m → ≥ 1/10 of road width from road line; > 20 m → ≥ 2 m from road line. Road < 6 m (any building) → ≥ 3 m from centreline. No part of the building may project into the setback.", "for each fronting public road",
    { under6_fromCentreline: p(3, "m", bylaw("cl. 50 para 1; MR55 cl. 41 para 1")),
      under10_fromCentreline: p(6, "m", bylaw("cl. 50(1); MR55 cl. 41(1)")),
      from10to20_fractionOfWidth: p(0.1, "ratio", bylaw("cl. 50(2); MR55 cl. 41(2)")),
      over20_fromRoadLine: p(2, "m", bylaw("cl. 50(3); MR55 cl. 41(3)")) },
    { inputs: ["site.roads[].width", "design.plates"], approximateInputs: ["plot", "roads.*.width"], notes: ["High-rise/extra-large buildings also keep ≥ 6 m from public roads under MR33 cl. 4 — checked in R10."] }),
  R("R10", "Distances to boundaries", "setback",
    "Walls with openings/balconies: ≥ 2 m (≤ 2 storeys / ≤ 9 m) or ≥ 3 m (3rd storey up / > 9 m) from private land boundaries. Buildings > 15 m keep ≥ 2 m open space all round. High-rise or extra-large: every outermost part, above or below ground (excluding foundations), ≥ 6 m from other owners' land and from public roads.", "always",
    { openingsLow: p(2, "m", bylaw("cl. 54; MR55 cl. 50(1)")), openingsHigh: p(3, "m", bylaw("cl. 54; MR55 cl. 50(2)")),
      aroundOver15m: p(2, "m", bylaw("cl. 55")), highRiseAllParts: p(6, "m", mr33("cl. 4")) },
    { inputs: ["design.plates", "design.basements", "site.roads"], approximateInputs: ["plot"], datums: ["siteGrade"] }),
  R("R11", "Road height plane", "height",
    "Height at any point ≤ 2 × horizontal distance from that point, perpendicular, to the opposite line of the nearest public road. Height is to the highest part of the building. Two unequal roads within 60 m, or a corner: use the wider road (MR55 cl. 45–46). Within 100 m of a road ≥ 80 m wide with ≥ 12 m access: use the widest road (bylaw cl. 49 para 2).", "for each fronting public road",
    { ratio: p(2, "ratio", bylaw("cl. 49; MR55 cl. 44")), widerRoadMaxSpan_m: p(60, "m", mr55("cl. 45, 46")) },
    { inputs: ["site.roads[].width", "site.datums.roadCrownAboveSiteGrade", "design.plates", "design.top"], approximateInputs: ["plot", "roads.*.width", "datums.roadCrown", "roads.*.public"], datums: ["roadCrown", "siteGrade"], notes: ["Roads with publicStatus 'unknown' are tested both as not public and as public at their most restrictive plausible position (abutting, width 0 if unknown, crown at site grade if unknown); the result is then capped to Conditional.", "MR55 cl. 44 para 3 (MR68): 'other structures that are buildings' on the roof are not counted in height; lift overruns and stair towers are part of the building and are counted."] }),
  R("R12", "Building classification", "high-rise",
    "High-rise: ≥ 23 m from site ground to roof deck floor (gable: top of top-storey wall). Large: floor area > 2,000 m², or ≥ 15 m high with > 1,000 m². Extra-large: ≥ 10,000 m² in one building. Pass = classification identical in every case; Conditional = it flips across tolerance bounds.", "always (classification)",
    { highRise_m: p(23, "m", mr33("cl. 1 'อาคารสูง'")), large_m2: p(2000, "m2", bylaw("cl. 5(101)")), largeHeight_m: p(15, "m", bylaw("cl. 5(101)")), largeAtHeight_m2: p(1000, "m2", bylaw("cl. 5(101)")), extraLarge_m2: p(10000, "m2", mr33("cl. 1 'อาคารขนาดใหญ่พิเศษ'; bylaw cl. 5(102)")) },
    { inputs: ["design.top", "design.plates", "design.basements"], datums: ["siteGrade"], areaMeasures: ["bcaFloorArea"] }),
  R("R13", "High-rise / extra-large site access", "high-rise",
    "One side of the plot ≥ 12 m long abuts a public road with right-of-way ≥ 10 m (≥ 18 m if total floor area > 30,000 m²), continuous to another public road of the same width; the land on that side is ≥ 12 m wide continuously up to the building and kept open for fire appliances.", "when R12 high-rise or extra-large",
    { minRoadWidth: p(10, "m", mr33("cl. 2 para 1")), minRoadWidthOver30k: p(18, "m", mr33("cl. 2 para 2")), threshold_m2: p(30000, "m2", mr33("cl. 2")), minFrontage: p(12, "m", mr33("cl. 2")), accessStripWidth: p(12, "m", mr33("cl. 2 para 3")) },
    { inputs: ["site.roads[].width", "site.roads[].continuity", "site.roads[].plotEdgeIndices", "site.plot", "design.plates"], approximateInputs: ["plot", "roads.*.width", "roads.*.continuity"], areaMeasures: ["bcaFloorArea"] }),
  R("R14", "Fire-access road and appliance bays", "high-rise",
    "A road with traffic surface ≥ 6 m wide, uncovered, all round the building for fire appliances (may lie in setback zones). Also a fire-appliance standing bay ≥ 3 × 10 m (open, not under a link bridge) and an ambulance bay ≥ 2.40 × 7 m with ≥ 2.85 m clearance within 60 m walk of the fire lift/exit.", "when R12 high-rise or extra-large",
    { roadWidth: p(6, "m", mr33("cl. 3")), fireBayW: p(3, "m", mr33("cl. 29/1(1)")), fireBayL: p(10, "m", mr33("cl. 29/1(1)")), ambulanceW: p(2.4, "m", mr33("cl. 29/1(2)")), ambulanceL: p(7, "m", mr33("cl. 29/1(2)")), ambulanceClear: p(2.85, "m", mr33("cl. 29/1(2)")), ambulanceWalkMax: p(60, "m", mr33("cl. 29/1(2)")) },
    { inputs: ["design.fireRoute", "design.plates", "design.basements", "design.fireAccess"], approximateInputs: ["plot"], notes: ["Bays come from DesignInput.fireAccess (contract v2); absent -> Unknown. Bays must be rectangles; a non-rectangular bay is Unknown, not measured.", "The ambulance walking distance is design-declared, not measured by the engine."] }),
  R("R15", "Comprehensive-plan general road-width conditions", "zoning",
    "Any general plan clause tying building size/type to fronting road width.", "always",
    { y10Clause17: p("No road-width condition for multi-family residential in cl. 17", undefined, conf("cl. 17")),
      generalClauses: p(null, undefined, unv(PLAN, "general provisions (not in extract)", "Not yet reviewed.")) },
    { inputs: ["site.roads[].width"], approximateInputs: ["roads.*.width"], areaMeasures: ["bcaFloorArea"] }),
  R("R16", "Separation between buildings on the same plot", "setback",
    "Buildings < 23 m on one owner's land: wall-to-wall distances by opening type and height (e.g. ≥ 6 m between opening walls of two buildings 9–23 m high). High-rise separation not set by MR55 cl. 48.", "when more than one building",
    { openingsBoth9to23: p(6, "m", mr55("cl. 48(1)(ค)")) },
    { inputs: ["design.plates"] }),
  R("R17", "Basement placement and use", "envelope",
    "Basement (floor > 1.20 m below ground) of a high-rise/extra-large building keeps ≥ 6 m from other owners' land and public roads (excluding foundations), is not used for habitation, and stays outside the fire road per I-basement-under-fire-route. ≥ 3 levels or ≥ 7 m below road triggers lift and pressurised escape stair (cl. 8) — disclosed, not checked geometrically.", "when design has basements",
    { basementDefinitionDepth: p(1.2, "m", bylaw("cl. 5(14)")), minBoundaryDistance: p(6, "m", mr33("cl. 4")), noHabitation: p(true, undefined, mr33("cl. 7")), deepTriggerLevels: p(3, "count", mr33("cl. 8")), deepTrigger_m: p(7, "m", mr33("cl. 8")) },
    { inputs: ["design.basements", "design.fireRoute", "site.roads"], approximateInputs: ["plot"], datums: ["siteGrade", "roadCrown"] }),
  R("R18", "Aviation height limit", "overlay",
    "Inside an air navigation safety zone, construction requires prior written permission; the indicative Gazette-map height is disclosed where available.", "when overlay present or unknown",
    { source: p("site.overlays.aviationHeightLimit", undefined, {
      instrument: "Air Navigation Act B.E. 2497 ss. 58-59 and airport safety-zone notices",
      clause: "Don Mueang notice cl. 2 and appended map; Suvarnabhumi notice cl. 2",
      edition: "Don Mueang: Royal Gazette vol. 114 part 86 Ngor pp. 5-7, 28 Oct 2540; Suvarnabhumi: vol. 125 special part 26 Ngor p. 5, 6 Feb 2551",
      url: "https://www.ratchakitcha.soc.go.th/documents/1689733.pdf",
      verification: "confirmed", verifiedBy: "gm-rules", verifiedOn: "2026-12-06",
      note: "Royal Gazette cross-check (docs/sources/gazette/): donmueang-safety-zone-2540.pdf sha256 78d7de34f4db77294e32867109e522a57322ab844d513cd754bda188a46f6c74 and suvarnabhumi-safety-zone-2551.pdf sha256 7d9a6209a9a56632dc8207399e6babaded8cc958f8e374aa6953fec1322c4e69. Don Mueang map: aerodrome elevation 2.65 m, heights above ground, horizontal approach surface 150 m (about 152.6 m MSL) from 6.6-15 km. Section 59 permit requirement is outside the notice text and is cited from the Act, not the notice."
    }) },
    { inputs: ["site.overlays.aviationHeightLimit", "site.datums.siteGradeAboveMSL", "design.top"], approximateInputs: ["datums.siteGrade"], datums: ["MSL", "siteGrade"], ...anyType }),
  R("R19", "Special control area", "overlay",
    "Heritage / palace / military or other special control area restrictions.", "when overlay present or unknown",
    { source: p("site.overlays.specialControlArea", undefined, {
      instrument: "Special-area control instruments encoded for Bangkok showcase overlays",
      clause: "BMA retail bylaw cl. 3, 4(ค); BMA signs bylaw cl. 4; Victory Monument MR cl. 1; Phahonyothin MR No. 3/4 cl. 3",
      edition: "Retail: vol. 122 special part 36 Ngor p. 5, 30 Apr 2548; signs: vol. 123 part 31 Ngor p. 127, 23 Mar 2549; Victory Monument: vol. 137 part 41 Kor pp. 33-35, 9 Jun 2563; MR3: vol. 72 part 73 special pp. 1-5, 13 Sep 2498; MR4: vol. 77 part 112 special pp. 45-47, 27 Dec 2503",
      url: "https://www.ratchakitcha.soc.go.th/documents/17133950.pdf",
      verification: "confirmed", verifiedBy: "gm-rules", verifiedOn: "2026-12-06",
      note: "Royal Gazette cross-check (docs/sources/gazette/): Victory Monument cl. 1 imposes cream exterior walls, dark-grey roof and non-reflective facade within 300 m (design-control Conditional, not Fail). Phahonyothin MR4 cl. 3 uses a 100 m corridor each side of the centreline; its full effect is not encoded, so it is Unknown and never Fail. BMA retail/signs bylaws do not restrict condominium use."
    }) },
    { inputs: ["site.overlays.specialControlArea", "design.top"], datums: ["siteGrade"], ...anyType }),
  R("R20", "Parking quantity", "parking",
    "Validated physical stalls ≥ required. Condo with units ≥ 60 m²: 1 per unit (I-parking-unit-count). Large building: the greater of 1 per 120 m² floor area and the per-use sum; fractions round up per use. Never computed from gross parking area.", "condo with any unit ≥ 60 m², or large building (R12)",
    { perUnit: p(1, "count", bylaw("cl. 83(3), 84(3); MR7 cl. 2(3), 3(1)(ค)")), unitThreshold_m2: p(60, "m2", bylaw("cl. 83(3); MR7 cl. 2(3)")),
      largeBuildingAreaPerSpace: p(120, "m2", bylaw("cl. 84(16), 85; MR7 cl. 3(1)(ซ)")) },
    { inputs: ["design.parking", "design.units"], areaMeasures: ["bcaFloorArea"], notes: ["Provided = countableStalls(layout); null/failed layout -> Unknown, labelled 'Unverified: layout not established' after the Mon 12:00 cutoff.", "MR7 cl. 3(1) applies to the old Bangkok municipal area; the 2544 bylaw sets the same ratios city-wide."] }),
  R("R21", "Stall, aisle and driveway dimensions", "parking",
    "Stalls: 2.40 × 5.00 m at 90°, 2.40 × 5.50 m at ≥ 30°, 2.40 × 6.00 m parallel/< 30°. Aisles: ≥ 6.00 m (> 60°), ≥ 5.50 m (30–60°), ≥ 3.50 m (< 30°). Driveway ≥ 6.00 m two-way, ≥ 3.50 m one-way. 90° stalls may not be served by a one-way driveway (MR41 cl. 2(2)). Every stall marked and connected by aisle to driveway and turning area.", "when parking layout present",
    { stallW: p(2.4, "m", bylaw("cl. 86; MR41 cl. 2")), stallL90: p(5.0, "m", bylaw("cl. 86(1)")), stallL30plus: p(5.5, "m", bylaw("cl. 86(3)")), stallLparallel: p(6.0, "m", bylaw("cl. 86(2)")),
      aisleOver60: p(6.0, "m", bylaw("cl. 88(3)")), aisle30to60: p(5.5, "m", bylaw("cl. 88(2)")), aisleUnder30: p(3.5, "m", bylaw("cl. 88(1)")),
      drivewayTwoWay: p(6.0, "m", bylaw("cl. 88 para 1; MR7 cl. 8")), drivewayOneWay: p(3.5, "m", bylaw("cl. 88 para 1; MR7 cl. 8")) },
    { inputs: ["design.parking"] }),
  R("R22", "Ramps, floor slope and clear height", "parking",
    "Ramps ≤ 15 %; each run ≤ 5 m rise else a ≥ 6 m landing; curved/helical ramps inner radius ≥ 6 m and ≤ 12 %; ground-level ramp ≥ 6 m from building and vehicle entrances. Parking floor slope ≤ 5 %. Clear height over parking, aisles and ramps ≥ 2.10 m.", "when parking layout present",
    { maxRampSlope: p(15, "percent", bylaw("cl. 99")), maxRunRise: p(5, "m", bylaw("cl. 99")), landingLength: p(6, "m", bylaw("cl. 99")), curvedMinRadius: p(6, "m", bylaw("cl. 99")), curvedMaxSlope: p(12, "percent", bylaw("cl. 99")), rampFromEntrance: p(6, "m", bylaw("cl. 99")),
      maxFloorSlope: p(5, "percent", bylaw("cl. 100")), minClearHeight: p(2.1, "m", mr41("cl. 4")) },
    { inputs: ["design.parking", "design.basements"] }),
  R("R23", "Vehicle entrance location", "parking",
    "Entrance centreline not at a junction and ≥ 20 m from the start of a public junction's curve; ≥ 50 m from the foot of a bridge ramp; car parks with ≥ 15 spaces connect to a public way ≥ 6 m wide continuing to a wider road.", "when parking layout present",
    { fromJunction: p(20, "m", bylaw("cl. 89; MR7 cl. 8(1)")), fromBridgeRamp: p(50, "m", bylaw("cl. 91; MR7 cl. 8(2)")), accessRoadMin: p(6, "m", bylaw("cl. 90")), accessRoadTrigger: p(15, "count", bylaw("cl. 90")) },
    { inputs: ["design.vehicleEntrances", "site.trafficFeatures", "site.roads", "design.parking"], approximateInputs: ["plot", "roads.*.width"], notes: ["Distances are straight-line from the entrance centre to the junction curve start / ramp foot, shortened by the point tolerance (stricter than measuring along the kerb).", "Junction points whose provenance note starts \"PUBLIC STATUS UNKNOWN:\" can only make the result Conditional, never Fail.", "trafficFeatures.state unknown, or no vehicle entrances -> Unknown."] }),
  R("R24", "EIA requirement", "process",
    "Residential building with ≥ 80 units or ≥ 4,000 m² floor area requires an approved EIA: best status Conditional.", "always",
    { unitThreshold: p(80, "count", unv(NEQA, "residential building category", recall)), areaThreshold: p(4000, "m2", unv(NEQA, "residential building category", recall)) },
    { inputs: ["design.units.count"], areaMeasures: ["bcaFloorArea"], requiresExternalApproval: true }),
  R("R25", "Building line facing the public way", "envelope",
    "A building on a public way (not providing the cl. 52(6) front open space) has its road-facing building line longer than 1/8 of its outer perimeter and within 20 m of the public way. Otherwise (buildings > 2 storeys/8 m not on a public way) a front open space ≥ 6 m (≥ 12 m if > 3 storeys) connected by a ≥ 6 m road is required.", "always",
    { minFacingShare: p(0.125, "ratio", bylaw("cl. 53")), maxDistanceToWay: p(20, "m", bylaw("cl. 53")), frontOpenSpaceOver3Storeys: p(12, "m", bylaw("cl. 52(6)")) },
    { inputs: ["design.plates", "site.roads"], approximateInputs: ["plot"] }),
  R("R26", "Design inside allowed envelope", "envelope",
    "Every plate, basement and roof structure lies within the envelope built from R9–R11, R14, R17–R19 in every case.", "always",
    { composedOf: p("R9,R10,R11,R14,R17,R18,R19", undefined, unv("Composite of listed rules", null, "Inherits the weakest source of its components.")) },
    { inputs: ["design.plates", "design.basements", "design.top"], approximateInputs: ["plot", "roads.*.width", "datums.roadCrown"], datums: ["siteGrade", "roadCrown", "MSL"] }),
];

/* ------------------------------------------------ tolerance defaults */
const toleranceDefaults = [
  { input: "roads.*.width", tolerance: { kind: "absolute", value: 1.0, unit: "m", basis: "rule-default", note: "BMA ROAD_WIDTH carries no stated accuracy." },
    rationale: "BMA road layer gives right-of-way in whole metres with no accuracy statement. ±1.0 m covers whole-metre rounding plus edge digitising; it is a conservative project default, not a measured accuracy. Approved by the user 2026-12-06 (relayed by director). Where BMA segments disagree, map should widen the tolerance to cover every published value rather than pick one." },
  { input: "datums.roadCrown.unknownStatusRoad", tolerance: { kind: "absolute", value: 0.5, unit: "m", basis: "rule-default", note: "Assumed, never surveyed: crown of a road of unknown public status taken at site grade." },
    rationale: "A road whose public status is unknown (e.g. the SKV53 service lane) usually has no crown level on record. It is tested as if public at its most restrictive position; its crown is assumed at site grade ±0.5 m so the height plane can be placed at both bounds. Results relying on it are capped to Conditional by the road's own case pair. Approved by the user 2026-12-06 (relayed by director, logged in docs/DECISIONS.md)." },
  { input: "datums.roadCrown.publicRoad", tolerance: { kind: "absolute", value: 0.5, unit: "m", basis: "rule-default", note: "Assumed, never surveyed: crown of a public road with no entered level taken at site grade." },
    rationale: "No crown levels are on record for the showcase roads. A public road with no entered crown is assumed at site grade ±0.5 m so the road-crown reading of the height plane (bylaw cl. 5(7), 49) and the deep-basement trigger can be evaluated at both bounds. Any result relying on it is capped to Conditional (assumed input); a crown entered by the user for that road overrides it. Approved by the user 2026-12-06 (relayed by director, logged in docs/DECISIONS.md)." },
];

/* ----------------------------------------- Royal Gazette cross-check (2026-12-06) */
// gm-rules read the Gazette scans in docs/sources/gazette/ (saved by the user; identity checked
// against each masthead). A citation is marked confirmed only when every clause it names was
// read there and agrees with the ASA consolidated text. Parallel MR7 / MR41 citations are
// noted as unchecked. MR33 cl. 29/1 confirmed against MR69 (read 2026-12-06). MR55 cl. 48(1)(ค)
// confirmed against the MR61 replacement text (read 2026-12-06). MR41 cl. 4 confirmed against the official MR41 Gazette scan. Not confirmed: NEQA.
const GZ = {
  mr33: "mr33-1992.pdf sha256 69bb04d266e2660c986b4700024399817c599b96ac8ed68ca4a69db3bf5027f2 (vol. 109 pt. 11, 17 Feb 2535)",
  mr50: "mr50-1997.pdf sha256 cf9fd886405953511d516a3831dcca72b40367bbaa97dbe1f6bb88e5f64da05c (vol. 114 pt. 67 Kor, 11 Nov 2540)",
  mr55: "mr55-2000.pdf sha256 714c0b2db79f74ea54f86b6468ce67594cbe7331485423a35595b3545f5e45a7 (vol. 117 pt. 75 Kor, 7 Aug 2543)",
  mr69: "mr69-2021.pdf sha256 41a261bcaf824bef129231fc3d9157baf354f09c80d6b5211e89ca15eccbd75b (vol. 138 pt. 38 Kor, 4 Jun 2564)",
  mr61: "mr61.pdf sha256 2192f323666cea58947ff8451c5d18c29a140701c2fd2f59dab187c8bbdf98d9 (vol. 124 pt. 17 Kor, 26 Mar 2550)",
  mr68: "mr68-2020.pdf sha256 e115e7ad2683fec76189f4f812e5ae7f56031050d28eb460dd107f462f0d7e7d (vol. 137 pt. 98 Kor, 3 Dec 2563)",
  bylaw: "bkk-bylaw-2001.pdf sha256 b8fcbee692ecc706118e7046e2aa61c6ff5f57cbf06b10b877647b63891c3278 (vol. 118 special pt. 75 Ngor, 3 Aug 2544)",
  mr41: "mr41-1994.pdf sha256 00703990bdc4a7361fa14c1c1ab79e74fe77daa89ea18ab605bbc7b26b4886b7 (vol. 111 pt. 37 Kor p. 25, 31 Aug 2537)",
};
const MR55_AMEND = " MR55 as originally gazetted agrees with the ASA text consolidating Nos. 58, 61, 66, 68; MR68 read directly (adds cl. 44 para 3, cl. 51–53 only); Nos. 58, 61, 66 not read.";
const BYLAW_AMEND = " Later amendments to the 2544 bylaw, if any, not read.";
const CONFIRM = new Map([
  [`${BYLAW}|cl. 5(23), 5(31); MR33 cl. 2`, `Bylaw Gazette pp. 22–23 (${GZ.bylaw}); MR33 cl. 2 as replaced by MR50 cl. 5, Gazette p. 58 (${GZ.mr50}).`],
  [`${BYLAW}|cl. 52(1); MR33 cl. 6(1)`, `Bylaw Gazette p. 54; MR33 cl. 6(1) as replaced by MR50 cl. 7, p. 59 (${GZ.mr50}).`],
  [`${BYLAW}|cl. 50 para 1; MR55 cl. 41 para 1`, `Bylaw Gazette p. 53; MR55 Gazette p. 27 (${GZ.mr55}).` + MR55_AMEND],
  [`${BYLAW}|cl. 50(1); MR55 cl. 41(1)`, `Bylaw Gazette p. 54; MR55 Gazette p. 28.` + MR55_AMEND],
  [`${BYLAW}|cl. 50(2); MR55 cl. 41(2)`, `Bylaw Gazette p. 54; MR55 Gazette p. 28.` + MR55_AMEND],
  [`${BYLAW}|cl. 50(3); MR55 cl. 41(3)`, `Bylaw Gazette p. 54; MR55 Gazette p. 28.` + MR55_AMEND],
  [`${BYLAW}|cl. 54; MR55 cl. 50(1)`, `Bylaw Gazette p. 56 (≤ 2nd storey or ≤ 9 m: 2 m); MR55 Gazette p. 29.` + MR55_AMEND],
  [`${BYLAW}|cl. 54; MR55 cl. 50(2)`, `Bylaw Gazette p. 56 (3rd storey up or > 9 m: 3 m); MR55 Gazette p. 29.` + MR55_AMEND],
  [`${BYLAW}|cl. 55`, `Bylaw Gazette p. 56.`],
  [`${BYLAW}|cl. 49; MR55 cl. 44`, `Bylaw Gazette p. 53; MR55 Gazette p. 28.` + MR55_AMEND],
  [`${BYLAW}|cl. 5(101)`, `Bylaw Gazette p. 31.`],
  [`${BYLAW}|cl. 5(14)`, `Bylaw Gazette p. 21.`],
  [`${BYLAW}|cl. 83(3), 84(3); MR7 cl. 2(3), 3(1)(ค)`, `Bylaw Gazette pp. 81, 83; parallel MR7 citation not cross-checked.`],
  [`${BYLAW}|cl. 83(3); MR7 cl. 2(3)`, `Bylaw Gazette p. 81; parallel MR7 citation not cross-checked.`],
  [`${BYLAW}|cl. 84(16), 85; MR7 cl. 3(1)(ซ)`, `Bylaw Gazette p. 85; parallel MR7 citation not cross-checked.`],
  [`${BYLAW}|cl. 86; MR41 cl. 2`, `Bylaw Gazette p. 85; parallel MR41 citation not cross-checked.`],
  [`${BYLAW}|cl. 86(1)`, `Bylaw Gazette p. 85.`], [`${BYLAW}|cl. 86(2)`, `Bylaw Gazette p. 85.`], [`${BYLAW}|cl. 86(3)`, `Bylaw Gazette p. 85.`],
  [`${BYLAW}|cl. 88(1)`, `Bylaw Gazette p. 86.`], [`${BYLAW}|cl. 88(2)`, `Bylaw Gazette p. 86.`], [`${BYLAW}|cl. 88(3)`, `Bylaw Gazette p. 86.`],
  [`${BYLAW}|cl. 88 para 1; MR7 cl. 8`, `Bylaw Gazette p. 86; parallel MR7 citation not cross-checked.`],
  [`${BYLAW}|cl. 99`, `Bylaw Gazette pp. 88–89.`], [`${BYLAW}|cl. 100`, `Bylaw Gazette p. 89.`],
  [`${BYLAW}|cl. 89; MR7 cl. 8(1)`, `Bylaw Gazette p. 86 ("ทางร่วมทางแยก" defined in cl. 5(28), p. 22: ways ≥ 6 m wide and ≥ 200 m long); parallel MR7 citation not cross-checked.`],
  [`${BYLAW}|cl. 91; MR7 cl. 8(2)`, `Bylaw Gazette pp. 86–87 (exceptions on p. 87); parallel MR7 citation not cross-checked.`],
  [`${BYLAW}|cl. 90`, `Bylaw Gazette p. 86.`],
  [`${BYLAW}|cl. 53`, `Bylaw Gazette p. 56.`], [`${BYLAW}|cl. 52(6)`, `Bylaw Gazette p. 55.`],
  [`${BYLAW}|cl. 5(4) 'เขตทาง'`, `Bylaw Gazette p. 19.`],
  [`${BYLAW}|cl. 5(7); MR55 cl. 44 para 2`, `Bylaw Gazette p. 20; MR55 Gazette p. 28.` + MR55_AMEND],
  [`${BYLAW}|cl. 83(3), 84(3)`, `Bylaw Gazette pp. 81, 83.`],
  [`${BYLAW}|cl. 5(62), 84(16)`, `Bylaw Gazette pp. 27, 85.`],
  [`${BYLAW}|cl. 5(62); MR33 cl. 1 'พื้นที่อาคาร'`, `Bylaw Gazette p. 27; MR33 definition as replaced by MR50 cl. 2, Gazette p. 57 (${GZ.mr50}).`],
  [`${BYLAW}|cl. 5(36); same definition in MR55 cl. 1 and MR33 cl. 1`, `Bylaw Gazette p. 23; MR33 definition as replaced by MR50 cl. 4, p. 58. MR55 cl. 1 definition not read.`],
  [`${MR41}|cl. 4`, `MR41 cl. 4, Gazette p. 25 (${GZ.mr41}): clear height above parking, aisles and ramps, up to the lowest part of the building structure, must be at least 2.10 m. Ramp values stay on Bangkok bylaw cl. 99-100.`],
  [`${MR55}|cl. 48(1)(ค)`, `MR61 cl. 2 replacement of MR55 cl. 48, Gazette pp. 29–30 (${GZ.mr61}): opening walls/balconies of two buildings over 9 m and under 23 m high must be at least 6 m apart. MR61 replaces cl. 48 wholesale; no later cl. 48 amendment was found in the reviewed MR68 or MR66 texts.`],
  [`${MR55}|cl. 33(1)`, `MR55 Gazette p. 25 (${GZ.mr55}).` + MR55_AMEND],
  [`${MR55}|cl. 45, 46`, `MR55 Gazette pp. 28–29.` + MR55_AMEND],
  [`${MR55}|cl. 45, 46; bylaw cl. 49`, `MR55 Gazette pp. 28–29; bylaw Gazette p. 53 (${GZ.bylaw}).` + MR55_AMEND],
  [`${MR33}|cl. 4`, `MR33 cl. 4 as replaced by MR50 cl. 7, Gazette p. 59 (${GZ.mr50}).`],
  [`${MR33}|cl. 1 'อาคารสูง'`, `MR33 Gazette p. 6 (${GZ.mr33}).`],
  [`${MR33}|cl. 1 'อาคารขนาดใหญ่พิเศษ'; bylaw cl. 5(102)`, `MR33 Gazette p. 6 (${GZ.mr33}); bylaw Gazette p. 31.`],
  [`${MR33}|cl. 2 para 1`, `MR33 cl. 2 as replaced by MR50 cl. 5, Gazette p. 58 (${GZ.mr50}).`],
  [`${MR33}|cl. 2 para 2`, `MR33 cl. 2 as replaced by MR50 cl. 5, Gazette p. 58.`],
  [`${MR33}|cl. 2`, `MR33 cl. 2 as replaced by MR50 cl. 5, Gazette p. 58 (> 30,000 m² takes 18 m).`],
  [`${MR33}|cl. 2 para 3`, `MR33 cl. 2 as replaced by MR50 cl. 5, Gazette p. 58.`],
  [`${MR33}|cl. 29/1(1)`, `MR33 cl. 29/1(1) as added by MR69 cl. 4, Gazette p. 10 (${GZ.mr69}): at least 1 fire engine, open and not under a link bridge, ≥ 3.00 × 10.00 m, in the place firefighters reach most quickly and nearest the externally installed fire-brigade inlet. The "nearest the inlet" condition is not modelled (no inlet position in the design); MR69's appendix is the bay sign only (300 × 450 mm), no dimensions.`],
  [`${MR33}|cl. 29/1(2)`, `MR33 cl. 29/1(2) as added by MR69 cl. 4, Gazette p. 10 (${GZ.mr69}): at least 1 ambulance, ≥ 2.40 × 7.00 m, ≥ 2.85 m vertical clearance, route from the fire lift or stair exit ≤ 60.00 m measured along the route.`],
  [`${MR33}|cl. 3`, `MR33 cl. 3 as replaced by MR50 cl. 6, Gazette pp. 58–59.`],
  [`${MR33}|cl. 7`, `MR33 cl. 7 as replaced by MR50 cl. 7, Gazette p. 59.`],
  [`${MR33}|cl. 8`, `MR33 cl. 8 as replaced by MR50 cl. 7, Gazette p. 59 (3rd level down or ≥ 7.00 m below the road in front).`],
  [`${MR33}|cl. 3, cl. 4`, `MR33 cl. 3, 4 as replaced by MR50 cl. 6, 7, Gazette pp. 58–59 (silent on basements under the fire road).`],
]);
let confirmedCount = 0;
const used = new Set();
const confirmProv = (pv) => {
  if (!pv || pv.verification !== "secondary") return pv;
  const k = `${pv.instrument}|${pv.clause}`;
  const ref = CONFIRM.get(k);
  if (!ref) return pv;
  used.add(k);
  confirmedCount++;
  return { ...pv, verification: "confirmed", verifiedBy: "gm-rules", verifiedOn: "2026-12-06",
    note: `Royal Gazette cross-check (docs/sources/gazette/): ${ref}${pv.instrument === BYLAW ? BYLAW_AMEND : ""} Value agrees with the ASA consolidated text (${pv.url ?? "n/a"}).` };
};
for (const r of rules) for (const prm of Object.values(r.params)) prm.provenance = confirmProv(prm.provenance);
for (const q of interpretations) q.source = confirmProv(q.source);
for (const a of areaMeasures) a.source = confirmProv(a.source);
for (const k of CONFIRM.keys()) if (!used.has(k)) throw new Error(`Gazette confirmation not applied (stale key): ${k}`);

// Rules with an evaluator in src/engine/rules/evaluators.ts.
for (const r of rules) if (["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8", "R9", "R10", "R11", "R12", "R13", "R14", "R15", "R16", "R17", "R18", "R19", "R20", "R21", "R22", "R23", "R24", "R25", "R26"].includes(r.id)) r.impl = "implemented";

const file = { contractVersion: 4, zone: "Y.10", evaluatedBuildingTypes: CONDO, toleranceDefaults, areaMeasures, interpretations, rules };
writeFileSync(process.argv[2], JSON.stringify(file, null, 2) + "\n");
const v = {};
for (const r of rules) for (const x of Object.values(r.params)) v[x.provenance.verification] = (v[x.provenance.verification] ?? 0) + 1;
console.log(`gazette-confirmed citations: ${confirmedCount}`);
console.log(`wrote ${rules.length} rules, ${interpretations.length} questions; params by verification:`, v,
  "; any-type rules:", rules.filter((r) => r.buildingTypes.length > 1).map((r) => r.id).join(","));
