import type { SiteInput, Vec2 } from '../../../src/contracts/engine';
import base from './rect-40x50/site.json';
import sampleA from './site-A/site.json';

const note = 'SYNTHETIC parking regression fixture. Y.10 and road evidence assumed for testing; not surveyed or a real boundary.';
function fixture(outer: Vec2[], soi53 = false): SiteInput {
  const site = structuredClone(base) as unknown as SiteInput;
  site.plot = { outer };
  site.plotTolerance = { kind: 'absolute', value: 3, unit: 'm', basis: 'capture-method', note };
  site.plotProvenance = { source: 'assumed', note };
  site.zone.provenance = { source: 'assumed', note };
  site.trafficFeatures = { state: 'unknown', junctionCurveStarts: [], bridgeRampFeet: [], provenance: { source: 'assumed', note: 'No junction or bridge-ramp point supplied.' } };
  if (soi53) {
    site.frame = structuredClone(sampleA.frame) as SiteInput['frame'];
    site.roads[0] = { ...site.roads[0]!, id: 'bma-1-7161-0', name: 'ซอยสุขุมวิท 53 (reconstructed test fixture)',
      width: { ...site.roads[0]!.width, value: 12, provenance: { source: 'assumed', note: 'Reported BMA width 12 ±1 m, not independently fetched for this synthetic boundary.' } } };
    site.datums.roadCrownAboveSiteGrade = { 'bma-1-7161-0': site.datums.roadCrownAboveSiteGrade.r1! };
  }
  return site;
}

// Original five click coordinates were not supplied. Scale a convex reconstruction
// to the reported 1476 m²; never present it as the original user's boundary.
const pentagon: Vec2[] = [[0, 0], [35, 0], [44, 23], [28, 42], [0, 35]];
const area = Math.abs(pentagon.reduce((s, p, i) => { const q = pentagon[(i + 1) % pentagon.length]!; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const scale = Math.sqrt(1476 / area);
export const parkingSites = {
  'Soi 53 pentagon (reconstructed)': fixture(pentagon.map(([x, y]) => [x * scale, y * scale]), true),
  rectangle: fixture([[0, 0], [40, 0], [40, 50], [0, 50]]),
  'L-shape': fixture([[0, 0], [34, 0], [34, 45], [75, 45], [75, 100], [0, 100]]),
  'triangle-ish': fixture([[0, 0], [70, 0], [35, 90]]),
};
