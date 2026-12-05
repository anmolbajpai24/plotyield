# Execution roadmap

All times are India Standard Time. Clock start: Saturday 5 December 2026, 17:25. Hard deadline: Monday 7 December 2026, 17:25.

| Time | Gate or phase | Required outcome |
|---|---|---|
| Sun 01:45–02:30 | Setup | Setup files, owner paths, five-agent launch prompts and Phase 0 assignments ready. |
| Sun 02:30–08:30 | Phase 0 | Contract v1 draft; map and data source checks; three candidate sites; initial geometry reference; blank deployed app. |
| Sun 08:30–11:00 | G0 | Acceptance evidence reviewed; all five acknowledge contract v1; contract frozen; user selects provisional site. |
| Sun 11:00–20:00 | Phase 1 | Geometry zones, setbacks, fire ring, height-plane slicing and area ledger; rules calculations/status checker and rectangle cases; map layers; UI inputs and live checklist. |
| Sun 20:00 | G1 | Golden rectangle matches in app; a user-drawn plot produces a valid envelope and live recalculation. |
| Sun 20:00–Mon 02:00 | Phase 2a | Two generators run on arbitrary plots; showcase run begins; geometry completes validator and advances to physical parking packer. |
| Mon 02:00–07:30 | Rest window | Long-running work may continue; review at wake. |
| Mon 07:30–12:00 | Phase 2b and 3 | Integrate packer, adversarial tests, performance and visual checks. |
| Mon 12:00 | Parking cutoff and G2 | Unvalidated physical parking is Unverified. Confirm two materially distinct designs on the real irregular site, with all confirmed checks passing and remaining Conditional items disclosed. |
| Mon 12:00–14:30 | Phase 4 | Polish, deploy, verify links while signed out. |
| Mon 14:30 | Feature freeze | No new features after this point. |
| Mon 14:30–16:45 | Submission | Prepare submission and run final verification. |
| Mon 16:45–17:25 | Final buffer | Resolve submission blockers and submit before 17:25. |

## G0 acceptance checklist

- UI: application builds and a deployed blank page opens while signed out.
- Map: Bangkok context renders, an irregular plot can be drawn and edited, and the BMA zoning source test records query, CORS, returned fields, and licence.
- Site research: three real Y.10 candidates are scored for authoritative zoning evidence, boundary source/accuracy, road-facing edges and road-width evidence, road continuity, surrounding-data quality, and quick fit.
- Geometry: initial irregular plot validates and agrees with Shapely within 0.01 m²; invalid geometry is rejected without shape-changing repair.
- Rules: contract v1 draft and R1–R26 skeleton identify inputs, provenance, tolerance, three datums, interpretations, independent area measures, statuses, plates and basements.
- All five agents acknowledge the same contract draft. Director logs the freeze and gives the site scorecard to the user for provisional selection.

