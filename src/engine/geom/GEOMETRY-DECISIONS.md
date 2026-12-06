# Geometry decisions (owner: geometry)

These are geometry-only decisions. Geometry returns polygons and measured areas and carries no regulatory meaning. Rules assigns legal meaning and status. The director mirrors anything that matters project-wide into `docs/DECISIONS.md`.

## G-1 Projection: WGS 84 / UTM zone 47N (EPSG:32647)

- All plan geometry is computed in EPSG:32647, in metres. Inputs are WGS84 `[lng, lat]` (GeoJSON order).
- **Why:** Bangkok (about 100.3–100.95°E) lies wholly inside zone 47 (96–102°E), so a single zone covers every site with no seam. It is the standard metric grid for Thai mapping, and Thai cadastral coordinates are UTM 47/48. It is conformal, so angles and setback distances are preserved locally. Grid scale in Bangkok is k ≈ 0.99995 (irregular-01: 0.9999543), so a grid length is about 46 ppm shorter than the ground length.
- **Implementation:** in-house Krüger n⁶ series (Karney 2011) in `projection.ts`, with no dependency. The independent check is PROJ 9.4.1 via pyproj 3.7.0. Every corner agrees within 1 mm (test). The round trip is within 1e-9°.
- Coordinates outside lng 96–102°, lat 0–84° are rejected (`OUTSIDE_PROJECTION_ZONE`). This also catches swapped lat/lng. Nothing is reprojected to another zone silently.

## G-2 Two area measures, unlabeled legally

`measurePlot()` returns both measures; neither is labelled as "the plot area":

| Field | Meaning | Check |
|---|---|---|
| `gridAreaM2` | Planimetric area on the EPSG:32647 grid | Shapely `Polygon.area` on pyproj-projected ring, \|Δ\| ≤ 0.01 m² |
| `ellipsoidalAreaM2` | `gridAreaM2 / k²` at centroid, ≈ true area on the WGS84 ellipsoid | pyproj `Geod.geometry_area_perimeter`, \|Δ\| ≤ 0.01 m² |

They differ by about 0.009% (irregular-01: 1957.60 vs 1957.78 m²). **Open for rules:** which measure a legal test (FAR, OSR, title-deed comparison) uses is a rules decision and is not assumed here.

## G-3 Strict validation, never repair

`validatePlot(input)` returns either `{ok:true, plot}` with the vertices **exactly as supplied** (same order, same orientation, no dedupe or snapping), or `{ok:false, errors[]}` listing every problem with a code, a message naming the 1-based corner/edge numbers, and indices.

Rejections: `NOT_A_POLYGON`, `MULTIPOLYGON_UNSUPPORTED`, `HOLES_UNSUPPORTED`, `BAD_POSITION` (including altitude), `NON_FINITE_COORDINATE`, `OUTSIDE_PROJECTION_ZONE`, `RING_NOT_CLOSED`, `TOO_FEW_VERTICES`, `TOO_MANY_VERTICES` (>2000), `DUPLICATE_VERTEX`, `SPIKE`, `SELF_INTERSECTION`, `SELF_TOUCH`, `DEGENERATE_AREA` (<1 m²; a sanity floor, not a legal minimum).

- Touch tolerance is 1 mm in grid metres (`TOUCH_TOLERANCE_M`).
- This is a strict superset of GEOS/OGC validity. Every case Shapely calls invalid is rejected (tested). Cases Shapely accepts but we reject are flagged `stricterThanOgc` in `tests/fixtures/plots/invalid-cases.json`, with the reason (for example a zero-length edge, which OGC allows but which we refuse to drop silently).
- Orientation is reported (`ccw`/`cw`), never changed. Edge `i` runs from corner `i` to corner `i+1` in the order the user drew, so road-facing edge selections stay stable.
- Example message: `SELF_INTERSECTION: Edge 1 (corner 1→2) crosses edge 3 (corner 3→4).`

## G-4 Polygon library: `clipper2-ts` pinned at exactly `2.0.1`

- **Why Clipper2:** robust fixed-point boolean operations (union, difference, intersection) plus polygon and open-path offsetting with mitre, square and round joins and butt ends. Those are exactly the operations setbacks, per-edge road setbacks, fire-access rings and floor-plate slicing need. It is an algorithm independent of GEOS, so agreement with Shapely is a meaningful check rather than the same code twice.
- **Why this package:** `clipper2-ts` is a TypeScript port of Angus Johnson's Clipper2 with zero runtime dependencies, BSL-1.0, ESM with types, and about 320k downloads a week (npm, week to 2026-12-04).
- **Why 2.0.1:** it is the last plain (non-prerelease) release, published 2025-12-21. `3.0.0` was published 2026-12-02, four days ago, and is a major bump, so it was not adopted mid-sprint. The `2.0.1-N` builds are prereleases.
- Rejected alternatives: `polygon-clipping` 0.15.7 and `polyclip-ts` (booleans only, no offsetting); `jsts` 2.12 (a JTS port, so the same algorithm family as GEOS, which makes Shapely agreement less independent, and 3.7 MB); `clipper2-js` 1.2.4 (unmaintained since Jan 2024); `clipper-lib` 6.4.2 (Clipper 1, unmaintained).
- Usage goes only through `clip.ts`. Precision is 6 decimals (1 µm) on coordinates shifted to a local origin. The mitre limit is 10, matching the Shapely reference.
- **Pin request to UI (owner of `package.json`):** `"clipper2-ts": "2.0.1"` in `dependencies`, exact with no caret.

