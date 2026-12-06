# How each rule is checked

Generated from `src/engine/rules/rules.json` by `gen_rules_doc.mjs` (do not edit by hand; edit the generator). Contract version 4. Facts only.

## What a status means

Every compliance check shows exactly one of four statuses.

- **Pass**: every case run passes, and nothing the rule depends on is unconfirmed or assumed. The cases are every applicable interpretation reading and, for each approximate input, its contracted and expanded bound. If every case passes but a source is not confirmed, an input is assumed, or an external approval is needed, the result is capped at Conditional and the cap is stated. "Not applicable" results (shown as Pass, labelled) come from a design fact or a confirmed threshold and carry no caps.
- **Fail**: every case run fails.
- **Conditional**: at least one case fails but not all (for example it passes at the nominal plot but fails at the contracted bound); or a case is itself Conditional; or every case passes but the result is capped as described under Pass. The reason is always stated.
- **Unknown**: a required case is missing, or any single case is Unknown (a needed input or rule is missing, a bound cannot be built, for example the plot collapses at its tolerance, or the check is not implemented). One Unknown case makes the whole rule Unknown. Unknown never uses Pass styling.

Cases: each rule runs once per combination of its interpretation readings and its input cases. Input cases are the plot at its contracted bound (−tolerance), nominal and expanded bound (+tolerance), plus the road width, continuity and public-status cases a rule reads. The status is the aggregate over all cases, in this order: a missing or Unknown case gives Unknown; all Fail gives Fail; a mix with any Fail gives Conditional; any Conditional case gives Conditional; otherwise Pass, subject to the caps above.

Each result shows its input sources and tolerances beside it. Legal area measures (plot area, footprint, plan GFA, BCA floor area, open space, permeable area, saleable area) are kept separate; no rule reuses another rule's total.

## Plot bounds (contract v4)

A plot boundary is approximate, with a tolerance d. Every rule that reads the plot runs at three plots: the drawn plot, the contracted bound (every point at least d inside the plot) and the expanded bound (every point within d of it), each computed 1 cm conservatively. The true plot, whatever its exact shape, lies between the two, so a Pass holds for any plot in between. The drawn ring is never changed.

- A drawn edge shorter than the shrink has no counterpart at the contracted bound; the plot does not collapse. The evaluation discloses, for each drawn edge, how many parts of the bound come from it and their length.
- A road whose frontage edges all vanish at a bound has its edge checks (setback, height plane, access, entrance placement) Unknown at that bound only, with the reason. Other roads are unaffected.
- The contracted bound can split into several pieces. Its area is the sum of the pieces and FAR (R4) uses it. Rules that need the boundary geometry (setbacks, height planes, frontage, access, open space and planting measured against the plot ring) are Unknown at that bound, with the reason: they are never evaluated on one piece of the plot alone.
- The plot is "collapsed" (every case at that bound Unknown) only when the contracted region is empty or under 1 m².
- Zone containment (R2) is checked by the map against the BMA layer for the drawn plot; the expanded bound is not yet checked and is stated as an unchecked item.

## Source verification labels

- **confirmed**: every clause cited was read in the Royal Gazette scan (docs/sources/gazette/) and agrees with the consolidated text. Caveats are in each note.
- **secondary**: taken from a consolidated or summary text; not read in the Gazette.
- **unverified**: no source text in hand.

## Interpretation questions

| Question | Rules | Options | Default applicable |
|---|---|---|---|
| I-gfa-balcony: Are open balconies counted in planGFA (FAR/OSR)? | R4, R6 | counted / excluded | counted + excluded |
| I-gfa-parking: Is parking floor area (incl. ramps) counted in planGFA? | R4, R6 | counted / excluded | counted + excluded |
| I-gfa-basement: Is basement floor area counted in planGFA? | R4, R6 | counted / excluded | counted + excluded |
| I-permeable-basis: 50 % permeable planting is measured against which open space? | R7 | required / provided | required + provided |
| I-permeable-over-basement: Does planted ground over a basement slab count as permeable? | R7 | no / yes | no |
| I-permeable-fire-road: Does the fire-access road (R14) count as permeable planting where it is grass-crete or similar? | R7 | no / yes | no |
| I-road-width: Which road width drives road-dependent rules? | R3, R9, R11, R13, R15, R23 | right-of-way / carriageway | right-of-way |
| I-height-plane-datum: Road height plane (R11): height measured from which level? | R11, R26 | roadCrown / siteGrade | roadCrown + siteGrade |
| I-height-plane-road: Road height plane (R11): which road's plane limits a given point? | R11, R26 | nearest-to-building / nearest-to-point | nearest-to-building + nearest-to-point |
| I-wider-road-relaxation: Do MR55 cl. 45–46 (two unequal roads ≤ 60 m apart, or a corner) let the wider road govern the height plane in Bangkok? | R11, R26 | not-applied / applies | not-applied + applies |
| I-basement-under-fire-route: May a basement extend under the high-rise fire-access road? | R14, R17, R26 | not-allowed / allowed | not-allowed |
| I-parking-unit-count: Condominium per-unit parking (bylaw cl. 83(3)/84(3)): which units count? | R20 | units-ge-60 / all-units | units-ge-60 + all-units |
| I-parking-floor-area: Is parking area itself counted in the floor area for the 1-per-120 m² large-building ratio? | R20 | included / excluded | included + excluded |
| I-far-bonus: Is any FAR bonus relied on? | R5 | none / claimed | none |

