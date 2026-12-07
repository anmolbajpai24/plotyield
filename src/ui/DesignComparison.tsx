import { regenerateNow } from '../state/generation';
import { useFeasibility } from '../state/store';
import type { Status } from '../state/viewModel';
import { StatusBadge } from './StatusBadge';

const STATUSES: Status[] = ['Pass', 'Fail', 'Conditional', 'Unknown'];


function plainRoadId(id: string): string {
  if (/^A-soi\d+$/.test(id)) return 'Soi ' + id.slice('A-soi'.length);
  if (id.toLowerCase().includes('sukhumvit')) return 'Sukhumvit Road';
  if (id.toLowerCase().includes('phahonyothin')) return 'Phahonyothin';
  if (id.toLowerCase().includes('ratchawithi')) return 'Ratchawithi';
  if (/^A-lane-/.test(id)) return 'the unnamed lane';
  return id.replace(/^[A-Z]-/, '').replaceAll('-', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

/** Owner-readable version of the generator's diagnostic notes; internal object IDs stay out of the Calculation tab. */

/** Basement level number as a word for notes: 1 -> first. */
function basementWord(n: string): string {
  return ['first', 'second', 'third', 'fourth', 'fifth'][Number(n) - 1] ?? `level-${n}`;
}
/** Separator for a list of basement counts: "a and b", or "a, b, c". */
function listJoin(n: number): string {
  return n === 2 ? ' and ' : ', ';
}

export function plainGenerationNote(note: string): string {
  const packer = /^(B1|B2) packer: Candidate at [\d.]+° with (\d+) stalls failed validation: (.*)$/.exec(note);
  if (packer) {
    const details = packer[3]!;
    const reasons: string[] = [];
    if (/ramp RP2 refers to unknown level B1/.test(details)) reasons.push('the lower-level ramp is not linked correctly');
    if (/no ramp from the street and no aisle at a vehicle entrance/.test(details)) reasons.push('there is no continuous vehicle path from the street');
    if (/stall [A-Za-z0-9-]+ is on aisles not connected to the street/.test(details)) reasons.push("some spaces don't connect to the street");
    if (packer[1] === 'B2' && /ramp RP2 refers to unknown level B1/.test(details)) {
      return 'A preliminary lower-basement parking arrangement with ' + packer[2] + ' spaces could not be checked on its own because it depends on the ramp through the basement above; the merged layout validation below is the deciding result.';
    }
    const level = packer[1] === 'B1' ? 'A basement' : 'A second-basement';
    const because = reasons.length > 0 ? reasons.join('; ') : 'it failed the physical parking validation';
    return level + ' parking layout with ' + packer[2] + ' spaces was rejected because ' + because + '.';
  }
  let text = note;
  text = text.replace(/Entrance on ([^;]+);/, (_m, id: string) => 'Entrance on ' + plainRoadId(id.trim()) + ';');
  text = text.replace(
    /Parking: ((?:\d+ (?:stalls )?on B\d(?:, )?)+); merged layout validated by gm-geometry\/parking-validator [^ ]+ \((\d+) issues\)\./,
    (_m, levels: string, issues: string) => {
      const counts = [...levels.matchAll(/(\d+) (?:stalls )?on B(\d)/g)].map((m, i) =>
        i === 0 ? `${m[1]} spaces in the ${basementWord(m[2]!)} basement` : `${m[1]} in the ${basementWord(m[2]!)}`);
      return `Parking: ${counts.join(listJoin(counts.length))}; the merged physical layout passed validation with ${issues} issues.`;
    },
  );
  text = text.replace(
    /Below the high-rise \(([^)]+)\) and extra-large \(([^)]+)\) thresholds: no fire road or bays are provided or needed \(R13\/R14\)\./,
    'Because this design is below the high-rise ($1) and extra-large-building ($2) thresholds, no fire road or bays are provided or needed.',
  );
  text = text.replace(
    /^Concept C: no podium tower both fits the envelope and has validated parking for the selected readings\./,
    'Design C: no tower height fits the buildable-space limits with a validated parking layout.',
  );
  text = text.replace(
    /^Concept B: no height both fits the envelope and is supported by validated parking\./,
    'Design B: no slab height fits the buildable-space limits with a validated parking layout.',
  );
  text = text.replace(
    /^Concept A: no height both fits the envelope and is supported by validated parking\./,
    'Design A: no block height fits the buildable-space limits with a validated parking layout.',
  );
  text = text.replace(/\bB([1-5])\b/g, (_m, n: string) => `the ${basementWord(n)} basement`).replace(/\bRP\d\b/g, 'the lower-level ramp');
  return text;
}

/**
 * Concept designs side by side: headline figures, status counts and every rule's status per
 * design. Choosing a design fills the checklist and the area panel with its results.
 */
