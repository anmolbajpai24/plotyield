import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { contractVersion } from '../../src/contracts/engine';

async function openDetails(page: Page, name: string) {
  if (!(await page.locator('#workspace-details').isVisible())) await page.getByRole('button', { name: 'Edit site', exact: true }).click();
  await page.getByRole('tab', { name, exact: true }).click();
}

// Runs signed out: Playwright starts every test in a fresh context with no cookies.
test('app opens signed out and shows the shell', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle('PlotYield');
  await expect(page.getByRole('heading', { name: 'PlotYield', exact: true })).toBeVisible();
  await expect(page.getByTestId('contract-version')).toHaveText(`v${contractVersion}`);
});

test('plot, road, datum and interpretation changes recalculate without a reload', async ({ page }) => {
  await page.goto('/');
  await openDetails(page, 'Site inputs');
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

  await page.getByTestId('add-road').click();
  await expectRecalc();
  await page.getByTestId('road-0-width').fill('12');
  await expectRecalc();
  await expect(page.getByTestId('disclosure-road:user-1')).toContainText('12.00 m');
  await expect(page.getByTestId('disclosure-road:user-1')).toContainText('Entered by user');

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

test('non-condominium building types are disabled and reset to condominium', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  await page.goto('/');
  await openDetails(page, 'Site inputs');
  const select = page.getByTestId('building-type');
  await expect(select).toHaveValue('condominium');
  for (const type of ['rental-apartment', 'hotel', 'office', 'retail']) {
    const option = select.locator(`option[value="${type}"]`);
    await expect(option).toBeDisabled();
    await expect(option).toContainText('Condo only in this version');
  }
  await expect(page.getByTestId('type-notice')).toHaveCount(0);

  await page.evaluate(() => {
    type Store = { setState: (fn: (state: { site: { buildingType: string } }) => { site: { buildingType: string } }) => void };
    (window as unknown as { __feasibility: Store }).__feasibility.setState((state) => ({
      site: { ...state.site, buildingType: 'hotel' },
    }));
  });
  await expect(select).toHaveValue('condominium');
  await expect(page.getByTestId('type-notice')).toHaveCount(0);
  expect(consoleErrors).toEqual([]);
});

test('rules are grouped by topic with compact citations and deeper legal detail', async ({ page }) => {
  await page.goto('/');
  await openDetails(page, 'Summary');
  await page.getByTestId('rules-detail').locator('summary').first().click();
  await expect(page.getByTestId('builder-rule-groups')).toBeVisible();
  await page.getByTestId('builder-group-zoning').locator('summary').first().click();
  await expect(page.locator('.builder-rule').first()).toBeVisible();
  expect(await page.locator('.builder-rule--unknown').count()).toBeGreaterThan(0);
  expect(await page.locator('.builder-rule__source > summary').count()).toBeGreaterThan(0);
  await expect(page.locator('.builder-rule__detail').first()).toBeHidden();
  await page.locator('.builder-rule__source > summary').first().click();
  await expect(page.locator('.builder-rule__detail').first()).toBeVisible();
  await expect(page.locator('.builder-rule__detail').first()).toContainText('Legal wording');
  await expect(page.locator('.builder-rule__source > summary').first()).toContainText('Source and legal detail');
});

test('roads can be added, edited and removed, recalculating live', async ({ page }) => {
  await page.goto('/');
  await openDetails(page, 'Site inputs');
  await page.getByTestId('manual-plot').locator('summary').click();
  await page.getByTestId('plot-input').fill('0, 0\n40, 0\n44, 30\n2, 27');
  await page.getByTestId('add-road').click();
  await expect(page.getByTestId('road-0-warnings')).toContainText('Continuity not established');
  await expect(page.getByTestId('road-0-warnings')).toContainText('No plot edge chosen');
  await page.getByTestId('road-0-edge-2').check();
  await expect(page.getByTestId('road-0-warnings')).not.toContainText('No plot edge chosen');
  await page.getByTestId('road-0-width').fill('8');
  await page.getByTestId('road-0-width-tol').fill('1');
  await expect(page.getByTestId('disclosure-road:user-1')).toContainText('±1.00 m (user-declared)');
  await expect(page.locator('.road .badge--pass')).toHaveCount(0);
  await page.getByTestId('road-0-remove').click();
  await expect(page.getByTestId('road-0-card')).toHaveCount(0);
  await expect(page.getByTestId('input-errors')).toContainText('No fronting road selected');
});

test('envelope panel waits for a complete site', async ({ page }) => {
  await page.goto('/');
  await openDetails(page, 'Summary');
  await page.getByTestId('rules-detail').locator('summary').first().click();
  await page.getByTestId('spatial-detail').locator('summary').click();
  await expect(page.getByTestId('envelope-panel')).toBeVisible();
  await expect(page.getByTestId('envelope-empty')).toBeVisible();
});

test('legal area measures are listed separately with definitions', async ({ page }) => {
  await page.goto('/');
  await openDetails(page, 'Areas');
  await expect(page.getByTestId('areas-panel')).toBeVisible();
  await expect(page.locator('[data-testid^="area-"]:not([data-testid="areas-panel"]):not([data-testid="areas-empty"])')).toHaveCount(8);
});

test('concept design comparison shows its placeholder before designs exist', async ({ page }) => {
  await page.goto('/');
  await openDetails(page, 'Compare designs');
  await expect(page.getByTestId('designs-empty')).toBeVisible();
});

// public/data must ship: a bare "data" line in .vercelignore once dropped it, and the SPA rewrite
// then served index.html for /data/candidates.json while every other test still passed.
test('candidate data is served as JSON with three candidates, and missing data files 404', async ({ request }) => {
  const res = await request.get('/data/candidates.json');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/json/);
  const body = (await res.json()) as { candidates: { id: string }[] };
  expect(body.candidates.map((c) => c.id)).toEqual(['A-skv53', 'B-phahon', 'C-ratchawithi']);
  // vite preview falls back to index.html for unknown paths; only Vercel's router is under test here.
  if (process.env.BASE_URL) {
    const missing = await request.get('/data/does-not-exist.json');
    expect(missing.status()).toBe(404);
  }
});

