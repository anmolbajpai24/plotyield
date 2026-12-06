import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BMA_LAYERS } from './bmaClient';
import { distanceToPlot, fetchOverlays } from './overlays';
import type { LngLatPair } from './plotInput';
import type { Candidate } from './candidates';

// Site A outline (approx) and real BMA attribute shapes.
const ring: LngLatPair[] = [[100.5770, 13.7250], [100.5766, 13.7257], [100.5767, 13.7259], [100.5776, 13.7257], [100.5774, 13.7247]];
const station = { attributes: { OBJECTID: 21, MS_NAME: 'สถานีทองหล่อ', MS_ROUTE: 'สายสีเขียว', UPDATE_YEAR: 2564 }, geometry: { x: 100.57852, y: 13.72424 } };
const airport = (name: string, x: number, y: number) => ({ attributes: { OBJECTID: 1, NAME: name }, geometry: { x, y } });
const bylaw = { BD_CODE: '7.1', BD_SHORTNAME: 'ข้อบัญญัติฯอาคารพาณิชยกรรมประเภทค้าปลีกค้าส่ง พ.ศ. ๒๕๔8', BD_SITE: 'บริเวณที่ 3', BD_DETAIL: 'เล่ม ๑๒๒ ตอนพิเศษ ๓๑ ง', BD_URL1: 'http://www.ratchakitcha.soc.go.th/DATA/PDF/2548/00156929.PDF ', UPDATE_YEAR: 2564 };
const signsBylaw = { BD_CODE: '7.2', BD_SHORTNAME: 'ข้อบัญญัติฯป้าย พ.ศ. ๒๕๔๙', BD_SITE: 'บริเวณที่ 3', BD_DETAIL: 'เล่ม ๑๒๓ ตอนที่ ๓๑ ง', BD_URL1: 'http://www.ratchakitcha.soc.go.th/DATA/PDF/2549/00185224.PDF ', UPDATE_YEAR: 2564 };

function mockBma(byLayer: Record<string, unknown[]>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const key = Object.entries(BMA_LAYERS).find(([, u]) => url.startsWith(u))?.[0] ?? '';
    return new Response(JSON.stringify({ features: byLayer[key] ?? [] }), { status: 200 });
  }));
}
afterEach(() => vi.unstubAllGlobals());

