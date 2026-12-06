# Fact sheet for the submission write-up

Raw material only: facts, decisions, evidence pointers and open caveats. It is deliberately not polished submission prose.
Current as of 2026-12-06 21:20 IST. The hard deadline is Monday 2026-12-07 17:25 IST.

## Links and identity

- Live app: https://bangkok-y10-condo-feasibility.vercel.app
- Repository: https://github.com/anmolbajpai24/bangkok-y10-condo-feasibility (private until Anmol approves making it public)
- Assignment clock: started Saturday 2026-12-05 17:25 IST; hard deadline Monday 2026-12-07 17:25 IST.
- Product: a Bangkok Y.10 condominium feasibility checker. A user draws or edits an irregular plot on a real Bangkok map, or loads one of three researched candidate plots. The tool detects road frontage and overlays, calculates an allowed envelope, generates concept designs, and evaluates 26 planning/building checks live.

## Current showcase result: site A, Sukhumvit / Soi 53

Site A is OSM way/303716617, an OSM-traced outline rather than a cadastral parcel: 5 vertices, about 8,290.76 m² in the current evaluation, in BMA zone Y.10 (`ย.๑๐-๔`). Boundary tolerance is ±3 m. It fronts Sukhumvit Road and Soi 53; widths and continuity are evidenced from BMA road layers, with an OSM service lane treated as a restrictive unknown-status road case.

Latest signed-out production capture (2026-12-06 15:48 UTC, files in `docs/evidence/g2/`):

| Concept | Form | Height | Storeys | Units | GFA | FAR nominal | Validated stalls / required | Rule statuses |
|---|---|---:|---:|---:|---:|---:|---:|---|
| C | Podium tower: 8 parking floors below a stepped tower | 60.10 m | 19 | 142 | 31,007.4 m² | 3.74 | 261 / 259 | 16 Pass, 7 Conditional, 3 Unknown, 0 Fail |
| B | Linear slab along the main road | 21.00 m | 6 | 49 | 9,729.1 m² | 1.17 | 103 / 82 | 17 Pass, 6 Conditional, 3 Unknown, 0 Fail |
| A | Lower L-shaped fallback | 15.00 m | 4 | 16 | 9,992.1 m² | 1.21 | 132 / 84 | 17 Pass, 6 Conditional, 3 Unknown, 0 Fail |

The two showcase designs required by the brief are C and B on the same real site. Both are materially different, both use physically validated parking layouts, and neither has a Fail. The generation run captured in production did not stop early.

Remaining Unknowns in all three production designs are R18 (aviation height control), R19 (special control areas), and R26 (the composite design/envelope check, because it includes them). R15 is now Conditional. Overall remains Unknown rather than Pass because unresolved external sources cannot honestly be upgraded.

## What the checker enforces

- Four statuses only: Pass, Fail, Conditional, Unknown. Conditional and Unknown never use Pass styling.
- A Pass requires a confirmed rule and compliance under every applicable interpretation and every applicable input-tolerance case.
- Approximate plot boundaries and road widths are tested at contracted, nominal and expanded cases. Sources and tolerances are displayed beside the inputs.
- Legal floor-area measures are separate; a generic floor-area total is not reused across tests.
- Invalid or self-intersecting geometry is rejected with located errors. It is never silently repaired or reshaped.
- Parking cannot pass from a gross-area estimate. It requires a validated physical layout with stalls, aisles, columns, ramps, core/obstacles and circulation.
- Contract version in the current app is v4. Contract v4 defines plot tolerance bounds as erosion/dilation; the drawn plot itself is never changed.

## Candidate plots B and C after the short-edge fix

The short-edge problem was real: the earlier edge-offset method collapsed or flipped edges shorter than about twice the tolerance. Candidate B has a 1.1 m edge at ±3 m and candidate C a 2.4 m edge at ±5 m.

The user-approved erosion/dilation fix landed in contract v4 and implementation commits b2c90c3 (geometry), 4d8036a (rules evaluators) and 23cd0de (UI display). Pinned tests now show:

- Candidate B: the short edge disappears only at the contracted tolerance bound; the contracted plot remains one piece, designs are generated, and none has a Fail. Unknowns come from road/junction inputs rather than plot collapse.
- Candidate C: the short edge is likewise traced as absent at the contracted bound. The original empty search was not proof of statutory no-fit: preset slabs were too large, and parking-demand sizing applied the large-building ratio to small buildings too. The approved smaller low-rise/one-basement fallback now generates a concept with physically validated parking and no failed rule in the pinned fixture. R20 itself is unchanged; unresolved site evidence remains Unknown/Conditional.
- Candidate A: every edge survives at both bounds, and the contracted/expanded areas straddle the nominal plot as expected.

## Data sources and legal verification

- Zoning: BMA GI_Platform `BMAGI_Planing/MapServer/1`, the B.E. 2556 comprehensive-plan land-use map. Y.10 is `ย.๑๐`; the service publishes FAR 8.0 and OSR 4.0 fields, but legal values are checked against the legal texts.
- Roads: BMA `ROAD/ROAD_BMA/FeatureServer` layers 0–2, queried read-only only. `ROAD_WIDTH` is treated as right-of-way; width usually carries ±1.0 m unless source disagreement requires wider tolerance.
- Plot boundaries: OpenStreetMap/Overpass, ODbL. No open cadastral source was found, so every outline is labelled OSM-traced and not a title-deed parcel.
- Context buildings: BMA basemap buildings surveyed in 2008, reduced to geometry/storeys/year; owner/address fields are excluded. OSM is used for newer-building evidence where available.
- Gazette cross-check: all five supplied Gazette PDFs were verified as genuine scans. 70 of 78 rule parameters are marked confirmed. No rules value differed from the Gazette text in the cross-check.
- Still not confirmed: R15 general clauses; MR55 cl.48 separation; aviation; special-area bylaws; MR41 clear height; EIA thresholds. These are why related results remain Conditional or Unknown.
- BMA's zoning/building layers have copyright ownership but no open licence statement. This is recorded as open risk R-1.