Rules run every default-applicable option; the strictest governs.

## Approved default inputs

- **roads.*.width**: absolute 1 m (rule-default). BMA road layer gives right-of-way in whole metres with no accuracy statement. ±1.0 m covers whole-metre rounding plus edge digitising; it is a conservative project default, not a measured accuracy. Approved by the user 2026-12-06 (relayed by director). Where BMA segments disagree, map should widen the tolerance to cover every published value rather than pick one.
- **datums.roadCrown.unknownStatusRoad**: absolute 0.5 m (rule-default). A road whose public status is unknown (e.g. the SKV53 service lane) usually has no crown level on record. It is tested as if public at its most restrictive position; its crown is assumed at site grade ±0.5 m so the height plane can be placed at both bounds. Results relying on it are capped to Conditional by the road's own case pair. Approved by the user 2026-12-06 (relayed by director, logged in docs/DECISIONS.md).
- **datums.roadCrown.publicRoad**: absolute 0.5 m (rule-default). No crown levels are on record for the showcase roads. A public road with no entered crown is assumed at site grade ±0.5 m so the road-crown reading of the height plane (bylaw cl. 5(7), 49) and the deep-basement trigger can be evaluated at both bounds. Any result relying on it is capped to Conditional (assumed input); a crown entered by the user for that road overrides it. Approved by the user 2026-12-06 (relayed by director, logged in docs/DECISIONS.md).

## Rules

### R1. Condominium use permitted in Y.10

- **Rule** (zoning; applies: always; building types: condominium): Multi-family residential (condominium) is not among the uses prohibited in Y.10.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: none
- **Other inputs read**: site.zone.code, site.buildingType

**How it is checked.** Reads the zone code and the building type. Pass when the code is Y.10 and the type is not among the uses prohibited in cl. 17 of the plan (the 29 listed uses). Multi-family residential is not prohibited. Unknown if the zone code is missing.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| prohibitedList | cl. 17 (1)-(29): residential not listed | Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013) — cl. 17 | confirmed |

> Corroborated by BMA summary table: multi-family residential rows show no restriction in the Y.10 column (secondary; BMA summary table (TABLE_URL), sha256 71a897c5221fe0bfc81bd4619149af283ece2bf85011388bf729d2912945e10c; summary only, regulation text prevails.)
> Other types (hotel, office, retail) have use limits in cl. 17 not yet encoded -> Not evaluated for this type.

### R2. Whole plot within Y.10

- **Rule** (zoning; applies: always; building types: condominium, rental-apartment, hotel, office, retail): The entire plot lies inside a Y.10 polygon of the official land-use map.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: plot
- **Other inputs read**: site.zone.wholePlotInZone, site.plot

**How it is checked.** Reads whether the whole plot lies inside a Y.10 polygon (checked live against the BMA zoning layer for plots drawn on the map). Containment is checked once at the nominal plot, not at the expanded plot bound; that is stated as an unchecked item, so the result is at most Conditional.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| zoneLayer | BMA GI_Platform BMAGI_Planing/MapServer/1 LUP_ZONE='ย.๑๐' | Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013) — land-use map annex | confirmed |

### R3. Access to a public road

- **Rule** (zoning; applies: always; building types: condominium): Plot fronts a public road (ถนนสาธารณะ: a public way vehicles can use) continuous to the wider network.
- **Interpretation readings run**: 1 per input case (I-road-width)
- **Approximate inputs tested at both bounds**: roads.*.width, roads.*.continuity
- **Other inputs read**: site.roads[].publicStatus, site.roads[].continuity

**How it is checked.** Looks for a public road that abuts the plot, with continuity to the wider network known. Pass when there is one; Fail when the only abutting roads are known not to be public; Unknown when public status or continuity is not established. Road width, continuity and public status are approximate inputs: each carries its own source and tolerance and each is tested at both bounds.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| requirePublic | true | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 5(23), 5(31); MR33 cl. 2 | confirmed |

### R4. FAR ≤ 8:1

