/**
 * Dump every parking level of the generated concepts on a site, in check_layouts.py's format.
 * Read-only: calls the public engine and writes one JSON file.
 *
 *   npx vite-node reference/shapely/parking/dump_concepts.ts tests/fixtures/golden/site-A/site.json out.json
 *   python -I reference/shapely/parking/check_layouts.py out.json out_dir
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { generateConcepts } from '../../../src/engine/designs/generate';
import { rules, type SiteInput } from '../../../src/engine';

const [sitePath, outPath] = process.argv.slice(2);
if (!sitePath || !outPath) throw new Error('usage: dump_concepts.ts site.json out.json');
const site = JSON.parse(readFileSync(sitePath, 'utf8')) as SiteInput;
const out = generateConcepts(site, rules);
const rows: unknown[] = [];
for (const d of out.designs) {
  const p = d.parking;
  if (!p) { console.log(`${d.id}: no parking layout`); continue; }
  const levels = new Map<string, unknown>([...d.plates.map((x) => [x.id, x.polygon.outer] as const), ...d.basements.map((x) => [x.id, x.polygon.outer] as const)]);
  const refs = [...new Set(p.stalls.map((s) => s.levelRef))];
  for (const ref of refs) {
    rows.push({
      name: `${d.id}-${ref}`, level: levels.get(ref),
      r: { layout: {
        stalls: p.stalls.filter((x) => x.levelRef === ref), aisles: p.aisles.filter((x) => x.levelRef === ref),
        obstacles: p.obstacles.filter((x) => x.levelRef === ref), ramps: p.ramps.filter((x) => x.fromLevelRef === ref || x.toLevelRef === ref),
      } },
    });
  }
  const v = p.validation;
  console.log(`${d.id}: ${p.stalls.length} stalls on ${refs.length} levels; validator ${v ? `${v.validator}@${v.validatorVersion}, ${v.issues.length} issues, limits ${v.limitsRef}` : 'none'}`);
}
writeFileSync(outPath, JSON.stringify(rows));
