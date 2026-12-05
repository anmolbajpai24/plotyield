/** Dev-only harness for map evidence (not part of the app build). Shows the store reacting live. */
import { createRoot } from 'react-dom/client';
import { useFeasibility } from '../state/store';
import { MapView } from './MapView';

function Probe() {
  const s = useFeasibility();
  const area = s.site.plot ? Math.abs(s.site.plot.outer.reduce((acc, [x, y], i, a) => {
    const [x2, y2] = a[(i + 1) % a.length]!;
    return acc + x * y2 - x2 * y;
  }, 0) / 2) : null;
  return (
    <div id="probe" data-testid="probe">
      store revision #{s.result.revision} · vertices {s.site.plot?.outer.length ?? 0} · area {area?.toFixed(1) ?? '—'} m² (grid) · zone{' '}
      {s.site.zone ? `${s.site.zone.code ?? 'outside'} ${s.site.zone.subzone ?? ''} whole=${String(s.site.zone.wholePlotInZone)}` : 'null'} · roads{' '}
      {s.site.roads.map((r) => `${r.name} ROW ${r.width.value}`).join('; ') || 'none'}
      {'\n'}input errors: {s.result.inputErrors.join(' | ') || 'none'}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <>
    <div id="map"><MapView /></div>
    <Probe />
  </>,
);
