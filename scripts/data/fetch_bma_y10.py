"""Fetch Y.10 (ย.๑๐) land-use polygons from the BMA City Planning GIS (read-only /query).

Source: BMA Department of City Planning and Urban Development (สำนักผังเมือง),
 GI_Platform/BMAGI_Planing MapServer layer 1 "แผนผังข้อกำหนดการใช้ประโยชน์ที่ดิน"
 = land-use map annexed to the Ministerial Regulation enforcing the Bangkok
 Comprehensive Plan B.E. 2556 (2013), the plan in force as of 2026-12.
Writes data/sites/raw/bma_lup_y10.geojson (+ a fetched_at sidecar).
"""
import json, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "sites" / "raw"
LAYER = "https://cpudgiapp.bangkok.go.th/arcgis/rest/services/GI_Platform/BMAGI_Planing/MapServer/1"

params = urllib.parse.urlencode({
    "where": "LUP_ZONE='ย.๑๐'", "outFields": "*", "returnGeometry": "true",
    "outSR": 4326, "geometryPrecision": 7, "f": "geojson"})
req = urllib.request.Request(f"{LAYER}/query?{params}", headers={"User-Agent": "y10-feasibility-research/0.1"})
with urllib.request.urlopen(req, timeout=120) as r:
    body = r.read()
OUT.mkdir(parents=True, exist_ok=True)
(OUT / "bma_lup_y10.geojson").write_bytes(body)
n = len(json.loads(body)["features"])
(OUT / "bma_lup_y10.meta.json").write_text(json.dumps({
    "source": LAYER, "where": "LUP_ZONE='ย.๑๐'", "features": n,
    "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}, ensure_ascii=False, indent=1),
    encoding="utf-8")
print(n, "features")