- **Rule** (intensity; applies: always; building types: condominium, rental-apartment, hotel, office, retail): planGFA / plotArea ≤ 8, aggregated across any subdivision of a used plot.
- **Interpretation readings run**: 8 per input case (I-gfa-balcony, I-gfa-parking, I-gfa-basement)
- **Approximate inputs tested at both bounds**: plot
- **Other inputs read**: design.plates, design.basements, site.plot; area measures: planGFA, plotArea

**How it is checked.** Plan floor area ÷ plot area ≤ 8, for every reading of planGFA (balconies counted or not, parking counted or not, basements counted or not) and for the plot at its contracted, nominal and expanded bounds. Unknown if the design has no floor area or a plot bound cannot be built.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| maxFAR | 8 ratio | Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013) — cl. 17 para. 3 (1) | confirmed |

> MR33 cl. 5 also caps FAR at 10:1 for high-rise/extra-large; never binding while the plan's 8:1 applies, so not a param.

### R5. FAR bonus

- **Rule** (intensity; applies: when design.farBonusClaims is non-empty; building types: condominium): No FAR bonus is relied upon unless a qualifying measure is documented; cl. 53 (≤ 20 %, ≤ 5× public open space) applies to public buildings only.
- **Interpretation readings run**: 1 per input case (I-far-bonus)
- **Approximate inputs tested at both bounds**: none
- **Other inputs read**: design.farBonusClaims; area measures: planGFA

**How it is checked.** Applies only if the design claims a FAR bonus. With no claim the rule is Not applicable (Pass, labelled). A claim fails unless evidence for it is recorded; a claim with evidence is Unknown, because no bonus rule is encoded.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| maxBonusFraction | 0.2 ratio | Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013) — cl. 53 | confirmed |
| maxBonusPerOpenSpace | 5 ratio | Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013) — cl. 53 | confirmed |
| eligibleUse | public building (อาคารสาธารณะ) under BCA | Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013) — cl. 53 | confirmed |

> Hotel/retail may be public buildings eligible for cl. 53; not encoded -> Not evaluated for those types.

### R6. OSR ≥ 4 %

- **Rule** (open-space; applies: always; building types: condominium, rental-apartment, hotel, office, retail): planOpenSpace / planGFA ≥ 4 %.
- **Interpretation readings run**: 8 per input case (I-gfa-balcony, I-gfa-parking, I-gfa-basement)
- **Approximate inputs tested at both bounds**: plot
- **Other inputs read**: design.plates, site.plot; area measures: planOpenSpace, planGFA

**How it is checked.** Open space ÷ plan floor area (as a percentage) ≥ 4 %, for every planGFA reading and every plot bound. Open space is the plot minus the building's ground footprint.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| minOSR | 4 percent | Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013) — cl. 17 para. 3 (2) | confirmed |

> cl. 17 para. 3 (2) also says open space may not fall below the BCA uncovered open space minimum; that floor is checked by R8 so R6 does not inherit R8's source status.

### R7. Permeable planting ≥ 50 % of open space

- **Rule** (open-space; applies: always; building types: condominium, rental-apartment, hotel, office, retail): Water-permeable planted area ≥ 50 % of open space.
- **Interpretation readings run**: 2 per input case (I-permeable-basis, I-permeable-over-basement, I-permeable-fire-road)
- **Approximate inputs tested at both bounds**: plot
- **Other inputs read**: design.permeableGround, design.basements; area measures: permeableArea, planOpenSpace

**How it is checked.** Water-permeable planted area ≥ 50 % of open space, measured against the open space provided or the minimum required (both readings are run). The design supplies its planted ground as polygons. By default planting over a basement slab, and the fire road, do not count. Both are interpretation questions with default No.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| minPermeableShare | 50 percent | Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013) — cl. 17 para. 3 (2) | confirmed |

### R8. BCA open space ≥ 30 % (residential)

- **Rule** (open-space; applies: always; building types: condominium): Residential building keeps open space (ที่ว่าง) of at least 30 % of the land area (bylaw cl. 52(1); MR33 cl. 6(1) for high-rise/extra-large) AND at least 30 % of its largest single floor (MR55 cl. 33(1)). All bases apply cumulatively.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: plot
- **Other inputs read**: design.plates, site.plot; area measures: bcaOpenSpace, plotArea

**How it is checked.** Open space ≥ 30 % of the plot (residential), at every plot bound.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| minShareOfLand | 30 percent | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 52(1); MR33 cl. 6(1) | confirmed |
| minShareOfLargestFloor | 30 percent | Ministerial Regulation No. 55 B.E. 2543 (2000) under the Building Control Act B.E. 2522, as amended by Nos. 58, 61, 66, 68 — cl. 33(1) | confirmed |

> Non-residential types use other ratios (e.g. 10 %); not encoded.

### R9. Building line setback from public road

