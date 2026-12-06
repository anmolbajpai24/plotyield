# Bangkok Y.10 Condo Feasibility Tool

## Mission and deadline

Build a client-ready feasibility tool for condominium development on Bangkok Y.10 land. The assignment clock started Saturday 5 December 2026 at 17:25 IST (11:55 UTC). The hard deadline is Monday 7 December 2026 at 17:25 IST (11:55 UTC), exactly 48 hours after the start.

The five existing Herd agents are director, rules, geometry, map, and ui. Keep each agent within its assigned paths in `docs/AGENT-OWNERSHIP.md`. The director coordinates and owns project documentation; rules owns regulatory meaning and the engine contract; geometry owns geometry and physical parking layout; map owns map data and site provenance; ui owns the interface and application scaffold.

## Non-negotiable product safeguards

- Every compliance check uses exactly one of Pass, Fail, Conditional, or Unknown. Conditional and Unknown never use pass styling.
- A Pass requires a confirmed rule and compliance across every applicable interpretation and the expanded and contracted boundary cases for each approximate input. Show the input source and tolerance beside the result.
- Keep legal area measures separate, each with its own definition, source, exclusions, and status. Do not reuse a generic floor-area total for different legal tests.
- Reject invalid or self-intersecting geometry with a clear error identifying the problem. Never silently repair or reshape a plot.
- Never grant a parking Pass from gross area or a stall count estimate alone. Require a validated physical layout including stalls, aisles, columns, ramp, core, obstacles, and circulation. At the Monday 12:00 IST cutoff, unvalidated showcase parking is “Unverified: layout not established.”
- Demonstrate two materially distinct designs on the same real, irregular Y.10 showcase site. Both must pass confirmed requirements with basement-under-fire-route set to not allowed; state unresolved conditions plainly.
- A real site must have traceable Y.10 evidence, boundary provenance and tolerance, road-edge and width provenance, and continuity evidence. Never invent provenance or call approximate measurements surveyed.
- Changes to a plot, road, datum, or interpretation recalculate all dependent results immediately without a page reload.
- Keep the rectangular golden case as a test; it is not a substitute for the irregular real showcase site.

## Shared contract gate

Rules owns `src/contracts/engine.ts`. Draft contract v1 during Phase 0. UI, map, geometry, and director each review the same draft and send “ack v1” to the director. Freeze v1 only after all five agents agree. Record the freeze and any later version change in `docs/DECISIONS.md`. For a later contract version, rules sends the diff and reason to all four other owners, increments `contractVersion`, director logs the decision, and each owner acknowledges before relying on it. Any change to a `rules.json` interpretation default requires user approval.

## Git and deploy hygiene

All agents share one working tree. Keep it compiling: run `tsc -b` before every hand-off, park unfinished tests as `it.todo`/`it.skip`, and never assert wall-clock timing in the shared suite. Commit only your own paths. Before pushing, check that a clean `git worktree` of the commit passes `tsc -b` and `vitest`; never commit code that depends on another owner's uncommitted files. In a check worktree, run `npm ci` inside it; never junction or symlink the shared `node_modules` into a worktree, because `git worktree remove` deletes through the link. **Nobody commits to or pushes `main` (user decision, Mon 7 Dec 02:10 IST).** Every change goes on its own branch (`claude/<topic>`), checked in a clean worktree, pushed as that branch only, and opened as a pull request; the user merges. GitHub `main` is the source of truth; another user-directed agent (Devin) works the same way through `devin/*` PRs. Owners commit on a topic branch in their own worktree (never on `main` in the shared folder); the director verifies, pushes the branch and opens the PR. Pushing a branch does not deploy anything: production changes only when ui runs `deploy.mjs` from a clean worktree of `origin/main` after a merge. Before branching, fetch; the shared folder is fast-forwarded to `origin/main` by the director after merges. A contract commit is never pushed before its freeze is logged. Run production e2e from a worktree of the deployed commit, not from the shared tree. In the shared tree, never run `git pull --rebase`, `git stash` or `git checkout` of other owners' files. Production deploys (ui) are made only from a clean worktree of pushed HEAD, after tsc, vitest and e2e pass there; never from the shared working folder. Copy `.vercel/` into the deploy worktree so the CLI targets the existing project. After any `vercel rollback`, new deploys are not auto-assigned to the production domain: `vercel promote` the clean deploy, confirm with `vercel inspect`, then run e2e against production while signed out.

## Schedule (IST)

The schedule is anchored to the confirmed clock start, not the stale 18:00 assumption. Setup runs Sunday 1:45–2:30; Phase 0 runs Sunday 2:30–8:30; G0 is Sunday 8:30–11:00. Phase 1 runs Sunday 11:00–20:00, with G1 at 20:00. Phase 2a runs Sunday 20:00–Monday 2:00; sleep is Monday 2:00–7:30 while long-running work continues. Phase 2b and Phase 3 run Monday 7:30–12:00; G2 and the showcase acceptance check are Monday 12:00. Parking must meet its physical validation cutoff by Monday 12:00. Phase 4 polish and deployment run Monday 12:00–14:30. Feature freeze is Monday 14:30. Submission preparation and final verification run 14:30–16:45. The submission-ready buffer is 16:45–17:25; no feature work is scheduled in this final 40 minutes.

If work falls behind, cut in this order: per-rule removal animation; expose fewer interpretation switches in the UI while preserving them in rules data; showcase-site parking packer (report Unverified); Web Worker. Never cut valid geometry, honest statuses, two distinct passing designs, real site context, live updates, or deployment.

## Phase 0 launch and gate

Phase 0 starts only after setup files and ownership are established. Each owner reports evidence against the Phase 0 acceptance criteria in `docs/ROADMAP.md`. G0 requires all five “ack v1” replies, a passing initial irregular geometry comparison against Shapely within 0.01 m², an app that builds and deploys, a Bangkok map with editable irregular polygon, a tested BMA zoning source with recorded query/CORS/fields/licence findings, and three scored real Y.10 candidate sites. The user selects a provisional candidate at G0; final site confirmation waits until Phase 2 has two acceptable designs.

