# Agent ownership and Phase 0 instructions

The five existing Herd agents work concurrently under the project's existing permission safeguards. Do not edit another owner's paths. Coordinate shared dependencies through the director and the contract gate in `CLAUDE.md`.

| Agent | Sole ownership | Phase 0 deliverable |
|---|---|---|
| Director | `CLAUDE.md`, `docs/**` | Maintain roadmap and decision log, collect acknowledgements and evidence, report three scored Y.10 candidate sites for the user's provisional selection. Do not alter legal conclusions; route them to rules. |
| Rules | `src/contracts/**`, `src/engine/rules/**`, `src/engine/designs/**`, `src/engine/index.ts`, `tests/fixtures/golden/**` | Draft contract v1 covering provenance and tolerances, three distinct datums, interpretations, separate area measures, four statuses, plates and basements. Create a `rules.json` skeleton for R1–R26 and interpretation options; update golden fixtures. Check candidate fit with the Shapely reference. |
| Geometry | `src/engine/geom/**`, `tests/fixtures/plots/**`, `reference/shapely/**` | Select and record the pinned polygon library; implement projection, strict validation/rejection, and an initial irregular polygon test compared with Shapely within 0.01 m². Prepare the independent Shapely model and fixtures. The geometry owner also owns the physical stall packer when Phase 2 begins. |
| Map | `src/map/**`, `public/data/**`, `data/sites/**`, `scripts/data/**` | Render Bangkok with MapLibre and OpenFreeMap context; support irregular plot drawing/editing; test BMA zoning service query, CORS, fields, and licence; record three real Y.10 candidate evaluations with source/tolerance and surroundings quality. Confirm and document basement display limitations. |
| UI | `index.html`, `src/main.tsx`, `src/App.tsx`, `src/ui/**`, `src/state/**`, `src/styles/**`, `tests/e2e/**`, `package.json`, config files, `vercel.json` | Scaffold Vite, React, TypeScript, Zustand, Vitest, and Playwright using the contract draft; build and deploy a blank signed-out-accessible app. |

### Phase 2 design generation split (agreed by rules and geometry, Sun 6 Dec ~03:35 IST)

- **Rules**, in `src/engine/designs/**`, owns the concept definitions and their parameters: concept A is a tower on a podium toward Sukhumvit, concept B a slab or two towers. That covers unit mix, floor-to-floor, target GFA and the parking-level clear heights passed to the packer. Rules also emits `fireAccess`, `vehicleEntrances` and `units.mix`, and keeps all legal meaning.
- **Geometry**, in `src/engine/geom/**`, owns the pure massing operations called by rules' generators: inset footprint, stacking plates under the planes and caps, core and fire-route layout. It also owns the parking packer and validator (`src/engine/geom/parking/**`), whose limits are passed in from `rules.json`. Geometry carries no regulatory assumptions.

### External contributor and new paths (Mon 7 Dec 01:15 IST)

- A separate agent (Devin), directed by the user, also contributes through GitHub pull requests from `devin/*` branches, merged into `main` on GitHub. The user approves its changes, including the rules changes in PR #4. Its commits appear under the user's git identity.
- `src/viewer3d/**` (the Three.js "Explore 3D" viewer, added by PR #4) is owned by **ui**. The other new files sit in the existing owners' paths.
- **GitHub `main` is the source of truth.** The shared folder fast-forwards to `origin/main`. Pushing to `main` (or merging a PR into it) triggers a **Vercel production build** through the Git integration, so every push to `main` is effectively a production deploy. It must pass the clean-worktree check first.

### Coordination rules

- Each agent sends its acceptance evidence and blockers to the director, not just “done.”
- Contract v1 is not frozen until each of the five agents explicitly acknowledges the same draft as “ack v1.”
- Geometry returns polygons and measured areas; rules owns legal interpretation and status assignment. Geometry contains no regulatory assumptions.
- Rules owns the engine contract and legal interpretation. Director records decisions but does not change legal conclusions.
- Map calls UI store actions; map never writes application state directly. Rules owns `rules.json`; any interpretation-default change needs user approval.
- Keep source and tolerance visible for approximate boundaries and road widths. Recompute each applicable check with the input contracted and expanded by its stated tolerance.

