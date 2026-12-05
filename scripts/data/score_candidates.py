"""Collect evidence for shortlisted Y.10 candidates. Stdlib only, read-only queries.

For each candidate OSM way:
  1. Zone: re-query BMA land-use layer 1 at every vertex (all vertices must return ย.๑๐).
  2. Roads: BMA ROAD_BMA attributes (ROW width, surface width, start/end) for fronting roads,
     plus every BMA road segment of the same name within 600 m to judge width continuity.
  3. Context: OSM buildings within 250 m; share with height or building:levels tags.
  4. OSM history: version/timestamp/user count of the outline (trace stability).
Writes data/sites/raw/evidence_<way>.json
"""
import json, math, sys, time, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "sites" / "raw"
UA = {"User-Agent": "y10-feasibility-research/0.1"}
LUP = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1"
ROAD = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/FeatureServer"
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter",
            "https://overpass.kumi.systems/api/interpreter"]
OSMAPI = "https://api.openstreetmap.org/api/0.6"


def get(url, data=None, timeout=120):
    req = urllib.request.Request(url, data=data, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def overpass(q):
    for attempt in range(3):
        for ep in OVERPASS:
            try:
                return get(ep, urllib.parse.urlencode({"data": q}).encode(), timeout=180)
            except Exception as ex:
                print("overpass failed", ep, ex, file=sys.stderr)
        time.sleep(10 * (attempt + 1))
    return None


def arc(url, **params):
    params.setdefault("f", "json")
    return get(f"{url}/query?{urllib.parse.urlencode(params)}")


def main(way_ids):
    scan = {c["osm"]: c for c in json.loads((RAW / "candidates_scan.json").read_text(encoding="utf-8"))}
    for wid in way_ids:
        c = scan[f"way/{wid}"]
        ring = c["ring"]
        ev = {"osm": c["osm"], "area_m2_equirect": c["area_m2"], "ring": ring, "scan_edges": c["edges"]}

        # 1. zone at every vertex
        zones = []
        for lon, lat in ring:
            d = arc(LUP, geometry=f"{lon},{lat}", geometryType="esriGeometryPoint", inSR=4326,
                    spatialRel="esriSpatialRelIntersects", outFields="LUP_ZONE,LUP_SUBZON,LUP_FAR,LUP_OSR,LAW_URL,TABLE_URL",
                    returnGeometry="false")
            zones.append([f["attributes"] for f in d.get("features", [])])
            time.sleep(0.2)
        ev["zone_at_vertices"] = zones
        ev["all_vertices_y10"] = all(len(z) == 1 and z[0]["LUP_ZONE"] == "ย.๑๐" for z in zones)

        # 2. roads: same-name segments for continuity
        names = sorted({e["road"]["name"] for e in c["edges"] if e["road"]})
        lons, lats = [p[0] for p in ring], [p[1] for p in ring]
        pad = 0.0055  # ~600 m
        env = f"{min(lons)-pad},{min(lats)-pad},{max(lons)+pad},{max(lats)+pad}"
        ev["roads"] = {}
        for nm in names:
            segs = []
            for layer in (0, 1, 2):
                d = arc(f"{ROAD}/{layer}", where="ROAD_NAME LIKE '" + nm.split(" (")[0].replace("'", "''") + "%'", geometry=env, geometryType="esriGeometryEnvelope",
                        inSR=4326, spatialRel="esriSpatialRelIntersects",
                        outFields="OBJECTID,ROAD_NAME,ROAD_TYPE_1,ROAD_START,ROAD_END,ROAD_LENGTH,ROAD_WIDTH,SURFACE_WIDTH,ROAD_LANE,DISTRICT_NAME,REMARK",
                        returnGeometry="false")
                segs += [{"layer": layer, **f["attributes"]} for f in d.get("features", [])]
            widths = [s["ROAD_WIDTH"] for s in segs if s.get("ROAD_WIDTH")]
            ev["roads"][nm] = {"segments": segs, "min_row_m": min(widths) if widths else None,
                               "max_row_m": max(widths) if widths else None}

        # 3. context buildings within 250 m
        cy, cx = sum(lats) / len(lats), sum(lons) / len(lons)
        b = overpass(f"[out:json][timeout:90];way[building](around:250,{cy},{cx});out tags;")
        if b is None:
            ev["context"] = {"error": "Overpass unavailable at capture time"}
            tags = None
        else:
            tags = [e.get("tags", {}) for e in b["elements"]]
        if tags is not None:
            with_h = sum(1 for t in tags if "height" in t or "building:levels" in t)
            ev["context"] = {"buildings_250m": len(tags), "with_height_or_levels": with_h,
                             "share": round(with_h / len(tags), 2) if tags else None}

        # 4. OSM history of outline
        try:
            hist = get(f"{OSMAPI}/way/{wid}/history.json")["elements"]
            ev["osm_history"] = {"versions": len(hist), "first": hist[0]["timestamp"], "last": hist[-1]["timestamp"],
                                 "editors": len({h.get("uid") for h in hist}), "tags_now": hist[-1].get("tags", {})}
        except Exception as ex:
            ev["osm_history"] = {"error": str(ex)}
        (RAW / f"evidence_{wid}.json").write_text(json.dumps(ev, ensure_ascii=False, indent=1), encoding="utf-8")
        print(wid, ev["all_vertices_y10"], {k: (v["min_row_m"], v["max_row_m"], len(v["segments"])) for k, v in ev["roads"].items()},
              ev["context"], {k: v for k, v in ev["osm_history"].items() if k != "tags_now"})


if __name__ == "__main__":
    main(sys.argv[1:])