describe('overlays', () => {
  it('distanceToPlot is 0 inside and metric outside', () => {
    expect(distanceToPlot(ring, [100.5771, 13.7253])).toBe(0);
    const d = distanceToPlot(ring, [100.5786, 13.7253]); // ~0.001° east of the east edge
    expect(d).toBeGreaterThan(80);
    expect(d).toBeLessThan(130);
  });

  it('site A shape: bylaws present by code, station distance with tolerance, aviation absent with Gazette evidence', async () => {
    mockBma({ buildingControl: [{ attributes: bylaw }, { attributes: signsBylaw }], railStations: [station], airports: [airport('ท่าอากาศยานสุวรรณภูมิ', 100.7311, 13.6757), airport('ท่าอากาศยานกรุงเทพ(ดอนเมือง)', 100.6018, 13.9151)] });
    const o = await fetchOverlays(ring);
    expect(o.specialControlArea.state).toBe('present');
    expect(o.specialControlArea.value?.name).toMatch(/^BMA-7\.1 /);
    expect(o.specialControlArea.value?.maxHeight).toBeUndefined(); // not encoded as a height limit
    expect(o.specialControlArea.value?.areas?.map((r) => r.id)).toEqual(['BMA-7.1', 'BMA-7.2']); // v3 stable ids
    expect(o.specialControlArea.value?.areas?.[0]?.maxHeight).toBeUndefined();
    expect(o.specialControlArea.value?.areas?.[0]?.restrictsUse).toBe('retail');
    expect(o.specialControlArea.value?.areas?.[1]?.restrictsUse).toBe('signs');
    expect(o.specialControlArea.value?.name).toBe(o.specialControlArea.value?.areas?.map((r) => `${r.id} ${r.name}`).join(' ; '));
    expect(o.specialControlArea.provenance.note).toContain('00156929.PDF');
    // BMA's own Gazette part is quoted as BMA's; the corrected part follows for 7.1 only (rules' cross-check).
    expect(o.specialControlArea.provenance.note).toContain('per BMA layer เล่ม ๑๒๒ ตอนพิเศษ ๓๑ ง');
    expect(o.specialControlArea.provenance.note).toContain('special part 36 ง, not 31 ง');
    expect(o.transitStationDistance.state).toBe('present');
    expect(o.transitStationDistance.value?.value).toBeGreaterThan(50);
    expect(o.transitStationDistance.value?.tolerance.value).toBe(80);
    expect(o.aviationHeightLimit.state).toBe('absent'); // outside both Gazette safety zones
    expect(o.aviationHeightLimit.provenance.note).toMatch(/ดอนเมือง\) \d+\.\d km/);
  });

  it('Gazette airport geometry: sites A and C absent, site B present in Don Mueang Area A at about 152.6 m MSL', async () => {
    const candidates = (JSON.parse(readFileSync(resolve(__dirname, '../../public/data/candidates.json'), 'utf8')) as { candidates: Candidate[] }).candidates;
    mockBma({ buildingControl: [], railStations: [], airports: [] });
    for (const id of ['A-skv53', 'C-ratchawithi']) {
      const c = candidates.find((x) => x.id === id)!;
      const o = await fetchOverlays(c.ring as LngLatPair[]);
      expect(o.aviationHeightLimit.state, id).toBe('absent');
    }
    const b = candidates.find((x) => x.id === 'B-phahon')!;
    const o = await fetchOverlays(b.ring as LngLatPair[]);
    expect(o.aviationHeightLimit.state).toBe('present');
    expect(o.aviationHeightLimit.value?.value_m).toBe(152.6);
    expect(o.aviationHeightLimit.provenance.note).toContain('Don Mueang Area A');
  });

  it('Gazette special areas: Victory Monument at site C and Phahonyothin corridor at site B', async () => {
    const candidates = (JSON.parse(readFileSync(resolve(__dirname, '../../public/data/candidates.json'), 'utf8')) as { candidates: Candidate[] }).candidates;
    mockBma({
      buildingControl: [], railStations: [], airports: [],
      roadsPWD: [{ attributes: { OBJECTID: 741, ROAD_NAME: 'ถนนพหลโยธิน', ROAD_WIDTH: 28, SURFACE_WIDTH: 20 }, geometry: { paths: [[[100.5511, 13.794], [100.5515, 13.8]]] } }],
    });
    const c = candidates.find((x) => x.id === 'C-ratchawithi')!;
    const oc = await fetchOverlays(c.ring as LngLatPair[]);
    expect(oc.specialControlArea.value?.areas?.some((a) => a.id === 'victory-monument-mr-2563')).toBe(true);
    const b = candidates.find((x) => x.id === 'B-phahon')!;
    const ob = await fetchOverlays(b.ring as LngLatPair[]);
    expect(ob.specialControlArea.value?.areas?.some((a) => a.id === 'phahonyothin-mr3-2498-mr4-2503')).toBe(true);
  });

  it('no bylaw hit is "unknown", never "absent"; no station in range is "absent" with the radius', async () => {
    mockBma({ buildingControl: [], railStations: [], airports: [] });
    const o = await fetchOverlays(ring);
    expect(o.specialControlArea.state).toBe('unknown');
    expect(o.specialControlArea.provenance.note).toContain('Not recorded as absent');
    expect(o.transitStationDistance.state).toBe('absent');
    expect(o.transitStationDistance.provenance.note).toContain('3000 m');
  });

  it('a BMA error is thrown, not turned into a result', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Invalid query' } }), { status: 200 })));
    await expect(fetchOverlays(ring)).rejects.toThrow(/Invalid query/);
  });
});
