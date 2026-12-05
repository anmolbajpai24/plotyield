# Y.10 candidate sites: Phase 0 shortlist (gm-map, 2026-12-06 ~02:45 IST)

Status: **evidence draft for G0**. No candidate is a verified parcel, and none is labelled compliant.
Every outline is an **OSM-traced outline, not a title-deed or cadastral parcel**. Ownership is unknown for all of them.

## Selection criteria (how candidates were found)
1. Whole outline inside one BMA Y.10 (`ย.๑๐`) polygon. Checked by point-in-polygon on the downloaded layer, then re-checked by a live BMA query at **every vertex** (`scripts/data/score_candidates.py`).
2. OSM polygon tagged `landuse=construction|brownfield|greenfield|vacant` or a surface `amenity=parking`, 1,500–20,000 m² (`scripts/data/find_y10_candidates.py`).
3. At least one edge within (ROW/2 + 8 m) of a BMA road centreline, within 20° of parallel, and with BMA `ROAD_WIDTH` ≥ 10 m.
4. Tolerance basis: offset of each road-facing OSM edge from the independent BMA basemap road-edge (kerb) line (`scripts/data/offset_check.py`).

Rejected along the way: OSM way/1200328161 (Sukhumvit), because one vertex returns `ส.-๕๔` (split zone). OSM way/1049686493 (Phahonyothin, Y.10-2) is kept as the reserve: a near-rectangle whose edge offset is skewed 1.8–8.4 m.

## Scorecard (0–3 per criterion; 3 = strong evidence)

