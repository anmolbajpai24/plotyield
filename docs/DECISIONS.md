# Decision log

## Confirmed project decisions

- **Clock:** start Saturday 5 December 2026 at 17:25 IST (11:55 UTC); hard deadline Monday 7 December 2026 at 17:25 IST (11:55 UTC).
- **Schedule:** use the revised plan's milestones with a 14:30 Monday feature freeze, 14:30–16:45 submission window, and 16:45–17:25 final buffer. Do not use the stale 18:00 deadline.
- **Approximate inputs:** each carries a visible source and tolerance. Re-run applicable compliance checks with the boundary contracted and expanded by that tolerance. Pass only when compliance holds for all cases; show the source and tolerance alongside the result.
- **Agent operation:** use the five existing Herd agents and their existing approval safeguards. Keep strict ownership of assigned paths and explicit coordination for shared contracts.
- **Showcase:** one real, irregular Bangkok Y.10 site, with two materially distinct building concepts on that same plot. Keep the 40 × 50 m rectangle as a golden test case.
- **Parking:** no Pass from gross-area estimates. Require a physical layout validation; after the Monday 12:00 cutoff report “Unverified: layout not established” if it has not passed.
- **Contract:** rules owns engine contract v1. Freeze only after all five agents acknowledge the same version; document later version changes and collect acknowledgements.

## Data sources (Phase 0, provisional; reported by map, 2026-12-06)

Each entry is a source decision. What a field means legally belongs to rules and is not decided here.

- **Zoning:** BMA GI_Platform `BMAGI_Planing/MapServer/1`, the land-use map of the B.E. 2556 (2013) comprehensive plan. Y.10 = `ย.๑๐`, 13 polygons. The service publishes FAR 8.0 and OSR 4.0 fields, and its setback and height fields are 0. Rules decides how these fields are used, and setbacks and height come from the legal text (rules). Status: approved for use. CORS works from localhost and from `*.vercel.app`. **Licence:** the copyright holder is BMA City Planning Dept and no open licence is declared. Map is checking data.go.th. This is open risk R-1.
- **Road width:** BMA `ROAD/ROAD_BMA/FeatureServer` layers 0–2 (`ROAD_WIDTH` = right-of-way, `SURFACE_WIDTH`). Status: approved, **read-only `/query` only, never `applyEdits` or any write call**, even though the service advertises edit capability. Which width field applies to which rule is rules' call.
- **Plot boundaries:** OSM (ODbL) via Overpass. No cadastral source is available: DOL LandsMaps has no open API or licence. Every candidate is labelled "OSM-traced, not a title-deed parcel", with a stated tolerance and the basis for it. Status: approved.
- **Draft 4th-revision plan (Plan4BKK):** excluded from rule inputs because it's a draft. It may be cited in the write-up as context only.

## User decisions, Sun 6 Dec ~02:35 IST

- **Building type (scope):** the contract gains a `buildingType` input before v1 freezes. Only condominium has rules in v1. Switching to another type recalculates live and shows rules that were not evaluated for that type as such. Reason: the GM brief requires that changing the building type updates everything.
- **Context building heights:** approved to use BMA basemap layer 3 buildings (`BL_NSTOREY`, surveyed 2008), credited to BMA, under licence risk R-1. Owner, address and any other personal fields are removed in `scripts/data` at extraction and never reach `public/data` or git. OSM height coverage is 0–5 %.
- **Git:** local commits are approved, and so is a push to GitHub (account anmolbajpai24). The repo is **private** until submission prep. It must be made public by the 14:30 Monday submission window, because the brief requires links viewable by anyone.

## Rules decisions recorded (owner: rules)

- `plotArea` = grid area in EPSG:32647. Ellipsoidal area is disclosed only (rules, contract draft 24be619e).
- Confirmed from the BMA B.E. 2556 plan, cl. 17 and 53: FAR ≤ 8:1, OSR ≥ 4 %, permeable planting ≥ 50 % of open space, condominium not prohibited in Y.10, cl. 53 bonus for public buildings only. The Building Control Act values (MR55, MR33, MR7) are unverified. Open risk R-2.

## G0 closed, Sun 6 Dec ~03:05 IST

