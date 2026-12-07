import { expect, test } from '@playwright/test';

test('phone workspace keeps status controls and tables usable without page overflow', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByTestId('map-candidate-A-skv53').click();
  await expect(page.locator('[data-testid^="concept-switch-"]').first()).toBeVisible({ timeout: 120_000 });
  const summary = page.getByRole('complementary', { name: 'Owner summary' });
  const summaryBox = await summary.boundingBox();
  const countsBox = await summary.locator('.summary-step').first().locator('.summary-note').boundingBox();
  expect(countsBox!.y + countsBox!.height).toBeLessThanOrEqual(summaryBox!.y + summaryBox!.height);
  await expect(page.getByTestId('map-status-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.maplibregl-ctrl-attrib')).not.toHaveAttribute('open');
  await expect(page.locator('.map-provider-credit')).toBeVisible();
  await expect(page.locator('.map-provider-credit')).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
  await page.getByRole('button', { name: 'Map credits and attribution' }).click();
  await expect(page.locator('.maplibregl-ctrl-attrib')).toHaveAttribute('open');
  await page.getByTestId('map-status-toggle').click();
  await expect(page.getByTestId('map-status-toggle')).toHaveAttribute('aria-expanded', 'true');
  const mapBox = (await page.locator('.maplibregl-canvas').boundingBox())!;
  await page.mouse.move(mapBox.x + mapBox.width * 0.75, mapBox.y + mapBox.height * 0.4);
  await page.mouse.down();
  await page.mouse.move(mapBox.x + mapBox.width * 0.6, mapBox.y + mapBox.height * 0.45, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.map-provider-credit')).toBeVisible();
  await page.getByTestId('map-status-toggle').click();
  await expect(page.getByTestId('map-status-toggle')).toHaveAttribute('aria-expanded', 'false');
  await page.getByTestId('map-status-toggle').click();
  await expect(page.getByTestId('map-status-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  for (const tab of ['Summary', 'Compare designs', 'Areas', 'Section', 'Site inputs', 'Calculation', 'How this works']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await page.getByRole('button', { name: 'Close details' }).click();
  await page.setViewportSize({ width: 390, height: 667 });
  await page.getByTestId('map-candidate-B-phahon').click();
  await expect(page.getByTestId('map-candidate-B-phahon')).toHaveAttribute('aria-pressed', 'true');
});
