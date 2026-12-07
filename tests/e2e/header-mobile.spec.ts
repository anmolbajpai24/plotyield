import { expect, test } from '@playwright/test';

// A wrapped tagline makes the header taller. On a short phone the results must
// scroll inside their column so they do not cover the footer link.
test('short phone can open How this works before a plot is chosen', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto('/');
  await expect(page.getByTestId('contract-version')).toBeVisible();
  const help = page.getByRole('button', { name: 'How this works' });
  await expect(help).toBeVisible();
  const covered = await help.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit !== el && !el.contains(hit);
  });
  expect(covered).toBe(false);
  await help.click();
  await expect(page.getByTestId('how-it-works')).toBeVisible();
});
