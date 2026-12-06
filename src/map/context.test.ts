import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = resolve(__dirname, '../../public/data/context');
const read = (f: string) => JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as GeoJSON.FeatureCollection & { source: Record<string, unknown> };

describe('context building data', () => {
  it('BMA storeys are plausible or null (no-data sentinels such as 999 are nulled)', () => {
    for (const f of readdirSync(dir).filter((f) => f.startsWith('buildings_'))) {
      for (const b of read(f).features) {
        const n = b.properties?.storeys as number | null;
        if (n !== null) expect(n, `${f} ${b.properties?.id}`).toBeGreaterThan(0);
        if (n !== null) expect(n, `${f} ${b.properties?.id}`).toBeLessThanOrEqual(100);
      }
    }
  });

  it('OSM newer buildings carry only whitelisted tags and an honest height source', () => {
    const allowed = new Set(['osm', 'height_m', 'heightSource', 'levels', 'overlapBma2008', 'building', 'start_date']);
    for (const f of readdirSync(dir).filter((f) => f.startsWith('osm_buildings_'))) {
      const fc = read(f);
      expect(fc.source.licence).toBe('ODbL 1.0');
      for (const b of fc.features) {
        const p = b.properties!;
        for (const k of Object.keys(p)) expect(allowed.has(k), `${f} ${p.osm} tag ${k}`).toBe(true);
        expect(['osm-height', 'osm-levels', 'unknown']).toContain(p.heightSource);
        if (p.heightSource === 'unknown') expect(p.height_m).toBeNull();
        else expect(p.height_m).toBeGreaterThan(0);
        expect(p.overlapBma2008).toBeLessThan(0.25);
      }
    }
  });
});