## G-5 Evidence (2026-12-06)

The reference (`reference/shapely/compare.py`, Shapely 2.0.6 / GEOS 3.11.4 / pyproj 3.7.0 / PROJ 9.4.1) reads only the WGS84 fixtures.

| Plot | Measure | TypeScript | Shapely/pyproj | \|Δ\| m² |
|---|---|---|---|---|
| irregular-01 (concave, 9 corners, CCW) | grid area | 1957.602263 | 1957.602263 | 8.1e-9 |
| | ellipsoidal area | 1957.781161 | 1957.781130 | 3.1e-5 |
| | 3 m mitred inset (clipper2-ts vs GEOS buffer) | 1436.006821 | 1436.006851 | 3.0e-5 |
| irregular-02 (flag lot, 8 corners, CW, 0.40 m edge, 179.9° corner) | grid area | 1000.773126 | 1000.773126 | 2.1e-8 |
| | ellipsoidal area | 1000.864716 | 1000.864729 | 1.4e-5 |
| | 3 m mitred inset | 570.409071 | 570.409105 | 3.4e-5 |

Both fixtures are **synthetic shapes, not real sites**. The real showcase site comes from map with its own provenance.

## G-6 Plot tolerance bounds (contract v1 "Plot bounds")

`offsetPlotEdges(ringUtm, toleranceM, +1 | -1)` in `offset.ts` builds the expanded (+1) and contracted (−1) plot.