## Key decisions and reasons

- **Site A over B/C:** A was chosen because B has standing buildings including a sports hall and C has uncertain frontage. A is fairly regular but real and traceable; irregularity is still exercised through B/C fixtures and hand-drawn plots.
- **Two showcase designs:** C (podium tower) plus B (linear slab), both on site A. Concept A remains a lower fallback.
- **Strictest reading governs:** ambiguous legal readings run as multiple interpretation cases by default. Narrowing to one reading is a disclosed user choice.
- **Road of unknown status:** the SKV53 service lane is tested both ways: ignored if not public, and treated as restrictive if public. Results relying on it are capped Conditional.
- **Road crowns:** absent crown measurements are assumed at site grade ±0.5 m, clearly labelled assumed rather than surveyed. This makes the height plane evaluable but caps dependent results.
- **No permeable fire road by default:** a fire road does not count as planted/permeable unless the user explicitly chooses that interpretation.
- **No mechanical parking credit:** no source was found that lets mechanical stalls count, so they are not used.
- **No FAR bonus:** the app does not claim a transit or other FAR bonus; Thong Lo BTS distance is displayed as context only.
- **Displayed envelope is conservative:** it is the space surviving every applicable interpretation and tolerance case, not the nominal-only envelope.
- **Setback geometry:** Euclidean distance to boundary segments, producing rounded reflex corners. The legal text refers to distance from the boundary line; a squared corner had no textual basis.

## AI mistakes or overclaims that were caught

Use these as material for the required note on what the AI missed and how it was caught:

1. **Clock/deadline confusion.** Early planning used a stale 18:00 assumption. The confirmed clock is start Saturday 17:25 IST and deadline Monday 17:25 IST. The correction matters because feature freeze and the final buffer depend on it.
2. **Tower-height overclaim.** A rules memo first said a 1,000 m² plate could fit to about 75–80 m. Rechecking the tapering envelope showed the large plate fit only to about 45 m and a 22–24-storey tower was impossible. Concept C was revised to a stepped design topping at 60.1 m (concept implementation commit 04c11c7).
3. **Parking optimism.** Early high-rise reasoning treated parking demand/supply too optimistically. The accepted design only passed after a physical multi-floor podium packer, column-grid phase search and validation produced 261 real stalls against 259 required; unsuccessful packer candidates remain visible in the generation notes.
4. **R14 fire-inlet gap.** R14 initially could not represent the fire-brigade inlet position. MR69 was then read, contract v3 added the inlet field (commit 8502fac), and R14 remains Conditional where the legal text gives no maximum distance rather than inventing one.
5. **R15 missing.** R15 was initially unimplemented/Unknown. It was implemented in a28ba0f, but is capped Conditional because the plan's general provisions remain unreviewed.
6. **Short-edge collapse.** The original tolerance-bound method collapsed short edges and made candidates B/C unknown or designless. The user-approved erosion/dilation model fixed the geometry while preserving the drawn plot; pinned tests now cover B, C and vanished frontage edges.
7. **Deploy/process incidents.** Two deploys accidentally included uncommitted work from the shared tree, and one worktree-cleanup incident emptied shared `node_modules`. The response was a guarded deploy script that requires a separate clean worktree, HEAD equal to origin/main, typecheck/unit/e2e passes, and production verification.

## Verification already available

- Latest local unit/typecheck baseline on the edge-label branch: TypeScript clean; 454 unit tests passed, 7 skipped.
- Production G2 check run signed out on 2026-12-06: candidate A generated concepts C and B, each with all 26 rules and zero Fail.
- `docs/evidence/g2/designs.json` has the full per-rule production matrix; `comparison.png` and the three section screenshots are beside it.
- Golden rectangle e2e coverage compares all 26 checklist and design statuses against `tests/fixtures/golden/rect-40x50/expected-lowrise.json`.
- Geometry has Shapely parity tests and an adversarial fuzz harness covering invalid shapes, duplicate/unclosed rings, swapped coordinates, non-finite values, holes, multipolygons, slivers, combs, stars, near-collinear runs and 2,000-corner plots. The first large seeded sweep exposed a harness tolerance mistake, not a geometry failure: dense engine-output arcs must be checked at the 1 µm output grid rather than the 1 mm user-plot rule. After that correction, `FUZZ=1 FUZZ_N=40 FUZZ_SEED=20261207` passed 207 validation cases and 52 valid plots through concepts/evaluation with zero problems.

## Known caveats to state plainly

- Overall status is Unknown, not because the software is incomplete in general, but because aviation, special-control-area and composite inputs lack confirmed sources.
- OSM boundaries are not surveyed or cadastral. Ownership is unknown. Site A is a hypothetical feasibility study, not a claim about the real project on the land.
- BMA GIS layers have no open licence statement.
- Some legal amendments and external approvals were not read; those rules are capped rather than upgraded.
- The production site had not yet been redeployed with the final edge-number labels when this fact sheet was written. The edge-label implementation is in the PR branch, not necessarily live.