/**
 * Generator notes shown to the user. Time-budget notes are internal: when a search runs out of
 * time the best valid designs found are shown as they are, without a timing message.
 */
export function visibleNotes(notes: string[]): string[] {
  return notes.filter((n) => !/stopped early|time budget|design-search budget|did not finish within/i.test(n));
}

/** Why the designs on screen may not match the site, or what the generator reported. */
export function GenerationStatus() {
  const g = useFeasibility((st) => st.generation);
  const auto = useFeasibility((st) => st.autoGenerate);
  return (
    <div className="gen" data-testid="generation" data-status={g.status} data-runs={g.runs}>
      {g.status === 'updating' && <p className="stale-banner" role="status" data-testid="generation-updating">Updating for the new site… The designs below are from the previous site and are greyed out.</p>}
      {g.status === 'error' && <p className="stale-banner stale-banner--error" role="alert" data-testid="generation-error">Designs could not be updated for the new site; those below are from the previous site.</p>}
      <button type="button" className="button" data-testid="generate-designs" onClick={regenerateNow} disabled={g.status === 'updating'}>
        {g.status === 'updating' ? 'Updating…' : 'Regenerate now'}
      </button>
      <p className="hint">{auto ? 'Designs regenerate automatically after you edit the site.' : 'Automatic regeneration is off.'}</p>
      <p className="hint" data-testid="generation-readings-note">
        Designs are sized for the readings selected under Interpretations, and regenerate when you change them.
      </p>
      {visibleNotes(g.notes).length > 0 && <ul className="env__notes" data-testid="generate-notes">{[...new Set(visibleNotes(g.notes).map(plainGenerationNote))].map((m) => <li key={m}>{m}</li>)}</ul>}
    </div>
  );
}

export function DesignComparison({ showGeneration = true }: { showGeneration?: boolean } = {}) {
  const designs = useFeasibility((s) => s.result.designs);
  const selectedId = useFeasibility((s) => s.result.selectedDesignId);
  const selectDesign = useFeasibility((s) => s.selectDesign);

  if (designs.length === 0) {
    return (
      <section className="panel" aria-label="Concept designs" data-testid="designs-panel">
        <header className="panel__head"><h2>Concept designs</h2></header>
        <p className="empty" data-testid="designs-empty">
          Concept designs for this plot are compared here, each checked against every rule.
        </p>
        {showGeneration && <GenerationStatus />}
      </section>
    );
  }

  const ruleIds = designs[0]!.checklist.map((r) => r.ruleId);
  // Union across designs: a row such as the road-width limit may apply to only some of them.
  const metricIds = [...new Set(designs.flatMap((d) => d.metrics.map((m) => m.id)))];

  return (
    <section className="panel designs" aria-label="Concept designs" data-testid="designs-panel">
      {showGeneration && <GenerationStatus />}
      <header className="panel__head"><h2>Concept designs compared</h2></header>
      <div className="designs__scroll">
        <table className="designs__table">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Item</span></th>
              {designs.map((d) => (
                <th key={d.id} scope="col" className={d.id === selectedId ? 'designs__col--selected' : ''}>
                  <div className="designs__name">{d.label}</div>
                  <StatusBadge status={d.overall} />
                  <div>
                    <button
                      type="button"
                      className="chip"
                      aria-pressed={d.id === selectedId}
                      data-testid={`design-select-${d.id}`}
                      onClick={() => selectDesign(d.id)}
                    >
                      {d.id === selectedId ? 'Shown in checklist' : 'Show in checklist'}
                    </button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metricIds.map((mid) => (
              <tr key={mid}>
                <th scope="row">{designs.flatMap((d) => d.metrics).find((m) => m.id === mid)!.label}</th>
                {designs.map((d) => (
                  <td key={d.id} className="num" data-testid={`design-${d.id}-${mid}`}>{d.metrics.find((m) => m.id === mid)?.value ?? '—'}</td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row">Rule results</th>
              {designs.map((d) => (
                <td key={d.id} className="num" data-testid={`design-${d.id}-counts`}>
                  {STATUSES.map((s) => `${d.counts[s]} ${s.toLowerCase()}`).join(' · ')}
                </td>
              ))}
            </tr>
            <tr className="designs__divider"><th scope="row" colSpan={designs.length + 1}>Rule by rule</th></tr>
            {ruleIds.map((rid) => {
              const title = designs[0]!.checklist.find((r) => r.ruleId === rid)!.title;
              return (
                <tr key={rid} data-testid={`design-rule-${rid}`}>
                  <th scope="row"><span className="row__id">{rid}</span> {title}</th>
                  {designs.map((d) => {
                    const row = d.checklist.find((r) => r.ruleId === rid);
                    return <td key={d.id}>{row ? <StatusBadge status={row.status} displayLabel={row.displayLabel} /> : '—'}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