- **Method:** each edge line moves outward or inward by the tolerance, and each corner becomes the intersection of its two neighbouring lines. Vertex count and order are kept, so edge `i` is still edge `i` and `RoadFrontage.plotEdgeIndices` holds at every bound. Either winding works, and the result's winding matches the input's.
- **Corners move d / sin(α/2)** for interior angle α. That isn't capped, because a mitre limit would add corners and break edge indices.
- **Collapse:** if an edge flips or shrinks under 1 mm, or the moved ring fails the same simplicity checks as `validatePlot`, the result is `OFFSET_COLLAPSED` (the contract's `"offset-collapsed"`) and rules evaluates that bound as Unknown. Nothing is dropped, merged or simplified. Shapely's buffer does reshape in these cases (it drops a corner or returns a MultiPolygon), and the tests assert that we collapse in exactly the cases where Shapely reshapes.
- **Evidence (2026-12-06):** Shapely `buffer(±d, join_style="mitre", mitre_limit=1000)` at d = 0.5 m and 2 m.

| Plot | +0.5 m | −0.5 m | +2 m | −2 m |
|---|---|---|---|---|
| irregular-01 | \|Δ\| 1.2e-8 m² | 4.4e-9 | 1.4e-9 | 1.4e-8 |
| irregular-02 | 2.1e-8 | 2.1e-8 | 1.3e-8 | collapsed: edge 3 (0.40 m) vanishes; Shapely drops a corner |
| neck-01 (1.6 m neck) | 1.7e-8 | 1.4e-8 | 1.1e-8 | collapsed: edges 2 and 9 cross; Shapely returns 2 parts |

The tests also check that every offset edge stays parallel to its source edge at exactly the tolerance (within 1e-6 m).

**Contract kind mapping** (internal code → contract v1 `GeometryError.kind`):
- `NOT_A_POLYGON`, `MULTIPOLYGON_UNSUPPORTED`, `HOLES_UNSUPPORTED`, `BAD_POSITION` → `unsupported-shape`
- `RING_NOT_CLOSED` → `not-closed`
- `DEGENERATE_AREA` → `zero-area`
- `OFFSET_COLLAPSED` → `offset-collapsed`
- every other code maps to its kebab-case name

## G-7 Phase 1 zones (`zones.ts`)

All distances come from rules (EnvelopeSpec). None are hard-coded here.

- **`setbackZone(ring, [{edgeIndex, distanceM}])`** returns the part of the plot at least `d_i` from each edge `i`.
  - **Distance convention:** Euclidean distance from the edge *segment*, so the corner at a reflex vertex is a quarter-circle. A squared-corner reading would be more restrictive at reflex corners. If rules wants that, it should become an interpretation option and geometry will add it.
  - If an edge is listed more than once, the largest distance governs.
  - The result may be several pieces, or none.
  - **Construction:** flat-ended strips plus one disc per corner, sized to the larger of its two edges' distances. That is the same set as round-ended strips, but without two out-of-phase arcs at each corner.
- **Conservative discretisation.** Corner discs grow by `ARC_TOLERANCE_M` (0.5 mm, raised from 20 µm for speed; a test keeps it ≤ 1 mm) plus 2 µm of grid allowance; straight strips grow by the 2 µm only. Every output vertex is therefore at least `d` from the boundary (tested). A setback zone is at most about 0.0034 m² smaller than the exact one on these plots and never larger. A boundary band comes out at most about 0.0022 m² larger, which is also the conservative direction because it removes more.
- **`boundaryBand(ring, w)`**: the band within `w` of the boundary, for example a fire ring, returned as simple pieces that tile it exactly.
  - `per-edge`: one piece per edge, cut along the corner bisectors. Used whenever possible.
  - `split`: otherwise, north-south slab cuts through each inner area.
  - It never fails for a valid plot.
- **`heightPlaneZone(ring, planes, h)`**: the plot minus, for each fronting edge, the band within `h/ratio − roadWidth` of that edge's line.
  - The far road edge is the full *line*. That is conservative at the plot's ends.
  - `h` must already be in the plane's datum (road crown). Converting from site grade is rules' job.
  - Slice = `intersectPieces(setbackZone, heightPlaneZone(h))`.
- **Output rules:**
  - Zones never return holes; a hole would be an error, because the contract's Polygon has no holes.
  - Clipper's micrometre-grid noise (vertices under 10 µm apart, µm back-steps) is removed from engine output only. It is never removed from a user's plot.
  - Output is checked as simple at a 1 µm tolerance.
- **Signed areas:** the raw boolean wrappers in `clip.ts` return holes, clockwise. Use `netArea` on those results. `piecesArea` is only for zone results, which have no holes.

| Plot | Setback zones \|Δ\| m² | Bands \|Δ\| m² | Height planes \|Δ\| m² |
|---|---|---|---|
| irregular-01 | 2.5e-3, 3.4e-3 | 1.1e-3 (3 m), 2.1e-3 (6 m), per-edge | ≤ 2.4e-5 (h 20/30/45) |
| irregular-02 | 5.0e-4, 2.0e-3 | 4.9e-4, 5.4e-4, split (0.40 m edge) | ≤ 2.1e-5 |
| neck-01 | 6.7e-4 (2 pieces), 1.4e-3 (3 pieces) | 5.5e-4 (per-edge), 6.8e-4 (split, 3 pieces) | ≤ 3.0e-5 (two roads) |

Measured 2026-12-06 with `ARC_TOLERANCE_M` = 0.5 mm (the zones test logs these lines on every run).

The reference is Shapely `LineString.buffer(d, quad_segs=1024)` unions, and a flat-capped buffer of the far road line. Scenario parameters are in `tests/fixtures/plots/zone-scenarios.json`; they are test values, not rule values.

## G-8 3D envelope (`envelope.ts`, contract v2 EnvelopeSpec)

`computeEnvelope(input)` stacks horizontal bands and reports, for each constraint, what it removes. It does geometry only: rules assigns every status.

- **Inputs come resolved for one input case.** Rules (or ui) passes the case's plot ring, the EnvelopeSpec, and each road's width and its crown height above site grade (`null` = unknown). `edgeSetbacks` rows are filtered by `inputCase` (default `nominal`).
- **Constraints.** Each constraint is keyed `${kind}:${ruleId}`, with kind ∈ `setback | heightPlane | heightCap | fireRing` (the key format was agreed with ui and map).
  - Spec rows sharing a ruleId and kind form one constraint, for example one rule's planes from two roads.
  - `openingDistance_m` becomes a uniform setback on every edge.
  - `fireRing` becomes a uniform `width_m` band on every edge, removed from the buildable footprint at every height. Whether a basement may go under it is rules' question; geometry only draws the band.
- **Datums are never assumed.** A plane or cap whose datum offset is unknown is **not placed**: it is left out of every envelope, given an `unknownReason`, and `complete` becomes false. An offset of 0 is never substituted.
  - Heights are metres above site grade.
  - An MSL cap needs `siteGradeAboveMSL_m`. A road-crown cap needs that road's crown.
- **Height planes (v2 fields).** The plane rises at `ratio` from the far road line, taken as a full line. The far line is the plot edge + `nearLineOffset_m` + width, where the width is `widthUsed_m` if rules gives it, otherwise `site.roads` width (unknown → not placed).
  - The datum mode `stricter` (the default) starts the plane at min(crown, site grade). `roadCrown` and `siteGrade` each pin one reading.
  - In `stricter` mode, `lowerBy_m` lowers the plane below the crown, so offset = crown − lowerBy_m. This needs a known crown.
  - A `conditionalOnPublic` plane is drawn (the stricter reading) and flagged, so the UI labels it "if public". If its crown is unknown, it is placed at the site-grade reading with the note "site-grade reading only; road-crown reading not placed", as rules ruled. Rules keeps that road's envelope status Unknown. An assumed crown would arrive explicitly in a proposed v3 field (`crownUsed_m`); geometry never assumes one.
- **Bands.** A break falls every `sliceM` (default 3 m) and exactly at each placed cap. Each band's footprint is the cross-section at the band's **top**. Planes only tighten with height, so the stack never exceeds the true envelope.
- **Prism and volumes.** The prism top is the height where the placed non-cap constraints leave nothing. If they never close within `MAX_HEIGHT_M` (500 m), the highest placed cap is used instead; if there is no cap either, volumes are null. Using the lowest cap would make every cap remove nothing.
  - `volumeRemovedAlone_m3`: prism minus the envelope with only this constraint.
  - `volumeRemovedUnique_m3`: envelope(all placed but this) − envelope(all placed). This is what switching it off would gain.
  - `removedBands`: what the constraint alone removes, banded, with identical adjacent cuts merged.
  - Removals ignore `enabled`, which affects only the drawn `bands`.
  - **Per-road parts.** Each height-plane rule's combined entry (`heightPlane:<ruleId>`) is followed by one entry per road, keyed `heightPlane:<ruleId>:<roadId>`, with `roadId`, `partOf` and that road's own `conditionalOnPublic`, `notes` and `unknownReason`.
    - A part's alone volume and removed bands are its road's planes only.
    - Its unique volume is what dropping only that road's planes would give back. It is null if the combined rule is not placed, because there is then no all-placed baseline.
    - Toggling stays on the combined key; a part's `enabled` mirrors it. (Requested by the director, 2026-12-06, so the map can dash a conditional lane's pieces.)