test('clicking candidate A loads the plot and roads and shows an envelope volume', async ({ page }) => {
  await page.goto('/');
  // The candidate buttons render as soon as the JSON loads, before the drawing tools are ready;
  // a click in that gap is ignored, so retry until the plot is actually loaded.
  await expect(async () => {
    await page.getByTestId('map-candidate-A-skv53').click({ timeout: 5_000 });
    await expect(page.getByTestId('map-plot-source')).toBeAttached({ timeout: 3_000 });
  }).toPass({ timeout: 40_000 });
  await openDetails(page, 'Site inputs');
  await expect(page.getByTestId('road-0-width')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('env-total')).toContainText('m³', { timeout: 30_000 });
});

test('candidate A shows one numbered label and hover line per plot edge', async ({ page }) => {
  await page.goto('/');
  await expect(async () => {
    await page.getByTestId('map-candidate-A-skv53').click({ timeout: 5_000 });
    await expect(page.getByTestId('map-plot-source')).toBeAttached({ timeout: 3_000 });
  }).toPass({ timeout: 40_000 });
  await expect
    .poll(async () => page.evaluate(() => {
      type Source = { serialize?: () => { data?: GeoJSON.FeatureCollection<GeoJSON.Point | GeoJSON.LineString, { kind: string; label: string }> } };
      const map = (window as unknown as { __gmMap: { getSource: (id: string) => Source | undefined } }).__gmMap;
      const fc = map.getSource('plot-edges')?.serialize?.().data;
      const features = fc?.type === 'FeatureCollection' ? fc.features : [];
      return {
        labels: features.filter((f) => f.properties.kind === 'label').map((f) => f.properties.label),
        lines: features.filter((f) => f.properties.kind === 'edge').length,
      };
    }), { timeout: 10_000 })
    .toEqual({ labels: ['1', '2', '3', '4', '5'], lines: 5 });
});

