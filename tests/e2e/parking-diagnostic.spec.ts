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
  // Fit the whole pentagon inside the canvas, padded away from overlays.
  const lons = points.map((p) => p[0]!);
  const lats = points.map((p) => p[1]!);
  await page.evaluate((bounds) => {
    const map = (window as unknown as { __gmMap: { fitBounds(b: unknown, o: object): void } }).__gmMap;
    map.fitBounds(bounds, { padding: 110, pitch: 0, bearing: 0, maxZoom: 18.5 });
  }, [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]]);
  await page.getByTestId('map-draw').click();
  // Points must project inside the map at the final zoom, after it settles.
  await page.waitForTimeout(1500);
  const pixels = await page.evaluate((ps) => {
    const map = (window as unknown as { __gmMap: { project(p: number[]): { x: number; y: number } } }).__gmMap;
    return ps.map((p) => map.project(p));
  }, points);
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  for (const p of pixels) await page.mouse.click(box.x + p.x, box.y + p.y);
  // Existing finish gesture; adding a Close plot control is outside Item 2.
  await page.mouse.click(box.x + pixels[0]!.x, box.y + pixels[0]!.y);
  await expect(page.getByTestId('disclosure-plot')).toContainText('5 vertices');
  await expect(page.getByTestId('generation')).toHaveAttribute('data-status', 'idle', { timeout: 45000 });
  await expect(page.locator('[data-testid^="concept-switch-"]').first()).toBeVisible({ timeout: 45000 });
  await expect(page.locator('[data-testid^="parking-failed-"]').first()).toContainText('Parking = Fail');
  expect(errors).toEqual([]);
});
