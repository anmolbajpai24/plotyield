# Contract v3 — DRAFT (owner: rules)

Status: **draft for acknowledgement**. `src/contracts/engine.ts` stays v2 (hash on the live file) until all five owners send
"ack v3" on the bytes and the director logs the freeze. Target: frozen before the Mon 14:30 feature freeze.

Like v2, every change is **additive and optional** except the version number. When a new field is absent the engine behaves
as in v2. UI and map only need to bump `contractVersion` to keep compiling.

## Diff

```ts
-export const contractVersion = 2 as const;
+export const contractVersion = 3 as const;
```

### 1. Fire-brigade inlet (R14; MR33 cl. 29/1(1) as added by MR69)

```ts
 fireAccess?: {
   applianceBays: Polygon[];
   ambulanceBay: { ... } | null;
+  /** Position of the external fire-brigade inlet the appliance bay serves (design-declared). */
+  fireBrigadeInlet?: Vec2 | null;
 } | null;
```

The clause says the appliance bay is to be "nearest the externally installed fire-brigade inlet". It gives no distance, so
the engine cannot turn it into a number without inventing a limit. What the field does:
- records the declared inlet and the straight-line bay-to-inlet distance (disclosed beside R14, in the UI and the export);
- R14 stays capped at **Conditional** with the reason "the clause states no distance; design-declared inlet at X m".
- Lifting that cap would need a user-approved interpretation question (for example a maximum bay-to-inlet distance). It is
  NOT part of this change: it would be a `rules.json` interpretation default and needs user approval.

### 2. Several special control areas (R19)

```ts
-specialControlArea: Overlay<{ name: string; maxHeight?: Height }>;
+specialControlArea: Overlay<{ name: string; maxHeight?: Height;
+  /** Each area the plot meets. When present it replaces the " ; " convention in `name`. */
+  areas?: { id: string; name: string; maxHeight?: Height; restrictsUse?: string }[] }>;
```

`name` keeps working for v2 consumers (map writes both). R19 reads `areas` when present, otherwise splits `name` on " ; ".

### 3. Pedestrian entrances (R22)

```ts
 export interface DesignInput {
+  /** Building (pedestrian) entrances. Absent -> R22's 6 m ramp distance is checked to vehicle entrances only (capped). */
+  pedestrianEntrances?: { id: string; centre: Vec2 }[];
 }
```

### 4. Design conditions

```ts
 export interface DesignInput {
+  /** Design-declared conditions shown beside the results: never read by a rule, never change a status.
+   *  Examples: transfer beams at grid columns in ramp lanes, an estimated walking distance. */
+  conditions?: { id: string; text: string; ruleIds?: string[] }[];
 }
```

## Who does what

- rules: field types, evaluators (R14 disclosure, R19 `areas`, R22 pedestrian distance), tests, `rules.json` unchanged.
- map: write `areas` (plus `name`) in `specialControlArea`.
- ui: show `conditions` and the inlet distance; bump `contractVersion`.
- geometry: nothing required; may fill `pedestrianEntrances` if it places lobbies.
- director: log the freeze.

## Not in v3

Mechanical stalls (`LayoutValidation.mechanical`): advised against, no source that lets them count.
