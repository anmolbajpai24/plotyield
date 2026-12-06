# G2 evidence: candidate A on production

Captured from https://bangkok-y10-condo-feasibility.vercel.app while signed out at 2026-12-06 15:48 UTC,
after loading candidate A with the map's candidate button and waiting for automatic generation. No fixture was used.
The production commit is not exposed by the app; the capture is evidence for the live production site at that time.

- `designs.json`: for concepts C, B, A: status counts, headline metrics, and all 26 rules with status,
  displayLabel, summary, required/actual and every interpretation × input-case row (measured, limit, reason).
  It also records `generation.runs: 1` and `generation.stoppedEarly: false` for the capture.
- `comparison.png`: the design comparison panel.
- `section-concept-{C,B,A}.png`: the section view for each design.

Headlines (C / B): height 60.10 m / 21.00 m; storeys 19 / 6; units 142 / 49; validated stalls 261 vs 259 required /
103 vs 82 required; FAR at the nominal plot 3.74 / 1.17 (limit 8; contracted-bound cases are in `designs.json`).
Zero Fail in all three designs. R15 is now Conditional rather than Unknown; the remaining Unknowns are R18, R19 and R26.
