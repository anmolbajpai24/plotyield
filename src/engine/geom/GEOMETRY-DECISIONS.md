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
  - A `conditionalOnPublic` plane is drawn (the stricter reading) and flagged, so the UI labels it "if public". If its crown is unknown, it is placed at the site-grade reading with a note, as rules ruled. That reading is stricter whenever the crown is above grade.
- **Bands.** A break falls every `sliceM` (default 3 m) and exactly at each placed cap. Each band's footprint is the cross-section at the band's **top**. Planes only tighten with height, so the stack never exceeds the true envelope.
- **Prism and volumes.** The prism top is the height where the placed non-cap constraints leave nothing. If they never close within `MAX_HEIGHT_M` (500 m), the highest placed cap is used instead; if there is no cap either, volumes are null. Using the lowest cap would make every cap remove nothing.
  - `volumeRemovedAlone_m3`: prism minus the envelope with only this constraint.
  - `volumeRemovedUnique_m3`: envelope(all placed but this) − envelope(all placed). This is what switching it off would gain.
  - `removedBands`: what the constraint alone removes, banded, with identical adjacent cuts merged.
  - Removals ignore `enabled`, which affects only the drawn `bands`.
- **Speed.** Zones are cached by their per-edge distance vector. The envelope tests take about 30 ms once warm. Timing is reported only with `PERF=1`, never asserted.
- **Evidence.** The scenario `env-01` matches the band areas against Shapely (`reference/shapely/compare.py`, `envelope` section). Tests also cover the safeguards: an unknown crown is not placed; `stricter` ≤ either reading; enabled vs removals; v2 `widthUsed_m` precedence, `nearLineOffset_m`, `lowerBy_m` and `conditionalOnPublic`.
