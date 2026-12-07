import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Drawing a plot for the first time: a one-time tip, a hint that follows the corners placed, a
// "Close plot" button from three corners, Undo and Cancel, Escape, and a flat camera while drawing.

const TIP_KEY = 'gm.drawTipSeen.v1';

async function openAt(page: Page, pitch: number) {
  await page.goto('/');
  await expect(page.getByTestId('map-draw')).toBeEnabled({ timeout: 60_000 });
  await page.evaluate((p) => {
    (window as unknown as { __gmMap: { jumpTo(o: object): void } }).__gmMap.jumpTo({ center: [100.5775, 13.7255], zoom: 18, pitch: p, bearing: 0 });
  }, pitch);
  await page.waitForTimeout(800);
}
const pitchOf = (page: Page) => page.evaluate(() => (window as unknown as { __gmMap: { getPitch(): number } }).__gmMap.getPitch());
async function corners(page: Page) {
  const box = (await page.getByTestId('map-canvas').boundingBox())!;
  const at = (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
  return [at(0.5, 0.45), at(0.75, 0.42), at(0.8, 0.68), at(0.55, 0.72)];
}
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  return errors;
}

test('first drawing: tip, step-by-step hint, undo, Close plot, flat camera and back', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript((k) => window.localStorage.removeItem(k), TIP_KEY);
  await openAt(page, 50);
  const hint = page.getByTestId('draw-hint');

  await page.getByTestId('map-draw').click();
  await expect(page.getByTestId('draw-tip')).toContainText('Click to place each corner. Double-click or click the first corner to finish.');
  await expect(hint).toHaveText('Click to place the first corner');
  await expect(page.getByTestId('draw-undo')).toBeDisabled();
  await expect(page.getByTestId('draw-close')).toHaveCount(0);
  await expect.poll(() => pitchOf(page), { timeout: 5_000 }).toBeLessThan(1); // flat, top-down while drawing

  await page.getByTestId('draw-tip-ok').click();
  await expect(page.getByTestId('draw-tip')).toHaveCount(0);
  expect(await page.evaluate((k) => window.localStorage.getItem(k), TIP_KEY)).toBe('1');

  const p = await corners(page);
  await page.mouse.click(p[0]!.x, p[0]!.y);
  await expect(hint).toContainText('Keep adding corners');
  await expect(page.getByTestId('draw-count')).toHaveText(' · 1 corner placed');
  await expect(page.getByTestId('draw-undo')).toBeEnabled();
  await page.mouse.click(p[1]!.x, p[1]!.y);
  await expect(hint).toContainText('Keep adding corners');
  await expect(page.getByTestId('draw-close')).toHaveCount(0);
  await page.mouse.click(p[2]!.x, p[2]!.y);
  await expect(hint).toContainText('Double-click or click the first corner to close');
  await expect(page.getByTestId('draw-close')).toBeVisible();

  // Undo steps back one corner, and the Close button goes away again.
  await page.getByTestId('draw-undo').click();
  await expect(hint).toContainText('Keep adding corners');
  await expect(page.getByTestId('draw-count')).toHaveText(' · 2 corners placed');
  await expect(page.getByTestId('draw-close')).toHaveCount(0);

  await page.mouse.click(p[3]!.x, p[3]!.y);
  await expect(page.getByTestId('draw-close')).toBeVisible();
  await page.getByTestId('draw-close').click();

  await expect(page.getByTestId('draw-guide')).toHaveCount(0);
  await expect(page.getByTestId('disclosure-plot')).toContainText('3 vertices', { timeout: 20_000 });
  await expect.poll(() => pitchOf(page), { timeout: 5_000 }).toBeGreaterThan(49); // back to the 3D view
  expect(errors).toEqual([]);
});

