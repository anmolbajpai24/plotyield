/** Opt-in live check (hits BMA): LIVE_BMA=1 npx vitest run src/map/zoneBound.live.test.ts */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Candidate } from './candidates';
import { toPlotUpdate } from './plotInput';
import { checkZoneAtBound } from './zoneBound';

const live = process.env.LIVE_BMA === '1';
const candidates = (JSON.parse(readFileSync(resolve(__dirname, '../../public/data/candidates.json'), 'utf8')) as { candidates: Candidate[] }).candidates;

describe.skipIf(!live)('zone at the expanded bound (live BMA)', () => {
  it.each(candidates.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    const r = toPlotUpdate(c.ring, c.tolerance, c.provenance);
    if (!r.ok) throw new Error('invalid candidate ring');
    const check = await checkZoneAtBound(r.update.plot.outer, r.update.frame, c.tolerance, c.ring);
    console.log(c.id, `tolerance ±${c.tolerance.kind === 'absolute' ? c.tolerance.value : '?'} m`, check.code, check.subzone, 'whole=', check.wholePlotInZone, check.touched.join(','), '|', check.provenance.note?.slice(-260));
    expect(check.code).toBe('Y.10');
  }, 60000);
});
