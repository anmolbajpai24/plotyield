import { rules } from '../engine';
import { useFeasibility } from '../state/store';

const ALL = '__all__';

/**
 * One control per interpretation question in rules.json. "Rules default" means no user
 * override: the question uses its rules.json defaultApplicable options, which only the
 * user can change through gm-rules. Picking an option overrides it for this session.
 */
export function InterpretationFields() {
  const selection = useFeasibility((s) => s.interpretationSelection);
  const setInterpretation = useFeasibility((s) => s.setInterpretation);

  return (
    <fieldset>
      <legend>Interpretation</legend>
      <p className="hint">
        Where the law can be read more than one way, a check passes only if it passes under every option applied.
      </p>
      {rules.interpretations.map((q) => {
        const chosen = selection[q.id];
        const value = !chosen ? '' : chosen.length === q.options.length && chosen.length > 1 ? ALL : (chosen[0] ?? '');
        const defaultLabels = q.defaultApplicable.map((id) => q.options.find((o) => o.id === id)?.label ?? id).join(' + ');
        return (
          <label className="field" key={q.id}>
            <span>{q.question}</span>
            <select
              data-testid={`interp-${q.id}`}
              value={value}
              onChange={(e) => {
                const v = e.target.value;
                setInterpretation(q.id, v === '' ? [] : v === ALL ? q.options.map((o) => o.id) : [v]);
              }}
            >
              <option value="">Rules default: {defaultLabels}</option>
              {q.options.map((o) => (
                <option key={o.id} value={o.id}>Only: {o.label}</option>
              ))}
              {q.options.length > 1 && <option value={ALL}>All options</option>}
            </select>
          </label>
        );
      })}
    </fieldset>
  );
}