- All G0 acceptance items have evidence: the UI is deployed and opens signed out; the map renders, draws and edits, with BMA tested and three sites scored; geometry agrees with Shapely; contract v1 and the R1–R26 skeleton are done with golden statuses; v1 is frozen with five acks.
- **Provisional showcase site: A, Sukhumvit / Soi 53 (SKV53, OSM way/303716617, Y.10 ย.๑๐-๔)**, chosen by the user. Final confirmation waits until Phase 2 has two acceptable designs (CLAUDE.md). B stays the fallback.
- **Design guidance for A (from rules):** keep the tall mass in the Sukhumvit half, with its nearest road unambiguous by more than the tolerance, and keep the Soi 53 side low.
- **Interpretation defaults approved by the user:** add `I-height-plane-road` (nearest-to-building / nearest-to-point) and `I-wider-road-relaxation` (applies / not-applied), both with BOTH options applicable by default, so the stricter reading governs. Narrowing to one reading is a disclosed user choice.
- **Interpretation defaults approved retroactively by the user:** `I-height-plane-datum`, `I-parking-unit-count` and `I-parking-floor-area`, each with ALL options applicable by default.
- **Contract v2:** the director has authorised rules to draft one additive bump covering R14 (fire-appliance and ambulance bays, MR33 cl.29/1) and R23 (junction and bridge-ramp positions, bylaw cl.89/91). Target: frozen before Phase 2a at 20:00.

## Rules decisions, Phase 1 (owner: rules; recorded by director)

- **Setback distance convention:** Euclidean distance to the boundary segments, so reflex corners are rounded, not squared. Basis: MR33 cl.4 and bylaw cl.50 and 54 state a distance "ห่างจากแนวเขต … ไม่น้อยกว่า X เมตร" from the boundary line itself. A squared corner has no textual basis, so this is not offered as an interpretation option. Effect: about 7.7 m² per 270° corner at 6 m (rules, f02ec3a; geometry asked).
- **R11 height plane:** v1 enforces 2 × the distance to the far side of the nearest public road, under both datum readings. The MR55 cl.45–46 wider-road relaxation is not yet applied. That is stricter than the law and so conservative, but it matters for site A's Soi 53 side.
- **Roads of unknown public status (rules, adopted from a director proposal):** these are evaluated as a case pair, `roads.<id>.public`. In one case the road is not public and ignored. In the other it is public at its most restrictive plausible position: abutting, width 0 if unknown, crown at site grade if unknown. R11 must comply in both cases and is still capped to Conditional with the cap "publicStatus unverified". The envelope includes that road's plane, with a note. This applies to SKV53's OSM service lane (way/607897971) at edge 0. In v1 the lane is placed at the plot edge; v2's `offsetFromPlotEdge` restores the real gap of about 4.4 m. Status is never inferred as private from absence in the BMA register.
- **R10 openings:** wall openings are assumed present, giving the stricter 2/3 m distances below the high-rise regime.

## Contract history

No contract version has been frozen yet. Phase 0 must produce the draft and collect all five acknowledgements before G0 freeze.

- Drafts superseded: `c539009c…` (geometry review), `4cac934d…`, and `24be619e…` (acked by rules and map; superseded by the buildingType revision the user approved).
- **v1 FROZEN, Sun 6 Dec 2026 02:46 IST.** `src/contracts/engine.ts` sha256 `8c67f3b1922dc2a70cee461ce31e3885ba22f463ea1a3b1f0ce14fc3fea3626e` (LF line endings), re-verified on disk at the time of freeze. The same hash was acked by all five owners, each with evidence:
  - rules: the author; tsc exit 0, vitest 90/90, validateRulesFile clean.
  - director: reviewed `git diff 3fee0bf` (+36/−3); tsc exit 0, vitest 90/90.
  - geometry: geometry section unchanged from the reviewed 24be619e; geom tests 61/61.
  - map: re-hashed; no change to RoadFrontage, LocalFrame, Polygon or provenance.
  - ui: consumes it cleanly; tsc exit 0, vitest 90/90, Playwright 4/4 locally and against production while signed out.
- Committed in git as **20b5c67** (blob e289e05). `git show 20b5c67:src/contracts/engine.ts | sha256sum` = 8c67f3b1…, verified by the director. `.gitattributes` eol=lf (3933348) keeps the hash stable on Windows checkouts.
- **v2 candidate: `83c012298e3e1985e85b368cf2830cb5546590880c9899310e73a75302c353a5`**, circulated by rules Sun 6 Dec ~03:15 IST. Additive over v1. Design is in `src/contracts/V2-DRAFT.md` (5399e88e…; design approval only, not acked as the contract), plus `offsetReference` ("near-boundary" | "centreline"), which map's objection added.
  - Acks: rules ✓; director ✓ (reviewed `git diff` against v1, +58/−4, tsc clean); map ✓ (diff checked against the draft); geometry ✓ (diff checked; plane formulas confirmed with rules); ui ✓ (diff checked; consumes the constant; tsc clean).