- **Rule** (setback; applies: for each fronting public road; building types: condominium): Buildings over 2 storeys or 8 m, or large buildings: road < 10 m → building line ≥ 6 m from road centreline; 10–20 m → ≥ 1/10 of road width from road line; > 20 m → ≥ 2 m from road line. Road < 6 m (any building) → ≥ 3 m from centreline. No part of the building may project into the setback.
- **Interpretation readings run**: 1 per input case (I-road-width)
- **Approximate inputs tested at both bounds**: plot, roads.*.width
- **Other inputs read**: site.roads[].width, design.plates

**How it is checked.** For each public road fronting the plot, measures how far the building line is from the road (centreline or road line, depending on the road width) and compares it with the distance the road's width requires. No part of the building may project into the setback. Road width is an approximate input, tested at both bounds. A road of unknown public status is tested both ways and the result is capped at Conditional.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| under6_fromCentreline | 3 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 50 para 1; MR55 cl. 41 para 1 | confirmed |
| under10_fromCentreline | 6 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 50(1); MR55 cl. 41(1) | confirmed |
| from10to20_fractionOfWidth | 0.1 ratio | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 50(2); MR55 cl. 41(2) | confirmed |
| over20_fromRoadLine | 2 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 50(3); MR55 cl. 41(3) | confirmed |

> High-rise/extra-large buildings also keep ≥ 6 m from public roads under MR33 cl. 4 — checked in R10.

### R10. Distances to boundaries

- **Rule** (setback; applies: always; building types: condominium): Walls with openings/balconies: ≥ 2 m (≤ 2 storeys / ≤ 9 m) or ≥ 3 m (3rd storey up / > 9 m) from private land boundaries. Buildings > 15 m keep ≥ 2 m open space all round. High-rise or extra-large: every outermost part, above or below ground (excluding foundations), ≥ 6 m from other owners' land and from public roads.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: plot
- **Other inputs read**: design.plates, design.basements, site.roads; datums: siteGrade

**How it is checked.** Distance from every wall to the plot boundary: 2 m or 3 m for walls with openings (by height), 2 m open space all round buildings over 15 m, and 6 m from other owners' land and public roads for high-rise or extra-large buildings (above and below ground). Measured at the contracted and expanded plot bounds.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| openingsLow | 2 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 54; MR55 cl. 50(1) | confirmed |
| openingsHigh | 3 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 54; MR55 cl. 50(2) | confirmed |
| aroundOver15m | 2 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 55 | confirmed |
| highRiseAllParts | 6 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 4 | confirmed |

### R11. Road height plane

- **Rule** (height; applies: for each fronting public road; building types: condominium): Height at any point ≤ 2 × horizontal distance from that point, perpendicular, to the opposite line of the nearest public road. Height is to the highest part of the building. Two unequal roads within 60 m, or a corner: use the wider road (MR55 cl. 45–46). Within 100 m of a road ≥ 80 m wide with ≥ 12 m access: use the widest road (bylaw cl. 49 para 2).
- **Interpretation readings run**: 8 per input case (I-road-width, I-height-plane-datum, I-height-plane-road, I-wider-road-relaxation)
- **Approximate inputs tested at both bounds**: plot, roads.*.width, datums.roadCrown, roads.*.public
- **Other inputs read**: site.roads[].width, site.datums.roadCrownAboveSiteGrade, design.plates, design.top; datums: roadCrown, siteGrade

**How it is checked.** Height plane: no point of the building may be higher than 2 × its horizontal distance to the opposite side of the nearest public road. The road width, the road crown level and the plot are approximate inputs, so it is run at both bounds of each. The height is measured above the road crown and above site grade (both readings). Roads of unknown public status are tested as public at their most restrictive plausible position, and the result is capped at Conditional. If a road crown level is not given, the approved default applies (site grade ± 0.5 m), marked assumed, never surveyed, and the result is capped at Conditional.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| ratio | 2 ratio | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 49; MR55 cl. 44 | confirmed |
| widerRoadMaxSpan_m | 60 m | Ministerial Regulation No. 55 B.E. 2543 (2000) under the Building Control Act B.E. 2522, as amended by Nos. 58, 61, 66, 68 — cl. 45, 46 | confirmed |

> Roads with publicStatus 'unknown' are tested both as not public and as public at their most restrictive plausible position (abutting, width 0 if unknown, crown at site grade if unknown); the result is then capped to Conditional.
> MR55 cl. 44 para 3 (MR68): 'other structures that are buildings' on the roof are not counted in height; lift overruns and stair towers are part of the building and are counted.

### R12. Building classification

- **Rule** (high-rise; applies: always (classification); building types: condominium): High-rise: ≥ 23 m from site ground to roof deck floor (gable: top of top-storey wall). Large: floor area > 2,000 m², or ≥ 15 m high with > 1,000 m². Extra-large: ≥ 10,000 m² in one building. Pass = classification identical in every case; Conditional = it flips across tolerance bounds.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: none
- **Other inputs read**: design.top, design.plates, design.basements; datums: siteGrade; area measures: bcaFloorArea

