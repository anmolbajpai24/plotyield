import { expect, test } from '@playwright/test';

type Stats = { siteKey: string; designs: number; shownDesigns: string[]; compare: boolean; view: string; buildings: number; roads: number; envelopeBands: number; contextVisible: boolean; roadsVisible: boolean; envelopeVisible: boolean; cameraDistance_m: number; cameraMoving: boolean; designHeights: { id: string; drawn_m: number; checked_m: number }[]; glowMaterialCount: number; sun: { elevationDeg: number } };
type W = { __viewer3d?: { stats: () => Stats }; __noReload?: boolean };

// The 3D viewer follows the store: a candidate, its designs, compare, views, sun and a site switch,
// all without a reload. Needs WebGL in the test browser; context data is the shipped candidate file.
test('3D viewer shows the site, two designs and updates live', async ({ page }) => {
  // Software WebGL in CI draws the orbiting scene slowly; give the whole flow room.
  test.setTimeout(180_000);
  await page.goto('/');
  await page.evaluate(() => ((window as unknown as W).__noReload = true));
  const stats = () => page.evaluate(() => (window as unknown as W).__viewer3d?.stats() ?? null);
  await expect(page.getByTestId('map-candidate-A-skv53')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('map-candidate-A-skv53').click();
  // Explore 3D is the second workspace mode: the viewer loads when it first opens.
  await page.getByTestId('mode-explore').click();
  await expect(page.getByTestId('v3d')).toBeVisible();
  await expect(page).toHaveURL(/#explore$/);
  await expect.poll(async () => (await stats()) !== null, { timeout: 30_000 }).toBe(true);
  await expect.poll(async () => (await stats())?.designs ?? 0, { timeout: 120_000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(async () => (await stats())?.buildings ?? 0, { timeout: 60_000 }).toBeGreaterThan(100);
  const s = (await stats())!;
  expect(s.envelopeBands).toBeGreaterThan(0);
  expect(s.designHeights.length).toBeGreaterThanOrEqual(2);
  for (const d of s.designHeights) expect(d.drawn_m).toBeLessThanOrEqual(d.checked_m + 0.001);
  const materials = s.glowMaterialCount;
  const chips = page.getByTestId(/^v3d-design-/);
  for (const index of [1, 0, 1, 0]) {
    await chips.nth(index).click();
    await expect.poll(async () => (await stats())?.glowMaterialCount).toBe(materials);
  }
  await page.getByTestId('x-layers-open').click();
  await expect(page.getByTestId('v3d-envelope-pending')).toBeHidden();
  const originalVolume = await page.getByTestId('v3d-envelope-volume').textContent();
  await page.getByTestId('v3d-constraint-heightPlane:R11').uncheck();
  await expect(page.getByTestId('v3d-envelope-warning')).toContainText('R11');
  await expect(page.getByTestId('v3d-envelope-pending')).toBeHidden({ timeout: 30_000 });
  await expect(page.getByTestId('v3d-envelope-volume')).not.toHaveText(originalVolume!);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('v3d-envelope-warning')).toBeVisible();
  await page.getByTestId('x-layers-open').click();
  await page.getByTestId('v3d-reset-constraints').click();
  await expect(page.getByTestId('v3d-envelope-warning')).toBeHidden();
  await expect(page.getByTestId('v3d-envelope-volume')).toHaveText(originalVolume!, { timeout: 30_000 });
  await page.getByTestId('v3d-context').uncheck();
  await page.getByTestId('v3d-envelope').uncheck();
  await expect.poll(async () => { const v = await stats(); return [v?.contextVisible, v?.roadsVisible, v?.envelopeVisible]; }).toEqual([false, false, false]);
  await page.getByTestId('v3d-context').check();
  await expect.poll(async () => { const v = await stats(); return [v?.contextVisible, v?.roadsVisible, v?.envelopeVisible]; }).toEqual([true, true, false]);
  await page.getByTestId('v3d-envelope').check();
  await expect.poll(async () => { const v = await stats(); return [v?.contextVisible, v?.roadsVisible, v?.envelopeVisible]; }).toEqual([true, true, true]);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await stats())?.cameraMoving).toBe(false);
  const distance = (await stats())!.cameraDistance_m;
  await page.mouse.move(600, 320);
  await page.mouse.wheel(0, 450);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  expect((await stats())!.cameraDistance_m).toBeCloseTo(distance, 2);
  // The chip clicks above end on a different design than the first one shown: check the one on screen now.
  await expect(page.getByTestId(`v3d-label-${(await stats())!.shownDesigns[0]}`)).toBeVisible();

  await page.getByTestId('v3d-compare').click();
  await expect.poll(async () => (await stats())?.shownDesigns.length).toBe(2);
  const [left, right] = (await stats())!.shownDesigns;
  expect(left).not.toBe(right);

  await page.getByTestId('v3d-view-street').click();
  await expect.poll(async () => (await stats())?.view).toBe('street');
  await page.getByTestId('v3d-view-orbit').click();
  await expect.poll(async () => (await stats())?.view).toBe('orbit');

  const noon = await page.getByTestId('v3d-hour').fill('12').then(stats);
  const evening = await page.getByTestId('v3d-hour').fill('17.5').then(stats);
  expect(evening!.sun.elevationDeg).toBeLessThan(noon!.sun.elevationDeg);

  await page.getByTestId('x-checklist-open').click();
  await expect(page.getByTestId('x-checklist')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('x-checklist')).toBeHidden();

  // Another plot, picked back in Edit plot: the viewer re-frames on it and never keeps the first site's designs on it.
  const keyA = (await stats())!.siteKey;
  await page.getByTestId('x-mode-edit').click();
  await expect(page.getByTestId('v3d')).toBeHidden();
  await page.getByTestId('map-candidate-C-ratchawithi').click();
  await expect.poll(async () => (await stats())?.siteKey, { timeout: 30_000 }).not.toBe(keyA);
  await expect(page.getByTestId('concept-switch-concept-B')).toBeVisible({ timeout: 60_000 });
  const c = await page.evaluate(() => {
    type State = { result: { designs: { counts: { Fail: number }; design: { basements: unknown[]; parking: { stalls: unknown[]; validation: { issues: unknown[] } } } }[] } };
    return (window as unknown as { __feasibility: { getState: () => State } }).__feasibility.getState().result.designs;
  });
  expect(c.length).toBeGreaterThan(0);
  for (const d of c) {
    expect(d.counts.Fail).toBe(0);
    expect(d.design.basements).toHaveLength(1);
    expect(d.design.parking.stalls.length).toBeGreaterThan(0);
    expect(d.design.parking.validation.issues).toEqual([]);
  }
  expect(await page.evaluate(() => (window as unknown as W).__noReload)).toBe(true);
});
