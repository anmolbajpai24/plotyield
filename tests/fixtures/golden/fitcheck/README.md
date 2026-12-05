# Candidate fit check (gm-rules, Phase 0)

Shapely reference check of the three G0 candidate plots against the rules in
`src/engine/rules/rules.json`. Reads `public/data/candidates.json` (owned by map, read-only).

- Input candidates.json sha256 at last run: `2f1ac394210733b329afd0328e26c76a97ff6965c14dce7bfd1b1d1271b132c0`
- Tools: shapely 2.0.6 (GEOS 3.11.4), pyproj 3.7.0; EPSG:32647; mitre joins, limit 10 (as `reference/shapely/compare.py`)
- Run: `python -I -X utf8 tests/fixtures/golden/fitcheck/fitcheck.py public/data/candidates.json > tests/fixtures/golden/fitcheck/fitcheck_out.json`

Per candidate and plot bound (contracted / nominal / expanded by the candidate tolerance):
plot area, max plan GFA (FAR 8), high-rise 6 m inset (MR33 cl. 4) area / pieces / bounding
rectangle, ground-cover cap at full FAR (open space >= max(4 % of GFA, 30 % of land)), usable
footprint and storeys implied by FAR 8.

This is a capacity screen, not a compliance result: BCA values are "secondary" until checked
against the Royal Gazette, and FAR can pass only up to 8 x the contracted plot area.
