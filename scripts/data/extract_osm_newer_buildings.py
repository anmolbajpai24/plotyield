"""OSM buildings around a candidate that the BMA 2008 building layer does not contain.

The BMA basemap buildings (layer 3) were surveyed in B.E. 2551 (2008), so towers built since are
missing from the context. This adds OSM footprints (ODbL) that overlap no BMA 2008 footprint.

Context display only, never a rule input.
  overlap   = share of sample points (2 m grid + centroid, local equirectangular metres) inside any
              BMA 2008 footprint; kept when overlap < OVERLAP_MAX. Not a survey-grade comparison:
              OSM traces and the BMA survey differ by metres, so a small building beside a BMA one
              can be dropped, or a rebuilt one on the same footprint can be missed.
  height    = OSM height tag if numeric ("osm-height"), else building:levels x 3.0 m ("osm-levels"),
              else none ("unknown": the app draws a 3 m stub and labels it height unknown).
Tag whitelist only (building, height, building:levels, start_date); no names or addresses.
Buildings whose centroid lies on the candidate plot are left out (the plot is shown as cleared,
see onSite in candidates.json).

Usage: python -I -X utf8 scripts/data/extract_osm_newer_buildings.py A-skv53
Writes public/data/context/osm_buildings_<id>.geojson
"""
import datetime, json, math, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CTX = ROOT / "public/data/context"
UA = {"User-Agent": "y10-feasibility-research/0.1"}
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter",
            "https://overpass.kumi.systems/api/interpreter"]
OVERLAP_MAX = 0.25
STOREY_M = 3.0
GRID_M = 2.0
KEEP_TAGS = ("building", "height", "building:levels", "start_date")


def overpass(q):
    for attempt in range(3):
        for ep in OVERPASS:
            try:
                req = urllib.request.Request(ep, data=urllib.parse.urlencode({"data": q}).encode(), headers=UA)
                with urllib.request.urlopen(req, timeout=180) as r:
                    return json.loads(r.read().decode("utf-8")), ep
            except Exception as ex:
                print("overpass failed", ep, ex, file=sys.stderr)
        time.sleep(10 * (attempt + 1))
    raise SystemExit("overpass unavailable")


def inside(p, ring):
    x, y = p
    c = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def in_poly(p, poly):  # poly = [outer, *holes]
    return inside(p, poly[0]) and not any(inside(p, h) for h in poly[1:])


def bbox(ring):
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    return min(xs), min(ys), max(xs), max(ys)


def parse_height(v):
    if not v:
        return None
    m = re.fullmatch(r"\s*([0-9]+(?:\.[0-9]+)?)\s*(m)?\s*", v)
    return float(m.group(1)) if m else None


def parse_levels(v):
    if not v:
        return None
    m = re.fullmatch(r"\s*([0-9]+)\s*", v)
    return int(m.group(1)) if m else None


def main(cid):
    bma = json.loads((CTX / f"buildings_{cid}.geojson").read_text(encoding="utf-8"))
    cand = [c for c in json.loads((ROOT / "public/data/candidates.json").read_text(encoding="utf-8"))["candidates"] if c["id"] == cid][0]
    w, s, e, n = map(float, bma["source"]["envelope"].split(","))
    o = cand["ring"][0]
    MX, MY = 111320 * math.cos(math.radians(o[1])), 110574
    xy = lambda p: ((p[0] - o[0]) * MX, (p[1] - o[1]) * MY)
    plot = [xy(p) for p in cand["ring"]]

    bpolys = []
    for f in bma["features"]:
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for poly in polys:
            rings = [[xy(p) for p in r] for r in poly]
            bpolys.append((bbox(rings[0]), rings))

    q = (f"[out:json][timeout:120];(way[building]({s},{w},{n},{e});"
         f"relation[building][type=multipolygon]({s},{w},{n},{e}););out tags geom;")
    data, ep = overpass(q)
    feats, stats = [], {"osm": 0, "overlapBma": 0, "onPlot": 0, "kept": 0}
    for el in data["elements"]:
        if el["type"] == "way":
            outers = [[(g["lon"], g["lat"]) for g in el.get("geometry", [])]]
        else:
            outers = [[(g["lon"], g["lat"]) for g in m.get("geometry", [])] for m in el.get("members", []) if m.get("role") == "outer" and m.get("geometry")]
        for ll in outers:
            if len(ll) < 4:
                continue
            stats["osm"] += 1
            ring = [xy(p) for p in ll]
            cx, cy = sum(p[0] for p in ring[:-1]) / (len(ring) - 1), sum(p[1] for p in ring[:-1]) / (len(ring) - 1)
            if inside((cx, cy), plot):
                stats["onPlot"] += 1
                continue
            x0, y0, x1, y1 = bbox(ring)
            pts = [(cx, cy)] if inside((cx, cy), ring) else []
            gx = x0 + GRID_M / 2
            while gx < x1:
                gy = y0 + GRID_M / 2
                while gy < y1:
                    if inside((gx, gy), ring):
                        pts.append((gx, gy))
                    gy += GRID_M
                gx += GRID_M
            if not pts:
                continue
            near = [r for (bx0, by0, bx1, by1), r in bpolys if bx0 <= x1 and bx1 >= x0 and by0 <= y1 and by1 >= y0]
            hit = sum(1 for p in pts if any(in_poly(p, r) for r in near))
            overlap = hit / len(pts)
            if overlap >= OVERLAP_MAX:
                stats["overlapBma"] += 1
                continue
            tags = el.get("tags", {})
            h, lv = parse_height(tags.get("height")), parse_levels(tags.get("building:levels"))
            if h is not None:
                height, src = h, "osm-height"
            elif lv is not None:
                height, src = lv * STOREY_M, "osm-levels"
            else:
                height, src = None, "unknown"
            stats["kept"] += 1
            feats.append({"type": "Feature",
                          "properties": {"osm": f"{el['type']}/{el['id']}", "height_m": height, "heightSource": src,
                                         "levels": lv, "overlapBma2008": round(overlap, 2),
                                         **{k.replace(":", "_"): tags[k] for k in KEEP_TAGS if k in tags and k not in ("height", "building:levels")}},
                          "geometry": {"type": "Polygon", "coordinates": [[[round(p[0], 6), round(p[1], 6)] for p in ll]]}})
    out = {"type": "FeatureCollection",
           "source": {"ref": f"OpenStreetMap via Overpass ({ep}); way/relation[building] in {bma['source']['envelope']}; "
                             f"kept where < {int(OVERLAP_MAX * 100)}% of the footprint overlaps a BMA 2008 building",
                      "credit": "© OpenStreetMap contributors", "licence": "ODbL 1.0",
                      "capturedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                      "heights": f"OSM height tag, else building:levels × {STOREY_M} m, else unknown (drawn as a 3 m stub)",
                      "stats": stats},
           "features": feats}
    (CTX / f"osm_buildings_{cid}.geojson").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(stats)
    by = {}
    for f in feats:
        by[f["properties"]["heightSource"]] = by.get(f["properties"]["heightSource"], 0) + 1
    print("height sources:", by)
    tall = sorted((f for f in feats if f["properties"]["height_m"]), key=lambda f: -f["properties"]["height_m"])[:12]
    for f in tall:
        print(f["properties"]["osm"], f["properties"]["height_m"], f["properties"]["heightSource"], f["properties"].get("start_date", ""))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "A-skv53")