- **v2 FROZEN, Sun 6 Dec 2026 ~03:12 IST** at `83c012298e3e1985e85b368cf2830cb5546590880c9899310e73a75302c353a5`, re-verified on disk at freeze. Committed as **230aa35**: `git show origin/main:src/contracts/engine.ts | sha256sum` = 83c01229…, verified by the director. Rules checked it in a clean worktree: tsc 0, vitest 171 passed and 4 skipped.
- **Strictest plane per road (rules):** one envelope plane per road, the strictest bound over all applicable readings, applied at z − crown + lowerBy_m.
  - widthUsed_m = W − tolerance, or 0 if the width is unknown.
  - nearLineOffset_m = the contracted offset; for a centreline reference, minus w/2.
  - lowerBy_m = max(crown under the site-grade reading, crown tolerance under the road-crown reading).
  - evaluate() still checks R11 for each reading separately.
- **Displayed envelope (director product decision):** the envelope drawn for a site is the space allowed in every applicable interpretation reading and tolerance bound, the same standard as a Pass. It is never the nominal-only space. How each plane is placed legally remains rules' call.

## User decisions, Sun 6 Dec ~14:15 IST

- **`datums.roadCrown.unknownStatusRoad` default approved:** a road of unknown public status with no crown level is assumed to have its crown at site grade ±0.5 m. It is labelled assumed, never surveyed, and caps dependent checks at Conditional. Effect: SKV53's lane plane can be placed, so site A's R11 and envelope become Conditional instead of Unknown.
- **Not-applicable rules:** shown as "Pass (n/a)" only when the applicability test rests on a confirmed threshold. If the test rests on an unconfirmed (secondary or unverified) threshold, such as the 23 m high-rise line before the Gazette check, the rule stays Conditional and the reason is shown.

- **`datums.roadCrown.publicRoad` default approved (~14:30):** a public road with no crown level is assumed to have its crown at site grade ±0.5 m, labelled "assumed, not surveyed". It caps dependent checks at Conditional. A user-entered or surveyed value overrides it per road.

## Gazette cross-check (rules, Sun 6 Dec ~14:30 IST)

- All five PDFs are genuine Royal Gazette scans of the cited issues (rules read the mastheads, and the sha256 values match `docs/sources/gazette/README.md`).
- **No rules.json value differs from the Gazette text.** 64 citations move to `confirmed`, each citing the Gazette page and the PDF sha256. Caveat: MR55 amendments No. 58, 61 and 66, and any later bylaw amendments, were not read. The confirmations rest on the 2543 text agreeing with ASA's consolidation.
- **Still secondary (8 citations):** MR33 cl. 29/1 fire and ambulance bays (MR69 not supplied); MR41 cl. 4 2.10 m clear height (not supplied); MR55 cl. 48 separation (the amendment structure is unread; the value is the same). NEQA (R24), aviation and special-area sources remain unverified.
- **Noted, no value changes, all stricter than or equal to the law:**
  - Bylaw cl. 50 para 2 exemption for small houses is not encoded.
  - R23 treats every supplied junction point as a "ทางร่วมทางแยก", although cl. 5(28) requires ways ≥ 6 m wide and ≥ 200 m long.
  - The MR33 cl. 5 FAR 10:1 cap is looser than Y.10's 8:1.
  - The MR68 rooftop-structure height exclusion is not applied.
  - Bylaw cl. 95–96 open parking floors are covered by the high-rise 6 m setback.
- **Effect on golden low-rise:** R8–R14 and R25 move from Conditional to Pass; R13 and R14 show Pass (n/a). R3 stays Conditional (continuity is assumed).

## Site A overlay rulings (rules, Sun 6 Dec ~14:35 IST; evidence from map)

