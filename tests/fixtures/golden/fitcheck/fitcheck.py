"""Shapely fit check for Y.10 candidates (gm-rules). Read-only on candidates.json.
Run: python -I -X utf8 fitcheck.py public/data/candidates.json > fitcheck_out.json
Requires shapely 2.0.6 (GEOS 3.11.4) and pyproj 3.7.0.
Uses rules as of rules.json 1650bb68: FAR 8 (plan cl.17), OSR 4% (cl.17), permeable 50% of open
space, BCA open space >= 30% of land (bylaw 52(1)/MR33 cl.6), high-rise 6 m from all
boundaries above+below ground (MR33 cl.4), fire road 6 m (MR33 cl.3, may sit in setback)."""
import json, sys
from shapely.geometry import Polygon
from shapely.validation import explain_validity
from pyproj import Transformer

tr = Transformer.from_crs("EPSG:4326", "EPSG:32647", always_xy=True)
d = json.load(open(sys.argv[1], encoding="utf-8"))
MITRE = dict(join_style="mitre", mitre_limit=10)
out = []
for c in d["candidates"]:
    pts = [tr.transform(lng, lat) for lng, lat in c["ring"]]
    poly = Polygon(pts)
    tol = c["tolerance"]["value"]
    row = {"id": c["id"], "vertices": len(pts), "valid": poly.is_valid, "validity": explain_validity(poly), "tol_m": tol}
    cases = {}
    for name, off in (("contracted", -tol), ("nominal", 0.0), ("expanded", tol)):
        p = poly if off == 0 else poly.buffer(off, **MITRE)
        inset = p.buffer(-6.0, **MITRE)
        parts = 0 if inset.is_empty else (len(inset.geoms) if inset.geom_type == "MultiPolygon" else 1)
        A = p.area
        maxGFA = 8 * A
        # Ground cover cap at full FAR: plan OSR 4% of GFA -> open >= 0.32 A; BCA >= 0.30 A.
        cover_cap = A - max(0.04 * maxGFA, 0.30 * A)
        footprint = min(inset.area, cover_cap)
        import math
        mrr = inset.minimum_rotated_rectangle if parts else None
        dims = None
        if mrr is not None and not mrr.is_empty:
            xs = list(mrr.exterior.coords)
            e = sorted(round(math.dist(xs[i], xs[i + 1]), 1) for i in range(2))
            dims = e
        cases[name] = {
            "plotArea_m2": round(A, 1), "maxPlanGFA_m2": round(maxGFA), "inset6_area_m2": round(inset.area, 1),
            "inset6_parts": parts, "inset6_mrr_m": dims, "coverCap_m2": round(cover_cap, 1),
            "usableFootprint_m2": round(footprint, 1),
            "storeys_for_FAR8": None if footprint <= 0 else round(maxGFA / footprint, 1),
            "minOpenSpace_m2": round(max(0.04 * maxGFA, 0.30 * A), 1), "minPermeable_m2(required-basis)": round(0.5 * max(0.04 * maxGFA, 0.30 * A), 1),
        }
    row["cases"] = cases
    def edge_len(i):
        (x0, y0), (x1, y1) = pts[i], pts[(i + 1) % len(pts)]
        return round(((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5, 1)
    row["roads"] = [{"id": r["id"], "edges": r["plotEdgeIndices"], "row_m": r["width"]["value"],
                     "edge_len_m": [edge_len(i) for i in r["plotEdgeIndices"]]} for r in c["roads"]]
    out.append(row)
print(json.dumps(out, indent=1, ensure_ascii=False))
