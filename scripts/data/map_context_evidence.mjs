// Screenshot candidate A with BMA context buildings. Requires the harness dev server on :5199.
import { chromium } from '@playwright/test';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
await p.goto('http://localhost:5199/src/map/harness.html');
await p.waitForFunction(() => window.__gmMap && window.__gmMap.loaded(), null, { timeout: 60000 });
await p.click('[data-testid=map-candidate-A-skv53]');
await p.waitForSelector('[data-testid=map-context-source]', { timeout: 30000 });
await p.waitForTimeout(4000);
console.log(await p.textContent('[data-testid=map-context-source]'));
await p.screenshot({ path: 'data/sites/evidence/06-candidate-A-bma-context.png' });
await b.close();
