import type { Status } from '../state/viewModel';

/**
 * Four statuses, four distinct treatments. Pass styling (solid green, check mark)
 * belongs to "Pass" alone; Conditional and Unknown must never look like a pass.
 * Every badge carries its text label, so status never depends on colour.
 */
export const STATUS_META: Record<Status, { glyph: string; meaning: string }> = {
  Pass: { glyph: '✓', meaning: 'Complies under every interpretation and tolerance bound, from a verified source.' },
  Fail: { glyph: '✕', meaning: 'Does not comply under any interpretation or tolerance bound.' },
  Conditional: { glyph: '!', meaning: 'Outcome depends on interpretation, tolerance, an unverified source or an approval.' },
  Unknown: { glyph: '?', meaning: 'Cannot be decided: an input or rule is missing.' },
};

const SLUG: Record<Status, string> = { Pass: 'pass', Fail: 'fail', Conditional: 'conditional', Unknown: 'unknown' };

/** Rules' displayLabel for a rule that passes only because it does not apply. */
export const NOT_APPLICABLE_LABEL = 'Not applicable';

/**
 * `displayLabel` changes only the text, never the styling: "Pass (n/a)" (user-approved) is shown
 * only when rules returns status Pass with displayLabel "Not applicable".
 */
export function StatusBadge({ status, displayLabel }: { status: Status; displayLabel?: string | null }) {
  const text = status === 'Pass' && displayLabel === NOT_APPLICABLE_LABEL ? 'Pass (n/a)' : status;
  return (
    <span className={`badge badge--${SLUG[status]}`} data-status={status}>
      <span aria-hidden="true" className="badge__glyph">
        {STATUS_META[status].glyph}
      </span>
      {text}
    </span>
  );
}

export function StatusLegend() {
  return (
    <ul className="legend" aria-label="Status legend">
      {(Object.keys(STATUS_META) as Status[]).map((s) => (
        <li key={s}>
          <StatusBadge status={s} />
          <span className="legend__meaning">{STATUS_META[s].meaning}</span>
        </li>
      ))}
    </ul>
  );
}
