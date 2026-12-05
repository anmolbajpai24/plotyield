// G0 map evidence: render Bangkok, draw an irregular plot, edit it, load a candidate.
// Usage: start `npx vite --port 5199 --strictPort`, then `node scripts/data/map_evidence.mjs`.
// Writes screenshots + a JSON log to data/sites/evidence/.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.HARNESS_URL ?? 'http://localhost:5199/src/map/harness.html';
const OUT = 'data/sites/evidence';
mkdirSync(OUT, { recursive: true });
const log = { startedAt: new Date().toISOString(), steps: [] };
const step = (name, data) => { log.steps.push({ name, at: new Date().toISOString(), ...data }); console.log(name, JSON.stringify(data)); };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('requestfailed', (r) => consoleErrors.push(`requestfailed ${r.url()} ${r.failure()?.errorText}`));

await page.goto(BASE);
await page.waitForFunction(() => window.__gmMap && window.__gmMap.loaded(), null, { timeout: 60000 });
await page.waitForFunction(() => (window.__gmMap.getSource('y10')?._data?.features?.length ?? 0) > 0, null, { timeout: 60000 })
  .catch(() => step('y10 overlay not loaded', {}));
const y10Count = await page.evaluate(() => window.__gmMap.getSource('y10')?._data?.features?.length ?? 0);
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/01-bangkok-y10-overlay.png` });
step('rendered', { y10Polygons: y10Count });

const probe = () => page.textContent('[data-testid=probe]');
const zone = () => page.textContent('[data-testid=map-zone]');

// Go to a Y.10 area (subzone ย.๑๐-๗, near Sukhumvit 38) flat, for precise clicks.
await page.evaluate(() => window.__gmMap.jumpTo({ center: [100.5735, 13.7290], zoom: 17.3, pitch: 0, bearing: 0 }));
await page.waitForFunction(() => window.__gmMap.loaded());
await page.waitForTimeout(1500);

const pts = [[100.5726, 13.7284], [100.5739, 13.7282], [100.5745, 13.7290], [100.5740, 13.7298], [100.5731, 13.7297], [100.5724, 13.7292]];
const px = await page.evaluate((p) => p.map((q) => { const r = window.__gmMap.project(q); return [r.x, r.y]; }), pts);
const box = await page.locator('[data-testid=map-canvas]').boundingBox();
await page.click('[data-testid=map-draw]');
for (const [x, y] of px) { await page.mouse.click(box.x + x, box.y + y); await page.waitForTimeout(150); }
await page.mouse.click(box.x + px[0][0], box.y + px[0][1]); // close on first corner
await page.waitForFunction(() => !/checking|not checked/.test(document.querySelector('[data-testid=map-zone]')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(800);
const afterDraw = { probe: await probe(), zone: await zone() };
await page.screenshot({ path: `${OUT}/02-irregular-plot-drawn.png` });
step('drawn', afterDraw);

// Edit: drag vertex 3 outward by 60 px.
const [vx, vy] = px[2];
await page.mouse.move(box.x + vx, box.y + vy);
await page.mouse.down();
for (let i = 1; i <= 10; i++) { await page.mouse.move(box.x + vx + 6 * i, box.y + vy - 2 * i); await page.waitForTimeout(20); }
await page.mouse.up();
await page.waitForTimeout(600);
await page.waitForFunction(() => !/checking/.test(document.querySelector('[data-testid=map-zone]')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {});
const afterEdit = { probe: await probe(), zone: await zone() };
await page.screenshot({ path: `${OUT}/03-irregular-plot-edited.png` });
step('edited', afterEdit);

// Candidate B (irregular, road frontage evidence).
await page.click('[data-testid=map-candidate-B-phahon]');
await page.waitForTimeout(3500);
await page.waitForFunction(() => !/checking/.test(document.querySelector('[data-testid=map-zone]')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {});
const candB = { probe: await probe(), zone: await zone(), source: await page.textContent('[data-testid=map-plot-source]') };
await page.screenshot({ path: `${OUT}/04-candidate-B-roads.png` });
step('candidate B', candB);

await page.click('[data-testid=map-candidate-A-skv53]');
await page.waitForTimeout(3500);
await page.waitForFunction(() => !/checking/.test(document.querySelector('[data-testid=map-zone]')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {});
const candA = { probe: await probe(), zone: await zone() };
await page.screenshot({ path: `${OUT}/05-candidate-A-roads.png` });
step('candidate A', candA);

log.consoleErrors = consoleErrors;
writeFileSync(`${OUT}/map-evidence.json`, JSON.stringify(log, null, 1));
await browser.close();