// G1: the golden rectangle, loaded into the running app through the store, must show every rule's
// status exactly as rules' expected-lowrise.json says, in the checklist and in the design comparison.
test('golden rectangle matches expected statuses in the checklist and the design comparison', async ({ page }) => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/golden/rect-40x50');
  const site = JSON.parse(readFileSync(path.join(dir, 'site.json'), 'utf8'));
  const design = JSON.parse(readFileSync(path.join(dir, 'design-lowrise.json'), 'utf8'));
  const expected = JSON.parse(readFileSync(path.join(dir, 'expected-lowrise.json'), 'utf8')) as {
    rules: Record<string, { status: string }>;
  };

  await page.goto('/');
  await page.getByTestId('contract-version').waitFor();
  await page.evaluate(
    ({ site, design }) => {
      type Fn = (...a: unknown[]) => void;
      const st = (window as unknown as { __feasibility: { getState: () => Record<'setBuildingType' | 'setPlot' | 'setZone' | 'setRoads' | 'setDatums' | 'setOverlays' | 'setDesigns' | 'setAutoGenerate', Fn> } }).__feasibility.getState();
      st.setAutoGenerate(false); // the fixture's own design is under test, not generated ones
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

  await openDetails(page, 'Compare designs');
  await expect(page.getByTestId('designs-panel')).toBeVisible();
  const ids = Object.keys(expected.rules);
  expect(ids.length).toBe(26);
  for (const id of ids) {
    const want = expected.rules[id]!.status;
    // The checklist row carries the status class and its badge carries data-status.
    await expect(page.getByTestId(`rule-${id}`).locator('.badge').first(), `${id} in the checklist`).toHaveAttribute('data-status', want);
    await expect(page.getByTestId(`design-rule-${id}`).locator('.badge').first(), `${id} in the design comparison`).toHaveAttribute('data-status', want);
  }
});

// Phase 2a: loading site A generates concept designs on its own (in a Web Worker), and editing the
// plot regenerates them without a click and without a reload.
test('candidate A generates designs automatically, and a plot edit regenerates them without reload', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/');
  await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
  await expect(async () => {
    await page.getByTestId('map-candidate-A-skv53').click({ timeout: 5_000 });
    await expect(page.getByTestId('map-plot-source')).toBeAttached({ timeout: 3_000 });
  }).toPass({ timeout: 40_000 });
  await expect(page.getByTestId('env-total')).toContainText('m³', { timeout: 30_000 });
  const runs = async () => Number(await page.getByTestId('generation').getAttribute('data-runs'));

  // No button click: the designs arrive by themselves.
  await expect.poll(runs, { timeout: 120_000 }).toBeGreaterThanOrEqual(1);
  await expect(page.locator('[data-testid^="concept-switch-"]').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Section', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Summary', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Section', exact: true }).click();
  await expect(page.getByTestId('section-view')).toBeVisible();
  const first = await runs();

  // Edit the plot (move one corner 1 m): designs are marked as updating, greyed with no pass colour, then refreshed.
  await page.evaluate(() => {
    type St = { site: { plot: { outer: [number, number][] }; frame: unknown; plotTolerance: unknown; plotProvenance: unknown }; setPlot: (u: unknown) => void };
    const st = (window as unknown as { __feasibility: { getState: () => St } }).__feasibility.getState();
    const outer = st.site.plot.outer.map((p, i) => (i === 0 ? ([p[0] + 1, p[1] + 1] as [number, number]) : p));
    st.setPlot({ plot: { outer }, frame: st.site.frame, tolerance: st.site.plotTolerance, provenance: st.site.plotProvenance });
  });
  await expect(page.locator('.switcher-status').first()).toContainText('Updating for the new site', { timeout: 5_000 });
  await expect(page.getByTestId('design-results')).toHaveAttribute('data-stale', 'true');
  await expect.poll(runs, { timeout: 120_000 }).toBeGreaterThan(first);
  await expect(page.getByTestId('design-results')).toHaveAttribute('data-stale', 'false');
  expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
});

// G2: on the real candidate A (not the fixture), concepts C and B are generated and neither fails any rule.
test('candidate A: concepts C and B are generated with zero Fail', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/');
  await expect(async () => {
    await page.getByTestId('map-candidate-A-skv53').click({ timeout: 5_000 });
    await expect(page.getByTestId('map-plot-source')).toBeAttached({ timeout: 3_000 });
  }).toPass({ timeout: 40_000 });
  await page.waitForFunction(
    () => {
      const g = document.querySelector('[data-testid=generation]');
      return Number(g?.getAttribute('data-runs')) >= 1 && g?.getAttribute('data-status') === 'idle';
    },
    null,
    { timeout: 150_000 },
  );
  const designs = await page.evaluate(() => {
    const r = (window as unknown as { __feasibility: { getState: () => { result: { designs: { id: string; counts: Record<string, number>; checklist: unknown[] }[] } } } }).__feasibility.getState().result;
    return r.designs.map((d) => ({ id: d.id, fail: d.counts.Fail ?? 0, rules: d.checklist.length }));
  });
  for (const id of ['concept-C', 'concept-B']) {
    const d = designs.find((x) => x.id === id);
    expect(d, `${id} was generated`).toBeDefined();
    expect(d!.rules).toBe(26);
    expect(d!.fail, `${id} has no Fail`).toBe(0);
  }
  const summary = page.getByRole('complementary', { name: 'Owner summary' });
  await expect(summary).toContainText('Most floor area with no failed rules');
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByTestId('builder-recommendation')).toContainText('Recommended:');
  await expect(page.getByTestId('builder-recommendation')).toContainText('Most floor area with no failed rules');
  await expect(page.getByTestId('builder-built')).toContainText(/FAR \d+\.\d+ of max 8/);
  await expect(page.getByTestId('builder-limits')).toContainText('Road setback');
  await expect(page.getByTestId('builder-limits')).toContainText('Height plane');
  await expect(page.getByTestId('builder-limits')).toContainText('Max floor area / FAR');
  await expect(page.getByTestId('builder-checking')).toContainText('Surveyor to confirm');
  await expect(page.getByTestId('builder-checking')).toContainText('Authority to confirm');
  await expect(page.getByTestId('builder-checking')).toContainText('Architect to confirm');
  await page.getByRole('tab', { name: 'Calculation' }).click();
  await expect(page.getByTestId('generate-notes')).not.toContainText(/\bB1-s\d+\b|\bB2-s\d+\b|\bRP2\b|B1 packer|B2 packer|A-soi53|gm-geometry|\bv4\b/);
  // The parking note is in plain language (it used to show only through rejected-attempt notes).
  await expect(page.getByTestId('generate-notes')).toContainText('spaces in the first basement');
  await expect(page.getByTestId('generate-notes')).toContainText('merged physical layout passed validation');
  await expect(page.locator('#detail-panel-activity')).toContainText('Rules data version');
  await expect(page.locator('#detail-panel-activity')).not.toContainText(/\bv4\b/);
  await page.getByRole('button', { name: 'Close details' }).click();
  const selectedId = await page.evaluate(() =>
    (window as unknown as { __feasibility: { getState: () => { result: { selectedDesignId: string | null } } } }).__feasibility.getState().result.selectedDesignId,
  );
  const other = designs.find((d) => d.id !== selectedId);
  expect(other).toBeDefined();
  await page.getByTestId(`concept-switch-${other!.id}`).click();
  await expect(summary).toContainText('You’re viewing');
  await expect(summary).toContainText('Recommended:');
});

