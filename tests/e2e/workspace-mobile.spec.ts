import { expect, test } from '@playwright/test';

test('phone workspace keeps status controls and tables usable without page overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByTestId('candidate-A-skv53').click();
  await expect(page.locator('[data-testid^="concept-switch-"]').first()).toBeVisible({ timeout: 120_000 });
  const summary = page.getByRole('complementary', { name: 'Owner summary' });
  const summaryBox = await summary.boundingBox();
  const countsBox = await summary.locator('.summary-step').first().locator('.summary-note').boundingBox();
  expect(countsBox!.y + countsBox!.height).toBeLessThanOrEqual(summaryBox!.y + summaryBox!.height);
  await page.getByTestId('map-status-toggle').click();
  await expect(page.getByTestId('map-status-toggle')).toHaveAttribute('aria-expanded', 'false');
  await page.getByTestId('map-status-toggle').click();
  await expect(page.getByTestId('map-status-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  for (const tab of ['Site inputs', 'Rules & limits', 'Compare', 'Legal areas', 'Sources', 'Section', 'Activity']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
});