- **specialControlArea: present.** A lies in BMA bylaw areas 7.1 (retail/wholesale commercial buildings, B.E. 2548, area 3) and 7.2 (signs, B.E. 2549, area 3), per BMA layer BMAGI_Planing/MapServer/2. R19 stays Unknown until rules reads both texts. Once read, any area that doesn't restrict a condominium is listed in R19 `reviewedAreas` (a data change). R19 can pass only when every present area is listed. It stays capped at Conditional, because the layer covers BMA bylaws only and not ministerial-regulation zones.
- **Encoding convention (v1/v2 workaround, v3 candidate):** the contract's `specialControlArea.value` holds one `{name, maxHeight?}`, so map lists several areas in `value.name` separated by `" ; "`, each starting with a stable id (e.g. `BMA-7.1 …`). A future contract version should make this an array.
- **transitStationDistance:** 135 m ±80 m to Thong Lo BTS. No implemented rule reads it, and no transit FAR bonus is claimed (`I-far-bonus = none`). It is shown for display only.
- **aviationHeightLimit: unknown.** A is 17.5 km from Suvarnabhumi and 21.1 km from Don Mueang. CAAT guidance is not the instrument in force. It could support "absent" only as `secondary`, capped at Conditional, and only if it explicitly covers A's location. Pass needs the Gazette safety-zone notices. R18's own params are unverified, so R18 and R26 are Conditional at best. That is acceptable for G2 as a plainly stated condition.

## Concept designs, first pass (rules, Sun 6 Dec ~15:00 IST)

- `generateConcepts(site, rules)` is a pure function built on geometry's massing and parking operations. Envelopes are intersected across the contracted and expanded plot bounds. Entrances are ≥ 27 m beyond the R23 minimum from every junction point after tolerance. Parking counts only validated stalls.
- **Design assumptions (not legal values; rules, updated Sun 18:35):**
  - Floor-to-floor: residential 3.0 m; podium parking 3.2 m; ground floor 4.5 m; basement 2.9 m.
  - Straight ramps at 14 %.
  - Concept C: entrance 9 m from the podium edge. Site A's tower-grid phase and ramp side are stored from the offline 9-phase search (`GRID_HINTS`, keyed by plot coordinates); other plots try 3 phases at podium heights 7, 8 and 9.
  - Generation time on site A: about 170 ms warm, 540 ms cold, for C, B and A together (after geometry d1d14d0).
- **Site A result:** A is an L-shape, 3 storeys, about 12 units, 154 stalls. B is a linear slab on Sukhumvit, 6 storeys, about 49 units, 87 stalls. Nothing fails. Remaining Conditionals come from inputs, not geometry: R2, R3, R11, R18, R19, R21, R22, R24. R15 is not implemented.
- **Open problem (director):** both designs are low-rise, under 23 m and 10,000 m², on a plot whose plan FAR allows about 57,000 m² at the contracted bound. Rules found high-rise failing on (a) parking under the strictest reading, which caps a basement-only layout at about 48 m² of plot per stall, and (b) the high-rise 6 m fire road displacing the R7 planting. Being investigated: above-grade podium parking, mechanical stalls, and whether a fire road may be permeable. Any change to an interpretation default would go to the user.

- **Rules memo on high-rise (~17:30):**
  - The strictest parking reading (parking floor area counted, I-parking-floor-area = included) does **not** block a tower. It costs about 2 extra podium floors: 6 podium parking floors at about 57 stalls each against about 325 demanded, for a 25-storey, ~230-unit tower.
  - FAR is not binding (about 39,000 of 57,384 m²). The height planes cap a 1,000 m² plate at about 75–80 m.
  - Mechanical stalls are not used (no source lets them count).
  - Plan: concept C, a point tower on a podium with 6 parking floors. A and B stay as fallback. Geometry builds the multi-level podium packer and column-grid bays (about 4.5 h).
- **User decision (~17:30): `I-permeable-fire-road` default NO.** A fire road never counts as planted or permeable ground unless the user explicitly selects the other reading, which is shown as disclosed. Rules also fixes a defect: the fire route is now subtracted from permeable ground.

- **Revised (rules, ~17:45):** site A's envelope tapers hard. The largest podium rectangle at 24 m is about 54×36 (1,944 m²), and a 1,000 m² plate fits only up to about 45 m. The earlier "1,000 m² to 80 m" was wrong. A 22–24-storey tower is not possible on A under any reading.
  - Concept C is a 54×36 podium with 6 parking floors and a stepped tower to about 60 m: about 17 storeys and about 125 units. Demand is about 213 stalls (area-bound).
  - Measured supply (geometry): about 44–50 per floor without the tower grid, and about 30 with it. So the grid is usable only if the phase search recovers about 6 per floor.
