"""Build public/data/candidates.json from the evidence files in data/sites/raw.

Contents per candidate: OSM outline (ODbL) as an open lng/lat ring, in OSM vertex order;
road frontages with BMA ROAD_BMA width figures (derived facts with source refs, not a
raw extract); boundary tolerance and its basis; evidence notes and gaps.
Zone membership is NOT bundled: the app re-checks it live against the BMA layer.
"""
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "sites" / "raw"
OUT = ROOT / "public" / "data" / "candidates.json"
ROAD_REF = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/FeatureServer"
ODBL = "ODbL 1.0, © OpenStreetMap contributors"
BMA_ATTR = "© สำนักผังเมืองกรุงเทพมหานคร (BMA); licence not stated, see risk R-1"
# rules.json toleranceDefaults["roads.*.width"] (gm-rules, contract v1 8c67f3b1; user review pending).
WIDTH_TOL = {"kind": "absolute", "value": 1.0, "unit": "m", "basis": "rule-default",
             "note": "rules.json toleranceDefaults roads.*.width: BMA states no accuracy and records whole metres"}


def measured(v, tol=WIDTH_TOL, ref=None, note=None):
    p = {"source": "bma-gis", "ref": ref, "licence": BMA_ATTR}
    if note:
        p["note"] = note
    return {"value": v, "unit": "m", "tolerance": tol, "provenance": p}


def road(rid, name, edges, row, surf, seg_ref, cont_value, reaches, cont_evidence, edge_note, row_note=None, row_tol=WIDTH_TOL):
    return {
        "id": rid, "name": name, "plotEdgeIndices": edges,
        "width": measured(row, tol=row_tol, ref=f"{ROAD_REF} {seg_ref} ROAD_WIDTH", note=row_note),
        "widthDefinition": "right-of-way",
        "carriagewayWidth": measured(surf, ref=f"{ROAD_REF} {seg_ref} SURFACE_WIDTH") if surf else None,
        "publicStatus": "public",
        "continuity": {**measured(cont_value, ref=ROAD_REF), "reachesRoadName": reaches, "evidence": cont_evidence},
        "edgeProvenance": {"source": "osm", "licence": ODBL, "note": edge_note},
    }


def ring_of(wid):
    return json.loads((RAW / f"evidence_{wid}.json").read_text(encoding="utf-8"))


