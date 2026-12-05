"""Find candidate test plots inside Bangkok Y.10 (ย.๑๐) zones.

Stdlib only. Reads:  data/sites/raw/bma_lup_y10.geojson  (fetched by fetch_bma_y10.py)
Queries: OpenStreetMap Overpass (ODbL) for vacant / parking / construction polygons,
         BMA ROAD_BMA FeatureServer (read-only /query) for road right-of-way widths.
Writes:  data/sites/raw/candidates_scan.json

A candidate here is an OSM-traced outline, NOT a cadastral title-deed parcel.
"""
import json, math, sys, time, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "sites" / "raw"
OVERPASS = "https://overpass-api.de/api/interpreter"
ROAD = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/FeatureServer"
UA = {"User-Agent": "y10-feasibility-research/0.1"}
LAT0 = 13.74
MX = 111320 * math.cos(math.radians(LAT0))  # metres per degree lon
MY = 110574                                  # metres per degree lat


def get(url, data=None, timeout=120):
    req = urllib.request.Request(url, data=data, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def xy(p):
    return ((p[0] - 100.55) * MX, (p[1] - LAT0) * MY)


def area(ring):
    pts = [xy(p) for p in ring]
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(pts, pts[1:] + pts[:1]))) / 2


def inside(pt, ring):
    x, y = pt
    c = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def seg_dist(p, a, b):
    (px, py), (ax, ay), (bx, by) = xy(p), xy(a), xy(b)
    dx, dy = bx - ax, by - ay
    t = 0 if dx == dy == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def bearing(a, b):
    (ax, ay), (bx, by) = xy(a), xy(b)
    return math.degrees(math.atan2(by - ay, bx - ax)) % 180


def main():
    zones = json.loads((RAW / "bma_lup_y10.geojson").read_text(encoding="utf-8"))["features"]
    zrings = [(z["properties"]["LUP_SUBZON"], z["geometry"]["coordinates"][0]) for z in zones]
    allpts = [p for _, r in zrings for p in r]
    s, w = min(p[1] for p in allpts), min(p[0] for p in allpts)
    n, e = max(p[1] for p in allpts), max(p[0] for p in allpts)
    q = f"""[out:json][timeout:120];
(way["landuse"~"^(construction|brownfield|greenfield|vacant)$"]({s},{w},{n},{e});
 way["amenity"="parking"]["parking"!~"multi-storey|underground"]({s},{w},{n},{e}););
out tags geom;"""
    osm = None
    for ep in (OVERPASS, "https://overpass.kumi.systems/api/interpreter",
               "https://overpass.private.coffee/api/interpreter"):
        try:
            osm = get(ep, urllib.parse.urlencode({"data": q}).encode(), timeout=180)
            print("overpass:", ep, file=sys.stderr)
            break
        except Exception as ex:
            print("overpass failed:", ep, ex, file=sys.stderr)
    if osm is None:
        sys.exit("all Overpass endpoints failed")
    (RAW / "osm_candidates_raw.json").write_text(json.dumps(osm), encoding="utf-8")
    out = []
    for el in osm["elements"]:
        ring = [[g["lon"], g["lat"]] for g in el.get("geometry", [])]
        if len(ring) < 4 or ring[0] != ring[-1]:
            continue
        ring = ring[:-1]
        a = area(ring)
        if not 1500 <= a <= 20000:
            continue
        zone = next((zid for zid, zr in zrings if all(inside(p, zr) for p in ring)), None)
        if not zone:
            continue
        out.append({"osm": f"way/{el['id']}", "tags": el.get("tags", {}), "area_m2": round(a),
                    "vertices": len(ring), "subzone": zone, "ring": ring})
    print(f"{len(out)} OSM polygons fully inside Y.10", file=sys.stderr)

    for c in out:
        lons, lats = [p[0] for p in c["ring"]], [p[1] for p in c["ring"]]
        pad = 0.0004
        env = f"{min(lons)-pad},{min(lats)-pad},{max(lons)+pad},{max(lats)+pad}"
        roads = []
        for layer in (0, 1, 2):
            params = urllib.parse.urlencode({
                "geometry": env, "geometryType": "esriGeometryEnvelope", "inSR": 4326,
                "spatialRel": "esriSpatialRelIntersects", "outSR": 4326,
                "outFields": "ROAD_NAME,ROAD_WIDTH,SURFACE_WIDTH,ROAD_TYPE_1,DISTRICT_NAME",
                "returnGeometry": "true", "f": "json"})
            try:
                d = get(f"{ROAD}/{layer}/query?{params}")
            except Exception as ex:  # record, don't hide
                c.setdefault("errors", []).append(f"road layer {layer}: {ex}")
                continue
            for f in d.get("features", []):
                for path in f["geometry"].get("paths", []):
                    roads.append({"layer": layer, **f["attributes"], "path": path})
            time.sleep(0.3)
        ring = c["ring"]
        edges = []
        for i, (a, b) in enumerate(zip(ring, ring[1:] + ring[:1])):
            length = math.dist(xy(a), xy(b))
            mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
            best = None
            for r in roads:
                for p, q2 in zip(r["path"], r["path"][1:]):
                    d = seg_dist(mid, p, q2)
                    ang = abs(bearing(a, b) - bearing(p, q2))
                    ang = min(ang, 180 - ang)
                    # centreline offset: up to half the ROW + 8 m of slack for trace error
                    lim = (r.get("ROAD_WIDTH") or 10) / 2 + 8
                    if d <= lim and ang <= 20 and (best is None or d < best["dist_m"]):
                        best = {"dist_m": round(d, 1), "angle_deg": round(ang, 1), "layer": r["layer"],
                                "name": r.get("ROAD_NAME"), "row_m": r.get("ROAD_WIDTH"),
                                "surface_m": r.get("SURFACE_WIDTH")}
            edges.append({"i": i, "len_m": round(length, 1), "road": best})
        c["edges"] = edges
        widest = max((e["road"]["row_m"] or 0 for e in edges if e["road"]), default=0)
        c["max_frontage_row_m"] = widest
        c["frontage_on_widest_m"] = round(sum(e["len_m"] for e in edges
                                              if e["road"] and (e["road"]["row_m"] or 0) == widest), 1)
        print(c["osm"], c["subzone"], c["area_m2"], widest, c["frontage_on_widest_m"], file=sys.stderr)
    (RAW / "candidates_scan.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