| | A. SKV53, Sukhumvit / Soi 53 | B. Phahonyothin car park + sports hall | C. Ratchawithi construction plot |
|---|---|---|---|
| OSM outline | [way/303716617](https://www.openstreetmap.org/way/303716617), 5 vertices, ≈8,285 m², 11 versions by 8 editors, 2014–2026 | [way/1251549807](https://www.openstreetmap.org/way/1251549807), **16 vertices (irregular)**, ≈7,441 m², 4 versions, 2024–2025 | [way/1551100462](https://www.openstreetmap.org/way/1551100462), 8 vertices, ≈3,507 m², 1 version, 2026-08-20 |
| Zoning evidence | 3: all vertices in `ย.๑๐-๔`, FAR 8, OSR 4 (BMA layer 1) | 3: all vertices in `ย.๑๐-๑`, FAR 8, OSR 4 | 3: all vertices in `ย.๑๐-๓`, FAR 8, OSR 4 |
| Boundary source / tolerance | 2: OSM; road-edge offset 1.5–4.5 m vs BMA kerb line, consistent with BMA footpath 4.4 m. Proposed ±3 m (basis: observed offset) | 2: OSM; offset 1.8–4.8 m vs kerb, footpath 3.0 m. Proposed ±3 m | 1: OSM, single edit; frontage offset **8–12 m** from the kerb, so the plot may not abut the road (strip or service road?). ±5 m or more |
| Road-facing edges / width | 3: edge 4 (55.8 m) on Sukhumvit, BMA seg 626, ROW 31 m / surface 22.1 m (adjacent seg 627 has ROW 30 m, so use 30–31); edge 3 (109.5 m) on Soi 53, seg 7161, ROW 12 m | 2: edges 0–4 (≈152 m) on Phahonyothin. BMA segments overlap here, ROW **24 m (seg 741) or 32 m (seg 739)**: carry 24 m as conservative | 1: edge 0 (50 m) on Ratchawithi, seg 766, ROW 26 m / surface 20 m. Frontage **unconfirmed** because of the gap |
| Continuity | 3: Sukhumvit is an arterial, ROW ≥30 m along the BMA segment | 3: Phahonyothin is an arterial, ROW ≥24 m | 2: Ratchawithi ROW 26–28.6 m to Victory Monument |
| Context data | 1: 215 OSM buildings within 250 m, 5 % with height/levels | 0: 274 buildings, <1 % with height | 0: 192 buildings, 1 % with height |
| Quick fit (raw FAR/OSR only; legal meaning is rules') | 3: max GFA ≈ 66,300 m²; OSR 4 % ⇒ open space ≥ ≈2,650 m² | 3: max GFA ≈ 59,500 m²; open space ≥ ≈2,380 m² | 2: max GFA ≈ 28,000 m²; tighter plot |
| **Total /21** | **18** | **16** | **10** |

Notes:
- A is a real, named site whose OSM note says it is planned for a third-party mixed-use project ("SKV53"). Use it only as a hypothetical feasibility study, and say so in the UI. It is fairly regular (5 vertices).
- B is the most irregular outline, so it is the best showcase for the "real outline" requirement, but which segment applies (24 or 32 m) needs a decision.
- Context heights: OSM/OpenFreeMap heights are sparse. BMA basemap layer 3 (`อาคาร`) has `BL_NSTOREY` for every building, but it was surveyed in B.E. 2551 (2008) and contains address/owner fields. **This is a new source and needs director approval**; we would extract only geometry, storeys and year.

## Sources
- Zoning: https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1 (2013 plan, in force; © สำนักผังเมืองกรุงเทพมหานคร; no open licence stated, see risk R-1)
- Road widths: https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/FeatureServer (layers 0–2; `/query` only)
- Road-edge lines (tolerance check): https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Basemap/MapServer/4 (UPDATE_YEAR 2551)
- Outlines and context: OpenStreetMap via Overpass, © OpenStreetMap contributors, ODbL
- Raw evidence: `data/sites/raw/evidence_*.json`, `offset_*.json`, `candidates_scan.json`, `bma_lup_y10.geojson`

## Updates 2026-12-06 ~03:30 IST (contract v1 8c67f3b1)
- **Road width encoding (gm-rules):** BMA widths carry the rules.json default of ±1.0 m (`rule-default`; BMA states no accuracy and records whole metres; user review pending).
  - A Sukhumvit is now 30.5 ± 1.0 m, which spans segments 626 (31 m) and 627 (30 m).
  - B Phahonyothin is **28 ± 4 m `source-stated`**, so the rules test 24, 28 and 32 m (segments 741 and 739). Any outcome that differs across them is Conditional.
- **On-site structures (live OSM API, 2026-12-06):**
  - A: the 5 OSM buildings inside the plot (ways 1510812532–36) were **deleted 2026-08-23**, in the edit that tagged the site `landuse=construction`. The BMA 2008 buildings on site are hidden on that evidence (OSM only, not checked against imagery).
  - **B: 4 buildings still stand per OSM, including M Jatujak Sport Arena (way 1251549796).** B is not a vacant car park; it's relabelled "car park + sports hall". Its buildings are shown as existing, and any design assumes demolition (unverified). This weakens B's "quick fit" in practice.
  - C: no OSM buildings on site. The 2008 buildings are hidden with "absence in OSM is weak evidence; current state unverified".

## In-app evidence (2026-12-06, harness `src/map/harness.html`, script `scripts/data/map_evidence.mjs`)
- `evidence/01-bangkok-y10-overlay.png`: OpenFreeMap Liberty basemap; 13 Y.10 polygons queried live from BMA.
- `evidence/02-irregular-plot-drawn.png` and `03-…-edited.png`: a 6-vertex irregular plot drawn, then a vertex dragged. Store revision went from #7 to #10 and grid area from 28,477.7 to 30,929.6 m², with no reload. The live zone check reports "spans ย.๑๐-๔ + ย.๑๐-๗: coverage not proven" (wholePlotInZone null).
- `evidence/04-candidate-B-roads.png` and `05-candidate-A-roads.png`: candidates load with OSM provenance, ±3 m, and road frontage set. Live BMA check (spatialRel Within): A in ย.๑๐-๔ and B in ย.๑๐-๑, whole plot inside. Engine input errors: none.
- Log: `evidence/map-evidence.json`.

## Basement display limits (MapLibre)
`fill-extrusion-base` and `fill-extrusion-height` have a style-spec minimum of 0, so nothing can be extruded below ground, and the camera cannot go under the map plane. Basements must be shown another way: a section or cutaway panel, a dashed footprint with depth labels, or a custom three.js layer drawn as an X-ray. That last option has no ground occlusion, so it would need explicit "below grade" styling. Not yet tested in-app.
