import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fromUtm } from '../../src/engine/geom/projection';

test('five-point plot yields designs or an honest parking failure without console errors', async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // Deterministic GIS fixture, NOT live evidence for the reported Soi 53 parcel.
  const zone = { LUP_ZONE: 'ย.๑๐', LUP_SUBZON: 'synthetic Y.10 test', LUP_FAR: 8, LUP_OSR: 4 };
  await page.route('**/arcgis/rest/services/**/query?**', async (route) => {
    const u = new URL(route.request().url());
    const landUse = u.pathname.endsWith('/MapServer/1/query');
    const body = landUse && u.searchParams.get('f') === 'geojson'
      ? { type: 'FeatureCollection', features: [] }
      : { features: landUse ? [{ attributes: zone }] : [] };
    // No public-road evidence is deliberate: never fabricate a street root.
    await route.fulfill({ json: body });
  });
  await page.goto('/');
  await expect(page.getByTestId('map-draw')).toBeEnabled({ timeout: 30000 });
  // The default sample must not supply its own site; Clear removes its plot.
  await page.getByTestId('map-clear').click();
  await expect(page.getByTestId('generation')).toHaveAttribute('data-status', 'idle');
  await expect(page.getByTestId('designs-empty')).toBeAttached();
  const sample = JSON.parse(readFileSync(new URL('../fixtures/golden/site-A/site.json', import.meta.url), 'utf8'));
  const [ox, oy] = sample.frame.originUtm as [number, number];
  const points = [[0, 0], [35, 0], [44, 23], [28, 42], [0, 35]].map(([x, y]) => [...fromUtm([ox + x!, oy + y!])]);
  await page.getByTestId('map-draw').click();
  // Let the workspace layout settle before fitting; fitting a not-yet-sized canvas leaves the plot too small on screen.
  await page.waitForTimeout(1500);
  // Fit the whole pentagon away from the bottom-left status overlay and large enough that a new corner is outside
  // TerraDraw's 40 px click-to-close tolerance.
  const lons = points.map((p) => p[0]!);
  const lats = points.map((p) => p[1]!);
  await page.evaluate((bounds) => {
    const map = (window as unknown as { __gmMap: { cameraForBounds(b: unknown, o: object): object; jumpTo(o: object): void } }).__gmMap;
    const camera = map.cameraForBounds(bounds, { padding: { top: 20, right: 20, bottom: 150, left: 150 }, maxZoom: 17.5 });
    map.jumpTo({ ...camera, pitch: 0, bearing: 0 });
  }, [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]]);
  const pixels = await page.evaluate((ps) => {
    const map = (window as unknown as { __gmMap: { project(p: number[]): { x: number; y: number } } }).__gmMap;
    return ps.map((p) => map.project(p));
  }, points);
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  for (const [index, p] of pixels.entries()) {
    await page.mouse.click(box.x + p.x, box.y + p.y);
    await expect.poll(() => page.evaluate(() => {
      const source = (window as any).__gmMap.getSource('td-polygon');
      return source?._data?.features?.[0]?.properties?.committedCoordinateCount ?? 0;
    })).toBe(index + 1);
  }
  // Existing finish gesture; adding a Close plot control is outside Item 2.
  await page.mouse.click(box.x + pixels[0]!.x, box.y + pixels[0]!.y);
  await expect(page.getByTestId('disclosure-plot')).toContainText('5 vertices');
  await expect(page.getByTestId('generation')).toHaveAttribute('data-status', 'idle', { timeout: 45000 });
  await expect(page.locator('[data-testid^="concept-switch-"]').first()).toBeVisible({ timeout: 45000 });
  const stalls = await page.evaluate(() => {
    const st = (window as unknown as { __feasibility: { getState: () => { result: { designs: { metrics: { id: string; value: string }[] }[] } } } }).__feasibility.getState();
    return st.result.designs.map((d) => d.metrics.find((m) => m.id === 'stalls')?.value ?? null);
  });
  expect(stalls).toEqual(['0 required, none provided', '0 required, none provided']);
  expect(errors).toEqual([]);
});
