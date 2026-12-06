# Contract v4 — DRAFT (owner: rules; geometry co-author)

Status: **draft for acknowledgement**. `src/contracts/engine.ts` stays v3 (`8d0feb34…`) until all five owners send
"ack v4 <sha256 of the committed engine.ts>" and the director logs the freeze. Same process as v2 and v3.

Why: with the old plot bounds (every edge line moved by the tolerance, vertex count kept) a short edge between two
corners made the whole contracted plot "collapse", so every result at that bound was Unknown (candidates B and C).
The user approved the fix: bounds as true erosion and dilation.

## Legal meaning (rules owner's confirmation)

An approximate boundary of tolerance d means: the true boundary lies somewhere within d of the drawn boundary.
- The **smallest** plot consistent with that is contained in, and for rule purposes bounded by, the points at least d inside
  the drawn plot (erosion by a disk of radius d).
- The **largest** is bounded by the points within d of the drawn plot (dilation).
These are bounds, not claims that the true plot has exactly that shape. Every rule is evaluated at both, so a Pass holds
for any plot between them. Nothing in the bylaw, MR33, MR55 or the plan argues otherwise: they measure from "the land
boundary" and say nothing about how an uncertain boundary is bounded. Setbacks, containment and open space take the
worst of the two bounds exactly as before. A short edge now simply has no counterpart at the contracted bound.

## Diff

```ts
-export const contractVersion = 3 as const;
+export const contractVersion = 4 as const;
```

### 1. Plot-bounds documentation (comment only)

Replace the paragraph at "Plot bounds: … keeps the vertex count … offset-collapsed" with:

> Plot bounds. The contracted bound is the set of points at least d inside the plot (erosion by a disk of radius d); the
> expanded bound is the set of points within d of it (dilation, round joins). The user's ring is never changed. The
> contracted bound may be several pieces; its area is their sum. A drawn edge shorter than the shrink simply has no
> counterpart at that bound. `RoadFrontage.plotEdgeIndices` are traced to each bound: a road whose edges have no
> counterpart at a bound makes the road-edge checks of that road Unknown at that bound, with the reason. The
> contracted bound being empty (or under 1 m²) is "offset-collapsed" and every case at that bound is Unknown.

`GeometryErrorKind` keeps its key `"offset-collapsed"`; only its comment changes ("contracted plot is empty at its tolerance bound").

### 2. Bound trace, disclosed with each evaluation (new, optional)

```ts
+/** How one plot bound relates to the drawn plot (disclosed so the UI and the export can show it). */
+export interface PlotBoundTrace {
+  bound: "contracted" | "expanded";
+  distance_m: number;
+  /** Pieces the bound is made of; 0 when the contracted bound is empty. */
+  pieces: number;
+  area_m2: number | null;
+  /** Per drawn plot edge (index = edge): boundary parts that come from it at this bound, and their total length. 0 parts = the edge is gone. */
+  edges: { edge: number; parts: number; length_m: number }[];
+  /** Set when the bound is empty or cannot be built. */
+  reason?: string;
+}
+
 export interface DesignEvaluation {
   ...
+  /** v4. Absent when the plot tolerance is zero or not an absolute distance. */
+  plotBounds?: { contracted: PlotBoundTrace; expanded: PlotBoundTrace };
 }
```

## Behaviour (rules)

- `plotAt` returns the pieces, the area (sum) and the edge map. Rules that measure the plot (OSR, FAR, open space, permeable
  area) use the area. Rules that measure to the plot boundary (setbacks, containment, frontage, height planes, entrances)
  use the ring of the bound and the traced road edges.
- v4.0 limit, stated: when the contracted bound has more than one piece, area rules use the sum, and rules that need the
  boundary geometry are Unknown at that bound with the reason (never evaluated on one piece alone).
- Zone containment uses the expanded plot.
- Unchanged for every plot whose tolerance bound already worked: the same rings at k = 0; contracted and expanded rings
  now come from erosion and dilation, so areas change slightly (rounded corners on the expanded bound).

## Who does what

- geometry: `plotBounds` (new, src/engine/geom/offset.ts) and the edge map; the arc tolerance (see below).
- rules: engine.ts, plotAt, evaluators, `plotBounds` trace in evaluate, tests on candidates B and C.
- map/ui: show the trace (which edges are gone at which bound) next to the plot tolerance; nothing else.

## Arc tolerance

Round joins need a chord tolerance. A 0.5 mm tolerance would produce about 170 vertices per half-turn at d = 3 m, so a
2000-corner plot becomes hundreds of thousands of vertices. Proposal: 1 cm, and make it conservative: contracted bound
eroded by d + 1 cm, expanded dilated by d + 1 cm, so the chords never fall short of the true circle. Disclosed as
"bound accuracy 1 cm" in the trace's reason text when relevant. geometry to confirm.
