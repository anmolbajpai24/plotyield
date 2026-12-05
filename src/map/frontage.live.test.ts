/**
 * Opt-in live check (hits BMA): LIVE_BMA=1 npx vitest run src/map/frontage.live.test.ts
 * Runs frontage detection on the candidate outlines and compares with the hand-checked frontages.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fetchRoadsNear } from './bmaClient';
import type { Candidate } from './candidates';
import { CONTINUITY_SEARCH_M, detectFrontage, MIN_EDGE_M } from './frontage';
import { toLocalGrid } from '../engine/geom';

const live = process.env.LIVE_BMA === '1';
const candidates = (JSON.parse(readFileSync(resolve(__dirname, '../../public/data/candidates.json'), 'utf8')) as { candidates: Candidate[] }).candidates;

describe.skipIf(!live)('frontage detection vs hand-checked candidates (live BMA)', () => {
  it.each(candidates.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    const roads = await fetchRoadsNear(c.ring, CONTINUITY_SEARCH_M);
    const found = detectFrontage(c.ring, roads);
    console.log(
      c.id,
      JSON.stringify(found.map((f) => ({ name: f.name, edges: f.plotEdgeIndices, w: f.width.value, tol: f.width.tolerance.value, basis: f.width.tolerance.basis, cont: f.continuity.value, reach: f.continuity.reachesRoadName, ev: f.continuity.evidence, prov: f.edgeProvenance.note })), null, 1),
    );
    for (const expected of c.roads) {
      const edgeLen = (i: number) => {
        const a = toLocalGrid(c.ring[i]!, c.ring[0]!), b = toLocalGrid(c.ring[(i + 1) % c.ring.length]!, c.ring[0]!);
        return Math.hypot(b[0] - a[0], b[1] - a[1]);
      };
      const want = expected.plotEdgeIndices.filter((e) => edgeLen(e) >= MIN_EDGE_M); // short jogs are skipped by design
      const hit = found.find((f) => want.every((e) => f.plotEdgeIndices.includes(e)));
      if (hit) expect(hit.continuity.value, `${c.id} ${hit.name} continuity`).not.toBeNull();
      expect(hit, `${c.id}: expected frontage on edges ${expected.plotEdgeIndices} (${expected.name})`).toBeTruthy();
    }
  }, 60000);
});