**How it is checked.** Classifies the building: high-rise (≥ 23 m to the roof deck), large (> 2,000 m², or ≥ 15 m high with > 1,000 m²) or extra-large (≥ 10,000 m²). Pass when the classification is the same at every bound; Conditional when it flips with the plot tolerance.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| highRise_m | 23 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 1 'อาคารสูง' | confirmed |
| large_m2 | 2000 m2 | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 5(101) | confirmed |
| largeHeight_m | 15 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 5(101) | confirmed |
| largeAtHeight_m2 | 1000 m2 | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 5(101) | confirmed |
| extraLarge_m2 | 10000 m2 | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 1 'อาคารขนาดใหญ่พิเศษ'; bylaw cl. 5(102) | confirmed |

### R13. High-rise / extra-large site access

- **Rule** (high-rise; applies: when R12 high-rise or extra-large; building types: condominium): One side of the plot ≥ 12 m long abuts a public road with right-of-way ≥ 10 m (≥ 18 m if total floor area > 30,000 m²), continuous to another public road of the same width; the land on that side is ≥ 12 m wide continuously up to the building and kept open for fire appliances.
- **Interpretation readings run**: 1 per input case (I-road-width)
- **Approximate inputs tested at both bounds**: plot, roads.*.width, roads.*.continuity
- **Other inputs read**: site.roads[].width, site.roads[].continuity, site.roads[].plotEdgeIndices, site.plot, design.plates; area measures: bcaFloorArea

**How it is checked.** Applies to high-rise or extra-large buildings. Checks a plot side ≥ 12 m long on a public road of ≥ 10 m (≥ 18 m if the floor area exceeds 30,000 m²) that continues to another road of that width, and a 12 m wide strip kept open for fire appliances. Below the thresholds it is Not applicable (Pass, labelled).

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| minRoadWidth | 10 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 2 para 1 | confirmed |
| minRoadWidthOver30k | 18 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 2 para 2 | confirmed |
| threshold_m2 | 30000 m2 | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 2 | confirmed |
| minFrontage | 12 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 2 | confirmed |
| accessStripWidth | 12 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 2 para 3 | confirmed |

### R14. Fire-access road and appliance bays

- **Rule** (high-rise; applies: when R12 high-rise or extra-large; building types: condominium): A road with traffic surface ≥ 6 m wide, uncovered, all round the building for fire appliances (may lie in setback zones). Also a fire-appliance standing bay ≥ 3 × 10 m (open, not under a link bridge) and an ambulance bay ≥ 2.40 × 7 m with ≥ 2.85 m clearance within 60 m walk of the fire lift/exit.
- **Interpretation readings run**: 1 per input case (I-basement-under-fire-route)
- **Approximate inputs tested at both bounds**: plot
- **Other inputs read**: design.fireRoute, design.plates, design.basements, design.fireAccess

**How it is checked.** Applies to high-rise or extra-large buildings. Checks a fire road ≥ 6 m wide, uncovered, all round the building (it may lie in setback zones); a fire-appliance bay ≥ 3 × 10 m, open and not under a link bridge; and an ambulance bay ≥ 2.40 × 7 m with ≥ 2.85 m clear height and ≤ 60 m from the fire lift. Bays must be rectangles. The ambulance walking distance is declared by the design, not measured. MR33 cl. 29/1(1) also requires the appliance bay to be nearest the external fire-brigade inlet. The clause states no distance, so a declared inlet position is disclosed, not checked, and the rule stays at most Conditional. Below the thresholds the rule is Not applicable (Pass, labelled).

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| roadWidth | 6 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 3 | confirmed |
| fireBayW | 3 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 29/1(1) | confirmed |
| fireBayL | 10 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 29/1(1) | confirmed |
| ambulanceW | 2.4 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 29/1(2) | confirmed |
| ambulanceL | 7 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 29/1(2) | confirmed |
| ambulanceClear | 2.85 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 29/1(2) | confirmed |
| ambulanceWalkMax | 60 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 29/1(2) | confirmed |

> Bays come from DesignInput.fireAccess (contract v2); absent -> Unknown. Bays must be rectangles; a non-rectangular bay is Unknown, not measured.
> The ambulance walking distance is design-declared, not measured by the engine.

### R15. Comprehensive-plan general road-width conditions

- **Rule** (zoning; applies: always; building types: condominium): Any general plan clause tying building size/type to fronting road width.
- **Interpretation readings run**: 1 per input case (I-road-width)
- **Approximate inputs tested at both bounds**: roads.*.width
- **Other inputs read**: site.roads[].width; area measures: bcaFloorArea