- **Showcase pair (director):** C (podium tower) + B (6-storey linear slab), both on site A, provided C passes. A stays the site: B's standing sports hall and C's unconfirmed frontage are worse problems than A's taper.
- **Contract v3, approved in principle (director), additive only:** `fireAccess.fireBrigadeInlet?: Vec2 | null`, which R14 needs to reach Pass for a high-rise (MR33 cl. 29/1(1), confirmed via MR69), and optional `specialControlArea.value.areas[]`, replacing the " ; " convention. Drafted after C's first validated pass; frozen before the Mon 14:30 feature freeze.

## G2 interim evidence (rules, Sun 6 Dec ~18:10 IST; site-A test fixture, default readings)

| | C: podium tower | B: slab |
|---|---|---|
| Top | 60.1 m | 21 m |
| Storeys | 8 parking podium + 10 tower | 5 |
| Units | 142 | 49 |
| Validated stalls / required (strictest) | 261 / 259 | 103 / 80 |
| FAR at contracted bound (cap 8) | 4.32 | 1.36 |

- **No Fail in either design.**
- **Pass:** R1, R3, R4, R6–R10, R12, R20, R23, R25, plus R13 for C.
- **Pass (n/a):** R5, R16, R17, plus R13 and R14 for B.
- **Conditional, each with a stated reason:**
  - R2: zone assumed.
  - R11: crowns assumed; lane public status.
  - R14 (C only): fire-brigade inlet position not modelled; v3 adds it.
  - R18: aviation unverified.
  - R19: bylaws 7.1 and 7.2 unread.
  - R21: dead-end turning areas not encoded.
  - R22: MR41 is secondary.
  - R24: EIA.
  - R26: the worst of its components.
- **Unknown:** R15. Being re-encoded as Pass on the confirmed plan cl. 17, capped Conditional because the plan's general provisions are unreviewed (director approved).
- **Design notes:** C's tower column grid needs transfer beams at up to 7 columns per floor. `generateConcepts` returns [C, B, A] (57ff559). A production-sourced matrix with live map inputs is still to come.

## G2 evidence from production (ui, Sun 6 Dec ~18:25 IST; real map inputs, candidate A, auto-generated)

- Deployed 7482e84; evidence generated at 57ff559. Production e2e passes signed out, 15/15, including "C and B on candidate A have zero Fail".
- **C (podium tower):** 60.10 m; 20 storeys (8 parking floors plus the tower); 142 units; GFA 31,010 m²; FAR 3.74 nominal, 4.32 at the contracted bound. Parking: 261 validated stalls against 259 required. Statuses: 16 Pass, 6 Conditional, 4 Unknown, 0 Fail.
- **B (slab):** 21 m; 6 storeys; 49 units; FAR 1.36 at the contracted bound; 103 stalls against 82 required. Statuses: 17 Pass, 5 Conditional, 4 Unknown, 0 Fail.
- **The 4 Unknowns:**
  - R15: since resolved to Conditional by a28ba0f.
  - R18: aviation, not checked on real inputs.
  - R19: bylaws 7.1 and 7.2 present but their texts unread.
  - R26: the worst of its components.
  - The overall status is therefore Unknown on production until the bylaw and CAAT texts arrive.
- Evidence files (designs.json and screenshots) are in ui's scratchpad. Copy them into the repo before submission.

## Short-edge fix: tolerance bounds by erosion (user decision, Sun 6 Dec 19:47 IST)

- **Problem:** the ±d plot bounds offset each edge line and keep the vertex count. An edge shorter than about 2d vanishes or flips, the bound returns `offset-collapsed`, and every result at that bound is Unknown with no designs. That hits candidates B (a 1.1 m edge at ±3 m) and C (a 2.4 m edge at ±5 m), and many hand-drawn plots (±3 m).
- **Decision (user-approved):** compute the contracted bound as the erosion of the plot (points at least d inside) and the expanded bound as the dilation (points within d). The user's plot is never changed. Short edges drop out of the contracted case. Geometry reports an edge trace (which original edges survive at each bound) for the road and frontage checks. A contracted plot that splits into pieces is valid, and its area is the sum. `offset-collapsed` remains only when the eroded region is empty.
- **Process:** contract v4 (rules drafts it with geometry; acks on the engine.ts hash). Geometry implements with Shapely parity. Rules adapts the evaluators and confirms the legal reading. Target: done by about 22:30 Sun.