def main():
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    A, B, C = ring_of(303716617), ring_of(1251549807), ring_of(1551100462)
    cands = [
        {
            "id": "A-skv53", "label": "A · Sukhumvit / Soi 53 (SKV53)", "score": 18, "subzone": "ย.๑๐-๔",
            "osm": "way/303716617", "osmVersion": A["osm_history"]["versions"], "ring": A["ring"],
            "tolerance": {"kind": "absolute", "value": 3, "unit": "m", "basis": "capture-method",
                          "note": "OSM road-facing edges lie 1.5–4.5 m from the BMA basemap kerb line (layer 4); BMA footpath 4.4 m"},
            "roads": [
                road("A-sukhumvit", "ถนนสุขุมวิท (Sukhumvit Rd)", [4], 30.5, 22.0, "layer 0 OBJECTID 626/627", 24,
                     "ถนนสุขุมวิท 55 (ซอยทองหล่อ)",
                     "ถนนสุขุมวิท: narrowest BMA record in the area 30 m (records 626, 627, 628, 5573); meets ถนนสุขุมวิท 55 (ซอยทองหล่อ) (layer 0 OBJECTID 643, ROW 24 m). Bottleneck = min(30, 24) = 24 m. All roads on the route are in the BMA public road register. Junction method and bottleneck rule per gm-rules (MR33 cl.2 / MR50); see src/map/frontage.ts continuityFor.",
                     "OSM edge 5, 15.0 m from BMA centreline (≈ half ROW)",
                     "segments 626 (31 m) and 627 (30 m) meet near the site; midpoint 30.5 m, ±1.0 m rule default spans both"),
                road("A-soi53", "สุขุมวิท 53 (Soi 53)", [3], 12, 12.0, "layer 1 OBJECTID 7161", 12,
                     "ถนนสุขุมวิท",
                     "สุขุมวิท 53: narrowest BMA record 12 m (record 7161); meets ถนนสุขุมวิท (layer 0 OBJECTID 626, ROW 31 m). Bottleneck = min(12, 31) = 12 m. All roads on the route are in the BMA public road register. Junction method and bottleneck rule per gm-rules (MR33 cl.2 / MR50); see src/map/frontage.ts continuityFor.",
                     "OSM edge 4, 5.7 m from BMA centreline"),
                # gm-rules: R11 uses the nearest public road, which need not abut the plot, so the
                # lane is an input with status unknown, not a note. Absence from the register is not
                # evidence that it is private.
                {
                    "id": "A-lane-607897971", "name": "Service lane (OSM way/607897971, unnamed)", "plotEdgeIndices": [0],
                    "width": {"value": None, "unit": "m", "tolerance": WIDTH_TOL,
                              "provenance": {"source": "osm", "ref": "https://www.openstreetmap.org/way/607897971 (v2)", "licence": ODBL,
                                             "note": "highway=service, oneway=yes; no width tag; width unknown"}},
                    "widthDefinition": "unknown",
                    "publicStatus": "unknown",
                    # contract v2 (83c01229): measured to the lane's OSM centreline because its width is unknown.
                    "offsetFromPlotEdge": {"value": 4.4, "unit": "m",
                                           "tolerance": {"kind": "absolute", "value": 3, "unit": "m", "basis": "capture-method",
                                                         "note": "OSM trace vs BMA kerb lines near A: 1.5–4.8 m; ±3 m"},
                                           "provenance": {"source": "osm", "ref": "https://www.openstreetmap.org/way/607897971", "licence": ODBL,
                                                          "note": "Distance from plot edge 1 midpoint to the lane's OSM centreline"}},
                    "offsetReference": "centreline",
                    "continuity": {"value": None, "unit": "m", "tolerance": WIDTH_TOL,
                                   "provenance": {"source": "osm", "ref": "https://www.openstreetmap.org/way/607897971", "licence": ODBL},
                                   "evidence": "Lane status and width unknown; continuity not established."},
                    "edgeProvenance": {"source": "osm", "ref": "https://www.openstreetmap.org/way/607897971", "licence": ODBL,
                                       "note": "ABUTMENT UNCERTAIN: service lane ~4.4 m outside edge 1; no BMA ROAD_BMA record within 30 m"},
                },
            ],
            "onSite": {"hideBma2008": True, "checkedAt": "2026-12-06",
                       "statement": "BMA 2008 buildings on the plot are hidden: the 5 OSM buildings here (ways 1510812532–1510812536) were deleted on 2026-08-23 in the same edit that tagged the site landuse=construction. OSM evidence only; not checked against imagery."},
            "notes": ["Real named site, planned by a third party for a mixed-use project (OSM note). Hypothetical study only.",
                      "Ownership and title-deed boundary unknown."],
        },
        {
            "id": "B-phahon", "label": "B · Phahonyothin car park + sports hall", "score": 16, "subzone": "ย.๑๐-๑",
            "osm": "way/1251549807", "osmVersion": B["osm_history"]["versions"], "ring": B["ring"],
            "tolerance": {"kind": "absolute", "value": 3, "unit": "m", "basis": "capture-method",
                          "note": "OSM road-facing edges lie 1.8–4.8 m from the BMA basemap kerb line (layer 4); BMA footpath 3.0 m"},
            "roads": [
                road("B-phahonyothin", "ถนนพหลโยธิน (Phahonyothin Rd)", [0, 1, 2, 3, 4], 28, 18.0,
                     "layer 0 OBJECTID 741 (or 739)", 24, "ถนนกำแพงเพชร",
                     "ถนนพหลโยธิน: narrowest BMA record in the area 24 m (records 739, 740, 741, 742); meets ถนนกำแพงเพชร (layer 0 OBJECTID 679, ROW 27 m). Bottleneck = min(24, 27) = 24 m. All roads on the route are in the BMA public road register. Junction method and bottleneck rule per gm-rules (MR33 cl.2 / MR50); see src/map/frontage.ts continuityFor.",
                     "ABUTMENT UNCERTAIN: edges 3, 4 lie 5.2, 6.7 m beyond the BMA road reserve (> 4 m footpath/trace allowance); land between plot and road may belong to others. OSM edges 1–5, 15–19 m from BMA centreline",
                     "BMA segments 741 (24 m) and 739 (32 m) overlap here; encoded 28 ± 4 m so rules test 24, 28 and 32",
                     {"kind": "absolute", "value": 4, "unit": "m", "basis": "source-stated",
                      "note": "BMA ROAD_BMA layer 0 OBJECTID 741 ROW 24 m and OBJECTID 739 ROW 32 m overlap at this frontage"}),
            ],
            "onSite": {"hideBma2008": False, "checkedAt": "2026-12-06",
                       "statement": "Existing buildings on the plot per current OSM, incl. M Jatujak Sport Arena (way 1251549796) and ways 1251689900–1251689902; shown as existing. A feasibility design assumes demolition; unverified."},
            "notes": ["Most irregular outline (16 vertices).", "Ownership and title-deed boundary unknown; currently a fee car park."],
        },
        {
            "id": "C-ratchawithi", "label": "C · Ratchawithi construction plot", "score": 10, "subzone": "ย.๑๐-๓",
            "osm": "way/1551100462", "osmVersion": C["osm_history"]["versions"], "ring": C["ring"],
            "tolerance": {"kind": "absolute", "value": 5, "unit": "m", "basis": "capture-method",
                          "note": "Single-edit OSM outline; frontage edge lies 8–12 m from the BMA kerb line"},
            "roads": [
                road("C-ratchawithi", "ถนนราชวิถี (Ratchawithi Rd)", [0], 26, 20.0, "layer 0 OBJECTID 766", 16,
                     "ถนนพญาไท",
                     "ถนนราชวิถี: narrowest BMA record in the area 16 m (records 763, 764, 765, 766; the 16 m record is beyond the railway, so this is conservative); meets ถนนพญาไท (layer 0 OBJECTID 728, ROW 36 m). Bottleneck = min(16, 36) = 16 m. All roads on the route are in the BMA public road register. Junction method and bottleneck rule per gm-rules (MR33 cl.2 / MR50); see src/map/frontage.ts continuityFor.",
                     "ABUTMENT UNCERTAIN: edge 1 lies 4.9 m beyond the BMA road reserve and 8–12 m from the BMA kerb line; land between plot and road may belong to others."),
            ],
            "onSite": {"hideBma2008": True, "checkedAt": "2026-12-06",
                       "statement": "BMA 2008 buildings on the plot are hidden: none are present in current OSM (absence in OSM is weak evidence); current state unverified."},
            "notes": ["Frontage unconfirmed; a strip or service road may separate the plot from Ratchawithi.",
                      "Ownership and title-deed boundary unknown."],
        },
    ]
    # contract v2 trafficFeatures, with points in lng/lat ("atLngLat"); the app converts them to the
    # site frame when the plot is set. A: scripts/data/traffic_features.py. B, C: not sourced.
    traffic_a = json.loads((RAW / "traffic_A.json").read_text(encoding="utf-8"))
    unknown = lambda why: {"state": "unknown", "junctionCurveStarts": [], "bridgeRampFeet": [],
                           "provenance": {"source": "derived", "note": why}}
    for c in cands:
        c["traffic"] = traffic_a if c["id"] == "A-skv53" else unknown("Not sourced for this candidate (showcase is site A).")
        # Only candidates with an extracted OSM newer-buildings file; the app skips the request otherwise.
        c["osmContext"] = (ROOT / "public/data/context" / f"osm_buildings_{c['id']}.geojson").exists()
    for c in cands:
        c["provenance"] = {"source": "osm", "ref": f"https://www.openstreetmap.org/{c['osm']} (v{c['osmVersion']})",
                           "licence": ODBL, "capturedAt": now,
                           "note": "OSM-traced outline, not a title-deed or cadastral parcel"}
        for r in c["roads"]:
            if r.get("carriagewayWidth", 0) is None:
                del r["carriagewayWidth"]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"generatedAt": now, "candidates": cands}, ensure_ascii=False, indent=1), encoding="utf-8")
    print("wrote", OUT, len(cands))


if __name__ == "__main__":
    main()