// The showcase must not depend on how fast the machine is: under a 4x CPU slowdown, candidate A still gets
// concept C with its 261 validated stalls, and the generator's time budget does not end the search early.
// (CDP throttles the page's main thread; the generation worker is a separate target and is not slowed here,
// so this guards the budget wiring, and a slow worker is covered by the 6 s budget itself.)
test('candidate A under 4x CPU still yields concept C with 261 validated stalls, search not stopped early', async ({ page, context }) => {
  test.setTimeout(420_000);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto('/');
  await expect(async () => {
    await page.getByTestId('map-candidate-A-skv53').click({ timeout: 5_000 });
    await expect(page.getByTestId('map-plot-source')).toBeAttached({ timeout: 3_000 });
  }).toPass({ timeout: 180_000 }); // 4x CPU plus a busy machine: the map can take minutes to offer the candidates
  await page.waitForFunction(
    () => {
      const g = document.querySelector('[data-testid=generation]');
      return Number(g?.getAttribute('data-runs')) >= 1 && g?.getAttribute('data-status') === 'idle';
    },
    null,
    { timeout: 200_000 },
  );
  const out = await page.evaluate(() => {
    const st = (window as unknown as { __feasibility: { getState: () => { generation: { stoppedEarly: boolean }; result: { designs: { id: string; metrics: { id: string; value: string }[] }[] } } } }).__feasibility.getState();
    const c = st.result.designs.find((d) => d.id === 'concept-C');
    return { stoppedEarly: st.generation.stoppedEarly, stalls: c?.metrics.find((m) => m.id === 'stalls')?.value ?? null };
  });
  expect(out.stoppedEarly).toBe(false);
  // Parking floors no longer count toward the parking requirement (I-parking-floor-area: excluded), so
  // concept C needs one space per home: 152.
  expect(out.stalls).toBe('261 fit / 152 required');
});

// First run: a cold visitor is told the one thing to do, and can open the plain-language explanation.
test('a cold visit asks for a sample site or a plot, and explains how it works', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Pick a sample site or draw a plot on the map')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.is-cold')).toHaveCount(1);
  await page.getByRole('button', { name: 'How this works' }).first().click();
  await expect(page.getByTestId('how-it-works')).toBeVisible();
  await expect(page.getByTestId('how-it-works')).toContainText('Conditional and Unknown are never shown as a pass');
});