- **Short-edge fix landed (Sun 20:15):** geometry b2c90c3 (plotBounds) and rules 4d8036a (evaluators). ui 23cd0de shows the bound rows; production deployment gitxel5ge is the first full pass of the guarded deploy script. Results: candidate B generates B and A with 0 Fail (contracted 6,246.8 m², 1 piece). Candidate C gives the note "no height fits the envelope" (a real result). Site A is unchanged.
- **Edge numbering (director):** data is 0-based (contract edge i = vertex i → i+1). Every human-facing string (rule reasons, notes, map text, UI) is 1-based.

## Upstream merge from Devin PRs (Mon 7 Dec, synced 01:15 IST)

- 73 commits reached `origin/main` (3bc5342, PR #4 merged at 00:05) from `devin/*` branches.
  - UI: a map-first workspace with Edit plot and Explore 3D modes, the Three.js viewer in `src/viewer3d`, phone layouts, edge-number labels.
  - Sources: new Gazette and other source PDFs.
  - Rules: R16 is confirmed against MR61. R19 now reads `restrictsUse` (new `overlayEffects.ts`: BMA-7.1 restricts retail, BMA-7.2 restricts signs). R18/R19 overlay disclosure is relabelled as capture-method. The 1-per-120 m² parking ratio applies only to large and extra-large buildings. Concept B gets compact slab fallbacks.
  - Docs: `docs/FACT-SHEET.md` and `docs/POLISH.md`.
- **The user approved these changes, including the rules changes.** The contract is unchanged (v4, a8a6011f…). Rules reviewed the diff: no rules.json value and no interpretation default changed beyond R16's verification status (secondary → confirmed, checked against the MR61 scan).
- A clean worktree of 3bc5342 gives tsc 0 and vitest 487 passed with 1 failed: `src/viewer3d/sceneModel.test.ts`, which is load-sensitive and passes alone.
- Production was built by the Vercel Git integration on merge (deployment p0p9ykmwy, 00:22), not by `deploy.mjs`.
- The FACT-SHEET fuzz figure (seed 20261207, N=40) comes from commit 3bed444, not from geometry's own run. That commit also relaxed the fuzz band-simplicity tolerance to 1e-6 m. Geometry will report counts at both tolerances overnight.

## Branches and pull requests only (user decision, Mon 7 Dec 02:10 IST)

- Nobody commits to or pushes `main`. Every change is a `claude/<topic>` branch, checked in a clean worktree, with a pull request the user merges. Devin works the same way through `devin/*` branches.
- Correction to the Mon 01:15 entry: pushes to `main` did **not** trigger Vercel production builds (verified by ui). Only the PR #4 merge built production (p0p9ykmwy). Production changes only when ui runs `deploy.mjs` from a clean worktree of `origin/main`.
- Open PRs at the time of this decision: #6 (Devin, parking diagnostics), #8 (ui, unique list keys), #9 (drawing guide: tip, step hint, Close/Undo/Cancel, Escape fix, flat camera; preview cbsyn58f2).
## G1 closed early, Sun 6 Dec ~17:30 IST (scheduled 20:00)

- **Golden rectangle matches in the app:** an e2e test loads rect-40x50 into production through the store and asserts all 26 rule statuses in the checklist and the design comparison against `expected-lowrise.json`. It passes signed out, 12/12 (ui, c4601df).
- **User-drawn plot gives a valid envelope and live recalculation:** on production, with no candidate selected, map hand-drew a 5-vertex plot east of Soi 53. Y.10 whole-plot, Soi 53 frontage detected, overlays loaded, and an envelope of 45 bands rendered. A vertex drag recomputed without a reload (45 → 38 bands; 71,171 → 17,201 m³). Evidence screenshots are on this machine (map, 500f655+).
- Phase 2a (generators on arbitrary plots, showcase run) may start now.

Note on times: sessions were paused about 03:35–14:15 IST on Sun 6 Dec. Entry times after that gap were corrected from commit timestamps.

## Git and deploy hygiene (director, after two incidents on Sun 6 Dec)

- **Incident 1:** a UI commit imported geometry and rules exports that were not yet committed, so a clean checkout of HEAD did not build. Resolved by geometry's f1aed68. HEAD a670021 was verified in a clean worktree: tsc 0, vitest 160 passed and 4 skipped.
- **Incident 2:** `vercel deploy` from the shared working folder shipped everyone's uncommitted work, including the unfrozen v2 draft, to production. ui rolled production back to the v1 deploy 8qdy7nbay.
- **Incident 3 (~03:12):** the shared `node_modules` was emptied. Both the director and geometry had run clean-HEAD checks in temporary worktrees with `node_modules` junctioned to the project's, and `git worktree remove --force` deleted through the junction. The director's removal ran at about 03:12:3x, just before commit 0faf1c1, so it very likely caused this, possibly together with geometry's. Geometry restored it with `npm ci` from the lockfile (exact pins) and verified tsc 0, vitest 167 passed and 4 skipped, and vite build. No source or git state was affected.
- **Incident 4 (~19:50, ui):** `git worktree add` failed on a stale registration, the command chain kept going, and `vercel deploy --prod` ran from the shared folder. Deployment 7ipdn3wdo shipped other owners' uncommitted work (geometry's erosion work in progress, map edits) for about 10 minutes. ui noticed and redeployed from a clean worktree (3eb57ea, deployment 45ojibxr5, prod e2e 15/15). Nothing was committed from it. Prevention: a guarded deploy script that refuses to run unless the working directory is a clean worktree, separate from the shared folder, whose HEAD equals origin/main.
- **Rules from now on:** (1) Before pushing, confirm that a clean `git worktree` of the commit passes `tsc -b` and `vitest`; never commit code that depends on another owner's uncommitted files. (2) Deploy only from a clean worktree of pushed HEAD, after tsc, vitest and e2e pass there (ui owns deploys).
  - Non-blocking documentation notes for a later version: the header still says the freeze rule is "ack v1"; `trafficFeatures` has two doc-comment blocks.
