"""Independent Shapely/pyproj reference for the geometry engine.

Reads ONLY the WGS84 fixtures in tests/fixtures/plots/ (valid/*.json, invalid-cases.json) (never TypeScript output) and writes
reference/shapely/expected/<id>.json. The TypeScript tests compare against these files.

Independence: projection here is PROJ (via pyproj), polygon maths is GEOS (via Shapely).
The TypeScript side uses an in-house Krüger projection and clipper2-ts. No shared code.

Usage (from the repo root):
    python -m venv .venv-shapely && .venv-shapely/Scripts/pip install -r reference/shapely/requirements.txt
    .venv-shapely/Scripts/python reference/shapely/compare.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pyproj
import shapely
from pyproj import Geod, Transformer
from shapely.geometry import Polygon, shape
from shapely.validation import explain_validity

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "tests" / "fixtures" / "plots"
OUT = Path(__file__).resolve().parent / "expected"

CRS = "EPSG:32647"
INSET_M = 3.0
MITRE_LIMIT = 10.0  # must equal MITRE_LIMIT in src/engine/geom/clip.ts
# Plot tolerance bounds (src/engine/geom/offset.ts): each edge line moved by d, corners at line
# intersections. A mitre buffer with an unreachable limit builds the same corners.
TOLERANCE_BOUNDS_M = [0.5, 2.0]
BOUND_MITRE_LIMIT = 1000.0

to_utm = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
geod = Geod(ellps="WGS84")


def versions() -> dict:
    return {
        "shapely": shapely.__version__,
        "geos": shapely.geos_version_string,
        "pyproj": pyproj.__version__,
        "proj": pyproj.proj_version_str,
        "python": sys.version.split()[0],
    }


def ring_coords(geom: dict) -> list[list[float]]:
    return geom["coordinates"][0]


def reference_for_plot(feature: dict) -> dict:
    lnglat = ring_coords(feature["geometry"])
    utm = [list(to_utm.transform(lng, lat)) for lng, lat in lnglat]
    poly = Polygon(utm)
    ll_poly = Polygon(lnglat)
    geod_area, geod_perim = geod.geometry_area_perimeter(ll_poly)
    inset = poly.buffer(-INSET_M, join_style="mitre", mitre_limit=MITRE_LIMIT)
    bounds = []
    for d in TOLERANCE_BOUNDS_M:
        for sign in (1, -1):
            g = poly.buffer(sign * d, join_style="mitre", mitre_limit=BOUND_MITRE_LIMIT)
            parts = list(getattr(g, "geoms", [g])) if not g.is_empty else []
            bounds.append({
                "tolerance_m": d,
                "bound": sign,
                "geom_type": g.geom_type,
                "parts": len(parts),
                "area_m2": g.area,
                "vertex_count": len(parts[0].exterior.coords) - 1 if len(parts) == 1 else None,
            })
    return {
        "id": feature["properties"]["id"],
        "crs": CRS,
        "versions": versions(),
        "is_valid": bool(poly.is_valid),
        "explain_validity": explain_validity(poly),
        "is_ccw": bool(poly.exterior.is_ccw),
        "utm_ring_open": utm[:-1],
        "grid_area_m2": poly.area,
        "grid_perimeter_m": poly.length,
        "geodesic_area_m2": abs(geod_area),
        "geodesic_perimeter_m": geod_perim,
        "vertex_count": len(utm) - 1,
        "tolerance_bounds": bounds,
        "inset": {
            "distance_m": INSET_M,
            "join": "mitre",
            "mitre_limit": MITRE_LIMIT,
            "area_m2": inset.area,
            "parts": len(getattr(inset, "geoms", [inset])) if not inset.is_empty else 0,
        },
    }


def reference_for_invalid(case: dict) -> dict:
    g = case.get("geometry")
    out = {"id": case["id"]}
    if not g or g.get("type") not in ("Polygon", "MultiPolygon"):
        out["shapely"] = "not applicable (not a polygon in JSON)"
        return out
    try:
        if g["type"] == "Polygon":
            rings = [[to_utm.transform(*p[:2]) for p in r] for r in g["coordinates"]]
            geom = Polygon(rings[0], rings[1:])
        else:
            geom = shape(g)
        out["is_valid"] = bool(geom.is_valid)
        out["explain_validity"] = explain_validity(geom)
    except Exception as exc:  # GEOS refuses to even build it
        out["is_valid"] = False
        out["explain_validity"] = f"construction error: {exc}"
    return out


def main() -> None:
    OUT.mkdir(exist_ok=True)
    for path in sorted((FIXTURES / "valid").glob("*.json")):
        ref = reference_for_plot(json.loads(path.read_text()))
        (OUT / f"{ref['id']}.json").write_text(json.dumps(ref, indent=1))
        print(f"{ref['id']}: valid={ref['is_valid']} grid_area={ref['grid_area_m2']:.6f} m2 "
              f"geodesic_area={ref['geodesic_area_m2']:.6f} m2 inset3m={ref['inset']['area_m2']:.6f} m2")
        for b in ref["tolerance_bounds"]:
            print(f"  bound {b['bound']:+d}x{b['tolerance_m']} m: {b['geom_type']} parts={b['parts']} "
                  f"vertices={b['vertex_count']} area={b['area_m2']:.6f} m2")
    inv = json.loads((FIXTURES / "invalid-cases.json").read_text())
    results = [reference_for_invalid(c) for c in inv["cases"]]
    (OUT / "invalid-cases.json").write_text(json.dumps({"versions": versions(), "cases": results}, indent=1))
    for r in results:
        print(f"invalid/{r['id']}: shapely_valid={r.get('is_valid', '-')} {r.get('explain_validity', r.get('shapely', ''))}")


if __name__ == "__main__":
    main()
