"""Traffic features near site A (contract v2 SiteInput.trafficFeatures) for bylaw cl. 89/91.

Junction curve starts:
  1. BMA basemap kerb lines (layer 4, B.E. 2551 survey): where a side-road kerb meets the
     fronting road's kerb, the meeting point is the corner. BMA drew these corners sharp (no
     curve), so the curve start lies within one kerb radius of it: tolerance = KERB_RADIUS_M.
  2. Junctions the kerb layer does not show (e.g. a kerb drawn continuous across a soi mouth):
     BMA ROAD_BMA centreline junctions of other roads with the fronting roads, within
     SEARCH_M of the plot. Point = centreline junction; tolerance = side-road ROW/2 + KERB_RADIUS_M.
     Points within MERGE_M of a kerb corner of the same junction are dropped (kerb is better).
Bridge-ramp feet: OSM highway ways with bridge=* or layer>=1 near the plot, excluding
  footways/steps and private driveways; none found near A -> empty list with evidence.
Meeting ways (bylaw cl. 5(28): a junction is where ways each >= 6 m wide and >= 200 m long meet):
  every point's provenance note ends with "MEETING WAYS: ..." giving each way's ROW and length.
  Length = all ROAD_BMA records with that ROAD_NAME (whole register, not just near the plot).
  Kerb corners name their side road as the nearest non-fronting ROAD_BMA centreline within
  KERB_ROAD_M; a BMA kerb-type-2 corner is the OSM service lane (no BMA record).
Writes data/sites/raw/traffic_A.json (lng/lat; the app converts to the site frame).
"""
import json, math, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data/sites/raw"
UA = {"User-Agent": "y10-feasibility-research/0.1"}
ROAD = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/ROAD/ROAD_BMA/FeatureServer"
KERB_REF = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Basemap/MapServer/4"
KERB_RADIUS_M = 6.0  # typical urban kerb radius; BMA lines carry none. Disclosed in each note.
SEARCH_M = 120
MERGE_M = 8  # only the same corner; an opposite-side junction (e.g. Soi 36 across Sukhumvit) is kept
FRONTING = ["ถนนสุขุมวิท", "สุขุมวิท 53 (ไปดีมาดี)"]
KERB_ROAD_M = 25
LANE_OSM = "https://api.openstreetmap.org/api/0.6/way/607897971/full.json"


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    ring = [c for c in json.loads((ROOT / "public/data/candidates.json").read_text(encoding="utf-8"))["candidates"] if c["id"] == "A-skv53"][0]["ring"]
    o = ring[0]
    MX, MY = 111320 * math.cos(math.radians(o[1])), 110574
    xy = lambda p: ((p[0] - o[0]) * MX, (p[1] - o[1]) * MY)
    ll = lambda q: [o[0] + q[0] / MX, o[1] + q[1] / MY]
    P = [xy(p) for p in ring]

    def seg_d(p, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = dx * dx + dy * dy
        t = 0 if L == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
        return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy), (a[0] + t * dx, a[1] + t * dy)

    def dist_to_plot(p):
        return min(seg_d(p, P[i], P[(i + 1) % len(P)])[0] for i in range(len(P)))

    # --- 1. kerb corners: a kerb polyline END that lies within 0.5 m of another kerb line
    kerbs = json.loads((RAW / "bma_kerbs_A.json").read_text(encoding="utf-8"))["features"]
    lines = [(f["attributes"]["OBJECTID"], [xy(p) for p in path]) for f in kerbs for path in f["geometry"]["paths"]]
    ltype = {f["attributes"]["OBJECTID"]: f["attributes"].get("RDE_LTYPE") for f in kerbs}
    corners = []
    for oid, L in lines:
        for end in (L[0], L[-1]):
            if dist_to_plot(end) > 40:
                continue
            for oid2, L2 in lines:
                if oid2 == oid:
                    continue
                for k in range(len(L2) - 1):
                    d, _ = seg_d(end, L2[k], L2[k + 1])
                    # meets the other kerb mid-segment (not just end-to-end continuation)
                    if d < 0.5 and min(math.dist(end, L2[0]), math.dist(end, L2[-1])) > 2:
                        corners.append({"oid": oid, "meets": oid2, "xy": end})
    # de-duplicate
    uniq = []
    for c in corners:
        if all(math.dist(c["xy"], u["xy"]) > 1 for u in uniq):
            uniq.append(c)

    # --- 2. centreline junctions from ROAD_BMA
    lons, lats = [p[0] for p in ring], [p[1] for p in ring]
    pad = SEARCH_M / 110574 * 1.6
    env = f"{min(lons)-pad},{min(lats)-pad},{max(lons)+pad},{max(lats)+pad}"
    roads = []
    for layer in (0, 1, 2):
        q = urllib.parse.urlencode({"geometry": env, "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
                                    "spatialRel": "esriSpatialRelIntersects", "outFields": "OBJECTID,ROAD_NAME,ROAD_WIDTH",
                                    "returnGeometry": "true", "f": "json"})
        for f in get(f"{ROAD}/{layer}/query?{q}").get("features", []):
            for path in f["geometry"]["paths"]:
                roads.append({"layer": layer, "oid": f["attributes"]["OBJECTID"], "name": f["attributes"]["ROAD_NAME"],
                              "row": f["attributes"]["ROAD_WIDTH"], "path": [xy(p) for p in path]})
    front = [r for r in roads if r["name"] in FRONTING]

    def geod_len(path_ll):
        t = 0.0
        for a, b in zip(path_ll, path_ll[1:]):
            mx = 111320 * math.cos(math.radians((a[1] + b[1]) / 2))
            t += math.hypot((b[0] - a[0]) * mx, (b[1] - a[1]) * 110574)
        return t

    lengths, rows = {}, {}

    def road_info(name):
        if name not in lengths:
            tot, rws = 0.0, set()
            for layer in (0, 1, 2):
                q = urllib.parse.urlencode({"where": f"ROAD_NAME='{name}'", "outSR": 4326, "outFields": "ROAD_WIDTH",
                                            "returnGeometry": "true", "f": "json"})
                for f in get(f"{ROAD}/{layer}/query?{q}").get("features", []):
                    rws.add(f["attributes"]["ROAD_WIDTH"])
                    tot += sum(geod_len(pth) for pth in f["geometry"]["paths"])
            lengths[name], rows[name] = tot, sorted(x for x in rws if x is not None)
        return lengths[name], rows[name]

    def way_text(name):
        L, R = road_info(name)
        row = "ROW " + ("/".join(f"{x:g}" for x in R) + " m" if R else "not recorded")
        return f"{name}: {row}, register length {L:.0f} m"

    lane = get(LANE_OSM)
    lane_nodes = {e["id"]: (e["lon"], e["lat"]) for e in lane["elements"] if e["type"] == "node"}
    lane_way = [e for e in lane["elements"] if e["type"] == "way"][0]
    lane_len = geod_len([lane_nodes[n] for n in lane_way["nodes"]])
    LANE_TEXT = f"service lane OSM way/607897971: width unknown (no BMA record), OSM length {lane_len:.0f} m"

    def two_nearest(pt):
        """The two nearest distinct named ROAD_BMA ways within KERB_ROAD_M of a kerb corner."""
        best = {}
        for r in roads:
            d = min(seg_d(pt, r["path"][k], r["path"][k + 1])[0] for k in range(len(r["path"]) - 1))
            if d <= KERB_ROAD_M and (r["name"] not in best or d < best[r["name"]]):
                best[r["name"]] = d
        return [n for n, _ in sorted(best.items(), key=lambda t: t[1])[:2]]

    def nearest_front(pt):
        return min(front, key=lambda r: min(seg_d(pt, r["path"][k], r["path"][k + 1])[0] for k in range(len(r["path"]) - 1)))

    def meeting(pt, names, is_lane):
        tail = "(bylaw cl. 5(28): each >= 6 m wide and >= 200 m long)."
        if is_lane:
            return f" MEETING WAYS: {LANE_TEXT}; {way_text(nearest_front(pt)['name'])} {tail}"
        if len(names) < 2:
            return f" MEETING WAYS: not identified (BMA centrelines within {KERB_ROAD_M} m: {', '.join(names) or 'none'}) {tail}"
        return f" MEETING WAYS: {way_text(names[0])}; {way_text(names[1])} {tail}"

    junctions = []
    for r in roads:
        if r["name"] in FRONTING:
            continue
        for fr in front:
            for end in (r["path"][0], r["path"][-1]):
                for k in range(len(fr["path"]) - 1):
                    d, foot = seg_d(end, fr["path"][k], fr["path"][k + 1])
                    if d < 3 and dist_to_plot(foot) <= SEARCH_M:
                        junctions.append({"side": r, "front": fr, "xy": foot})
    jun = []
    for j in junctions:
        if all(math.dist(j["xy"], u["xy"]) > 5 for u in jun):
            jun.append(j)

    feats = []
    for i, c in enumerate(uniq):
        feats.append({"id": f"A-kerb-corner-{c['oid']}", "atLngLat": ll(c["xy"]),
                      "tolerance": {"kind": "absolute", "value": KERB_RADIUS_M, "unit": "m", "basis": "capture-method",
                                    "note": f"BMA 2008 kerb lines meet at a sharp corner (no curve drawn); the curve start lies within one kerb radius (≤ {KERB_RADIUS_M} m assumed, not surveyed) of it"},
                      "provenance": {"source": "bma-gis", "ref": f"{KERB_REF} OBJECTID {c['oid']} meets {c['meets']}",
                                     "licence": "licence not stated by BMA (risk R-1)",
                                     # BMA kerb type 2 here = the OSM service lane (way/607897971) mouth; its public
                                     # status is unknown, so this is not asserted as a public junction (prefix read by rules).
                                     "note": (f"PUBLIC STATUS UNKNOWN: mouth of the service lane (OSM way/607897971, BMA kerb type 2); "
                                              if str(ltype.get(c['oid'])) == "2" else "")
                                             + f"{dist_to_plot(c['xy']):.1f} m from the plot boundary."
                                             + meeting(c["xy"], two_nearest(c["xy"]), str(ltype.get(c['oid'])) == "2")}})
    for j in jun:
        if any(math.dist(j["xy"], c["xy"]) < MERGE_M for c in uniq):
            continue
        tol = (j["side"]["row"] or 10) / 2 + KERB_RADIUS_M
        feats.append({"id": f"A-junction-{j['side']['oid']}", "atLngLat": ll(j["xy"]),
                      "tolerance": {"kind": "absolute", "value": round(tol, 1), "unit": "m", "basis": "capture-method",
                                    "note": f"Centreline junction of {j['side']['name']} (ROW {str(j['side']['row']) + ' m' if j['side']['row'] else 'not recorded; 10 m assumed for this tolerance'}) with {j['front']['name']}; curve start within half the side-road ROW plus one kerb radius ({KERB_RADIUS_M} m assumed)"},
                      "provenance": {"source": "bma-gis", "ref": f"{ROAD} layer {j['side']['layer']} OBJECTID {j['side']['oid']} × {j['front']['oid']}",
                                     "licence": "licence not stated by BMA (risk R-1)", "note": f"{dist_to_plot(j['xy']):.1f} m from the plot boundary." + meeting(j["xy"], [j["side"]["name"], j["front"]["name"]], False)}})
    out = {
        "state": "present",
        "junctionCurveStarts": feats,
        "bridgeRampFeet": [],
        "provenance": {"source": "derived", "ref": "scripts/data/traffic_features.py",
                       "note": (f"Junctions within {SEARCH_M} m of the plot from BMA kerb lines (2008) and ROAD_BMA centrelines. "
                                "Bridge ramps: no public road bridge or flyover in OSM within ~280 m (only BTS skywalk footways/steps "
                                "and private driveway ramps, ways 1150855630, 1390857844, 1390858263, ~350 m away).")},
    }
    (RAW / "traffic_A.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    for f in feats:
        print(f["id"], round(f["tolerance"]["value"], 1), f["provenance"]["note"])


if __name__ == "__main__":
    main()
