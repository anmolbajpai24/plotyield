import { useEffect, useRef } from 'react';
import { useFeasibility } from '../state/store';
import { InputsPanel } from './InputsPanel';
import { BuilderRuleGroups, BuilderSummaryPanel } from './BuilderSummary';
import { Disclosures } from './Disclosures';
import { EnvelopePanel } from './EnvelopePanel';
import { AreasPanel } from './AreasPanel';
import { DesignComparison, GenerationStatus } from './DesignComparison';
import { DesignConditions } from './DesignConditions';
import { SectionView } from './SectionView';
import { HowItWorks } from './HowItWorks';

const TABS = {
  summary: 'Summary',
  compare: 'Compare designs',
  areas: 'Areas',
  section: 'Section',
  site: 'Site inputs',
  activity: 'Calculation',
  how: 'How this works',
};
export type DetailTab = keyof typeof TABS;

export function WorkspaceDetails({
  tab,
  onTab,
  onClose,
  onLocate = onClose,
}: {
  tab: DetailTab | null;
  onTab: (tab: DetailTab) => void;
  onClose: () => void;
  onLocate?: () => void;
}) {
  const result = useFeasibility((s) => s.result);
  const stale = useFeasibility((s) => s.generation.status !== 'idle' && s.result.designs.length > 0);
  const selected = result.designs.find((d) => d.id === result.selectedDesignId);
  const drawer = useRef<HTMLElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const open = tab !== null;
  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [tab]);
  useEffect(() => {
    if (!open) return;
    trigger.current = document.activeElement as HTMLElement;
    drawer.current?.querySelector<HTMLButtonElement>('.drawer-close')?.focus();
    return () => trigger.current?.focus();
  }, [open]);
  return (
    <section
      ref={drawer}
      id="workspace-details"
      className="workspace-details"
      hidden={!open}
      aria-label="Workspace detail drawer"
      onKeyDown={(e) => {
        if (e.key === 'Tab') {
          const controls = Array.from(
            drawer.current?.querySelectorAll<HTMLElement>(
              'button, input, select, textarea, a[href], summary, [tabindex]',
            ) ?? [],
          ).filter((el) => {
            if (el.tabIndex < 0 || el.closest('[hidden]') || el.matches(':disabled')) return false;
            for (let node = el.parentElement; node; node = node.parentElement) {
              if (node instanceof HTMLDetailsElement && !node.open) {
                const summary = Array.from(node.children).find((child) => child instanceof HTMLElement && child.tagName === 'SUMMARY');
                if (el !== summary) return false;
              }
            }
            return true;
          });
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last?.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
          }
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="drawer-header">
        <div>
          <span className="eyebrow">PLAIN-LANGUAGE DETAIL BEHIND THE RESULT</span>
          <h2>{tab ? TABS[tab] : 'Workspace details'}</h2>
        </div>
        <button className="drawer-close" aria-label="Close details" onClick={onClose}>
          ×
        </button>
      </header>
      <div role="tablist" aria-label="Detail sections" className="drawer-tabs">
        {(Object.entries(TABS) as [DetailTab, string][]).map(([id, label], i, all) => (
          <button
            key={id}
            role="tab"
            id={`detail-tab-${id}`}
            aria-controls={`detail-panel-${id}`}
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => onTab(id)}
            onKeyDown={(e) => {
              const target =
                e.key === 'ArrowRight'
                  ? all[(i + 1) % all.length]
                  : e.key === 'ArrowLeft'
                    ? all[(i - 1 + all.length) % all.length]
                    : e.key === 'Home'
                      ? all[0]
                      : e.key === 'End'
                        ? all[all.length - 1]
                        : null;
              if (target) {
                e.preventDefault();
                onTab(target[0]);
                document.getElementById(`detail-tab-${target[0]}`)?.focus();
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="drawer-content" ref={content}>
        {(Object.keys(TABS) as DetailTab[]).map((id) => (
          <div
            key={id}
            role="tabpanel"
            id={`detail-panel-${id}`}
            aria-labelledby={`detail-tab-${id}`}
            tabIndex={0}
            hidden={tab !== id}
          >
            {id === 'site' && (
              <>
                {result.inputErrors.length > 0 && (
                  <section className="panel notice" data-testid="input-errors">
                    <h2>Before results can be computed</h2>
                    <ul>
                      {result.inputErrors.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  </section>
                )}
                <InputsPanel />
                <details className="input-evidence" data-testid="input-evidence">
                  <summary>Input evidence and tolerances</summary>
                  <Disclosures items={result.disclosures} />
                </details>
              </>
            )}
            {id === 'summary' && (
              <div className={stale ? 'is-stale' : undefined}>
                <BuilderSummaryPanel selected={selected ?? null} designs={result.designs} />
                <details className="input-evidence rules-detail" data-testid="rules-detail">
                  <summary>Rules, sources and buildable-space detail</summary>
                  {result.engine === 'pending' ? (
                    <p className="empty">No rule results yet: the rules engine is not connected.</p>
                  ) : result.checklist.length === 0 ? (
                    <p className="empty">No rules apply to the current inputs.</p>
                  ) : (
                    <BuilderRuleGroups rows={result.checklist} />
                  )}
                  <details className="input-evidence spatial-detail" data-testid="spatial-detail">
                    <summary>How these rules shape the buildable space</summary>
                    <EnvelopePanel onLocate={onLocate} />
                  </details>
                </details>
              </div>
            )}
            {id === 'compare' && (
              <div className={stale ? 'is-stale' : undefined}>
                <DesignComparison showGeneration={false} />
                <DesignConditions />
              </div>
            )}
            {id === 'areas' && (
              <div className={stale ? 'is-stale' : undefined}>
                <AreasPanel values={selected?.evaluation.areas ?? []} designLabel={selected?.label ?? null} />
              </div>
            )}
            {id === 'section' && (
              <div className={stale ? 'is-stale' : undefined}>
                {selected ? (
                  <SectionView />
                ) : (
                  <p className="empty">Choose a sample site or draw a plot to generate a building section.</p>
                )}
              </div>
            )}
            {id === 'how' && <HowItWorks />}
            {id === 'activity' && (
              <section className="panel">
                <h2>Design generation</h2>
                <GenerationStatus />
                {result.designErrors.map((e) => (
                  <p key={e} role="alert">
                    {e}
                  </p>
                ))}
                <dl className="activity-meta">
                  <dt>Engine</dt>
                  <dd>{result.engine}</dd>
                  <dt>Rules data version</dt>
                  <dd>{result.contractVersion.replace(/^v/, '')}</dd>
                  <dt>Calculation revision</dt>
                  <dd>#{result.revision}</dd>
                </dl>
                <p className="hint">Current calculation state, not a saved audit history.</p>
              </section>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
