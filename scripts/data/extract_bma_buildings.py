"""Extract BMA basemap buildings around each candidate for 3D context.

Approved by the user via director t1j (2026-12-06), condition: no personal fields.
Privacy by construction: the query asks ONLY for OBJECTID, BL_NSTOREY, UPDATE_YEAR
(outFields), so owner / address / house number / title-deed fields are never downloaded.
A whitelist check below fails loudly if the server returns anything else.

Source: GI_Platform/BMAGI_Basemap MapServer layer 3 "อาคาร", © สำนักผังเมืองกรุงเทพมหานคร,
surveyed B.E. 2551 (2008). Licence not stated (risk R-1).
Writes public/data/context/buildings_<candidate>.geojson
"""
import json, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LAYER = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Basemap/MapServer/3"
FIELDS = ["OBJECTID", "BL_NSTOREY", "UPDATE_YEAR"]
# BMA fills unknown storeys with sentinels (999, 9998 seen). Bangkok's tallest buildings are under
# 100 storeys, so anything above is treated as "storeys unknown", never as a height.
MAX_PLAUSIBLE_STOREYS = 100
# Display-size trimming (context only, never a rule input): coordinates to 6 decimals (~0.11 m), and
# footprints under MIN_AREA_M2 (sheds, kiosks) dropped. Both are disclosed in the file's source block.
COORD_DP = 6
MIN_AREA_M2 = 12.0


def quantise(geom):
    def q(c):
        return [round(c[0], COORD_DP), round(c[1], COORD_DP)] if isinstance(c[0], (int, float)) else [q(x) for x in c]
    return {"type": geom["type"], "coordinates": q(geom["coordinates"])}


def footprint_m2(geom):
    import math
    ring = geom["coordinates"][0] if geom["type"] == "Polygon" else geom["coordinates"][0][0]
    lat = ring[0][1]
    mx, my = 111320 * math.cos(math.radians(lat)), 110574
    pts = [(x * mx, y * my) for x, y in ring]
    return abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))) / 2
UA = {"User-Agent": "y10-feasibility-research/0.1"}
RADIUS_DEG = 0.0040  # ~430 m half-width box around the candidate


def fetch(env, offset):
    q = urllib.parse.urlencode({
        "geometry": env, "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
        "spatialRel": "esriSpatialRelIntersects", "outFields": ",".join(FIELDS), "returnGeometry": "true",
        "geometryPrecision": 7, "orderByFields": "OBJECTID", "resultOffset": offset, "resultRecordCount": 1000,
        "f": "geojson"})
    with urllib.request.urlopen(urllib.request.Request(f"{LAYER}/query?{q}", headers=UA), timeout=120) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    cands = json.loads((ROOT / "public/data/candidates.json").read_text(encoding="utf-8"))["candidates"]
    out_dir = ROOT / "public/data/context"
    out_dir.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    for c in cands:
        lons, lats = [p[0] for p in c["ring"]], [p[1] for p in c["ring"]]
        cx, cy = (min(lons) + max(lons)) / 2, (min(lats) + max(lats)) / 2
        env = f"{cx-RADIUS_DEG},{cy-RADIUS_DEG},{cx+RADIUS_DEG},{cy+RADIUS_DEG}"
        feats, offset = [], 0
        while True:
            page = fetch(env, offset)
            batch = page.get("features", [])
            feats += batch
            if len(batch) < 1000 and not page.get("exceededTransferLimit"):
                break
            offset += len(batch)
            time.sleep(0.3)
        clean, sentinels, tiny, years = [], 0, 0, set()
        for f in feats:
            props = f.get("properties") or {}
            extra = set(props) - set(FIELDS)
            if extra:
                sys.exit(f"refusing to write: server returned non-whitelisted fields {sorted(extra)}")
            if f.get("geometry") is None:
                continue
            n = props.get("BL_NSTOREY")
            if isinstance(n, (int, float)) and n > MAX_PLAUSIBLE_STOREYS:
                sentinels += 1
                n = None
            if footprint_m2(f["geometry"]) < MIN_AREA_M2:
                tiny += 1
                continue
            years.add(props.get("UPDATE_YEAR"))
            clean.append({"type": "Feature", "geometry": quantise(f["geometry"]),
                          "properties": {"id": props["OBJECTID"], "storeys": n if isinstance(n, (int, float)) and n > 0 else None}})
        fc = {"type": "FeatureCollection",
              "source": {"ref": f"{LAYER} (fields {', '.join(FIELDS)} only)", "credit": "สำนักผังเมืองกรุงเทพมหานคร (surveyed 2008)",
                         "licence": "not stated by BMA (risk R-1)", "capturedAt": now, "envelope": env,
                         "surveyYearBE": sorted(y for y in years if y),
                         "trimmed": f"coordinates rounded to {COORD_DP} decimals; {tiny} footprints under {MIN_AREA_M2:g} m2 dropped",
                         "storeySentinels": f"{sentinels} with BL_NSTOREY > {MAX_PLAUSIBLE_STOREYS} (BMA no-data codes such as 999) set to unknown"},
              "features": clean}
        path = out_dir / f"buildings_{c['id']}.geojson"
        path.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        with_n = sum(1 for f in clean if f["properties"]["storeys"])
        print(c["id"], len(clean), "buildings,", with_n, "with storeys,", sentinels, "sentinels nulled,", round(path.stat().st_size / 1024), "KiB")


if __name__ == "__main__":
    main()