test('the tip is shown once; Escape and Cancel leave drawing and restore the camera', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript((k) => window.localStorage.setItem(k, '1'), TIP_KEY);
  await openAt(page, 45);
  const p = await corners(page);

  await page.getByTestId('map-draw').click();
  await expect(page.getByTestId('draw-guide')).toBeVisible();
  await expect(page.getByTestId('draw-tip')).toHaveCount(0); // already seen
  await expect.poll(() => pitchOf(page), { timeout: 5_000 }).toBeLessThan(1);
  await page.mouse.click(p[0]!.x, p[0]!.y);
  await page.mouse.click(p[1]!.x, p[1]!.y);
  await expect(page.getByTestId('draw-count')).toHaveText(' · 2 corners placed');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('draw-guide')).toHaveCount(0);
  await expect(page.getByTestId('map-draw')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => pitchOf(page), { timeout: 5_000 }).toBeGreaterThan(44);

  // Cancel button: same result, and drawing can start again cleanly.
  await page.getByTestId('map-draw').click();
  await expect(page.getByTestId('draw-hint')).toHaveText('Click to place the first corner');
  await page.mouse.click(p[0]!.x, p[0]!.y);
  await page.getByTestId('draw-cancel').click();
  await expect(page.getByTestId('draw-guide')).toHaveCount(0);
  await expect.poll(() => pitchOf(page), { timeout: 5_000 }).toBeGreaterThan(44);
  expect(errors).toEqual([]);
});

