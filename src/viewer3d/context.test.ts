import siteJson from '../../tests/fixtures/golden/site-A/site.json';
import type { SiteInput } from '../contracts/engine';
import { fromUtm } from '../engine/geom';
import { DEFAULT_ROAD_WIDTH_M, STOREY_M, UNKNOWN_HEIGHT_M, buildingsFromGeoJSON, classifyOnPlot, roadsFromGeoJSON, toLocal } from './context';
import { centroid, type XY } from './sceneModel';

const site = siteJson as unknown as SiteInput;
const frame = site.frame;
const plot = site.plot.outer as XY[];
const centre = centroid(plot);
const ll = (p: XY) => [...fromUtm([frame.originUtm[0] + p[0], frame.originUtm[1] + p[1]])] as [number, number];
const square = (cx: number, cy: number, s = 10) => [[cx, cy], [cx + s, cy], [cx + s, cy + s], [cx, cy + s], [cx, cy]].map((p) => ll(p as XY));

describe('viewer context', () => {
  it('round-trips lng/lat into the contract frame within a centimetre', () => {
    for (const p of plot) {
      const q = toLocal(frame, ll(p));
      expect(Math.hypot(q[0] - p[0], q[1] - p[1])).toBeLessThan(0.01);
    }
  });

  it('turns BMA storeys into estimated heights and treats no-data codes as unknown', () => {
    const fc = {
      features: [
        { geometry: { type: 'Polygon', coordinates: [square(centre[0] + 150, centre[1])] }, properties: { storeys: 8 } },
        { geometry: { type: 'Polygon', coordinates: [square(centre[0] - 150, centre[1])] }, properties: { BL_NSTOREY: 999 } },
        { geometry: { type: 'Polygon', coordinates: [square(centre[0] - 5, centre[1] - 5)] }, properties: { storeys: 2 } },
        { geometry: { type: 'Polygon', coordinates: [square(centre[0] + 2000, centre[1])] }, properties: { storeys: 3 } },
      ],
    };
    const b = buildingsFromGeoJSON(fc, frame, plot, 'bma-2008', centre);
    expect(b).toHaveLength(3);
    expect(b[0]!.height_m).toBe(8 * STOREY_M);
    expect(b[0]!.estimated).toBe(true);
    expect(b[1]!.height_m).toBe(UNKNOWN_HEIGHT_M);
    expect(b.map((x) => x.heightBasis)).toEqual(['storeys-times-three', 'placeholder', 'storeys-times-three']);
    expect(b.map((x) => x.onPlot)).toEqual([false, false, true]);
  });

  it('re-marks on-plot buildings when the boundary moves, and keeps the array when nothing changes', () => {
    const fc = { features: [{ geometry: { type: 'Polygon', coordinates: [square(centre[0] - 5, centre[1] - 5)] }, properties: { storeys: 2 } }] };
    const b = buildingsFromGeoJSON(fc, frame, plot, 'bma-2008', centre);
    expect(b[0]!.onPlot).toBe(true);
    expect(classifyOnPlot(b, plot)).toBe(b);
    const away = plot.map(([x, y]) => [x + 500, y] as XY);
    expect(classifyOnPlot(b, away)[0]!.onPlot).toBe(false);
  });

  it('uses OSM heights as given and keeps roads near the site at their recorded width', () => {
    const osm = buildingsFromGeoJSON({ features: [{ geometry: { type: 'Polygon', coordinates: [square(centre[0] + 100, centre[1])] }, properties: { height_m: 120 } }] }, frame, plot, 'osm', centre);
    expect(osm[0]).toMatchObject({ height_m: 120, estimated: false, heightBasis: 'recorded-height' });
    const line = [ll([centre[0] - 100, centre[1] + 80]), ll([centre[0] + 100, centre[1] + 80]), ll([centre[0] + 3000, centre[1] + 80])];
    const roads = roadsFromGeoJSON({ features: [
      { geometry: { type: 'LineString', coordinates: line }, properties: { ROAD_WIDTH: 30, ROAD_NAME: 'Sukhumvit' } },
      { geometry: { type: 'MultiLineString', coordinates: [line.slice(0, 2)] }, properties: { ROAD_WIDTH: null } },
    ] }, frame, centre);
    expect(roads).toHaveLength(2);
    expect(roads[0]).toMatchObject({ width_m: 30, widthKnown: true, name: 'Sukhumvit' });
    expect(roads[0]!.line).toHaveLength(3);
    expect(roads[1]).toMatchObject({ width_m: DEFAULT_ROAD_WIDTH_M, widthKnown: false });
  });
  it('retains the shipped OSM heightSource distinction between storey estimates and height tags', () => {
    const geometry = { type: 'Polygon', coordinates: [square(centre[0] + 100, centre[1])] };
    const b = buildingsFromGeoJSON({ features: [
      { geometry, properties: { height_m: 18, heightSource: 'osm-levels', levels: 6 } },
      { geometry, properties: { height_m: 18, heightSource: 'osm-height' } },
      { geometry, properties: { height_m: null, heightSource: 'unknown' } },
    ] }, frame, plot, 'osm', centre);
    expect(b.map((x) => [x.heightBasis, x.estimated])).toEqual([
      ['storeys-times-three', true], ['recorded-height', false], ['placeholder', true],
    ]);
  });
});