- **Speed.** Zones are cached by their per-edge distance vector. The envelope tests take about 30 ms once warm. Timing is reported only with `PERF=1`, never asserted.
- **Evidence.** The scenario `env-01` matches the band areas against Shapely (`reference/shapely/compare.py`, `envelope` section). Tests also cover the safeguards: an unknown crown is not placed; `stricter` ≤ either reading; enabled vs removals; v2 `widthUsed_m` precedence, `nearLineOffset_m`, `lowerBy_m` and `conditionalOnPublic`.

## G-9 Physical parking: validator and packer (`parking/`)

Interface agreed with rules on 2026-12-06; no contract change. Every legal value comes in as `ParkingLimits`, named exactly as the R21/R22 params in rules.json, and `limitsRef` records which rules.json they came from. Geometry measures the drawn layout and fills `LayoutValidation`. Rules' `countableStalls` then counts stalls only if every check is true and there are no issues.

- **`validateParkingLayout`.** It checks the drawing itself, not the declared numbers.
  - **Stalls inside levels, non-overlapping, and clear** of columns, cores, walls, aisles and ramps: Clipper areas ≤ 1 cm².
  - **Dimensions:** a stall must be drawn as a rectangle, with width ≥ `stallW` and length ≥ the minimum for its angle (90°: `stallL90`; 30–60°: `stallL30plus`; 0°: `stallLparallel`). A mechanical stall always fails, with an issue saying it needs a system approval (rules: at best Conditional).
  - **Every stall reaches an aisle:** its entry side lies on an aisle. The entry side is a short side, or a long side for parallel stalls.
  - **Aisle widths:**
    - The declared width must meet both the driveway minimum and the minimum for the steepest stall the aisle serves.
    - The drawn polygon must really be that wide: an inset of just under half the width must leave one piece.
    - A one-way aisle must not serve 90° stalls (MR41 cl. 2(2)).
    - For 90° and parallel stalls, the **manoeuvre box** (stall width × required aisle depth, in front of the entry side) must lie wholly in the aisle union, clear of obstacles.
    - Angled stalls are checked on their declared width only (stated limitation; the packer makes 90° stalls only).
  - **Circulation:** aisles and ramps form a graph. Two pieces on a shared level are joined only if they meet along at least `drivewayOneWay`, so a corner touch does not count. The graph is rooted at a ramp from `street`, or at an aisle on an at-grade level within 1 cm of a vehicle entrance at least `drivewayOneWay` wide. Every stall's aisle must be reachable.
  - **Ramps:**
    - Slope ≤ `maxRampSlope`, or ≤ `curvedMaxSlope` with inner radius ≥ `curvedMinRadius` for a curved ramp.
    - Rise ≤ `maxRunRise`: the contract has no landing field, so a longer rise fails.
    - Width ≥ `drivewayOneWay`.
    - A straight ramp must be drawn as a rectangle at least its declared length × width.
    - The rise must match the level floor difference within 1 cm.
  - **Clear height:** each level used must have a known clear height ≥ `minClearHeight`. The caller supplies it: a basement's clearHeight_m, or floorToFloor minus structure for a plate.
  - **Out of scope (rules evaluates these in R22):** the ramp-to-entrance distance (`rampFromEntrance`) and floor slope (`maxFloorSlope`). The contract has no slope field, so floor slope is Unknown unless the generators declare flat plates.
  - **Not yet checked:** turning areas at the ends of dead-end aisles. This is a question for rules (R21).
