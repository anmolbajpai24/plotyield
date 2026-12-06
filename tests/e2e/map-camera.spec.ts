import { expect, test, type Page } from '@playwright/test';

type Camera = { center: [number, number]; zoom: number; pitch: number; bearing: number };

const camera = (page: Page) =>
  page.evaluate(() => {
    const map = (window as unknown as {
      __gmMap: {
        getCenter(): { lng: number; lat: number };
        getZoom(): number;
        getPitch(): number;
        getBearing(): number;
      };
    }).__gmMap;
    const c = map.getCenter();
    return { center: [c.lng, c.lat] as [number, number], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  });

const bearingDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

async function expectCamera(page: Page, want: Camera, tolerance = 0.25) {
  await expect.poll(async () => {
    const got = await camera(page);
    return Math.max(
      Math.abs(got.pitch - want.pitch),
      bearingDiff(got.bearing, want.bearing),
      Math.abs(got.zoom - want.zoom),
      Math.abs(got.center[0] - want.center[0]) * 1000,
      Math.abs(got.center[1] - want.center[1]) * 1000,
    );
  }, { timeout: 8_000 }).toBeLessThan(tolerance);
}

// Drawing is a plan-view editing task: entering it flattens the map north-up, and both cancellation
// and completion hand the user back the exact exploratory camera they had before.
test('plot drawing flattens north-up, then restores the prior camera on cancel and finish', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/');
  const canvas = page.getByTestId('map-canvas');
  await expect(page.getByTestId('map-draw')).toBeEnabled({ timeout: 30_000 });
  const box = (await canvas.boundingBox())!;
  const at = (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });

  const prior: Camera = { center: [100.5775, 13.7255], zoom: 17.4, pitch: 55, bearing: -35 };
  await page.evaluate((c) => {
    (window as unknown as { __gmMap: { jumpTo(o: object): void } }).__gmMap.jumpTo(c);
  }, prior);
  await expectCamera(page, prior);

  // Cancellation: the map becomes plan-view while drawing, then returns to the prior camera.
  await page.getByTestId('map-draw').click();
  await expectCamera(page, { ...prior, pitch: 0, bearing: 0 });
  await expect(page.locator('.maplibregl-ctrl-compass')).toBeDisabled();

  // The compass cannot pull the draw camera away from plan view.
  const compassBox = (await page.locator('.maplibregl-ctrl-compass').boundingBox())!;
  await page.mouse.move(compassBox.x + compassBox.width / 2, compassBox.y + compassBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(compassBox.x + compassBox.width / 2 + 24, compassBox.y + compassBox.height / 2 + 24, { steps: 5 });
  await page.mouse.up();
  await expectCamera(page, { ...prior, pitch: 0, bearing: 0 });
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  expect(await page.evaluate(() => {
    const count = (id: string) => {
      const source = (window as any).__gmMap.getSource(id);
      if (!source) throw new Error(`${id} source missing`);
      return source._data?.type === 'FeatureCollection' ? source._data.features.length : 0;
    };
    return count('td-point') + count('td-linestring') + count('td-polygon');
  })).toBe(0); // disabled compass input must not pass through as plot geometry

  // Terra Draw may re-enable MapLibre rotation after canvas pointer-up; drawing locks it again,
  // so even a Ctrl+left-drag cannot rotate the plan view.
  expect(await page.evaluate(() => (window as unknown as { __gmMap: { dragRotate: { isEnabled(): boolean } } }).__gmMap.dragRotate.isEnabled())).toBe(false);
  const rotateStart = at(0.4, 0.75);
  await page.keyboard.down('Control');
  await page.mouse.move(rotateStart.x, rotateStart.y);
  await page.mouse.down();
  await page.mouse.move(rotateStart.x + 120, rotateStart.y, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  expect(await page.evaluate(() => (window as unknown as { __gmMap: { dragRotate: { isEnabled(): boolean } } }).__gmMap.dragRotate.isEnabled())).toBe(false);
  await expectCamera(page, { ...prior, pitch: 0, bearing: 0 });

  // Terra Draw re-enables MapLibre dragging on every corner click; right-drag rotation stays locked afterward.
  const firstCorner = at(0.55, 0.3);
  await page.mouse.click(firstCorner.x, firstCorner.y);
  expect(await page.evaluate(() => (window as unknown as { __gmMap: { dragRotate: { isEnabled(): boolean } } }).__gmMap.dragRotate.isEnabled())).toBe(false);
  await page.mouse.move(rotateStart.x, rotateStart.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(rotateStart.x, rotateStart.y - 90, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  expect(await page.evaluate(() => (window as unknown as { __gmMap: { dragRotate: { isEnabled(): boolean } } }).__gmMap.dragRotate.isEnabled())).toBe(false);
  await expectCamera(page, { ...prior, pitch: 0, bearing: 0 });

  // Escape inside the details drawer closes only the drawer; it does not discard the drawing session.
  await page.getByRole('button', { name: 'Edit site', exact: true }).click();
  await expect(page.locator('#workspace-details')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#workspace-details')).toBeHidden();
  await expect(page.getByTestId('map-draw')).toHaveText('Cancel drawing');
  await expectCamera(page, { ...prior, pitch: 0, bearing: 0 });

  // Escape on the map itself is the drawing cancellation.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('map-draw')).toHaveText('Draw plot');
  await expectCamera(page, prior);
  await expect(page.locator('.maplibregl-ctrl-compass')).toBeEnabled();
  expect(await page.evaluate(() => (window as unknown as { __gmMap: { dragRotate: { isEnabled(): boolean } } }).__gmMap.dragRotate.isEnabled())).toBe(true);

  // Completion: drawing a plot also restores the same exploratory camera.
  await page.getByTestId('map-draw').click();
  await expectCamera(page, { ...prior, pitch: 0, bearing: 0 });
  const pts = [at(0.55, 0.3), at(0.8, 0.25), at(0.88, 0.5), at(0.72, 0.62), at(0.52, 0.55)];
  for (const p of pts) await page.mouse.click(p.x, p.y);
  await page.mouse.click(pts[4]!.x, pts[4]!.y); // closing click on the previous vertex
  await expect(page.getByTestId('map-edit')).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
  await expectCamera(page, prior);

  // Normal exploration still belongs to the user after the restore: dragging empty map space pans it.
  const beforePan = await camera(page);
  const empty = at(0.16, 0.84);
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  await page.mouse.move(empty.x + 60, empty.y - 35, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => {
    const afterPan = await camera(page);
    return Math.hypot(afterPan.center[0] - beforePan.center[0], afterPan.center[1] - beforePan.center[1]);
  }).toBeGreaterThan(0);
});
