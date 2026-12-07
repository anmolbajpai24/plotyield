import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { SiteInput } from '../../contracts/engine';
import { defaultSelection, engine, rules } from '../index';
import { generateConcepts } from './generate';
import A from '../../../tests/fixtures/golden/site-A/site.json';
import B from '../../../tests/fixtures/golden/site-B/site.json';
import C from '../../../tests/fixtures/golden/site-C/site.json';

// Captured on main before the parking-failure changes. Hash the full deterministic
// geometry/layout, not just counts: moving a ramp or a stall must be visible.
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
describe('passing sample designs stay unchanged', () => {
  for (const [name, input] of Object.entries({ A, B, C })) {
    it(name, () => {
      const site = input as unknown as SiteInput;
      const result = generateConcepts(site, rules, undefined, 120000);
      expect(result.stoppedEarly).toBe(false);
      expect(result.designs.map((design) => {
        const evaluated = engine.evaluate(site, design, defaultSelection());
        if ('errors' in evaluated) throw new Error(JSON.stringify(evaluated.errors));
        return {
          id: design.id,
          geometry: hash([design.plates, design.basements, design.fireRoute, design.permeableGround]),
          parking: hash(design.parking),
          entrances: design.vehicleEntrances,
          units: design.units,
          top: design.top,
          statuses: evaluated.results.map((r) => [r.ruleId, r.status]),
        };
      })).toMatchSnapshot();
    }, 120000);
  }
});