**How it is checked.** Plan cl. 17 sets no road-width condition for multi-family residential in Y.10 (confirmed). The plan's general provisions are not reviewed, so the rule shows Pass on cl. 17 but is capped at Conditional.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| y10Clause17 | No road-width condition for multi-family residential in cl. 17 | Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013) — cl. 17 | confirmed |
| generalClauses | (none) | Bangkok Comprehensive Plan Ministerial Regulation B.E. 2556 (2013) — general provisions (not in extract) | unverified |

### R16. Separation between buildings on the same plot

- **Rule** (setback; applies: when more than one building; building types: condominium): Buildings < 23 m on one owner's land: wall-to-wall distances by opening type and height (e.g. ≥ 6 m between opening walls of two buildings 9–23 m high). High-rise separation not set by MR55 cl. 48.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: none
- **Other inputs read**: design.plates

**How it is checked.** Applies when the design has more than one building. Compares the distance between buildings on the same plot with the opening-wall distances of MR55 cl. 48 (for example ≥ 6 m between buildings 9–23 m high). Heights outside 9–23 m are Unknown. A single building is Not applicable (Pass, labelled). The 2543 wording of MR55 cl. 48 differs in structure from the consolidated text, so the source stays secondary.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| openingsBoth9to23 | 6 m | Ministerial Regulation No. 55 B.E. 2543 (2000) under the Building Control Act B.E. 2522, as amended by Nos. 58, 61, 66, 68 — cl. 48(1)(ค) | confirmed |

### R17. Basement placement and use

- **Rule** (envelope; applies: when design has basements; building types: condominium): Basement (floor > 1.20 m below ground) of a high-rise/extra-large building keeps ≥ 6 m from other owners' land and public roads (excluding foundations), is not used for habitation, and stays outside the fire road per I-basement-under-fire-route. ≥ 3 levels or ≥ 7 m below road triggers lift and pressurised escape stair (cl. 8) — disclosed, not checked geometrically.
- **Interpretation readings run**: 1 per input case (I-basement-under-fire-route)
- **Approximate inputs tested at both bounds**: plot
- **Other inputs read**: design.basements, design.fireRoute, site.roads; datums: siteGrade, roadCrown

**How it is checked.** Applies when the design has basements. Basements of a high-rise or extra-large building keep ≥ 6 m from other owners' land and public roads, are not used for habitation, and stay out from under the fire road unless that is allowed (interpretation question, default Not allowed). Deep basements (≥ 3 levels or ≥ 7 m below the road) trigger lift and escape-stair requirements that are disclosed, not geometrically checked. No basement is Not applicable (Pass, labelled).

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| basementDefinitionDepth | 1.2 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 5(14) | confirmed |
| minBoundaryDistance | 6 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 4 | confirmed |
| noHabitation | true | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 7 | confirmed |
| deepTriggerLevels | 3 count | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 8 | confirmed |
| deepTrigger_m | 7 m | Ministerial Regulation No. 33 B.E. 2535 (1992) under the Building Control Act, as amended by Nos. 42, 50, 69 — cl. 8 | confirmed |

### R18. Aviation height limit

- **Rule** (overlay; applies: when overlay present or unknown; building types: condominium, rental-apartment, hotel, office, retail): Inside an air navigation safety zone, construction requires prior written permission; the indicative Gazette-map height is disclosed where available.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: datums.siteGrade
- **Other inputs read**: site.overlays.aviationHeightLimit, site.datums.siteGradeAboveMSL, design.top; datums: MSL, siteGrade

**How it is checked.** Reads the Gazette-derived Don Mueang/Suvarnabhumi safety-zone overlay. State absent gives Pass. Inside a zone gives Conditional: Air Navigation Act B.E. 2497 s. 59 requires prior written permission from the aviation authority, whether or not the indicative Gazette-map height is exceeded. The map-derived height is disclosed when available; fringe cases the simplified geometry cannot prove outside remain Unknown.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| source | site.overlays.aviationHeightLimit | Air Navigation Act B.E. 2497 ss. 58-59 and airport safety-zone notices — Don Mueang notice cl. 2 and appended map; Suvarnabhumi notice cl. 2 | confirmed |

### R19. Special control area

- **Rule** (overlay; applies: when overlay present or unknown; building types: condominium, rental-apartment, hotel, office, retail): Heritage / palace / military or other special control area restrictions.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: none
- **Other inputs read**: site.overlays.specialControlArea, design.top; datums: siteGrade

**How it is checked.** Reads each special control area the plot meets. A stated height limit above site grade is checked (Fail if exceeded). BMA retail/signs areas with encoded restrictions pass for a condominium when none matches. Victory Monument MR B.E. 2563 cl. 1 gives Conditional facade controls (cream walls, dark-grey roof, non-reflective facade) inside 300 m. Phahonyothin MR No. 3/4 remains Unknown because its full effect is not encoded; if applicable it is Conditional, never Fail. State absent gives Pass.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| source | site.overlays.specialControlArea | Special-area control instruments encoded for Bangkok showcase overlays — BMA retail bylaw cl. 3, 4(ค); BMA signs bylaw cl. 4; Victory Monument MR cl. 1; Phahonyothin MR No. 3/4 cl. 3 | confirmed |

