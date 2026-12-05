# Contract v2 — DRAFT (owner: rules)

Status: **design approved by director; acks are on the engine.ts bytes** (see the director's process). Revision 2 adds offsetReference (map review).

Status (original): **draft for acknowledgement**. `src/contracts/engine.ts` is still v1 (8c67f3b1…) until all five
owners send "ack v2" and the director logs the freeze. Target: frozen before Phase 2a (Sun 20:00 IST).

All changes are **additive and optional** except the version number. Every new field is
optional (`?`). When it is absent, the engine behaves as in v1: the dependent check reports
Unknown, never Pass. UI and map only have to bump `contractVersion` to keep compiling. Generators
and map fill the new fields when they can.

## Diff

```ts
-export const contractVersion = 1 as const;
+export const contractVersion = 2 as const;
```

### 1. Fire-appliance and ambulance bays (R14; MR33 cl. 29/1 added by MR69)

```ts
 export interface DesignInput {
   ...
+  /**
+   * MR33 cl. 29/1. Absent or null -> the bay part of R14 is Unknown.
+   * applianceBays: open standing areas >= 3 x 10 m, not under any link bridge.
+   * ambulanceBay: >= 2.40 x 7 m, clear height >= 2.85 m, walking distance to the fire lift / exit <= 60 m.
+   */
+  fireAccess?: {
+    applianceBays: Polygon[];
+    ambulanceBay: { polygon: Polygon; clearHeight_m: number; walkToFireLift_m: number | null } | null;
+  } | null;
 }
```

### 2. Vehicle entrances, junctions and bridge ramps (R23; bylaw cl. 89–91, MR7 cl. 8)

```ts
 export interface SiteInput {
   ...
+  /** Road features near the plot. state "unknown" -> R23 distance checks Unknown. */
+  trafficFeatures?: {
+    state: "present" | "absent" | "unknown";
+    /** Start of the curve of a public junction (bylaw cl. 89: entrance >= 20 m away). */
+    junctionCurveStarts: { id: string; at: Vec2; tolerance: Tolerance; provenance: InputProvenance }[];
+    /** Foot of a bridge ramp (bylaw cl. 91: entrance >= 50 m away, not on the ramp). */
+    bridgeRampFeet: { id: string; at: Vec2; tolerance: Tolerance; provenance: InputProvenance }[];
+    provenance: InputProvenance;
+  };
 }
 export interface DesignInput {
   ...
+  /** Vehicle entrances on the plot boundary. Absent -> R23 Unknown. */
+  vehicleEntrances?: { id: string; roadId: string; centre: Vec2; width_m: number; twoWay: boolean }[];
 }
```

### 3. Roads that do not abut the plot (the SKV53 service-lane case; R11)

```ts
 export interface RoadFrontage {
   ...
+  /**
+   * Gap between the plot edge(s) and this road's near boundary line, in metres. Absent = 0
+   * (abutting). Lets a road that lies beyond a strip of other land still be tested as the
+   * "nearest public road" for the height plane (MR55 cl. 44 / bylaw cl. 49) without being
+   * treated as frontage for R3/R9/R13.
+   */
+  offsetFromPlotEdge?: Measured;
+  /** Absent = "near-boundary". "centreline" when width is unknown: near line = offset - w/2, far line = offset + w/2. */
+  offsetReference?: "near-boundary" | "centreline";
 }
```

Rules already tests a road with `publicStatus: "unknown"` both as not public and as public at
its most restrictive plausible position, then caps the result to Conditional. In v1 that position
is "abutting, width 0". v2's `offsetFromPlotEdge` gives back the real gap, at its contracted
bound.

### 4. Envelope height-plane placement (geometry)

```ts
 roadHeightPlanes: {
   roadId: string; ratio: number; datum: "roadCrown"; ruleId: string;
+  /** Road width to use (the bound for this case; 0 for a road of unknown width). */
+  widthUsed_m?: number;
+  /** Lower the plane by this much: the site-grade reading of I-height-plane-datum where the crown is above grade. */
+  lowerBy_m?: number;
+  /** Plane measured from this far line: offsetFromPlotEdge + width. */
+  nearLineOffset_m?: number;
+  /** The road is tested in a case pair (unknown public status). */
+  conditionalOnPublic?: boolean;
 }[];
```

### 5. Unit mix (R20; bylaw cl. 83(3)/84(3), I-parking-unit-count)

```ts
-  units: { count: number | null; minUnitArea_m2: number | null };
+  units: {
+    count: number | null;
+    minUnitArea_m2: number | null;
+    /** Unit sizes; lets "only units >= 60 m2" be counted. Absent -> that reading uses count (stricter). */
+    mix?: { area_m2: number; count: number }[];
+  };
```

## Reasons

| # | Rule | Without it |
|---|------|------------|
| 1 | R14 | Bays cannot be checked, so R14 is Unknown on every high-rise design, including both showcase designs. |
| 2 | R23 | Entrance distances cannot be checked, so R23 is Unknown whenever parking exists. |
| 3 | R11 | A non-abutting lane is tested as if it abutted the plot (over-strict), which costs about 8.8 m of height near SKV53 edge 0. |
| 4 | R11/R26 | Geometry cannot place the site-grade reading's plane or a width-0 lane from v1 fields alone. |
| 5 | R20 | "Units ≥ 60 m²" can only be read as "all units", which is stricter than the law may require. |

## What each owner changes

- **ui**: bump the version. Optional inputs for the entrance and bays if exposed. Display only.
- **map**: bump the version. `offsetFromPlotEdge` for the SKV53 lane (≈ 4.4 m, OSM capture tolerance). `trafficFeatures` from OSM/BMA junctions and flyovers where available, otherwise `state: "unknown"`.
- **geometry**: bump the version. Read `widthUsed_m`, `lowerBy_m` and `nearLineOffset_m` in the height-plane zone. Generators emit `fireAccess`, `vehicleEntrances` and `units.mix`.
- **rules**: evaluators for the new fields, `rules.json` params (bays, entrance distances), and `contractVersion: 2`.
