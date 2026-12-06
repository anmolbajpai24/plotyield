import { expect, test } from '@playwright/test';

// A human-style vertex drag (real mouse events, stepped moves) on terra-draw's handles must
// update the plot and recalculate without a reload. Asserts on the recalculation counter, so it does
// not depend on the BMA zone/road lookups finishing. A control drag from empty map space must only pan.
test('dragging a vertex of a hand-drawn plot recalculates live', async ({ page }) => {
  await page.goto('/');
  const canvas = page.getByTestId('map-canvas');
  await expect(page.getByTestId('map-draw')).toBeEnabled({ timeout: 30_000 });
  await page.evaluate(() => {
    const w = window as unknown as { __noReload: boolean; __gmMap: { jumpTo(o: object): void } };
    w.__noReload = true;
    w.__gmMap.jumpTo({ center: [100.5775, 13.7255], zoom: 18, pitch: 0, bearing: 0 });
  });
  await page.waitForTimeout(1500);
  const box = (await canvas.boundingBox())!;
  const at = (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  const rev = async () => Number((await page.getByTestId('revision').innerText()).replace('#', ''));

  await page.getByTestId('map-draw').click();
  const pts = [at(0.55, 0.3), at(0.8, 0.25), at(0.88, 0.5), at(0.72, 0.62), at(0.52, 0.55)];
  for (const p of pts) await page.mouse.click(p.x, p.y);
  await page.mouse.click(pts[4]!.x, pts[4]!.y); // closing click on the last vertex
  await expect(page.getByTestId('disclosure-plot')).toContainText('5 vertices', { timeout: 20_000 });
  await page.getByTestId('map-edit').click();
  await page.waitForTimeout(1500);

  // Late arrivals (zone and road lookups, auto-generated designs) legitimately recalculate. Wait until the
  // page has been quiet for 3 s and generation is idle, so the control below only sees the pan.
  let quietSince = Date.now();
  let seen = await rev();
  await expect
    .poll(async () => {
      const now = await rev();
      if (now !== seen) {
        seen = now;
        quietSince = Date.now();
      }
      const idle = (await page.getByTestId('generation').getAttribute('data-status')) !== 'updating';
      return idle && Date.now() - quietSince >= 3000;
    }, { timeout: 90_000, intervals: [500] })
    .toBe(true);

  // Control: dragging empty map space pans the map and must not recalculate.
  const empty = at(0.2, 0.8);
  const settled = await rev();
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  await page.mouse.move(empty.x + 40, empty.y - 20, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  expect(await rev()).toBe(settled);

  const before = { rev: await rev() };
  const v = { x: pts[1]!.x + 40, y: pts[1]!.y - 20 }; // the control pan moved the map by (+40, -20)
  await page.mouse.move(v.x, v.y);
  await page.mouse.down();
  await page.mouse.move(v.x - 90, v.y + 55, { steps: 15 });
  await page.mouse.up();

  await expect.poll(rev, { timeout: 20_000 }).toBeGreaterThan(before.rev);
  expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
});