- **`packParking`.** One level, 90° double-loaded bays (`stallL90` | `aisleOver60` | `stallL90`), joined by a spine aisle from the access point (an entrance, or a ramp foot).
  - **Two families:** a spine running inward with bays across it (offset searched in 0.5 m steps), or the access bay running inward with spines across it (9 positions).
  - Bays and the spine take only lengths where their full width is free (an exact x-projection of the blocked area). Stalls take only slots whose rectangle is free and whose front edge is on the bay aisle.
  - **Indicative structure:** with `columns: 'grid'`, a 0.6 m column sits in the gap before every group of 3 stalls, straddling the stall back line (pitch 7.8 m along the bay, period 16 m across). With `'given'`, the caller supplies the structure.
  - Candidates are ranked by stall count and validated best-first. **A layout is returned as passing only if the validator passes it**; otherwise the best layout comes back with its failing validation.
- **Evidence (2026-12-06, TEST limits = R21/R22 values today):**
  - 40 × 50 m at grade: 72 stalls, 18 columns.
  - 40 × 50 m basement reached by a 6 × 20 m, 15 % ramp: 50 stalls.
  - irregular-01, entrance on each of its 9 edges: 42–55 stalls, all valid.
  - neck-01, every edge: valid or empty.
  - Every packed layout is re-validated in tests. Three layouts (rect, irregular-01 edges 4 and 8) were re-checked independently in Shapely (`reference/shapely/parking/check_layouts.py`), with 0 issues.

## G-10 Massing operations (`massing.ts`, `envelopeSectioner`)

The split was agreed on 2026-12-06 (director, rules). Rules' generators in `src/engine/designs` own each concept, its parameters and its meaning. Geometry supplies pure "what fits where" operations.

- **`envelopeSectioner(EnvelopeInput)`** returns `{ complete, unplaced[], capTop_m, at(z) }`.
  - `at(z)` is the buildable section at height z above site grade, under every placed, enabled constraint, cached by z.
  - It is the same evaluator as `computeEnvelope`. Each band's area equals `at(band.top_m)` to 1e-6 m² (tested).
  - `complete: false` says a constraint was NOT PLACED, so a mass fitted to this section may still break it. Rules must not Pass such a design.
- **`fitRect(region, {depth_m, minLength_m, maxLength_m?, anglesDeg?, near?, stepM?})`** returns the longest rectangle of the given depth inside the region (holes allowed).
  - Default orientations are the region's four longest edge directions. Depth positions are scanned every 0.5 m, plus the far edge and the `near` point.
  - Lengths are exact within each scanned band (an x-projection of the blocked area).
  - Ties go to the centre nearest `near`.
- **`stackPlates(sectioner, {footprint, storeys[], mode, minPlateArea_m2?, roofExtra_m?, base_m?})`**:
  - Each storey's plate is tested against the section at its **top + roofExtra_m**, so the whole storey and any roof structure above it are inside (sections only narrow with height). This is conservative: every storey is tested as if it were the last.
  - `stop` keeps the plate unchanged and stops at the first misfit, giving a prismatic tower.
  - `clip` intersects each plate with its section, giving a stepped mass. It stops below `minPlateArea_m2`, or if clipping would leave a hole, because the contract's Polygon cannot carry a courtyard.
- **`placeCore(plates, w, d, near?)`**: a w × d rectangle inside every given plate, nearest the centroid. Pass the smallest plates.
- **`placeRamp(plot, point, inward, width, length)`**: a straight ramp footprint from a boundary point, with its foot and whether it stays on the plot. The slope and length come from rules' limits, and the validator checks the result.
- **Existing operations generators also use:**
  - `setbackZone` / `uniformSetbackZone` (inset footprint; a basement inset to the fire-route width keeps the basement out from under the fire route);
  - `boundaryBand` (the fire route as simple pieces, for `DesignInput.fireRoute`);
  - `differencePieces` and `intersectPieces`;
  - `packParking` (G-9).

## G-11 Podium parking floors and tower-grid bays (`parking/stack.ts`, `pack.ts`)

Requested by rules and the director on 2026-12-06 for concept C. No mechanical stalls (rules: they can be at best Conditional).

- **Validator changes:**
  - A straight ramp now connects only across its two short ends. An aisle running along a ramp's side no longer counts as connected.
  - `assumeConnected` treats the named ramps as reached from below. It exists only for packing one floor of a stack. The merged layout of all floors is always validated without it.
  - **Known limit:** ParkingRamp does not say which end is on which level, so either end may meet an aisle on either of its two levels.
