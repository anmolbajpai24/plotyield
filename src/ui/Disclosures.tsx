import type { InputDisclosure } from '../state/viewModel';

/** Every input the results depend on, with its source and tolerance, always visible. */
export function Disclosures({ items }: { items: InputDisclosure[] }) {
  return (
    <section className="panel" aria-label="Inputs, sources and tolerances">
      <header className="panel__head">
        <h2>Inputs, sources and tolerances</h2>
      </header>
      <table className="disclosures">
        <thead>
          <tr><th scope="col">Input</th><th scope="col">Value</th><th scope="col">Source</th><th scope="col">Tolerance</th></tr>
        </thead>
        <tbody>
          {items.map((d) => (
            <tr key={d.id} data-testid={`disclosure-${d.id}`}>
              <th scope="row">{d.label}</th>
              <td className="num">{d.value}</td>
              <td>{d.source}</td>
              <td className="num">{d.tolerance}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