### R20. Parking quantity

- **Rule** (parking; applies: condo with any unit ≥ 60 m², or large building (R12); building types: condominium): Validated physical stalls ≥ required. Condo with units ≥ 60 m²: 1 per unit (I-parking-unit-count). Large building: the greater of 1 per 120 m² floor area and the per-use sum; fractions round up per use. Never computed from gross parking area.
- **Interpretation readings run**: 4 per input case (I-parking-unit-count, I-parking-floor-area)
- **Approximate inputs tested at both bounds**: none
- **Other inputs read**: design.parking, design.units; area measures: bcaFloorArea

**How it is checked.** Required stalls = the larger of (a) one per unit of 60 m² or more (readings: those units only, or all units if any reaches 60 m²) and (b) one per 120 m² of building floor area for large buildings (floor area including or excluding parking). Provided stalls are counted only from a physically validated layout (stalls, aisles, columns, ramps, cores and circulation). Every reading is run; Pass only if all pass. Without a validated layout the result is Unknown, labelled "Unverified: layout not established". A stall count estimated from area never passes.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| perUnit | 1 count | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 83(3), 84(3); MR7 cl. 2(3), 3(1)(ค) | confirmed |
| unitThreshold_m2 | 60 m2 | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 83(3); MR7 cl. 2(3) | confirmed |
| largeBuildingAreaPerSpace | 120 m2 | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 84(16), 85; MR7 cl. 3(1)(ซ) | confirmed |

> Provided = countableStalls(layout); null/failed layout -> Unknown, labelled 'Unverified: layout not established' after the Mon 12:00 cutoff.
> MR7 cl. 3(1) applies to the old Bangkok municipal area; the 2544 bylaw sets the same ratios city-wide.

### R21. Stall, aisle and driveway dimensions

- **Rule** (parking; applies: when parking layout present; building types: condominium): Stalls: 2.40 × 5.00 m at 90°, 2.40 × 5.50 m at ≥ 30°, 2.40 × 6.00 m parallel/< 30°. Aisles: ≥ 6.00 m (> 60°), ≥ 5.50 m (30–60°), ≥ 3.50 m (< 30°). Driveway ≥ 6.00 m two-way, ≥ 3.50 m one-way. 90° stalls may not be served by a one-way driveway (MR41 cl. 2(2)). Every stall marked and connected by aisle to driveway and turning area.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: none
- **Other inputs read**: design.parking

**How it is checked.** Reads the physical validator's checks for stall dimensions, aisle widths, every stall reaching an aisle, and circulation connected to the street, and compares each vehicle entrance width with the two-way (6 m) or one-way driveway width. Pass is capped at Conditional because turning areas at dead-end aisles are not encoded.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| stallW | 2.4 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 86; MR41 cl. 2 | confirmed |
| stallL90 | 5 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 86(1) | confirmed |
| stallL30plus | 5.5 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 86(3) | confirmed |
| stallLparallel | 6 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 86(2) | confirmed |
| aisleOver60 | 6 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 88(3) | confirmed |
| aisle30to60 | 5.5 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 88(2) | confirmed |
| aisleUnder30 | 3.5 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 88(1) | confirmed |
| drivewayTwoWay | 6 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 88 para 1; MR7 cl. 8 | confirmed |
| drivewayOneWay | 3.5 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 88 para 1; MR7 cl. 8 | confirmed |

### R22. Ramps, floor slope and clear height

- **Rule** (parking; applies: when parking layout present; building types: condominium): Ramps ≤ 15 %; each run ≤ 5 m rise else a ≥ 6 m landing; curved/helical ramps inner radius ≥ 6 m and ≤ 12 %; ground-level ramp ≥ 6 m from building and vehicle entrances. Parking floor slope ≤ 5 %. Clear height over parking, aisles and ramps ≥ 2.10 m.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: none
- **Other inputs read**: design.parking, design.basements

**How it is checked.** Reads the validator's ramp and clear-height checks (slope, run rise, landings, headroom), and checks that a ground ramp starts at least 6 m from each vehicle entrance and, when the design gives them, each building entrance. Without building entrances that is stated as unchecked. MR41 cl. 4 (clear height) is confirmed against the official Gazette scan, while ramp values remain on Bangkok bylaw cl. 99-100.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| maxRampSlope | 15 percent | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 99 | confirmed |
| maxRunRise | 5 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 99 | confirmed |
| landingLength | 6 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 99 | confirmed |
| curvedMinRadius | 6 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 99 | confirmed |
| curvedMaxSlope | 12 percent | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 99 | confirmed |
| rampFromEntrance | 6 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 99 | confirmed |
| maxFloorSlope | 5 percent | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 100 | confirmed |
| minClearHeight | 2.1 m | Ministerial Regulation No. 41 B.E. 2537 (1994) under the Building Control Act — cl. 4 | confirmed |