- **`packParking` additions:**
  - `ramps[]`, `preAisles[]` (landings and return aisles: kept, avoided, used for circulation) and `contextLevels` (other floors, so ramp rises can be checked).
  - **Side rows:** stalls are now placed along both sides of the spine and of pre-placed aisles.
  - **`grid: { origin, angleDeg }`:**
    - Bays run along the grid direction, and their stall groups and back lines are phased to it.
    - A column sits at every grid node inside the floor (pitch `stallsPerBay × stallW + columnSize` along the bays, `2 × stallL90 + aisleOver60` across), except where the core carries it.
    - A node that lands in an aisle, ramp or landing is not placed; it is reported in `gridConflicts`, meaning a transfer structure is needed.
    - Candidates are ranked by fewest conflicts first, then by stall count.
- **`packStack`:**
  - **Ramps:** a straight two-way street ramp R0 runs in lane L1 to the first floor. All later ramps are stacked in one lane L2 beside it, using the longest inter-floor run. On each floor there are landings across both ramp ends and a return aisle beside L2. Above P1, lane L1 is plain floor and becomes an aisle with stalls.
  - **Headroom:** between stacked ramps it is floor-to-floor minus slab (default 0.6 m). It is checked against `minClearHeight`, and so is each rise against `maxRunRise`.
  - **Search:** it tries the stacked lane on both sides and keeps the better result.
  - **Output:** the merged layout, validated with nothing assumed, plus per-floor counts, grid conflicts and R0's footprint at grade (the ground floor must leave it clear; whether a ramp may sit in a setback is a rules question).