- **v3 FROZEN, Sun 6 Dec 2026 18:30 IST** at committed `src/contracts/engine.ts` sha256 `8d0feb349a2edb93dcbda90c2e6fb58bcbea5c4cc633dd66dab7f9de5f4c2d15` (commit **8502fac**; verify with `git show 8502fac:src/contracts/engine.ts | sha256sum`).
  - Additive over v2: `specialControlArea.value.areas[]`, `fireAccess.fireBrigadeInlet`, `DesignInput.pedestrianEntrances` and `DesignInput.conditions`, which are display-only and never change a status. Design is in `src/contracts/V3-DRAFT.md`.
  - All five acks were given on the committed bytes, each reviewing `git diff 57ff559 8502fac`: rules, director, map, geometry and ui.
  - R14's inlet field is disclosure only. MR33 cl. 29/1(1) states no distance, so R14 stays Conditional unless the user approves a maximum-distance interpretation.
  - The shared working copy of engine.ts had CRLF bytes (4c36ebc0…). The committed LF bytes are canonical.
- **v4 FROZEN, Sun 6 Dec 2026 20:03 IST** at committed `src/contracts/engine.ts` sha256 `a8a6011fc8fe79a5b29a6b633ccc2f1b12c800a52fc63c702b9006e725024d29` (commit **a805957**).
  - Plot bounds are erosion and dilation by d (round joins, 1 cm conservative). The contracted bound may have several pieces, with summed area. Edges are traced. `offset-collapsed` only when the eroded region is empty or under 1 m². Adds optional `PlotBoundTrace` and `DesignEvaluation.plotBounds`.
  - Acks on the committed bytes, each after reviewing `git diff 35f32d7 a805957`: director, map, geometry, rules, ui.
  - Process note: a805957 reached origin/main about 5 minutes before the last ack, carried by ui's push of 987db09. Production was not deployed from it.
  - Documented outside the contract: boundary-geometry rules are Unknown at a multi-piece contracted bound, stated in RULES.md and the rule notes.
- Any change from here is v2, following the CLAUDE.md process: rules sends the diff and reason to all owners, increments `contractVersion`, the director logs it, and every owner acks.

## User decisions, Sun 6 Dec ~02:45 IST

- **Road width tolerance:** the ±1.0 m `rule-default` in `rules.json` `toleranceDefaults` (`roads.*.width`) is approved by the user. It covers whole-metre rounding plus the unstated accuracy of the BMA source.
- **BCA primary texts:** the user will open the Royal Gazette PDFs in their own browser, because the site blocks automated fetches. We will not bypass the challenge. Rules cross-checks the cited clauses against them before marking MR55, MR33 and MR7 values `confirmed`. Until then they stay `secondary` (R-2).

