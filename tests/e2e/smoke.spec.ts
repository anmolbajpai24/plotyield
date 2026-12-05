import { expect, test } from '@playwright/test';

// Runs signed out: Playwright starts every test in a fresh context with no cookies.
test('app opens signed out and shows the shell', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle('Bangkok Y.10 Condo Feasibility');
  await expect(page.getByRole('heading', { name: 'Bangkok Y.10 Condo Feasibility' })).toBeVisible();
  await expect(page.getByTestId('contract-version')).toContainText('v1');
});

test('plot, road, datum and interpretation changes recalculate without a reload', async ({ page }) => {
  await page.goto('/');
  // A marker on window survives only if the page is never reloaded.
  await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
  const rev = async () => Number((await page.getByTestId('revision').innerText()).replace('#', ''));

  let last = await rev();
  const expectRecalc = async () => {
    await expect.poll(rev).toBeGreaterThan(last);
    last = await rev();
  };

  await page.getByTestId('manual-plot').locator('summary').click();
  await page.getByTestId('plot-input').fill('0, 0\n40, 0\n44, 30\n2, 27');
  await expectRecalc();
  await expect(page.getByTestId('disclosure-plot')).toContainText('4 vertices');
  await expect(page.getByTestId('disclosure-plot')).toContainText('±0.50 m');

  await page.getByTestId('road-width').fill('12');
  await expectRecalc();
  await expect(page.getByTestId('disclosure-road:manual-road')).toContainText('12.00 m');

  await page.getByTestId('datum-msl').fill('1.5');
  await expectRecalc();
  await expect(page.getByTestId('disclosure-datum:siteGradeAboveMSL')).toContainText('1.50 m');

  await page.getByTestId('interp-I-basement-under-fire-route').selectOption('allowed');
  await expectRecalc();
  await expect(page.getByTestId('disclosure-interp:I-basement-under-fire-route')).toContainText('Allowed');

  expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
});

test('map mounts in the viewport and exposes its draw controls', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('map-view')).toBeVisible();
  await expect(page.getByTestId('map-draw')).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __gmMap?: unknown }).__gmMap))).toBe(true);
});

test('switching building type recalculates live and flags the partial check', async ({ page }) => {
  await page.goto('/');
  const before = Number((await page.getByTestId('revision').innerText()).replace('#', ''));
  await page.getByTestId('building-type').selectOption('hotel');
  await expect.poll(async () => Number((await page.getByTestId('revision').innerText()).replace('#', ''))).toBeGreaterThan(before);
  await expect(page.getByTestId('type-notice')).toBeVisible();
  await expect(page.locator('.row .badge--pass')).toHaveCount(0);
  await page.getByTestId('building-type').selectOption('condominium');
  await expect(page.getByTestId('type-notice')).toHaveCount(0);
});

test('checklist groups rules by category and filters by status', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('group-zoning')).toBeVisible();
  const unknownCount = await page.locator('.checklist .row--unknown').count();
  expect(unknownCount).toBeGreaterThan(0);
  await page.getByTestId('filter-Pass').click();
  await expect(page.locator('.checklist .row')).toHaveCount(0);
  await page.getByTestId('filter-Unknown').click();
  await expect(page.locator('.checklist .row')).toHaveCount(unknownCount);
});
