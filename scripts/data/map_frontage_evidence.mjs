// Phase 1 evidence: hand-draw a plot near SKV53 (6 corners) and check live BMA frontage detection.
// Requires the harness dev server on :5199.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
const A = JSON.parse(readFileSync('public/data/candidates.json', 'utf8')).candidates.find((c) => c.id === 'A-skv53').ring;
// A's 5 corners plus one extra corner pushed 6 m inward on edge 1 (not a road edge) => a different, hand-drawn plot.
const mid = [(A[1][0] + A[2][0]) / 2 - 0.00004, (A[1][1] + A[2][1]) / 2 - 0.00003];
const pts = [A[0], A[1], mid, A[2], A[3], A[4]];
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
await p.goto('http://localhost:5199/src/map/harness.html');
await p.waitForFunction(() => window.__gmMap && window.__gmMap.loaded(), null, { timeout: 60000 });
const c = pts.reduce((a, q) => [a[0] + q[0] / pts.length, a[1] + q[1] / pts.length], [0, 0]);
await p.evaluate((c) => window.__gmMap.jumpTo({ center: c, zoom: 18, pitch: 0, bearing: 0 }), c);
await p.waitForFunction(() => window.__gmMap.loaded()); await p.waitForTimeout(1200);
const px = await p.evaluate((pts) => pts.map((q) => { const r = window.__gmMap.project(q); return [r.x, r.y]; }), pts);
const box = await p.locator('[data-testid=map-canvas]').boundingBox();
await p.click('[data-testid=map-draw]');
for (const [x, y] of px) { await p.mouse.click(box.x + x, box.y + y); await p.waitForTimeout(150); }
await p.mouse.click(box.x + px[0][0], box.y + px[0][1]);
await p.waitForFunction(() => /Roads: (?!detecting)/.test(document.querySelector('[data-testid=map-frontage]')?.textContent ?? ''), null, { timeout: 45000 });
await p.waitForFunction(() => !/checking/.test(document.querySelector('[data-testid=map-zone]')?.textContent ?? ''), null, { timeout: 45000 });
await p.waitForTimeout(800);
const out = { frontage: await p.textContent('[data-testid=map-frontage]'), zone: await p.textContent('[data-testid=map-zone]'), probe: await p.textContent('[data-testid=probe]') };
console.log(JSON.stringify(out, null, 1));
writeFileSync('data/sites/evidence/frontage-evidence.json', JSON.stringify({ at: new Date().toISOString(), ...out }, null, 1));
await p.screenshot({ path: 'data/sites/evidence/07-drawn-plot-frontage.png' });
await b.close();
