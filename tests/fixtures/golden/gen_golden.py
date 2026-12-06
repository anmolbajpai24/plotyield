"""Golden 40 x 50 m rectangle fixtures (gm-rules). Synthetic test site, not a real plot.
Run: python -I -X utf8 tests/fixtures/golden/gen_golden.py tests/fixtures/golden/rect-40x50 <sha256 of rules.json>"""
import json, os, sys
OUT = sys.argv[1]
SYN = "SYNTHETIC golden test plot - not a real site, not surveyed"
def tol(v, basis, unit="m", note=None):
    t = {"kind": "absolute", "value": v, "unit": unit, "basis": basis}
    if note: t["note"] = note
    return t
def meas(v, t, src="user-entered", note=SYN, unit="m"):
    return {"value": v, "unit": unit, "tolerance": t, "provenance": {"source": src, "note": note}}
R = lambda x0, y0, x1, y1: {"outer": [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]}

site = {
  "contractVersion": 4,
  "buildingType": "condominium",
  "frame": {"crs": "EPSG:32647-local", "origin": {"lat": 13.731, "lon": 100.565}, "originUtm": [669219.099, 1518525.231]},
  "plot": R(0, 0, 40, 50),
  "plotTolerance": tol(0.5, "user-declared", note="Golden case tolerance chosen to exercise bound cases"),
  "plotProvenance": {"source": "user-entered", "note": SYN},
  "zone": {"code": "Y.10", "wholePlotInZone": True, "provenance": {"source": "assumed", "note": SYN + "; zone assumed for the test"}},
  "roads": [{
    "id": "r1", "name": "Golden test road (synthetic)", "plotEdgeIndices": [0],
    "width": meas(20, tol(1.0, "rule-default", note="rules.json toleranceDefaults roads.*.width")),
    "widthDefinition": "right-of-way",
    "carriagewayWidth": meas(14, tol(1.0, "rule-default", note="rules.json toleranceDefaults roads.*.width")),
    "publicStatus": "public",
    "continuity": {**meas(20, tol(1.0, "rule-default"), src="assumed"), "reachesRoadName": "synthetic network", "evidence": SYN},
    "edgeProvenance": {"source": "user-entered", "note": SYN},
  }],
  "datums": {
    "siteGradeAboveMSL": meas(1.5, tol(0.1, "user-declared")),
    "roadCrownAboveSiteGrade": {"r1": meas(0.3, tol(0.05, "user-declared"))},
  },
  "overlays": {
    "aviationHeightLimit": {"state": "absent", "provenance": {"source": "assumed", "note": SYN}},
    "specialControlArea": {"state": "absent", "provenance": {"source": "assumed", "note": SYN}},
    "transitStationDistance": {"state": "unknown", "provenance": {"source": "assumed", "note": SYN}},
  },
}

FTF = 3.2
plates = []
for L in range(7):
    plates.append({"id": f"L{L}", "level": L, "polygon": R(4, 8, 36, 44), "bottom": {"value_m": round(L * FTF, 2), "datum": "siteGrade"},
                   "floorToFloor_m": FTF, "use": "lobby" if L == 0 else "residential"})
plates.append({"id": "L7-roof", "level": 7, "polygon": R(17, 22, 23, 30), "bottom": {"value_m": 22.4, "datum": "siteGrade"},
               "floorToFloor_m": 3.0, "use": "roof-structure"})
design = {
  "contractVersion": 4, "id": "golden-lowrise", "label": "Golden 7-storey slab (synthetic)",
  "plates": plates, "basements": [], "parking": None, "fireRoute": None,
  "permeableGround": [R(0, 44, 40, 50), R(0, 8, 4, 44), R(36, 8, 40, 44)],
  "units": {"count": 112, "minUnitArea_m2": 50},
  "top": {"value_m": 25.4, "datum": "siteGrade"},
  "farBonusClaims": [],
}