test('double-clicking the last corner closes the plot, as the hint says', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript((k) => window.localStorage.setItem(k, '1'), TIP_KEY);
  await openAt(page, 0);
  const p = await corners(page);
  await page.getByTestId('map-draw').click();
  for (const q of p.slice(0, 3)) await page.mouse.click(q.x, q.y);
  await page.mouse.dblclick(p[3]!.x, p[3]!.y);
  await expect(page.getByTestId('draw-guide')).toHaveCount(0);
  await expect(page.getByTestId('disclosure-plot')).toContainText('4 vertices', { timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('Escape used by the Sources drawer keeps the draft; a second Escape cancels it deliberately', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript((k) => window.localStorage.setItem(k, '1'), TIP_KEY);
  await openAt(page, 0);
  const p = await corners(page);
  await page.getByTestId('map-draw').click();
  await page.mouse.click(p[0]!.x, p[0]!.y);
  await page.mouse.click(p[1]!.x, p[1]!.y);
  await expect(page.getByTestId('draw-count')).toHaveText(' · 2 corners placed');

  await page.getByRole('button', { name: 'Sources', exact: true }).first().click();
  await expect(page.locator('#workspace-details')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#workspace-details')).toBeHidden();
  await expect(page.getByTestId('draw-guide')).toBeVisible();
  await expect(page.getByTestId('draw-count')).toHaveText(' · 2 corners placed');

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('draw-guide')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Enter after clicking Undo closes the plot instead of undoing another corner', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript((k) => window.localStorage.setItem(k, '1'), TIP_KEY);
  await openAt(page, 0);
  const p = await corners(page);
  await page.getByTestId('map-draw').click();
  for (const q of p) await page.mouse.click(q.x, q.y);
  await expect(page.getByTestId('draw-count')).toHaveText(' · 4 corners placed');

  await page.getByTestId('draw-undo').click();
  await expect(page.getByTestId('draw-count')).toHaveText(' · 3 corners placed');
  await page.keyboard.press('Enter');

  await expect(page.getByTestId('draw-guide')).toHaveCount(0);
  await expect(page.getByTestId('disclosure-plot')).toContainText('3 vertices', { timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('starting a drawing cancels a delayed sample-site reframe', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript((k) => window.localStorage.setItem(k, '1'), TIP_KEY);
  let releaseRoute!: () => void;
  const gate = new Promise<void>((resolve) => { releaseRoute = resolve; });
  await page.route('**/data/context/buildings_A-skv53.geojson', async (route) => {
    await gate;
    await route.continue();
  });
  await openAt(page, 50);

  await page.getByTestId('map-candidate-A-skv53').click();
  await page.getByTestId('map-draw').click();
  await expect.poll(() => pitchOf(page), { timeout: 5_000 }).toBeLessThan(1);
  releaseRoute();
  await page.waitForTimeout(1_400);

  await expect(page.getByTestId('map-draw')).toHaveAttribute('aria-pressed', 'true');
  expect(await pitchOf(page)).toBeLessThan(1);
  expect(errors).toEqual([]);
});

test('while drawing the design-results copy is hidden instead of covered by the guide', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript((k) => window.localStorage.setItem(k, '1'), TIP_KEY);
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/golden/rect-40x50');
  const site = JSON.parse(readFileSync(path.join(dir, 'site.json'), 'utf8'));
  const design = JSON.parse(readFileSync(path.join(dir, 'design-lowrise.json'), 'utf8'));

  // The user-facing regression was reported at desktop height and remains important on phones:
  // the temporary guide may replace this section while drawing, but must never cover its text or cards.
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 700 }]) {
    await page.setViewportSize(viewport);
    await openAt(page, 0);
    await page.evaluate(
      ({ site, design }) => {
        type Fn = (...a: unknown[]) => void;
        const st = (window as unknown as { __feasibility: { getState: () => Record<'setBuildingType' | 'setPlot' | 'setZone' | 'setRoads' | 'setDatums' | 'setOverlays' | 'setDesigns' | 'setAutoGenerate', Fn> } }).__feasibility.getState();
        st.setAutoGenerate(false);
        st.setBuildingType(site.buildingType);
        st.setPlot({ plot: site.plot, frame: site.frame, tolerance: site.plotTolerance, provenance: site.plotProvenance });
        st.setZone({ code: site.zone.code, wholePlotInZone: site.zone.wholePlotInZone, provenance: site.zone.provenance });
        st.setRoads(site.roads);
        st.setDatums(site.datums);
        st.setOverlays(site.overlays);
        st.setDesigns([design]);
      },
      { site, design },
    );
    const heading = page.getByRole('heading', { name: 'Same plot. Different possibilities.' });
    const card = page.locator('[data-testid^="concept-switch-"]').first();
    await expect(heading).toBeVisible();
    await expect(card).toBeVisible();

    await page.getByTestId('map-draw').click();
    await expect(page.getByTestId('draw-guide')).toBeVisible();
    await expect(heading).toBeHidden();
    await expect(card).toBeHidden();
    await expect(page.getByTestId('design-results')).toHaveCSS('visibility', 'hidden');

    await page.getByTestId('draw-cancel').click();
    await expect(page.getByTestId('draw-guide')).toHaveCount(0);
    await expect(heading).toBeVisible();
    await expect(card).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('on short phone viewports the guide stays off the drawing surface and samples read as disabled', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript((k) => window.localStorage.setItem(k, '1'), TIP_KEY);
  const overlap = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
    a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

  for (const viewport of [{ width: 390, height: 700 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(viewport);
    await openAt(page, 0);
    await page.getByTestId('map-draw').click();

    const guide = (await page.getByTestId('draw-guide').boundingBox())!;
    const canvas = (await page.getByTestId('map-canvas').boundingBox())!;
    const toggle = (await page.getByTestId('map-status-toggle').boundingBox())!;
    expect(overlap(guide, canvas)).toBe(false);
    expect(overlap(guide, toggle)).toBe(false);
    expect(guide.y + guide.height).toBeLessThanOrEqual(viewport.height);

    for (const id of ['map-candidate-A-skv53', 'map-candidate-B-phahon', 'map-candidate-C-ratchawithi']) {
      const sample = page.getByTestId(id);
      await expect(sample).toBeDisabled();
      await expect(sample).toHaveAttribute('title', 'Finish or cancel the current plot before loading a sample.');
      expect(await sample.evaluate((el) => window.getComputedStyle(el).borderStyle)).toContain('dashed');
      expect(await sample.evaluate((el) => window.getComputedStyle(el).cursor)).toBe('not-allowed');
      const box = await sample.boundingBox();
      expect(box).not.toBeNull();
      expect(overlap(box!, toggle)).toBe(false);
    }
  }
  expect(errors).toEqual([]);
});
