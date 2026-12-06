import { useMemo } from 'react';
import { formatNumber } from '../state/format';
import { sectionModel } from '../state/section';
import { toSiteInput } from '../state/engineAdapter';
import { useFeasibility } from '../state/store';

const W = 640, H = 300, PAD = 36;

/** Schematic section of the selected design: floors above grade, basements below, road plane. */
export function SectionView() {
  const site = useFeasibility((s) => s.site);
  const result = useFeasibility((s) => s.result);
  const design = result.designs.find((d) => d.id === result.selectedDesignId) ?? null;
  const model = useMemo(() => {
    const si = toSiteInput(site);
    return si && design ? sectionModel(si, design.design, result.envelope?.spec ?? null) : null;
  }, [site, design, result.envelope]);

  if (!model) return null;
  const zMax = Math.max(model.top_m, 3) * 1.1;
  const zMin = Math.min(0, ...model.levels.map((l) => l.z0)) - 2;
  const xMin = -6, xMax = Math.max(model.plotDepth, ...model.levels.map((l) => l.x1)) + 4;
  const sx = (x: number) => PAD + ((x - xMin) / (xMax - xMin)) * (W - 2 * PAD);
  const sz = (z: number) => H - PAD - ((z - zMin) / (zMax - zMin)) * (H - 2 * PAD);
  const deepest = Math.min(0, ...model.levels.filter((l) => l.kind === 'basement').map((l) => l.z0));

  return (
    <section className="panel section" aria-label="Section" data-testid="section-view">
      <header className="panel__head">
        <h2>Section{model.roadName ? ` from ${model.roadName}` : ''}: {design!.label}</h2>
      </header>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Section of ${design!.label}`} className="section__svg">
        <defs>
          <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="#8a929c" strokeWidth="1" />
          </pattern>
        </defs>
        <rect x={sx(xMin)} y={sz(0)} width={sx(xMax) - sx(xMin)} height={sz(zMin) - sz(0)} fill="#efe9df" />
        <line x1={sx(xMin)} x2={sx(xMax)} y1={sz(0)} y2={sz(0)} stroke="#5d636b" strokeWidth={1.5} />
        <line x1={sx(0)} x2={sx(0)} y1={sz(0) - 4} y2={sz(0) + 4} stroke="#1d1f22" />
        <line x1={sx(model.plotDepth)} x2={sx(model.plotDepth)} y1={sz(0) - 4} y2={sz(0) + 4} stroke="#1d1f22" />
        <text x={sx(xMin) + 2} y={sz(0) - 6} fontSize="10" fill="#5d636b">Road</text>
        {model.levels.map((l) => (
          <g key={l.id} data-testid={`section-level-${l.id}`}>
            <rect
              x={sx(l.x0)} y={sz(l.z1)} width={Math.max(1, sx(l.x1) - sx(l.x0))} height={Math.max(1, sz(l.z0) - sz(l.z1))}
              fill={l.kind === 'basement' ? 'url(#hatch)' : '#dbe5f0'} stroke="#1f4e79" strokeWidth={0.8}
            />
            <text x={sx(l.x0) + 3} y={sz(l.z1) + 10} fontSize="9" fill="#1d1f22">{l.label}</text>
          </g>
        ))}
        {'a' in (model.plane ?? {}) && (() => {
          const p = model.plane as { a: number; b: number; ruleId: string; conditional: boolean };
          const x1 = Math.min(xMax, (zMax - p.a) / p.b);
          return (
            <g data-testid="section-plane">
              <line x1={sx(0)} y1={sz(p.a)} x2={sx(x1)} y2={sz(p.a + p.b * x1)} stroke="#b42318" strokeWidth={1.5} strokeDasharray={p.conditional ? '6 4' : undefined} />
              <text x={sx(Math.min(x1, xMax) - 1)} y={sz(Math.min(zMax, p.a + p.b * x1)) + 12} fontSize="10" fill="#b42318" textAnchor="end">
                {p.ruleId} road plane{p.conditional ? ' (if the road is public)' : ''}
              </text>
            </g>
          );
        })()}
        <line x1={sx(xMin)} x2={sx(xMax)} y1={sz(model.top_m)} y2={sz(model.top_m)} stroke="#5d636b" strokeDasharray="2 3" />
        <text x={sx(xMax)} y={sz(model.top_m) - 4} fontSize="10" textAnchor="end" fill="#5d636b">top {formatNumber(model.top_m, 'm')}</text>
        {deepest < 0 && (
          <text x={sx(xMax)} y={sz(deepest) + 12} fontSize="10" textAnchor="end" fill="#5d636b">
            deepest floor {formatNumber(deepest, 'm')}
          </text>
        )}
      </svg>
      <p className="hint">
        Schematic cut from the fronting road into the plot. Heights are above site grade; basements are hatched below ground.
        {model.plane && 'missing' in model.plane ? ` The ${model.plane.ruleId} road plane is not drawn: ${model.plane.missing}.` : ''}
      </p>
      {model.notes.map((n, i) => <p key={`${i}-${n}`} className="muted">{n}</p>)}
    </section>
  );
}
