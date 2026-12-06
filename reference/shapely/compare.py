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
from shapely.geometry import LineString, Polygon, shape
from shapely.ops import unary_union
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
        "round_bounds": round_bounds(utm[:-1]),
        "inset": {
            "distance_m": INSET_M,
            "join": "mitre",
            "mitre_limit": MITRE_LIMIT,
            "area_m2": inset.area,
            "parts": len(getattr(inset, "geoms", [inset])) if not inset.is_empty else 0,
        },
    }


QUAD_SEGS = 1024  # arcs: sagitta < 1e-5 m at 8 m radius

# Plot tolerance bounds, contract v4 (src/engine/geom/bounds.ts): erosion / dilation by a disk,
# i.e. buffer(-d) / buffer(+d) with ROUND joins. Per plot edge, the surviving length is the part
# of the edge's offset segment that lies on the bound's boundary (straight parts of a round
# buffer lie exactly on the offset lines; EPS only absorbs float noise, in local coordinates).
ROUND_BOUNDS_M = [0.5, 2.0, 3.0, 5.0]
SURVIVE_EPS_M = 1e-9
# The engine's bounds are conservative by 1 cm (offset d + 1 cm, arcs within 1 cm): reference both
# the exact-d buffer and the d + 1 cm buffer; the engine's area must lie between them.
BOUND_ACCURACY_M = 0.01


def round_bounds(utm_open: list) -> list:
    o = utm_open[0]
    P = [(x - o[0], y - o[1]) for x, y in utm_open]
    poly = Polygon(P)
    ccw = poly.exterior.is_ccw
    n = len(P)
    def survival(g, dist, sign):
        boundary = g.boundary.buffer(SURVIVE_EPS_M, quad_segs=4) if not g.is_empty else None
        lengths = []
        for i in range(n):
            (ax, ay), (bx, by) = P[i], P[(i + 1) % n]
            L = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5
            ux, uy = (bx - ax) / L, (by - ay) / L
            nx, ny = (uy, -ux) if ccw else (-uy, ux)  # outward normal
            seg = LineString([(ax + nx * sign * dist, ay + ny * sign * dist), (bx + nx * sign * dist, by + ny * sign * dist)])
            lengths.append(seg.intersection(boundary).length if boundary is not None else 0.0)
        return lengths

    out = []
    for d in ROUND_BOUNDS_M:
        for sign in (1, -1):
            g = poly.buffer(sign * d, quad_segs=QUAD_SEGS)
            gm = poly.buffer(sign * (d + BOUND_ACCURACY_M), quad_segs=QUAD_SEGS)
            parts, parts_m = pieces(g), pieces(gm)
            out.append({
                "tolerance_m": d, "bound": sign, "join": "round", "quad_segs": QUAD_SEGS,
                "parts": len(parts), "holes": sum(len(p.interiors) for p in parts),
                "area_m2": g.area, "edge_survival_m": survival(g, d, sign),
                "margin_m": BOUND_ACCURACY_M,
                "parts_margin": len(parts_m), "holes_margin": sum(len(p.interiors) for p in parts_m),
                "area_margin_m2": gm.area, "edge_survival_margin_m": survival(gm, d + BOUND_ACCURACY_M, sign),
            })
    return out


def pieces(g) -> list:
    return [] if g.is_empty else list(getattr(g, "geoms", [g]))


def reference_for_zones(scn: dict, feature: dict) -> dict:
    """Setback zones, boundary bands and road height planes, built independently in GEOS.

    Setback: plot minus round-capped buffers of each edge segment (Euclidean distance).
    Height plane: plot minus the flat-capped buffer, of radius h/ratio, of the far road line
    (plot edge line moved out by the road width and extended far past the plot).
    """
    utm = [to_utm.transform(lng, lat) for lng, lat in ring_coords(feature["geometry"])][:-1]
    plot = Polygon(utm)
    n = len(utm)
    ccw = plot.exterior.is_ccw
    edges = [(utm[i], utm[(i + 1) % n]) for i in range(n)]

    def zone(dists):
        strips = [LineString(e).buffer(d, quad_segs=QUAD_SEGS) for e, d in zip(edges, dists) if d > 0]
        return plot.difference(unary_union(strips)) if strips else plot

    out = {"plot": scn["plot"], "setbacks": {}, "bands": {}, "planes": {}}
    for name, dists in scn["setbacks"].items():
        z = zone(dists)
        out["setbacks"][name] = {"area_m2": z.area, "parts": len(pieces(z))}
    for w in scn["bands"]:
        band = plot.difference(zone([w] * n))
        out["bands"][str(w)] = {"area_m2": band.area}
    reach = max(Polygon(utm).bounds[2] - Polygon(utm).bounds[0], Polygon(utm).bounds[3] - Polygon(utm).bounds[1]) * 4 + 200
    for h in scn["heights"]:
        cuts = []
        for pl in scn["planes"]:
            for e in pl["edgeIndices"]:
                (ax, ay), (bx, by) = edges[e]
                L = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5
                ux, uy = (bx - ax) / L, (by - ay) / L
                ox, oy = (uy, -ux) if ccw else (-uy, ux)  # outward normal
                w = pl["roadWidthM"]
                far = LineString([(ax + ox * w - ux * reach, ay + oy * w - uy * reach),
                                  (bx + ox * w + ux * reach, by + oy * w + uy * reach)])
                cuts.append(far.buffer(h / pl["ratio"], cap_style="flat"))
        z = plot.difference(unary_union(cuts)) if cuts else plot
        out["planes"][str(h)] = {"area_m2": z.area, "parts": len(pieces(z))}
    return out