### R23. Vehicle entrance location

- **Rule** (parking; applies: when parking layout present; building types: condominium): Entrance centreline not at a junction and ≥ 20 m from the start of a public junction's curve; ≥ 50 m from the foot of a bridge ramp; car parks with ≥ 15 spaces connect to a public way ≥ 6 m wide continuing to a wider road.
- **Interpretation readings run**: 1 per input case (I-road-width)
- **Approximate inputs tested at both bounds**: plot, roads.*.width
- **Other inputs read**: design.vehicleEntrances, site.trafficFeatures, site.roads, design.parking

**How it is checked.** Checks each vehicle entrance: it sits on the frontage of its road, and is the required distance from the nearest junction and bridge-ramp point (straight-line distance, with the point's own tolerance applied at both bounds). A junction point on a road of unknown public status can only give Conditional. Also checks the access-road width conditions for larger parking counts.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| fromJunction | 20 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 89; MR7 cl. 8(1) | confirmed |
| fromBridgeRamp | 50 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 91; MR7 cl. 8(2) | confirmed |
| accessRoadMin | 6 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 90 | confirmed |
| accessRoadTrigger | 15 count | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 90 | confirmed |

> Distances are straight-line from the entrance centre to the junction curve start / ramp foot, shortened by the point tolerance (stricter than measuring along the kerb).
> Junction points whose provenance note starts "PUBLIC STATUS UNKNOWN:" can only make the result Conditional, never Fail.
> trafficFeatures.state unknown, or no vehicle entrances -> Unknown.

### R24. EIA requirement

- **Rule** (process; applies: always; building types: condominium): Residential building with ≥ 80 units or ≥ 4,000 m² floor area requires an approved EIA: best status Conditional.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: none
- **Other inputs read**: design.units.count; area measures: bcaFloorArea
- **External approval required**: yes (best status Conditional)

**How it is checked.** Residential building with ≥ 80 units or ≥ 4,000 m² floor area needs an approved Environmental Impact Assessment. This is external approval, so the best status is Conditional.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| unitThreshold | 80 count | Enhancement and Conservation of National Environmental Quality Act B.E. 2535 + MoNRE notification on projects requiring EIA — residential building category | unverified |
| areaThreshold | 4000 m2 | Enhancement and Conservation of National Environmental Quality Act B.E. 2535 + MoNRE notification on projects requiring EIA — residential building category | unverified |

### R25. Building line facing the public way

- **Rule** (envelope; applies: always; building types: condominium): A building on a public way (not providing the cl. 52(6) front open space) has its road-facing building line longer than 1/8 of its outer perimeter and within 20 m of the public way. Otherwise (buildings > 2 storeys/8 m not on a public way) a front open space ≥ 6 m (≥ 12 m if > 3 storeys) connected by a ≥ 6 m road is required.
- **Interpretation readings run**: 1 per input case
- **Approximate inputs tested at both bounds**: plot
- **Other inputs read**: design.plates, site.roads

**How it is checked.** Checks that the building's road-facing line is longer than 1/8 of its outer perimeter and within 20 m of the public way. If not, the front open space alternative (cl. 52(6)) is not encoded, so the result is Unknown, never Fail.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| minFacingShare | 0.125 ratio | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 53 | confirmed |
| maxDistanceToWay | 20 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 53 | confirmed |
| frontOpenSpaceOver3Storeys | 12 m | Bangkok Building Control Bylaw B.E. 2544 (2001) (ข้อบัญญัติกรุงเทพมหานคร เรื่อง ควบคุมอาคาร พ.ศ. 2544) — cl. 52(6) | confirmed |

### R26. Design inside allowed envelope

- **Rule** (envelope; applies: always; building types: condominium): Every plate, basement and roof structure lies within the envelope built from R9–R11, R14, R17–R19 in every case.
- **Interpretation readings run**: 8 per input case (I-height-plane-datum, I-height-plane-road, I-wider-road-relaxation, I-basement-under-fire-route)
- **Approximate inputs tested at both bounds**: plot, roads.*.width, datums.roadCrown
- **Other inputs read**: design.plates, design.basements, design.top; datums: siteGrade, roadCrown, MSL

**How it is checked.** Composite: the worst status of its component rules (R9, R10, R11, R14, R17, R18, R19). It has no source or parameters of its own.

| Parameter | Value | Source (clause) | Verification |
|---|---|---|---|
| composedOf | R9,R10,R11,R14,R17,R18,R19 | Composite of listed rules — null | unverified |

