"""Tolerance basis for OSM-traced candidate outlines: measure how far each road-facing
OSM edge lies from the BMA basemap road-edge line (GI_Platform/BMAGI_Basemap layer 4,
"เส้นขอบถนน"), an independent BMA dataset. Read-only /query. Stdlib only.

Output per candidate: per road-facing edge, distance (m) from each edge vertex and the edge
midpoint to the nearest BMA road-edge polyline, plus that line's UPDATE_YEAR (Buddhist Era).
Writes data/sites/raw/offset_<way>.json
"""
import json, math, sys, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "sites" / "raw"
EDGE = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Basemap/MapServer/4"
UA = {"User-Agent": "y10-feasibility-research/0.1"}
MX, MY = 111320 * math.cos(math.radians(13.75)), 110574


def xy(p, o):
    return ((p[0] - o[0]) * MX, (p[1] - o[1]) * MY)


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = 0 if dx == dy == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def main(ids):
    for wid in ids:
        ev = json.loads((RAW / f"evidence_{wid}.json").read_text(encoding="utf-8"))
        ring = ev["ring"]
        o = ring[0]
        lons, lats = [p[0] for p in ring], [p[1] for p in ring]
        pad = 0.0006
        q = urllib.parse.urlencode({
            "geometry": f"{min(lons)-pad},{min(lats)-pad},{max(lons)+pad},{max(lats)+pad}",
            "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
            "spatialRel": "esriSpatialRelIntersects", "outFields": "OBJECTID,UPDATE_YEAR,RDE_LEDGE,RDE_LTYPE",
            "returnGeometry": "true", "f": "json"})
        req = urllib.request.Request(f"{EDGE}/query?{q}", headers=UA)
        with urllib.request.urlopen(req, timeout=120) as r:
            feats = json.loads(r.read().decode("utf-8")).get("features", [])
        lines = [(f["attributes"], [xy(p, o) for p in path]) for f in feats for path in f["geometry"]["paths"]]
        out = {"osm": ev["osm"], "bma_edge_lines": len(lines), "edges": []}
        for e in ev["scan_edges"]:
            if not e["road"]:
                continue
            a, b = ring[e["i"]], ring[(e["i"] + 1) % len(ring)]
            pts = {"start": xy(a, o), "mid": xy([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], o), "end": xy(b, o)}
            res = {}
            for k, p in pts.items():
                best = (1e9, None)
                for attrs, path in lines:
                    for s, t in zip(path, path[1:]):
                        d = seg_dist(p, s, t)
                        if d < best[0]:
                            best = (d, attrs)
                res[k] = {"dist_m": round(best[0], 2), "bma_line": best[1]}
            out["edges"].append({"edge": e["i"], "len_m": e["len_m"], "road": e["road"]["name"], **res})
        (RAW / f"offset_{wid}.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
        print(wid, out["bma_edge_lines"], [(x["edge"], x["road"], x["start"]["dist_m"], x["mid"]["dist_m"], x["end"]["dist_m"],
                                            x["mid"]["bma_line"] and x["mid"]["bma_line"].get("UPDATE_YEAR")) for x in out["edges"]])


if __name__ == "__main__":
    main(sys.argv[1:])