def reference_for_envelope(scn: dict, feature: dict) -> dict:
    """Full envelope band areas (every constraint placed), built independently in GEOS.

    footprint(z) = plot - union(round strips of each edge at its largest distance)
                   - far-road-line bands of radius (z - min(crown, 0)) / ratio   [stricter datum]
                   = empty above the lowest cap.  Evaluated at each band TOP.
    """
    utm = [to_utm.transform(lng, lat) for lng, lat in ring_coords(feature["geometry"])][:-1]
    plot = Polygon(utm)
    n = len(utm)
    ccw = plot.exterior.is_ccw
    edges = [(utm[i], utm[(i + 1) % n]) for i in range(n)]
    spec = scn["spec"]
    dist = [0.0] * n
    for s in spec["edgeSetbacks"]:
        if s["inputCase"] == scn["inputCase"]:
            dist[s["edgeIndex"]] = max(dist[s["edgeIndex"]], s["distance_m"])
    if spec.get("fireRing"):
        dist = [max(d, spec["fireRing"]["width_m"]) for d in dist]
    strips = [LineString(e).buffer(d, quad_segs=QUAD_SEGS) for e, d in zip(edges, dist) if d > 0]
    zone = plot.difference(unary_union(strips)) if strips else plot
    caps = [c["height"]["value_m"] for c in spec["heightCaps"] if c["height"]["datum"] == "siteGrade"]
    cap = min(caps) if caps else None
    roads = {r["id"]: r for r in scn["roads"]}
    reach = 1000.0

    def footprint(z):
        if cap is not None and z > cap + 1e-9:
            return Polygon()
        cuts = []
        for p in spec["roadHeightPlanes"]:
            r = roads[p["roadId"]]
            off = min(r["crownAboveSiteGrade_m"], 0.0)
            radius = (z - off) / p["ratio"]
            if radius <= r["width_m"]:
                continue
            for e in r["edgeIndices"]:
                (ax, ay), (bx, by) = edges[e]
                L = ((bx - ax) ** 2 + (by - ay) ** 2) ** 0.5
                ux, uy = (bx - ax) / L, (by - ay) / L
                ox, oy = (uy, -ux) if ccw else (-uy, ux)
                w = r["width_m"]
                far = LineString([(ax + ox * w - ux * reach, ay + oy * w - uy * reach), (bx + ox * w + ux * reach, by + oy * w + uy * reach)])
                cuts.append(far.buffer(radius, cap_style="flat"))
        return zone.difference(unary_union(cuts)) if cuts else zone

    tops = [round(scn["sliceM"] * k, 6) for k in range(1, 1000) if scn["sliceM"] * k < (cap or 0) - 1e-9] + ([cap] if cap else [])
    bands = [{"top_m": t, "area_m2": footprint(t).area} for t in tops]
    return {"id": scn["id"], "plot": scn["plot"], "zone_area_m2": zone.area, "bands": bands,
            "volume_m3": sum(b["area_m2"] * (b["top_m"] - (bands[i - 1]["top_m"] if i else 0)) for i, b in enumerate(bands))}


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
    scenarios = json.loads((FIXTURES / "zone-scenarios.json").read_text())["scenarios"]
    zones = []
    for scn in scenarios:
        feat = json.loads((FIXTURES / "valid" / f"{scn['plot']}.json").read_text())
        zones.append(reference_for_zones(scn, feat))
    (OUT / "zone-scenarios.json").write_text(json.dumps({"versions": versions(), "quad_segs": QUAD_SEGS, "results": zones}, indent=1))
    for z in zones:
        print(f"zones/{z['plot']}: " + "; ".join(f"setback {k}={v['area_m2']:.4f} ({v['parts']}p)" for k, v in z["setbacks"].items())
              + " | " + "; ".join(f"band {k}={v['area_m2']:.4f}" for k, v in z["bands"].items())
              + " | " + "; ".join(f"h{k}={v['area_m2']:.4f} ({v['parts']}p)" for k, v in z["planes"].items()))
    envs = []
    for scn in json.loads((FIXTURES / "envelope-scenarios.json").read_text())["scenarios"]:
        feat = json.loads((FIXTURES / "valid" / f"{scn['plot']}.json").read_text())
        envs.append(reference_for_envelope(scn, feat))
    (OUT / "envelope-scenarios.json").write_text(json.dumps({"versions": versions(), "quad_segs": QUAD_SEGS, "results": envs}, indent=1))
    for e in envs:
        print(f"envelope/{e['id']}: {len(e['bands'])} bands, top band area {e['bands'][-1]['area_m2']:.4f} m2, volume {e['volume_m3']:.3f} m3")
    inv = json.loads((FIXTURES / "invalid-cases.json").read_text())
    results = [reference_for_invalid(c) for c in inv["cases"]]
    (OUT / "invalid-cases.json").write_text(json.dumps({"versions": versions(), "cases": results}, indent=1))
    for r in results:
        print(f"invalid/{r['id']}: shapely_valid={r.get('is_valid', '-')} {r.get('explain_validity', r.get('shapely', ''))}")


if __name__ == "__main__":
    main()