- **Evidence (2026-12-06, TEST limits = today's R21/R22):** 50 × 40 m, 6 floors from 4.5 m at 3.2 m, 12 × 10 m core, entrance 8 m from a corner.

  | Case | Stalls | Per floor | Grid conflicts |
  |---|---|---|---|
  | No grid | 197 (191 with the 1 m search steps adopted later) | 22 / 35 × 5 | — |
  | 8.1 × 16 m grid | 149 | 14 / 27 × 5 | 9 nodes per floor |

  - Every column sits on a grid node (tested).
  - Each of the 12 floors was re-checked independently in Shapely with ramps as obstacles: 0 issues.
  - Tests also cover: a rise over 5 m fails; removing a middle floor breaks circulation in the merged validation; a side-touching ramp does not connect.
- **Additions (2026-12-06, evening):**
  - **Floor reuse:** a middle floor (ramp below and above) with the same plate and obstacles as the previous middle floor repeats its layout exactly, with renamed ids. The merged validation still checks every floor.
  - **Search steps:** inside packStack the spine slide and bay offset search in 1 m steps (`shiftStep_m`, `offsetStep_m`).
  - **Timing (54 × 36 m, 6 floors):**

    | Case | Old | New |
    |---|---|---|
    | No grid | 19–30 s | 1.2–4 s |
    | Fixed grid | — | about 50 ms |

    This costs at most about 1 stall per floor on the test cases.
  - **`searchGridOrigin(input & { grid })`** is a design-time tool (15–25 s). It finds the grid phase (origin) for a fixed grid direction:
    - a count-only coarse pass seeds a validated fine pass on P1 and P2;
    - it reports `bestStalls` and `bestNoConflict` (null if every validated phase puts some column in an aisle or ramp);
    - reported numbers reproduce exactly in packStack (tested).
    - **Result, rules' 54 × 36 m podium (12 × 10 m core, 6 floors):**

      | Core | No grid | Best grid phase | Columns needing transfer, per floor |
      |---|---|---|---|
      | Edge | 38 / 39 = 233 | 36 / 37 = 221 | 6 |
      | Central | 29 / 30 = 179 | 34 / 35 = 209 | 8 |

    - No conflict-free phase exists with in-plate ramps.
  - **`rampZone: 'outside'`** (on hold for site A, which has no spare footprint):
    - The floor plates exclude the ramp zone, and each level is the plate ∪ its landings and return aisle. The ramp zone overlapping the plate is an error.
    - A 50 × 40 m plate with the zone beside it gives 73 stalls per floor.
- **Performance pass (2026-12-06, late evening):**
  - `layoutFor` no longer calls Clipper on the stall-row geometry. Aisles, stalls and columns are frame-aligned boxes, kept as a box list and tested exactly by an analytic strip scan (`freeIntervalsXFast` / `YFast`, `boxIsFree` in strips.ts).
    - Clipper remains for the one free-region difference per orientation, and for the column-core overlap after a bbox prefilter.
    - Parity with the Clipper scan is within 1e-4 m on more than 3000 bands of two irregular fixtures (strips.test.ts). Stall corners are identical to 7e-15 m on the 54 × 36 m benchmark.
    - `fitRect` uses the same scan.
  - The validator runs one batched Clipper test per check per level before its per-stall tests:
    - each stall's area outside the level ≤ the stalls' combined area outside it;
    - any pair's overlap ≤ Σ stall area − area of the union;
    - each stall's overlap with obstacles ≤ the overlap of all stalls with all obstacles;
    - each manoeuvre box ≤ all of them together, for both the box outside the aisles and the box on obstacles.

    A batch within tolerance proves every per-stall check passes. Otherwise the per-stall tests run unchanged, with the same issues in the same order. This saves about 10%.
  - **Timing, 54 × 36 m, 6 floors, edge core:**

    | Run | Before | After |
    |---|---|---|
    | packStack, no grid | 1.4 s | 0.3 s |
    | packStack, fixed grid | 55 ms | 35–45 ms |
    | searchGridOrigin | 16 s | 1.0–1.3 s |

    Same stalls (38/39 and 36/37 per floor). The independent Shapely recheck finds 0 issues on all 12 floors.
- **Shapely recheck of site A's generated layouts (2026-12-06):** clean worktree of HEAD b7f6106, run with `npm ci`, using `reference/shapely/parking/dump_concepts.ts` (read-only `generateConcepts` on `tests/fixtures/golden/site-A/site.json`) then `check_layouts.py`.
  - The checker's fixed limits (2.40 × 5.00 m stalls, a 6 m manoeuvre box) equal rules.json R21 (`stallW` 2.4, `stallL90` 5, `aisleOver60` 6). Every stall is a standard 90° stall.

    | Concept | Levels | Stalls per level | TS validator | Shapely issues |
    |---|---|---|---|---|
    | C (podium) | P1–P8 | 23 / 34 × 7 = 261 | 0 issues | 0 on every level |
    | B | B1, B2 | 49 + 49 = 98 | 0 issues | 0 on every level |
    | A | B1 | 98 | 0 issues | 0 |

  - The aisle union is one piece on every level.
  - The checker does not test connectivity or ramps; the TS validator does, and reports all checks true.
  - Site A's zone, overlays and crowns are TEST-ONLY assumptions (see build_site.ts). This recheck is about physical layout only.
- **Envelope cost on large plots and the fuzz harness (2026-12-06, evening):**
  - Found by the new fuzz test (`fuzz.test.ts`): a 2000-corner plot never finished computeEnvelope. The cause was `heightPlaneZone` recomputing the plot diameter with an O(n²) loop on every call, hundreds of times per envelope.
  - Fixes, with the envelope output byte-identical to HEAD b7f6106 on site A, three synthetic rings and every envelope scenario (948 KB of JSON compared):
    - the exact diameter is computed once per ring object (WeakMap);
    - the Evaluator memoises the height-plane zone and the footprint per (setback key, planes, z).

    | Corners | Before | After (unloaded) |
    |---|---|---|
    | 200 | 1.1 s | 0.3 s |
    | 400 | 15 s | 0.6 s |
    | 1000 | — | about 5 s |
    | 2000 | — | about 35 s |

    The 1000- and 2000-corner cases are Clipper setback unions and removals; plots under 100 corners take 70–100 ms.
  - A first attempt replaced the diameter with the bbox diagonal. It was numerically equivalent (band areas within 1e-4 m²) but changed how removal pieces were split, so it was dropped in favour of the exact cached value.
  - `packParking` no longer validates candidates that have no stalls.
  - **Fuzz harness** (`fuzz.test.ts`), seeded and run read-only through the public pipeline (validatePlot → engine.envelope → computeEnvelope through the UI's envelopeInput → generateConcepts → engine.evaluate):
    - **Inputs:** 18 hostile shape families plus a site A control, each run CCW, CW, with a duplicate vertex, unclosed and with lat/lon swapped, plus 11 literal bad inputs.
    - **Properties checked:** no throw; nothing non-finite; four statuses only; no Pass on an assumed input; invalid plots rejected with located errors; inputs deep-frozen and never reshaped; envelope pieces simple, with non-negative areas.
    - **Default run:** about 10 s. `FUZZ=1` (with `FUZZ_N`, `FUZZ_SEED`) runs every case through every stage.
    - **Seed 20261206:** 102 cases, 0 property violations.

## G-12 Plot tolerance bounds as erosion and dilation (`bounds.ts`, contract v4)

- **Meaning:**
  - contracted (−d) = every point at least d inside the plot (erosion by a disk of radius d);
  - expanded (+d) = every point within d of the plot (dilation).
  - These bound every plot whose true boundary lies within d of the drawn one, so a Pass at both bounds holds for any such plot (rules' legal reading, v4).
  - The earlier construction, offsetPlotEdges (each edge line moved, vertex count kept), collapsed whenever an edge was shorter than about 2d. Candidates B (±3 m) and C (±5 m) failed at both bounds that way.
  - offsetPlotEdges remains only for the mitre cuts of `boundaryBand`.
- **Join type: round, the exact disk.**
  - A mitre join would put expanded convex corners more than d from the plot (d / sin(α/2)).
  - It would also let contracted reflex corners come closer than d to the boundary.
  - Approved by the director (2026-12-06).
- **Conservative to 1 cm** (agreed with rules for v4: exact arcs at 0.1 mm cost about 190 vertices per half-turn at d = 3 m):
  - Clipper offset by d + 1 cm, arc tolerance 1 cm. Clipper places arc vertices on the circle and keeps chords within the tolerance, so every chord stays at least d away.
  - Hence contracted ⊆ true erosion and expanded ⊇ true dilation, each within 1 cm.
  - Vertices closer than 1 mm (arc steps next to tangent points) are dropped, so bound rings pass the plot simplicity test. That moves the boundary by under 1 mm, inside the margin.
- **Shape:**
  - Pieces are returned in the plot's winding, and area_m2 is their sum.
  - A contracted bound may split; it never has holes, because the complement of an erosion is connected.
  - An expanded bound that closes a courtyard is cut into simple pieces that tile it exactly (`zones.simplePieces`), because contract Polygons carry no holes.
  - OFFSET_COLLAPSED only if the eroded region is empty or under 1 m². d = 0 returns the plot with every edge whole. The user's ring is never changed.
- **Edge trace:** a bound edge derives from plot edge i when both its ends lie within 2e-5 m of edge i's offset line (at d + 1 cm), it runs the same way, and it overlaps edge i's extent.
  - edgeSource[piece][edge] gives that i, or null for arcs and cuts.
  - plotEdges[i] = { parts, length_m within the extent }. An empty parts list means the edge has no counterpart at that bound.
- **Parity (bounds.test.ts; reference/shapely/compare.py `round_bounds`)** on irregular-01, irregular-02, neck-01 and candidates B and C, at ±0.5, 2, 3 and 5 m:
  - **Method:** in `exact` mode (no margin, 0.1 mm arcs), area within 0.01 m² of Shapely buffer(±d, round, quad_segs 1024), with the same piece counts. Per-edge surviving length is within 2 mm of Shapely's offset segment ∩ bound boundary.
  - **Engine bounds:** dilation area(buffer d) ≤ ours ≤ area(buffer d + 1 cm), and erosion the reverse. Containment of the exact bound holds to 1e-4 m². Survival lengths match Shapely at d + 1 cm within 2 mm.
  - Candidates B and C fixtures are copied unchanged from public/data/candidates.json (sha256 08b8688f…, commit b886f9b).
  - Speed: a 2000-corner ring takes under 0.2 s per bound.
  - The fuzz test checks the bound properties for every valid hostile plot.

## G-13 Setback zone by erosion; ring checks with box prefilters (requested by rules, 2026-12-06)

- **Problem:** `zones.setbackZone` unioned one round strip per edge. At 2000 corners a single call took about 80 s (rules' profile of generateConcepts on circles), and 4 s of 6.6 s at 600 corners.
- **Fast path (when every setback is > 0):** with dMin = the smallest edge setback,
  - plot minus the union of round strips of radius dMin is the erosion of the plot by a disk of radius dMin. It is computed as one Clipper inflate of −(dMin + GRID_GROW_M) with round joins.
  - An eroded boundary has arcs only at reflex corners; there Clipper's chords sag inward, so a disc of radius dMin + DISC_GROW_M is cut out at each reflex corner (the same conservative growth the strips path uses).
  - Edges with a setback above dMin still cut their own strip (`edgeStrips` at the extra distance), exactly as before.
  - `dropFlatClusters` then removes a vertex only when it has a neighbour within 1 mm and lies within 1 µm of the segment joining its neighbours (arc steps at tangent points). The boundary moves by under 1 µm; without it near-collinear fuzz plots gave DUPLICATE_VERTEX pieces.
  - Setbacks of 0 on any edge keep the original strips path unchanged.
- **Unchanged results:** the zones tests against Shapely pass at their existing tolerances. All 248 geometry tests, the fuzz suite and the full repo suite (442 tests) pass. Site A's generated parking layouts (3 concepts, 496 stalls) are byte-identical to HEAD.
- **ringProblems prefilter:** duplicate-vertex pairs are skipped when their coordinates differ by more than the tolerance in x or y. Edge pairs are skipped when their bounding boxes, grown by the tolerance, are apart. Both tests are exact (with a 1e-9 relative guard), so the same problems are reported in the same order.
- **Timings (this machine, single run):**
  - computeEnvelope on a circle: n = 200 0.15 s, n = 600 0.38 s, n = 2000 2.7 s (was about 36–80 s).
  - plotBounds at 2000 corners about 0.1 s per bound.
  - ringProblems: 20 ms at 2000 vertices, 140 ms at 4000.