# ---- hand calculations (rectangles only; bounds = mitre offset of every edge by 0.5 m)
cases = {"plot:-": -0.5, "nominal": 0.0, "plot:+": 0.5}
def plot_area(o): return (40 + 2 * o) * (50 + 2 * o)
FOOT = 32 * 36                                  # 1152
GFA = 7 * FOOT + 6 * 8                          # 8112 (roof structure counted; no balconies/parking/basement)
def permeable(o):
    lo, hix, hiy = -o if o < 0 else 0, 40 + (o if o < 0 else 0), 50 + (o if o < 0 else 0)
    def clip(x0, y0, x1, y1):
        w = min(x1, hix) - max(x0, lo); h = min(y1, hiy) - max(y0, lo)
        return max(w, 0) * max(h, 0)
    return clip(0, 44, 40, 50) + clip(0, 8, 4, 44) + clip(36, 8, 40, 44)
areas = {}
for k, o in cases.items():
    A = plot_area(o); open_ = A - FOOT
    areas[k] = {"plotArea": A, "planGFA": GFA, "bcaFloorArea": GFA, "footprint": FOOT,
                "planOpenSpace": open_, "bcaOpenSpace": open_, "permeableArea": permeable(o), "saleableArea": None}

def num(**kw): return kw
checks = {
  "R4":  {"measure": "FAR", "byCase": {k: round(GFA / areas[k]["plotArea"], 4) for k in cases}, "limit": 8, "comparator": "<="},
  "R6":  {"measure": "OSR %", "byCase": {k: round(100 * areas[k]["planOpenSpace"] / GFA, 3) for k in cases}, "limit": 4, "comparator": ">="},
  "R7":  {"measure": "permeable m2", "byCase": {k: areas[k]["permeableArea"] for k in cases},
          "requiredByCase": {"I-permeable-basis=provided": {k: areas[k]["planOpenSpace"] / 2 for k in cases},
                              "I-permeable-basis=required": {k: round(0.04 * GFA / 2, 2) for k in cases}}},
  "R8":  {"measure": "BCA open space m2", "byCase": {k: areas[k]["bcaOpenSpace"] for k in cases},
          "requiredByCase": {k: round(max(0.30 * areas[k]["plotArea"], 0.30 * FOOT), 2) for k in cases}},
  "R9":  {"measure": "front distance to road line m", "byCase": {"plot:-": 7.5, "nominal": 8.0, "plot:+": 8.5},
          "requiredByWidth": {"19": 1.9, "20": 2.0, "21": 2.0}},
  "R10": {"measure": "min side/rear distance m", "byCase": {"plot:-": 3.5, "nominal": 4.0, "plot:+": 4.5}, "limit": 3, "note": "openings > 9 m: 3 m; > 15 m: 2 m all round; not high-rise so MR33 6 m n/a"},
  "R11": {"measure": "plane limit at front face (worst: plot:-, width 19) m", "limit": 53.0, "measured_siteGrade": 22.4,
          "roofStructure": {"y": 22, "height": 25.4, "limitWorst": 81.0}},
  "R12": {"heightToRoofDeck_m": 22.4, "highRise": False, "large": True, "extraLarge": False},
  "R20": {"requiredSpaces": 68, "basis": "large building: ceil(8112 / 120) = 68; units < 60 m2 so no per-unit duty", "provided": None},
  "R24": {"units": 112, "floorArea_m2": GFA, "eiaTriggered": True},
  "R25": {"facingLine_m": 32, "perimeter_m": 136, "minFacing_m": 17, "distanceToWay_m": 8},
}
S = {"Pass": [], "Conditional": [], "Unknown": [], "Fail": []}
expected_status = {
  "R1": "Pass", "R2": "Conditional", "R3": "Conditional", "R4": "Pass", "R5": "Pass", "R6": "Pass", "R7": "Pass",
  "R8": "Pass", "R9": "Pass", "R10": "Pass", "R11": "Pass", "R12": "Pass",
  "R13": "Pass", "R14": "Pass", "R15": "Conditional", "R16": "Pass", "R17": "Pass", "R18": "Conditional",
  "R19": "Conditional", "R20": "Unknown", "R21": "Unknown", "R22": "Unknown", "R23": "Unknown", "R24": "Conditional",
  "R25": "Pass", "R26": "Conditional",
}
why = {
  "R1": "Residential not prohibited in cl. 17 (confirmed).",
  "R2": "Complies, but zone membership is an assumed input for the synthetic plot.",
  "R3": "Public road, but its continuity is an assumed input: Conditional.",
  "R4": "FAR 4.245 at plot:- (worst) <= 8 under all 8 planGFA readings; confirmed.",
  "R5": "No bonus claimed.",
  "R6": "OSR 9.357 % at plot:- >= 4 %; confirmed.",
  "R7": "Permeable 466.5 >= 379.5 (provided basis, plot:-); confirmed; I-permeable-over-basement restriction rests on confirmed cl. 17.",
  "R8": "759 >= 573.3 at plot:-; sources Gazette-confirmed 2026-12-06.",
  "R9": "8 m (7.5 at plot:-) >= 2.0 m for every width 19-21; Gazette-confirmed.",
  "R10": "3.5 m >= 3 m at plot:-; Gazette-confirmed.",
  "R11": "22.4 <= 53.0 at the front face under both datum readings; Gazette-confirmed; crown user-declared.",
  "R12": "Not high-rise (22.4 < 23), large (8,112 > 2,000), not extra-large; Gazette-confirmed.",
  "R13": "Not applicable (not high-rise); the 23 m threshold is Gazette-confirmed, so Pass (n/a).",
  "R14": "Not applicable (not high-rise); confirmed threshold, so Pass (n/a).",
  "R15": "Cl. 17 has no road-width condition for this use (confirmed); the plan general provisions are not reviewed, so the rule is capped to Conditional.",
  "R16": "Single building on the plot.",
  "R17": "No basement: not applicable as a design fact, so no source cap (statusPolicy).",
  "R18": "Overlay absent is assumed for the synthetic site; source unverified.",
  "R19": "Overlay absent is assumed for the synthetic site; source unverified.",
  "R20": "68 spaces required; no physical layout -> Unknown ('Unverified: layout not established' after Mon 12:00). Gross area never counts.",
  "R21": "No parking layout.", "R22": "No parking layout.", "R23": "No parking layout.",
  "R24": "112 units >= 80 and 8,112 m2 >= 4,000 m2 -> EIA required; best is Conditional.",
  "R25": "Facing line 32 m > 17 m and 8 m <= 20 m from the way; Gazette-confirmed.",
  "R26": "Inside every component envelope; composite inherits secondary/unverified sources.",
}
expected = {
  "fixture": "golden-lowrise on rect-40x50", "rulesJsonSha256AtAuthoring": sys.argv[2],
  "statusPolicy": "Statuses expected once each rule's evaluator is implemented (RuleDef.impl != skeleton). Not-applicable rules: Pass (n/a) when applicability is a design fact or a confirmed legal threshold; Conditional when it rests on a non-confirmed threshold. Royal Gazette cross-check 2026-12-06 confirmed the bylaw, MR33/MR50 and MR55 citations (R8-R14, R25 -> Pass); R3 stays Conditional on its assumed continuity.",
  "overall": "Unknown",
  "inputCases": list(cases.keys()) + ["roads.r1.width:-", "roads.r1.width:+", "all:-", "all:+"],
  "areasByPlotCase": areas,
  "checks": checks,
  "rules": {r: {"status": s, "why": why[r]} for r, s in expected_status.items()},
  "otherBuildingType": {"buildingType": "hotel", "evaluatedForType": False,
    "sameAsCondo": ["R2", "R4", "R6", "R7", "R18", "R19"],
    "allOthers": {"status": "Unknown", "displayLabel": "Not evaluated for this type"}},
}
for name, obj in (("site.json", site), ("design-lowrise.json", design), ("expected-lowrise.json", expected)):
    with open(os.path.join(OUT, name), "w", encoding="utf-8", newline="\n") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False); f.write("\n")
print("areas", json.dumps(areas)); print("R7", checks["R7"]); print("R8", checks["R8"]["requiredByCase"])
